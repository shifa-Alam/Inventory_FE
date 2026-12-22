import { Component, EventEmitter, Input, OnDestroy, Output, ElementRef, ViewChild, NgZone, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

/**
 * 📷 button that scans barcodes with the phone/laptop camera — no scanner
 * hardware needed. Uses the browser's built-in BarcodeDetector where it
 * exists (Android Chrome), else loads the ZXing reader on demand (iPhone,
 * Firefox). Stays open for several scans when `continuous` is set; the same
 * code is ignored for 1.5 s so one box isn't counted twice.
 */
@Component({
  selector: 'app-camera-scan',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  template: `
    <button type="button" class="cs-btn" (click)="open()" [title]="'scan.title' | translate"
            [attr.aria-label]="'scan.title' | translate">📷</button>
    <div class="cs-overlay" *ngIf="active" (keydown.escape)="close()">
      <div class="cs-box">
        <video #video playsinline muted></video>
        <div class="cs-frame" aria-hidden="true"></div>
        <div class="cs-msg" [class.err]="error">{{ error || (last ? ('✓ ' + last) : ('scan.aim' | translate)) }}</div>
        <button type="button" class="cs-close" (click)="close()">{{ 'scan.done' | translate }}</button>
      </div>
    </div>
  `,
  styles: [`
    :host { display: inline-flex; }
    .cs-btn { width: 40px; height: 40px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface);
      font-size: 18px; cursor: pointer; flex: none; }
    .cs-btn:hover { background: var(--surface-hover); }
    .cs-overlay { position: fixed; inset: 0; z-index: 3000; background: rgba(0,0,0,.85); display: flex;
      align-items: center; justify-content: center; padding: 12px; }
    .cs-box { position: relative; width: min(520px, 100%); }
    .cs-box video { width: 100%; max-height: 70vh; border-radius: 12px; background: #000; object-fit: cover; display: block; }
    .cs-frame { position: absolute; left: 12%; right: 12%; top: 32%; height: 26%; border: 3px solid #4ade80;
      border-radius: 10px; box-shadow: 0 0 0 999px rgba(0,0,0,.25); pointer-events: none; }
    .cs-msg { margin-top: 10px; text-align: center; color: #fff; font-size: 16px; font-weight: 600; min-height: 24px; }
    .cs-msg.err { color: #fca5a5; }
    .cs-close { display: block; width: 100%; margin-top: 10px; height: 48px; border: none; border-radius: 12px;
      background: #fff; color: #111; font-size: 17px; font-weight: 700; cursor: pointer; }
  `],
})
export class CameraScanComponent implements OnDestroy {
  /** Keep scanning after a hit (billing, stock count); else close on first code. */
  @Input() continuous = true;
  @Output() scanned = new EventEmitter<string>();
  @ViewChild('video') videoRef?: ElementRef<HTMLVideoElement>;

  private zone = inject(NgZone);
  private translate = inject(TranslateService);
  active = false;
  error = '';
  last = '';
  private stream: MediaStream | null = null;
  private timer: any = null;
  private zxing: { stop(): void } | null = null;
  private lastCode = '';
  private lastAt = 0;
  private busy = false;

  async open() {
    this.error = ''; this.last = ''; this.active = true;
    if (!navigator.mediaDevices?.getUserMedia) { this.error = this.t('scan.no_camera'); return; }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch (e: any) {
      this.error = this.t(e?.name === 'NotAllowedError' ? 'scan.denied' : 'scan.no_camera');
      return;
    }
    if (!this.active) { this.stopStream(); return; }   // closed while asking
    await new Promise(r => setTimeout(r));              // let *ngIf render the <video>
    const video = this.videoRef?.nativeElement;
    if (!video) { this.close(); return; }
    video.srcObject = this.stream;
    await video.play().catch(() => {});

    const BD = (window as any).BarcodeDetector;
    let native = false;
    if (BD) {
      try { native = ((await BD.getSupportedFormats()) || []).length > 0; } catch { native = false; }
    }
    if (native) {
      const detector = new BD();
      this.timer = setInterval(async () => {
        if (this.busy || video.readyState < 2) return;
        this.busy = true;
        try {
          const codes = await detector.detect(video);
          if (codes?.length) this.hit(codes[0].rawValue);
        } catch { /* frame not ready */ }
        this.busy = false;
      }, 200);
    } else {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        if (!this.active) return;
        const reader = new BrowserMultiFormatReader();
        this.zxing = await reader.decodeFromStream(this.stream!, video, (res) => { if (res) this.hit(res.getText()); });
      } catch {
        this.error = this.t('scan.no_camera');
      }
    }
  }

  private hit(code: string) {
    code = (code || '').trim();
    if (!code) return;
    const now = Date.now();
    if (code === this.lastCode && now - this.lastAt < 1500) return;
    this.lastCode = code; this.lastAt = now;
    this.zone.run(() => {
      this.last = code;
      try { navigator.vibrate?.(60); } catch { /* ignore */ }
      this.scanned.emit(code);
      if (!this.continuous) this.close();
    });
  }

  close() {
    this.active = false;
    clearInterval(this.timer); this.timer = null;
    try { this.zxing?.stop(); } catch { /* ignore */ }
    this.zxing = null;
    this.stopStream();
  }

  private stopStream() {
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
  }

  private t(key: string) { return this.translate.instant(key); }

  ngOnDestroy() { this.close(); }
}
