/**
 * WhatsApp click-to-chat helpers. Nothing is sent by the app: the link opens
 * WhatsApp (app or web) with the message typed in, and the user presses send.
 */

/** Bangladeshi numbers → international digits WhatsApp expects (8801XXXXXXXXX).
 *  Returns '' when the number doesn't look usable. */
export function waNumber(phone: string | null | undefined): string {
  let d = (phone || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('01')) d = '88' + d;          // 017XXXXXXXX
  if (d.length === 10 && d.startsWith('1')) d = '880' + d;           // 17XXXXXXXX
  return d.length >= 11 && d.length <= 15 ? d : '';
}

/** wa.me link with a prefilled message; with no usable number WhatsApp asks
 *  the user to pick a chat. */
export function waLink(phone: string | null | undefined, text: string): string {
  const n = waNumber(phone);
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

/** tel: link for a one-tap call from a phone. */
export function telLink(phone: string | null | undefined): string {
  return `tel:${(phone || '').replace(/[^\d+]/g, '')}`;
}
