import { Component, OnInit } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ApiService } from '../../core/services/api.service';
import {
  TenantSettingsService, TenantInvoiceSettings, DEFAULT_INVOICE_SETTINGS,
} from '../../core/services/tenant-settings.service';

type PartyKind = 'customer' | 'supplier';

/**
 * Printable account statement for one customer or supplier: every dated event
 * that moved their balance, with a running balance. The route's `data.kind`
 * picks the party ('/customers/:id/statement' or '/suppliers/:id/statement');
 * the numbers come from GET /{customers|suppliers}/{id}/statement.
 */
@Component({
  selector: 'app-statement',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: './statement.component.html',
  styleUrls: ['./statement.component.css'],
})
export class StatementComponent implements OnInit {
  kind: PartyKind = 'customer';
  id = 0;
  dateFrom = '';
  dateTo = '';
  data: any = null;
  loading = false;
  settings: TenantInvoiceSettings = DEFAULT_INVOICE_SETTINGS;
  printedAt = new Date();

  constructor(
    private api: ApiService,
    private route: ActivatedRoute,
    private location: Location,
    private tenantSettings: TenantSettingsService,
  ) {}

  ngOnInit(): void {
    this.kind = (this.route.snapshot.data['kind'] as PartyKind) || 'customer';
    this.id = +(this.route.snapshot.paramMap.get('id') || 0);
    this.tenantSettings.getSettings().subscribe({
      next: (s) => { this.settings = s; },
      error: () => { this.settings = DEFAULT_INVOICE_SETTINGS; },
    });
    this.load();
  }

  load(): void {
    const params: any = {};
    if (this.dateFrom) params.date_from = this.dateFrom;
    if (this.dateTo) params.date_to = this.dateTo;
    this.loading = true;
    this.api.get(`/${this.kind}s/${this.id}/statement`, params).subscribe({
      next: (res: any) => { this.data = res; this.loading = false; },
      error: () => { this.loading = false; },
    });
  }

  clearDates(): void { this.dateFrom = ''; this.dateTo = ''; this.load(); }

  /** Translation key that differs between the customer and supplier views. */
  k(base: string): string { return `statement.${base}_${this.kind}`; }

  rangeLabel(): string {
    if (!this.data?.date_from && !this.data?.date_to) return '';
    return `${this.data.date_from || '…'} → ${this.data.date_to || '…'}`;
  }

  print(): void {
    this.printedAt = new Date();
    setTimeout(() => window.print(), 0);
  }

  back(): void { this.location.back(); }
}
