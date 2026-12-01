// Which of the shop's products an outside guess refers to (brand exact, model loosely).
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .replace(/5g$/, "");

export function matchCatalog(guess: { brand: string; model: string }, catalog: { id: string; brand: string; model: string }[]): string[] {
  const brand = guess.brand.trim().toLowerCase();
  const model = norm(guess.model);
  return catalog.filter((c) => c.brand.trim().toLowerCase() === brand && norm(c.model) === model).map((c) => c.id);
}
