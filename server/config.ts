import "dotenv/config";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";

function expandHome(p: string): string {
  return p.startsWith("~") ? path.join(os.homedir(), p.slice(1)) : p;
}

let token = process.env.AGENT_PANEL_TOKEN?.trim() ?? "";
export const tokenIsTemporary = token.length === 0;
if (tokenIsTemporary) {
  // Временный токен живёт только до перезапуска. Для постоянного задай AGENT_PANEL_TOKEN в .env.
  token = crypto.randomBytes(24).toString("hex");
}

export const config = {
  token,
  port: Number(process.env.PORT ?? 8787),
  host: process.env.HOST ?? "127.0.0.1",
  projectsRoot: path.resolve(expandHome(process.env.PROJECTS_ROOT ?? "~/gh_projects")),
  auditLog: path.resolve(process.env.AUDIT_LOG ?? "logs/audit.jsonl"),
  isProduction: process.env.NODE_ENV === "production",
};
