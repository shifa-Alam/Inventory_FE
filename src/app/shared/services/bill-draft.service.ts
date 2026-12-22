import { Injectable } from '@angular/core';
import { AuthService } from '../../core/services/auth.service';

/** Everything needed to rebuild an unfinished bill on the billing screen. */
export interface BillState {
  selectedCustomer: any;
  items: any[];
  discount: number;
  paid_amount: number;
  payment_method: string;
  delivery_date: string;
  /** Online (client portal) order this bill is for — survives reload/hold. */
  portal_order_id?: number | null;
}

export interface HeldBill {
  id: string;
  savedAt: string;      // ISO time
  label: string;        // customer name, or '' for none
  total: number;
  itemCount: number;
  state: BillState;
}

/**
 * Keeps the billing screen's work safe in this browser:
 *  - the bill being built is autosaved, so a refresh, a dropped connection
 *    or a wrong click doesn't wipe it;
 *  - bills can be put on hold and resumed later (serve the next customer
 *    while the first one decides).
 * Storage is per tenant and per user, so two cashiers sharing a PC don't
 * see each other's bills. Nothing here touches the server.
 */
@Injectable({ providedIn: 'root' })
export class BillDraftService {
  private static readonly MAX_HELD = 20;

  constructor(private auth: AuthService) {}

  private key(kind: 'current' | 'held'): string | null {
    const u = this.auth.getCurrentUser();
    if (!u) return null;
    return `pos.bill.${u.tenant_id ?? 0}.${u.username}.${kind}`;
  }

  // ── Quick-button pins (shared by everyone at this shop on this browser) ──
  private pinKey(): string | null {
    const u = this.auth.getCurrentUser();
    return u ? `pos.quick.${u.tenant_id ?? 0}` : null;
  }

  loadPins(): number[] {
    const k = this.pinKey();
    try { return k ? (JSON.parse(localStorage.getItem(k) || '[]') as number[]) : []; } catch { return []; }
  }

  savePins(ids: number[]): void {
    const k = this.pinKey();
    if (!k) return;
    try { localStorage.setItem(k, JSON.stringify(ids.slice(0, 40))); } catch { /* ignore */ }
  }

  private read<T>(kind: 'current' | 'held', fallback: T): T {
    const k = this.key(kind);
    if (!k) return fallback;
    try {
      const raw = localStorage.getItem(k);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  private write(kind: 'current' | 'held', value: unknown): void {
    const k = this.key(kind);
    if (!k) return;
    try {
      if (value == null) localStorage.removeItem(k);
      else localStorage.setItem(k, JSON.stringify(value));
    } catch { /* storage full or blocked — autosave is best effort */ }
  }

  // ── Autosave of the bill in progress ──────────────────────
  loadCurrent(): BillState | null {
    const s = this.read<BillState | null>('current', null);
    return s && Array.isArray(s.items) && s.items.length ? s : null;
  }

  saveCurrent(state: BillState): void {
    this.write('current', state.items.length ? state : null);
  }

  clearCurrent(): void { this.write('current', null); }

  // ── Held bills ────────────────────────────────────────────
  listHeld(): HeldBill[] { return this.read<HeldBill[]>('held', []); }

  hold(state: BillState, total: number): HeldBill {
    const bill: HeldBill = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      savedAt: new Date().toISOString(),
      label: state.selectedCustomer?.name || '',
      total,
      itemCount: state.items.length,
      state,
    };
    const list = [bill, ...this.listHeld()].slice(0, BillDraftService.MAX_HELD);
    this.write('held', list);
    return bill;
  }

  take(id: string): HeldBill | null {
    const list = this.listHeld();
    const bill = list.find(b => b.id === id) || null;
    this.write('held', list.filter(b => b.id !== id));
    return bill;
  }

  remove(id: string): void {
    this.write('held', this.listHeld().filter(b => b.id !== id));
  }
}
