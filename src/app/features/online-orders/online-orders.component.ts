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
  badgeSvc = this.badge;

  /** Order being edited by the shop: item_id → {qty, note}. */
  editing: number | null = null;
  edits: Record<number, { qty: number; note: string }> = {};

  /** Printable packing list (confirmed + part-delivered orders). */
  packing: any[] | null = null;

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
  isOpen(o: any): boolean { return o.status === 'PENDING' || o.status === 'CONFIRMED' || o.status === 'PARTIAL'; }
  anyDelivered(o: any): boolean { return (o.items || []).some((i: any) => i.delivered > 0); }

  // ── Shortage → purchase (grouped by last supplier) ─────────────
  get shortGroups(): any[] {
    const g: Record<string, any> = {};
    for (const s of this.shortage) {
      const k = String(s.supplier_id ?? '');
      (g[k] ||= { supplier_id: s.supplier_id ?? null, supplier_name: s.supplier_name, items: [] }).items.push(s);
    }
    return Object.values(g).sort((a: any, b: any) => (a.supplier_id ? 0 : 1) - (b.supplier_id ? 0 : 1));
  }

  /** Open New Purchase pre-filled (same path as the reorder list); nothing is saved yet. */
  makePurchase(g: any) {
    const items = g.items.map((s: any) => ({ product_id: s.product_id, quantity: Math.ceil(s.short * 1000) / 1000,
                                             rate: +s.last_price || 0 }));
    this.router.navigate(['/purchase'], { state: { reorder: { supplier_id: g.supplier_id, items } } });
  }

  // ── Shop edits an order ────────────────────────────────────────
  startEdit(o: any) {
    this.editing = o.id;
    this.edits = {};
    for (const it of o.items) this.edits[it.item_id] = { qty: it.quantity, note: it.staff_note || '' };
  }
  cancelEdit() { this.editing = null; this.edits = {}; }
  saveEdit(o: any) {
    const items = o.items.map((it: any) => ({ item_id: it.item_id, quantity: +this.edits[it.item_id].qty || 0,
                                              note: this.edits[it.item_id].note || '' }));
    this.busy = o.id;
    this.api.put(`/portal-orders/${o.id}/items`, { items }).subscribe({
      next: () => { this.busy = null; this.cancelEdit(); this.toast.success(this.translate.instant('online_orders.edit_saved')); this.load(); },
      error: () => { this.busy = null; },
    });
  }

  // ── Packing list ───────────────────────────────────────────────
  printPacking() {
    this.api.get('/portal-orders/', { status: 'OPEN', page: 1, page_size: 100 }).subscribe({
      next: (r: any) => {
        const list = (r.data || []).filter((o: any) => o.status === 'CONFIRMED' || o.status === 'PARTIAL')
          .map((o: any) => ({ ...o, items: o.items.filter((i: any) => i.remaining > 0) }))
          .filter((o: any) => o.items.length)
          .sort((a: any, b: any) => (a.need_by || '9999').localeCompare(b.need_by || '9999') || a.id - b.id);
        if (!list.length) { this.toast.info(this.translate.instant('online_orders.pack_none')); return; }
        this.packing = list;
        document.body.classList.add('print-packing');
        setTimeout(() => {
          window.print();
          document.body.classList.remove('print-packing');
          this.packing = null;
        }, 150);
      },
    });
  }

  get now() { return new Date(); }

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

  closeRest(o: any) { this.setStatus(o, 'DELIVERED', 'online_orders.ask_close_rest'); }

  bill(o: any) { this.router.navigate(['/billing'], { queryParams: { portal_order: o.id } }); }

  copyLink() {
    const text = this.portalLink;
    (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(
      () => this.toast.success(this.translate.instant('online_orders.link_copied')),
      () => window.prompt('', text));
  }
}
