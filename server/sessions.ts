import crypto from "node:crypto";
import os from "node:os";
import * as pty from "node-pty";
import { getAgent, resolveCommand } from "./agents.js";
import { resolveProjectDir } from "./projects.js";
import { audit } from "./audit.js";
import { config } from "./config.js";
import { LOCAL_HOST_ID, getHost, hostPassword, markHostUsed, shellQuote, sshInvocation, type HostRecord } from "./hosts.js";

const SCROLLBACK_LIMIT = 200_000; // символов вывода, которые храним для переподключения

export interface Session {
  id: string;
  agentId: string;
  hostId: string;
  hostLabel: string;
  /** У машины сохранён пароль, который можно подставить кнопкой. */
  passwordAvailable: boolean;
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

export interface CreateSessionOptions {
  agentId: string;
  project?: string;
  cols?: number;
  rows?: number;
  hostId?: string;
  remoteDir?: string;
}

function localSession(opts: CreateSessionOptions): { command: string; args: string[]; cwd: string; hostId: string; hostLabel: string; title: string } {
  const agent = getAgent(opts.agentId);
  if (!agent) throw new Error(`unknown agent: ${opts.agentId}`);
  const command = resolveCommand(agent.command);
  if (!command) throw new Error(`${agent.name} не установлен на этой машине`);
  const cwd = resolveProjectDir(opts.project);
  return {
    command,
    args: agent.args,
    cwd,
    hostId: LOCAL_HOST_ID,
    hostLabel: "Эта машина",
    title: `${agent.name} · ${cwd.replace(os.homedir(), "~")}`,
  };
}

function remoteSession(opts: CreateSessionOptions, rec: HostRecord) {
  const agent = getAgent(opts.agentId);
  if (!agent) throw new Error(`unknown agent: ${opts.agentId}`);
  const dir = (opts.remoteDir ?? "").trim();
  if (dir && /[\u0000-\u001f]/.test(dir)) throw new Error("Папка на машине содержит недопустимые символы");
  const command = [agent.command, ...agent.args].map(shellQuote).join(" ");
  const remoteCommand = dir ? `cd ${shellQuote(dir)} && exec ${command}` : `exec ${command}`;
  const { command: ssh, args } = sshInvocation(rec, remoteCommand);
  return {
    command: ssh,
    args,
    cwd: os.homedir(),
    hostId: rec.id,
    hostLabel: rec.label,
    title: `${agent.name} · ${rec.label}`,
    remote: true,
  };
}

export function createSession(opts: CreateSessionOptions): Session {
  const hostId = opts.hostId && opts.hostId !== LOCAL_HOST_ID ? opts.hostId : LOCAL_HOST_ID;
  let plan: ReturnType<typeof localSession> & { remote?: boolean };
  let passwordAvailable = false;

  if (hostId === LOCAL_HOST_ID) {
    plan = localSession(opts);
  } else {
    const rec = getHost(hostId);
    if (!rec) throw new Error("Машина не найдена в каталоге");
    plan = remoteSession(opts, rec);
    // Пароль больше не подставляется сам: только по кнопке в интерфейсе терминала.
    passwordAvailable = rec.auth === "password" && hostPassword(rec.id) !== null;
    if (rec.auth === "password" && !passwordAvailable) {
      // Профиль есть, а пароль не расшифровывается (потерян ключ шифрования).
      // Подключение всё равно даём: пароль можно ввести руками в терминале.
      console.warn(`host ${rec.id}: сохранённый пароль недоступен, потребуется ввод вручную`);
    }
  }

  // Auth credentials belong to the panel, not child terminals or agent processes.
  const { AGENT_PANEL_TOKEN: _legacyToken, AGENT_PANEL_TOKENS: _namedTokens, ...childEnv } = process.env;
  const proc = pty.spawn(plan.command, plan.args, {
    name: "xterm-256color",
    cols: opts.cols ?? 100,
    rows: opts.rows ?? 30,
    cwd: plan.cwd,
    env: { ...childEnv, TERM: "xterm-256color" } as Record<string, string>,
  });

  const session: Session = {
    id: crypto.randomUUID(),
    agentId: opts.agentId,
    hostId: plan.hostId,
    hostLabel: plan.hostLabel,
    passwordAvailable,
    title: plan.title,
    cwd: plan.cwd,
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

  if (plan.remote) markHostUsed(plan.hostId);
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

// Подстановка сохранённого пароля — только по явному действию пользователя
// (кнопка в карточке терминала). Никакой автоматики по приглашению «Password:».
export function injectPassword(id: string): { ok: boolean; reason?: string } {
  const s = sessions.get(id);
  if (!s) return { ok: false, reason: "Сессия не найдена" };
  if (s.exited) return { ok: false, reason: "Сессия уже завершена" };
  if (s.hostId === LOCAL_HOST_ID) return { ok: false, reason: "У этой машины нет сохранённого пароля" };
  const rec = getHost(s.hostId);
  if (!rec || rec.auth !== "password") return { ok: false, reason: "У машины не сохранён пароль" };
  const password = hostPassword(rec.id);
  if (!password) return { ok: false, reason: "Сохранённый пароль недоступен, введи его в терминале" };
  s.pty.write(password + "\r");
  audit("session.password.inject", { id: s.id, hostId: s.hostId });
  return { ok: true };
}

export function killSession(id: string): boolean {
  const s = sessions.get(id);
  if (!s) return false;
  if (!s.exited) {
    const pid = s.pty.pid;
    s.pty.kill();
    // Если в терминале висит незакрытая команда, одного SIGHUP оболочке мало:
    // дочерний процесс держит pty и сессия остаётся живой. Добиваем группу.
    setTimeout(() => {
      if (s.exited || !sessions.has(id)) return;
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          /* процесс уже умер */
        }
      }
    }, 2000).unref();
  }
  sessions.delete(id);
  return true;
}

export function listSessions() {
  return [...sessions.values()].map(({ id, agentId, hostId, hostLabel, passwordAvailable, title, cwd, createdAt, exited, exitCode }) => ({
    id,
    agentId,
    hostId,
    hostLabel,
    passwordAvailable,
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
