import { Injectable } from '@angular/core';

const BN = '০১২৩৪৫৬৭৮৯';
/** Text inside these is left in Latin digits: code, shortcuts, barcodes, form fields. */
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'KBD', 'CODE', 'PRE', 'svg', 'SVG']);

/**
 * Per-device display comfort settings (kept in localStorage, not on the
 * server — a big-text phone and a normal-text counter PC can share a shop).
 *  - largeText: scales the working area up ~15 %.
 *  - bnDigits:  shows 0-9 as ০-৯ everywhere on screen and on printed bills.
 *    Done once, globally, with a MutationObserver over text nodes, so no
 *    template has to change; input values stay Latin so typing still works.
 */
@Injectable({ providedIn: 'root' })
export class DisplayPrefsService {
  largeText = false;
  bnDigits = false;
  private observer?: MutationObserver;

  init(): void {
    this.largeText = localStorage.getItem('pref.largeText') === '1';
    this.bnDigits = localStorage.getItem('pref.bnDigits') === '1';
    this.applyLarge();
    this.applyDigits();
  }

  setLargeText(on: boolean): void {
    this.largeText = on;
    localStorage.setItem('pref.largeText', on ? '1' : '0');
    this.applyLarge();
  }

  setBnDigits(on: boolean): void {
    this.bnDigits = on;
    localStorage.setItem('pref.bnDigits', on ? '1' : '0');
    if (on) this.applyDigits();
    else location.reload();   // the original Latin text is gone from the DOM; a reload is the honest undo
  }

  private applyLarge(): void {
    document.body.classList.toggle('text-lg', this.largeText);
  }

  private applyDigits(): void {
    if (!this.bnDigits || this.observer) return;
    this.convertTree(document.body);
    this.observer = new MutationObserver(records => {
      for (const r of records) {
        if (r.type === 'characterData') this.convertNode(r.target as Text);
        else r.addedNodes.forEach(n => this.convertTree(n));
      }
    });
    this.observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  }

  private convertTree(root: Node): void {
    if (root.nodeType === Node.TEXT_NODE) { this.convertNode(root as Text); return; }
    if (root.nodeType !== Node.ELEMENT_NODE || this.skipped(root as Element)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n: Node | null;
    while ((n = walker.nextNode())) this.convertNode(n as Text);
  }

  private convertNode(t: Text): void {
    const s = t.data;
    if (!/[0-9]/.test(s)) return;
    const parent = t.parentElement;
    if (!parent || this.skipped(parent)) return;
    t.data = s.replace(/[0-9]/g, d => BN[+d]);
  }

  private skipped(el: Element): boolean {
    for (let e: Element | null = el; e; e = e.parentElement) {
      if (SKIP_TAGS.has(e.tagName) || (e as HTMLElement).dataset?.['latin'] !== undefined) return true;
    }
    return false;
  }
}
