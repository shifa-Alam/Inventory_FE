import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ApiService } from '../../core/services/api.service';

/**
 * Expired / expiring batches still (probably) on the shelf, from the expiry
 * dates entered on purchases. Each row links to a supplier-wise return
 * (supplier pre-selected) or to writing the goods off as waste.
 */
@Component({
  selector: 'app-expiry',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, RouterLink],
  templateUrl: './expiry.component.html',
  styleUrls: ['./expiry.component.css'],
})
export class ExpiryComponent implements OnInit {
  days = 30;
  loading = false;
  rows: any[] = [];
  totals = { expired: 0, soon: 0, value: 0 };

  constructor(private api: ApiService) {}

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading = true;
    this.api.get('/reports/expiry', { days: this.days }).subscribe({
      next: (res: any) => {
        this.rows = res.rows || [];
        this.totals = res.totals || this.totals;
        this.loading = false;
      },
      error: () => { this.loading = false; },
    });
  }

  status(r: any): 'expired' | 'week' | 'soon' {
    return r.days_left < 0 ? 'expired' : r.days_left <= 7 ? 'week' : 'soon';
  }
}
