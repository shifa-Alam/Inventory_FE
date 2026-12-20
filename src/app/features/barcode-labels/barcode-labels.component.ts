import { AfterViewChecked, Component, ElementRef, OnInit, QueryList, ViewChildren } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Subject, of } from 'rxjs';
import { debounceTime, switchMap, catchError } from 'rxjs/operators';
import JsBarcode from 'jsbarcode';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../shared/services/toast.service';
import { TenantSettingsService } from '../../core/services/tenant-settings.service';

interface LabelLine { id: number; name: string; barcode: string | null; price: number; copies: number; stock: number; }

/**
 * Print barcode stickers: pick products, how many stickers each, the sticker
 * size, and print. Products without a barcode get an in-store one first.
 */
@Component({
  selector: 'app-barcode-labels',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: './barcode-labels.component.html',
  styleUrls: ['./barcode-labels.component.css'],
})
export class BarcodeLabelsComponent implements OnInit, AfterViewChecked {
  @ViewChildren('bc') codes!: QueryList<ElementRef<SVGElement>>;

  q = '';
  results: any[] = [];
  lines: LabelLine[] = [];
  size: 'roll' | 'a4' = 'roll';
  showShop = true;
  showPrice = true;
  shopName = '';
  generating = false;
  private q$ = new Subject<string>();
  private drawn = '';

  constructor(private api: ApiService, private toast: ToastService, private translate: TranslateService,
              private tenantSettings: TenantSettingsService) {}

  ngOnInit(): void {
    try { this.size = (localStorage.getItem('labels.size') as any) || 'roll'; } catch { /* ignore */ }
    this.tenantSettings.getSettings().subscribe({ next: s => this.shopName = s.shop_name || '', error: () => {} });
    this.q$.pipe(
      debounceTime(250),
      switchMap(q => q.trim().length < 2 ? of([]) : this.api.get('/products/search', { q }).pipe(catchError(() => of([])))),
    ).subscribe((r: any) => this.results = r || []);
  }

  onSearch(v: string) { this.q$.next(v); }

  add(p: any) {
    if (!this.lines.some(l => l.id === p.id)) {
      this.lines.push({ id: p.id, name: p.name, barcode: p.barcode || null, price: +p.sale_price || 0,
                        copies: 1, stock: Math.max(0, Math.floor(+p.current_stock || 0)) });
    }
    this.q = ''; this.results = [];
  }

  remove(i: number) { this.lines.splice(i, 1); }

  copiesAsStock() { for (const l of this.lines) l.copies = Math.max(1, l.stock); }

  get missing(): LabelLine[] { return this.lines.filter(l => !l.barcode); }

  /** One entry per sticker, in order. */
  get stickers(): LabelLine[] {
    const out: LabelLine[] = [];
    for (const l of this.lines) if (l.barcode) for (let i = 0; i < Math.min(+l.copies || 0, 500); i++) out.push(l);
    return out;
  }

  generateMissing() {
    const ids = this.missing.map(l => l.id);
    if (!ids.length) return;
    this.generating = true;
    this.api.post('/products/barcodes/generate', { product_ids: ids }).subscribe({
      next: (r: any) => {
        this.generating = false;
        for (const l of this.lines) if (r.generated?.[l.id]) l.barcode = r.generated[l.id];
        this.toast.success(this.translate.instant('labels.generated', { n: Object.keys(r.generated || {}).length }));
      },
      error: () => this.generating = false,
    });
  }

  setSize(s: 'roll' | 'a4') {
    this.size = s;
    try { localStorage.setItem('labels.size', s); } catch { /* ignore */ }
    this.drawn = '';
  }

  /** Draw each sticker's barcode after the view changes (cheap: skipped when nothing changed). */
  ngAfterViewChecked(): void {
    const sig = this.size + '|' + this.stickers.map(s => s.barcode).join(',');
    if (sig === this.drawn || !this.codes) return;
    this.drawn = sig;
    const list = this.stickers;
    this.codes.forEach((ref, i) => {
      const code = list[i]?.barcode;
      if (!code) return;
      try {
        JsBarcode(ref.nativeElement, code, {
          format: 'CODE128', displayValue: true, fontSize: 11, height: this.size === 'roll' ? 30 : 34,
          width: 1.3, margin: 0, textMargin: 1,
        });
      } catch { /* unencodable value: leave empty */ }
    });
  }

  print() { window.print(); }
}
