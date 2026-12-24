import { orderMessage } from './order-message';

describe('orderMessage', () => {
  const tr = (k: string, p: any = {}) => `${k.replace('online_orders.', '')}${JSON.stringify(p)}`;
  const base = { id: 48, customer_name: 'Lazz', need_by: '2026-12-26' };

  it('lists quantities, shop changes and the delivery date', () => {
    const t = orderMessage({ ...base, status: 'CONFIRMED', items: [
      { name: 'KitKat', quantity: 1, requested: 3, unit: 'Box', staff_note: 'size short', stock: 99, short: 0 },
      { name: 'Oreo', quantity: 0, requested: 2, unit: 'Pcs' },
    ] }, tr, 'http://x/order/1');
    expect(t).toContain('• KitKat: 1 Box (wa_asked{"n":3,"unit":"Box"}). size short');
    expect(t).toContain('• Oreo: wa_dropped');
    expect(t).toContain('26/12/2026');
    expect(t).toContain('http://x/order/1');
    expect(t).not.toContain('99');
  });

  it('says what was given and what is still owed on a part delivery', () => {
    const t = orderMessage({ ...base, status: 'PARTIAL', items: [
      { name: 'A', quantity: 10, delivered: 4, remaining: 6, unit: 'Pcs' },
      { name: 'B', quantity: 3, delivered: 3, remaining: 0, unit: 'Pcs' },
    ] }, tr);
    expect(t).toContain('• A: wa_part{"got":4,"rest":6,"unit":"Pcs"}');
    expect(t).toContain('• B: wa_all{"got":3');
    expect(t).not.toContain('wa_need_by');
  });
});
