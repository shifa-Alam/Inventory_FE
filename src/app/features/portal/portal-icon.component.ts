import { Component, Input } from '@angular/core';

/** Line icons for the client portal. Drawn inline (not <use href="#…">, which
 *  breaks on some iPhones because the app sets a <base href>). */
const PATHS: Record<string, string> = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-4-4',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  down: 'M6 9l6 6 6-6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  menu: 'M4 7h16M4 12h16M4 17h16',
  orders: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9.5 8h5M9.5 12h5',
  bag: 'M5 8h14l1 12H4zM9 8V7a3 3 0 0 1 6 0v1',
  repeat: 'M4 11a7 7 0 0 1 12-4l3 3M19 5v5h-5M20 13a7 7 0 0 1-12 4l-3-3M5 19v-5h5',
  star: 'M12 4l2.5 5.2 5.5.8-4 4 1 5.6-5-2.7-5 2.7 1-5.6-4-4 5.5-.8z',
  phone: 'M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z',
  install: 'M12 4v10M8 10.5l4 4 4-4M5 19h14',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  logout: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
  calendar: 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4',
  note: 'M5 4h14v11l-5 5H5zM9 9h6M9 13h3',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  shop: 'M4 10l1.5-6h13L20 10M5 10v10h14V10M4 10h16M10 20v-5h4v5',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
};

@Component({
  selector: 'pt-icon',
  standalone: true,
  template: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true"><path [attr.d]="d" /></svg>`,
  styles: [`:host { display: inline-flex; flex: none; width: 1.25em; height: 1.25em; } svg { width: 100%; height: 100%; }`],
})
export class PtIconComponent {
  d = '';
  @Input() set name(n: string) { this.d = PATHS[n] || ''; }
}
