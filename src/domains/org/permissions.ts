// Mirrors public.permissions (migration 0001). The database is the source of truth for checks;
// this list drives the UI (nav, role editor). Keep both in sync.
export const PERMISSION_GROUPS = [
  { module: "Inventory", keys: ["inventory.view", "inventory.receive", "inventory.adjust"] },
  { module: "Costs", keys: ["costs.view"] },
  { module: "Catalog", keys: ["catalog.manage"] },
  {
    module: "Selling",
    keys: ["assistant.use", "sales.create", "sales.discount", "sales.view_branch", "sales.return", "sales.void"],
  },
  { module: "Transfers", keys: ["transfers.request", "transfers.approve", "transfers.dispatch", "transfers.receive"] },
  { module: "Reports", keys: ["reports.view", "reports.financial"] },
  {
    module: "Admin",
    keys: ["staff.manage", "roles.manage", "branches.manage", "settings.manage", "import.run", "audit.view"],
  },
] as const;

export type Permission = (typeof PERMISSION_GROUPS)[number]["keys"][number];

export const PERMISSIONS: readonly Permission[] = PERMISSION_GROUPS.flatMap((g) => g.keys);

export const SENSITIVE_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  "costs.view",
  "reports.financial",
  "staff.manage",
  "roles.manage",
  "branches.manage",
  "settings.manage",
  "import.run",
  "audit.view",
]);
