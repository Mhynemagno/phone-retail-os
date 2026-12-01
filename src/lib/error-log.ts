// One structured line per server error, for the hosting logs. Never request bodies, headers, cookies or query
// strings (they can hold IMEIs, tokens or personal data). The digest is what a user sees and can quote.
type Request = { path: string; method: string; headers: Record<string, string | string[] | undefined> };
type Context = { routePath?: string; routeType?: string; routerKind?: string };

export function errorLogLine(err: unknown, request: Request, context: Context): string {
  const e = err instanceof Error ? err : null;
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined;
  return JSON.stringify({
    level: "error",
    digest,
    method: request.method,
    path: request.path.split("?")[0],
    route: context.routePath,
    routeType: context.routeType,
    name: e ? e.name : "NonError",
    message: (e ? e.message : String(err)).slice(0, 500),
  });
}
