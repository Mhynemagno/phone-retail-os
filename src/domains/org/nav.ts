import type { Permission } from "./permissions";

export type NavItem = { href: string; label: string };

// Hrefs are relative to /b/[branchCode] except /settings/* and /central. `needs`: any one of these permissions.
const ITEMS: Array<NavItem & { needs: Permission[] }> = [
  { href: "", label: "Home", needs: [] },
  { href: "/inventory", label: "Inventory", needs: ["inventory.view"] },
  { href: "/catalog", label: "Catalog", needs: ["inventory.view"] },
  { href: "/inventory/receive", label: "Receive", needs: ["inventory.receive"] },
  { href: "/inventory/adjust", label: "Adjust", needs: ["inventory.adjust"] },
  { href: "/assistant", label: "Assistant", needs: ["assistant.use"] },
  { href: "/pos", label: "POS", needs: ["sales.create"] },
  { href: "/sales", label: "Sales", needs: ["sales.create", "sales.view_branch"] },
  {
    href: "/transfers",
    label: "Transfers",
    needs: ["transfers.request", "transfers.approve", "transfers.dispatch", "transfers.receive"],
  },
  { href: "/central", label: "Business Central", needs: ["reports.view"] },
  { href: "/settings/staff", label: "Staff", needs: ["staff.manage"] },
  { href: "/settings/roles", label: "Roles", needs: ["roles.manage"] },
  { href: "/settings/import", label: "Import stock", needs: ["inventory.adjust"] },
  { href: "/settings/branches", label: "Branches", needs: ["branches.manage"] },
  { href: "/settings/company", label: "Company", needs: ["settings.manage"] },
];

/** Navigation for a user's permissions. Convenience only: RLS and RPCs enforce access. */
export function navFor(permissions: readonly Permission[]): NavItem[] {
  const has = new Set(permissions);
  return ITEMS.filter((i) => i.needs.length === 0 || i.needs.some((p) => has.has(p))).map(({ href, label }) => ({
    href,
    label,
  }));
}
