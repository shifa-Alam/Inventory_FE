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
  onEscape() { if (this.showForm) this.cancelForm(); }
  newCustomer = this.blankCustomer();

  constructor(private api: ApiService, private toast: ToastService,
              private confirmSvc: ConfirmService, public auth: AuthService,
              private translate: TranslateService) {}

  ngOnInit() { this.load(); }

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
      next: () => { this.toast.stopSaving(); this.toast.success('Customer Added'); this.load(); this.cancelForm(); },
      error: () => { this.toast.stopSaving(); this.toast.error('Failed to create customer'); }
    });
  }

  edit(c: any) {
    const { id, name, phone, address, credit_limit, opening_due, price_tier } = c;
    this.newCustomer = { id, name, phone: phone || '', address: address || '', credit_limit,
                         opening_due: opening_due || 0, price_tier: price_tier || 'RETAIL' };
    this.showMore = !!(+c.credit_limit || +c.opening_due || c.price_tier === 'WHOLESALE');
    this.showForm = true;
  }

  updateCustomer() {
    // opening_due must be sent: the API treats a missing value as 0 and would
    // wipe the customer's opening balance (and shift their current due).
    const { name, phone, address, credit_limit, opening_due, price_tier } = this.newCustomer;
    this.toast.startSaving();
    this.api.put(`/customers/${this.newCustomer.id}`, { name, phone, address, credit_limit, opening_due, price_tier }).subscribe({
      next: () => { this.toast.stopSaving(); this.toast.success('Customer Updated'); this.load(); this.cancelForm(); },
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
    return { id: 0, name: '', phone: '', address: '', credit_limit: 0, opening_due: 0,
             price_tier: 'RETAIL' as 'RETAIL' | 'WHOLESALE' };
  }

  private reset() { this.cancelForm(); }
}
