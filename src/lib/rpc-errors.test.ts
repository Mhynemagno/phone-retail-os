import { describe, expect, it } from "vitest";
import { toRpcError } from "./rpc-errors";

describe("toRpcError", () => {
  it("maps a known database error code", () => {
    expect(toRpcError({ message: "insufficient_stock" }).code).toBe("insufficient_stock");
  });

  it("explains the last-owner rule in plain words", () => {
    expect(toRpcError({ message: "last_owner" }).message).toMatch(/Owner/);
  });

  it("maps the receiving error codes", () => {
    for (const code of ["duplicate_identifier", "invalid_identifier", "receipt_not_draft", "missing_cost", "tracking_method_locked", "device_unavailable", "payment_mismatch", "discount_too_high", "sale_not_voidable", "return_exceeds_sale", "refund_exceeds_payment", "transfer_invalid_state", "transfer_device_mismatch"]) {
      expect(toRpcError({ message: code }).code).toBe(code);
    }
  });

  it("treats anything else as unknown", () => {
    expect(toRpcError({ message: "boom" }).code).toBe("unknown");
  });

  it("ignores built-in object property names", () => {
    expect(toRpcError({ message: "toString" }).code).toBe("unknown");
  });

  it("handles a missing error", () => {
    expect(toRpcError(null).code).toBe("unknown");
  });
});
