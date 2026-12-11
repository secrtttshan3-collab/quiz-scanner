// Set B is the same questions in another order: orderB[i] is the Set A question printed as item i + 1.
export type SetId = 'A' | 'B';

/** The order as typed, or a message for the teacher. */
export function parseOrder(text: string, count: number): number[] | string {
  const tokens = text.split(/[\s,;]+/).filter(Boolean);
  const order = tokens.map((t) => (/^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= count ? Number(t) : 0));
  const missing = Array.from({ length: count }, (_, i) => i + 1).filter((q) => !order.includes(q));
  const repeated = [...new Set(order.filter((q, i) => q && order.indexOf(q) !== i))];
  const unknown = tokens.filter((_, i) => !order[i]);
  const problems = [
    missing.length && `missing ${missing.join(', ')}`,
    repeated.length && `repeated ${repeated.join(', ')}`,
    unknown.length && `not an item number: ${unknown.join(', ')}`,
  ].filter(Boolean);
  return problems.length ? `Set B order: ${problems.join('; ')}.` : order;
}

/** 0-based Set A question answered at a 0-based printed position. */
export const toA = (printed: number, set: SetId | null | undefined, orderB?: number[]): number =>
  set === 'B' && orderB ? orderB[printed] - 1 : printed;

/** Inverse of toA: where a Set A question is printed. */
export const printedAt = (a: number, set: SetId | null | undefined, orderB?: number[]): number =>
  set === 'B' && orderB ? orderB.indexOf(a + 1) : a;
