import express from "express";
import { Tasks } from "./tasks.js";
import { Projects } from "./projects.js";
import { Store, ApiError } from "./store.js";
export function createApp(root: string) {
  const app = express(),
    store = new Store(root);
  const tasks = new Tasks(store),
    projects = new Projects(store, tasks);
  const ready = store.init();
  let queue = Promise.resolve();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const origin = req.get("origin");
    if (
      origin &&
      !/^http:\/\/(127\.0\.0\.1|localhost):(5173|3001)$/.test(origin)
    ) {
      res.status(403).json({ error: "Origin not allowed" });
      return;
    }
    next();
  });
  app.use((req, res, next) => {
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.get("host") ?? "")) {
      res.status(403).json({ error: "Loopback Host required" });
      return;
    }
    if (
      ["POST", "PUT", "PATCH"].includes(req.method) &&
      !req.is("application/json")
    ) {
      res.status(415).json({ error: "application/json required" });
      return;
    }
    next();
  });
  app.use(express.json({ limit: "1mb" }));
  app.use("/api", async (req, res, next) => {
    let release!: () => void;
    const previous = queue;
    queue = new Promise<void>((r) => {
      release = r;
    });
    await previous;
    try {
      await ready;
      await store.assertStorage();
      if (
        ["POST", "PUT", "PATCH"].includes(req.method) &&
        (!req.body || typeof req.body !== "object" || Array.isArray(req.body))
      )
        throw new ApiError(400, "JSON object required");
      await route(req, res);
    } catch (e) {
      next(e);
    } finally {
      release();
    }
  });
  async function route(req: express.Request, res: express.Response) {
    if (req.path === "/tasks" && req.method === "GET") {
      res.json(await tasks.list());
      return;
    }
    if (req.path === "/tasks" && req.method === "POST") {
      res.status(201).json(await tasks.create(req.body));
      return;
    }
    const taskRoute = /^\/tasks\/([^/]+)(\/simulate)?$/.exec(req.path);
    if (taskRoute && req.method === "PATCH" && !taskRoute[2]) {
      res.json(await tasks.update(taskRoute[1], req.body));
      return;
    }
    if (taskRoute && req.method === "POST" && taskRoute[2]) {
      res.json(await tasks.simulate(taskRoute[1], req.body.revision));
      return;
    }
    if (req.path === "/projects" && req.method === "GET") {
      res.json(await projects.list());
      return;
    }
    if (req.path === "/projects" && req.method === "POST") {
      res.status(201).json(await projects.create(req.body));
      return;
    }
    const projectRoute = /^\/projects\/([^/]+)$/.exec(req.path);
    if (projectRoute && req.method === "PUT") {
      res.json(await projects.update(projectRoute[1], req.body));
      return;
    }
    if (projectRoute && req.method === "DELETE") {
      res.json(await projects.remove(projectRoute[1]));
      return;
    }
    const projectAction =
      /^\/projects\/([^/]+)\/(tasks|notes|archive|restore)$/.exec(req.path);
    if (projectAction && req.method === "POST") {
      const [, id, action] = projectAction;
      if (action === "tasks") {
        res.status(201).json(await projects.addTask(id, req.body));
        return;
      }
      if (action === "notes") {
        res.status(201).json(await projects.addNote(id, req.body));
        return;
      }
      res.json(
        await projects.setArchived(id, action === "archive", req.body.revision),
      );
      return;
    }
    if (req.path === "/health" && req.method === "GET") {
      res.json({ status: "ok", mode: "local-only", hermes: "disconnected" });
      return;
    }
    if (req.path === "/folders" && req.method === "POST") {
      res.status(201).json(await store.folder(req.body.path));
      return;
    }
    if (req.path === "/rename" && req.method === "POST") {
      res.json(
        await store.rename(req.body.path, req.body.to, req.body.revision),
      );
      return;
    }
    if (req.path === "/trash" && req.method === "GET") {
      res.json(await store.json("trash", []));
      return;
    }
    if (req.path === "/trash" && req.method === "POST") {
      res.status(201).json(await store.trash(req.body.path, req.body.revision));
      return;
    }
    if (req.path === "/restore" && req.method === "POST") {
      res.json(await store.restore(req.body.id, req.body.to));
      return;
    }
    if (req.path === "/files" && req.method === "GET") {
      res.json(await store.list());
      return;
    }
    if (req.path === "/files" && req.method === "POST") {
      res.status(201).json(await store.create(req.body.path, req.body.content));
      return;
    }
    if (req.path === "/file" && req.method === "GET") {
      res.json(await store.read(req.query.path));
      return;
    }
    if (req.path === "/file" && req.method === "PUT") {
      res.json(
        await store.update(req.body.path, req.body.revision, req.body.content),
      );
      return;
    }
    res.status(404).json({ error: "Not found" });
  }
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const e = err as NodeJS.ErrnoException;
      const status =
        (err as { status?: number }).status === 413
          ? 413
          : err instanceof ApiError
            ? err.status
            : e.code === "ENOENT"
              ? 404
              : e.code === "EEXIST"
                ? 409
                : err instanceof SyntaxError
                  ? 400
                  : 500;
      res.status(status).json({
        error: status === 500 ? "Storage operation failed" : e.message,
      });
    },
  );
  return app;
}
