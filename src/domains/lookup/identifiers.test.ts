import { describe, expect, it } from "vitest";
import { makeImei } from "../../../tests/support/imei";
import { classifyIdentifier, luhnValid, normalizeScan } from "./identifiers";

describe("luhnValid", () => {
  it("accepts a valid IMEI and rejects a wrong check digit", () => {
    expect(luhnValid("490154203237518")).toBe(true);
    expect(luhnValid("490154203237519")).toBe(false);
  });
});

describe("normalizeScan", () => {
  it("strips spaces and dashes from numeric scans", () => {
    expect(normalizeScan(" 49-0154-2032-37518 ")).toBe("490154203237518");
  });

  it("removes control characters a scanner may append", () => {
    expect(normalizeScan("6941812712345\r\n")).toBe("6941812712345");
  });

  it("leaves text codes alone apart from trimming", () => {
    expect(normalizeScan("  SM-A165F ")).toBe("SM-A165F");
  });
});

describe("classifyIdentifier", () => {
  it("recognises an IMEI and its TAC", () => {
    expect(classifyIdentifier(" 49-0154-2032-37518 ")).toEqual({ kind: "IMEI", value: "490154203237518", tac: "49015420" });
  });

  it("keeps a leading zero on an IMEI", () => {
    expect(classifyIdentifier("012345678901237")).toEqual({ kind: "IMEI", value: "012345678901237", tac: "01234567" });
  });

  it("treats a 15-digit number that fails Luhn as a GTIN-length miss, not an IMEI", () => {
    expect(classifyIdentifier("490154203237519").kind).toBe("TEXT");
  });

  it("recognises GTINs including leading zeros", () => {
    expect(classifyIdentifier("4901542032375")).toEqual({ kind: "GTIN", value: "4901542032375" });
    expect(classifyIdentifier("0194253401230")).toEqual({ kind: "GTIN", value: "0194253401230" });
  });

  it("upper-cases text codes such as model numbers", () => {
    expect(classifyIdentifier("sm-a165f")).toEqual({ kind: "TEXT", value: "SM-A165F" });
  });
});

describe("makeImei (test helper)", () => {
  it("produces Luhn-valid IMEIs with the given TAC", () => {
    const imei = makeImei("35012345", "000001");
    expect(imei).toHaveLength(15);
    expect(imei.startsWith("35012345000001")).toBe(true);
    expect(luhnValid(imei)).toBe(true);
  });
});
