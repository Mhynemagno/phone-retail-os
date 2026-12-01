import { describe, expect, it } from "vitest";
import { errorLogLine } from "./error-log";

describe("errorLogLine", () => {
  it("is one JSON line with the digest and route, and no query string, headers or body", () => {
    const err = Object.assign(new Error("boom"), { digest: "123@E1" });
    const line = errorLogLine(
      err,
      { path: "/b/DXB-01/devices?imei=356938035643809", method: "GET", headers: { cookie: "sb-access-token=secret" } },
      { routerKind: "App Router", routePath: "/b/[branchCode]/devices", routeType: "render" },
    );
    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toEqual({
      level: "error",
      digest: "123@E1",
      method: "GET",
      path: "/b/DXB-01/devices",
      route: "/b/[branchCode]/devices",
      routeType: "render",
      name: "Error",
      message: "boom",
    });
    expect(line).not.toContain("356938035643809");
    expect(line).not.toContain("secret");
  });
  it("copes with non-Error throws and long messages", () => {
    const parsed = JSON.parse(errorLogLine("x".repeat(5000), { path: "/", method: "POST", headers: {} }, { routePath: "/", routeType: "action" }));
    expect(parsed.message).toHaveLength(500);
    expect(parsed.name).toBe("NonError");
  });
});
