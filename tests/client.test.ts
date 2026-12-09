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
      /API.*(unavailable|invalid)/i,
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
