import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Список агентов, которые можно запустить из лаунчера.
// Чтобы добавить свой агент — допиши сюда объект.
export interface AgentDef {
  id: string;
  name: string;
  command: string;
  args: string[];
  description: string;
}

export const AGENTS: AgentDef[] = [
  { id: "hermes", name: "Hermes", command: "hermes", args: [], description: "Hermes agent CLI" },
  { id: "codex", name: "Codex", command: "codex", args: [], description: "OpenAI Codex CLI" },
  { id: "claude", name: "Claude Code", command: "claude", args: [], description: "Anthropic Claude Code CLI" },
  { id: "shell", name: "Shell", command: process.env.SHELL || "bash", args: ["-l"], description: "Обычный терминал" },
];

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

export function listAgents() {
  return AGENTS.map((a) => ({ ...a, installed: isInstalled(a.command) }));
}
