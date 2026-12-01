import { describe, expect, it } from "vitest";
import type { Permission } from "../permissions";
import { PERMISSIONS } from "../permissions";
import { assignableBranches, assignableRoles, type Me, type RoleOption } from "./assignable";

const MANAGER: Permission[] = [
  "inventory.view", "inventory.receive", "inventory.adjust", "costs.view", "catalog.manage",
  "assistant.use", "sales.create", "sales.discount", "sales.view_branch", "sales.return", "sales.void",
  "transfers.request", "transfers.approve", "transfers.dispatch", "transfers.receive",
  "reports.view", "reports.financial", "audit.view", "staff.manage",
];

const role = (name: string, scope: RoleOption["scope"], permissions: readonly Permission[], isOwnerRole = false): RoleOption => ({
  id: name, name, scope, maxDiscountPct: 0, isOwnerRole, permissions: [...permissions],
});

const ROLES: RoleOption[] = [
  role("Owner", "ALL", PERMISSIONS, true),
  role("Area Manager", "MULTIPLE", MANAGER),
  role("Branch Manager", "SINGLE", MANAGER),
  role("Salesperson", "SINGLE", ["inventory.view", "assistant.use", "sales.create", "sales.discount"]),
  role("Role Admin", "MULTIPLE", ["roles.manage", "inventory.view"]),
];

const branches = [
  { id: "b1", code: "DXB-01", name: "Deira" },
  { id: "b2", code: "DXB-02", name: "Al Barsha" },
];

const me = (scope: RoleOption["scope"]): Me => ({
  permissions: MANAGER,
  role: { scope, maxDiscountPct: 20, isOwnerRole: false },
  branches,
});

const names = (roles: RoleOption[]) => roles.map((r) => r.name);

describe("assignableRoles", () => {
  it("lets an area manager hand out manager and sales roles but not Owner or roles they lack", () => {
    const n = names(assignableRoles(me("MULTIPLE"), ROLES));
    expect(n).toEqual(expect.arrayContaining(["Area Manager", "Branch Manager", "Salesperson"]));
    expect(n).not.toContain("Owner");
    expect(n).not.toContain("Role Admin");
  });

  it("does not let a branch manager hand out a wider-scope role", () => {
    const n = names(assignableRoles(me("SINGLE"), ROLES));
    expect(n).toContain("Salesperson");
    expect(n).not.toContain("Area Manager");
  });

  it("does not offer a role with a higher discount than the caller's", () => {
    const senior = { ...role("Senior Sales", "SINGLE", ["inventory.view", "sales.create", "sales.discount"]), maxDiscountPct: 60 };
    expect(names(assignableRoles(me("MULTIPLE"), [...ROLES, senior]))).not.toContain("Senior Sales");
  });

  it("offers nothing to someone with no role", () => {
    expect(assignableRoles({ permissions: [], role: null, branches: [] }, ROLES)).toEqual([]);
  });
});

describe("assignableBranches", () => {
  it("is exactly the caller's own branches", () => {
    expect(assignableBranches(me("MULTIPLE"))).toEqual(branches);
  });
});
