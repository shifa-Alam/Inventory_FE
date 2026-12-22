import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subject } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../shared/services/toast.service';
import { ConfirmService } from '../../shared/services/confirm.service';
import { AssetUrlPipe } from '../../shared/pipes/asset-url.pipe';
import { shrinkImage } from '../../shared/utils/image.utils';

/** Which products customers can order online, in which unit (e.g. Box of 42)
 *  and the minimum quantity per order. Every change saves at once. */
@Component({
  selector: 'app-online-products',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, RouterLink, AssetUrlPipe],
  templateUrl: './online-products.component.html',
  styleUrls: ['./online-products.component.css'],
})
export class OnlineProductsComponent implements OnInit {
  private api = inject(ApiService);
  private translate = inject(TranslateService);
  private toast = inject(ToastService);
  private confirmSvc = inject(ConfirmService);
  auth = inject(AuthService);

  rows: any[] = [];
  categories: any[] = [];
  q = '';
  categoryId: number | null = null;
  show: '' | 'true' | 'false' = '';
  /** Only products without a photo (customers pick by picture). */
  noPhoto = false;
  /** How many products customers can see that have no photo yet. */
  missingPhotos = 0;
  photoBusy: number | null = null;
  page = 1;
  total = 0;
  readonly pageSize = 30;
  loading = false;
  savingId: number | null = null;
  private search$ = new Subject<void>();

  ngOnInit() {
    this.api.get('/categories/', { page_size: 200 }).subscribe({
      next: (r: any) => this.categories = r?.data ?? r ?? [], error: () => {},
    });
    this.search$.pipe(debounceTime(300)).subscribe(() => { this.page = 1; this.load(); });
    this.load();
    this.countMissing();
  }

  onSearch() { this.search$.next(); }
  filter() { this.page = 1; this.load(); }

  load() {
    const params: any = { page: this.page, page_size: this.pageSize };
    if (this.q.trim()) params.q = this.q.trim();
    if (this.categoryId) params.category_id = this.categoryId;
    if (this.show) params.show = this.show;
    if (this.noPhoto) params.no_photo = true;
    this.loading = true;
    this.api.get('/portal-orders/products', params).subscribe({
      next: (r: any) => {
        this.rows = (r.data || []).map((x: any) => ({ ...x, minInput: x.min_qty ?? null }));
        this.total = r.total || 0;
        this.loading = false;
      },
      error: () => { this.loading = false; },
    });
  }

  get pages() { return Math.max(1, Math.ceil(this.total / this.pageSize)); }
  countMissing() {
    this.api.get('/portal-orders/products', { show: true, no_photo: true, page: 1, page_size: 1 }).subscribe({
      next: (r: any) => this.missingPhotos = r.total || 0, error: () => {},
    });
  }

  showMissing() { this.noPhoto = true; this.show = 'true'; this.filter(); }

  /** Pick / take a photo right from the row (shrunk on the phone first). */
  async onPhoto(r: any, ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.photoBusy = r.id;
    let blob: Blob;
    try { blob = await shrinkImage(file, 480); }
    catch { this.photoBusy = null; this.toast.error(this.translate.instant('products.photo_bad')); return; }
    const form = new FormData();
    form.append('file', blob, 'photo.jpg');
    this.api.post(`/products/${r.id}/image`, form).subscribe({
      next: (res: any) => {
        this.photoBusy = null;
        r.image_url = res.image_url;
        this.toast.success(this.translate.instant('online_products.photo_saved'));
        this.countMissing();
      },
      error: () => { this.photoBusy = null; },
    });
  }

  go(p: number) { this.page = p; this.load(); }

  unitName(r: any): string { return (r.units || []).find((u: any) => u.id === r.unit_id)?.name || ''; }
  pack(r: any): number { return (r.units || []).find((u: any) => u.id === r.unit_id)?.factor || 1; }
  baseName(r: any): string { return r.units?.[0]?.name || ''; }

  save(r: any, body: any) {
    this.savingId = r.id;
    this.api.put(`/portal-orders/products/${r.id}`, body).subscribe({
      next: (res: any) => {
        Object.assign(r, res, { minInput: res.min_qty ?? null });
        this.savingId = null;
        this.toast.success(this.translate.instant('online_products.saved'));
      },
      error: () => { this.savingId = null; this.load(); },
    });
  }

  toggle(r: any) { this.save(r, { show: !r.show }); }
  setUnit(r: any, id: any) { this.save(r, { unit_id: id ? +id : null }); }
  setMin(r: any) {
    const v = r.minInput === '' || r.minInput === null ? 0 : +r.minInput;
    if (isNaN(v) || v < 0) { r.minInput = r.min_qty; return; }
    if ((r.min_qty || 0) === v) return;
    this.save(r, { min_qty: v });
  }

  async bulk(show: boolean) {
    if (!this.categoryId) return;
    const cat = this.categories.find(c => c.id === +this.categoryId!)?.name || '';
    if (!await this.confirmSvc.open(this.translate.instant(show ? 'online_products.bulk_on_ask' : 'online_products.bulk_off_ask', { cat }),
      { confirmLabel: this.translate.instant('common.yes'), danger: !show })) return;
    this.api.post('/portal-orders/visibility', { category_id: +this.categoryId, hidden: !show }).subscribe({
      next: (r: any) => { this.toast.success(this.translate.instant('online_products.bulk_done', { n: r.updated })); this.load(); },
      error: () => {},
    });
  }
}
