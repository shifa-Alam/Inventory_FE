import { Injectable, signal } from '@angular/core';
import { ApiService } from '../../core/services/api.service';
import { skipErrorToast } from '../../core/interceptors/error.interceptor';
import { AuthService } from '../../core/services/auth.service';
import { TenantSettingsService } from '../../core/services/tenant-settings.service';
import { Observable, of } from 'rxjs';
import { map, catchError } from 'rxjs/operators';

/** Count of new (PENDING) online orders for the sidebar badge. Polled once a
 *  minute while the POS is open; refreshed right after staff act on one. */
@Injectable({ providedIn: 'root' })
export class OnlineOrdersBadgeService {
  readonly pending = signal(0);
  private timer: any = null;

  constructor(private api: ApiService, private auth: AuthService, private settings: TenantSettingsService) {}

  /** Link customers open to order: /order/<shop code or tenant id>. */
  portalLink(): Observable<string> {
    const id = this.auth.getSessionInfo()?.tenant_id ?? '';
    return this.settings.getSettings().pipe(
      map(s => `${location.origin}/order/${s.code || id}`),
      catchError(() => of(`${location.origin}/order/${id}`)));
  }

  start() {
    if (this.timer) return;
    this.refresh();
    this.timer = setInterval(() => this.refresh(), 60000);
  }

  stop() { clearInterval(this.timer); this.timer = null; }

  refresh() {
    this.api.get('/portal-orders/count', undefined, skipErrorToast()).subscribe({
      next: (r: any) => this.pending.set(+r?.pending || 0),
      error: () => {},
    });
  }
}
