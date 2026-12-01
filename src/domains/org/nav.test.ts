import { describe, expect, it } from "vitest";
import { navFor } from "./nav";
import type { Permission } from "./permissions";

const hrefs = (perms: Permission[]) => navFor(perms).map((i) => i.href);

const SALESPERSON: Permission[] = ["inventory.view", "assistant.use", "sales.create", "sales.discount"];
const STOCK_CLERK: Permission[] = [
  "inventory.view",
  "inventory.receive",
  "inventory.adjust",
  "transfers.request",
  "transfers.dispatch",
  "transfers.receive",
];

describe("navFor", () => {
  it("gives a salesperson the POS but no admin or adjustment screens", () => {
    const h = hrefs(SALESPERSON);
    expect(h).toContain("/pos");
    expect(h).not.toContain("/inventory/adjust");
    expect(h).not.toContain("/settings/staff");
    expect(h).not.toContain("/settings/roles");
  });

  it("gives a stock clerk receiving but not the POS", () => {
    const h = hrefs(STOCK_CLERK);
    expect(h).toContain("/inventory/receive");
    expect(h).toContain("/transfers");
    expect(h).not.toContain("/pos");
  });

  it("shows only Home with no permissions", () => {
    expect(navFor([])).toEqual([{ href: "", label: "Home" }]);
  });

  it("shows Staff and Roles only with their permissions", () => {
    expect(hrefs(["staff.manage"])).toContain("/settings/staff");
    expect(hrefs(["staff.manage"])).not.toContain("/settings/roles");
    expect(hrefs(["roles.manage"])).toContain("/settings/roles");
  });
});
