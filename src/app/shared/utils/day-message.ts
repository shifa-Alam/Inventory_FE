/** The day sheet as a short WhatsApp text for the owner. Lines that are zero
 *  are left out, except the totals that always matter. */
type Tr = (key: string, params?: any) => string;

export function dayMessage(d: any, shop: string, tr: Tr): string {
  const tk = (n: number) => '৳' + (Math.round((+n || 0) * 100) / 100).toLocaleString('en-US');
  const date = String(d.date).split('-').reverse().join('/');
  const out = [`*${shop}*`, `${tr('day_close.title')}: ${date}`, ''];
  const add = (key: string, n: number, always = false) => { if (always || +n) out.push(`${tr(key)}: ${tk(n)}`); };
  out.push(`${tr('day_close.sales_total')}: ${tk(d.sales.total)} (${d.sales.count} ${tr('day_close.bills')})`);
  add('day_close.due_given', d.sales.due_given, true);
  add('day_close.collected_sales', d.collected_sales, true);
  add('day_close.collected_dues', d.collected_dues, true);
  add('day_close.supplier_refund', d.supplier_refund);
  add('day_close.supplier_paid', d.supplier_paid);
  add('day_close.refunds', d.returns_refunded);
  add('day_close.expenses', d.expenses, true);
  add('day_close.purchases', d.purchases.total);
  const methods = Object.entries(d.money_in_by_method || {}).filter(([, v]) => +(v as number));
  if (methods.length) out.push('', `${tr('day_close.by_method')}:`, ...methods.map(([m, v]) => `• ${m}: ${tk(v as number)}`));
  out.push('', `*${tr('day_close.cash_left')}: ${tk(d.cash_after_expenses)}*`);
  for (const s of d.shifts || []) {
    if (s.over_short) out.push(`${tr('day_close.diff')} (${s.operator}): ${s.over_short > 0 ? '+' : '−'}${tk(Math.abs(s.over_short))}`);
  }
  return out.join('\n');
}
