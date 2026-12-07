import express from "express";
import { Tasks } from "./tasks.js";
import { Projects } from "./projects.js";
import { Store, ApiError } from "./store.js";
import { loadWorkspace, dailyPath } from "./workspace.js";
import { Policy } from "./policy.js";
import { WriteGate } from "./gate.js";
import { Proposals } from "./proposals.js";
import { Ingestion } from "./ingest/service.js";
import { resolveSources, type SourcesConfig } from "./ingest/readers.js";
import type { SourceId, Verb } from "../shared/types.js";
import { SOURCE_IDS, VERBS } from "../shared/types.js";

export type AppOptions = {
  workspaceRoot?: string;
  sources?: Partial<SourcesConfig>;
  env?: NodeJS.ProcessEnv;
};

export function createApp(root: string, options: AppOptions = {}) {
  const app = express(),
    store = new Store(root, { workspaceRoot: options.workspaceRoot });
  const tasks = new Tasks(store),
    projects = new Projects(store, tasks);
  const ready = (async () => {
    await store.init();
    const workspace = await loadWorkspace(
      root,
      options.workspaceRoot ? { root: options.workspaceRoot } : {},
    );
    store.excludes = workspace.excludes;
    const policy = new Policy(store, workspace.id);
    const gate = new WriteGate(store, policy);
    const proposals = new Proposals(store, policy, gate, workspace);
    const sources: SourcesConfig = {
      ...resolveSources(options.env ?? process.env),
      ...options.sources,
    };
    const ingestion = new Ingestion(store, workspace, sources, proposals);
    return { workspace, policy, gate, proposals, ingestion };
  })();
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
    const { workspace, policy, proposals, ingestion } = await ready;
    if (req.path === "/workspace" && req.method === "GET") {
      res.json({
        ...workspace,
        dailyPath: dailyPath(workspace.dailyPattern),
      });
      return;
    }
    if (req.path === "/search" && req.method === "GET") {
      res.json(await store.search(String(req.query.q ?? "")));
      return;
    }
    if (req.path === "/daily" && req.method === "POST") {
      res.status(201).json(await store.daily(workspace.dailyPattern));
      return;
    }
    if (req.path === "/sources" && req.method === "GET") {
      res.json(await ingestion.status());
      return;
    }
    if (req.path === "/sync" && req.method === "POST") {
      const requested = req.body.source as SourceId | "all" | undefined;
      if (requested === "all" || requested === undefined) {
        const results = [];
        for (const source of SOURCE_IDS) results.push(await ingestion.sync(source));
        res.json(results);
        return;
      }
      if (!SOURCE_IDS.includes(requested))
        throw new ApiError(400, "Unknown source");
      res.json(await ingestion.sync(requested));
      return;
    }
    if (req.path === "/sessions" && req.method === "GET") {
      const source = req.query.source as SourceId | undefined;
      if (source && !SOURCE_IDS.includes(source))
        throw new ApiError(400, "Unknown source");
      res.json(await ingestion.sessions(source));
      return;
    }
    const sessionRoute = /^\/sessions\/(.+)$/.exec(req.path);
    if (sessionRoute && req.method === "GET") {
      res.json(await ingestion.session(decodeURIComponent(sessionRoute[1])));
      return;
    }
    if (req.path === "/proposals" && req.method === "GET") {
      const status = req.query.status as string | undefined;
      res.json(
        await proposals.list(
          status === "pending" ||
            status === "applied" ||
            status === "rejected" ||
            status === "conflict"
            ? status
            : undefined,
        ),
      );
      return;
    }
    const proposalRoute = /^\/proposals\/([^/]+)\/(apply|reject|rebase)$/.exec(
      req.path,
    );
    if (proposalRoute && req.method === "POST") {
      const [, id, action] = proposalRoute;
      if (action === "reject") {
        res.json(await proposals.reject(id));
        return;
      }
      if (action === "rebase") {
        res.json(await proposals.rebase(id));
        return;
      }
      const result = await proposals.apply(id);
      if (result.outcome === "applied") {
        res.json(result);
        return;
      }
      res.status(result.outcome === "denied" ? 403 : 409).json({
        error: result.detail,
        code: result.outcome,
        proposal: result.proposal,
      });
      return;
    }
    if (req.path === "/grants" && req.method === "GET") {
      res.json(await policy.list());
      return;
    }
    if (req.path === "/grants" && req.method === "POST") {
      res.status(201).json(await policy.create(req.body));
      return;
    }
    const grantRoute = /^\/grants\/([^/]+)\/revoke$/.exec(req.path);
    if (grantRoute && req.method === "POST") {
      res.json(await policy.revoke(grantRoute[1]));
      return;
    }
    if (req.path === "/audit" && req.method === "GET") {
      res.json(await policy.auditLog(Number(req.query.limit) || 100));
      return;
    }
    if (req.path === "/permissions" && req.method === "GET") {
      const verb = String(req.query.verb ?? "") as Verb;
      if (!VERBS.includes(verb)) throw new ApiError(400, "Unknown verb");
      res.json(
        await policy.effective(
          String(req.query.principal ?? ""),
          String(req.query.path ?? ""),
          verb,
          { sessionId: req.query.sessionId ? String(req.query.sessionId) : null },
        ),
      );
      return;
    }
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
