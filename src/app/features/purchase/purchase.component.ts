import { waLink } from '../../shared/utils/whatsapp';
import { VoiceSearchComponent } from '../../shared/components/voice-search/voice-search.component';
import { CameraScanComponent } from '../../shared/components/camera-scan/camera-scan.component';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { ChangeDetectorRef, Component, OnInit, OnDestroy, AfterViewInit, DestroyRef, inject, HostListener, ViewChild, ViewChildren, QueryList, ElementRef } from '@angular/core';
import { lastInUnit, onlyMatch, parseSearch, sizeBadge } from '../../shared/utils/pick-list';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../shared/services/toast.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subject, EMPTY } from 'rxjs';
import { debounceTime, switchMap } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

@Component({
  selector: 'app-purchase',
  standalone: true,
  imports: [VoiceSearchComponent, CameraScanComponent, CommonModule, FormsModule, TranslatePipe],
  templateUrl: './purchase.component.html',
  styleUrls: ['./purchase.component.css', '../../shared/styles/pick-list.css']
})
export class PurchaseComponent implements OnInit, AfterViewInit, OnDestroy {
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);

  @ViewChild('searchInput') searchInputRef!: ElementRef<HTMLInputElement>;
  @ViewChildren('dpItem') dpItems!: QueryList<ElementRef<HTMLElement>>;
  @ViewChildren('pickQty') pickInputs!: QueryList<ElementRef<HTMLInputElement>>;
  @ViewChildren('qtyInput') qtyInputs!: QueryList<ElementRef<HTMLInputElement>>;

  supplier_id = 0;
  suppliers: any[] = [];

  // ── Payment at receiving time ──
  paid_amount: number | null = null;
  payment_method = 'CASH';
  paymentMethods = [
    { value: 'CASH', label: 'Cash' },
    { value: 'BKASH', label: 'bKash' },
    { value: 'NAGAD', label: 'Nagad' },
    { value: 'CARD', label: 'Card' },
    { value: 'BANK', label: 'Bank' },
    { value: 'OTHER', label: 'Other' },
  ];

  productSearch = '';
  filteredProducts: any[] = [];
  selectedIndex = -1;
  searching = false;
  /** The search text the open list answers — Enter on anything newer looks it up. */
  private listFor = '';
  items: any[] = [];

  searchSubject = new Subject<string>();
  unitsMap: Record<number, string> = {};

  scanToast: { message: string; type: 'success' | 'error' } | null = null;
  private toastTimer: any;
  private scanInProgress = false;

  constructor(private api: ApiService, private toast: ToastService, private translate: TranslateService) {}

  ngOnInit() {
    this.searchSubject.pipe(
      debounceTime(300),
      switchMap(v => v ? this.searchProducts(v).pipe(
        map((res: any) => ({ v, res })), catchError(() => { this.searching = false; return EMPTY; })) : EMPTY),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: ({ v, res }) => {
        if (this.scanInProgress) return;
        this.showMatches(res, v);
        this.searching = false;
      }
    });
    this.loadSupplier();
    this.loadUnits();
    this.applyReorderDraft();
  }

  /** Opened from the reorder list: pre-fill supplier + lines (base unit,
   *  last purchase price). Nothing is saved until the user saves. */
  private applyReorderDraft() {
    const draft = (history.state || {}).reorder;
    if (!draft?.items?.length) return;
    if (draft.supplier_id) this.supplier_id = draft.supplier_id;
    forkJoin(draft.items.map((d: any) => this.api.get(`/products/${d.product_id}`).pipe(catchError(() => of(null)))))
      .subscribe((products: any) => {
        draft.items.forEach((d: any, k: number) => {
          const p = products[k];
          if (!p || this.items.some(i => i.product_id === p.id)) return;
          const line: any = { product_id: p.id, product_name: p.name, quantity: d.quantity, rate: d.rate,
                              total: d.quantity * d.rate };
          this.applyLineUnits(line, p);
          if (p.base_unit_id) { line.unit_id = p.base_unit_id; this.onLineUnitChange(line); }
          this.items.push(line);
        });
        this.toast.success(this.translate.instant('purchase.reorder_prefilled', { n: this.items.length }));
        history.replaceState({ ...history.state, reorder: null }, '');
      });
  }

  loadUnits() {
    this.api.get('/units/?is_active=true').subscribe({
      next: (r: any) => {
        const list = r.data ?? r ?? [];
        this.unitsMap = {};
        for (const u of list) this.unitsMap[u.id] = u.symbol || u.name;
      },
      error: () => {}
    });
  }

  /** Units this product can be purchased in: base (factor 1) + configured. */
  private buildUnitOptions(product: any): any[] {
    if (!product?.base_unit_id) return [];
    const opts: any[] = [{ id: product.base_unit_id, name: this.unitsMap[product.base_unit_id] || 'base', factor: 1 }];
    for (const u of (product.units || [])) {
      opts.push({ id: u.unit_id, name: this.unitsMap[u.unit_id] || '', factor: u.factor });
    }
    return opts;
  }

  /** Attach unit dropdown state to a freshly-added line. */
  private applyLineUnits(item: any, product: any) {
    item.unitOptions = this.buildUnitOptions(product);
    item.unit_id = product.purchase_unit_id || product.base_unit_id || null;
    item.unit_label = item.unit_id ? (this.unitsMap[item.unit_id] || '') : '';
    item.cur_sale = +product.sale_price || 0;
    item.prev_cost = +(product.last_purchase_price || product.average_cost) || 0;   // per base unit
    item.sale_pick = false;    // the suggested sale price is chosen
    item.other_sale = null;    // or one typed by hand
    item.base_unit_name = product.base_unit_id ? (this.unitsMap[product.base_unit_id] || '') : '';
  }

  /** WhatsApp message to the chosen supplier listing what to send (no prices). */
  supplierWaLink(): string {
    const sup = this.suppliers.find((x: any) => x.id === +this.supplier_id);
    const lines = this.items.map((i: any, k: number) =>
      `${k + 1}. ${i.product_name} — ${+i.quantity} ${i.unit_label || ''}`.trim());
    const text = [this.translate.instant('purchase.wa_greeting', { name: sup?.name || '' }).trim(),
                  ...lines, '', this.translate.instant('purchase.wa_thanks')].join('\n');
    return waLink(sup?.phone, text);
  }

  /** Cost of one BASE unit on this line (rate is per the chosen unit). */
  baseCost(item: any): number {
    return (+item.rate || 0) / this.lineFactor(item);
  }

  /** How many base units one of this line's unit is (a carton of 12 → 12). */
  private lineFactor(item: any): number {
    return +(item.unitOptions || []).find((o: any) => o.id === item.unit_id)?.factor || 1;
  }

  /** A line for `quantity` of a product at the price it was last bought for. */
  private newLine(product: any, quantity = 1): any {
    const line: any = { product_id: product.id, product_name: product.name, quantity,
                        old_rate: +(product.last_purchase_price || product.average_cost) || 0 };
    this.applyLineUnits(line, product);
    this.onLineUnitChange(line);
    return line;
  }

  // ── Cost went up or down → new selling price on the same line ──
  // All per BASE unit, as the sale price is kept. Nothing changes unless picked.

  /** How much one unit costs more (+) or less (−) than last time; 0 if the same
   *  or never bought before. Paisa lost in "total ÷ quantity" do not count. */
  costChange(item: any): number {
    const cost = this.baseCost(item);
    if (!(item.prev_cost > 0) || !(cost > 0)) return 0;
    const d = cost - item.prev_cost;
    return Math.abs(d) < 0.01 ? 0 : d;
  }

  /** Sale price that keeps the old profit %, rounded up to a whole taka (half
   *  a taka under ৳10). Null when there is nothing useful to suggest. */
  suggestedSale(item: any): number | null {
    if (!this.costChange(item) || !(item.cur_sale > 0)) return null;
    const cost = this.baseCost(item);
    const exact = +(cost * item.cur_sale / item.prev_cost).toFixed(4);
    const step = exact < 10 ? 0.5 : 1;
    const price = Math.ceil(exact / step) * step;
    return price === item.cur_sale || price < cost ? null : price;
  }

  /** The sale price this purchase will set, or null to leave it as it is. */
  newSale(item: any): number | null {
    const price = item.sale_pick ? this.suggestedSale(item) : +item.other_sale;
    return price && price > 0 && price !== item.cur_sale ? price : null;
  }

  pickSale(item: any, suggested: boolean) {
    item.sale_pick = suggested;
    item.other_sale = null;
  }

  /** Profit per base unit at the price it will sell for (negative = loss). */
  profit(item: any): number {
    return (this.newSale(item) ?? item.cur_sale) - this.baseCost(item);
  }

  /** Ask about the sale price only when there is a reason to: the cost changed,
   *  a first purchase, selling at a loss, or a price already typed. */
  showSale(item: any): boolean {
    if (!(item.cur_sale > 0) || !(this.baseCost(item) > 0)) return false;
    return this.costChange(item) !== 0 || !(item.prev_cost > 0) || this.profit(item) < 0 || this.newSale(item) !== null;
  }

  get saleChanges(): number { return this.items.filter(i => this.newSale(i) !== null).length; }

  onLineUnitChange(item: any) {
    item.unit_label = item.unit_id ? (this.unitsMap[item.unit_id] || '') : '';
    // The old price is per base unit: follow the unit until a price is typed.
    if (item.old_rate != null) {
      item.rate = +(item.old_rate * this.lineFactor(item)).toFixed(4);
      this.onQtyChange(item);
    }
  }

  ngAfterViewInit() {
    this.searchInputRef.nativeElement.focus();
  }

  ngOnDestroy() {
    clearTimeout(this.toastTimer);
  }

  /** Focus the product search box and select what is in it, so the next
   *  keystroke replaces a half-typed term rather than appending to it. */
  private focusSearch() {
    const el = this.searchInputRef?.nativeElement;
    el?.focus();
    el?.select();
  }

  //   F2 → jump to product search
  @HostListener('document:keydown', ['$event'])
  onGlobalKey(event: KeyboardEvent) {
    // Modified keys belong to the browser or the OS, never to us. Without this
    // the single-char router below also swallowed Ctrl+P, Alt+D and friends and
    // typed them into the search box.
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    // Deliberately ahead of the focus check: F2 has to work while another field
    // has focus, which is the one thing the router below cannot do.
    if (event.key === 'F2') { event.preventDefault(); this.focusSearch(); return; }
    const tag = (document.activeElement as HTMLElement)?.tagName?.toLowerCase();
    const isInputFocused = tag === 'input' || tag === 'select' || tag === 'textarea';
    if (!isInputFocused && event.key.length === 1) {
      this.searchInputRef.nativeElement.focus();
    }
  }

  loadSupplier() {
    this.api.get('/suppliers/?page=1&page_size=200').subscribe({
      next: (r: any) => { this.suppliers = r.data ?? r; },
      error: () => {}
    });
  }

  onSearchChange(value: string) {
    this.selectedIndex = -1;
    const { term } = parseSearch(value);
    if (term.length < 2) {
      this.filteredProducts = this.pickedRows();
      this.listFor = '';
      this.searching = false;
      this.searchSubject.next('');
      return;
    }
    if (this.scanInProgress) return;
    // Only the "*24" part changed: the list on screen is still right.
    if (term === this.listFor) { this.searching = false; this.searchSubject.next(''); return; }
    this.searching = true;
    this.searchSubject.next(term);
  }

  onKeyDown(event: KeyboardEvent) {
    const n = this.filteredProducts.length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!n) return;
      this.selectedIndex = event.key === 'ArrowDown'
        ? (this.selectedIndex < n - 1 ? this.selectedIndex + 1 : 0)
        : (this.selectedIndex > 0 ? this.selectedIndex - 1 : n - 1);
      this.dpItems?.toArray()[this.selectedIndex]?.nativeElement.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (this.pickedCount) this.commitPicks(); else this.closeProductList(true);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const { term, qty } = parseSearch(this.productSearch);
      if (n > 0 && term === this.listFor && !qty) {
        // One match goes straight to the sheet; several → type each quantity.
        if (n === 1) this.selectProduct(this.filteredProducts[0]);
        else this.focusPick(Math.max(this.selectedIndex, 0));
      } else if (term.length >= 2) {
        // Barcode scanner, a fast typist, or "snic 40 *24": look it up now.
        this.productSearch = '';
        this.searchSubject.next(''); // cancel pending debounce
        this.lookupBarcode(term, qty);
      } else if (this.pickedCount) {
        this.focusPick(0);
      }
    } else if (event.key === 'Escape') {
      this.closeProductList();
    }
  }

  // ── Fast entry: quantities typed right in the search list ─
  // Same behaviour as the billing screen, but stock never limits a purchase.

  /** Search, with the quantity last bought of each product. */
  private searchProducts(term: string) {
    return this.api.get('/products/search', { q: term, last_purchase: true });
  }

  /** Rows with a quantity typed but not yet on the sheet. */
  private pickedRows(): any[] { return this.filteredProducts.filter(p => +p._qty > 0); }
  get pickedCount(): number { return this.pickedRows().length; }

  /** Open the list for `term`. Rows already given a quantity stay on top;
   *  products already on the sheet are left out. */
  private showMatches(res: any[], term: string) {
    const kept = this.pickedRows();
    const fresh = (res || []).filter((p: any) =>
      !this.items.some(i => i.product_id === p.id) && !kept.some(k => k.id === p.id));
    fresh.forEach(p => this.preparePick(p));
    this.filteredProducts = [...kept, ...fresh];
    this.listFor = term;
    this.selectedIndex = this.filteredProducts.length === 1 ? 0 : (kept.length && fresh.length ? kept.length : -1);
  }

  /** What the row shows: size badge, unit, last cost, last quantity. */
  private preparePick(p: any) {
    const line = this.newLine(p);
    p._size = sizeBadge(p.name);
    p._unit = line.unit_label;
    p._rate = line.rate;
    p._out = !(+p.current_stock > 1e-6);
    p._qty = null;
    p._last = lastInUnit(p.last_qty, this.lineFactor(line));
  }

  /** Move to a row's quantity box at once, not on a timer: a fast typist's
   *  next digits must land in the new box. */
  private focusPick(i: number) {
    if (i < 0) { this.searchInputRef?.nativeElement.focus(); return; }
    if (this.pickInputs?.length !== this.filteredProducts.length) this.cdr.detectChanges();
    const box = this.pickInputs?.toArray()[i]?.nativeElement;
    if (!box) return;
    this.selectedIndex = i;
    box.focus();
    box.select();
    box.scrollIntoView({ block: 'nearest' });
  }

  onPickInput(p: any, el: HTMLInputElement) {
    const clean = el.value.replace(/[^\d.]/g, '');
    if (clean !== el.value) el.value = clean;
    p._qty = +clean > 0 ? +clean : null;
  }

  onPickKeyDown(event: KeyboardEvent, p: any, i: number) {
    const el = event.target as HTMLInputElement;
    if (event.key === 'Enter') {
      event.preventDefault();
      // A barcode scanned while the cursor sits here is not a quantity.
      if (/^\d{7,}$/.test(el.value)) {
        const code = el.value;
        p._qty = null;
        el.value = '';
        this.lookupBarcode(code);
        return;
      }
      if (event.ctrlKey || event.metaKey || i === this.filteredProducts.length - 1) this.commitPicks();
      else this.focusPick(i + 1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.focusPick(i + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.focusPick(i - 1);
    } else if (event.key === ' ') {
      event.preventDefault();
      this.useLast(p);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.closeProductList();
    }
  }

  /** Space / tap on "last time": the quantity bought before. */
  useLast(p: any) {
    if (p._last > 0) p._qty = p._last;
  }

  stepPick(p: any, by: number) {
    p._qty = Math.max(0, (+p._qty || 0) + by) || null;
  }

  /** Put every typed quantity on the sheet, then back to search for the next. */
  commitPicks() {
    const rows = this.pickedRows();
    if (!rows.length) {
      this.showToast(this.translate.instant('sales.pick_none'), 'error');
      this.focusPick(0);
      return;
    }
    // Last first: lines are added on top, so the sheet keeps the list's order.
    [...rows].reverse().forEach(p => this.addWithQty(p, +p._qty));
    this.closeProductList();
    // The box is cleared on the next render; clear it now so text typed
    // straight away is not joined to the old search.
    if (this.searchInputRef) this.searchInputRef.nativeElement.value = '';
    this.showToast(this.translate.instant('purchase.pick_added', { n: rows.length }), 'success');
  }

  /** Add `qty` of a product, or that many more if it is already on the sheet. */
  private addWithQty(product: any, qty: number) {
    const line = this.items.find(i => i.product_id === product.id);
    if (line) {
      line.quantity = (+line.quantity || 0) + qty;
      this.onQtyChange(line);
    } else {
      this.items.unshift(this.newLine(product, qty));
    }
  }

  /** Close the search results (✕, Esc, or Ctrl+Enter with nothing typed). */
  closeProductList(focusQty = false) {
    this.filteredProducts = [];
    this.listFor = '';
    this.productSearch = '';
    this.selectedIndex = -1;
    this.searching = false;
    this.searchSubject.next('');
    if (focusQty && this.items.length) setTimeout(() => this.qtyInputs.first?.nativeElement.focus(), 50);
    else this.searchInputRef?.nativeElement.focus();
  }

  /** 📷 camera scan → same path as a hardware scanner's Enter. */
  onCameraScan(code: string) {
    this.productSearch = '';
    this.lookupBarcode(code);
  }

  private lookupBarcode(sku: string, qty = 0) {
    this.scanInProgress = true;
    this.filteredProducts = this.pickedRows();
    this.searching = false;
    this.searchProducts(sku).subscribe({
      next: (res: any) => {
        this.scanInProgress = false;
        if (!res?.length) {
          this.showToast(this.translate.instant('sales.not_found_sku', { sku }), 'error');
          return;
        }
        const product = onlyMatch(res, sku);
        if (!product) {
          // Several sizes: never guess — list them to be filled in.
          this.showMatches(res, sku);
          if (!this.filteredProducts.length) {
            this.closeProductList();
            this.showToast(this.translate.instant('purchase.pick_all_on'), 'error');
            return;
          }
          this.productSearch = sku;
          if (qty) this.showToast(this.translate.instant('sales.pick_which', { n: this.filteredProducts.length }), 'error');
          this.focusPick(Math.max(this.selectedIndex, 0));
          return;
        }
        if (qty) {
          this.addWithQty(product, qty);
          this.showToast(`${product.name} × ${qty}`, 'success');
          this.focusSearch();
          return;
        }
        this.addOrIncrement(product);
      },
      error: () => {
        this.scanInProgress = false;
        this.showToast(this.translate.instant('sales.not_found_sku', { sku }), 'error');
      }
    });
  }

  private addOrIncrement(product: any) {
    const existing = this.items.find(i => i.product_id === product.id);
    if (existing) {
      existing.quantity++;
      this.onQtyChange(existing);   // keep line + grand total in sync with the new qty
      this.showToast(`${product.name} × ${existing.quantity}`, 'success');
    } else {
      this.items.unshift(this.newLine(product));
      this.showToast(this.translate.instant('sales.added_named', { name: product.name }), 'success');
    }
  }

  private showToast(message: string, type: 'success' | 'error') {
    clearTimeout(this.toastTimer);
    this.scanToast = { message, type };
    this.toastTimer = setTimeout(() => { this.scanToast = null; }, 2500);
  }

  /** Click on a row. The other matches stay open so several can be picked. */
  selectProduct(product: any) {
    const idx = this.filteredProducts.indexOf(product);
    if (!this.items.find(i => i.product_id === product.id)) {
      this.items.unshift(this.newLine(product, +product._qty || 1));
      this.showToast(this.translate.instant('sales.added_named', { name: product.name }), 'success');
    }
    this.filteredProducts = this.filteredProducts.filter(p => p.id !== product.id);
    if (this.filteredProducts.length) {
      this.selectedIndex = Math.min(Math.max(idx, 0), this.filteredProducts.length - 1);
      this.searchInputRef?.nativeElement.focus();
    } else {
      this.closeProductList(true);
    }
  }

  onQtyChange(item: any) {
    const qty = +item.quantity || 0;
    item.total = +(qty * (+item.rate || 0)).toFixed(2);
  }

  onRateChange(item: any) {
    item.old_rate = null;
    this.onQtyChange(item);
  }

  onTotalChange(item: any) {
    const qty = +item.quantity || 0;
    item.rate = qty > 0 ? +((+item.total || 0) / qty).toFixed(4) : 0;
    item.old_rate = null;
  }

  removeRow(i: number) { this.items.splice(i, 1); }

  getTotal() {
    return this.items.reduce((a, b) => a + (+b.total || 0), 0);
  }

  getDue() {
    return Math.max(this.getTotal() - (+this.paid_amount! || 0), 0);
  }

  setFullPaid() {
    this.paid_amount = this.getTotal();
  }

  save() {
    // Quantities typed in the list but not added must not be lost: put them on
    // the sheet and stop, so the new total is seen before saving.
    if (this.pickedCount) {
      const n = this.pickedCount;
      this.commitPicks();
      this.toast.warning(this.translate.instant('purchase.pick_check_total', { n }));
      return;
    }
    if (!this.supplier_id || +this.supplier_id === 0) {
      this.toast.warning('Please select a supplier before saving.');
      return;
    }
    if (this.items.length === 0) {
      this.toast.warning('Please add at least one product.');
      return;
    }
    const paid = +this.paid_amount! || 0;
    if (paid < 0) {
      this.toast.warning('Paid amount cannot be negative.');
      return;
    }
    if (paid > this.getTotal()) {
      this.toast.warning('Paid amount cannot exceed the purchase total.');
      return;
    }
    const payload = {
      supplier_id: +this.supplier_id,
      paid_amount: paid,
      payment_method: this.payment_method,
      items: this.items.map(i => ({
        product_id: +i.product_id,
        quantity: +i.quantity,
        rate: +i.rate,
        unit_id: i.unit_id || null,
        expiry_date: i.expiry_date || null,
        new_sale_price: this.newSale(i),
      })),
      total_amount: this.getTotal()
    };
    this.toast.startSaving();
    this.api.post('/purchases/', payload).subscribe({
      next: () => {
        this.toast.stopSaving(); this.toast.success('Purchase Saved');
        const changed = payload.items.filter(x => x.new_sale_price).length;
        if (changed) this.toast.success(this.translate.instant('purchase.sp_updated', { n: changed }));
        this.items = [];
        this.supplier_id = 0;
        this.paid_amount = null;
        this.payment_method = 'CASH';
        this.searchInputRef.nativeElement.focus();
      },
      error: () => { this.toast.stopSaving(); this.toast.error('Failed to save purchase'); }
    });
  }
}
