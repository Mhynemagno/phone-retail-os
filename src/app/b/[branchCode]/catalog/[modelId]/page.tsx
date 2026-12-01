import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BranchPriceForm, NewVariantForm, SpecsForm, VariantEditForm } from "@/domains/catalog/forms";
import { SPEC_FORM } from "@/domains/catalog/spec-fields";
import { getModel } from "@/domains/catalog/queries";
import { getBranchByCode, getSessionContext } from "@/domains/org/session";
import { formatAed } from "@/domains/sales/money";
import { formatDateTime } from "@/lib/format";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONDITION: Record<string, string> = { NEW: "New", OPEN_BOX: "Open box", REFURBISHED: "Refurbished", USED: "Used" };

async function Model({ params }: PageProps<"/b/[branchCode]/catalog/[modelId]">) {
  const { branchCode, modelId } = await params;
  const [ctx, branch] = await Promise.all([getSessionContext(), getBranchByCode(decodeURIComponent(branchCode))]);
  if (!ctx || !branch || !ctx.permissions.includes("inventory.view") || !UUID.test(modelId)) notFound();
  const m = await getModel(modelId, branch.id);
  if (!m) notFound();
  const canManage = ctx.permissions.includes("catalog.manage");
  const companyWide = canManage && ctx.role?.scope === "ALL"; // default prices, archiving and specs affect every branch
  return (
    <>
      <div>
        <Link href={`/b/${encodeURIComponent(branch.code)}/catalog`} className="text-sm underline underline-offset-4">
          Catalog
        </Link>
        <h1 className="text-xl font-semibold">
          {m.brand} {m.name}
        </h1>
      </div>

      <section aria-labelledby="skus" className="flex flex-col gap-2">
        <h2 id="skus" className="font-medium">
          SKUs
        </h2>
        {m.variants.length > 0 && (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SKU</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead>Tracking</TableHead>
                  <TableHead className="text-right">Price at {branch.name}</TableHead>
                  <TableHead className="text-right">On hand</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {m.variants.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-mono">{v.sku}</TableCell>
                    <TableCell>
                      {[v.ramGb && `${v.ramGb} GB RAM`, v.storageGb && `${v.storageGb} GB`, v.color, CONDITION[v.condition]].filter(Boolean).join(" · ")}
                    </TableCell>
                    <TableCell>{v.tracking === "SERIALIZED" ? `By IMEI (${v.imeiCount})` : "Counted"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatAed(v.branchPrice ?? v.defaultPrice)}
                      {v.branchPrice !== null && <span className="block text-xs text-muted-foreground">default {formatAed(v.defaultPrice)}</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{v.onHand}</TableCell>
                    <TableCell>{v.isActive ? "For sale" : "Archived"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {canManage && (
          <>
            {m.variants.map((v) => (
              <div key={v.id} className="flex flex-col gap-2 rounded-lg border p-3">
                <p className="font-mono text-sm">{v.sku}</p>
                <BranchPriceForm variant={v} branchId={branch.id} branchName={branch.name} />
                {companyWide && <VariantEditForm variant={v} />}
              </div>
            ))}
            <h3 className="mt-2 text-sm font-medium">Add a SKU</h3>
            <NewVariantForm modelId={m.id} />
          </>
        )}
      </section>

      <section aria-labelledby="specs" className="flex flex-col gap-2">
        <h2 id="specs" className="font-medium">
          Specs
        </h2>
        <p className="text-sm text-muted-foreground">
          {m.specVerifiedAt
            ? `Source: ${m.specSource ?? "unknown"} · verified ${formatDateTime(m.specVerifiedAt)}`
            : "Not verified yet. Blank fields show as \"Not verified\" in the sales assistant."}
        </p>
        {companyWide ? (
          <SpecsForm modelId={m.id} specs={m.specs} source={m.specSource} />
        ) : (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
            {SPEC_FORM.map(([key, label]) => (
              <div key={key}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd>{m.specs[key] == null ? "Not verified" : m.specs[key] === true ? "Yes" : m.specs[key] === false ? "No" : String(m.specs[key])}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    </>
  );
}

export default function ModelPage(props: PageProps<"/b/[branchCode]/catalog/[modelId]">) {
  return (
    <div className="flex flex-col gap-4">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Model {...props} />
      </Suspense>
    </div>
  );
}
