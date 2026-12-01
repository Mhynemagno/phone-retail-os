import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Input } from "@/components/ui/input";
import { NewModelForm } from "@/domains/catalog/forms";
import { brandNames, getCatalog } from "@/domains/catalog/queries";
import { getBranchByCode, getSessionContext } from "@/domains/org/session";
import { formatAed } from "@/domains/sales/money";

async function Catalog({ params, searchParams }: PageProps<"/b/[branchCode]/catalog">) {
  const [{ branchCode }, sp] = await Promise.all([params, searchParams]);
  const [ctx, branch] = await Promise.all([getSessionContext(), getBranchByCode(decodeURIComponent(branchCode))]);
  if (!ctx || !branch || !ctx.permissions.includes("inventory.view")) notFound();
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const canManage = ctx.permissions.includes("catalog.manage");
  const [models, brands] = await Promise.all([getCatalog(branch.id, q), canManage ? brandNames() : Promise.resolve([])]);
  const base = `/b/${encodeURIComponent(branch.code)}/catalog`;
  return (
    <>
      <form method="get" role="search" className="flex gap-2">
        <Input name="q" defaultValue={q} placeholder="Brand, model or SKU" aria-label="Search the catalog" className="h-8 max-w-xs" />
      </form>
      {canManage && (
        <NewModelForm
          branchCode={branch.code}
          brands={brands}
          defaults={{ brand: typeof sp.brand === "string" ? sp.brand.slice(0, 80) : "", model: typeof sp.model === "string" ? sp.model.slice(0, 120) : "" }}
        />
      )}
      {models.length === 0 ? (
        <p className="text-sm text-muted-foreground">{q ? "Nothing matches." : "No products yet."}</p>
      ) : (
        <ul aria-label="Models" className="flex flex-col gap-2">
          {models.map((m) => (
            <li key={m.id} className="rounded-lg border p-3 text-sm">
              <Link href={`${base}/${m.id}`} className="font-medium underline-offset-4 hover:underline">
                {m.brand} {m.name}
              </Link>
              <ul className="mt-1 flex flex-col gap-0.5 text-muted-foreground">
                {m.variants.map((v) => (
                  <li key={v.id} className={v.isActive ? undefined : "line-through"}>
                    <span className="font-mono">{v.sku}</span> · {formatAed(v.branchPrice ?? v.defaultPrice)} · {v.onHand} on hand
                    {!v.isActive && " · archived"}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function CatalogPage(props: PageProps<"/b/[branchCode]/catalog">) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Catalog</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Catalog {...props} />
      </Suspense>
    </div>
  );
}
