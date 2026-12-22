import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ToastService } from '../../shared/services/toast.service';
import { ConfirmService } from '../../shared/services/confirm.service';
import { skipErrorToast } from '../../core/interceptors/error.interceptor';
import { ApiService } from '../../core/services/api.service';
import { TenantSettingsService } from '../../core/services/tenant-settings.service';

/** Due-collection round: who owes money, grouped by area, oldest-unpaid
 *  first, with phone and address — printed as one sheet the collector
 *  carries, with blank columns for what was collected and a signature. */
@Component({
  selector: 'app-collection-route',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, RouterLink],
  templateUrl: './collection-route.component.html',
  styleUrls: ['./collection-route.component.css'],
})
export class CollectionRouteComponent implements OnInit {
  private api = inject(ApiService);
  private settings = inject(TenantSettingsService);
  private translate = inject(TranslateService);
  private toast = inject(ToastService);
  private confirmSvc = inject(ConfirmService);

  /** Collector is back: type what each customer paid, save all at once. */
  collecting = false;
  paid: Record<number, number | null> = {};
  method = 'CASH';
  saving = false;
  smsSending = false;

  areas: string[] = [];
  picked = new Set<string>();      // '' = every area; '-' = customers with no area
  minDue: number | null = null;
  data: any = null;
  loading = false;
  shopName = '';
  readonly today = new Date();

  ngOnInit() {
    this.api.get('/customers/areas').subscribe({ next: (a: any) => this.areas = a || [], error: () => {} });
    this.settings.getSettings().subscribe({ next: (s: any) => this.shopName = s?.shop_name || s?.name || '', error: () => {} });
    this.load();
  }

  toggle(a: string) {
    if (this.picked.has(a)) this.picked.delete(a); else this.picked.add(a);
    this.load();
  }
  all() { this.picked.clear(); this.load(); }

  load() {
    this.loading = true;
    const params: any = {};
    if (this.picked.size) params.area = [...this.picked];
    if (this.minDue) params.min_due = this.minDue;
    this.api.get('/customers/collection-route', params).subscribe({
      next: (r: any) => { this.data = r; this.loading = false; },
      error: () => { this.loading = false; },
    });
  }

  print() { window.print(); }

  get allCustomers(): any[] { return (this.data?.groups || []).flatMap((g: any) => g.customers); }
  get collectTotal(): number { return Object.values(this.paid).reduce((s: number, v) => s + (+(v || 0)), 0); }

  startCollect() { this.collecting = true; this.paid = {}; }
  cancelCollect() { this.collecting = false; this.paid = {}; }

  /** One lump payment per customer (oldest invoices first), one after another. */
  async saveCollect() {
    const rows = this.allCustomers.filter(c => +(this.paid[c.id] || 0) > 0);
    if (!rows.length || this.saving) return;
    this.saving = true;
    let ok = 0;
    const failed: string[] = [];
    for (const c of rows) {
      try {
        await new Promise((res, rej) => this.api.post('/payments/customer',
          { customer_id: c.id, amount: +this.paid[c.id]!, payment_method: this.method,
            note: this.translate.instant('collection.note_round') }, skipErrorToast()).subscribe({ next: res, error: rej }));
        ok++;
        delete this.paid[c.id];
      } catch (e: any) {
        const d = e?.error?.detail;
        failed.push(c.name + (d?.code === 'over_invoices' ? ` (${this.translate.instant('collection.max_n', { n: d.open_due })})` : ''));
      }
    }
    this.saving = false;
    if (ok) this.toast.success(this.translate.instant('collection.saved_n', { n: ok }));
    if (failed.length) this.toast.error(this.translate.instant('collection.failed', { names: failed.join(', ') }));
    else this.collecting = false;
    this.load();
  }

  /** Due-reminder SMS to everyone shown who has a phone (uses SMS credits). */
  async smsAll() {
    const ids = this.allCustomers.filter(c => !!c.phone).map(c => c.id);
    if (!ids.length || this.smsSending) return;
    const ok = await this.confirmSvc.open(this.translate.instant('aging.sms_all_confirm', { n: ids.length }),
      { confirmLabel: this.translate.instant('aging.sms_all_send'), danger: false });
    if (!ok) return;
    this.smsSending = true;
    this.api.post('/notifications/due-reminder/batch', { customer_ids: ids }).subscribe({
      next: (r: any) => {
        this.smsSending = false;
        this.toast.success(this.translate.instant('aging.sms_all_done', {
          sent: r.sent, skipped: (r.skipped || []).length, credits: r.credits_left ?? '—' }));
      },
      error: () => { this.smsSending = false; },
    });
  }

  get smsCount(): number { return this.allCustomers.filter(c => !!c.phone).length; }

  /** Phone link that dials on a mobile. */
  tel(p: string) { return 'tel:' + (p || '').replace(/[^\d+]/g, ''); }
}
