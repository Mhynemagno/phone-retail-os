import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import type { Ranked } from "./scoring";

const dateFmt = new Intl.DateTimeFormat("en-AE", { timeZone: "Asia/Dubai", dateStyle: "medium" });

export function ResultCard({ phone, rank }: { phone: Ranked; rank?: number }) {
  const id = `phone-${phone.variantId}`;
  const variant = [phone.ramGb && phone.storageGb ? `${phone.ramGb}/${phone.storageGb} GB` : phone.storageGb ? `${phone.storageGb} GB` : null, phone.color]
    .filter(Boolean)
    .join(" · ");
  return (
    <article aria-labelledby={id} className="flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 id={id} className="font-semibold">
            {rank !== undefined && <span className="mr-1 text-muted-foreground">{rank}.</span>}
            {phone.brand} {phone.model}
          </h3>
          <p className="text-sm text-muted-foreground">
            {variant} <span className="font-mono text-xs">{phone.sku}</span>
          </p>
        </div>
        <div className="text-right">
          <p className="text-lg font-semibold tabular-nums">AED {phone.price.toLocaleString("en-US")}</p>
          <p className="text-sm text-muted-foreground">{phone.available} in stock</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {phone.limitedData ? (
          <Badge variant="outline">Limited spec data: no match score</Badge>
        ) : (
          <Badge variant="secondary">Match {phone.score}/100</Badge>
        )}
      </div>

      {phone.reasons.length > 0 && (
        <div>
          <p className="text-sm font-medium">Why it fits</p>
          <ul className="list-disc pl-5 text-sm">
            {phone.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      {phone.tradeOffs.length > 0 && (
        <div>
          <p className="text-sm font-medium">Trade-offs</p>
          <ul className="list-disc pl-5 text-sm text-muted-foreground">
            {phone.tradeOffs.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      {phone.unknown.length > 0 && <p className="text-xs text-muted-foreground">Not verified: {phone.unknown.join(", ")}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Specs: {phone.specSource ?? "no source recorded"}
          {phone.specVerifiedAt && `, checked ${dateFmt.format(new Date(phone.specVerifiedAt))}`}
        </span>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <Checkbox name="ids" value={phone.variantId} />
          <span>
            Compare<span className="sr-only">
              {" "}
              {phone.brand} {phone.model}
            </span>
          </span>
        </label>
      </div>
    </article>
  );
}
