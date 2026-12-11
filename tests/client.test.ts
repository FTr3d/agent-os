import { afterEach, expect, test, vi } from "vitest";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});
test.each([
  [404, "text/plain", "The page could not be found"],
  [500, "application/json", "{broken"],
  [200, "text/html", "<!doctype html>"],
  [400, "application/json", "null"],
])(
  "HTTP client explains invalid API response (%s) instead of a JSON parse error",
  async (status, contentType, body) => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(body, {
            status,
            headers: { "Content-Type": contentType },
          }),
        ),
    );
    const { api } = await import("../src/api");
    await expect(api.entries()).rejects.toThrow(
      /API.*(unavailable|invalid).*browser demo/i,
    );
  },
);
test("HTTP JSON errors retain status and useful conflict message", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ error: "Note changed" }), {
          status: 409,
          headers: { "Content-Type": "application/json" },
        }),
      ),
  );
  const { api } = await import("../src/api");
  await expect(api.entries()).rejects.toMatchObject({
    status: 409,
    message: "Note changed",
  });
});
test("only explicit demo mode selects browser storage with no HTTP requests", async () => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
  });
  const fetch = vi.fn().mockRejectedValue(new Error("HTTP selected"));
  vi.stubGlobal("fetch", fetch);
  for (const mode of ["", "production", "DEMO"]) {
    vi.stubEnv("VITE_DATA_MODE", mode);
    vi.resetModules();
    const { api } = await import("../src/api");
    await expect(api.entries()).rejects.toThrow("HTTP selected");
  }
  fetch.mockClear();
  vi.stubEnv("VITE_DATA_MODE", "demo");
  vi.resetModules();
  const { api } = await import("../src/api");
  expect((await api.entries()).length).toBeGreaterThan(0);
  expect(fetch).not.toHaveBeenCalled();
});
