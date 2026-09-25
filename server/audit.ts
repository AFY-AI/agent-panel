import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

// Журнал действий в формате JSONL: одна строка = одно событие.
// Сюда пишутся только действия (вход, запуск/остановка сессий), НЕ содержимое терминалов.

const SECRET_PATTERNS: RegExp[] = [
  /\b(sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g, // OpenAI/Anthropic-подобные ключи
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, // GitHub токены
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g, // Google API ключи
  /\bxox[abpr]-[A-Za-z0-9-]{10,}\b/g, // Slack
  /\bBearer\s+[A-Za-z0-9._-]{8,}/gi,
  /\b[a-f0-9]{40,}\b/gi, // длинные hex-строки (токены)
  /((?:token|key|secret|password|passwd|pwd)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,
];

export function redact(value: string): string {
  let out = value;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, (match, prefix) =>
      typeof prefix === "string" && match.startsWith(prefix) ? `${prefix}[REDACTED]` : "[REDACTED]",
    );
  }
  return out;
}

function redactDeep(value: unknown): unknown {
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map(redactDeep);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) =>
        /token|secret|password|key/i.test(k) ? [k, "[REDACTED]"] : [k, redactDeep(v)],
      ),
    );
  }
  return value;
}

fs.mkdirSync(path.dirname(config.auditLog), { recursive: true });

export function audit(action: string, details: Record<string, unknown> = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), action, ...(redactDeep(details) as object) });
  fs.appendFile(config.auditLog, line + "\n", (err) => {
    if (err) console.error("audit write failed:", err.message);
  });
}

export function readAudit(limit = 100): unknown[] {
  if (!fs.existsSync(config.auditLog)) return [];
  const lines = fs.readFileSync(config.auditLog, "utf8").trim().split("\n").filter(Boolean);
  return lines.slice(-limit).reverse().map((l) => {
    try {
      return JSON.parse(l);
    } catch {
      return { raw: l };
    }
  });
}
