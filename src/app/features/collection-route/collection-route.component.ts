import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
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

  areas: string[] = [];
  picked = new Set<string>();      // '' = every area; '-' = customers with no area
  minDue: number | null = null;
  data: any = null;
  loading = false;
  shopName = '';
  readonly today = new Date();

  ngOnInit() {
    this.api.get('/customers/areas').subscribe({ next: (a: any) => this.areas = a || [], error: () => {} });
    this.settings.getSettings().subscribe({ next: (s: any) => this.shopName = s?.name || '', error: () => {} });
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

  /** Phone link that dials on a mobile. */
  tel(p: string) { return 'tel:' + (p || '').replace(/[^\d+]/g, ''); }
}
