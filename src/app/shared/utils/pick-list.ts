// Helpers for the search list where quantities are typed right on each size
// (billing and purchase screens).

const SIZE = /(\d+(?:\.\d+)?)\s*(kg|gms?|gram|gr|g|ml|ltr|l)(?![a-z])/i;

/** "snic 40 *24" → { term: "snic 40", qty: 24 }. */
export function parseSearch(text: string): { term: string; qty: number } {
  const m = /^(.*?)\s*[*×]\s*(\d*\.?\d*)\s*$/.exec(text || '');
  return m ? { term: m[1].trim(), qty: +m[2] || 0 } : { term: (text || '').trim(), qty: 0 };
}

/** The size in a product name, for the badge: "SNICKERS-11.5GM" → "11.5g". */
export function sizeBadge(name: string): string {
  const m = SIZE.exec(name || '');
  return m ? m[1] + m[2].toLowerCase().replace(/^(gms?|gram|gr)$/, 'g').replace('ltr', 'l') : '';
}

/** The one product meant by `term`: a barcode hit, a lone match, or the only
 *  match whose size is exactly a number typed ("40" → 40g, not 140g). */
export function onlyMatch(res: any[], term: string): any | null {
  const byCode = res.find(p => p.barcode === term);
  if (byCode) return byCode;
  if (res.length === 1) return res[0];
  const nums = term.split(/\s+/).slice(1).map(w => parseFloat(w)).filter(n => n > 0);
  const sized = res.filter(p => {
    const m = SIZE.exec(p.name || '');
    return m && nums.includes(+m[1]);
  });
  return sized.length === 1 ? sized[0] : null;
}

/** Last time's quantity is stored per base unit. Offer it only if it is a whole
 *  number of the unit this line will be entered in; otherwise 0. */
export function lastInUnit(baseQty: any, factor: any): number {
  const n = +(((+baseQty || 0) / (+factor || 1)).toFixed(3));
  return n > 0 && Number.isInteger(n) ? n : 0;
}
