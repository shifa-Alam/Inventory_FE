import { VoiceSearchComponent } from '../../shared/components/voice-search/voice-search.component';
import { Component, OnInit, OnDestroy, inject, DestroyRef, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { environment } from '../../../environments/environment';
import { PtIconComponent } from './portal-icon.component';
import { PortalApiService } from './portal-api.service';
import { LanguageService } from '../../core/services/language.service';
import { AssetUrlPipe } from '../../shared/pipes/asset-url.pipe';
import { localDateStr } from '../../shared/utils/date.utils';

type View = 'loading' | 'login' | 'catalog' | 'cart' | 'orders' | 'done' | 'noshop';

interface CartLine { id: number; name: string; image_url: string | null; unit: string | null; qty: number;
  min?: number | null; pack?: number | null; base_unit?: string | null; whole?: boolean; }

export interface Tile { id: string; title: string; image_url: string | null; items: any[]; }

/**
 * Client order portal (route /order/:shop) — a customer such as a pharmacy
 * logs in with mobile + PIN, picks products (photo + name only, never a
 * price or stock figure) and sends an order. Built phone-first.
 */
@Component({
  selector: 'app-portal',
  standalone: true,
  imports: [VoiceSearchComponent, PtIconComponent, CommonModule, FormsModule, TranslatePipe, AssetUrlPipe],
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
  /** Products as shown: all sizes of one product are one tile. */
  tiles: Tile[] = [];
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

  /** "Same as last time?" — shown when a regular customer is due again. */
  suggest: { order: any; since: number; every: number } | null = null;

  /** Products this customer takes most often (top of the catalog). */
  frequent: any[] = [];
  private frequentLoaded = false;

  // ── Add to home screen ────────────────────────────────────
  private installEvt: any = null;
  canInstall = false;
  readonly isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  readonly standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  installHintOff = localStorage.getItem('portal.install.off') === '1';
  private manifestEl: HTMLLinkElement | null = null;
  private manifestOrig = '';
  private themeOrig: [HTMLMetaElement, string][] = [];
  private onInstallable = (e: Event) => { e.preventDefault(); this.installEvt = e; this.canInstall = true; };

  ngOnInit() {
    document.body.classList.add('portal-body');
    // Phone status bar in the header's navy instead of the staff app's colour.
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach(m => {
      this.themeOrig.push([m, m.content]); m.content = '#0a1f3f';
    });
    this.shop = this.route.snapshot.paramMap.get('shop') || '';
    // Installing from here should make a "<shop> order" icon that opens this
    // page, not the staff POS — point the page at the shop's own manifest.
    this.manifestEl = document.querySelector('link[rel="manifest"]');
    if (this.manifestEl) {
      this.manifestOrig = this.manifestEl.getAttribute('href') || '';
      this.manifestEl.setAttribute('href', `${environment.apiUrl}/portal/shop/${encodeURIComponent(this.shop)}/manifest`);
    }
    window.addEventListener('beforeinstallprompt', this.onInstallable);
    this.search$.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadProducts(true));

    this.api.get(`/shop/${encodeURIComponent(this.shop)}`).subscribe({
      next: (s) => {
        this.shopInfo = s;
        document.title = s.name;
        const key = this.takeLinkKey();
        if (!key) { this.openWithSession(); return; }
        // A used link still opens the page while the phone is logged in, so
        // the same WhatsApp message keeps working as a shortcut.
        this.api.post('/link-login', { shop: this.shop, token: key }).subscribe({
          next: () => this.openWithSession('portal.err_cookie'),
          error: (e) => this.openWithSession(e.status === 401 || e.status === 422 ? 'portal.err_link' : 'portal.err_network'),
        });
      },
      error: () => { this.view = 'noshop'; },
    });
  }

  /** One-time login key from "…/order/shop#k=KEY", removed from the address
   *  bar at once so it isn't shared or bookmarked. */
  private takeLinkKey(): string {
    const m = /^#k=([\w-]{20,100})$/.exec(location.hash);
    if (m) history.replaceState(history.state, '', location.pathname + location.search);
    return m ? m[1] : '';
  }

  private openWithSession(failKey = '') {
    this.api.get('/me').subscribe({
      next: (m) => { this.setMe(m); this.enterCatalog(); },
      error: () => { this.view = 'login'; if (failKey) this.loginError = this.translate.instant(failKey); },
    });
  }

  ngOnDestroy() {
    document.body.classList.remove('portal-body');
    this.themeOrig.forEach(([m, c]) => m.content = c);
    clearTimeout(this.msgTimer);
    window.removeEventListener('beforeinstallprompt', this.onInstallable);
    if (this.manifestEl) this.manifestEl.setAttribute('href', this.manifestOrig);
  }

  /** A customer who orders regularly (2+ orders) and whose usual gap has
   *  passed gets their last order offered back. Typical gap = median of the
   *  gaps between their orders, so one odd week doesn't skew it. */
  private dueAgain(orders: any[]): { order: any; since: number; every: number } | null {
    const ok = orders.filter(o => o.status !== 'CANCELLED')
      .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
    if (ok.length < 2) return null;
    const day = 86400000;
    const gaps = ok.slice(0, 6).slice(1).map((o, i) => (+new Date(ok[i].created_at) - +new Date(o.created_at)) / day).sort((a, b) => a - b);
    const every = Math.max(1, Math.round(gaps[Math.floor(gaps.length / 2)]));
    const since = Math.floor((Date.now() - +new Date(ok[0].created_at)) / day);
    if (since < Math.max(1, every - 1)) return null;
    if (localStorage.getItem(this.suggestKey()) === String(ok[0].id)) return null;
    return { order: ok[0], since, every };
  }

  private suggestKey() { return `portal.suggest.off.${this.shop}.${this.me?.id ?? ''}`; }

  suggestNames(): string {
    const items = (this.suggest?.order.items || []).filter((i: any) => +i.quantity > 0);
    return items.slice(0, 3).map((i: any) => i.name).join(', ') + (items.length > 3 ? '…' : '');
  }

  takeSuggestion() {
    const s = this.suggest;
    this.suggest = null;
    if (s) { localStorage.setItem(this.suggestKey(), String(s.order.id)); this.reorder(s.order); }
  }

  skipSuggestion() {
    if (this.suggest) localStorage.setItem(this.suggestKey(), String(this.suggest.order.id));
    this.suggest = null;
  }

  /** Show the "put on home screen" tip (Android prompt, or iPhone steps). */
  get showInstall(): boolean { return !this.standalone && (this.canInstall || this.isIos); }

  install() {
    this.menuOpen = false;
    if (this.installEvt) {
      this.installEvt.prompt();
      this.installEvt.userChoice?.finally(() => { this.installEvt = null; this.canInstall = false; });
      return;
    }
    if (this.isIos) {
      this.msg = this.translate.instant('portal.install_ios');
      clearTimeout(this.msgTimer);
      this.msgTimer = setTimeout(() => this.msg = '', 7000);
    }
  }

  hideInstallHint() { this.installHintOff = true; localStorage.setItem('portal.install.off', '1'); }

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
          next: (m) => { this.loggingIn = false; this.setMe(m); this.pin = ''; this.enterCatalog(); },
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
    this.cart = {};
    this.frequent = []; this.frequentLoaded = false; this.suggest = null;
    this.view = 'login';
  }

  /** Logged-in customer known → load *their* cart (one phone may be shared). */
  private setMe(m: any) {
    this.me = m;
    try { localStorage.removeItem('portal.cart.' + this.shop); } catch { /* old shared key */ }
    this.loadCart();
  }

  // ── Phone Back button ─────────────────────────────────────
  // Cart / my orders / done are screens inside one page. Each gets a history
  // entry so the phone's Back returns to the product list instead of leaving
  // the portal. Moving between those screens replaces the entry, so one Back
  // always lands on the list.
  private goSub(v: View) {
    const st = { ...(history.state || {}), pv: v };
    if (history.state?.pv) history.replaceState(st, '');
    else history.pushState(st, '');
    this.view = v;
    this.menuOpen = false;
    window.scrollTo(0, 0);
  }

  /** ← in the top bar and "add more" links: same as the phone's Back. */
  backToList() {
    if (history.state?.pv) history.back();
    else this.enterCatalog();
  }

  @HostListener('window:popstate', ['$event'])
  onPop(ev: PopStateEvent) {
    if (!this.me) return;
    const pv = ev.state?.pv;
    this.menuOpen = false;
    if (pv === 'orders') this.openOrders(false);
    else if (pv === 'cart') { this.view = 'cart'; }
    else this.enterCatalog();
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
    if (!this.frequentLoaded) {
      this.frequentLoaded = true;
      this.api.get('/frequent').subscribe({ next: (f) => this.frequent = f || [], error: () => {} });
      this.api.get('/orders').subscribe({ next: (o) => this.suggest = this.dueAgain(o || []), error: () => {} });
    }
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
        this.tiles = this.toTiles(this.products);
        this.total = r.total;
        this.loadingProducts = false;
      },
      error: (e) => { this.loadingProducts = false; if (!this.sessionLost(e)) this.flash('portal.err_network'); },
    });
  }

  toTiles(list: any[]): Tile[] {
    const by = new Map<string, Tile>();
    for (const p of list) {
      const t = by.get(p.group);
      if (!t) by.set(p.group, { id: p.group, title: p.title || p.name, image_url: p.image_url, items: [p] });
      else if (!t.items.some(x => x.id === p.id)) { t.items.push(p); t.image_url ||= p.image_url; }
    }
    for (const t of by.values()) if (t.items.length === 1) t.title = t.items[0].name;
    return [...by.values()];
  }

  /** What to call one size inside a tile: "22g", or the full name when the
   *  size is missing or two products share it. */
  sizeLabel(t: Tile, p: any): string {
    return p.size && t.items.filter(x => x.size === p.size).length === 1 ? p.size : p.name;
  }

  more() { this.page++; this.loadProducts(false); }

  // ── Cart ──────────────────────────────────────────────────
  private cartKey() { return `portal.cart.${this.shop}.${this.me?.id ?? ''}`; }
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
      base_unit: p.base_unit ?? cur?.base_unit ?? null, whole: p.whole ?? cur?.whole ?? false, qty };
  }

  /** Boxes / cartons are ordered whole. */
  isWhole(p: any): boolean { return !!(p.whole ?? this.cart[p.id]?.whole); }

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

  /** Usual products: one tap puts in what they took last time. */
  addLast(p: any) {
    if (!p.last_qty) { this.add(p); return; }
    this.cart[p.id] = this.line(p, Math.max(p.last_qty, this.minOf(p)));
    this.saveCart();
  }

  setQty(p: any, v: any, el?: HTMLInputElement) {
    let n = Math.round((parseFloat(String(v).replace(/[০-৯]/g, d => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))) || 0) * 100) / 100;
    if (this.isWhole(p) && n !== Math.round(n)) {
      n = Math.max(1, Math.round(n));
      this.msg = this.translate.instant('portal.whole_only', { unit: p.unit || '' });
      clearTimeout(this.msgTimer);
      this.msgTimer = setTimeout(() => this.msg = '', 3000);
    }
    if (n <= 0) { delete this.cart[p.id]; this.saveCart(); if (el) el.value = ''; return; }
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

  openCart() { this.sendError = ''; this.goSub('cart'); }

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
        this.goSub('done');
      },
      error: (e) => {
        this.sending = false;
        if (this.sessionLost(e)) return;
        const d = e?.error?.detail || '';
        if (d && typeof d === 'object' && d.code === 'unavailable') {
          // Hidden / removed since it went into the cart: drop it and say which.
          for (const id of d.product_ids || []) delete this.cart[id];
          this.saveCart();
          this.sendError = this.translate.instant('portal.err_unavailable_named', { names: (d.names || []).join(', ') });
          return;
        }
        if (d && typeof d === 'object' && d.code === 'whole_qty') {
          this.sendError = this.translate.instant('portal.err_whole', { name: d.name, unit: d.unit || '' });
          return;
        }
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
  openOrders(push = true) {
    if (push) this.goSub('orders');
    else { this.view = 'orders'; this.menuOpen = false; window.scrollTo(0, 0); }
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
      if (!(+it.quantity > 0)) continue;           // lines the shop dropped
      const cur = this.cart[it.product_id];
      this.cart[it.product_id] = { id: it.product_id, name: it.name, image_url: cur?.image_url ?? null,
        unit: it.unit, qty: (cur?.qty || 0) + it.quantity };
    }
    this.saveCart();
    this.flash('portal.reorder_added');
    this.openCart();
  }

  statusClass(s: string) {
    return { PENDING: 'st-wait', CONFIRMED: 'st-conf', PARTIAL: 'st-part', DELIVERED: 'st-ok', CANCELLED: 'st-cancel' }[s] || '';
  }

  // ── Looks ─────────────────────────────────────────────────
  byId = (_: number, x: any) => x.id;

  /** A steady soft colour for a product with no photo. */
  tint(name: string): string {
    let h = 0;
    for (const ch of name || '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return 't' + (h % 6);
  }

  itemNames(o: any): string { return (o.items || []).map((i: any) => i.name).join(', '); }

  /** How far an order has come: 1 waiting, 2 confirmed, 3 delivered. */
  stepOf(status: string): number {
    return ({ PENDING: 1, CONFIRMED: 2, PARTIAL: 3, DELIVERED: 3 } as Record<string, number>)[status] || 0;
  }

  initial(name: string) { return (name || '?').trim().charAt(0).toUpperCase(); }

  private flash(key: string) {
    this.msg = this.translate.instant(key);
    clearTimeout(this.msgTimer);
    this.msgTimer = setTimeout(() => this.msg = '', 2600);
  }
}
