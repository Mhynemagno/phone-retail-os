import { describe, expect, it } from "vitest";
import { cellText, guessMapping, parseCsv, toRows } from "./columns";

describe("parseCsv", () => {
  it("handles quotes, embedded commas and newlines, CRLF and a BOM", () => {
    expect(parseCsv('﻿sku,model\r\n"A,1","Galaxy ""A05""\nBlack"\r\nB2,X\r\n')).toEqual([
      ["sku", "model"],
      ["A,1", 'Galaxy "A05"\nBlack'],
      ["B2", "X"],
    ]);
  });
  it("keeps empty cells and a last line without newline", () => {
    expect(parseCsv("a,,c\n1,2,")).toEqual([["a", "", "c"], ["1", "2", ""]]);
  });
});

describe("guessMapping", () => {
  it("matches common header names once each, ignoring case and punctuation", () => {
    expect(guessMapping(["Branch", "Item Code", "Make", "Model Name", "Qty", "Cost (AED)", "IMEI 1", "IMEI 2", "Notes", "Colour"])).toEqual([
      "branch_code", "sku", "brand", "model", "quantity", "unit_cost", "imei", "imei2", null, "color",
    ]);
  });
  it("never maps two columns to one field", () => {
    expect(guessMapping(["SKU", "Code"])).toEqual(["sku", null]);
  });
});

describe("cellText", () => {
  it("keeps IMEIs stored as numbers exact, and trims text", () => {
    expect(cellText(356938035643809)).toBe("356938035643809");
    expect(cellText("  DXB-01 ")).toBe("DXB-01");
    expect(cellText(null)).toBe("");
    expect(cellText(true)).toBe("true");
    expect(cellText(12.5)).toBe("12.5");
  });
});

describe("toRows", () => {
  it("maps cells to fields, numbers rows like the spreadsheet and skips blank rows", () => {
    const rows = toRows(
      [["Branch", "SKU", "Notes", "Qty"], ["DXB-01", "A", "x", 2], [null, "", "", null], ["DXB-02", "B", "", ""]],
      ["branch_code", "sku", null, "quantity"],
    );
    expect(rows).toEqual([
      { line: 2, branch_code: "DXB-01", sku: "A", quantity: "2" },
      { line: 4, branch_code: "DXB-02", sku: "B", quantity: "" },
    ]);
  });
});
