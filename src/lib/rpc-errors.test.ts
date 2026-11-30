import { describe, expect, it } from "vitest";
import { toRpcError } from "./rpc-errors";

describe("toRpcError", () => {
  it("maps a known database error code", () => {
    expect(toRpcError({ message: "insufficient_stock" }).code).toBe("insufficient_stock");
  });

  it("explains the last-owner rule in plain words", () => {
    expect(toRpcError({ message: "last_owner" }).message).toMatch(/Owner/);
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
