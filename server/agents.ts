import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config } from "./config.js";

// Список агентов, которых можно запустить из панели.
//
// По умолчанию — обычный терминал и несколько распространённых CLI-агентов.
// Свой список задаётся файлом JSON (AGENTS_FILE) или строкой JSON
// (AGENT_PANEL_AGENTS); записи с тем же id заменяют встроенные, остальные
// добавляются. Терминал (id "shell") есть всегда.
//
//   [{"id":"my-agent","name":"Мой агент","command":"my-agent","args":["--flag"],"description":"..."}]
export interface AgentDef {
  id: string;
  name: string;
  command: string;
  args: string[];
  description: string;
}

const SHELL: AgentDef = {
  id: "shell",
  name: "Терминал",
  command: process.env.SHELL || "bash",
  args: ["-l"],
  description: "Обычная оболочка на машине",
};

const BUILTIN: AgentDef[] = [
  { id: "claude", name: "Claude Code", command: "claude", args: [], description: "Anthropic Claude Code CLI" },
  { id: "codex", name: "Codex", command: "codex", args: [], description: "OpenAI Codex CLI" },
  { id: "gemini", name: "Gemini CLI", command: "gemini", args: [], description: "Google Gemini CLI" },
  { id: "aider", name: "Aider", command: "aider", args: [], description: "Aider pair programmer" },
];

function sanitize(raw: unknown): AgentDef | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === "string" ? item.id.trim() : "";
  const command = typeof item.command === "string" ? item.command.trim() : "";
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id) || !command) return null;
  if (/[\u0000-\u001f]/.test(command)) return null;
  return {
    id,
    name: typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 40) : id,
    command,
    args: Array.isArray(item.args) ? item.args.filter((a): a is string => typeof a === "string").slice(0, 16) : [],
    description: typeof item.description === "string" ? item.description.slice(0, 160) : "",
  };
}

function readConfigured(): AgentDef[] {
  const sources: unknown[] = [];
  if (config.agentsJson.trim()) {
    try {
      sources.push(JSON.parse(config.agentsJson));
    } catch (err) {
      console.error("AGENT_PANEL_AGENTS: некорректный JSON —", (err as Error).message);
    }
  }
  if (config.agentsFile) {
    try {
      sources.push(JSON.parse(fs.readFileSync(config.agentsFile, "utf8")));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        console.error(`AGENTS_FILE (${config.agentsFile}):`, (err as Error).message);
      }
    }
  }
  const out: AgentDef[] = [];
  for (const source of sources) {
    const list = Array.isArray(source) ? source : Array.isArray((source as { agents?: unknown })?.agents) ? (source as { agents: unknown[] }).agents : [];
    for (const raw of list) {
      const def = sanitize(raw);
      if (def) out.push(def);
    }
  }
  return out;
}

function buildAgents(): AgentDef[] {
  const configured = readConfigured();
  const byId = new Map<string, AgentDef>();
  for (const def of [SHELL, ...BUILTIN]) byId.set(def.id, def);
  for (const def of configured) byId.set(def.id, { ...byId.get(def.id), ...def });
  const list = [...byId.values()];
  // Терминал первым: он нужен всегда и не зависит от установленных CLI.
  return [list.find((a) => a.id === "shell") ?? SHELL, ...list.filter((a) => a.id !== "shell")];
}

export const AGENTS: AgentDef[] = buildAgents();

// Панель работает под systemd --user с урезанным PATH (без ~/.local/bin),
// поэтому command -v в процессе панели не видит агентов, которых видит SSH-сессия.
// Ищем команду: 1) PATH процесса, 2) login-shell пользователя, 3) типовые папки.
function commandV(shell: string, flag: string, command: string): string | null {
  try {
    const out = execFileSync(shell, [flag, 'command -v "$0"', command], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

const resolveCache = new Map<string, { path: string | null; at: number }>();
const RESOLVE_CACHE_MS = 60_000;

export function resolveCommand(command: string): string | null {
  if (command.includes("/")) return fs.existsSync(command) ? command : null;
  const cached = resolveCache.get(command);
  if (cached && Date.now() - cached.at < RESOLVE_CACHE_MS) return cached.path;

  let found = commandV("sh", "-c", command);
  if (!found) found = commandV("bash", "-lc", command);
  if (!found) {
    for (const dir of [path.join(os.homedir(), ".local", "bin"), path.join(os.homedir(), "bin"), "/usr/local/bin"]) {
      const candidate = path.join(dir, command);
      if (fs.existsSync(candidate)) {
        found = candidate;
        break;
      }
    }
  }
  resolveCache.set(command, { path: found, at: Date.now() });
  return found;
}

export function isInstalled(command: string): boolean {
  return resolveCommand(command) !== null;
}

export function getAgent(id: string): AgentDef | undefined {
  return AGENTS.find((a) => a.id === id);
}

export function listAgents() {
  return AGENTS.map((a) => ({ ...a, installed: isInstalled(a.command) }));
}
