import { Component, OnInit } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import {
  TenantSettingsService, TenantInvoiceSettings, DEFAULT_INVOICE_SETTINGS,
} from '../../core/services/tenant-settings.service';

/**
 * Printable purchase-return slip (A4): what went back to the supplier, at
 * what value, any refund received, with signature lines for both sides.
 * Data comes from GET /purchase-returns/{id}. A supplier-wise return books
 * one return per invoice; '/purchase-return/print?ids=1,2' merges them into
 * a single slip with an invoice column.
 */
@Component({
  selector: 'app-purchase-return-slip',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  templateUrl: './purchase-return-slip.component.html',
  styleUrls: ['../statement/statement.component.css', './purchase-return-slip.component.css'],
})
export class PurchaseReturnSlipComponent implements OnInit {
  data: any = null;
  loading = false;
  failed = false;
  multi = false;     // several returns merged → show the invoice per line
  settings: TenantInvoiceSettings = DEFAULT_INVOICE_SETTINGS;

  constructor(
    private api: ApiService,
    private route: ActivatedRoute,
    private location: Location,
    private tenantSettings: TenantSettingsService,
  ) {}

  ngOnInit(): void {
    const single = this.route.snapshot.paramMap.get('id');
    const ids = single ? [+single]
      : (this.route.snapshot.queryParamMap.get('ids') || '').split(',').map(x => +x).filter(x => x > 0);
    this.tenantSettings.getSettings().subscribe({
      next: (s) => { this.settings = s; },
      error: () => { this.settings = DEFAULT_INVOICE_SETTINGS; },
    });
    if (!ids.length) { this.failed = true; return; }
    this.loading = true;
    forkJoin(ids.map(id => this.api.get(`/purchase-returns/${id}`))).subscribe({
      next: (list: any[]) => { this.data = this.merge(list); this.loading = false; },
      error: () => { this.loading = false; this.failed = true; },
    });
  }

  private merge(list: any[]): any {
    if (list.length === 1) return list[0];
    this.multi = true;
    const first = list[0];
    const sum = (k: string) => list.reduce((s, r) => s + (+r[k] || 0), 0);
    return {
      ...first,
      return_no: list.map(r => r.return_no).join(', '),
      invoice_no: list.map(r => r.invoice_no).filter(Boolean).join(', '),
      items: list.flatMap(r => (r.items || []).map((i: any) => ({ ...i, invoice_no: r.invoice_no }))),
      total_amount: sum('total_amount'),
      refund_amount: sum('refund_amount'),
      refund_method: list.find(r => r.refund_method)?.refund_method || null,
    };
  }

  get totalQty(): number {
    return (this.data?.items || []).reduce((s: number, i: any) => s + (+i.quantity || 0), 0);
  }

  print(): void { setTimeout(() => window.print(), 0); }

  back(): void { this.location.back(); }
}
