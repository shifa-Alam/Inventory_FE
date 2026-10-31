import { Injectable, NgZone, inject, signal } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';

const RECHECK_MS = 60 * 60 * 1000;   // an installed app can stay open for days

/**
 * Tells the user when a newer build has been downloaded. The reload is theirs
 * to trigger — applying it mid-sale would throw away the open cart — so this
 * only raises a flag; the banner in AppComponent does the asking.
 */
@Injectable({ providedIn: 'root' })
export class PwaUpdateService {
  private sw = inject(SwUpdate);
  private zone = inject(NgZone);

  updateReady = signal(false);

  constructor() {
    if (!this.sw.isEnabled) return;

    this.sw.versionUpdates
      .pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'))
      .subscribe(() => this.updateReady.set(true));

    // Cache is corrupt / a hashed file vanished: the only fix is a fresh load.
    this.sw.unrecoverable.subscribe(() => location.reload());

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.check();
    });
    // Outside the zone: a pending timer inside it would keep the app from ever
    // reporting "stable", which delays service-worker registration.
    this.zone.runOutsideAngular(() => setInterval(() => this.check(), RECHECK_MS));
  }

  apply() {
    this.sw.activateUpdate().catch(() => {}).finally(() => location.reload());
  }

  dismiss() {
    this.updateReady.set(false);
  }

  private check() {
    this.sw.checkForUpdate().catch(() => {});   // offline / transient — try next time
  }
}
