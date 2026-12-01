import "server-only";
import { createClient } from "@/lib/supabase/server";
import { toRpcError } from "@/lib/rpc-errors";
import type { DailyRow, Filters, StockRow } from "./report";

const PENDING = ["REQUESTED", "APPROVED", "DISPATCHED", "PARTIALLY_RECEIVED"] as const;

function failure(error: { message?: string }) {
  const e = toRpcError(error);
  return e.code === "forbidden" ? "You can't see reports for one or more of the chosen branches." : e.message;
}

/** Every Business Central report for the filters, or a message to show instead. */
export async function getCentral(f: Filters) {
  const supabase = await createClient();
  const range = { p_branch_ids: f.branchIds, p_from: f.from, p_to: f.to };
  const [daily, payments, products, staff, stock, integrity, transfers] = await Promise.all([
    supabase.rpc("report_sales_daily", range),
    supabase.rpc("report_payments", range),
    supabase.rpc("report_products", range),
    supabase.rpc("report_staff", range),
    supabase.rpc("report_stock", { p_branch_ids: f.branchIds }),
    supabase.rpc("report_stock_integrity", { p_branch_ids: f.branchIds }),
    supabase
      .from("stock_transfers")
      .select("id, number, status, requested_at, from_branch_id, to_branch_id")
      .in("status", [...PENDING])
      .order("requested_at")
      .limit(200),
  ]);
  const error = [daily, payments, products, staff, stock, integrity].find((r) => r.error)?.error;
  if (error) return { error: failure(error) } as const;
  const wanted = new Set(f.branchIds);
  return {
    daily: (daily.data ?? []) as DailyRow[],
    payments: payments.data ?? [],
    products: products.data ?? [],
    staff: staff.data ?? [],
    stock: (stock.data ?? []) as StockRow[],
    integrity: integrity.data ?? [],
    transfers: (transfers.data ?? []).filter((t) => wanted.size === 0 || wanted.has(t.from_branch_id) || wanted.has(t.to_branch_id)),
  } as const;
}

/** Today's figures for one branch, or null when the user can't see reports there. */
export async function getBranchToday(branchId: string, today: string) {
  const supabase = await createClient();
  const [daily, stock, transfers] = await Promise.all([
    supabase.rpc("report_sales_daily", { p_branch_ids: [branchId], p_from: today, p_to: today }),
    supabase.rpc("report_stock", { p_branch_ids: [branchId] }),
    supabase
      .from("stock_transfers")
      .select("id", { count: "exact", head: true })
      .in("status", [...PENDING])
      .or(`from_branch_id.eq.${branchId},to_branch_id.eq.${branchId}`),
  ]);
  if (daily.error || stock.error) return null;
  return { daily: (daily.data ?? []) as DailyRow[], stock: (stock.data ?? []) as StockRow[], pendingTransfers: transfers.count ?? 0 };
}
