import { execFileSync } from "node:child_process";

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

export function isInstalled(command: string): boolean {
  try {
    execFileSync("sh", ["-c", `command -v "$0"`, command], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export function listAgents() {
  return AGENTS.map((a) => ({ ...a, installed: isInstalled(a.command) }));
}
