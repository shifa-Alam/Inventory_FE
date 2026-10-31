import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../shared/services/toast.service';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PaginatorComponent } from '../../shared/paginator/paginator.component';
import { localDateStr } from '../../shared/utils/date.utils';

@Component({
  selector: 'app-sale-return',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, PaginatorComponent],
  templateUrl: './sale-return.component.html',
  styleUrls: ['./sale-return.component.css']
})
export class SaleReturnComponent implements OnInit, OnDestroy {

  // Invoice finder — every filter ANDs together, so each one added narrows
  // the list (product "kitkat" → customer → date range → fewer invoices).
  invProduct = '';
  invInvoiceNo = '';
  invDateFrom = '';
  invDateTo = '';
  invCustomerSearch = '';
  invCustomer: any = null;
  invCustomerResults: any[] = [];
  showInvCustomerDrop = false;
  invoiceResults: any[] = [];
  invoiceTotal = 0;
  loadingInvoice = false;
  private invTimer: any;
  private invCustomerTimer: any;
  private invRequestSeq = 0;   // drops responses that arrive after a newer search

  // Loaded sale
  sale: any = null;
  returnItems: ReturnRow[] = [];
  reason = '';
  refundMode: 'credit' | 'cash' = 'credit';   // store credit vs cash refund

  // History filters
  filterDateFrom = '';
  filterDateTo = '';
  filterReturnNo = '';
  activeQuick = 'today';
  page = 1;
  pages = 1;
  historyTotal = 0;
  pageSize = 20;

  // History
  returns: any[] = [];
  loadingReturns = false;

  private filterTimer: any;
  // Local calendar date — toISOString() is UTC, which is still "yesterday"
  // for the first hours after midnight in Bangladesh.
  private today() { return localDateStr(); }

  constructor(private api: ApiService, private toast: ToastService, private translate: TranslateService) {}

  ngOnInit() {
    this.filterDateFrom = this.today();
    this.filterDateTo = this.today();
    this.activeQuick = 'today';
    this.loadReturns();
    this.loadInvoices();
  }

  ngOnDestroy() {
    clearTimeout(this.filterTimer);
    clearTimeout(this.invTimer);
    clearTimeout(this.invCustomerTimer);
  }

  // ── Invoice finder ────────────────────────────────────────────
  /** Latest returnable invoices matching every filter that is filled in. */
  loadInvoices() {
    const params: string[] = ['returnable=true', 'page=1', 'page_size=20'];
    if (this.invProduct.trim())   params.push(`product=${encodeURIComponent(this.invProduct.trim())}`);
    if (this.invInvoiceNo.trim()) params.push(`invoice_no=${encodeURIComponent(this.invInvoiceNo.trim())}`);
    if (this.invCustomer)         params.push(`customer_id=${this.invCustomer.id}`);
    if (this.invDateFrom)         params.push(`date_from=${this.invDateFrom}`);
    if (this.invDateTo)           params.push(`date_to=${this.invDateTo}`);

    const seq = ++this.invRequestSeq;
    this.loadingInvoice = true;
    this.api.get(`/sales/?${params.join('&')}`).subscribe({
      next: (res: any) => {
        if (seq !== this.invRequestSeq) return;
        const rows: any[] = res.data ?? res;
        this.invoiceResults = rows.map(r => ({ ...r, _items: this.itemsSummary(r) }));
        this.invoiceTotal = res.total ?? rows.length;
        this.loadingInvoice = false;
      },
      error: () => {
        if (seq !== this.invRequestSeq) return;
        this.invoiceResults = [];
        this.invoiceTotal = 0;
        this.loadingInvoice = false;
        this.toast.error(this.translate.instant('sale_return.invoice_not_found'));
      }
    });
  }

  /** Debounced reload for typing in the text filters. */
  onInvFilterInput() {
    clearTimeout(this.invTimer);
    this.invTimer = setTimeout(() => this.loadInvoices(), 350);
  }

  onInvDateChange() {
    clearTimeout(this.invTimer);
    this.loadInvoices();
  }

  get hasInvoiceFilter(): boolean {
    return !!(this.invProduct.trim() || this.invInvoiceNo.trim() || this.invCustomer || this.invDateFrom || this.invDateTo);
  }

  clearInvoiceFilters() {
    this.invProduct = '';
    this.invInvoiceNo = '';
    this.invDateFrom = '';
    this.invDateTo = '';
    this.clearInvCustomer();
    this.loadInvoices();
  }

  /** Line items to show on a result row: the ones the product filter matched, else the first few. */
  private itemsSummary(inv: any): string {
    const items: any[] = inv.items ?? [];
    const tokens = this.invProduct.toLowerCase().split(/\s+/).filter(Boolean);
    const matched = tokens.length
      ? items.filter(i => tokens.every(t => (i.product_name || '').toLowerCase().includes(t)))
      : [];
    const shown = matched.length ? matched : items;
    const label = (i: any) => `${i.product_name || '—'} ×${+i.quantity}`;
    const head = shown.slice(0, 3).map(label).join(', ');
    return shown.length > 3 ? `${head} +${shown.length - 3}` : head;
  }

  onInvCustomerInput() {
    clearTimeout(this.invCustomerTimer);
    if (!this.invCustomerSearch.trim()) {
      const hadCustomer = !!this.invCustomer;
      this.clearInvCustomer();
      if (hadCustomer) this.loadInvoices();
      return;
    }
    this.invCustomerTimer = setTimeout(() => {
      const qs = new URLSearchParams({ name: this.invCustomerSearch, page_size: '10' }).toString();
      this.api.get(`/customers/?${qs}`).subscribe({
        next: (res: any) => {
          this.invCustomerResults = res.data ?? res;
          this.showInvCustomerDrop = this.invCustomerResults.length > 0;
        },
        error: () => {}
      });
    }, 280);
  }

  selectInvCustomer(c: any) {
    this.invCustomer = c;
    this.invCustomerSearch = c.name;
    this.showInvCustomerDrop = false;
    this.invCustomerResults = [];
    this.loadInvoices();
  }

  clearInvCustomer() {
    this.invCustomer = null;
    this.invCustomerSearch = '';
    this.invCustomerResults = [];
    this.showInvCustomerDrop = false;
  }

  selectInvoice(inv: any) {
    this.api.get(`/sales/${inv.id}`).subscribe({
      next: (sale: any) => {
        this.sale = sale;
        // Each item now carries returned_qty from the DB
        this.returnItems = (sale.items || [])
          .map((item: any) => {
            const returned = item.returned_qty || 0;
            const remaining = item.quantity - returned;
            return {
              product_id: item.product_id,
              product_name: item.product_name,
              sold_qty: item.quantity,
              already_returned: returned,
              max_qty: remaining,
              rate: item.rate,
              return_qty: 0
            };
          })
          .filter((row: ReturnRow) => row.max_qty > 0);
      },
      error: () => this.toast.error(this.translate.instant('sale_return.load_invoice_failed'))
    });
  }

  clearSale() {
    this.sale = null;
    this.returnItems = [];
    this.reason = '';
    // Filters stay as the user left them so "change invoice" returns to the
    // same narrowed list; reload because the invoice just returned against
    // may no longer be returnable.
    this.loadInvoices();
  }

  // ── Calculations ──────────────────────────────────────────────
  get returnGross(): number {
    return this.returnItems.reduce((s, i) => s + (i.return_qty * i.rate), 0);
  }

  get discountRate(): number {
    if (!this.sale) return 0;
    const subtotal = (this.sale.total_amount || 0) + (this.sale.discount_amount || 0);
    if (!subtotal) return 0;
    return (this.sale.discount_amount || 0) / subtotal;
  }

  get discountDeduction(): number {
    return this.returnGross * this.discountRate;
  }

  get returnNet(): number {
    return this.returnGross - this.discountDeduction;
  }

  hasAnyReturn(): boolean {
    return this.returnItems.some(i => i.return_qty > 0);
  }

  clampQty(row: ReturnRow) {
    if (row.return_qty < 0) row.return_qty = 0;
    if (row.return_qty > row.max_qty) row.return_qty = row.max_qty;
  }

  // ── Submit ────────────────────────────────────────────────────
  submit() {
    if (!this.sale) { this.toast.warning(this.translate.instant('sale_return.select_invoice_first')); return; }
    if (!this.hasAnyReturn()) { this.toast.warning(this.translate.instant('sale_return.enter_return_qty')); return; }
    if (!this.reason.trim()) { this.toast.warning(this.translate.instant('sale_return.enter_reason')); return; }

    const payload = {
      sale_id: this.sale.id,
      customer_id: this.sale.customer_id,
      reason: this.reason.trim(),
      refund_mode: this.refundMode,
      items: this.returnItems
        .filter(i => i.return_qty > 0)
        .map(i => ({ product_id: i.product_id, quantity: i.return_qty, rate: i.rate }))
    };

    this.toast.startSaving();
    this.api.post('/sale-returns/', payload).subscribe({
      next: (res: any) => {
        this.toast.stopSaving();
        this.toast.success(this.translate.instant('sale_return.return_recorded', { return_no: res.return_no, amount: res.refund_amount?.toFixed(2) }));
        this.clearSale();
        this.loadReturns();
      },
      error: (err) => { this.toast.stopSaving(); this.toast.error(err?.error?.detail || this.translate.instant('sale_return.save_return_failed')); }
    });
  }

  // ── History ───────────────────────────────────────────────────
  loadReturns() {
    this.loadingReturns = true;
    const params: string[] = [`page=${this.page}`, `page_size=${this.pageSize}`];
    if (this.filterDateFrom) params.push(`date_from=${this.filterDateFrom}`);
    if (this.filterDateTo)   params.push(`date_to=${this.filterDateTo}`);
    if (this.filterReturnNo.trim()) params.push(`return_no=${encodeURIComponent(this.filterReturnNo.trim())}`);
    this.api.get(`/sale-returns/?${params.join('&')}`).subscribe({
      next: (res: any) => {
        this.returns = res.data ?? res;
        this.historyTotal = res.total ?? this.returns.length;
        this.pages = res.pages ?? 1;
        this.loadingReturns = false;
      },
      error: () => { this.loadingReturns = false; }
    });
  }

  applyFilter() {
    this.page = 1;
    clearTimeout(this.filterTimer);
    this.filterTimer = setTimeout(() => this.loadReturns(), 300);
  }

  onDateChange() { this.activeQuick = ''; this.applyFilter(); }
  onPageChange(p: number) { this.page = p; this.loadReturns(); }

  setToday() {
    const d = this.today();
    this.filterDateFrom = d; this.filterDateTo = d; this.activeQuick = 'today'; this.page = 1; this.loadReturns();
  }
  setThisWeek() {
    const now = new Date();
    const mon = new Date(now); mon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    this.filterDateFrom = localDateStr(mon);
    this.filterDateTo = this.today();
    this.activeQuick = 'week'; this.page = 1; this.loadReturns();
  }
  setThisMonth() {
    const now = new Date();
    this.filterDateFrom = localDateStr(new Date(now.getFullYear(), now.getMonth(), 1));
    this.filterDateTo = this.today();
    this.activeQuick = 'month'; this.page = 1; this.loadReturns();
  }
  setAllTime() {
    this.filterDateFrom = ''; this.filterDateTo = ''; this.activeQuick = 'all'; this.page = 1; this.loadReturns();
  }
  clearFilter() {
    this.filterDateFrom = ''; this.filterDateTo = ''; this.filterReturnNo = '';
    this.activeQuick = ''; this.page = 1; this.loadReturns();
  }
}

interface ReturnRow {
  product_id: number;
  product_name: string;
  sold_qty: number;
  already_returned: number;
  max_qty: number;
  rate: number;
  return_qty: number;
}
