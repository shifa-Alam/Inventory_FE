import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { RouterLink } from '@angular/router';
import { waLink, telLink } from '../../shared/utils/whatsapp';
import { TenantSettingsService } from '../../core/services/tenant-settings.service';
import { ConfirmService } from '../../shared/services/confirm.service';
import { ToastService } from '../../shared/services/toast.service';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-aging',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, RouterLink],
  templateUrl: './aging.component.html',
  styleUrls: ['./aging.component.css']
})
export class AgingComponent implements OnInit {
  /** which ledger side is on screen */
  tab: 'customer' | 'supplier' = 'customer';

  loading = false;
  asOf = '';
  rows: any[] = [];
  totals: any = { b0_30: 0, b31_60: 0, b61_90: 0, b90_plus: 0, total: 0 };

  /** Customers tab: show only the ones worth a call today. */
  callToday = false;
  private shopName = '';

  constructor(private api: ApiService, private translate: TranslateService,
              private tenantSettings: TenantSettingsService,
              private confirmSvc: ConfirmService, private toast: ToastService,
              public auth: AuthService) {}

  smsSending = false;

  /** Customers on the current list who can get an SMS (have a phone). */
  get smsTargets(): any[] { return this.shownRows.filter(r => !!r.phone); }

  /** SMS reminder to everyone on the list, after one confirm. Uses SMS credits. */
  async smsAll() {
    const ids = this.smsTargets.map(r => r.customer_id);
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

  ngOnInit(): void {
    this.tenantSettings.getSettings().subscribe({ next: s => this.shopName = s.shop_name || '', error: () => {} });
    this.load();
  }

  /** Worth a call: money 61+ days old, or nothing paid for 30+ days (or ever). */
  needsCall(r: any): boolean {
    return (r.b61_90 + r.b90_plus) > 0 || r.days_since_paid == null || r.days_since_paid >= 30;
  }

  get shownRows(): any[] {
    return this.tab === 'customer' && this.callToday ? this.rows.filter(r => this.needsCall(r)) : this.rows;
  }

  get callCount(): number { return this.rows.filter(r => this.needsCall(r)).length; }

  tel(r: any): string { return telLink(r.phone); }

  /** Polite due reminder in the app language, typed into WhatsApp. */
  wa(r: any): string {
    const text = this.translate.instant('aging.wa_reminder', {
      name: r.name, due: this.fmt(r.total), shop: this.shopName,
    });
    return waLink(r.phone, text);
  }

  lastPaidLabel(r: any): string {
    if (r.days_since_paid == null) return this.translate.instant('aging.never_paid');
    if (r.days_since_paid === 0) return this.translate.instant('aging.paid_today');
    return this.translate.instant('aging.days_ago', { n: r.days_since_paid });
  }

  setTab(tab: 'customer' | 'supplier'): void {
    if (this.tab === tab) return;
    this.tab = tab;
    this.callToday = false;
    this.load();
  }

  load(): void {
    this.loading = true;
    const url = this.tab === 'customer' ? '/reports/customer-aging' : '/reports/supplier-aging';
    this.api.get(url).subscribe({
      next: (res: any) => {
        this.asOf = res.as_of;
        this.rows = res.rows ?? [];
        this.totals = res.totals ?? this.totals;
        this.loading = false;
      },
      error: () => { this.rows = []; this.loading = false; }
    });
  }

  fmt(n: number | null | undefined): string {
    return (Math.round((n ?? 0) * 100) / 100).toLocaleString('en-US');
  }

  /** share of the total sitting in the risky 61+ buckets */
  riskShare(): number {
    if (!this.totals.total) return 0;
    return Math.round((this.totals.b61_90 + this.totals.b90_plus) / this.totals.total * 100);
  }
}
