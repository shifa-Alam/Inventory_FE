import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../shared/services/toast.service';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PaginatorComponent } from '../../shared/paginator/paginator.component';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

@Component({
  selector: 'app-purchase-return',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, PaginatorComponent, RouterLink],
  templateUrl: './purchase-return.component.html',
  styleUrls: ['./purchase-return.component.css']
})
export class PurchaseReturnComponent implements OnInit {
  // recent purchases to pick from
  purchases: any[] = [];
  loadingPurchases = false;
  purchasePage = 1; purchasePages = 1; purchaseTotal = 0; purchasePageSize = 10;
  // filters — all applied on the server, across every page
  searchInvoice = '';           // invoice no or supplier name
  filterSupplier: number | '' = '';
  filterProduct = '';           // product name or barcode on any line
  dateFrom = '';
  dateTo = '';
  suppliers: any[] = [];
  private searchTimer: any;

  // supplier hands money back on the spot (only for the part over the due)
  refundAmount = 0;
  refundMethod = 'CASH';
  readonly refundMethods = ['CASH', 'BKASH', 'NAGAD', 'BANK', 'OTHER'];

  // selected purchase + its items
  selected: any = null;         // full purchase detail with items
  reason = '';
  saving = false;

  // ── Supplier-wise return (no invoice): matched oldest invoice first ──
  mode: 'invoice' | 'supplier' = 'invoice';
  swSupplier: number | '' = '';
  swRows: any[] = [];
  swLoading = false;
  swFilter = '';
  swReason = '';
  swRefund = 0;
  swRefundMethod = 'CASH';
  swSaving = false;

  // history
  history: any[] = [];
  loadingHistory = false;
  histPage = 1; histPages = 1; histTotal = 0; histPageSize = 10;

  constructor(private api: ApiService, private toast: ToastService, private translate: TranslateService,
              private router: Router, private route: ActivatedRoute) {}

  ngOnInit() {
    this.api.get('/suppliers/', { page_size: 200 }).subscribe({
      next: (res: any) => { this.suppliers = res.data ?? res; },
      error: () => {}
    });
    // Opened from the expiry list: that exact invoice (pre-filled with the
    // expiring quantity), or supplier-wise mode with the supplier chosen.
    const qp = this.route.snapshot.queryParamMap;
    const pid = +(qp.get('purchase_id') || 0);
    if (pid) {
      const product = +(qp.get('product_id') || 0), qty = +(qp.get('qty') || 0);
      this.selectPurchase({ id: pid }, (d: any) => {
        const line = d.items.find((i: any) => i.product_id === product);
        if (line && qty > 0) line.return_qty = Math.min(qty, this.maxReturn(line));
        this.reason = this.translate.instant('purchase_return.reason_expired');
      });
    } else if (qp.get('mode') === 'supplier') {
      this.mode = 'supplier';
      const sid = +(qp.get('supplier_id') || 0);
      if (sid) { this.swSupplier = sid; this.loadSupplierReturnable(); }
    }
    this.loadPurchases();
    this.loadHistory();
  }

  loadPurchases() {
    this.loadingPurchases = true;
    const params: any = { page: this.purchasePage, page_size: this.purchasePageSize };
    if (this.searchInvoice.trim()) params.search = this.searchInvoice.trim();
    if (this.filterProduct.trim()) params.product = this.filterProduct.trim();
    if (this.filterSupplier) params.supplier_id = this.filterSupplier;
    if (this.dateFrom) params.date_from = this.dateFrom;
    if (this.dateTo) params.date_to = this.dateTo;
    this.api.get('/purchases/', params).subscribe({
      next: (res: any) => {
        this.purchases = res.data ?? res;
        this.purchaseTotal = res.total ?? this.purchases.length;
        this.purchasePages = res.pages ?? 1;
        this.loadingPurchases = false;
      },
      error: () => { this.loadingPurchases = false; }
    });
  }

  get hasFilters(): boolean {
    return !!(this.searchInvoice.trim() || this.filterProduct.trim() || this.filterSupplier || this.dateFrom || this.dateTo);
  }

  clearFilters() {
    this.searchInvoice = ''; this.filterProduct = ''; this.filterSupplier = '';
    this.dateFrom = ''; this.dateTo = '';
    this.purchasePage = 1; this.loadPurchases();
  }

  /** Immediate reload for selects/dates; typing goes through onSearch(). */
  applyFilters() { this.purchasePage = 1; this.loadPurchases(); }

  onSearch() {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => { this.purchasePage = 1; this.loadPurchases(); }, 300);
  }

  onPurchasePage(p: number) { this.purchasePage = p; this.loadPurchases(); }

  selectPurchase(p: any, then?: (detail: any) => void) {
    if (this.selected?.id === p.id) { this.clearSelection(); return; }
    this.api.get(`/purchases/${p.id}`).subscribe({
      next: (detail: any) => {
        detail.items = (detail.items || []).map((it: any) => ({
          ...it,
          returnable: (it.quantity ?? 0) - (it.returned_qty ?? 0),
          return_qty: 0
        }));
        this.selected = detail;
        this.reason = '';
        this.refundAmount = 0;
        this.refundMethod = 'CASH';
        then?.(detail);
      },
      error: () => this.toast.error(this.translate.instant('purchase_return.load_detail_failed'))
    });
  }

  clearSelection() { this.selected = null; this.reason = ''; this.refundAmount = 0; }

  /** Most that can go back on a line: not yet returned AND still on the shelf. */
  maxReturn(it: any): number {
    const stock = it.current_stock ?? it.returnable;
    return Math.max(0, Math.min(it.returnable, stock));
  }

  /** Fill every line with the most it can return (whole-invoice return). */
  returnAll() {
    for (const it of this.selected?.items || []) it.return_qty = this.maxReturn(it);
  }

  resetQty() {
    for (const it of this.selected?.items || []) it.return_qty = 0;
  }

  /** Part of this return above the invoice's open due — what the supplier
   *  owes back, and so the most they can refund right now. */
  get refundable(): number {
    const due = +(this.selected?.due_amount || 0);
    return Math.max(0, Math.round((this.returnTotal - due) * 100) / 100);
  }

  get returnLines() {
    return (this.selected?.items || []).filter((i: any) => i.return_qty > 0);
  }

  get returnTotal(): number {
    return this.returnLines.reduce((s: number, i: any) => s + i.return_qty * (i.unit_cost ?? i.rate), 0);
  }

  get isValid(): boolean {
    const lines = this.returnLines;
    if (!lines.length) return false;
    if (!(+this.refundAmount >= 0 && +this.refundAmount <= this.refundable + 0.001)) return false;
    return lines.every((i: any) => i.return_qty > 0 && i.return_qty <= this.maxReturn(i));
  }

  save() {
    if (!this.isValid || !this.selected) return;
    this.saving = true;
    const payload = {
      purchase_id: this.selected.id,
      reason: this.reason.trim() || null,
      items: this.returnLines.map((i: any) => ({ product_id: i.product_id, quantity: +i.return_qty })),
      refund_amount: +this.refundAmount || 0,
      refund_method: this.refundMethod,
    };
    this.api.post('/purchase-returns/', payload).subscribe({
      next: (res: any) => {
        this.saving = false;
        this.toast.success(this.translate.instant('purchase_return.save_success', { ref: res.return_no, total: res.total_returned, due: res.purchase_due_remaining }));
        this.clearSelection();
        this.loadPurchases();
        this.histPage = 1;
        this.loadHistory();
        // Straight to the slip so the supplier's man can sign it.
        this.router.navigate(['/purchase-return', res.id, 'print']);
      },
      error: (err) => {
        this.saving = false;
        this.toast.error(err?.error?.detail || this.translate.instant('purchase_return.save_failed'));
      }
    });
  }

  setMode(m: 'invoice' | 'supplier') {
    this.mode = m;
    this.clearSelection();
  }

  loadSupplierReturnable() {
    this.swRows = [];
    this.swRefund = 0;
    if (!this.swSupplier) return;
    this.swLoading = true;
    this.api.get('/purchase-returns/supplier-returnable', { supplier_id: this.swSupplier }).subscribe({
      next: (rows: any) => {
        this.swRows = (rows || []).map((r: any) => ({ ...r, return_qty: 0 }));
        this.swLoading = false;
      },
      error: (err) => {
        this.swLoading = false;
        this.toast.error(err?.error?.detail || this.translate.instant('purchase_return.save_failed'));
      }
    });
  }

  get swVisible(): any[] {
    const f = this.swFilter.trim().toLowerCase();
    if (!f) return this.swRows;
    return this.swRows.filter(r => (r.product_name || '').toLowerCase().includes(f)
      || (r.barcode || '').toLowerCase().includes(f));
  }

  get swLines(): any[] { return this.swRows.filter(r => +r.return_qty > 0); }

  /** Same oldest-first pricing the server uses: each unit at its invoice's cost. */
  swLineCost(r: any): number {
    let need = +r.return_qty || 0, cost = 0;
    for (const [left, unit] of (r.cost_lines || [])) {
      if (need <= 0) break;
      const take = Math.min(left, need);
      cost += take * unit; need -= take;
    }
    return cost;
  }

  get swTotal(): number {
    return this.swLines.reduce((s, r) => s + this.swLineCost(r), 0);
  }

  get swValid(): boolean {
    const lines = this.swLines;
    return lines.length > 0 && +this.swRefund >= 0
      && lines.every(r => +r.return_qty <= +r.max_qty);
  }

  swReturnAll() { for (const r of this.swVisible) r.return_qty = r.max_qty; }
  swReset() { for (const r of this.swRows) r.return_qty = 0; }

  saveSupplierReturn() {
    if (!this.swValid || this.swSaving) return;
    this.swSaving = true;
    const payload = {
      supplier_id: +this.swSupplier,
      reason: this.swReason.trim(),
      items: this.swLines.map(r => ({ product_id: r.product_id, quantity: +r.return_qty })),
      refund_amount: +this.swRefund || 0,
      refund_method: this.swRefundMethod,
    };
    this.api.post('/purchase-returns/by-supplier', payload).subscribe({
      next: (res: any) => {
        this.swSaving = false;
        this.toast.success(this.translate.instant('purchase_return.sw_saved',
          { count: res.returns.length, total: res.total_returned }));
        this.swReason = ''; this.swRefund = 0;
        this.loadSupplierReturnable();
        this.loadPurchases();
        this.histPage = 1; this.loadHistory();
        this.router.navigate(['/purchase-return/print'], { queryParams: { ids: res.return_ids.join(',') } });
      },
      error: (err) => {
        this.swSaving = false;
        this.toast.error(err?.error?.detail || this.translate.instant('purchase_return.save_failed'));
      }
    });
  }

  loadHistory() {
    this.loadingHistory = true;
    this.api.get(`/purchase-returns/?page=${this.histPage}&page_size=${this.histPageSize}`).subscribe({
      next: (res: any) => {
        this.history = res.data ?? res;
        this.histTotal = res.total ?? this.history.length;
        this.histPages = res.pages ?? 1;
        this.loadingHistory = false;
      },
      error: () => { this.loadingHistory = false; }
    });
  }

  onHistPage(p: number) { this.histPage = p; this.loadHistory(); }
}
