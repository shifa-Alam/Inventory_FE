import { Component, OnInit, OnDestroy, inject, DestroyRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PortalApiService } from './portal-api.service';
import { LanguageService } from '../../core/services/language.service';
import { AssetUrlPipe } from '../../shared/pipes/asset-url.pipe';
import { localDateStr } from '../../shared/utils/date.utils';

type View = 'loading' | 'login' | 'catalog' | 'cart' | 'orders' | 'done' | 'noshop';

interface CartLine { id: number; name: string; image_url: string | null; unit: string | null; qty: number;
  min?: number | null; pack?: number | null; base_unit?: string | null; }

/**
 * Client order portal (route /order/:shop) — a customer such as a pharmacy
 * logs in with mobile + PIN, picks products (photo + name only, never a
 * price or stock figure) and sends an order. Built phone-first.
 */
@Component({
  selector: 'app-portal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, AssetUrlPipe],
  templateUrl: './portal.component.html',
  styleUrls: ['./portal.component.css'],
})
export class PortalComponent implements OnInit, OnDestroy {
  private destroyRef = inject(DestroyRef);
  private route = inject(ActivatedRoute);
  private api = inject(PortalApiService);
  private translate = inject(TranslateService);
  lang = inject(LanguageService);

  shop = '';
  shopInfo: any = null;
  me: any = null;
  view: View = 'loading';

  // login
  phone = '';
  pin = '';
  loginError = '';
  loggingIn = false;

  // catalog
  categories: any[] = [];
  categoryId: number | null = null;
  q = '';
  products: any[] = [];
  total = 0;
  page = 1;
  loadingProducts = false;
  private search$ = new Subject<void>();

  // cart
  cart: Record<number, CartLine> = {};
  needBy: 'today' | 'tomorrow' | 'pick' | 'none' = 'none';
  pickDate = '';
  note = '';
  sending = false;
  sendError = '';
  lastOrder: any = null;

  // orders
  orders: any[] = [];
  loadingOrders = false;
  openOrderId: number | null = null;
  menuOpen = false;

  msg = '';
  private msgTimer: any;

  readonly today = localDateStr();

  ngOnInit() {
    document.body.classList.add('portal-body');
    this.shop = this.route.snapshot.paramMap.get('shop') || '';
    this.loadCart();
    this.search$.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadProducts(true));

    this.api.get(`/shop/${encodeURIComponent(this.shop)}`).subscribe({
      next: (s) => {
        this.shopInfo = s;
        document.title = s.name;
        this.api.get('/me').subscribe({
          next: (m) => { this.me = m; this.enterCatalog(); },
          error: () => { this.view = 'login'; },
        });
      },
      error: () => { this.view = 'noshop'; },
    });
  }

  ngOnDestroy() { document.body.classList.remove('portal-body'); clearTimeout(this.msgTimer); }

  // ── Login ─────────────────────────────────────────────────
  login() {
    this.loginError = '';
    const phone = this.phone.trim();
    const pin = this.pin.trim();
    if (phone.replace(/\D/g, '').length < 6 && !/[০-৯]/.test(phone)) {
      this.loginError = this.translate.instant('portal.err_phone'); return;
    }
    if (!/^[0-9০-৯]{4,6}$/.test(pin)) { this.loginError = this.translate.instant('portal.err_pin'); return; }
    this.loggingIn = true;
    this.api.post('/login', { shop: this.shop, phone, pin }).subscribe({
      next: () => {
        this.api.get('/me').subscribe({
          next: (m) => { this.loggingIn = false; this.me = m; this.pin = ''; this.enterCatalog(); },
          error: () => { this.loggingIn = false; this.loginError = this.translate.instant('portal.err_cookie'); },
        });
      },
      error: (e) => {
        this.loggingIn = false;
        this.loginError = this.translate.instant(e.status === 429 ? 'portal.err_locked'
          : e.status === 401 ? 'portal.err_wrong' : 'portal.err_network');
      },
    });
  }

  logout() {
    this.menuOpen = false;
    this.api.post('/logout').subscribe({ complete: () => {}, error: () => {} });
    this.me = null;
    this.view = 'login';
  }

  private sessionLost(e: any): boolean {
    if (e?.status === 401) { this.me = null; this.view = 'login'; this.loginError = this.translate.instant('portal.err_session'); return true; }
    return false;
  }

  // ── Catalog ───────────────────────────────────────────────
  enterCatalog() {
    this.view = 'catalog';
    if (!this.categories.length) {
      this.api.get('/categories').subscribe({ next: (c) => this.categories = c || [], error: (e) => this.sessionLost(e) });
    }
    if (!this.products.length) this.loadProducts(true);
  }

  pickCategory(id: number | null) { this.categoryId = id; this.loadProducts(true); }
  onSearch() { this.search$.next(); }
  clearSearch() { this.q = ''; this.loadProducts(true); }

  loadProducts(reset: boolean) {
    if (reset) { this.page = 1; }
    this.loadingProducts = true;
    this.api.get('/products', { q: this.q.trim(), category_id: this.categoryId, page: this.page, page_size: 40 }).subscribe({
      next: (r) => {
        this.products = reset ? r.items : [...this.products, ...r.items];
        this.total = r.total;
        this.loadingProducts = false;
      },
      error: (e) => { this.loadingProducts = false; if (!this.sessionLost(e)) this.flash('portal.err_network'); },
    });
  }

  more() { this.page++; this.loadProducts(false); }

  // ── Cart ──────────────────────────────────────────────────
  private cartKey() { return 'portal.cart.' + this.shop; }
  private loadCart() {
    try { this.cart = JSON.parse(localStorage.getItem(this.cartKey()) || '{}') || {}; } catch { this.cart = {}; }
  }
  private saveCart() { try { localStorage.setItem(this.cartKey(), JSON.stringify(this.cart)); } catch { /* ignore */ } }

  qty(id: number): number { return this.cart[id]?.qty || 0; }
  get lines(): CartLine[] { return Object.values(this.cart); }
  get lineCount(): number { return this.lines.length; }

  private line(p: any, qty: number): CartLine {
    const cur = this.cart[p.id];
    return { id: p.id, name: p.name, image_url: p.image_url ?? cur?.image_url ?? null, unit: p.unit ?? cur?.unit ?? null,
      min: p.min_qty ?? p.min ?? cur?.min ?? null, pack: p.pack ?? cur?.pack ?? null,
      base_unit: p.base_unit ?? cur?.base_unit ?? null, qty };
  }

  private minOf(p: any): number { return +(p.min_qty ?? p.min ?? this.cart[p.id]?.min ?? 0) || 0; }

  /** + / − : the first tap adds the minimum; going below the minimum removes it. */
  add(p: any, d = 1) {
    const min = this.minOf(p);
    const cur = this.cart[p.id]?.qty || 0;
    let next = Math.round((cur + d) * 100) / 100;
    if (!cur && d > 0) next = Math.max(min, 1);
    if (next < min || next <= 0) { delete this.cart[p.id]; this.saveCart(); return; }
    this.cart[p.id] = this.line(p, next);
    this.saveCart();
  }

  setQty(p: any, v: any, el?: HTMLInputElement) {
    let n = Math.round((parseFloat(String(v).replace(/[০-৯]/g, d => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))) || 0) * 100) / 100;
    if (n <= 0) { delete this.cart[p.id]; this.saveCart(); return; }
    const min = this.minOf(p);
    if (n < min) {
      n = min;
      this.msg = this.translate.instant('portal.min_raised', { n: min, unit: p.unit || '' });
      clearTimeout(this.msgTimer);
      this.msgTimer = setTimeout(() => this.msg = '', 3000);
    }
    this.cart[p.id] = this.line(p, Math.min(n, 100000));
    this.saveCart();
    // The bound value may be unchanged (e.g. 2 → typed 1 → back to 2), in
    // which case Angular won't repaint the box — set it directly.
    if (el) el.value = String(this.cart[p.id].qty);
  }

  remove(id: number) { delete this.cart[id]; this.saveCart(); }

  openCart() { this.sendError = ''; this.view = 'cart'; window.scrollTo(0, 0); }

  needByDate(): string | null {
    if (this.needBy === 'today') return this.today;
    if (this.needBy === 'tomorrow') {
      const d = new Date(); d.setDate(d.getDate() + 1);
      return localDateStr(d);
    }
    if (this.needBy === 'pick') return this.pickDate || null;
    return null;
  }

  send() {
    if (!this.lineCount || this.sending) return;
    if (this.needBy === 'pick' && !this.pickDate) { this.sendError = this.translate.instant('portal.err_date'); return; }
    this.sending = true;
    this.sendError = '';
    this.api.post('/orders', {
      items: this.lines.map(l => ({ product_id: l.id, quantity: l.qty })),
      need_by: this.needByDate(),
      note: this.note.trim() || null,
    }).subscribe({
      next: (o) => {
        this.sending = false;
        this.lastOrder = o;
        this.cart = {}; this.saveCart();
        this.note = ''; this.needBy = 'none'; this.pickDate = '';
        this.view = 'done';
        window.scrollTo(0, 0);
      },
      error: (e) => {
        this.sending = false;
        if (this.sessionLost(e)) return;
        const d = e?.error?.detail || '';
        if (d && typeof d === 'object' && d.code === 'min_qty') {
          this.sendError = this.translate.instant('portal.err_min', { name: d.name, n: d.min, unit: d.unit || '' });
          const l = this.cart[d.product_id];
          if (l) { l.min = d.min; this.saveCart(); }
          return;
        }
        this.sendError = this.translate.instant(
          String(d).includes('no longer available') ? 'portal.err_unavailable'
            : String(d).includes('not taking orders') ? 'portal.err_closed'
              : e.status === 429 ? 'portal.err_too_many' : 'portal.err_network');
      },
    });
  }

  // ── Orders ────────────────────────────────────────────────
  openOrders() {
    this.menuOpen = false;
    this.view = 'orders';
    window.scrollTo(0, 0);
    this.loadingOrders = true;
    this.api.get('/orders').subscribe({
      next: (o) => { this.orders = o || []; this.loadingOrders = false; },
      error: (e) => { this.loadingOrders = false; if (!this.sessionLost(e)) this.flash('portal.err_network'); },
    });
  }

  toggleOrder(id: number) { this.openOrderId = this.openOrderId === id ? null : id; }

  cancelOrder(o: any) {
    if (!confirm(this.translate.instant('portal.cancel_confirm', { id: o.id }))) return;
    this.api.post(`/orders/${o.id}/cancel`).subscribe({
      next: (r) => { Object.assign(o, r); this.flash('portal.cancelled'); },
      error: (e) => { if (!this.sessionLost(e)) this.flash('portal.err_cancel'); },
    });
  }

  reorder(o: any) {
    for (const it of o.items) {
      const cur = this.cart[it.product_id];
      this.cart[it.product_id] = { id: it.product_id, name: it.name, image_url: cur?.image_url ?? null,
        unit: it.unit, qty: (cur?.qty || 0) + it.quantity };
    }
    this.saveCart();
    this.flash('portal.reorder_added');
    this.openCart();
  }

  statusClass(s: string) {
    return { PENDING: 'st-wait', CONFIRMED: 'st-conf', DELIVERED: 'st-ok', CANCELLED: 'st-cancel' }[s] || '';
  }

  initial(name: string) { return (name || '?').trim().charAt(0).toUpperCase(); }

  private flash(key: string) {
    this.msg = this.translate.instant(key);
    clearTimeout(this.msgTimer);
    this.msgTimer = setTimeout(() => this.msg = '', 2600);
  }
}
