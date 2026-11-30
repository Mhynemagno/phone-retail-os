import type { Candidate } from "./scoring";

export function phone(overrides: Partial<Candidate> & { sku: string }): Candidate {
  return {
    variantId: overrides.sku,
    brand: "Demo",
    model: overrides.sku,
    ramGb: 4,
    storageGb: 128,
    color: null,
    price: 300,
    available: 1,
    specs: {},
    specSource: "Demo data",
    specVerifiedAt: null,
    ...overrides,
  };
}
