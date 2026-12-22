import { Component, ElementRef, EventEmitter, HostListener, Input, OnChanges, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';

export interface TourStep {
  /** CSS selectors tried in order; the first visible match is highlighted.
   *  A step with no visible match is skipped (e.g. desktop-only parts on a phone). */
  selectors: string[];
  title: string;   // i18n key
  text: string;    // i18n key
}

/** First-time walkthrough: dims the page, spotlights one control at a time. */
@Component({
  selector: 'app-tour',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  template: `
  <ng-container *ngIf="open && rect">
    <div class="tour-block"></div>
    <div class="tour-spot" [style.top.px]="rect.top - 6" [style.left.px]="rect.left - 6"
         [style.width.px]="rect.width + 12" [style.height.px]="rect.height + 12"></div>
    <div class="tour-card" [style.top.px]="cardTop" [style.left.px]="cardLeft">
      <div class="tour-count">{{ pos + 1 }} / {{ visible.length }}</div>
      <h4>{{ visible[pos].title | translate }}</h4>
      <p>{{ visible[pos].text | translate }}</p>
      <div class="tour-actions">
        <button type="button" class="tour-skip" (click)="finish()">{{ 'tour.skip' | translate }}</button>
        <span class="tour-gap"></span>
        <button type="button" class="tour-back" *ngIf="pos > 0" (click)="go(pos - 1)">{{ 'tour.back' | translate }}</button>
        <button type="button" class="tour-next" (click)="pos < visible.length - 1 ? go(pos + 1) : finish()">
          {{ (pos < visible.length - 1 ? 'tour.next' : 'tour.done') | translate }}</button>
      </div>
    </div>
  </ng-container>`,
  styles: [`
  .tour-block { position: fixed; inset: 0; z-index: 1300; }
  .tour-spot { position: fixed; z-index: 1301; border-radius: 12px; pointer-events: none;
    box-shadow: 0 0 0 4px var(--nav-gold, #91ca47), 0 0 0 9999px rgba(15,23,42,.55); transition: all .25s ease; }
  .tour-card { position: fixed; z-index: 1302; width: 300px; max-width: calc(100vw - 24px); background: var(--surface, #fff);
    color: var(--text); border-radius: 14px; padding: 14px 16px; box-shadow: 0 12px 40px rgba(0,0,0,.25); transition: all .25s ease; }
  .tour-count { font-size: 12px; color: var(--text-light); font-weight: 600; }
  h4 { margin: 4px 0 6px; font-size: 17px; }
  p { margin: 0 0 12px; font-size: 14px; line-height: 1.55; color: var(--text-muted); }
  .tour-actions { display: flex; align-items: center; gap: 8px; }
  .tour-gap { flex: 1; }
  .tour-actions button { border-radius: 8px; padding: 7px 14px; font-weight: 600; font-size: 14px; cursor: pointer; }
  .tour-skip { border: 0; background: none; color: var(--text-light); padding-left: 0 !important; }
  .tour-back { border: 1px solid var(--border); background: var(--surface, #fff); color: var(--text); }
  .tour-next { border: 0; background: var(--primary); color: #fff; }
  `],
})
export class TourComponent implements OnChanges {
  @Input() steps: TourStep[] = [];
  @Input() open = false;
  @Output() closed = new EventEmitter<void>();

  visible: (TourStep & { el: HTMLElement })[] = [];
  pos = 0;
  rect: { top: number; left: number; width: number; height: number } | null = null;

  constructor(private host: ElementRef<HTMLElement>) {}
  cardTop = 0;
  cardLeft = 0;

  ngOnChanges(): void {
    if (!this.open) { this.rect = null; return; }
    // Wait a tick so the page underneath has rendered.
    setTimeout(() => {
      this.visible = this.steps
        .map(s => ({ ...s, el: this.find(s.selectors) as HTMLElement }))
        .filter(s => !!s.el);
      if (!this.visible.length) { this.finish(); return; }
      this.go(0);
    }, 50);
  }

  private find(sels: string[]): Element | null {
    for (const sel of sels) {
      for (const el of Array.from(document.querySelectorAll(sel))) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return el;
      }
    }
    return null;
  }

  go(i: number): void {
    this.pos = i;
    const el = this.visible[i].el;
    el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
    this.place();
  }

  @HostListener('window:resize')
  @HostListener('window:scroll')
  place(): void {
    if (!this.open || !this.visible.length) return;
    // Under "large text" the page is CSS-zoomed; rects come back in screen px
    // but our fixed boxes are laid out in zoomed px, so divide it out.
    const z = (this.host.nativeElement as any).currentCSSZoom || 1;
    const b = this.visible[this.pos].el.getBoundingClientRect();
    const r = { top: b.top / z, left: b.left / z, width: b.width / z, height: b.height / z };
    const vw = window.innerWidth / z, vh = window.innerHeight / z;
    this.rect = r;
    const w = Math.min(300, vw - 24);
    const below = r.top + r.height + 14;
    this.cardTop = below + 190 < vh ? below : Math.max(12, r.top - 14 - 190);
    this.cardLeft = Math.min(Math.max(12, r.left), vw - w - 12);
  }

  @HostListener('document:keydown.escape')
  finish(): void {
    if (!this.open) return;
    this.rect = null;
    this.closed.emit();
  }
}
