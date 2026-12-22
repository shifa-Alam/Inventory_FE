import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * Big on-screen number pad for phones: large keys instead of the tiny system
 * keyboard. Emits the final number on OK. "⌨" hands back to the phone's own
 * keyboard (remembered per device).
 */
@Component({
  selector: 'app-numpad',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  template: `
  <div class="np-scrim" (click)="cancel.emit()"></div>
  <div class="np-sheet" role="dialog" aria-modal="true">
    <div class="np-head">
      <span class="np-title">{{ title }}</span>
      <button type="button" class="np-x" (click)="cancel.emit()">✕</button>
    </div>
    <div class="np-display">{{ prefix }}{{ text || '0' }}</div>
    <div class="np-quick" *ngIf="quick?.length">
      <button type="button" *ngFor="let q of quick" (click)="text = '' + q">{{ prefix }}{{ q }}</button>
    </div>
    <div class="np-keys">
      <button type="button" *ngFor="let k of keys" (click)="press(k)" [class.np-fn]="k === '⌫' || k === 'C'">{{ k }}</button>
    </div>
    <div class="np-foot">
      <button type="button" class="np-kb" (click)="keyboard.emit()" [title]="'numpad.keyboard' | translate">⌨</button>
      <button type="button" class="np-ok" (click)="ok()">{{ 'numpad.ok' | translate }}</button>
    </div>
  </div>`,
  styles: [`
  .np-scrim { position: fixed; inset: 0; background: rgba(15,23,42,.45); z-index: 1200; }
  .np-sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 1201; background: var(--surface, #fff);
    border-radius: 18px 18px 0 0; padding: 14px 14px calc(14px + env(safe-area-inset-bottom)); box-shadow: 0 -10px 30px rgba(0,0,0,.18); }
  .np-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
  .np-title { font-weight: 700; font-size: 15px; color: var(--text-muted); }
  .np-x { border: 0; background: none; font-size: 20px; color: var(--text-muted); padding: 4px 8px; }
  .np-display { font-size: 34px; font-weight: 800; text-align: right; padding: 8px 12px; border-radius: 12px;
    background: var(--bg-alt, #f1f5f9); margin-bottom: 10px; color: var(--text); overflow-x: auto; white-space: nowrap; }
  .np-quick { display: flex; gap: 8px; overflow-x: auto; margin-bottom: 10px; }
  .np-quick button { flex: 0 0 auto; border: 1px solid var(--border); background: var(--surface, #fff); border-radius: 999px;
    padding: 8px 14px; font-weight: 700; font-size: 15px; color: var(--primary); }
  .np-keys { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .np-keys button { height: 58px; font-size: 26px; font-weight: 700; border-radius: 12px; border: 1px solid var(--border);
    background: var(--surface, #fff); color: var(--text); }
  .np-keys button:active { background: var(--primary-light); }
  .np-keys .np-fn { color: var(--text-muted); font-size: 22px; background: var(--bg-alt, #f1f5f9); }
  .np-foot { display: grid; grid-template-columns: 64px 1fr; gap: 8px; margin-top: 10px; }
  .np-kb { height: 56px; border-radius: 12px; border: 1px solid var(--border); background: var(--bg-alt, #f1f5f9); font-size: 22px; }
  .np-ok { height: 56px; border-radius: 12px; border: 0; background: var(--primary); color: #fff; font-size: 20px; font-weight: 800; }
  `],
})
export class NumpadComponent implements OnChanges {
  @Input() title = '';
  @Input() value: number | null = null;
  @Input() prefix = '';
  @Input() decimals = true;
  @Input() quick: number[] = [];
  @Output() done = new EventEmitter<number>();
  @Output() cancel = new EventEmitter<void>();
  @Output() keyboard = new EventEmitter<void>();

  text = '';
  keys: string[] = [];

  ngOnChanges(): void {
    this.text = this.value ? String(this.value) : '';
    this.keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', this.decimals ? '.' : 'C', '0', '⌫'];
  }

  press(k: string): void {
    if (k === '⌫') { this.text = this.text.slice(0, -1); return; }
    if (k === 'C') { this.text = ''; return; }
    if (k === '.' && this.text.includes('.')) return;
    if (this.text.length >= 10) return;
    this.text = (this.text === '0' && k !== '.') ? k : this.text + k;
  }

  ok(): void {
    const n = parseFloat(this.text);
    this.done.emit(isNaN(n) ? 0 : n);
  }
}
