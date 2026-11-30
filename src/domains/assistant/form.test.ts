import { describe, expect, it } from "vitest";
import { parseAssistantQuery } from "./form";

const q = (s: string) => parseAssistantQuery(Object.fromEntries(new URLSearchParams(s)) as Record<string, string>, new URLSearchParams(s));

describe("parseAssistantQuery", () => {
  it("is idle before anything is submitted", () => {
    expect(q("")).toEqual({ status: "idle" });
  });

  it("parses a full query", () => {
    const r = q("budget=300&usage=browsing&brand=b1&brand=b2&storage=128&need5g=on");
    expect(r).toEqual({
      status: "ok",
      query: { budget: 300, usage: "browsing", brandIds: ["b1", "b2"], minStorageGb: 128, need5g: true, needNfc: false },
    });
  });

  it.each(["", "-5", "0", "abc", "2000000"])("rejects budget %j", (budget) => {
    expect(q(`budget=${budget}`)).toMatchObject({ status: "error" });
  });

  it("falls back to everyday for an unknown usage", () => {
    expect(q("budget=500&usage=hacking")).toMatchObject({ status: "ok", query: { usage: "everyday" } });
  });
});
