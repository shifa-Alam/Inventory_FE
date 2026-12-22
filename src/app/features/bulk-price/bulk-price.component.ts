import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ApiService } from '../../core/services/api.service';
import { ToastService } from '../../shared/services/toast.service';
import { ConfirmService } from '../../shared/services/confirm.service';

/** Change many prices at once: a category, by % or a fixed taka amount.
 *  Always previews first; nothing is saved until "Apply". */
@Component({
  selector: 'app-bulk-price',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: './bulk-price.component.html',
  styleUrls: ['./bulk-price.component.css'],
})
export class BulkPriceComponent implements OnInit {
  categories: any[] = [];
  category_id = 0;
  field: 'sale_price' | 'wholesale_price' = 'sale_price';
  direction: 'up' | 'down' = 'up';
  mode: 'percent' | 'amount' = 'percent';
  value: number | null = null;
  round_to = 1;

  preview: any = null;
  loading = false;
  applying = false;

  constructor(private api: ApiService, private toast: ToastService,
              private confirmSvc: ConfirmService, private translate: TranslateService) {}

  ngOnInit(): void {
    this.api.get('/categories/').subscribe((res: any) => {
      this.categories = res?.data ?? res?.items ?? res ?? [];
    });
  }

  get ready(): boolean { return !!+this.category_id && !!this.value && this.value > 0; }

  private body(apply: boolean) {
    const v = this.direction === 'up' ? +this.value! : -this.value!;
    return { category_id: +this.category_id, field: this.field, mode: this.mode, value: v,
             round_to: +this.round_to, apply };
  }

  /** Any edit invalidates the shown preview. */
  changed(): void { this.preview = null; }

  runPreview(): void {
    if (!this.ready) return;
    this.loading = true;
    this.api.post('/products/bulk-price', this.body(false)).subscribe({
      next: (res: any) => { this.preview = res; this.loading = false; },
      error: () => { this.loading = false; },
    });
  }

  get willChange(): number {
    return (this.preview?.items || []).filter((r: any) => !r.skip && r.new !== r.old).length;
  }
  get belowCostCount(): number {
    return (this.preview?.items || []).filter((r: any) => r.below_cost).length;
  }

  async apply(): Promise<void> {
    if (!this.preview || !this.willChange) return;
    const ok = await this.confirmSvc.open(this.translate.instant('bulk_price.confirm_msg', { n: this.willChange }),
      { confirmLabel: this.translate.instant('bulk_price.apply'), danger: false });
    if (!ok) return;
    this.applying = true;
    this.api.post('/products/bulk-price', this.body(true)).subscribe({
      next: (res: any) => {
        this.applying = false;
        this.toast.success(this.translate.instant('bulk_price.done', { n: res.changed }));
        this.preview = null;
        this.value = null;
      },
      error: () => { this.applying = false; },
    });
  }
}
