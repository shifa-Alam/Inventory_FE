import { Injectable, signal, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { ApiService } from '../../core/services/api.service';
import { skipErrorToast } from '../../core/interceptors/error.interceptor';
import { AuthService } from '../../core/services/auth.service';
import { TenantSettingsService } from '../../core/services/tenant-settings.service';
import { Observable, of } from 'rxjs';
import { map, catchError } from 'rxjs/operators';

/** Count of new (PENDING) online orders for the sidebar badge. Polled every
 *  30 s while the POS is open; refreshed right after staff act on one. When
 *  the count goes up it beeps and (if allowed) shows a system notification,
 *  so a new order isn't missed while the cashier is on another screen. */
@Injectable({ providedIn: 'root' })
export class OnlineOrdersBadgeService {
  readonly pending = signal(0);
  private timer: any = null;
  private last: number | null = null;
  private audio: AudioContext | null = null;
  private translate = inject(TranslateService);
  private router = inject(Router);

  /** Sound + notification on new orders (per device). */
  readonly alertsOn = signal(localStorage.getItem('oo.alerts') !== 'off');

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
    this.timer = setInterval(() => this.refresh(), 30000);
    // Browsers only allow sound after the user has clicked something once.
    document.addEventListener('pointerdown', () => this.unlockAudio(), { once: true });
  }

  stop() { clearInterval(this.timer); this.timer = null; }

  refresh() {
    this.api.get('/portal-orders/count', undefined, skipErrorToast()).subscribe({
      next: (r: any) => {
        const n = +r?.pending || 0;
        if (this.last !== null && n > this.last) this.announce(n - this.last);
        this.last = n;
        this.pending.set(n);
      },
      error: () => {},
    });
  }

  setAlerts(on: boolean) {
    this.alertsOn.set(on);
    localStorage.setItem('oo.alerts', on ? 'on' : 'off');
    if (on) {
      this.unlockAudio();
      this.beep();
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    }
  }

  get notifyBlocked(): boolean { return 'Notification' in window && Notification.permission === 'denied'; }

  private unlockAudio() {
    try {
      this.audio ||= new AudioContext();
      if (this.audio.state === 'suspended') this.audio.resume();
    } catch { /* no audio */ }
  }

  private beep() {
    const ctx = this.audio;
    if (!ctx || ctx.state !== 'running') return;
    // Two short rising tones.
    [0, 0.18].forEach((t, k) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = k ? 1046 : 784;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.16);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.17);
    });
  }

  private announce(added: number) {
    if (!this.alertsOn()) return;
    this.beep();
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      const n = new Notification(this.translate.instant('online_orders.notify_title'),
        { body: this.translate.instant('online_orders.notify_body', { n: added }), tag: 'online-order',
          icon: '/icons/icon-192.png' });
      n.onclick = () => { window.focus(); this.router.navigateByUrl('/online-orders'); n.close(); };
    } catch { /* some mobile browsers only allow SW notifications */ }
  }
}
