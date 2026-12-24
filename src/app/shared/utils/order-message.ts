/** Text of the WhatsApp message that tells a customer where their online order
 *  stands. Never mentions a price or the shop's stock. */
type Tr = (key: string, params?: any) => string;

export function orderMessage(o: any, tr: Tr, link = ''): string {
  const out = [tr('online_orders.wa_' + o.status, { name: o.customer_name, id: o.id }), ''];
  for (const it of o.items || []) {
    const unit = it.unit || '';
    let line = `• ${it.name}: ${it.quantity > 0 ? `${it.quantity} ${unit}`.trim() : tr('online_orders.wa_dropped')}`;
    if (o.status === 'PARTIAL' && it.quantity > 0) {
      line = `• ${it.name}: ` + tr(it.remaining > 0 ? 'online_orders.wa_part' : 'online_orders.wa_all',
        { got: it.delivered, rest: it.remaining, unit });
    } else if (it.quantity > 0 && it.requested !== null && it.requested !== undefined) {
      line += ` (${tr('online_orders.wa_asked', { n: it.requested, unit })})`;
    }
    if (it.staff_note) line += `. ${it.staff_note}`;
    out.push(line);
  }
  if (o.status === 'CONFIRMED' && o.need_by) out.push('', tr('online_orders.wa_need_by', { d: o.need_by.split('-').reverse().join('/') }));
  if (link) out.push('', tr('online_orders.wa_link', { link }));
  return out.join('\n');
}
