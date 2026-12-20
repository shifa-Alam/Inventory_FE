import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ApiService } from '../../core/services/api.service';

/**
 * "What to order": low-stock products grouped by the supplier they were last
 * bought from, with a suggested quantity. One click turns a supplier's list
 * into a purchase draft (the purchase screen opens pre-filled; nothing is
 * saved until the user saves it there).
 */
@Component({
  selector: 'app-reorder',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  templateUrl: './reorder.component.html',
  styleUrls: ['./reorder.component.css'],
})
export class ReorderComponent implements OnInit {
  days = 30;
  loading = false;
  groups: any[] = [];
  count = 0;

  constructor(private api: ApiService, private router: Router) {}

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading = true;
    this.api.get('/reports/reorder', { days: this.days }).subscribe({
      next: (res: any) => {
        this.groups = (res.suppliers || []).map((g: any) => ({
          ...g,
          items: g.items.map((i: any) => ({ ...i, order_qty: i.suggested_qty, picked: true })),
        }));
        this.count = res.count || 0;
        this.loading = false;
      },
      error: () => { this.loading = false; },
    });
  }

  groupTotal(g: any): number {
    return g.items.filter((i: any) => i.picked).reduce((s: number, i: any) => s + (+i.order_qty || 0) * (+i.last_price || 0), 0);
  }

  pickedCount(g: any): number { return g.items.filter((i: any) => i.picked && +i.order_qty > 0).length; }

  toggleAll(g: any, on: boolean): void { for (const i of g.items) i.picked = on; }

  /** Open New Purchase pre-filled with this supplier's picked lines. */
  makePurchase(g: any): void {
    const items = g.items.filter((i: any) => i.picked && +i.order_qty > 0)
      .map((i: any) => ({ product_id: i.product_id, quantity: +i.order_qty, rate: +i.last_price || 0 }));
    if (!items.length) return;
    this.router.navigate(['/purchase'], { state: { reorder: { supplier_id: g.supplier_id, items } } });
  }
}
