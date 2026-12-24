import { dayMessage } from './day-message';

describe('dayMessage', () => {
  const d = {
    date: '2026-12-24', sales: { total: 12500.5, count: 8, due_given: 2000 }, collected_sales: 10500.5, collected_dues: 3000,
    supplier_refund: 0, supplier_paid: 4000, returns_refunded: 0, expenses: 500, purchases: { total: 0 },
    money_in_by_method: { CASH: 9000, BKASH: 4500.5, BANK: 0 }, cash_after_expenses: 4500,
    shifts: [{ operator: 'Rahim', over_short: -50 }, { operator: 'Karim', over_short: 0 }],
  };
  const t = dayMessage(d, 'Amira', k => k.replace('day_close.', ''));

  it('has the main figures', () => {
    expect(t).toContain('24/12/2026');
    expect(t).toContain('sales_total: ৳12,500.5 (8 bills)');
    expect(t).toContain('*cash_left: ৳4,500*');
    expect(t).toContain('diff (Rahim): −৳50');
  });

  it('leaves out what did not happen', () => {
    for (const k of ['refunds', 'purchases', 'supplier_refund', 'BANK', 'Karim']) expect(t).not.toContain(k);
  });
});
