import { afterEach, describe, expect, it, vi } from "vitest";
import { hicelltek, imeicheckpro, providerFromEnv } from "./providers";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
afterEach(() => vi.restoreAllMocks());

describe("hicelltek", () => {
  it("sends only the TAC, with the key header, and reads brand and marketing name", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      ok({ found: true, tac: "35961181", brand: { name: "Samsung", slug: "samsung" }, model: "Galaxy A16", marketing_name: "Galaxy A16 5G" }),
    );
    const guess = await hicelltek("k1", "https://x.test").lookup("35961181", AbortSignal.timeout(1000));
    expect(guess).toEqual({ brand: "Samsung", model: "Galaxy A16 5G", source: "HiCellTek" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://x.test/api/v1/tac/lookup");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>)["X-Api-Key"]).toBe("k1");
    expect(init?.body).toBe(JSON.stringify({ query: "35961181" }));
  });
  it("unknown TAC is no suggestion; rate limits and outages are errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("{}", { status: 404 }));
    await expect(hicelltek("k", "https://x.test").lookup("35961181", AbortSignal.timeout(1000))).resolves.toBeNull();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("{}", { status: 429 }));
    await expect(hicelltek("k", "https://x.test").lookup("35961181", AbortSignal.timeout(1000))).rejects.toThrow("429");
  });
  it("refuses anything but an 8-digit TAC (a full IMEI never leaves the app)", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    await expect(hicelltek("k").lookup("359611810000016", AbortSignal.timeout(1000))).rejects.toThrow("TAC");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("imeicheckpro", () => {
  it("GETs the TAC and reads brand and marketing model", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(ok({ success: true, object: { brand: "Apple", name: "iPhone14,2", model: "iPhone 14 Pro" } }));
    await expect(imeicheckpro("k2", "https://y.test").lookup("35123456", AbortSignal.timeout(1000))).resolves.toEqual({
      brand: "Apple",
      model: "iPhone 14 Pro",
      source: "IMEI Check Pro",
    });
    expect(fetchMock.mock.calls[0][0]).toBe("https://y.test/api/tac/35123456");
  });
});

describe("providerFromEnv", () => {
  it("is off unless a known provider and a key are set", () => {
    expect(providerFromEnv({})).toBeNull();
    expect(providerFromEnv({ IMEI_LOOKUP_PROVIDER: "hicelltek" })).toBeNull();
    expect(providerFromEnv({ IMEI_LOOKUP_PROVIDER: "other", IMEI_LOOKUP_API_KEY: "k" })).toBeNull();
    expect(providerFromEnv({ IMEI_LOOKUP_PROVIDER: "hicelltek", IMEI_LOOKUP_API_KEY: "k" })?.name).toBe("HiCellTek");
  });
});
