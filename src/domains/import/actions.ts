"use server";

import { z } from "zod";
import { getSessionContext } from "@/domains/org/session";
import { toRpcError } from "@/lib/rpc-errors";
import { createClient } from "@/lib/supabase/server";
import { FIELDS, MAX_ROWS } from "./columns";

export type ImportReport = {
  row_count: number;
  error_count: number;
  errors: { line: number; field: string; message: string }[];
  new_skus: number;
  units: number;
  devices: number;
  without_cost: number;
  adds_to_existing: number;
  committed: boolean;
  batch_id: string | null;
};

const row = z.object({ line: z.number().int().min(1).max(1_000_000), ...Object.fromEntries(FIELDS.map((f) => [f, z.string().max(500).optional()])) });
const input = z.object({
  rows: z.array(row).min(1).max(MAX_ROWS),
  commit: z.boolean(),
  fileName: z.string().trim().min(1).max(200),
  key: z.string().min(8).max(100),
});

/** Check (dry run) or import an opening-stock file. The database validates every row and writes all or nothing. */
export async function importStockAction(
  rows: unknown,
  commit: boolean,
  fileName: string,
  key: string,
): Promise<{ ok: true; report: ImportReport } | { ok: false; error: string }> {
  const parsed = input.safeParse({ rows, commit, fileName, key });
  if (!parsed.success) {
    const tooLong = parsed.error.issues.some((i) => i.code === "too_big" && i.path.length === 3);
    return { ok: false, error: tooLong ? "A cell is longer than 500 characters. Check the column mapping." : "The file has no rows, or more than 5,000." };
  }
  const ctx = await getSessionContext();
  if (!ctx?.permissions.includes("inventory.adjust")) return { ok: false, error: toRpcError({ message: "forbidden" }).message };
  const supabase = await createClient();
  const v = parsed.data;
  const { data, error } = await supabase.rpc("import_opening_stock", {
    p_rows: v.rows,
    p_commit: v.commit,
    p_file_name: v.fileName,
    p_idempotency_key: v.key,
  });
  if (error) return { ok: false, error: toRpcError(error).message };
  return { ok: true, report: data as unknown as ImportReport };
}
