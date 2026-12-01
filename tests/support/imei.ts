import { luhnValid } from "../../src/domains/lookup/identifiers";

/** Fictional test IMEI: 8-digit TAC + 6-digit serial + Luhn check digit. */
export function makeImei(tac8: string, serial6: string): string {
  const body = `${tac8}${serial6}`;
  for (let check = 0; check <= 9; check++) {
    if (luhnValid(`${body}${check}`)) return `${body}${check}`;
  }
  throw new Error("unreachable");
}
