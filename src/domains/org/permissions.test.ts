import { describe, expect, it } from "vitest";
import { PERMISSIONS, PERMISSION_GROUPS } from "./permissions";

describe("permission catalog", () => {
  it("has no duplicate keys", () => {
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
  });

  it("uses module.action keys", () => {
    for (const key of PERMISSIONS) expect(key).toMatch(/^[a-z]+\.[a-z_]+$/);
  });

  it("groups cover exactly the catalog", () => {
    const grouped = PERMISSION_GROUPS.flatMap((g) => g.keys);
    expect(new Set(grouped)).toEqual(new Set(PERMISSIONS));
    expect(grouped.length).toBe(PERMISSIONS.length);
  });

  it("matches the roadmap catalog size", () => {
    expect(PERMISSIONS.length).toBe(23);
  });
});
