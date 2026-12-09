import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(
  fileURLToPath(new URL("../src/tokens.css", import.meta.url)),
  "utf8",
);

function ruleBody(source: string, selector: string): string {
  const selectorAt = source.indexOf(`${selector} {`);
  expect(selectorAt, `${selector} block exists`).toBeGreaterThanOrEqual(0);
  const open = source.indexOf("{", selectorAt);
  const close = source.indexOf("}", open);
  expect(close, `${selector} block is closed`).toBeGreaterThan(open);
  return source.slice(open + 1, close);
}

function tokenValue(body: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|[;\\s])${name}\\s*:\\s*([^;]+);`, "m").exec(body);
  return match?.[1].trim();
}

const dark = ruleBody(css, ":root");
const light = ruleBody(css, ':root[data-theme="light"]');

describe("two-accent token system", () => {
  it("defines a violet connection accent separate from the action accent", () => {
    expect(tokenValue(dark, "--link")?.toLowerCase()).toBe("#6aa6ff");
    expect(tokenValue(dark, "--link-soft")).toBeTruthy();
    expect(tokenValue(dark, "--accent")?.toLowerCase()).not.toBe(
      tokenValue(dark, "--link")?.toLowerCase(),
    );
  });

  it("pins the retuned dark canvas family", () => {
    expect(tokenValue(dark, "--bg")?.toLowerCase()).toBe("#08090d");
    expect(tokenValue(dark, "--sidebar")?.toLowerCase()).toBe("#06070a");
    expect(tokenValue(dark, "--surface")?.toLowerCase()).toBe("#0e1017");
    expect(tokenValue(dark, "--raised")?.toLowerCase()).toBe("#151822");
    expect(tokenValue(dark, "--hover")?.toLowerCase()).toBe("#1b1f2b");
  expect(tokenValue(dark, "--link-soft")).toBeTruthy();
    expect(tokenValue(dark, "--selected")?.toLowerCase()).toBe("#1f2436");
    expect(tokenValue(dark, "--border")?.toLowerCase()).toBe("#232838");
    expect(tokenValue(dark, "--text")?.toLowerCase()).toBe("#f3f5fa");
    expect(tokenValue(dark, "--muted")?.toLowerCase()).toBe("#a8afc0");
    expect(tokenValue(dark, "--accent")?.toLowerCase()).toBe("#a79bff");
    expect(tokenValue(dark, "--accent-fill")?.toLowerCase()).toBe("#6c5ce7");
  });

  it("keeps every existing semantic role in both themes", () => {
    const roles = [
      "--bg",
      "--sidebar",
      "--surface",
      "--raised",
      "--hover",
      "--selected",
      "--border",
      "--text",
      "--muted",
      "--link",
      "--link-soft",
      "--accent",
      "--accent-fill",
      "--accent-strong",
      "--accent-soft",
      "--purple",
      "--purple-soft",
    ];
    for (const theme of [
      ["dark", dark],
      ["light", light],
    ] as const) {
      for (const role of roles) {
        expect(tokenValue(theme[1], role), `${theme[0]} ${role}`).toBeTruthy();
      }
    }
  });

  it("does not re-use the same accent hex for connection and action", () => {
    expect(tokenValue(light, "--link")?.toLowerCase()).not.toBe(
      tokenValue(light, "--accent")?.toLowerCase(),
    );
    expect(tokenValue(light, "--bg")?.toLowerCase()).not.toBe(
      tokenValue(dark, "--bg")?.toLowerCase(),
    );
  });

  it("removes the old accent hex entirely", () => {
    expect(css.toLowerCase()).not.toContain("#99b7ff");
  });
});
