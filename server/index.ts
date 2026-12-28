import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { WebSocketServer, type WebSocket } from "ws";
import { config, tokenIsTemporary } from "./config.js";
import { checkToken, requireAuth } from "./auth.js";
import { audit, readAudit } from "./audit.js";
import { isInstalled, listAgents } from "./agents.js";
import { listProjects } from "./projects.js";
import { createSession, getSession, injectPassword, killAll, killSession, listSessions, startReaper, touchSession } from "./sessions.js";
import { listWidgets, providerUsage, widgetData } from "./plugins.js";
import { fetchPage } from "./browser.js";
import { listFiles, readFile, readTree, saveFile, createItem, moveItem, deleteItem } from "./files.js";
import { createHost, deleteHost, listHosts, probeHost, updateHost } from "./hosts.js";
import { requestJson, requestJsonError } from "./request-body.js";

const app = express();
app.disable("x-powered-by");

// Заголовки безопасности на всё, что отдаёт панель.
// CSP без inline-скриптов: сборка Vite подключает только внешние файлы.
// style-src с 'unsafe-inline' нужен xterm: он расставляет инлайн-стили на элементах.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

app.use((_req, res, next) => {
  res.setHeader("Content-Security-Policy", CSP);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  next();
});

app.use(requestJson);
app.use(requestJsonError);

// ---------- API (всё под токеном) ----------
const api = express.Router();
api.use(requireAuth);
// Record API requests without bodies or query strings (which could contain secrets).
api.use((req, res, next) => {
  audit("api.request", { actor: res.locals.actor, method: req.method, path: req.path });
  next();
});

api.get("/ping", (_req, res) => res.json({ ok: true }));
api.get("/meta", (_req, res) =>
  res.json({
    root: config.projectsRoot,
    ssh: isInstalled("ssh"),
    hostname: process.env.HOSTNAME ?? "",
    version: process.env.npm_package_version ?? "",
  }),
);
api.get("/agents", (_req, res) => res.json(listAgents()));
api.get("/projects", (_req, res) => res.json({ root: config.projectsRoot, projects: listProjects() }));
api.get("/sessions", (_req, res) => res.json(listSessions()));
api.post("/sessions", (req, res) => {
  try {
    const { agentId, project, cols, rows, hostId, remoteDir } = req.body ?? {};
    const s = createSession({ agentId, project, cols, rows, hostId, remoteDir });
    audit("session.create", { actor: res.locals.actor, id: s.id, agentId: s.agentId, hostId: s.hostId, cwd: s.cwd });
    res.json({ id: s.id, title: s.title });
  } catch (err) {
    audit("session.create.fail", { actor: res.locals.actor, error: (err as Error).message });
    res.status(400).json({ error: (err as Error).message });
  }
});
api.delete("/sessions/:id", (req, res) => {
  const ok = killSession(req.params.id);
  audit("session.kill", { actor: res.locals.actor, id: req.params.id, ok });
  res.json({ ok });
});
// Подстановка сохранённого пароля ssh — только по явному нажатию в терминале.
api.post("/sessions/:id/password", (req, res) => {
  const result = injectPassword(req.params.id);
  if (!result.ok) {
    audit("session.password.inject.fail", { actor: res.locals.actor, id: req.params.id });
    res.status(400).json({ error: result.reason ?? "Не удалось подставить пароль" });
    return;
  }
  res.json({ ok: true });
});

// ---------- Каталог машин ----------
// Пароль никогда не возвращается: наружу уходит только hasPassword.
api.get("/hosts", (_req, res) => {
  try {
    res.json(listHosts());
  } catch (err) {
    // Битый файл каталога: показываем причину и ничего не перезаписываем.
    audit("host.list.fail", { actor: res.locals.actor });
    res.status(500).json({ error: (err as Error).message });
  }
});
api.post("/hosts", (req, res) => {
  try {
    res.json(createHost(req.body ?? {}));
  } catch (err) {
    audit("host.create.fail", { actor: res.locals.actor });
    res.status(400).json({ error: (err as Error).message });
  }
});
api.put("/hosts/:id", (req, res) => {
  try {
    res.json(updateHost(req.params.id, req.body ?? {}));
  } catch (err) {
    audit("host.update.fail", { actor: res.locals.actor, id: req.params.id });
    res.status(400).json({ error: (err as Error).message });
  }
});
api.delete("/hosts/:id", (req, res) => {
  const ok = deleteHost(req.params.id);
  audit("host.delete", { actor: res.locals.actor, id: req.params.id, ok });
  res.json({ ok });
});
api.post("/hosts/:id/probe", async (req, res) => {
  const result = await probeHost(req.params.id);
  audit("host.probe", { actor: res.locals.actor, id: req.params.id, reachable: result.reachable });
  res.json(result);
});

// Файлы ограничены PROJECTS_ROOT. Ссылки не переходятся; ошибки не раскрывают системные пути.
function fileAction(action: string, handler: (body: any) => unknown) {
  return (req: express.Request, res: express.Response) => {
    try {
      const result = handler(req.method === "GET" ? req.query : req.body ?? {});
      if (req.method !== "GET") audit(`file.${action}`, { actor: res.locals.actor, path: req.body?.path, destination: req.body?.destination });
      res.json(result);
    } catch (err) {
      if (req.method !== "GET") audit(`file.${action}.fail`, { actor: res.locals.actor });
      res.status(400).json({ error: (err as Error).message.replaceAll(config.projectsRoot, "PROJECTS_ROOT") });
    }
  };
}
api.get("/files", fileAction("list", (p) => listFiles(p.path ?? "")));
// Всё дерево папки одним ответом: холсту проекта иначе нужен запрос на каждую папку.
api.get("/tree", fileAction("tree", (p) => readTree(p.path ?? "", { depth: Number(p.depth), limit: Number(p.limit), meta: p.meta === "1" })));
api.get("/files/content", fileAction("read", (p) => readFile(p.path)));
api.put("/files/content", fileAction("save", (p) => saveFile(p.path, p.content, p.modified)));
api.post("/files", fileAction("create", (p) => createItem(p.path, p.kind)));
api.post("/files/move", fileAction("move", (p) => moveItem(p.path, p.destination)));
api.delete("/files", fileAction("delete", (p) => deleteItem(p.path)));
api.get("/usage", (_req, res) => res.json(providerUsage()));
api.post("/browser/fetch", async (req, res) => {
  try {
    const page = await fetchPage(req.body?.url);
    audit("browser.fetch", { actor: res.locals.actor, url: page.finalUrl, status: page.status });
    res.json(page);
  } catch (err) {
    audit("browser.fetch.fail", { actor: res.locals.actor });
    res.status(400).json({ error: (err as Error).message });
  }
});
api.get("/widgets", (_req, res) => res.json(listWidgets()));
api.get("/widgets/:id", (req, res) => {
  try {
    res.json(widgetData(req.params.id));
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});
api.get("/audit", (req, res) => res.json(readAudit(Number(req.query.limit ?? 100))));
app.use("/api", api);

// ---------- Фронтенд (в продакшене отдаём собранный dist/web) ----------
const here = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(here, "../web");
if (config.isProduction && fs.existsSync(webDir)) {
  app.use(express.static(webDir));
  app.get(/^(?!\/api|\/ws).*/, (_req, res) => res.sendFile(path.join(webDir, "index.html")));
}

// ---------- WebSocket для терминалов ----------
// Протокол: первым сообщением клиент шлёт {type:"auth", token, sessionId}.
// Дальше: {type:"input", data} и {type:"resize", cols, rows}. Сервер шлёт {type:"output", data} и {type:"exit", code}.
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

// Браузер присылает Origin при открытии WebSocket. Пускаем только свой источник:
// чужой сайт не сможет открыть сокет к панели, даже зная токен.
function originAllowed(origin: string, host: string | undefined): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (config.extraOrigins.includes(parsed.origin.toLowerCase())) return true;
  if (!host) return false;
  return parsed.host.toLowerCase() === host.toLowerCase();
}

wss.on("connection", (ws: WebSocket, req) => {
  const origin = req.headers.origin;
  if (origin && !originAllowed(origin, req.headers.host)) {
    audit("ws.origin.reject", { origin, host: req.headers.host ?? "" });
    ws.close(4003, "origin not allowed");
    return;
  }
  let authed = false;
  let actor: string | null = null;
  const authTimer = setTimeout(() => !authed && ws.close(4001, "auth timeout"), 5000);

  ws.on("message", (raw) => {
    let msg: any;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (!authed) {
      actor = msg.type === "auth" ? checkToken(msg.token) : null;
      if (!actor) {
        audit("ws.auth.fail", { ip: req.socket.remoteAddress, actor: "unknown" });
        ws.close(4001, "unauthorized");
        return;
      }
      const session = getSession(msg.sessionId);
      if (!session) {
        ws.close(4004, "session not found");
        return;
      }
      authed = true;
      clearTimeout(authTimer);
      audit("ws.attach", { actor, sessionId: session.id });

      // Keep-alive: прокси и мобильные сети молча роняют простаивающие сокеты.
      // Пингуем каждые 30 с и закрываем соединение, если клиент не ответил дважды.
      let alive = true;
      const pingTimer = setInterval(() => {
        if (!alive) {
          ws.terminate();
          return;
        }
        alive = false;
        try {
          ws.ping();
        } catch {
          /* сокет уже закрыт */
        }
      }, 30_000);
      ws.on("pong", () => {
        alive = true;
      });

      if (session.scrollback) ws.send(JSON.stringify({ type: "output", data: session.scrollback }));
      if (session.exited) ws.send(JSON.stringify({ type: "exit", code: session.exitCode }));

      const onData = (data: string) => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ type: "output", data }));
      const onExit = (code: number) => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ type: "exit", code }));
      session.listeners.add(onData);
      session.exitListeners.add(onExit);
      ws.on("close", () => {
        clearInterval(pingTimer);
        session.listeners.delete(onData);
        session.exitListeners.delete(onExit);
      });
      (ws as any).session = session;
      return;
    }

    const session = (ws as any).session as ReturnType<typeof getSession>;
    if (!session || session.exited) return;
    if (msg.type === "input" && typeof msg.data === "string") {
      touchSession(session.id);
      session.pty.write(msg.data);
    }
    if (msg.type === "resize" && Number.isInteger(msg.cols) && Number.isInteger(msg.rows)) {
      session.pty.resize(Math.max(10, msg.cols), Math.max(5, msg.rows));
    }
  });
});

server.listen(config.port, config.host, () => {
  console.log(`agent-panel: http://${config.host}:${config.port}`);
  if (tokenIsTemporary) {
    console.log("ВНИМАНИЕ: AGENT_PANEL_TOKEN не задан. Временный токен (до перезапуска):");
    console.log(`  ${config.tokens[0].value}`);
  }
  audit("server.start", { port: config.port, host: config.host });
  startReaper();
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    killAll();
    process.exit(0);
  });
}
