// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { XWorkspace } from "../src/components/XWorkspace";

const h = vi.hoisted(() => ({
  files: [
    {
      path: "archive.zip",
      kind: "binary" as const,
      revision: "rev-zip",
      size: 4,
      mediaType: "application/zip",
    },
    {
      path: "empty.txt",
      kind: "text" as const,
      revision: "rev-empty",
      size: 0,
      mediaType: "text/plain",
    },
  ],
  bytes: {
    "archive.zip": new Uint8Array([1, 2, 3, 4]),
    "empty.txt": new Uint8Array([]),
  },
}));

vi.mock("../src/api", () => {
  const api = {
    entries: async () => [],
    trashList: async () => [],
    workspace: async () => ({
      id: "demo",
      name: "Demo",
      root: "demo",
      excludes: [],
      dailyPattern: "Daily/YYYY-MM-DD.md",
      dailyPath: "Daily/2026-12-08.md",
    }),
    filesPage: async () => ({
      files: h.files.map((file) => ({ ...file })),
      nextCursor: null,
      warnings: [],
    }),
    file: async (_workspaceId: string, path: string) => {
      const file = h.files.find((entry) => entry.path === path);
      if (!file) throw new Error("not found");
      return {
        file: { ...file },
        bytes: h.bytes[path as keyof typeof h.bytes],
      };
    },
    note: async () => {
      throw new Error("not a note");
    },
    save: async () => {
      throw new Error("not editable");
    },
    saveWorkspaceFile: async () => {
      throw new Error("not editable");
    },
    daily: async () => {
      throw new Error("not a note");
    },
    rename: async () => {
      throw new Error("not a note");
    },
    trash: async () => {
      throw new Error("not a note");
    },
    snapshots: async () => [],
    createSnapshot: async () => null,
    snapshotFile: async () => {
      throw new Error("not a note");
    },
    restorePreview: async () => {
      throw new Error("not a note");
    },
    applyRestore: async () => {
      throw new Error("not a note");
    },
    search: async () => [],
  };
  return { api, isDemo: true };
});

const created: Blob[] = [];
const originalCreate = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;

beforeEach(() => {
  window.history.replaceState({}, "", "/");
  created.length = 0;
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: (blob: Blob) => {
      created.push(blob);
      return `blob:demo-${created.length}`;
    },
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: () => {},
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: originalCreate,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: originalRevoke,
  });
});

async function openFile(
  user: ReturnType<typeof userEvent.setup>,
  path: string,
): Promise<void> {
  await user.click(await screen.findByRole("button", { name: path }));
  await screen.findByRole("heading", { name: path });
}

describe("browser demo downloads", () => {
  test("does not export empty bytes for an unloaded binary demo file", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openFile(user, "archive.zip");
    expect(
      screen.getByText(/Download unavailable: this browser demo did not load/),
    ).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Download" })).toBeNull();
  });

  test("still offers a real zero-byte file once its bytes are loaded", async () => {
    const user = userEvent.setup();
    render(<XWorkspace reportDirty={() => {}} requestedPath={null} />);
    await openFile(user, "empty.txt");
    const link = await screen.findByRole("link", { name: "Download" });
    expect(link.getAttribute("download")).toBe("empty.txt");
    await waitFor(() => expect(link.getAttribute("href")).toBe("blob:demo-1"));
    // The Blob is built from the loaded bytes, not from a placeholder: this
    // fixture is genuinely zero bytes long.
    expect(created).toHaveLength(1);
    expect(created[0].size).toBe(0);
  });
});
