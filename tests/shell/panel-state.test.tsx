// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import App from "../../src/App";
import { SURFACES } from "../../src/app/navigation";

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

/**
 * Mutable viewport stub installed BEFORE mount: App subscribes to the
 * `(min-width: 1100px)` MediaQueryList it returns, and `setWide` flips the
 * live matches flag and fires the registered change listeners, exactly like
 * a real resize.
 */
function installMutableViewport(initialWide: boolean) {
  const mqls: Array<{
    matches: boolean;
    media: string;
    listeners: Set<() => void>;
  }> = [];
  const impl = (query: string) => {
    const mql = {
      matches: initialWide && query.includes("1100"),
      media: query,
      onchange: null,
      listeners: new Set<() => void>(),
      addEventListener(_type: string, listener: () => void) {
        mql.listeners.add(listener);
      },
      removeEventListener(_type: string, listener: () => void) {
        mql.listeners.delete(listener);
      },
      addListener(listener: () => void) {
        mql.listeners.add(listener);
      },
      removeListener(listener: () => void) {
        mql.listeners.delete(listener);
      },
      dispatchEvent() {
        return false;
      },
    };
    mqls.push(mql);
    return mql;
  };
  vi.stubGlobal("matchMedia", impl);
  window.matchMedia = impl as unknown as typeof window.matchMedia;
  return {
    setWide(wide: boolean) {
      for (const mql of mqls) {
        const next = wide && mql.media.includes("1100");
        if (mql.matches !== next) {
          mql.matches = next;
          for (const listener of [...mql.listeners]) listener();
        }
      }
    },
  };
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

function strip() {
  return document.querySelector(".shell-strip") as HTMLElement;
}

/**
 * Strip navigation only: since the Notes view tabs moved into the panel
 * header, a plain "Notes" button name matches both the strip destination and
 * the tab, so surface switches are scoped to the strip.
 */
function stripButton(name: string) {
  return within(strip()).getByRole("button", { name });
}

function findStripButton(name: string) {
  // The strip mounts only after auth resolves; wait for it (the boot screen
  // has no .shell-strip yet).
  return waitFor(() => {
    const strip = document.querySelector(".shell-strip");
    if (!strip) throw new Error("shell strip not mounted yet");
    return within(strip as HTMLElement).getByRole("button", { name });
  });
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
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

describe("panel collapse and persistence", () => {
  test("chevron toggles, persists per surface and restores after reload", async () => {
    const user = userEvent.setup();
    render(<App />);
    await findStripButton("Notes");

    // Default at ≥1100px: open, wired to the panel id.
    expect(panelCollapsed()).toBe(false);
    const chevron = collapseChevron();
    expect(chevron.getAttribute("aria-expanded")).toBe("true");
    expect(chevron.getAttribute("aria-controls")).toBe("shell-panel");

    await user.click(chevron);
    expect(panelCollapsed()).toBe(true);
    expect(localStorage.getItem("agent-os-panel:Notes")).toBe("closed");
    expect(panel().hasAttribute("inert")).toBe(true);
    // The collapsed shell keeps a reachable expand control with the same
    // aria contract.
    const expand = screen.getByRole("button", { name: "Show panel" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    expect(expand.getAttribute("aria-controls")).toBe("shell-panel");

    // Another surface keeps its own default (open): collapsing Notes did
    // not leak into Kanban.
    await user.click(screen.getByRole("button", { name: "Kanban" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Collapse panel" }),
      ).not.toBeNull(),
    );
    expect(panelCollapsed()).toBe(false);
    expect(localStorage.getItem("agent-os-panel:Kanban")).toBeNull();

    await user.click(collapseChevron());
    expect(localStorage.getItem("agent-os-panel:Kanban")).toBe("closed");

    // Returning to Notes restores its persisted collapsed state…
    await user.click(stripButton("Notes"));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Show panel" }),
      ).not.toBeNull(),
    );
    expect(panelCollapsed()).toBe(true);

    // …and a fresh mount (reload) restores it from storage alone.
    cleanup();
    render(<App />);
    await screen.findByRole("button", { name: "Show panel" });
    expect(panelCollapsed()).toBe(true);
    expect(localStorage.getItem("agent-os-panel:Notes")).toBe("closed");

    // Expanding again persists the open preference.
    await user.click(screen.getByRole("button", { name: "Show panel" }));
    expect(panelCollapsed()).toBe(false);
    expect(localStorage.getItem("agent-os-panel:Notes")).toBe("open");
  });

  test("⌘B and Ctrl+B toggle the panel and persist the choice", async () => {
    const user = userEvent.setup();
    render(<App />);
    await findStripButton("Notes");

    pressChord({ metaKey: true });
    expect(panelCollapsed()).toBe(true);
    expect(localStorage.getItem("agent-os-panel:Notes")).toBe("closed");

    pressChord({ metaKey: true });
    expect(panelCollapsed()).toBe(false);
    expect(localStorage.getItem("agent-os-panel:Notes")).toBe("open");

    // Ctrl+B (Windows/Linux) works too, and plain B does nothing.
    pressChord({ ctrlKey: true });
    expect(panelCollapsed()).toBe(true);
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "b", bubbles: true }),
      );
    });
    expect(panelCollapsed()).toBe(true);
    localStorage.setItem("agent-os-panel:Notes", "open");
  });

  test("defaults to closed below 1100px without writing storage", async () => {
    stubViewport(false);
    render(<App />);
    await findStripButton("Notes");

    expect(panelCollapsed()).toBe(true);
    expect(panel().hasAttribute("inert")).toBe(true);
    expect(screen.getByRole("button", { name: "Show panel" })).toBeTruthy();
    for (const surface of SURFACES) {
      expect(localStorage.getItem(`agent-os-panel:${surface}`)).toBeNull();
    }
  });

  test("an explicit choice survives a live width change; unset surfaces follow the default", async () => {
    // An explicit "closed" choice for Notes, persisted by a previous session.
    localStorage.setItem("agent-os-panel:Notes", "closed");
    // Mutable stub installed BEFORE mount, starting below the breakpoint.
    const viewport = installMutableViewport(false);
    render(<App />);
    await findStripButton("Notes");

    // Narrow default: closed (the explicit choice above agrees with it).
    expect(panelCollapsed()).toBe(true);

    // Move to a surface that has never been stored, then resize the LIVE media
    // query up. The unset surface follows the new default (open) while the
    // Notes choice must persist.
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Kanban" }));
    await waitFor(() => expect(panelCollapsed()).toBe(true));

    act(() => viewport.setWide(true));
    expect(panelCollapsed()).toBe(false); // Kanban: unset → follows default
    expect(localStorage.getItem("agent-os-panel:Kanban")).toBeNull();
    expect(localStorage.getItem("agent-os-panel:Notes")).toBe("closed");

    // Back down: the unset surface follows the narrow default again, and the
    // explicit choice is still intact for when the user returns to Notes.
    act(() => viewport.setWide(false));
    expect(panelCollapsed()).toBe(true);
    await user.click(stripButton("Notes"));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Show panel" }),
      ).not.toBeNull(),
    );
    expect(panelCollapsed()).toBe(true);
  });

  test("storage-denied explicit choices still survive a width change", async () => {
    // Private mode: every write throws.
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("denied");
      });
    // Mutable stub installed BEFORE mount, starting wide.
    const viewport = installMutableViewport(true);
    const user = userEvent.setup();
    render(<App />);
    await findStripButton("Notes");

    // Collapse explicitly — the storage write fails, the choice is memory-only.
    await user.click(collapseChevron());
    expect(panelCollapsed()).toBe(true);
    expect(setItem).toHaveBeenCalled();

    // Cross narrow → wide: the explicit choice must not be mistaken for
    // "never chosen" and reopened by the width default.
    act(() => viewport.setWide(false));
    act(() => viewport.setWide(true));
    expect(panelCollapsed()).toBe(true);

    // And it still round-trips within the session after crossing.
    await user.click(screen.getByRole("button", { name: "Show panel" }));
    expect(panelCollapsed()).toBe(false);
  });
});

describe("panel collapse keeps fetched data", () => {
  test("collapse and expand never refetch Sessions", async () => {
    const user = userEvent.setup();
    render(<App />);
    await findStripButton("Notes");

    // Sessions now lives in the notes rail, not the panel header.
    await user.click(stripButton("Notes"));
    await user.click(screen.getByRole("button", { name: "Sessions" }));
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

    // The Sessions tab is still the active one — state, not just data,
    // survived the collapse.
    expect(
      screen
        .getByRole("button", { name: "Sessions" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });
});

describe("edge peek (<1100px)", () => {
  function hoverEdge() {
    act(() => {
      document
        .querySelector(".panel-peek-edge")!
        .dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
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
    await findStripButton("Notes");
    expect(panelCollapsed()).toBe(true);

    hoverEdge();
    await waitFor(
      () => expect(panel().classList.contains("panel-peeking")).toBe(true),
      { timeout: 1500 },
    );
    expect(panel().hasAttribute("inert")).toBe(false);
    // Peek never pins: storage untouched, shell still collapsed.
    expect(localStorage.getItem("agent-os-panel:Notes")).toBeNull();
    expect(panelCollapsed()).toBe(true);

    // Leaving the panel schedules the 300ms hide.
    leavePanel();
    await waitFor(
      () => expect(panel().classList.contains("panel-peeking")).toBe(false),
      { timeout: 1500 },
    );
    expect(localStorage.getItem("agent-os-panel:Notes")).toBeNull();
  });

  test("Escape dismisses the peek; peek does nothing at ≥1100px", async () => {
    stubViewport(false);
    render(<App />);
    await findStripButton("Notes");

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
    await findStripButton("Notes");
    expect(document.querySelector(".panel-peek-edge")).toBeNull();
    expect(panel().classList.contains("panel-peeking")).toBe(false);
  });

  test("widening past 1100px dismisses the peek and disarms pending timers", async () => {
    const viewport = installMutableViewport(false);
    render(<App />);
    await findStripButton("Notes");
    expect(panelCollapsed()).toBe(true);

    // An active peek cannot survive crossing the breakpoint.
    hoverEdge();
    await waitFor(
      () => expect(panel().classList.contains("panel-peeking")).toBe(true),
      { timeout: 1500 },
    );
    act(() => viewport.setWide(true));
    expect(panel().classList.contains("panel-peeking")).toBe(false);
    expect(document.querySelector(".panel-peek-edge")).toBeNull();

    // Narrow again, start hovering (200ms enter timer armed), then widen
    // before it fires: the timer must never open the peek at wide.
    act(() => viewport.setWide(false));
    hoverEdge();
    act(() => viewport.setWide(true));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
    expect(panel().classList.contains("panel-peeking")).toBe(false);
    expect(localStorage.getItem("agent-os-panel:Notes")).toBeNull();
  });
});
