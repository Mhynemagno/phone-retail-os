import { describe, expect, it } from "vitest";
import { matchCatalog } from "./match";

const catalog = [
  { id: "a16-128", brand: "Samsung", model: "Galaxy A16" },
  { id: "a16-256", brand: "Samsung", model: "Galaxy A16" },
  { id: "a05", brand: "Samsung", model: "Galaxy A05" },
  { id: "x", brand: "Xiaomi", model: "Galaxy A16" },
];

describe("matchCatalog", () => {
  it("matches brand exactly and the model ignoring case, punctuation and a trailing 5G", () => {
    expect(matchCatalog({ brand: "SAMSUNG", model: "Galaxy A16 5G" }, catalog)).toEqual(["a16-128", "a16-256"]);
    expect(matchCatalog({ brand: "Samsung", model: "galaxy-a05" }, catalog)).toEqual(["a05"]);
  });
  it("finds nothing for another brand or model", () => {
    expect(matchCatalog({ brand: "Apple", model: "iPhone 15" }, catalog)).toEqual([]);
    expect(matchCatalog({ brand: "Samsung", model: "Galaxy S24" }, catalog)).toEqual([]);
  });
});
