import crypto from "node:crypto";
import os from "node:os";
import * as pty from "node-pty";
import { AGENTS } from "./agents.js";
import { resolveProjectDir } from "./projects.js";

const SCROLLBACK_LIMIT = 200_000; // символов вывода, которые храним для переподключения

export interface Session {
  id: string;
  agentId: string;
  title: string;
  cwd: string;
  createdAt: string;
  exited: boolean;
  exitCode?: number;
  pty: pty.IPty;
  scrollback: string;
  listeners: Set<(data: string) => void>;
  exitListeners: Set<(code: number) => void>;
}

const sessions = new Map<string, Session>();

export function createSession(opts: { agentId: string; project?: string; cols?: number; rows?: number }): Session {
  const agent = AGENTS.find((a) => a.id === opts.agentId);
  if (!agent) throw new Error(`unknown agent: ${opts.agentId}`);
  const cwd = resolveProjectDir(opts.project);

  // Auth credentials belong to the panel, not child terminals or agent processes.
  const { AGENT_PANEL_TOKEN: _legacyToken, AGENT_PANEL_TOKENS: _namedTokens, ...childEnv } = process.env;
  const proc = pty.spawn(agent.command, agent.args, {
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
    pty: proc,
    scrollback: "",
    listeners: new Set(),
    exitListeners: new Set(),
  };

  proc.onData((data) => {
    session.scrollback = (session.scrollback + data).slice(-SCROLLBACK_LIMIT);
    session.listeners.forEach((fn) => fn(data));
  });
  proc.onExit(({ exitCode }) => {
    session.exited = true;
    session.exitCode = exitCode;
    session.exitListeners.forEach((fn) => fn(exitCode));
  });

  sessions.set(session.id, session);
  return session;
}

export function getSession(id: string) {
  return sessions.get(id);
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
