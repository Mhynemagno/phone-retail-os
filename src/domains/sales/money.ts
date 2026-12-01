// VAT-inclusive money maths (blueprint §8). Works in integer fils to avoid float drift.
// Must match complete_sale in SQL: net = round(gross / (1 + rate), 2), vat = gross - net, half-up.

const toFils = (aed: number) => Math.round(aed * 100);
const toAed = (fils: number) => fils / 100;

export function splitVat(gross: number, rate: number): { net: number; vat: number } {
  const g = toFils(gross);
  const net = Math.round(g / (1 + rate));
  return { net: toAed(net), vat: toAed(g - net) };
}

export type LineInput = { unitPrice: number; quantity: number; discount: number };
export type LineTotals = { subtotal: number; discount: number; gross: number; net: number; vat: number };

export function lineTotals({ unitPrice, quantity, discount }: LineInput, rate: number): LineTotals {
  const subtotal = toFils(unitPrice) * quantity;
  const disc = toFils(discount);
  const gross = subtotal - disc;
  const { net, vat } = splitVat(toAed(gross), rate);
  return { subtotal: toAed(subtotal), discount: toAed(disc), gross: toAed(gross), net, vat };
}

/** Invoice totals are the sum of the line totals (decision D5). */
export function cartTotals(lines: LineInput[], rate: number): LineTotals {
  return lines
    .map((l) => lineTotals(l, rate))
    .reduce(
      (t, l) => ({
        subtotal: toAed(toFils(t.subtotal) + toFils(l.subtotal)),
        discount: toAed(toFils(t.discount) + toFils(l.discount)),
        gross: toAed(toFils(t.gross) + toFils(l.gross)),
        net: toAed(toFils(t.net) + toFils(l.net)),
        vat: toAed(toFils(t.vat) + toFils(l.vat)),
      }),
      { subtotal: 0, discount: 0, gross: 0, net: 0, vat: 0 },
    );
}

/** The largest discount a role may give on a line: its max % of the line amount, in fils. */
export function maxDiscount(unitPrice: number, quantity: number, pct: number): number {
  return toAed(Math.round((toFils(unitPrice) * quantity * pct) / 100));
}

const aed = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatAed = (n: number) => `AED ${aed.format(n)}`;
