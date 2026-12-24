import { Component, EventEmitter, Input, NgZone, OnDestroy, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageService } from '../../../core/services/language.service';

/**
 * 🎤 button: say a product name, get it typed into the search box. Uses the
 * browser's own speech recognition (Chrome / Edge / Android) — no outside
 * service is set up by the app. Listens in Bangla when the app is in Bangla,
 * else English (`lang` overrides). Hidden where the browser can't do it.
 */
@Component({
  selector: 'app-voice-search',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  template: `
    <button *ngIf="supported" type="button" class="vs-btn" [class.on]="listening" (click)="toggle()"
            [title]="(listening ? 'voice.listening' : 'voice.title') | translate"
            [attr.aria-label]="'voice.title' | translate">
      <ng-container *ngIf="!lineIcon">🎤</ng-container>
      <svg *ngIf="lineIcon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0M12 18v3"/></svg>
    </button>
  `,
  styles: [`
    :host { display: inline-flex; }
    .vs-btn { width: 40px; height: 40px; border-radius: 10px; border: 1px solid var(--border, #d0d7e2);
      background: var(--surface, #fff); font-size: 18px; cursor: pointer; flex: none;
      display: inline-flex; align-items: center; justify-content: center; color: inherit; padding: 0; }
    .vs-btn.on { background: #fde2e2; border-color: #e5484d; animation: vs-pulse 1s infinite; }
    @keyframes vs-pulse { 50% { box-shadow: 0 0 0 6px rgba(229, 72, 77, .18); } }
  `],
})
export class VoiceSearchComponent implements OnDestroy {
  @Input() lang: string | null = null;
  /** Drawn icon in the text colour instead of the emoji. */
  @Input() lineIcon = false;
  @Output() heard = new EventEmitter<string>();

  private zone = inject(NgZone);
  private language = inject(LanguageService);
  private rec: any = null;
  readonly supported = !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  listening = false;

  toggle() { this.listening ? this.stop() : this.start(); }

  private start() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = this.lang || (this.language.currentLang === 'en' ? 'en-US' : 'bn-BD');
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e: any) => {
      const text = (e.results?.[0]?.[0]?.transcript || '').trim().replace(/[।.!?]+$/, '');
      if (text) this.zone.run(() => this.heard.emit(text));
    };
    rec.onend = () => this.zone.run(() => { this.listening = false; this.rec = null; });
    rec.onerror = () => this.zone.run(() => { this.listening = false; });
    this.rec = rec;
    this.listening = true;
    try { rec.start(); } catch { this.listening = false; }
  }

  private stop() { try { this.rec?.stop(); } catch { /* ignore */ } this.listening = false; }

  ngOnDestroy() { this.stop(); }
}
