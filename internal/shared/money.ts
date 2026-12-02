/**
 * ISO 4217 minor units for Shintro's own apps (Workers can't import lib/catalog.ts, which loads the
 * database). The same table as lib/catalog.ts `MINOR_UNITS` (never Intl's: Chrome says PKR has 0
 * digits, Deno says 2); tests/apps/money.test.ts keeps them equal.
 */
// deno-fmt-ignore
export const MINOR_UNITS: Readonly<Record<string, number>> = {
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0, PYG: 0,
  RWF: 0, UGX: 0, UYI: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
  BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
  CLF: 4, UYW: 4,
};

/** Digits after the decimal point (2 for PKR and USD, 0 for JPY, 3 for KWD). */
export const digitsOf = (currency: string) =>
  MINOR_UNITS[currency.toUpperCase()] ?? 2;

/** An amount in minor units, formatted in a language. */
export function formatMoney(minor: number, currency: string, language: string) {
  const digits = digitsOf(currency);
  try {
    return new Intl.NumberFormat(language, {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(minor / 10 ** digits);
  } catch {
    return `${(minor / 10 ** digits).toFixed(digits)} ${currency}`;
  }
}
