import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ApiService } from '../../core/services/api.service';
import { waLink } from '../../shared/utils/whatsapp';
import { dayMessage } from '../../shared/utils/day-message';
import { localDateStr } from '../../shared/utils/date.utils';
import {
  DEFAULT_INVOICE_SETTINGS, TenantInvoiceSettings, TenantSettingsService,
} from '../../core/services/tenant-settings.service';

/**
 * End-of-day sheet for the whole shop: what was sold, what money came in and
 * went out (by method), expenses, purchases, and each cashier's drawer count.
 * One page, printable.
 */
@Component({
  selector: 'app-day-close',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: './day-close.component.html',
  styleUrls: ['../statement/statement.component.css', './day-close.component.css'],
})
export class DayCloseComponent implements OnInit {
  day = localDateStr(new Date());
  data: any = null;
  loading = false;
  settings: TenantInvoiceSettings = DEFAULT_INVOICE_SETTINGS;
  printedAt = new Date();

  constructor(private api: ApiService, private tenantSettings: TenantSettingsService,
              private translate: TranslateService) {}

  ngOnInit(): void {
    this.tenantSettings.getSettings().subscribe({ next: s => this.settings = s, error: () => {} });
    this.load();
  }

  load(): void {
    this.loading = true;
    this.api.get('/reports/day-close', { day: this.day }).subscribe({
      next: (r: any) => { this.data = r; this.loading = false; },
      error: () => { this.loading = false; },
    });
  }

  methods(): string[] {
    if (!this.data) return [];
    return Array.from(new Set([...Object.keys(this.data.money_in_by_method || {}), ...Object.keys(this.data.money_out_by_method || {})]));
  }

  shiftShort(): number {
    return (this.data?.shifts || []).reduce((s: number, x: any) => s + (x.over_short || 0), 0);
  }

  /** Opens WhatsApp with the day's figures typed in; the user picks the chat. */
  waUrl(): string {
    return waLink('', dayMessage(this.data, this.settings.shop_name, (k, p) => this.translate.instant(k, p)));
  }

  print(): void { this.printedAt = new Date(); setTimeout(() => window.print(), 50); }
}
