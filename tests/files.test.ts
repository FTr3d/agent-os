import { afterEach, beforeEach, expect, test } from "vitest";
import { createHash } from "node:crypto";
import type { Server } from "node:http";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { createApp } from "../server/app.js";
import { Store } from "../server/store.js";
import { loadWorkspace } from "../server/workspace.js";
import { WorkspaceFiles, WorkspaceRegistry } from "../server/files.js";

// Fixtures live in the agent scratch area, never the real workspace or system temp.
const SCRATCH =
  process.env.AGENT_OS_SCRATCH_DIR ?? "/workspace/hermes/cache/scratch";
let dataRoot: string;
let primary: string;

beforeEach(async () => {
  await mkdir(SCRATCH, { recursive: true });
  dataRoot = await mkdtemp(join(SCRATCH, "agent-os-files-"));
  primary = join(dataRoot, "workspace");
  await mkdir(primary, { recursive: true });
});

afterEach(async () => {
  await rm(dataRoot, { recursive: true, force: true });
});

async function registry() {
  const workspace = await loadWorkspace(dataRoot, { root: primary });
  const workspaces = new WorkspaceRegistry(dataRoot);
  await workspaces.init(workspace);
  return workspaces;
}

async function startApp(env: Record<string, string> = {}) {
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

  const files = new WorkspaceFiles(await registry());
  const listed = (await files.list("x-canonical")).map((file) => file.path);

  expect(listed).toContain(".env.example");
  expect(listed).toContain(".gitignore");
  expect(listed).toContain(".hidden/notes.md");
  expect(listed).not.toContain(".env");
  expect(listed).not.toContain(".env.local");
  expect(listed).not.toContain("id_rsa");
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
  expect(binary.bytes.toString("utf8")).not.toBe(
    bytes.toString("utf8").replace(/\uFFFD/g, ""),
  );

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
