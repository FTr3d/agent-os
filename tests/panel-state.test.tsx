// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "./policy-fixture";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createApp } from "../server/app.js";
import App from "../src/App";
import { SURFACES } from "../src/navigation";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: string, server: Server;
const nativeFetch = globalThis.fetch;
let cookie = "";
let requests: string[] = [];

async function startServer() {
  root = await mkdtemp(join(tmpdir(), "agent-os-panel-"));
  seedReviewedPolicySync(root);
  const app = createApp(root);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  await (app.locals as { ready: Promise<unknown> }).ready;
  cookie = "";
  requests = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    requests.push(input);
    const headers = new Headers(init?.headers);
    if (cookie) headers.set("Cookie", cookie);
    const response = await nativeFetch(base() + input, { ...init, headers });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) {
      cookie = /max-age=0/i.test(setCookie) ? "" : setCookie.split(";")[0];
    }
    return response;
  });
}

function base() {
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

/**
 * jsdom has no layout, so the ≥1100px breakpoint is stubbed. `wide=false`
 * doubles as the "closed below 1100px" default test. `prefers-reduced-motion`
 * always reads false so transitions stay enabled.
 */
function stubViewport(wide: boolean) {
  const impl = (query: string) => ({
    matches: wide && query.includes("1100"),
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() {
      return false;
    },
  });
  vi.stubGlobal("matchMedia", impl);
  window.matchMedia = impl as unknown as typeof window.matchMedia;
}

function pressChord(details: { metaKey?: boolean; ctrlKey?: boolean } = {}) {
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "b",
        bubbles: true,
        metaKey: details.metaKey ?? false,
        ctrlKey: details.ctrlKey ?? false,
      }),
    );
  });
}

function shell() {
  return document.querySelector(".app-shell") as HTMLElement;
}

function panel() {
  return document.getElementById("shell-panel") as HTMLElement;
}

function panelCollapsed() {
  return shell().classList.contains("panel-collapsed");
}

function collapseChevron() {
  return screen.getByRole("button", { name: "Collapse panel" });
}

function sessionsRequestCount() {
  return requests.filter((request) => request.includes("/api/sessions")).length;
}

beforeEach(async () => {
  window.history.replaceState({}, "", "/");
  localStorage.clear();
  await startServer();
  stubViewport(true);
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe("panel collapse and persistence", () => {
  test("chevron toggles, persists per surface and restores after reload", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("button", { name: "Today" });

    // Default at ≥1100px: open, wired to the panel id.
    expect(panelCollapsed()).toBe(false);
    const chevron = collapseChevron();
    expect(chevron.getAttribute("aria-expanded")).toBe("true");
    expect(chevron.getAttribute("aria-controls")).toBe("shell-panel");

    await user.click(chevron);
    expect(panelCollapsed()).toBe(true);
    expect(localStorage.getItem("agent-os-panel:Today")).toBe("closed");
    expect(panel().hasAttribute("inert")).toBe(true);
    // The collapsed shell keeps a reachable expand control with the same
    // aria contract.
    const expand = screen.getByRole("button", { name: "Show panel" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    expect(expand.getAttribute("aria-controls")).toBe("shell-panel");

    // Another surface keeps its own default (open): collapsing Today did
    // not leak into Notes.
    await user.click(screen.getByRole("button", { name: "Notes" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Collapse panel" })).not.toBeNull(),
    );
    expect(panelCollapsed()).toBe(false);
    expect(localStorage.getItem("agent-os-panel:Notes")).toBeNull();

    await user.click(collapseChevron());
    expect(localStorage.getItem("agent-os-panel:Notes")).toBe("closed");

    // Returning to Today restores its persisted collapsed state…
    await user.click(screen.getByRole("button", { name: "Today" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Show panel" })).not.toBeNull(),
    );
    expect(panelCollapsed()).toBe(true);

    // …and a fresh mount (reload) restores it from storage alone.
    cleanup();
    render(<App />);
    await screen.findByRole("button", { name: "Show panel" });
    expect(panelCollapsed()).toBe(true);
    expect(localStorage.getItem("agent-os-panel:Today")).toBe("closed");

    // Expanding again persists the open preference.
    await user.click(screen.getByRole("button", { name: "Show panel" }));
    expect(panelCollapsed()).toBe(false);
    expect(localStorage.getItem("agent-os-panel:Today")).toBe("open");
  });

  test("⌘B and Ctrl+B toggle the panel and persist the choice", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("button", { name: "Today" });

    pressChord({ metaKey: true });
    expect(panelCollapsed()).toBe(true);
    expect(localStorage.getItem("agent-os-panel:Today")).toBe("closed");

    pressChord({ metaKey: true });
    expect(panelCollapsed()).toBe(false);
    expect(localStorage.getItem("agent-os-panel:Today")).toBe("open");

    // Ctrl+B (Windows/Linux) works too, and plain B does nothing.
    pressChord({ ctrlKey: true });
    expect(panelCollapsed()).toBe(true);
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "b", bubbles: true }),
      );
    });
    expect(panelCollapsed()).toBe(true);
    localStorage.setItem("agent-os-panel:Today", "open");
  });

  test("defaults to closed below 1100px without writing storage", async () => {
    stubViewport(false);
    render(<App />);
    await screen.findByRole("button", { name: "Today" });

    expect(panelCollapsed()).toBe(true);
    expect(panel().hasAttribute("inert")).toBe(true);
    expect(screen.getByRole("button", { name: "Show panel" })).toBeTruthy();
    for (const surface of SURFACES) {
      expect(localStorage.getItem(`agent-os-panel:${surface}`)).toBeNull();
    }
  });

  test("an explicit choice survives a width change; unset surfaces follow the default", async () => {
    stubViewport(false);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("button", { name: "Today" });
    expect(panelCollapsed()).toBe(true);

    // Expand explicitly on Today, then cross the breakpoint "up".
    await user.click(screen.getByRole("button", { name: "Show panel" }));
    expect(localStorage.getItem("agent-os-panel:Today")).toBe("open");

    const listeners: Array<() => void> = [];
    vi.stubGlobal(
      "matchMedia",
      (query: string) => ({
        matches: query.includes("1100"),
        media: query,
        onchange: null,
        addEventListener(_type: string, listener: () => void) {
          if (query.includes("1100")) listeners.push(listener);
        },
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent() {
          return false;
        },
      }),
    );
    act(() => {
      for (const listener of listeners) listener();
    });
    expect(panelCollapsed()).toBe(false);
  });
});

describe("panel collapse keeps fetched data", () => {
  test("collapse and expand never refetch Sessions", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("button", { name: "Today" });

    await user.click(screen.getByRole("button", { name: "Sessions panel" }));
    await waitFor(() => expect(sessionsRequestCount()).toBeGreaterThan(0));
    const afterFirstLoad = sessionsRequestCount();

    // Collapse via ⌘B, expand again: no refetch.
    pressChord({ metaKey: true });
    expect(panelCollapsed()).toBe(true);
    pressChord({ metaKey: true });
    expect(panelCollapsed()).toBe(false);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(sessionsRequestCount()).toBe(afterFirstLoad);

    // Same through the chevron/expand controls.
    await user.click(collapseChevron());
    await user.click(screen.getByRole("button", { name: "Show panel" }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(sessionsRequestCount()).toBe(afterFirstLoad);

    // The Sessions view itself is still the active one — state, not just
    // data, survived the collapse.
    expect(
      screen
        .getByRole("button", { name: "Sessions panel" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });
});

describe("edge peek (<1100px)", () => {
  function hoverEdge() {
    act(() => {
      document
        .querySelector(".panel-peek-edge")!
        .dispatchEvent(
          new MouseEvent("mouseover", { bubbles: true }),
        );
    });
  }

  /** While peeking, the hot edge is replaced by the overlay itself, so the
   * leave is delivered to the panel (its onMouseLeave schedules the hide). */
  function leavePanel() {
    act(() => {
      panel().dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    });
  }

  test("hovering the strip edge overlays the panel without touching storage", async () => {
    stubViewport(false);
    render(<App />);
    await screen.findByRole("button", { name: "Today" });
    expect(panelCollapsed()).toBe(true);

    hoverEdge();
    await waitFor(
      () => expect(panel().classList.contains("panel-peeking")).toBe(true),
      { timeout: 1500 },
    );
    expect(panel().hasAttribute("inert")).toBe(false);
    // Peek never pins: storage untouched, shell still collapsed.
    expect(localStorage.getItem("agent-os-panel:Today")).toBeNull();
    expect(panelCollapsed()).toBe(true);

    // Leaving the panel schedules the 300ms hide.
    leavePanel();
    await waitFor(
      () => expect(panel().classList.contains("panel-peeking")).toBe(false),
      { timeout: 1500 },
    );
    expect(localStorage.getItem("agent-os-panel:Today")).toBeNull();
  });

  test("Escape dismisses the peek; peek does nothing at ≥1100px", async () => {
    stubViewport(false);
    render(<App />);
    await screen.findByRole("button", { name: "Today" });

    hoverEdge();
    await waitFor(
      () => expect(panel().classList.contains("panel-peeking")).toBe(true),
      { timeout: 1500 },
    );
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(panel().classList.contains("panel-peeking")).toBe(false);

    // Wide viewport: no hot edge, no peek class ever.
    cleanup();
    stubViewport(true);
    render(<App />);
    await screen.findByRole("button", { name: "Today" });
    expect(document.querySelector(".panel-peek-edge")).toBeNull();
    expect(panel().classList.contains("panel-peeking")).toBe(false);
  });
});
