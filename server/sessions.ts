import crypto from "node:crypto";
import os from "node:os";
import * as pty from "node-pty";
import { AGENTS, resolveCommand } from "./agents.js";
import { resolveProjectDir } from "./projects.js";
import { audit } from "./audit.js";
import { config } from "./config.js";

const SCROLLBACK_LIMIT = 200_000; // символов вывода, которые храним для переподключения

export interface Session {
  id: string;
  agentId: string;
  title: string;
  cwd: string;
  createdAt: string;
  exited: boolean;
  exitCode?: number;
  exitAt?: number;
  lastActivityAt: number;
  pty: pty.IPty;
  scrollback: string;
  listeners: Set<(data: string) => void>;
  exitListeners: Set<(code: number) => void>;
}

const sessions = new Map<string, Session>();

export function createSession(opts: { agentId: string; project?: string; cols?: number; rows?: number }): Session {
  const agent = AGENTS.find((a) => a.id === opts.agentId);
  if (!agent) throw new Error(`unknown agent: ${opts.agentId}`);
  const command = resolveCommand(agent.command);
  if (!command) throw new Error(`${agent.name} не установлен на сервере`);
  const cwd = resolveProjectDir(opts.project);

  // Auth credentials belong to the panel, not child terminals or agent processes.
  const { AGENT_PANEL_TOKEN: _legacyToken, AGENT_PANEL_TOKENS: _namedTokens, ...childEnv } = process.env;
  const proc = pty.spawn(command, agent.args, {
    name: "xterm-256color",
    cols: opts.cols ?? 100,
    rows: opts.rows ?? 30,
    cwd,
    env: { ...childEnv, TERM: "xterm-256color" } as Record<string, string>,
  });

  const session: Session = {
    id: crypto.randomUUID(),
    agentId: agent.id,
    title: `${agent.name} · ${cwd.replace(os.homedir(), "~")}`,
    cwd,
    createdAt: new Date().toISOString(),
    exited: false,
    lastActivityAt: Date.now(),
    pty: proc,
    scrollback: "",
    listeners: new Set(),
    exitListeners: new Set(),
  };

  proc.onData((data) => {
    session.lastActivityAt = Date.now();
    session.scrollback = (session.scrollback + data).slice(-SCROLLBACK_LIMIT);
    session.listeners.forEach((fn) => fn(data));
  });
  proc.onExit(({ exitCode }) => {
    session.exited = true;
    session.exitCode = exitCode;
    session.exitAt = Date.now();
    session.exitListeners.forEach((fn) => fn(exitCode));
  });

  sessions.set(session.id, session);
  return session;
}

export function getSession(id: string) {
  return sessions.get(id);
}

// Ввод из терминала тоже активность: сессию с живым пользователем не трогаем.
export function touchSession(id: string) {
  const s = sessions.get(id);
  if (s) s.lastActivityAt = Date.now();
}

export function killSession(id: string): boolean {
  const s = sessions.get(id);
  if (!s) return false;
  if (!s.exited) s.pty.kill();
  sessions.delete(id);
  return true;
}

export function listSessions() {
  return [...sessions.values()].map(({ id, agentId, title, cwd, createdAt, exited, exitCode }) => ({
    id,
    agentId,
    title,
    cwd,
    createdAt,
    exited,
    exitCode,
  }));
}

export function killAll() {
  for (const id of sessions.keys()) killSession(id);
}

// Автоочистка: убираем завершённые сессии быстро, а простаивающие без зрителей — по TTL.
// 0 в настройке отключает соответствующую политику.
export function startReaper() {
  const idleMs = config.sessionIdleTtlMin * 60_000;
  const exitedMs = config.sessionExitedTtlMin * 60_000;
  if (idleMs <= 0 && exitedMs <= 0) return;
  const timer = setInterval(() => {
    const now = Date.now();
    for (const s of [...sessions.values()]) {
      if (s.exited) {
        if (exitedMs > 0 && now - (s.exitAt ?? s.lastActivityAt) > exitedMs) {
          audit("session.reap", { id: s.id, reason: "exited-ttl" });
          killSession(s.id);
        }
        continue;
      }
      if (idleMs > 0 && s.listeners.size === 0 && now - s.lastActivityAt > idleMs) {
        audit("session.reap", { id: s.id, agentId: s.agentId, reason: "idle-ttl" });
        killSession(s.id);
      }
    }
  }, 60_000);
  timer.unref();
}
