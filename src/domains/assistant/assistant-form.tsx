import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { AssistantQuery } from "./form";
import { PROFILES, USAGES } from "./profiles";

const STORAGE = [
  { value: "", label: "Any" },
  { value: "64", label: "64 GB+" },
  { value: "128", label: "128 GB+" },
  { value: "256", label: "256 GB+" },
];

/** Plain GET form: results are server-rendered from the URL, so searches can be shared and reloaded. */
export function AssistantForm({
  defaults,
  brands,
}: {
  defaults: Partial<AssistantQuery> & { rawBudget?: string };
  brands: Array<{ id: string; name: string }>;
}) {
  return (
    <form method="get" className="flex flex-col gap-5 rounded-lg border p-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="budget">Budget (AED)</Label>
        <Input id="budget" name="budget" type="number" inputMode="decimal" min={1} step="1" className="w-40" defaultValue={defaults.rawBudget ?? ""} required />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Main use</legend>
        <RadioGroup name="usage" defaultValue={defaults.usage ?? "everyday"} className="grid gap-2 sm:grid-cols-2">
          {USAGES.map((u) => (
            <label key={u} className="flex items-center gap-2 text-sm">
              <RadioGroupItem value={u} />
              <span>
                {PROFILES[u].label} <span className="text-xs text-muted-foreground">· {PROFILES[u].description}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </fieldset>

      <details className="text-sm" open={!!(defaults.brandIds?.length || defaults.minStorageGb || defaults.need5g || defaults.needNfc)}>
        <summary className="cursor-pointer font-medium">More preferences (optional)</summary>
        <div className="mt-3 flex flex-col gap-4">
          {brands.length > 0 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">Brand</legend>
              <div className="flex flex-wrap gap-3">
                {brands.map((b) => (
                  <label key={b.id} className="flex items-center gap-2">
                    <Checkbox name="brand" value={b.id} defaultChecked={defaults.brandIds?.includes(b.id)} />
                    <span>{b.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Minimum storage</legend>
            <RadioGroup name="storage" defaultValue={defaults.minStorageGb ? String(defaults.minStorageGb) : ""} className="flex flex-wrap gap-3">
              {STORAGE.map((s) => (
                <label key={s.value} className="flex items-center gap-2">
                  <RadioGroupItem value={s.value} />
                  <span>{s.label}</span>
                </label>
              ))}
            </RadioGroup>
          </fieldset>
          <fieldset className="flex flex-wrap gap-4">
            <legend className="mb-1 w-full text-sm font-medium">Must have</legend>
            <label className="flex items-center gap-2">
              <Checkbox name="need5g" defaultChecked={defaults.need5g} />
              <span>5G</span>
            </label>
            <label className="flex items-center gap-2">
              <Checkbox name="neednfc" defaultChecked={defaults.needNfc} />
              <span>NFC (tap to pay)</span>
            </label>
          </fieldset>
        </div>
      </details>

      <div>
        <Button type="submit">Find phones</Button>
      </div>
    </form>
  );
}
