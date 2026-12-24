import { VoiceSearchComponent } from '../../shared/components/voice-search/voice-search.component';
import { CameraScanComponent } from '../../shared/components/camera-scan/camera-scan.component';
import { ChangeDetectorRef, Component, OnInit, OnDestroy, AfterViewInit, DestroyRef, inject, HostListener, ViewChild, ViewChildren, QueryList, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../shared/services/toast.service';
import { Subject, EMPTY, forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { ConfirmService } from '../../shared/services/confirm.service';
import { BillDraftService, BillState, HeldBill } from '../../shared/services/bill-draft.service';
import { debounceTime, switchMap } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { localDateStr } from '../../shared/utils/date.utils';
import { TenantSettingsService } from '../../core/services/tenant-settings.service';
import { NumpadComponent } from '../../shared/components/numpad/numpad.component';
import { TourComponent, TourStep } from '../../shared/components/tour/tour.component';
import { AssetUrlPipe } from '../../shared/pipes/asset-url.pipe';

@Component({
  selector: 'app-sales',
  standalone: true,
  imports: [VoiceSearchComponent, CameraScanComponent, CommonModule, FormsModule, TranslatePipe, NumpadComponent, TourComponent, AssetUrlPipe],
  templateUrl: './sales.component.html',
  styleUrls: ['./sales.component.css']
})
export class SalesComponent implements OnInit, AfterViewInit, OnDestroy {
  private destroyRef = inject(DestroyRef);

  @ViewChild('searchInput') searchInputRef!: ElementRef<HTMLInputElement>;
  @ViewChildren('qtyInput') qtyInputs!: QueryList<ElementRef<HTMLInputElement>>;
  @ViewChild('ddSearch') ddSearchRef?: ElementRef<HTMLInputElement>;
  @ViewChildren('pickQty') pickInputs!: QueryList<ElementRef<HTMLInputElement>>;
  @ViewChildren('dpItem') dpItems!: QueryList<ElementRef<HTMLElement>>;

  customer_id: number = 0;
  /** Set while billing an online (client portal) order — sent with the sale
   *  so the order is marked delivered and linked to this invoice. */
  portalOrderId: number | null = null;
  private route = inject(ActivatedRoute);
  private cdr = inject(ChangeDetectorRef);
  paid_amount: number = 0;
  payment_method = 'CASH';
  discount: number = 0;
  delivery_date: string = localDateStr();

  /** Cash handed over by the customer — drives the change-due calculator. */
  cashReceived: number | null = null;
  /** True while a sale POST is in flight — blocks double submit. */
  saving = false;

  paymentMethods = [
    { value: 'CASH', label: 'Cash' },
    { value: 'BKASH', label: 'bKash' },
    { value: 'NAGAD', label: 'Nagad' },
    { value: 'CARD', label: 'Card' },
    { value: 'BANK', label: 'Bank' },
    { value: 'OTHER', label: 'Other' },
  ];

  // Dropdown
  selectedCustomer: any = null;
  ddOpen = false;
  ddQuery = '';
  ddResults: any[] = [];
  /** Keyboard-highlighted row in the customer dropdown; -1 = nothing chosen.
   *  Same convention as selectedIndex for the product list. */
  ddIndex = -1;

  // Phone search
  customerPhone = '';
  phoneResults: any[] = [];
  phoneNotFound = false;
  newCustomerName = '';
  /** Keyboard-highlighted row in the phone-lookup results. */
  phoneIndex = -1;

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

  // Mobile checkout bottom sheet (UI state only)
  sheetOpen = false;

  // Quick buttons: pinned products + recent best sellers
  quickProducts: any[] = [];
  quickPins: number[] = [];
  quickOpen = true;

  // Held bills + autosave (see BillDraftService)
  heldBills: HeldBill[] = [];
  heldOpen = false;
  private autosaveTimer: any;
  private lastSaved = '';

  // Customer's previous bill, offered for a one-click repeat
  lastSale: any = null;
  repeating = false;

  // Keyboard-shortcut help overlay (press ?)
  helpOpen = false;

  /* ── First-time guided tour ── */
  tourOpen = false;
  readonly tourSteps: TourStep[] = [
    { selectors: ['.cust-dd-box'], title: 'tour.s1_t', text: 'tour.s1_x' },
    { selectors: ['.search-input-row'], title: 'tour.s2_t', text: 'tour.s2_x' },
    { selectors: ['.quick-bar'], title: 'tour.s3_t', text: 'tour.s3_x' },
    { selectors: ['.items-card', '.mobile-items'], title: 'tour.s4_t', text: 'tour.s4_x' },
    { selectors: ['.right-col .summary-card', '.right-col', '.checkout-bar'], title: 'tour.s5_t', text: 'tour.s5_x' },
    { selectors: ['.action-bar .btn-primary', '.checkout-bar'], title: 'tour.s6_t', text: 'tour.s6_x' },
    { selectors: ['.bill-bar'], title: 'tour.s7_t', text: 'tour.s7_x' },
  ];
  startTour() { this.helpOpen = false; this.tourOpen = true; }
  endTour() {
    this.tourOpen = false;
    try { localStorage.setItem('tour.sales.done', '1'); } catch { /* ignore */ }
    this.searchInputRef?.nativeElement.focus();
  }

  /* ── Big number pad (phones) ── */
  pad: { title: string; value: number | null; prefix: string; decimals: boolean; quick: number[];
         apply: (n: number) => void; el: HTMLInputElement | null } | null = null;
  padOff = (() => { try { return localStorage.getItem('numpad.off') === '1'; } catch { return false; } })();

  openPad(ev: Event, kind: 'qty' | 'rate' | 'cash' | 'paid', item?: any) {
    if (this.padOff) return;
    const el = ev.target as HTMLInputElement;
    el?.blur();
    const t = (k: string) => this.translate.instant(k);
    const cfg = {
      qty:  { title: `${t('sales.col_qty')} · ${item?.product_name || ''}`, value: item?.quantity, prefix: '', quick: [1, 2, 3, 5, 10],
              apply: (n: number) => { item.quantity = n || 1; this.clampQuantity(item); } },
      rate: { title: `${t('sales.col_rate')} · ${item?.product_name || ''}`, value: item?.rate, prefix: '৳', quick: [],
              apply: (n: number) => { item.rate = n; item.rateEdited = true; } },
      cash: { title: t('sales.cash_received'), value: this.cashReceived, prefix: '৳', quick: this.tenderChips,
              apply: (n: number) => { this.cashReceived = n; this.onCashReceivedChange(); } },
      paid: { title: t('sales.paid_amount'), value: this.paid_amount, prefix: '৳', quick: [],
              apply: (n: number) => { this.paid_amount = n; } },
    }[kind];
    this.pad = { ...cfg, value: cfg.value ?? null, decimals: true, el };
  }
  padDone(n: number) { this.pad?.apply(n); this.pad = null; }
  padKeyboard() {
    const el = this.pad?.el;
    this.padOff = true;
    try { localStorage.setItem('numpad.off', '1'); } catch { /* ignore */ }
    this.pad = null;
    setTimeout(() => el?.focus(), 30);
  }
  padOn() {
    this.padOff = false;
    try { localStorage.removeItem('numpad.off'); } catch { /* ignore */ }
  }

  constructor(
    private api: ApiService,
    private toast: ToastService,
    private router: Router,
    private translate: TranslateService,
    private tenantSettings: TenantSettingsService,
    private drafts: BillDraftService,
    private confirmSvc: ConfirmService
  ) { }

  ngOnInit() {
    this.loadDdCustomers('');
    this.loadUnits();
    this.heldBills = this.drafts.listHeld();
    this.quickPins = this.drafts.loadPins();
    try { this.quickOpen = localStorage.getItem('pos.quick.open') !== '0'; } catch { /* ignore */ }
    this.loadQuick();
    const saved = this.drafts.loadCurrent();
    if (saved) {
      this.applyState(saved);
      this.toast.info(this.translate.instant('sales.draft_restored', { n: saved.items.length }));
    }
    const portalOrder = +(this.route.snapshot.queryParamMap.get('portal_order') || 0);
    if (portalOrder) this.loadPortalOrder(portalOrder);
    const fix = history.state?.correctBill;
    if (fix?.items?.length) {
      history.replaceState({ ...history.state, correctBill: null }, '');
      this.loadCorrection(fix);
    }
    this.autosaveTimer = setInterval(() => this.autosave(), 1500);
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
  }

  ngAfterViewInit() {
    // Auto-focus so scanner input lands here immediately
    this.searchInputRef.nativeElement.focus();
    let seen = true;
    try { seen = localStorage.getItem('tour.sales.done') === '1'; } catch { /* ignore */ }
    if (!seen) setTimeout(() => { this.tourOpen = true; }, 900);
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

  // ── Price tier ────────────────────────────────────────────
  // A WHOLESALE customer is billed at the product's wholesale price (where the
  // product has one); everyone else at the normal sale price. Each line keeps
  // both so switching customer can reprice it — unless the operator has typed
  // their own rate on that line, which is never overwritten.
  isWholesale(): boolean { return this.selectedCustomer?.price_tier === 'WHOLESALE'; }

  private tierRate(line: any): number {
    return this.isWholesale() && +line.wholesale_rate > 0 ? +line.wholesale_rate : +line.retail_rate;
  }

  private newLine(product: any): any {
    const line: any = {
      product_id: product.id,
      product_name: product.name,
      stock: product.current_stock,
      mrp: product.mrp ?? 0,
      quantity: 1,
      retail_rate: +product.sale_price || 0,
      wholesale_rate: +product.wholesale_price || 0,
      // Average cost per base unit; null when this role may not see cost
      // (then the below-cost warning simply doesn't show).
      cost: product.average_cost == null ? null : +product.average_cost,
      rateEdited: false,
    };
    line.rate = this.tierRate(line);
    return line;
  }

  /** Cost of one unit of this line (average cost × unit factor), or 0. */
  lineCost(line: any): number {
    return (+line.cost || 0) * (+line.factor || 1);
  }

  /** True when the line's rate is below the product's average cost. Only a
   *  warning: the sale still goes through (e.g. clearance stock). */
  belowCost(line: any): boolean {
    const cost = this.lineCost(line);
    return cost > 0 && +line.rate < cost - 0.005;
  }

  /** Re-apply tier prices after the customer changes; returns lines changed. */
  private repriceLines(): number {
    let changed = 0;
    for (const line of this.items) {
      if (line.rateEdited) continue;
      const rate = this.tierRate(line);
      if (rate !== +line.rate) { line.rate = rate; changed++; }
    }
    return changed;
  }

  /** Units this product can be sold in: base (factor 1) + configured. */
  private buildUnitOptions(product: any): any[] {
    if (!product?.base_unit_id) return [];
    const opts: any[] = [{ id: product.base_unit_id, name: this.unitsMap[product.base_unit_id] || 'base', factor: 1 }];
    for (const u of (product.units || [])) {
      opts.push({ id: u.unit_id, name: this.unitsMap[u.unit_id] || '', factor: u.factor });
    }
    return opts;
  }

  /** Attach unit dropdown state (options, chosen unit, factor) to a line. */
  private applyLineUnits(item: any, product: any) {
    item.unitOptions = this.buildUnitOptions(product);
    item.unit_id = product.sale_unit_id || product.base_unit_id || null;
    item.factor = this.lineFactor(item);
    item.unit_label = item.unit_id ? (this.unitsMap[item.unit_id] || '') : '';
  }

  private lineFactor(item: any): number {
    const opt = (item.unitOptions || []).find((o: any) => o.id === +item.unit_id);
    return opt ? (+opt.factor || 1) : 1;
  }

  /** Max quantity sellable in the line's current unit (stock is in base). */
  maxUnitQty(item: any): number {
    const f = +item.factor || 1;
    return Math.floor((+item.stock || 0) / f);
  }

  onLineUnitChange(item: any) {
    item.factor = this.lineFactor(item);
    item.unit_label = item.unit_id ? (this.unitsMap[item.unit_id] || '') : '';
    this.clampQuantity(item);
  }

  ngOnDestroy() {
    clearInterval(this.autosaveTimer);
    this.autosave();
    clearTimeout(this.toastTimer);
  }

  // Cashier keyboard shortcuts + keypress-to-search routing.
  //   F2 → jump to product search · F4 → open customer picker
  //   F8 → mark fully paid · F9 → complete sale
  @HostListener('document:keydown', ['$event'])
  onGlobalKey(event: KeyboardEvent) {
    if (event.key === 'F6') { event.preventDefault(); this.holdBill(); return; }
    if (event.key === 'Escape' && this.helpOpen) { this.helpOpen = false; return; }
    const helpTag = (event.target as HTMLElement)?.tagName;
    if (event.key === '?' && helpTag !== 'INPUT' && helpTag !== 'TEXTAREA' && helpTag !== 'SELECT') {
      event.preventDefault(); this.helpOpen = !this.helpOpen; return;
    }
    // A modified key is never ours. It belongs to the browser (Ctrl+P), the OS
    // (Alt+F4 — which would otherwise ALSO fire our F4 handler on its way out),
    // or to a local handler such as Alt+↑/↓ row movement in the qty column.
    // Without this the single-char router at the bottom swallowed Ctrl+P, Alt+D
    // and friends too, and typed them into the search box.
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    // F2 works even while another field has focus — that is the whole point of
    // it. The single-char router below only fires when focus is nowhere, so
    // without this there was no way back to the search box from, say, the
    // discount field except reaching for the mouse.
    if (event.key === 'F2') { event.preventDefault(); this.focusSearch(); return; }
    if (event.key === 'F9') { event.preventDefault(); this.submit(); return; }
    if (event.key === 'F8') { event.preventDefault(); this.setFullPaid(); return; }
    if (event.key === 'F4') { event.preventDefault(); this.openDropdown(); return; }
    const tag = (document.activeElement as HTMLElement)?.tagName?.toLowerCase();
    const isInputFocused = tag === 'input' || tag === 'select' || tag === 'textarea';
    if (!isInputFocused && event.key.length === 1) {
      this.searchInputRef.nativeElement.focus();
    }
  }

  // ── Cashier helpers: payable / full-pay / change calculator ──
  get payable(): number {
    return Math.max(0, this.getTotal() - (this.discount || 0));
  }

  /**
   * Park focus back on the product search box.
   *
   * This is the single rule that keeps a barcode scanner safe. A scanner is just
   * a very fast keyboard that ends with Enter, so whenever an interaction
   * finishes — customer picked, F8 pressed, dropdown dismissed — focus has to
   * come back here. Otherwise the next scan types a barcode into the discount or
   * cash-received field, which is the classic POS data-corruption bug.
   */
  private focusSearch() {
    setTimeout(() => {
      const el = this.searchInputRef?.nativeElement;
      el?.focus();
      // Select whatever is sitting there so the next keystroke replaces it. On
      // F2 the box often still holds a half-typed term the cashier abandoned.
      el?.select();
    }, 0);
  }

  /**
   * The qty inputs that are actually on screen.
   *
   * The line list is rendered TWICE — the desktop table and the mobile item
   * cards — and both mark their input `#qtyInput`, so the ViewChildren query
   * returns two refs per line. Anything that moves focus has to filter to the
   * live layout first, or focus lands in the `display:none` copy and vanishes.
   */
  private visibleQtyInputs(): HTMLInputElement[] {
    return this.qtyInputs
      .toArray()
      .map(r => r.nativeElement)
      .filter(el => el.offsetParent !== null);
  }

  /** Focus the first on-screen qty box — used right after a line is added. */
  private focusFirstQty(delay = 0) {
    setTimeout(() => {
      const el = this.visibleQtyInputs()[0];
      el?.focus();
      el?.select();
    }, delay);
  }

  /** One tap / F8: customer pays the exact bill. */
  setFullPaid() {
    this.paid_amount = this.payable;
    this.cashReceived = this.payable;
    this.focusSearch();
  }

  /** Cash tender chips: note handed over (e.g. ৳500/৳1000). */
  setCashReceived(amount: number) {
    this.cashReceived = amount;
    // Paid can never exceed the bill — extra is change to hand back.
    this.paid_amount = Math.min(amount, this.payable);
  }

  onCashReceivedChange() {
    const cash = this.cashReceived || 0;
    this.paid_amount = Math.min(cash, this.payable);
  }

  /** ফেরত — cash to hand back when tender exceeds the bill. */
  get changeDue(): number {
    return Math.max(0, (this.cashReceived || 0) - this.payable);
  }

  /** Sensible note denominations ≥ payable for quick-tender chips. */
  get tenderChips(): number[] {
    const p = this.payable;
    if (p <= 0) return [];
    const notes = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
    const ups = notes.filter(n => n > p).slice(0, 2);
    return ups;
  }

  // ── Dropdown ──────────────────────────────────────────────
  loadDdCustomers(q: string) {
    const url = q.trim()
      ? `/customers/?search=${encodeURIComponent(q.trim())}&page=1&page_size=10`
      : `/customers/?page=1&page_size=10`;
    this.api.get(url).subscribe({
      next: (res: any) => {
        this.ddResults = res.data ?? res;
        // Only auto-highlight an unambiguous single hit, so Enter can never pick
        // the wrong customer off a list. Same rule as the product search.
        this.ddIndex = this.ddResults.length === 1 ? 0 : -1;
      },
      error: () => {}
    });
  }

  openDropdown() {
    this.ddOpen = true;
    this.ddQuery = '';
    this.ddIndex = -1;
    this.loadDdCustomers('');
    // Focus the panel's own search box: without this the list opens but is
    // unreachable without a mouse, and a customer is mandatory to submit.
    setTimeout(() => this.ddSearchRef?.nativeElement.focus(), 0);
  }

  closeDropdown() {
    this.ddOpen = false;
    this.ddIndex = -1;
    this.focusSearch();
  }

  /** Arrow/Enter/Escape inside the customer dropdown — deliberately the same
   *  shape as onKeyDown()'s product-list handling so both lists feel identical. */
  onDdKeyDown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (this.ddResults.length) {
        this.ddIndex = this.ddIndex < this.ddResults.length - 1 ? this.ddIndex + 1 : 0;
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (this.ddResults.length) {
        this.ddIndex = this.ddIndex > 0 ? this.ddIndex - 1 : this.ddResults.length - 1;
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (this.ddIndex >= 0 && this.ddResults[this.ddIndex]) {
        this.pickCustomer(this.ddResults[this.ddIndex]);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.closeDropdown();
    }
  }

  /** Same navigation for the phone-lookup result list. */
  onPhoneKeyDown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (this.phoneResults.length) {
        this.phoneIndex = this.phoneIndex < this.phoneResults.length - 1 ? this.phoneIndex + 1 : 0;
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (this.phoneResults.length) {
        this.phoneIndex = this.phoneIndex > 0 ? this.phoneIndex - 1 : this.phoneResults.length - 1;
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (this.phoneIndex >= 0 && this.phoneResults[this.phoneIndex]) {
        const picked = this.phoneResults[this.phoneIndex];
        this.clearPhone();
        this.pickCustomer(picked);
      }
    }
  }

  /**
   * Qty column keys.
   *
   * Plain ↑/↓ are left alone on purpose: on a number input they step the
   * quantity, which a cashier uses constantly. Row-to-row movement is therefore
   * Alt+↑/↓. Enter goes back to the search box, which is the real cashier loop —
   * scan → qty → scan → qty — so the till never needs a mouse between items.
   */
  onQtyKeyDown(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.focusSearch();
      return;
    }
    if (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      // Position is derived from the event target, not from the template's
      // *ngFor index: that index counts rows in one layout while the query
      // holds inputs from both, so the two disagree on the last row.
      const rows = this.visibleQtyInputs();
      const from = rows.indexOf(event.target as HTMLInputElement);
      if (from === -1) return;
      const next = event.key === 'ArrowDown' ? from + 1 : from - 1;
      if (next >= 0 && next < rows.length) {
        // focus() first, select() only as a bonus: on <input type="number"> the
        // selection APIs do not apply, so select() alone is a no-op in some
        // browsers and focus would never have moved — the whole point here.
        rows[next].focus();
        rows[next].select();
      }
    }
  }

  onDdFocusOut(event: FocusEvent) {
    const wrap = (event.currentTarget as HTMLElement);
    if (!wrap.contains(event.relatedTarget as Node)) {
      this.ddOpen = false;
    }
  }

  onDdSearch(q: string) { this.loadDdCustomers(q); }

  // ── New customer from inside the picker ───────────────────
  newCustOpen = false;
  ncSaving = false;
  newCust = { name: '', phone: '', address: '' };

  /** What was typed in the picker goes into the right box: digits → phone, else name. */
  openNewCustomer() {
    const q = (this.ddQuery || '').trim();
    const isPhone = /^[+\d][\d\s-]{2,}$/.test(q);
    this.newCust = { name: isPhone ? '' : q, phone: isPhone ? q : '', address: '' };
    this.newCustOpen = true;
  }

  saveNewCustomer() {
    if (!this.newCust.name.trim() || this.ncSaving) return;
    this.ncSaving = true;
    const payload = { name: this.newCust.name.trim(), phone: this.newCust.phone.trim() || null,
                      address: this.newCust.address.trim(), credit_limit: 0, opening_due: 0 };
    this.api.post('/customers/', payload).subscribe({
      next: (res: any) => {
        this.ncSaving = false;
        this.newCustOpen = false;
        this.toast.success(this.translate.instant('sales.customer_added', { name: payload.name }));
        this.pickCustomer(res);
        this.loadDdCustomers('');
      },
      error: () => { this.ncSaving = false; },   // the error toast says why (e.g. phone already used)
    });
  }

  /**
   * One-tap "Walk-in Customer" pick for quick cash sales.
   *
   * Every sale is still booked against a real customer_id (submit() enforces
   * that, and the backend needs the FK) — this just removes the search/create
   * friction for the common case by finding-or-creating one canonical
   * "Walk-in Customer" record and reusing it. The name is a fixed English
   * string regardless of UI language so switching বাংলা/English never spawns
   * a second duplicate customer; only the button label is translated.
   */
  private static readonly WALK_IN_NAME = 'Walk-in Customer';
  private walkInCustomer: any = null;

  pickWalkIn() {
    if (this.walkInCustomer) { this.pickCustomer(this.walkInCustomer); return; }
    this.api.get(`/customers/?name=${encodeURIComponent(SalesComponent.WALK_IN_NAME)}&page=1&page_size=1`).subscribe({
      next: (res: any) => {
        const list = res.data ?? res;
        if (list?.length) {
          this.walkInCustomer = list[0];
          this.pickCustomer(this.walkInCustomer);
        } else {
          this.api.post('/customers/', { name: SalesComponent.WALK_IN_NAME, phone: '', address: '', credit_limit: 0, opening_due: 0 }).subscribe({
            next: (created: any) => {
              this.walkInCustomer = created;
              this.pickCustomer(created);
            },
            error: () => this.toast.error(this.translate.instant('sales.customer_add_failed'))
          });
        }
      },
      error: () => this.toast.error(this.translate.instant('sales.customer_add_failed'))
    });
  }

  pickCustomer(c: any | null) {
    this.selectedCustomer = c;
    this.customer_id = c ? c.id : 0;
    this.loadLastSale(c);
    if (this.repriceLines() > 0 && c) {
      this.toast.info(this.translate.instant('sales.repriced', { name: c.name }));
    }
    this.ddOpen = false;
    this.ddQuery = '';
    this.ddIndex = -1;
    this.phoneIndex = -1;
    this.focusSearch();
  }

  // ── Phone search ──────────────────────────────────────────
  onPhoneChange(phone: string) {
    this.phoneResults = [];
    this.phoneNotFound = false;
    this.newCustomerName = '';
    this.phoneIndex = -1;
    if (phone.trim().length < 3) return;
    this.api.get(`/customers/?phone=${encodeURIComponent(phone.trim())}&page=1&page_size=10`).subscribe({
      next: (res: any) => {
        const list = res.data ?? res;
        this.phoneResults = list;
        this.phoneIndex = list.length === 1 ? 0 : -1;
        if (!list.length) this.phoneNotFound = true;
      },
      error: () => {}
    });
  }

  clearPhone() {
    this.customerPhone = '';
    this.phoneResults = [];
    this.phoneNotFound = false;
    this.newCustomerName = '';
    this.phoneIndex = -1;
  }

  savePhoneCustomer() {
    const payload = { name: this.newCustomerName.trim(), phone: this.customerPhone.trim(), address: '', credit_limit: 0, opening_due: 0 };
    this.api.post('/customers/', payload).subscribe({
      next: (res: any) => {
        this.toast.success(this.translate.instant('sales.customer_added', { name: payload.name }));
        this.pickCustomer(res);
        this.clearPhone();
        this.loadDdCustomers('');
      },
      error: () => { this.toast.error(this.translate.instant('sales.customer_add_failed')); }
    });
  }

  onSearchChange(value: string) {
    this.selectedIndex = -1;
    const { term } = this.parseSearch(value);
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
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (this.filteredProducts.length) {
        this.selectedIndex = this.selectedIndex < this.filteredProducts.length - 1
          ? this.selectedIndex + 1 : 0;
        this.revealSelected();
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (this.filteredProducts.length) {
        this.selectedIndex = this.selectedIndex > 0
          ? this.selectedIndex - 1 : this.filteredProducts.length - 1;
        this.revealSelected();
      }
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      // Ctrl+Enter: put the typed quantities on the bill; with none typed,
      // close the list and go to the bill's quantities.
      event.preventDefault();
      if (this.pickedCount) this.commitPicks(); else this.closeProductList(true);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const { term, qty } = this.parseSearch(this.productSearch);
      const listIsCurrent = this.filteredProducts.length > 0 && term === this.listFor;
      if (listIsCurrent && !qty) {
        // One match goes straight to the bill; several → type each quantity.
        if (this.filteredProducts.length === 1) this.selectProduct(this.filteredProducts[0]);
        else this.focusPick(Math.max(this.selectedIndex, 0));
      } else if (term.length >= 2) {
        // Barcode scanner, a fast typist, or "snic 40 *24": look it up now,
        // bypassing the debounce.
        this.scanInProgress = true;
        this.productSearch = '';
        this.filteredProducts = this.pickedRows();
        this.searching = false;
        this.searchSubject.next(''); // cancel any pending debounced search
        this.lookupBarcode(term, qty);
      } else if (this.pickedCount) {
        this.focusPick(0);
      }
    } else if (event.key === 'Escape') {
      this.closeProductList();
    }
  }

  // ── Fast entry: quantities typed right in the search list ─
  /** "snic 40 *24" → { term: "snic 40", qty: 24 }. */
  private parseSearch(text: string): { term: string; qty: number } {
    const m = /^(.*?)\s*[*×]\s*(\d*\.?\d*)\s*$/.exec(text || '');
    return m ? { term: m[1].trim(), qty: +m[2] || 0 } : { term: (text || '').trim(), qty: 0 };
  }

  /** Search, with what this customer took last time (not for walk-in sales). */
  private searchProducts(term: string) {
    const c = this.selectedCustomer;
    const params: any = { q: term };
    if (c?.id && c.name !== SalesComponent.WALK_IN_NAME) params.customer_id = c.id;
    return this.api.get('/products/search', params);
  }

  /** Rows with a quantity typed but not yet on the bill. */
  private pickedRows(): any[] { return this.filteredProducts.filter(p => +p._qty > 0); }
  get pickedCount(): number { return this.pickedRows().length; }

  /** Open the list for `term`. Rows already given a quantity stay on top, so
   *  several products can be searched before adding them all at once. Products
   *  already on the bill are left out. */
  private showMatches(res: any[], term: string) {
    const kept = this.pickedRows();
    const fresh = (res || []).filter((p: any) =>
      !this.items.some(i => i.product_id === p.id) && !kept.some(k => k.id === p.id));
    fresh.forEach(p => this.preparePick(p));
    this.filteredProducts = [...kept, ...fresh];
    this.listFor = term;
    this.selectedIndex = this.filteredProducts.length === 1 ? 0 : (kept.length && fresh.length ? kept.length : -1);
  }

  /** What the row shows: size badge, unit, price for this customer, last time. */
  private preparePick(p: any) {
    const line = this.newLine(p);
    this.applyLineUnits(line, p);
    const size = /(\d+(?:\.\d+)?)\s*(kg|gms?|gram|gr|g|ml|ltr|l)(?![a-z])/i.exec(p.name || '');
    p._size = size ? size[1] + size[2].toLowerCase().replace(/^(gms?|gram|gr)$/, 'g').replace('ltr', 'l') : '';
    p._unit = line.unit_label;
    p._rate = line.rate;
    p._max = this.maxUnitQty(line);
    p._qty = null;
    // Last time is stored per base unit; offer it only if it is a whole number
    // of the unit this line will be sold in.
    const f = +line.factor || 1;
    const last = +(((+p.last_qty || 0) / f).toFixed(3));
    p._last = last > 0 && Number.isInteger(last) ? last : 0;
    p._lastRate = (+p.last_rate || 0) * f;
  }

  /** Move to a row's quantity box. Rows already on screen are focused at once,
   *  not on a timer: a fast typist's next digits must land in the new box. */
  private focusPick(from: number, step = 1) {
    const go = (): boolean => {
      const boxes = this.pickInputs?.toArray().map(r => r.nativeElement) || [];
      if (boxes.length !== this.filteredProducts.length) return false;   // not drawn yet
      for (let i = from; i >= 0 && i < boxes.length; i += step) {
        if (boxes[i].disabled) continue;
        this.selectedIndex = i;
        boxes[i].focus();
        boxes[i].select();
        boxes[i].scrollIntoView({ block: 'nearest' });
        return true;
      }
      if (step < 0) this.searchInputRef?.nativeElement.focus();
      return true;
    };
    if (!go()) { this.cdr.detectChanges(); go(); }
  }

  onPickInput(p: any, el: HTMLInputElement) {
    const clean = el.value.replace(/[^\d.]/g, '');
    if (clean !== el.value) el.value = clean;
    p._qty = clean ? +clean : null;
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
        this.scanInProgress = true;
        this.lookupBarcode(code);
        return;
      }
      const last = !this.filteredProducts.slice(i + 1).some(x => x._max >= 1);
      if (event.ctrlKey || event.metaKey || last) this.commitPicks();
      else this.focusPick(i + 1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.focusPick(i + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.focusPick(i - 1, -1);
    } else if (event.key === ' ') {
      event.preventDefault();
      this.useLast(p);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.closeProductList();
    }
  }

  /** Space / tap on "last time": the quantity this customer took before. */
  useLast(p: any) {
    if (p._last > 0) p._qty = Math.min(p._last, p._max);
  }

  stepPick(p: any, by: number) {
    const n = Math.max(0, Math.min(p._max, (+p._qty || 0) + by));
    p._qty = n || null;
  }

  /** Put every typed quantity on the bill, then back to search for the next. */
  commitPicks(): boolean {
    const rows = this.pickedRows();
    if (!rows.length) {
      this.showToast(this.translate.instant('sales.pick_none'), 'error');
      this.focusPick(0);
      return false;
    }
    // Last first: lines are added on top, so the bill keeps the list's order.
    const added = [...rows].reverse().filter(p => this.addWithQty(p, +p._qty)).length;
    rows.forEach(p => p._qty = null);
    this.closeProductList();
    // The box is cleared on the next render; clear it now so text typed
    // straight away is not joined to the old search.
    if (this.searchInputRef) this.searchInputRef.nativeElement.value = '';
    if (added === rows.length) this.showToast(this.translate.instant('sales.pick_added', { n: added }), 'success');
    return added > 0;
  }

  /** Add `qty` of a product, or that many more if it is already on the bill. */
  private addWithQty(product: any, qty: number): boolean {
    let line = this.items.find(i => i.product_id === product.id);
    const isNew = !line;
    if (!line) {
      line = this.newLine(product);
      this.applyLineUnits(line, product);
      line.quantity = 0;
    }
    const max = this.maxUnitQty(line);
    if (max < 1) {
      this.showToast(this.translate.instant('sales.out_of_stock_named', { name: product.name }), 'error');
      return false;
    }
    line.quantity = (+line.quantity || 0) + qty;
    const over = line.quantity > max;
    this.clampQuantity(line);   // says so when stock caps it
    if (isNew) this.items.unshift(line);
    return !over;
  }

  /** The one product meant by `term`: a barcode hit, a lone match, or the only
   *  match whose size is exactly a number typed ("40" → 40g, not 140g). */
  private onlyMatch(res: any[], term: string): any | null {
    const byCode = res.find(p => p.barcode === term);
    if (byCode) return byCode;
    if (res.length === 1) return res[0];
    const nums = term.split(/\s+/).slice(1).map(w => parseFloat(w)).filter(n => n > 0);
    const sized = res.filter(p => {
      const m = /(\d+(?:\.\d+)?)\s*(?:kg|gms?|gram|gr|g|ml|ltr|l)(?![a-z])/i.exec(p.name || '');
      return m && nums.includes(+m[1]);
    });
    return sized.length === 1 ? sized[0] : null;
  }

  /**
   * Keep the arrow-key highlight inside the scrollable dropdown.
   *
   * The panel is capped in height and the API returns up to 15 matches, so
   * without this the highlight walked off the bottom and the cashier was
   * arrowing blind — the list itself never moved. `block: 'nearest'` scrolls the
   * minimum needed, so the panel does not jump when the row is already visible.
   */
  private revealSelected() {
    const el = this.dpItems?.toArray()[this.selectedIndex]?.nativeElement;
    el?.scrollIntoView({ block: 'nearest' });
  }

  /** 📷 camera scan → same path as a hardware scanner's Enter. */
  onCameraScan(code: string) {
    this.scanInProgress = true;
    this.productSearch = '';
    this.filteredProducts = this.pickedRows();
    this.lookupBarcode(code);
  }

  private lookupBarcode(sku: string, qty = 0) {
    this.searchProducts(sku).subscribe({
      next: (res: any) => {
        this.scanInProgress = false;
        this.searching = false;
        this.filteredProducts = this.pickedRows();
        if (!res?.length) {
          this.showToast(this.translate.instant('sales.not_found_sku', { sku }), 'error');
          return;
        }
        const product = this.onlyMatch(res, sku);
        if (!product) {
          // Several sizes: never guess — list them for the cashier to fill in.
          this.showMatches(res, sku);
          if (!this.filteredProducts.length) {
            this.closeProductList();
            this.showToast(this.translate.instant('sales.pick_all_on_bill'), 'error');
            return;
          }
          this.productSearch = sku;
          if (qty) this.showToast(this.translate.instant('sales.pick_which', { n: this.filteredProducts.length }), 'error');
          this.focusPick(Math.max(this.selectedIndex, 0));
          return;
        }
        if (qty) {
          if (this.addWithQty(product, qty)) {
            this.showToast(`${product.name} × ${qty}`, 'success');
          }
          this.focusSearch();
          return;
        }
        this.addOrIncrement(product);
      },
      error: () => {
        this.scanInProgress = false;
        this.searching = false;
        this.filteredProducts = this.pickedRows();
        this.showToast(this.translate.instant('sales.not_found_sku', { sku }), 'error');
      }
    });
  }

  private addOrIncrement(product: any) {
    if (product.current_stock <= 0) {
      this.showToast(this.translate.instant('sales.out_of_stock_named', { name: product.name }), 'error');
      return;
    }
    const existing = this.items.find(i => i.product_id === product.id);
    if (existing) {
      // Stock is in base units; the line may be in a bigger unit (a Box of 12).
      const max = this.maxUnitQty(existing);
      if (existing.quantity >= max) {
        this.showToast(this.translate.instant('sales.max_stock_reached', { name: product.name, max, unit: existing.unit_label || '' }), 'error');
        return;
      }
      existing.quantity++;
      this.showToast(`${product.name} × ${existing.quantity}`, 'success');
    } else {
      const line: any = this.newLine(product);
      this.applyLineUnits(line, product);
      this.items.unshift(line);
      this.showToast(this.translate.instant('sales.added_named', { name: product.name }), 'success');
      this.focusFirstQty();
    }
  }

  clampQuantity(item: any) {
    if (item.quantity < 1) item.quantity = 1;
    // Stock is kept in base units; cap the qty by how many of the line's unit
    // fit in the available base stock (e.g. 100 pcs = 8 boxes of 12).
    const max = this.maxUnitQty(item);
    if (item.quantity > max) {
      item.quantity = max;
      this.showToast(this.translate.instant('sales.max_stock_for', { name: item.product_name, max, unit: item.unit_label || '' }), 'error');
    }
  }

  private showToast(message: string, type: 'success' | 'error') {
    clearTimeout(this.toastTimer);
    this.scanToast = { message, type };
    this.toastTimer = setTimeout(() => { this.scanToast = null; }, 2500);
  }

  selectProduct(product: any) {
    if (product.current_stock <= 0) {
      this.toast.error(this.translate.instant('sales.out_of_stock_dot', { name: product.name }));
      return;
    }
    const idx = this.filteredProducts.indexOf(product);
    if (!this.items.find(i => i.product_id === product.id)) {
      const line: any = this.newLine(product);
      this.applyLineUnits(line, product);
      if (+product._qty > 0) { line.quantity = +product._qty; this.clampQuantity(line); }
      this.items.unshift(line);
      this.showToast(this.translate.instant('sales.added_named', { name: product.name }), 'success');
    }
    // Keep the other matches open so several can be picked from one search;
    // the one just added drops out of the list.
    this.filteredProducts = this.filteredProducts.filter(p => p.id !== product.id);
    if (this.filteredProducts.length) {
      this.selectedIndex = Math.min(Math.max(idx, 0), this.filteredProducts.length - 1);
      this.searchInputRef?.nativeElement.focus();
    } else {
      this.closeProductList(true);
    }
  }

  /** Close the search results (✕ button or Ctrl+Enter). */
  closeProductList(focusQty = false) {
    this.filteredProducts = [];
    this.listFor = '';
    this.productSearch = '';
    this.selectedIndex = -1;
    this.searching = false;
    this.searchSubject.next('');
    if (focusQty && this.items.length) this.focusFirstQty(50);
    else this.searchInputRef?.nativeElement.focus();
  }


  removeRow(i: number) { this.items.splice(i, 1); }

  // ── Mobile: swipe-left-to-delete on item cards ────────────
  // A committed swipe (more horizontal than vertical movement, past a small
  // dead zone) drags the card to reveal a red delete action underneath;
  // everything short of that — a tap on the qty stepper, a vertical scroll —
  // passes through untouched because swipeDragging never flips true.
  private readonly SWIPE_REVEAL = 76;
  private swipeStartX = 0;
  private swipeStartY = 0;
  swipingIndex = -1;
  swipeDragging = false;
  openSwipeIndex = -1;

  onSwipeStart(event: TouchEvent, i: number) {
    if (event.touches.length !== 1) return;
    // Only one card is ever open at a time — starting a new gesture elsewhere
    // closes whichever card was left revealed.
    if (this.openSwipeIndex !== -1 && this.openSwipeIndex !== i) {
      const prev = this.items[this.openSwipeIndex];
      if (prev) prev._dx = 0;
      this.openSwipeIndex = -1;
    }
    this.swipingIndex = i;
    this.swipeStartX = event.touches[0].clientX;
    this.swipeStartY = event.touches[0].clientY;
    this.swipeDragging = false;
  }

  onSwipeMove(event: TouchEvent, item: any, i: number) {
    if (this.swipingIndex !== i) return;
    const dx = event.touches[0].clientX - this.swipeStartX;
    const dy = event.touches[0].clientY - this.swipeStartY;
    if (!this.swipeDragging) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) >= Math.abs(dx)) { this.swipingIndex = -1; return; } // vertical scroll wins
      this.swipeDragging = true;
    }
    event.preventDefault();
    const base = this.openSwipeIndex === i ? -this.SWIPE_REVEAL : 0;
    item._dx = Math.max(-this.SWIPE_REVEAL, Math.min(0, base + dx));
  }

  onSwipeEnd(item: any, i: number) {
    if (this.swipingIndex !== i) return;
    this.swipingIndex = -1;
    if (!this.swipeDragging) return;
    this.swipeDragging = false;
    const open = (item._dx ?? 0) < -this.SWIPE_REVEAL * 0.4;
    item._dx = open ? -this.SWIPE_REVEAL : 0;
    this.openSwipeIndex = open ? i : -1;
  }

  /** Delete tapped from the revealed swipe action. */
  removeRowSwiped(i: number) {
    this.openSwipeIndex = -1;
    this.removeRow(i);
  }

  getTotal(): number {
    return this.items.reduce((sum, i) => sum + (i.quantity * i.rate), 0);
  }

  // ── Mobile checkout sheet (UI only) ───────────────────────
  /** Mobile sheet: rarely used fields (delivery date) stay folded. */
  sheetMore = false;

  openSheet()  { this.sheetOpen = true; }

  // ── Quick buttons ─────────────────────────────────────────
  loadQuick() {
    this.api.get('/products/quick', { ids: this.quickPins.join(','), limit: 12 }).subscribe({
      next: (res: any) => this.quickProducts = res || [],
      error: () => this.quickProducts = [],
    });
  }

  /** Tap a quick button: add it, or one more if it is already on the bill. */
  quickAdd(p: any) {
    const line = this.items.find(i => i.product_id === p.id);
    if (line) {
      line.quantity = (+line.quantity || 0) + 1;
      this.clampQuantity(line);
      this.showToast(`${p.name} × ${line.quantity}`, 'success');
      return;
    }
    this.selectProduct(p);
  }

  isPinned(id: number): boolean { return this.quickPins.includes(id); }

  togglePin(p: any, event?: Event) {
    event?.stopPropagation();
    event?.preventDefault();
    this.quickPins = this.isPinned(p.id) ? this.quickPins.filter(x => x !== p.id) : [...this.quickPins, p.id];
    this.drafts.savePins(this.quickPins);
    this.toast.info(this.translate.instant(this.isPinned(p.id) ? 'sales.quick_pinned' : 'sales.quick_unpinned', { name: p.name }));
    this.loadQuick();
  }

  toggleQuick() {
    this.quickOpen = !this.quickOpen;
    try { localStorage.setItem('pos.quick.open', this.quickOpen ? '1' : '0'); } catch { /* ignore */ }
  }

  /** One tap: cash, paid in full, save. */
  quickCashSale() {
    if (this.saving || this.flushPicks() || !this.items.length) return;
    this.payment_method = 'CASH';
    this.paid_amount = this.payable;
    this.cashReceived = this.payable;
    this.submit();
  }
  closeSheet() { this.sheetOpen = false; }

  /** Quantities typed in the list but not added must not be lost on save: put
   *  them on the bill and stop, so the new total is seen before saving. */
  private flushPicks(): boolean {
    if (!this.pickedCount) return false;
    const n = this.pickedCount;
    this.commitPicks();
    this.toast.warning(this.translate.instant('sales.pick_check_total', { n }));
    return true;
  }

  itemCount(): number {
    return this.items.reduce((sum, i) => sum + (+i.quantity || 0), 0);
  }

  submit() {
    if (this.saving) return;   // block double-click / repeated F9
    if (this.flushPicks()) return;
    // Every sale must be booked against a registered customer
    if (!this.customer_id || this.customer_id <= 0) {
      this.toast.warning(this.translate.instant('sales.select_customer_first'));
      return;
    }
    if (this.items.length === 0) {
      this.toast.warning(this.translate.instant('sales.add_at_least_one'));
      return;
    }

    const payload: any = {
      customer_id: +this.customer_id,
      paid_amount: +this.paid_amount,
      payment_method: this.payment_method,
      discount: +this.discount,
      items: this.items.map(i => ({
        product_id: +i.product_id,
        quantity: +i.quantity,
        rate: +i.rate,
        unit_id: i.unit_id || null
      }))
    };

    if (this.delivery_date) {
      payload.delivery_date = this.delivery_date;
    }
    if (this.portalOrderId) payload.portal_order_id = this.portalOrderId;

    this.saving = true;
    this.toast.startSaving();
    this.api.post('/sales/', payload).subscribe({
      next: (res: any) => {
        this.saving = false;
        this.toast.stopSaving();
        this.resetBill();
        this.loadQuick();
        this.drafts.clearCurrent();
        this.lastSaved = '';
        // "Auto-print after sale" — the toggle was previously ignored and every
        // sale navigated with ?print=1 unconditionally, so it fired regardless
        // of the setting.
        this.tenantSettings.getSettings().subscribe({
          next: (s) => this.goToInvoice(res.id, s.options.auto_print),
          error: () => this.goToInvoice(res.id, false),
        });
      },
      error: (err) => {
        this.saving = false;
        this.toast.stopSaving();
        this.toast.error(err?.error?.detail || this.translate.instant('sales.submit_failed'));
      }
    });
  }

  // ── Autosave / hold ───────────────────────────────────────
  private captureState(): BillState {
    return {
      selectedCustomer: this.selectedCustomer,
      items: this.items,
      discount: +this.discount || 0,
      paid_amount: +this.paid_amount || 0,
      payment_method: this.payment_method,
      delivery_date: this.delivery_date,
      portal_order_id: this.portalOrderId,
    };
  }

  private applyState(s: BillState) {
    this.selectedCustomer = s.selectedCustomer || null;
    this.customer_id = s.selectedCustomer?.id || 0;
    this.items = s.items || [];
    this.discount = s.discount || 0;
    this.paid_amount = s.paid_amount || 0;
    this.payment_method = s.payment_method || 'CASH';
    this.delivery_date = s.delivery_date || localDateStr();
    this.portalOrderId = s.portal_order_id ?? null;
    this.cashReceived = null;
    this.loadLastSale(this.selectedCustomer);
  }

  /** Clear the screen for the next bill (does not touch held bills). */
  resetBill() {
    this.portalOrderId = null;
    this.sheetOpen = false;
    this.paid_amount = 0;
    this.payment_method = 'CASH';
    this.cashReceived = null;
    this.discount = 0;
    this.delivery_date = localDateStr();
    this.items = [];
    this.selectedCustomer = null;
    this.customer_id = 0;
    this.lastSale = null;
    this.clearPhone();
  }

  private autosave() {
    if (this.saving) return;
    const snap = JSON.stringify(this.captureState());
    if (snap === this.lastSaved) return;
    this.lastSaved = snap;
    this.drafts.saveCurrent(this.captureState());
  }

  /** Park this bill and start a fresh one (F6). */
  holdBill() {
    if (this.pickedCount) this.commitPicks();
    if (!this.items.length) {
      this.toast.warning(this.translate.instant('sales.hold_empty'));
      return;
    }
    const held = this.drafts.hold(this.captureState(), this.payable);
    this.resetBill();
    this.drafts.clearCurrent();
    this.lastSaved = '';
    this.heldBills = this.drafts.listHeld();
    this.toast.success(this.translate.instant('sales.held_ok', { name: held.label || this.translate.instant('sales.no_customer') }));
    this.focusSearch();
  }

  /** Bring a held bill back; the bill on screen (if any) is held in its place. */
  resumeHeld(h: HeldBill) {
    const bill = this.drafts.take(h.id);
    if (!bill) return;
    if (this.items.length) this.drafts.hold(this.captureState(), this.payable);
    this.applyState(bill.state);
    this.heldBills = this.drafts.listHeld();
    this.heldOpen = false;
    this.autosave();
  }

  async deleteHeld(h: HeldBill, event?: Event) {
    event?.stopPropagation();
    if (!await this.confirmSvc.open(this.translate.instant('sales.held_delete_confirm', { name: h.label || this.translate.instant('sales.no_customer') }))) return;
    this.drafts.remove(h.id);
    this.heldBills = this.drafts.listHeld();
  }

  /** Discard the bill on screen after a confirm. */
  async discardBill() {
    if (!this.items.length && !this.selectedCustomer) return;
    if (!await this.confirmSvc.open(this.translate.instant('sales.discard_confirm'))) return;
    this.resetBill();
    this.drafts.clearCurrent();
    this.lastSaved = '';
  }

  // ── Repeat the customer's previous bill ───────────────────
  private loadLastSale(c: any) {
    this.lastSale = null;
    if (!c?.id || c.name === SalesComponent.WALK_IN_NAME) return;
    // A few rows, not one: the newest may be cancelled (e.g. by "fix this bill").
    this.api.get('/sales/', { customer_id: c.id, page: 1, page_size: 10 }).subscribe({
      next: (res: any) => {
        const row = (res?.data ?? res ?? []).find((s: any) => s.status !== 'Cancelled');
        // Ignore a late answer for a customer no longer selected.
        if (row && this.selectedCustomer?.id === c.id) this.lastSale = row;
      },
      error: () => {}
    });
  }

  /** Add the previous bill's products at TODAY's price for this customer. */
  repeatLastSale() {
    if (!this.lastSale || this.repeating) return;
    this.repeating = true;
    this.api.get(`/sales/${this.lastSale.id}`).subscribe({
      next: (sale: any) => {
        const lines = (sale.items || []).filter((i: any) => !this.items.some(x => x.product_id === i.product_id));
        if (!lines.length) { this.repeating = false; return; }
        forkJoin(lines.map((i: any) => this.api.get(`/products/${i.product_id}`).pipe(catchError(() => of(null)))))
          .subscribe((products: any) => {
            let added = 0, skipped = 0;
            lines.forEach((old: any, k: number) => {
              const p = products[k];
              if (!p || p.is_active === false || (+p.current_stock || 0) <= 0) { skipped++; return; }
              const line: any = this.newLine(p);
              this.applyLineUnits(line, p);
              if (old.unit_id && (line.unitOptions || []).some((o: any) => o.id === old.unit_id)) {
                line.unit_id = old.unit_id;
                line.factor = this.lineFactor(line);
                line.unit_label = this.unitsMap[old.unit_id] || '';
              }
              const qty = Math.max(1, Math.round((+old.quantity || 0) / (+line.factor || 1)));
              line.quantity = Math.min(qty, this.maxUnitQty(line));
              if (line.quantity < 1) { skipped++; return; }
              this.items.push(line);
              added++;
            });
            this.repeating = false;
            this.toast.success(this.translate.instant('sales.repeat_done', { added, skipped }));
          });
      },
      error: () => { this.repeating = false; }
    });
  }

  // ── Credit limit ──────────────────────────────────────────
  /** Due this bill would leave on the customer's account. */
  get billDue(): number {
    return Math.max(0, this.payable - (+this.paid_amount || 0));
  }

  /** True when this bill would push the customer past their credit limit
   *  (the server refuses such a sale — collect more or raise the limit). */
  get overCreditLimit(): boolean {
    const c = this.selectedCustomer;
    const limit = +(c?.credit_limit || 0);
    if (!c || limit <= 0 || this.billDue <= 0) return false;
    return (+(c.current_due || 0)) + this.billDue > limit + 0.005;
  }

  get creditRoom(): number {
    const c = this.selectedCustomer;
    return Math.max(0, +(c?.credit_limit || 0) - +(c?.current_due || 0));
  }

  // ── Online (client portal) order → bill ───────────────────
  /** Open an online order on the billing screen: its customer (so the tier
   *  price applies), its products and quantities (capped to stock), and its
   *  need-by date. The bill on screen, if any, is held first. */
  private loadPortalOrder(id: number) {
    this.router.navigate([], { queryParams: {}, replaceUrl: true });
    this.api.get(`/portal-orders/${id}`).subscribe({
      next: (o: any) => {
        if (o.status !== 'PENDING' && o.status !== 'CONFIRMED' && o.status !== 'PARTIAL') {
          this.toast.warning(this.translate.instant('sales.portal_closed', { id }));
          return;
        }
        forkJoin([
          this.api.get(`/customers/${o.customer_id}`),
          forkJoin((o.items = (o.items as any[]).filter(i => (i.remaining ?? i.quantity) > 0)).map((i: any) => this.api.get(`/products/${i.product_id}`).pipe(catchError(() => of(null))))),
        ]).subscribe(([cust, products]: any) => {
          if (this.items.length) {
            this.drafts.hold(this.captureState(), this.payable);
            this.heldBills = this.drafts.listHeld();
          }
          this.resetBill();
          this.pickCustomer(cust);
          let short = 0;
          (o.items as any[]).forEach((it, k) => {
            const p = products[k];
            if (!p || p.is_active === false) { short++; return; }
            const line: any = this.newLine(p);
            this.applyLineUnits(line, p);
            if (it.unit_id && (line.unitOptions || []).some((u: any) => u.id === it.unit_id)) {
              line.unit_id = it.unit_id;
              line.factor = this.lineFactor(line);
              line.unit_label = this.unitsMap[it.unit_id] || '';
            }
            const max = this.maxUnitQty(line);
            const want = +(it.remaining ?? it.quantity);
            if (max < want) short++;
            line.quantity = Math.min(want, max);
            if (line.quantity <= 0) return;
            this.items.push(line);
          });
          if (o.need_by && o.need_by >= localDateStr()) this.delivery_date = o.need_by;
          this.portalOrderId = o.id;
          if (short) this.toast.warning(this.translate.instant('sales.portal_short', { n: short }));
          else this.toast.info(this.translate.instant('sales.portal_loaded', { id: o.id }));
        });
      },
      error: () => {},
    });
  }

  dropPortalOrder() { this.portalOrderId = null; }

  /** A bill just voided with "fix this bill": put it back on screen exactly
   *  as it was (customer, units, rates, discount, paid) to be corrected. */
  private loadCorrection(b: any) {
    forkJoin([
      this.api.get(`/customers/${b.customer_id}`).pipe(catchError(() => of(null))),
      forkJoin((b.items as any[]).map((i: any) => this.api.get(`/products/${i.product_id}`).pipe(catchError(() => of(null))))),
    ]).subscribe(([cust, products]: any) => {
      if (this.items.length) {
        this.drafts.hold(this.captureState(), this.payable);
        this.heldBills = this.drafts.listHeld();
      }
      this.resetBill();
      if (cust) this.pickCustomer(cust);
      (b.items as any[]).forEach((it, k) => {
        const p = products[k];
        if (!p) return;
        const line: any = this.newLine(p);
        this.applyLineUnits(line, p);
        if (it.unit_id && (line.unitOptions || []).some((u: any) => u.id === it.unit_id)) {
          line.unit_id = it.unit_id;
          line.factor = this.lineFactor(line);
          line.unit_label = this.unitsMap[it.unit_id] || '';
        }
        line.quantity = +it.quantity;
        line.rate = +it.rate;
        line.rateEdited = true;
        this.items.push(line);
      });
      this.discount = +b.discount || 0;
      this.paid_amount = +b.paid_amount || 0;
      this.toast.info(this.translate.instant('sales.fix_loaded', { no: b.from || '' }));
    });
  }

  private goToInvoice(id: number, autoPrint: boolean): void {
    this.router.navigate(['/invoice', id], autoPrint ? { queryParams: { print: '1' } } : {});
  }
}
