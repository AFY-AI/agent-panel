import "dotenv/config";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";

function expandHome(p: string): string {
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
const defaultFilesDeny = [
  ".ssh",
  ".hermes",
  ".cloudflared",
  ".gnupg",
  ".aws",
  ".kube",
  ".docker",
  ".env",
  ".netrc",
  ".bash_history",
  ".atom_tunnel_token",
  ".cf-atom-deploy-token",
  ".instinct-token",
];
const filesDeny = new Set(
  (process.env.FILES_DENY ? process.env.FILES_DENY.split(",") : defaultFilesDeny)
    .map((name) => name.trim())
    .filter(Boolean),
);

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
  projectsRoot: path.resolve(expandHome(process.env.PROJECTS_ROOT ?? "~/gh_projects")),
  filesDeny,
  auditLog: path.resolve(process.env.AUDIT_LOG ?? "logs/audit.jsonl"),
  isProduction: process.env.NODE_ENV === "production",
};

