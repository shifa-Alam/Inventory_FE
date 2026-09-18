import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { Location } from '@angular/common';
import { ApiService } from '../../core/services/api.service';
import { TenantSettingsService, TenantInvoiceSettings, DEFAULT_INVOICE_SETTINGS } from '../../core/services/tenant-settings.service';
import { TranslatePipe } from '@ngx-translate/core';


@Component({
  selector: 'app-purchase-view',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  templateUrl: './purchase-view.component.html',
  styleUrl: './purchase-view.component.css'
})
export class PurchaseViewComponent {

  purchase: any;
  /** Own shop's identity for the letterhead — this was hardcoded to "Amira
   *  Traders" before, so every tenant's purchase orders printed someone
   *  else's business name. Same source the sale invoice templates use. */
  settings: TenantInvoiceSettings = DEFAULT_INVOICE_SETTINGS;

  constructor(
    private route: ActivatedRoute,
    private api: ApiService,
    private tenantSettings: TenantSettingsService,
    public location: Location
  ) { }

  ngOnInit() {
    this.loadPurchase();
    this.tenantSettings.getSettings().subscribe({
      next: (s) => { this.settings = s; },
      error: () => { this.settings = DEFAULT_INVOICE_SETTINGS; },
    });
  }

  loadPurchase() {

    const id = this.route.snapshot.paramMap.get('id');

    if (!id) return;

    this.api.get(`/purchases/${id}`)
      .subscribe({
        next: (res: any) => {
          this.purchase = res;
        },
        error: () => {}
      });

  }

  print(): void {
    window.print();
  }
}