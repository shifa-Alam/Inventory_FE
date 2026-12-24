import { Component, HostListener, OnInit } from '@angular/core';
import { AutofocusDirective } from '../../shared/directives/autofocus.directive';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { PaginatorComponent } from '../../shared/paginator/paginator.component';
import { ToastService } from '../../shared/services/toast.service';
import { ConfirmService } from '../../shared/services/confirm.service';
import { AuthService } from '../../core/services/auth.service';
import { waLink } from '../../shared/utils/whatsapp';
import { OnlineOrdersBadgeService } from '../online-orders/online-orders-badge.service';

@Component({
  selector: 'app-customers',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, PaginatorComponent, AutofocusDirective, RouterLink],
  templateUrl: './customers.component.html',
  styleUrls: ['./customers.component.css']
})
export class CustomersComponent implements OnInit {
  customers: any[] = [];
  loading = false;

  filterName = '';
  filterHasDue = '';   // '' | 'true' | 'false'

  page = 1;
  pages = 1;
  total = 0;
  pageSize = 20;

  showForm = false;

  /** Esc closes the open form modal — standard desktop expectation. */
  @HostListener('document:keydown.escape')
  onEscape() { if (this.portalFor) { this.closePortal(); return; } if (this.showForm) this.cancelForm(); }
  newCustomer = this.blankCustomer();

  constructor(private api: ApiService, private toast: ToastService,
              private confirmSvc: ConfirmService, public auth: AuthService,
              private translate: TranslateService, private online: OnlineOrdersBadgeService) {}

  // ── Online order portal access (mobile + PIN) ─────────────
  portalFor: any = null;
  portalPin = '';
  portalErr = '';
  portalSaving = false;
  portalShare = '';
  /** The message carries a one-time login link instead of a PIN. */
  shareIsLink = false;
  portalLink = '';

  openPortal(c: any) {
    this.portalFor = c;
    this.portalPin = '';
    this.portalErr = '';
    this.portalShare = '';
    this.online.portalLink().subscribe(l => this.portalLink = l);
  }

  closePortal() { this.portalFor = null; this.portalPin = ''; this.portalShare = ''; }

  randomPin() { this.portalPin = String(Math.floor(1000 + Math.random() * 9000)); this.portalErr = ''; }

  savePortal(enabled: boolean) {
    const c = this.portalFor;
    const pin = this.portalPin.trim();
    if (enabled && pin && !/^\d{4,6}$/.test(pin)) { this.portalErr = this.translate.instant('customers.portal_pin_rule'); return; }
    if (enabled && !pin && !c.portal_enabled) { this.portalErr = this.translate.instant('customers.portal_pin_needed'); return; }
    this.portalSaving = true;
    this.shareIsLink = false;
    this.api.post(`/portal-orders/customers/${c.id}`, { enabled, pin: enabled && pin ? pin : null }).subscribe({
      next: () => {
        this.portalSaving = false;
        c.portal_enabled = enabled;
        if (enabled && pin) {
          this.portalShare = this.translate.instant('customers.portal_share_text',
            { name: c.name, link: this.portalLink, phone: c.phone, pin });
          this.portalPin = '';
        } else {
          this.toast.success(this.translate.instant(enabled ? 'customers.portal_saved' : 'customers.portal_off_done'));
          if (!enabled) this.closePortal();
        }
      },
      error: (e: any) => { this.portalSaving = false; this.portalErr = e?.error?.detail || ''; },
    });
  }

  /** One-time login link: the customer taps it and is in, no PIN to type. */
  makeLoginLink() {
    const c = this.portalFor;
    this.portalSaving = true;
    this.portalErr = '';
    this.api.post(`/portal-orders/customers/${c.id}/login-link`, {}).subscribe({
      next: (r: any) => {
        this.portalSaving = false;
        c.portal_enabled = true;
        this.shareIsLink = true;
        this.portalShare = this.translate.instant('customers.portal_link_text',
          { name: c.name, link: `${this.portalLink}#k=${r.token}` });
      },
      error: (e: any) => { this.portalSaving = false; this.portalErr = e?.error?.detail || ''; },
    });
  }

  copyShare() {
    (navigator.clipboard?.writeText(this.portalShare) ?? Promise.reject()).then(
      () => this.toast.success(this.translate.instant('online_orders.link_copied')),
      () => window.prompt('', this.portalShare));
  }

  whatsappUrl(): string { return waLink(this.portalFor?.phone, this.portalShare); }

  /** Known areas, suggested while typing (keeps spellings consistent). */
  areas: string[] = [];

  ngOnInit() { this.load(); this.loadAreas(); }

  loadAreas() {
    this.api.get('/customers/areas').subscribe({ next: (a: any) => this.areas = a || [], error: () => {} });
  }

  load() {
    const params: string[] = [`page=${this.page}`, `page_size=${this.pageSize}`];
    // One box searches name, phone and address (market), server-side.
    if (this.filterName.trim()) params.push(`search=${encodeURIComponent(this.filterName.trim())}`);
    if (this.filterHasDue !== '') params.push(`has_due=${this.filterHasDue}`);

    this.loading = true;
    this.api.get(`/customers/?${params.join('&')}`).subscribe({
      next: (res: any) => {
        this.customers = res.data;
        this.total = res.total;
        this.pages = res.pages;
        this.loading = false;
      },
      error: () => { this.loading = false; }
    });
  }

  applyFilter() { this.page = 1; this.load(); }
  clearFilter() { this.filterName = ''; this.filterHasDue = ''; this.applyFilter(); }
  private filterTimer: any;
  onSearchInput() { clearTimeout(this.filterTimer); this.filterTimer = setTimeout(() => this.applyFilter(), 400); }
  onPageChange(p: number) { this.page = p; this.load(); }

  save() { this.newCustomer.id > 0 ? this.updateCustomer() : this.createCustomer(); }

  /** Credit limit, opening due and price tier wait behind "More info". */
  showMore = false;

  openAdd() { this.resetFields(); this.showMore = false; this.showForm = true; }
  cancelForm() { this.resetFields(); this.showForm = false; }

  createCustomer() {
    this.toast.startSaving();
    this.api.post('/customers/', this.newCustomer).subscribe({
      next: () => { this.toast.stopSaving(); this.toast.success('Customer Added'); this.load(); this.loadAreas(); this.cancelForm(); },
      error: () => { this.toast.stopSaving(); this.toast.error('Failed to create customer'); }
    });
  }

  edit(c: any) {
    const { id, name, phone, address, area, credit_limit, opening_due, price_tier } = c;
    this.newCustomer = { id, name, phone: phone || '', address: address || '', area: area || '', credit_limit,
                         opening_due: opening_due || 0, price_tier: price_tier || 'RETAIL' };
    this.showMore = !!(+c.credit_limit || +c.opening_due || c.price_tier === 'WHOLESALE');
    this.showForm = true;
  }

  updateCustomer() {
    // opening_due must be sent: the API treats a missing value as 0 and would
    // wipe the customer's opening balance (and shift their current due).
    const { name, phone, address, area, credit_limit, opening_due, price_tier } = this.newCustomer;
    this.toast.startSaving();
    this.api.put(`/customers/${this.newCustomer.id}`, { name, phone, address, area, credit_limit, opening_due, price_tier }).subscribe({
      next: () => { this.toast.stopSaving(); this.toast.success('Customer Updated'); this.load(); this.loadAreas(); this.cancelForm(); },
      error: () => { this.toast.stopSaving(); this.toast.error('Failed to update customer'); }
    });
  }

  /** Send an SMS due-reminder to a customer who owes money. */
  async remind(c: any) {
    if (!(c.current_due > 0)) return;
    if (!await this.confirmSvc.open(
      `Send an SMS due reminder to ${c.name} for ৳${c.current_due}?`,
      { confirmLabel: 'Send SMS' })) return;
    this.api.post('/notifications/due-reminder', { customer_id: c.id }).subscribe({
      next: (res: any) => this.toast.success(
        `Reminder sent to ${res.recipient} — ${res.credits_left} SMS left`),
      error: (err: any) => this.toast.error(err?.error?.detail || 'Failed to send reminder'),
    });
  }

  async delete(id: number) {
    if (!await this.confirmSvc.open('Deactivate this customer? Their purchase history is kept.')) return;
    this.api.delete(`/customers/${id}`).subscribe({
      next: () => {
        this.load();
        this.toast.withAction(this.translate.instant('common.deactivated'), this.translate.instant('common.undo'), () =>
          this.api.post(`/customers/${id}/restore`, {}).subscribe({ next: () => this.load() }));
      },
      error: () => this.toast.error('Failed to delete customer.')
    });
  }

  cancel() { this.cancelForm(); }

  totalDue(): number {
    return this.customers.reduce((sum, c) => sum + (c.current_due || 0), 0);
  }

  private resetFields() { this.newCustomer = this.blankCustomer(); }

  private blankCustomer() {
    return { id: 0, name: '', phone: '', address: '', area: '', credit_limit: 0, opening_due: 0,
             price_tier: 'RETAIL' as 'RETAIL' | 'WHOLESALE' };
  }

  private reset() { this.cancelForm(); }
}
