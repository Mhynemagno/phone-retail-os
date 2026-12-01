import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";

describe("toCsv", () => {
  it("quotes commas, quotes and newlines (RFC 4180)", () => {
    expect(toCsv(["A", "B"], [["x,y", 'say "hi"'], ["line\nbreak", 3.5]])).toBe('A,B\r\n"x,y","say ""hi"""\r\n"line\nbreak",3.5\r\n');
  });
  it("blocks spreadsheet formulas in text but keeps negative numbers", () => {
    expect(toCsv(["A"], [["=HYPERLINK(1)"], ["+1"], ["-2"], ["@x"], [-5], [null]])).toBe("A\r\n'=HYPERLINK(1)\r\n'+1\r\n'-2\r\n'@x\r\n-5\r\n\r\n");
  });
});
