// Scanned codes are data carriers, not necessarily IMEIs (blueprint §4). These rules must match
// app.imei_valid / public.lookup_identifier in the database.

export type ClassifiedIdentifier =
  | { kind: "IMEI"; value: string; tac: string }
  | { kind: "GTIN"; value: string }
  | { kind: "TEXT"; value: string };

/** Trim, drop control characters (scanners often append CR/LF), and strip spaces/dashes from numeric codes. */
export function normalizeScan(raw: string): string {
  const trimmed = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return /^[\d\s-]+$/.test(trimmed) ? trimmed.replace(/[\s-]/g, "") : trimmed;
}

export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export function classifyIdentifier(raw: string): ClassifiedIdentifier {
  const value = normalizeScan(raw);
  if (/^\d{15}$/.test(value) && luhnValid(value)) return { kind: "IMEI", value, tac: value.slice(0, 8) };
  if (/^(\d{8}|\d{12,14})$/.test(value)) return { kind: "GTIN", value };
  return { kind: "TEXT", value: value.toUpperCase() };
}
