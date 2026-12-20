import { Component, ElementRef, HostListener, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subject, forkJoin, of } from 'rxjs';
import { catchError, debounceTime, switchMap } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';

interface Hit { kind: 'product' | 'customer' | 'sale' | 'purchase' | 'supplier'; title: string; sub: string; link?: any[]; }

/**
 * Ctrl+K anywhere: one box that finds products (price + stock shown right
 * there), customers, suppliers, sale invoices and purchases. ↑↓ + Enter to
 * open, Esc to close. Each source fails quietly, so a role that cannot read
 * one list still gets the rest.
 */
@Component({
  selector: 'app-global-search',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: './global-search.component.html',
  styleUrls: ['./global-search.component.css'],
})
export class GlobalSearchComponent {
  @ViewChild('box') box?: ElementRef<HTMLInputElement>;
  open = false;
  q = '';
  hits: Hit[] = [];
  sel = 0;
  loading = false;
  private input$ = new Subject<string>();

  constructor(private api: ApiService, private router: Router, private auth: AuthService) {
    this.input$.pipe(
      debounceTime(250),
      switchMap(q => {
        if (q.trim().length < 2) return of(null);
        this.loading = true;
        const safe = <T>(o: any) => o.pipe(catchError(() => of(null)));
        const manage = this.auth.canManage();
        return forkJoin({
          products: safe(this.api.get('/products/search', { q })),
          customers: safe(this.api.get('/customers/', { search: q, page_size: 5 })),
          sales: safe(this.api.get('/sales/', { invoice_no: q, page_size: 5 })),
          purchases: manage ? safe(this.api.get('/purchases/', { search: q, page_size: 5 })) : of(null),
          suppliers: manage ? safe(this.api.get('/suppliers/', { name: q, page_size: 5 })) : of(null),
        });
      }),
    ).subscribe((r: any) => {
      this.loading = false;
      this.hits = r ? this.toHits(r) : [];
      this.sel = 0;
    });
  }

  private list(x: any): any[] { return Array.isArray(x) ? x : (x?.data ?? x?.items ?? []); }

  private toHits(r: any): Hit[] {
    const out: Hit[] = [];
    for (const p of this.list(r.products).slice(0, 6)) {
      out.push({ kind: 'product', title: p.name,
        sub: `৳${(+p.sale_price || 0).toLocaleString()} · ${p.current_stock ?? 0} in stock${p.barcode ? ' · ' + p.barcode : ''}` });
    }
    for (const c of this.list(r.customers).slice(0, 5)) {
      out.push({ kind: 'customer', title: c.name, sub: [c.phone, c.current_due > 0 ? `due ৳${(+c.current_due).toLocaleString()}` : ''].filter(Boolean).join(' · '),
        link: ['/customers', c.id, 'statement'] });
    }
    for (const s of this.list(r.suppliers).slice(0, 5)) {
      out.push({ kind: 'supplier', title: s.name, sub: s.phone || '', link: ['/suppliers', s.id, 'statement'] });
    }
    for (const s of this.list(r.sales).slice(0, 5)) {
      out.push({ kind: 'sale', title: s.invoice_no, sub: `${s.customer_name || ''} · ৳${(+s.total_amount || +s.grand_total || 0).toLocaleString()}`,
        link: ['/invoice', s.id] });
    }
    for (const p of this.list(r.purchases).slice(0, 5)) {
      out.push({ kind: 'purchase', title: p.invoice_no, sub: `${p.supplier_name || ''} · ৳${(+p.total_amount || 0).toLocaleString()}`,
        link: ['/purchase', p.id] });
    }
    return out;
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      this.open ? this.close() : this.show();
      return;
    }
    if (!this.open) return;
    if (e.key === 'Escape') { e.preventDefault(); this.close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); if (this.hits.length) this.sel = (this.sel + 1) % this.hits.length; }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (this.hits.length) this.sel = (this.sel - 1 + this.hits.length) % this.hits.length; }
    else if (e.key === 'Enter') { e.preventDefault(); const h = this.hits[this.sel]; if (h) this.go(h); }
  }

  show() {
    this.open = true;
    setTimeout(() => { this.box?.nativeElement.focus(); this.box?.nativeElement.select(); }, 0);
  }

  close() { this.open = false; }

  onInput(v: string) { this.input$.next(v); }

  go(h: Hit) {
    if (!h.link) return;          // products: the info line is the answer
    this.close();
    this.router.navigate(h.link);
  }

  icon(k: Hit['kind']): string {
    return { product: '📦', customer: '👤', supplier: '🏭', sale: '🧾', purchase: '📥' }[k];
  }
}
