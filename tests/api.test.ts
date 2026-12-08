import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "./policy-fixture";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../server/app.js";
let root: string, server: Server, base: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-"));
  seedReviewedPolicySync(root);
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(async () => {
  await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  await rm(root, { recursive: true, force: true });
});
async function api(path: string, method = "GET", body?: unknown) {
  const res = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}
test("creates Markdown, reads exact content, updates with revision and rejects stale writes", async () => {
  expect((await api("/files")).data).toEqual([]);
  const created = await api("/files", "POST", {
    path: "Notes/hello.md",
    content: "# Hello\n\nUnchanged frontmatter & [[links]]",
  });
  expect(created.status).toBe(201);
  expect(created.data.revision).toBeTruthy();
  expect((await api("/file?path=Notes%2Fhello.md")).data.content).toBe(
    created.data.content,
  );
  const updated = await api("/file", "PUT", {
    path: "Notes/hello.md",
    revision: created.data.revision,
    content: "# Updated",
  });
  expect(updated.status).toBe(200);
  expect(updated.data.revision).not.toBe(created.data.revision);
  expect(
    (
      await api("/file", "PUT", {
        path: "Notes/hello.md",
        revision: created.data.revision,
        content: "stale",
      })
    ).status,
  ).toBe(409);
  expect((await api("/files")).data).toEqual([
    { path: "Notes", kind: "folder" },
    { path: "Notes/hello.md", kind: "file" },
  ]);
});
test("projects persist linked metadata across application reloads with revision protection", async () => {
  const task = (
    await api("/tasks", "POST", { title: "Project task", brief: "Review" })
  ).data;
  await api("/files", "POST", {
    path: "Notes/project.md",
    content: "# Context",
  });
  expect((await api("/projects")).data).toEqual([]);
  const input = {
    title: "Ship Projects",
    outcome: "A working project workspace",
    status: "active",
    taskIds: [task.id],
    notePaths: ["Notes/project.md"],
  };
  const created = await api("/projects", "POST", input);
  expect(created.status).toBe(201);
  expect(created.data).toMatchObject({ ...input, revision: 1 });
  const updated = await api("/projects/" + created.data.id, "PUT", {
    ...input,
    title: "Projects shipped",
    status: "completed",
    revision: 1,
  });
  expect(updated.status).toBe(200);
  expect(updated.data.revision).toBe(2);
  expect(
    (
      await api("/projects/" + created.data.id, "PUT", {
        ...input,
        revision: 1,
      })
    ).status,
  ).toBe(409);
  seedReviewedPolicySync(root);
  const second = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => second.once("listening", r));
  try {
    const res = await fetch(
      `http://127.0.0.1:${(second.address() as { port: number }).port}/api/projects`,
    );
    expect(await res.json()).toEqual([updated.data]);
  } finally {
    await new Promise<void>((r) => second.close(() => r()));
  }
  expect((await api("/tasks")).data).toEqual([task]);
  expect((await api("/file?path=Notes/project.md")).data.content).toBe(
    "# Context",
  );
});
test("projects reject invalid status, duplicate links and completion without an outcome, and deletion leaves references intact", async () => {
  const task = (await api("/tasks", "POST", { title: "Kept task", brief: "b" }))
    .data;
  const created = await api("/projects", "POST", {
    title: "Guard rails",
    status: "planned",
    taskIds: [task.id, task.id],
    notePaths: [],
  });
  expect(created.status).toBe(201);
  expect(created.data.taskIds).toEqual([task.id]);
  expect(
    (
      await api("/projects/" + created.data.id, "PUT", {
        status: "shipped",
        revision: 1,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await api("/projects/" + created.data.id, "PUT", {
        status: "completed",
        revision: 1,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await api("/projects/" + created.data.id, "PUT", {
        title: "  ",
        revision: 1,
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await api("/projects", "POST", {
        title: "Bad",
        status: "active",
        taskIds: [3],
      })
    ).status,
  ).toBe(400);
  const completed = await api("/projects/" + created.data.id, "PUT", {
    status: "completed",
    outcome: "Reviewed manually",
    revision: 1,
  });
  expect(completed.data.revision).toBe(2);
  expect(completed.data.createdAt).toBeTruthy();
  expect(completed.data.updatedAt).toBeTruthy();
  expect((await api("/projects/" + created.data.id, "DELETE")).status).toBe(
    400,
  );
  const archived = await api(
    "/projects/" + created.data.id + "/archive",
    "POST",
    {
      revision: 2,
    },
  );
  expect(archived.status).toBe(200);
  expect(archived.data.archivedAt).toBeTruthy();
  expect(archived.data.revision).toBe(3);
  const deleted = await api("/projects/" + created.data.id, "DELETE");
  expect(deleted.status).toBe(200);
  expect((await api("/projects")).data).toEqual([]);
  expect((await api("/projects/" + created.data.id, "DELETE")).status).toBe(
    404,
  );
  expect((await api("/tasks")).data).toEqual([task]);
});
test("project task and note creation link atomically and archive is reversible", async () => {
  const project = (
    await api("/projects", "POST", {
      title: "Working project",
      outcome: "Ship the slice",
      status: "active",
    })
  ).data;
  const taskResult = await api("/projects/" + project.id + "/tasks", "POST", {
    title: "From the project",
    revision: 1,
  });
  expect(taskResult.status).toBe(201);
  expect(taskResult.data.task.status).toBe("inbox");
  expect(taskResult.data.project.taskIds).toEqual([taskResult.data.task.id]);
  expect(taskResult.data.project.revision).toBe(2);
  const noteResult = await api("/projects/" + project.id + "/notes", "POST", {
    path: "Projects/brief.md",
    revision: 2,
  });
  expect(noteResult.status).toBe(201);
  expect(noteResult.data.note.content).toBe("");
  expect(noteResult.data.project.notePaths).toEqual(["Projects/brief.md"]);
  expect(noteResult.data.project.revision).toBe(3);
  expect(
    (
      await api("/projects/" + project.id + "/tasks", "POST", {
        title: "Stale add",
        revision: 1,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await api("/projects/" + project.id + "/notes", "POST", {
        path: "bad.txt",
        revision: 3,
      })
    ).status,
  ).toBe(400);
  const archived = await api("/projects/" + project.id + "/archive", "POST", {
    revision: 3,
  });
  expect(archived.data.archivedAt).toBeTruthy();
  const restored = await api("/projects/" + project.id + "/restore", "POST", {
    revision: archived.data.revision,
  });
  expect(restored.data.archivedAt).toBeNull();
  expect(
    (await api("/projects/" + project.id + "/archive", "POST", { revision: 3 }))
      .status,
  ).toBe(409);
  expect((await api("/file?path=Projects%2Fbrief.md")).data.content).toBe("");
  expect(
    (await api("/tasks")).data.map((t: { title: string }) => t.title),
  ).toEqual(["From the project"]);
});
test("folder creation, rename, trash and restore preserve content and reject collisions", async () => {
  expect((await api("/folders", "POST", { path: "Empty" })).status).toBe(201);
  const note = (await api("/files", "POST", { path: "a.md", content: "keep" }))
    .data;
  const renamed = await api("/rename", "POST", {
    path: "a.md",
    to: "Empty/b.md",
    revision: note.revision,
  });
  expect(renamed.status).toBe(200);
  expect((await api("/file?path=a.md")).status).toBe(404);
  const trashed = await api("/trash", "POST", {
    path: "Empty/b.md",
    revision: renamed.data.revision,
  });
  expect(trashed.status).toBe(201);
  expect((await api("/trash")).data[0].id).toBe(trashed.data.id);
  await api("/files", "POST", { path: "Empty/b.md", content: "collision" });
  expect((await api("/restore", "POST", { id: trashed.data.id })).status).toBe(
    409,
  );
  const restored = await api("/restore", "POST", {
    id: trashed.data.id,
    to: "restored.md",
  });
  expect(restored.status).toBe(200);
  expect(restored.data.content).toBe("keep");
  expect((await api("/trash")).data).toEqual([]);
});
test("task readiness gates, outcomes, revisions and simulated Work persist", async () => {
  expect((await api("/tasks")).data).toEqual([]);
  const task = (
    await api("/tasks", "POST", { title: "Review starter", brief: "" })
  ).data;
  expect(task.status).toBe("inbox");
  expect(
    (
      await api("/tasks/" + task.id, "PATCH", {
        revision: task.revision,
        status: "ready",
      })
    ).status,
  ).toBe(400);
  const ready = (
    await api("/tasks/" + task.id, "PATCH", {
      revision: task.revision,
      status: "ready",
      brief: "Review editable X and document findings",
    })
  ).data;
  expect(ready.status).toBe("ready");
  expect(
    (
      await api("/tasks/" + task.id, "PATCH", {
        revision: task.revision,
        status: "doing",
      })
    ).status,
  ).toBe(409);
  const doing = (
    await api("/tasks/" + task.id, "PATCH", {
      revision: ready.revision,
      status: "doing",
    })
  ).data;
  expect(
    (
      await api("/tasks/" + task.id, "PATCH", {
        revision: doing.revision,
        status: "done",
      })
    ).status,
  ).toBe(400);
  const work = await api("/tasks/" + task.id + "/simulate", "POST", {
    revision: doing.revision,
  });
  expect(work.status).toBe(200);
  expect(work.data.simulated).toBe(true);
  expect(work.data.brief).toBe(ready.brief);
  const done = await api("/tasks/" + task.id, "PATCH", {
    revision: doing.revision,
    status: "done",
    outcome: "Verified X lifecycle with integration tests",
  });
  expect(done.data.status).toBe("done");
  expect((await api("/tasks")).data[0].outcome).toBe(done.data.outcome);
  // Fresh application instance reads the same durable JSON, not module memory.
  seedReviewedPolicySync(root);
  const second = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => second.once("listening", r));
  try {
    const res = await fetch(
      `http://127.0.0.1:${(second.address() as { port: number }).port}/api/tasks`,
    );
    expect((await res.json())[0].status).toBe("done");
  } finally {
    await new Promise<void>((r) => second.close(() => r()));
  }
});
test("rejects traversal, symlink reads/writes and unsafe requests without escaping sandbox", async () => {
  const { mkdir, writeFile, symlink, readFile } =
    await import("node:fs/promises");
  for (const path of [
    "../escape.md",
    "/absolute.md",
    "a/../../escape.md",
    "a\\escape.md",
    ".hidden/a.md",
    "plain.txt",
    "a//b.md",
  ])
    expect((await api("/files", "POST", { path, content: "bad" })).status).toBe(
      400,
    );
  await mkdir(join(root, "outside"));
  await writeFile(join(root, "outside", "secret.md"), "outside");
  await symlink(join(root, "outside"), join(root, "workspace", "linked"));
  await symlink(
    join(root, "outside", "secret.md"),
    join(root, "workspace", "alias.md"),
  );
  expect((await api("/file?path=linked/secret.md")).status).toBe(400);
  expect((await api("/file?path=alias.md")).status).toBe(400);
  expect(
    (await api("/files", "POST", { path: "linked/new.md", content: "bad" }))
      .status,
  ).toBe(400);
  expect((await api("/files")).data).toEqual([]);
  expect(await readFile(join(root, "outside", "secret.md"), "utf8")).toBe(
    "outside",
  );
  const res = await fetch(base + "/api/files", {
    method: "POST",
    headers: {
      Origin: "https://evil.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ path: "bad.md", content: "" }),
  });
  expect(res.status).toBe(403);
  const { request } = await import("node:http");
  const badHost = await new Promise<number>((resolve) => {
    const req = request(
      base + "/api/files",
      { headers: { Host: "evil.example" } },
      (res) => {
        res.resume();
        resolve(res.statusCode!);
      },
    );
    req.end();
  });
  expect(badHost).toBe(403);
  const noJson = await fetch(base + "/api/files", {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: "{}",
  });
  expect(noJson.status).toBe(415);
});
test("concurrent stale updates produce exactly one success and one conflict", async () => {
  const note = (
    await api("/files", "POST", { path: "race.md", content: "initial" })
  ).data;
  const responses = await Promise.all(
    ["first", "second"].map((content) =>
      api("/file", "PUT", {
        path: note.path,
        revision: note.revision,
        content,
      }),
    ),
  );
  expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
});
test("malformed payloads are client errors and a swapped workspace symlink is refused", async () => {
  const empty = await fetch(base + "/api/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  expect(empty.status).toBe(400);
  const oversize = await fetch(base + "/api/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: "big.md", content: "x".repeat(1024 * 1024) }),
  });
  expect(oversize.status).toBe(413);
  // Wait for init, then replace workspace root to ensure operations recheck it.
  await api("/files");
  const { rename, symlink, mkdir } = await import("node:fs/promises");
  await rename(join(root, "workspace"), join(root, "old"));
  await mkdir(join(root, "outside"));
  await symlink(join(root, "outside"), join(root, "workspace"));
  expect(
    (await api("/files", "POST", { path: "escape.md", content: "bad" })).status,
  ).toBe(400);
  expect((await api("/files")).status).toBe(400);
});
