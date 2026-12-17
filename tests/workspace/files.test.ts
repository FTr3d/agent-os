import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { createHash } from "node:crypto";
import type { Server } from "node:http";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../../domain/app.js";
import { Store } from "../../domain/core/store.js";
import {
  loadWorkspace,
  policyExclusion,
} from "../../domain/workspace/workspace.js";
import {
  WORKSPACE_FILE_LIST_MAX,
  WorkspaceFiles,
  WorkspaceRegistry,
} from "../../domain/workspace/files.js";

// Portable by default; this runtime sets TMPDIR to the agent scratch area.
const SCRATCH = process.env.TMPDIR ?? tmpdir();
let dataRoot: string;
let primary: string;

beforeEach(async () => {
  await mkdir(SCRATCH, { recursive: true });
  dataRoot = await mkdtemp(join(SCRATCH, "agent-os-files-"));
  primary = join(dataRoot, "workspace");
  await mkdir(primary, { recursive: true });
});

afterEach(async () => {
  await rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

async function registry() {
  const workspace = await loadWorkspace(dataRoot, { root: primary });
  const workspaces = new WorkspaceRegistry(dataRoot);
  await workspaces.init(workspace);
  return workspaces;
}

async function startApp(env: Record<string, string> = {}) {
  seedReviewedPolicySync(dataRoot);
  const server: Server = createApp(dataRoot, {
    workspaceRoot: primary,
    env,
  }).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return {
    base,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("rejectsTraversalSymlinksAndMetadata", async () => {
  const outside = join(dataRoot, "outside");
  await mkdir(outside);
  await writeFile(join(outside, "secret.txt"), "outside-secret");
  await writeFile(join(primary, "safe.txt"), "safe");
  await symlink(outside, join(primary, "linked"));
  await symlink(join(outside, "secret.txt"), join(primary, "alias.txt"));
  await mkdir(join(primary, "nested", ".git"), { recursive: true });
  await writeFile(join(primary, "nested", ".git", "config"), "[core]\n");
  await mkdir(join(primary, "repo"));
  await writeFile(join(primary, "repo", ".git"), "gitdir: ../nested/.git\n");

  const files = new WorkspaceFiles(await registry());
  const before = await readFile(join(outside, "secret.txt"), "utf8");

  for (const path of [
    "../outside/secret.txt",
    "/outside/secret.txt",
    "a\\..\\secret.txt",
    "a:b.txt",
    "linked/secret.txt",
    "alias.txt",
  ])
    await expect(files.read("x-canonical", path)).rejects.toMatchObject({
      status: 400,
    });

  for (const path of [
    ".git/config",
    "nested/.git/config",
    "repo/.git",
    "linked/new.txt",
    "alias.txt",
  ])
    await expect(
      files.resolveWritable("x-canonical", path),
    ).rejects.toMatchObject({ status: 400 });

  await expect(files.read("x-canonical", ".git/config")).rejects.toMatchObject({
    status: 400,
  });
  await expect(files.read("x-canonical", "repo/.git")).rejects.toMatchObject({
    status: 400,
  });

  const listed = (await files.list("x-canonical")).map((file) => file.path);
  expect(listed).toContain("safe.txt");
  expect(listed).not.toContain("alias.txt");
  expect(listed.some((path) => path.includes(".git"))).toBe(false);
  expect(listed.some((path) => path.startsWith("linked/"))).toBe(false);

  const store = new Store(dataRoot, { workspaceRoot: primary });
  await store.init();
  await expect(store.create("nested/.git/config", "pwn")).rejects.toMatchObject(
    {
      status: 400,
    },
  );
  expect(
    await readFile(join(primary, "nested", ".git", "config"), "utf8"),
  ).toBe("[core]\n");
  expect(await readFile(join(primary, "repo", ".git"), "utf8")).toBe(
    "gitdir: ../nested/.git\n",
  );
  expect(await readFile(join(outside, "secret.txt"), "utf8")).toBe(before);
  expect(
    (await files.list("x-canonical")).some((file) => file.path === "safe.txt"),
  ).toBe(true);
});

test("handlesDotfilesByPolicy", async () => {
  await writeFile(join(primary, ".env"), "TOKEN=super-secret\n");
  await writeFile(join(primary, ".env.local"), "TOKEN=also-secret\n");
  await writeFile(join(primary, ".env.example"), "TOKEN=replace-me\n");
  await writeFile(join(primary, ".gitignore"), "node_modules/\n");
  await mkdir(join(primary, ".hidden"));
  await writeFile(
    join(primary, ".hidden", "notes.md"),
    "visible policy file\n",
  );
  await mkdir(join(primary, "node_modules", "pkg"), { recursive: true });
  await writeFile(join(primary, "node_modules", "pkg", "index.js"), "cache\n");
  await mkdir(join(primary, "pkg", "node_modules", "dep"), { recursive: true });
  await writeFile(
    join(primary, "pkg", "node_modules", "dep", "index.js"),
    "cache\n",
  );
  await writeFile(join(primary, "id_rsa"), "private key\n");
  await writeFile(join(primary, ".git-credentials"), "https://token@example\n");
  await writeFile(join(primary, ".npmrc"), "//registry/:_authToken=secret\n");
  await writeFile(join(primary, ".pgpass"), "host:5432:db:user:secret\n");
  await mkdir(join(primary, ".aws"));
  await writeFile(join(primary, ".aws", "credentials"), "[default]\n");

  const files = new WorkspaceFiles(await registry());
  const listed = (await files.list("x-canonical")).map((file) => file.path);

  expect(listed).toContain(".env.example");
  expect(listed).toContain(".gitignore");
  expect(listed).toContain(".hidden/notes.md");
  expect(listed).not.toContain(".env");
  expect(listed).not.toContain(".env.local");
  expect(listed).not.toContain("id_rsa");
  expect(listed).not.toContain(".git-credentials");
  expect(listed).not.toContain(".npmrc");
  expect(listed).not.toContain(".pgpass");
  expect(listed).not.toContain(".aws/credentials");
  expect(listed.some((path) => path.includes("node_modules"))).toBe(false);

  await expect(files.read("x-canonical", ".env")).rejects.toMatchObject({
    status: 403,
  });
  await expect(files.read("x-canonical", ".env.local")).rejects.toMatchObject({
    status: 403,
  });
  await expect(files.read("x-canonical", "id_rsa")).rejects.toMatchObject({
    status: 403,
  });
  for (const secret of [
    ".git-credentials",
    ".npmrc",
    ".pgpass",
    ".aws/credentials",
  ])
    await expect(files.read("x-canonical", secret)).rejects.toMatchObject({
      status: 403,
    });
  await expect(
    files.read("x-canonical", "node_modules/pkg/index.js"),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    files.read("x-canonical", "pkg/node_modules/dep/index.js"),
  ).rejects.toMatchObject({ status: 403 });

  expect(
    (await files.read("x-canonical", ".env.example")).bytes.toString("utf8"),
  ).toBe("TOKEN=replace-me\n");
  expect(
    (await files.read("x-canonical", ".hidden/notes.md")).bytes.toString(
      "utf8",
    ),
  ).toBe("visible policy file\n");
  expect(await files.resolveWritable("x-canonical", ".env.example")).toBe(
    join(await realpath(primary), ".env.example"),
  );
  await expect(
    files.resolveWritable("x-canonical", ".env"),
  ).rejects.toMatchObject({ status: 403 });
});

test("registersNonOverlappingRoots", async () => {
  const outside = join(dataRoot, "outside");
  await mkdir(outside);
  const sibling = join(dataRoot, "sibling");
  await mkdir(sibling);
  await mkdir(join(sibling, "child"));
  const outer = join(dataRoot, "outer");
  const inner = join(outer, "inner");
  await mkdir(inner, { recursive: true });
  await mkdir(join(primary, "nested"));
  await mkdir(join(dataRoot, "history"));
  const linkRoot = join(dataRoot, "link-root");
  await symlink(outside, linkRoot);

  const app = await startApp({
    AGENT_OS_PASSWORD: "correct horse",
    AGENT_OS_SECRET: "test-secret",
  });
  try {
    const anonymous = await fetch(app.base + "/api/workspaces");
    expect(anonymous.status).toBe(401);
    const anonymousBody = await anonymous.text();
    expect(anonymousBody).not.toContain(dataRoot);

    const login = await fetch(app.base + "/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "correct horse" }),
    });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const call = (path: string, method = "GET", body?: unknown) =>
      fetch(app.base + "/api" + path, {
        method,
        headers: {
          Cookie: cookie,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    const created = await call("/workspaces", "POST", {
      id: "sibling",
      name: "Sibling",
      path: sibling,
    });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({
      id: "sibling",
      name: "Sibling",
      root: await realpath(sibling),
    });

    expect(
      (
        await call("/workspaces", "POST", {
          path: sibling,
          name: "Duplicate",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call("/workspaces", "POST", {
          path: join(primary, "nested"),
          name: "Inside primary",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call("/workspaces", "POST", {
          path: join(sibling, "child"),
          name: "Inside sibling",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call("/workspaces", "POST", {
          path: dataRoot,
          name: "Contains primary",
        })
      ).status,
    ).toBe(400);
    await mkdir(join(dataRoot, "state", "nested"), { recursive: true });
    for (const protectedPath of [
      join(dataRoot, "state"),
      join(dataRoot, "state", "nested"),
      join(dataRoot, "history"),
    ])
      expect(
        (
          await call("/workspaces", "POST", {
            path: protectedPath,
            name: "Protected",
          })
        ).status,
      ).toBe(400);

    const outerCreated = await call("/workspaces", "POST", {
      path: outer,
      name: "Outer",
    });
    expect(outerCreated.status).toBe(201);
    expect(
      (
        await call("/workspaces", "POST", {
          path: inner,
          name: "Inner",
        })
      ).status,
    ).toBe(409);

    expect(
      (
        await call("/workspaces", "POST", {
          path: "/",
          name: "Filesystem root",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call("/workspaces", "POST", {
          path: linkRoot,
          name: "Symlink",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call("/workspaces", "POST", {
          path: "relative/path",
          name: "Relative",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call("/workspaces", "POST", {
          path: join(dataRoot, "missing"),
          name: "Missing",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call("/workspaces", "POST", {
          id: "__proto__",
          path: join(dataRoot, "sibling"),
          name: "Prototype id",
        })
      ).status,
    ).toBe(400);

    const listed = await call("/workspaces");
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "x-canonical", root: primary }),
        expect.objectContaining({
          id: "sibling",
          root: await realpath(sibling),
        }),
        expect.objectContaining({ id: "outer", root: await realpath(outer) }),
      ]),
    );

    const restarted = await startApp({
      AGENT_OS_PASSWORD: "correct horse",
      AGENT_OS_SECRET: "test-secret",
    });
    try {
      const persisted = await fetch(restarted.base + "/api/workspaces", {
        headers: { Cookie: cookie },
      });
      expect(persisted.status).toBe(200);
      expect(await persisted.json()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "sibling",
            root: await realpath(sibling),
          }),
          expect.objectContaining({ id: "outer", root: await realpath(outer) }),
        ]),
      );
    } finally {
      await restarted.close();
    }
  } finally {
    await app.close();
  }
});

test("separatesIndexAndRecoveryPolicies", () => {
  expect(policyExclusion(".obsidian/workspace.json", "index")).toBeTruthy();
  expect(policyExclusion(".obsidian/workspace.json", "recovery")).toBeNull();
  expect(policyExclusion("pkg/node_modules/dep/index.js", "recovery")).toBe(
    "Dependency or build cache",
  );
  expect(policyExclusion(".env", "recovery")).toBe(
    "Environment or tool secret",
  );
  expect(policyExclusion(".env.example", "recovery")).toBeNull();
  expect(policyExclusion(".git/config", "recovery")).toBe("Git metadata");
});

test("validatesPersistedRegistryProtectedRoots", async () => {
  await mkdir(join(dataRoot, "state"), { recursive: true });
  await mkdir(join(dataRoot, "history"), { recursive: true });
  const workspace = await loadWorkspace(dataRoot, { root: primary });
  for (const root of [
    join(dataRoot, "state"),
    join(dataRoot, "history"),
    dataRoot,
  ]) {
    await writeFile(
      join(dataRoot, "state", "workspaces.json"),
      JSON.stringify({
        version: 1,
        workspaces: [
          {
            id: "persisted-bad",
            name: "Persisted bad",
            root,
            excludes: [],
            dailyPattern: "Daily/YYYY-MM-DD.md",
          },
        ],
      }),
    );
    const registry = new WorkspaceRegistry(dataRoot);
    await expect(registry.init(workspace)).rejects.toMatchObject({
      status: 400,
    });
  }
});

test("boundedFilePagesContinueWithoutSilentOmissions", async () => {
  await mkdir(join(primary, "A", "nested"), { recursive: true });
  await mkdir(join(primary, "B"), { recursive: true });
  const paths = [
    "A/one.txt",
    "A/nested/two.txt",
    "A/nested/three.txt",
    "B/four.txt",
    "B/five.txt",
    "root.txt",
    "z-last.txt",
  ];
  for (const path of paths)
    await writeFile(join(primary, path), `content for ${path}\n`);

  const files = new WorkspaceFiles(await registry());
  const seen: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page = await files.page("x-canonical", {
      cursor: cursor ?? undefined,
      limit: 3,
    });
    pages++;
    seen.push(...page.files.map((file) => file.path));
    cursor = page.nextCursor;
    expect(page.files.length).toBeLessThanOrEqual(3);
  } while (cursor && pages < 10);

  expect(pages).toBeGreaterThan(1);
  expect([...seen].sort((a, b) => a.localeCompare(b))).toEqual(
    [...paths].sort((a, b) => a.localeCompare(b)),
  );
  expect(new Set(seen).size).toBe(seen.length);
  expect(await files.list("x-canonical")).toEqual(
    expect.arrayContaining(
      paths.map((path) => expect.objectContaining({ path })),
    ),
  );

  await expect(
    files.page("x-canonical", { cursor: "not-a-cursor" }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(files.page("x-canonical", { limit: 0 })).rejects.toMatchObject({
    status: 400,
  });
  await expect(files.page("x-canonical", { limit: 501 })).rejects.toMatchObject(
    { status: 400 },
  );

  const before = await files.page("x-canonical", { limit: 1 });
  const target = before.files[0].path;
  await writeFile(join(primary, target), "changed bytes\n");
  const after = await files.page("x-canonical", { limit: 1 });
  expect(after.files[0].revision).not.toBe(before.files[0].revision);
});

test("paginatesBeyondFiveThousandTraversalEntries", async () => {
  const total = 9000;
  for (let start = 0; start < total; start += 200)
    await Promise.all(
      Array.from({ length: Math.min(200, total - start) }, (_, offset) =>
        writeFile(
          join(primary, `file-${String(start + offset).padStart(5, "0")}.txt`),
          "",
        ),
      ),
    );
  const files = new WorkspaceFiles(await registry());
  const seen: string[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  let pages = 0;
  do {
    if (cursor) {
      expect(cursors.has(cursor)).toBe(false);
      cursors.add(cursor);
    }
    const page = await files.page("x-canonical", {
      cursor: cursor ?? undefined,
      limit: 500,
    });
    pages++;
    if (pages <= 10) expect(page.files.length).toBeGreaterThan(0);
    seen.push(...page.files.map((file) => file.path));
    cursor = page.nextCursor;
    if (pages > 25) throw new Error("pagination did not terminate");
  } while (cursor);

  expect(pages).toBeGreaterThan(10);
  expect(seen).toHaveLength(total);
  expect(new Set(seen).size).toBe(total);
}, 30_000);

test("directoryHeavySmallListDoesNotClaimOverflow", async () => {
  for (let start = 0; start < 6000; start += 200)
    await Promise.all(
      Array.from({ length: Math.min(200, 6000 - start) }, (_, offset) =>
        mkdir(join(primary, `d-${String(start + offset).padStart(4, "0")}`)),
      ),
    );
  const nested = join(primary, "z-files");
  await mkdir(nested);
  const expected = Array.from({ length: 200 }, (_, index) => `z-${index}.txt`);
  await Promise.all(expected.map((name) => writeFile(join(nested, name), "x")));

  const files = new WorkspaceFiles(await registry());
  const listed = await files.list("x-canonical");
  expect(listed).toHaveLength(200);

  const all: string[] = [];
  let cursor: string | null = null;
  do {
    const page = await files.page("x-canonical", {
      cursor: cursor ?? undefined,
      limit: 500,
    });
    all.push(...page.files.map((file) => file.path));
    cursor = page.nextCursor;
  } while (cursor);
  expect(all.sort()).toEqual(expected.map((name) => `z-files/${name}`).sort());
}, 30_000);

test("serverCursorAcceptsLegalNamesAndRejectsEscapes", async () => {
  await writeFile(join(primary, "10:30-notes.md"), "time");
  await writeFile(join(primary, "constructor"), "prototype-like name");
  await writeFile(join(primary, "plain.txt"), "plain");
  const outside = join(dataRoot, "outside");
  await mkdir(outside);
  await writeFile(join(outside, "secret.txt"), "outside");
  await symlink(outside, join(primary, "0link"));

  const files = new WorkspaceFiles(await registry());
  const page1 = await files.page("x-canonical", { limit: 1 });
  expect(page1.files[0].path).toBe("10:30-notes.md");
  expect(page1.nextCursor).toBeTruthy();

  const page2 = await files.page("x-canonical", {
    cursor: page1.nextCursor!,
    limit: 1,
  });
  expect(page2.files[0].path).toBe("constructor");
  const page3 = await files.page("x-canonical", {
    cursor: page2.nextCursor!,
    limit: 1,
  });
  expect(page3.files[0].path).toBe("plain.txt");

  const cursor = (stack: unknown[]) =>
    Buffer.from(JSON.stringify({ v: 2, stack })).toString("base64url");
  for (const bad of [
    [{ dir: "/absolute", after: "" }],
    [{ dir: "", after: "../escape" }],
    [
      { dir: "", after: "" },
      { dir: "../outside", after: "" },
    ],
    [
      { dir: "", after: "" },
      { dir: "0link", after: "" },
    ],
  ])
    await expect(
      files.page("x-canonical", { cursor: cursor(bad), limit: 1 }),
    ).rejects.toMatchObject({ status: 400 });
});

test("listRejectsDeferredRevisionsExplicitly", async () => {
  const bytes = Buffer.alloc(5 * 1024 * 1024, 0x41);
  await writeFile(join(primary, "large.bin"), bytes);
  const files = new WorkspaceFiles(await registry());

  const page = await files.page("x-canonical", { limit: 1 });
  expect(page.warnings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        path: "large.bin",
        reason: "revision-deferred",
      }),
    ]),
  );
  expect(page.files[0].revision).not.toBe(
    createHash("sha256").update(bytes).digest("hex"),
  );

  const read = await files.read("x-canonical", "large.bin");
  expect(read.file.revision).toBe(
    createHash("sha256").update(bytes).digest("hex"),
  );
  await expect(files.list("x-canonical")).rejects.toMatchObject({
    status: 413,
  });
});

test("listRejectsOverflow", async () => {
  await Promise.all(
    Array.from({ length: WORKSPACE_FILE_LIST_MAX }, (_, index) =>
      writeFile(
        join(primary, `file-${String(index).padStart(4, "0")}.txt`),
        "",
      ),
    ),
  );
  const files = new WorkspaceFiles(await registry());
  expect(await files.list("x-canonical")).toHaveLength(WORKSPACE_FILE_LIST_MAX);
  await writeFile(join(primary, "zz-overflow.txt"), "");
  await expect(files.list("x-canonical")).rejects.toMatchObject({
    status: 413,
  });
});

test("boundedListReportsUnreadableEntries", async () => {
  await writeFile(join(primary, "good.txt"), "good\n");
  const unreadable = join(primary, "zz-unreadable.txt");
  await writeFile(unreadable, "secret-ish\n");
  await chmod(unreadable, 0o000);
  try {
    const files = new WorkspaceFiles(await registry());
    const page = await files.page("x-canonical", { limit: 10 });
    expect(page.files.map((file) => file.path)).toEqual(["good.txt"]);
    expect(page.warnings).toEqual([
      { path: "zz-unreadable.txt", reason: "unreadable" },
    ]);
    await expect(files.list("x-canonical")).rejects.toMatchObject({
      status: 422,
    });
  } finally {
    await chmod(unreadable, 0o600);
  }
});

test("readsBinaryWithoutUtf8Conversion", async () => {
  const bytes = Buffer.from([0x00, 0xff, 0xfe, 0x80, 0x0d, 0x0a, 0x41]);
  const text = Buffer.from("line one\r\nline two\r\n", "utf8");
  await mkdir(join(primary, "Assets"));
  await writeFile(join(primary, "Assets", "blob.bin"), bytes);
  await writeFile(join(primary, "Assets", "exact.txt"), text);

  const files = new WorkspaceFiles(await registry());
  const binary = await files.read("x-canonical", "Assets/blob.bin");
  expect(binary.file).toMatchObject({
    path: "Assets/blob.bin",
    kind: "binary",
    size: bytes.length,
    mediaType: "application/octet-stream",
    revision: createHash("sha256").update(bytes).digest("hex"),
  });
  expect(binary.bytes.equals(bytes)).toBe(true);
  expect(binary.bytes.toString("utf8")).toContain("\uFFFD");

  const exact = await files.read("x-canonical", "Assets/exact.txt");
  expect(exact.file).toMatchObject({
    path: "Assets/exact.txt",
    kind: "text",
    size: text.length,
    mediaType: "text/plain",
  });
  expect(exact.bytes.equals(text)).toBe(true);

  const listed = await files.list("x-canonical");
  expect(listed).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ path: "Assets/blob.bin", kind: "binary" }),
      expect.objectContaining({ path: "Assets/exact.txt", kind: "text" }),
    ]),
  );

  const app = await startApp();
  try {
    const response = await fetch(
      app.base +
        "/api/workspaces/x-canonical/file?path=" +
        encodeURIComponent("Assets/blob.bin"),
    );
    expect(response.status).toBe(200);
    const received = Buffer.from(await response.arrayBuffer());
    expect(received.equals(bytes)).toBe(true);
    expect(response.headers.get("x-agent-os-file-kind")).toBe("binary");
    expect(response.headers.get("x-agent-os-file-revision")).toBe(
      createHash("sha256").update(bytes).digest("hex"),
    );

    const first = await fetch(
      app.base + "/api/workspaces/x-canonical/files/page?limit=1",
    );
    expect(first.status).toBe(200);
    const firstPage = await first.json();
    expect(firstPage.files).toHaveLength(1);
    expect(firstPage.nextCursor).toBeTruthy();
    const second = await fetch(
      app.base +
        "/api/workspaces/x-canonical/files/page?limit=1&cursor=" +
        encodeURIComponent(firstPage.nextCursor),
    );
    expect(second.status).toBe(200);
    const secondPage = await second.json();
    expect(secondPage.files).toHaveLength(1);
    expect(
      new Set([firstPage.files[0].path, secondPage.files[0].path]).size,
    ).toBe(2);
    expect(
      (await fetch(app.base + "/api/workspaces/x-canonical/files/page?limit=0"))
        .status,
    ).toBe(400);
  } finally {
    await app.close();
  }
});

test("servesActiveFormatsAsDownloads", async () => {
  const html = "<!doctype html><script>alert('x')</script>";
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
  const text = "plain text\r\n";
  await writeFile(join(primary, "page.html"), html);
  await writeFile(join(primary, "shape.svg"), svg);
  await writeFile(join(primary, "note.txt"), text);

  const app = await startApp();
  try {
    for (const [path, body] of [
      ["page.html", html],
      ["shape.svg", svg],
    ] as const) {
      const response = await fetch(
        app.base +
          "/api/workspaces/x-canonical/file?path=" +
          encodeURIComponent(path),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(
        "application/octet-stream",
      );
      expect(response.headers.get("content-disposition")).toMatch(
        /^attachment/,
      );
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("content-security-policy")).toContain(
        "sandbox",
      );
      expect(await response.text()).toBe(body);
    }

    const plain = await fetch(
      app.base +
        "/api/workspaces/x-canonical/file?path=" +
        encodeURIComponent("note.txt"),
    );
    expect(plain.status).toBe(200);
    expect(plain.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(plain.headers.get("content-disposition")).toMatch(/^inline/);
    expect(await plain.text()).toBe(text);
  } finally {
    await app.close();
  }
});

test("host directory policy allows configured roots and rejects aliases and siblings", async () => {
  const storage = join(dataRoot, "storage");
  const allowed = join(dataRoot, "shared");
  const child = join(allowed, "child");
  await mkdir(storage);
  await mkdir(child, { recursive: true });
  const registry = new WorkspaceRegistry(storage, { allowedRoots: [allowed] });
  expect(await registry.hostDirectory(allowed, "Folder")).toBe(allowed);
  expect(await registry.hostDirectory(child, "Folder")).toBe(child);
  await symlink(primary, join(allowed, "alias"));
  await expect(
    registry.hostDirectory(join(allowed, "alias"), "Folder"),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    registry.hostDirectory(allowed + "-other", "Folder"),
  ).rejects.toMatchObject({ status: 403 });
  expect(() => new WorkspaceRegistry(storage, { allowedRoots: ["/"] })).toThrow(
    /non-root/,
  );
});
