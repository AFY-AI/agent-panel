import "dotenv/config";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";

// Единственная реализация на весь сервер: иначе пути с ~ начинают
// раскрываться по-разному в config и в hosts.
export function expandHome(p: string): string {
  return p.startsWith("~") ? path.join(os.homedir(), p.slice(1)) : p;
}

export type NamedToken = { label: string; value: string };

// AGENT_PANEL_TOKENS=owner:token1,instinct:token2. Reject ambiguous or insecure
// entries rather than silently falling back to the old token.
export function parseNamedTokens(input: string): NamedToken[] {
  const labels = new Set<string>();
  const values = new Set<string>();
  return input.split(",").map((entry) => {
    const delimiter = entry.indexOf(":");
    const label = entry.slice(0, delimiter).trim();
    const value = entry.slice(delimiter + 1).trim();
    if (delimiter < 0 || !/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(label) || !value || /[\s,:]/.test(value)) {
      throw new Error("Некорректный AGENT_PANEL_TOKENS: ожидается label:token,label:token (метки: буквы, цифры, _ и -)");
    }
    if (labels.has(label) || values.has(value)) throw new Error("Повтор метки или значения в AGENT_PANEL_TOKENS");
    labels.add(label);
    values.add(value);
    return { label, value };
  });
}

// Имена файлов и папок, скрытые от файлового API (любой сегмент пути).
// Переопределяется через FILES_DENY="имя,имя" в .env.
// Только общие имена: всё специфичное для конкретной установки добавляется
// через FILES_DENY в .env, а не живёт в коде.
const defaultFilesDeny = [
  ".ssh",
  ".gnupg",
  ".aws",
  ".kube",
  ".docker",
  ".cloudflared",
  ".env",
  ".netrc",
  ".bash_history",
];
const filesDeny = new Set(
  (process.env.FILES_DENY ? process.env.FILES_DENY.split(",") : defaultFilesDeny)
    .map((name) => name.trim())
    .filter(Boolean),
);


// Числовая настройка из .env с дефолтом; 0 = выключено.
function numSetting(value: string | undefined, dflt: number): number {
  if (value === undefined || value.trim() === "") return dflt;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : dflt;
}

const named = process.env.AGENT_PANEL_TOKENS?.trim() ?? "";
const legacy = process.env.AGENT_PANEL_TOKEN?.trim() ?? "";
export const tokenIsTemporary = !named && !legacy;
export const tokens: NamedToken[] = named
  ? parseNamedTokens(named)
  : [{ label: tokenIsTemporary ? "temporary" : "legacy", value: legacy || crypto.randomBytes(24).toString("hex") }];

export const config = {
  tokens,
  port: Number(process.env.PORT ?? 8787),
  host: process.env.HOST ?? "127.0.0.1",
  projectsRoot: path.resolve(expandHome(process.env.PROJECTS_ROOT ?? "~/projects")),
  filesDeny,
  auditLog: path.resolve(process.env.AUDIT_LOG ?? "logs/audit.jsonl"),
  // Журнал не растёт бесконечно: при достижении лимита файл уезжает в .1, .2, .3.
  auditMaxBytes: numSetting(process.env.AUDIT_MAX_BYTES, 5 * 1024 * 1024),
  auditKeepFiles: numSetting(process.env.AUDIT_KEEP_FILES, 3),
  // Дополнительные источники, которым разрешено открывать WebSocket панели.
  extraOrigins: (process.env.AGENT_PANEL_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim().toLowerCase())
    .filter(Boolean),
  // Автоочистка сессий: простаивающие без подключённых терминалов и завершённые.
  sessionIdleTtlMin: numSetting(process.env.SESSION_IDLE_TTL_MIN, 12 * 60),
  sessionExitedTtlMin: numSetting(process.env.SESSION_EXITED_TTL_MIN, 10),
  // Плагины и файл с расходами провайдеров.
  pluginsDir: path.resolve(expandHome(process.env.PLUGINS_DIR ?? "plugins")),
  usageFile: path.resolve(expandHome(process.env.AGENT_PANEL_USAGE_FILE ?? "~/usage/providers.json")),
  // Каталог машин: профили подключений и ключ шифрования сохранённых паролей.
  hostsFile: path.resolve(expandHome(process.env.HOSTS_FILE ?? "~/.agent-panel/hosts.json")),
  hostsKeyFile: path.resolve(expandHome(process.env.HOSTS_KEY_FILE ?? "~/.agent-panel/hosts.key")),
  // Список агентов: файл JSON (AGENTS_FILE) или строка JSON в AGENT_PANEL_AGENTS.
  agentsFile: process.env.AGENTS_FILE ? path.resolve(expandHome(process.env.AGENTS_FILE)) : "",
  agentsJson: process.env.AGENT_PANEL_AGENTS ?? "",
  isProduction: process.env.NODE_ENV === "production",
};



