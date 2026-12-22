import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../shared/services/toast.service';
import { ConfirmService } from '../../shared/services/confirm.service';
import { OnlineOrdersBadgeService } from './online-orders-badge.service';

/** Staff inbox for orders customers send from the client portal. Shows stock
 *  against each line (customers never see stock) and a combined "what to
 *  buy" list, then hands an order to the billing screen. */
@Component({
  selector: 'app-online-orders',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, RouterLink],
  templateUrl: './online-orders.component.html',
  styleUrls: ['./online-orders.component.css'],
})
export class OnlineOrdersComponent implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);
  private translate = inject(TranslateService);
  private toast = inject(ToastService);
  private confirmSvc = inject(ConfirmService);
  private badge = inject(OnlineOrdersBadgeService);
  auth = inject(AuthService);

  tab: 'OPEN' | 'DELIVERED' | 'CANCELLED' | '' = 'OPEN';
  orders: any[] = [];
  total = 0;
  page = 1;
  loading = false;
  shortage: any[] = [];
  shortOpen = false;
  portalLink = '';
  busy: number | null = null;

  ngOnInit() {
    this.badge.portalLink().subscribe(l => this.portalLink = l);
    this.load();
  }

  setTab(t: any) { this.tab = t; this.page = 1; this.load(); }

  load() {
    this.loading = true;
    const params: any = { page: this.page, page_size: 20 };
    if (this.tab) params.status = this.tab;
    this.api.get('/portal-orders/', params).subscribe({
      next: (r: any) => { this.orders = r.data || []; this.total = r.total || 0; this.loading = false; },
      error: () => { this.loading = false; },
    });
    this.api.get('/portal-orders/shortage').subscribe({ next: (r: any) => this.shortage = r || [], error: () => {} });
    this.badge.refresh();
  }

  get pages(): number { return Math.max(1, Math.ceil(this.total / 20)); }
  go(p: number) { this.page = p; this.load(); }

  shortLines(o: any): number { return (o.items || []).filter((i: any) => i.short > 0).length; }

  setStatus(o: any, status: string, ask?: string) {
    const run = () => {
      this.busy = o.id;
      this.api.post(`/portal-orders/${o.id}/status`, { status }).subscribe({
        next: () => { this.busy = null; this.toast.success(this.translate.instant('online_orders.status_saved')); this.load(); },
        error: () => { this.busy = null; },
      });
    };
    if (!ask) { run(); return; }
    this.confirmSvc.open(this.translate.instant(ask, { id: o.id }),
      { confirmLabel: this.translate.instant('common.yes'), danger: status === 'CANCELLED' })
      .then(ok => { if (ok) run(); });
  }

  bill(o: any) { this.router.navigate(['/billing'], { queryParams: { portal_order: o.id } }); }

  copyLink() {
    const text = this.portalLink;
    (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(
      () => this.toast.success(this.translate.instant('online_orders.link_copied')),
      () => window.prompt('', text));
  }
}
