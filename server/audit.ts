import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

// Журнал действий в формате JSONL: одна строка = одно событие.
// Сюда пишутся только действия (вход, запуск/остановка сессий), НЕ содержимое терминалов.
// Файл ротируется по размеру: audit.jsonl → .1 → .2 → .3, старый удаляется.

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

function rotatedName(index: number): string {
  return `${config.auditLog}.${index}`;
}

// Ротация перед записью: как только файл перевалил за лимит, он уезжает в .1.
function rotateIfNeeded(): void {
  if (config.auditMaxBytes <= 0) return;
  let size: number;
  try {
    size = fs.statSync(config.auditLog).size;
  } catch {
    return; // файла ещё нет — ротировать нечего
  }
  if (size < config.auditMaxBytes) return;
  const keep = Math.max(1, config.auditKeepFiles);
  try {
    fs.rmSync(rotatedName(keep), { force: true });
  } catch {
    /* самый старый файл уже удалён */
  }
  for (let i = keep - 1; i >= 1; i--) {
    try {
      fs.renameSync(rotatedName(i), rotatedName(i + 1));
    } catch {
      /* этого файла ещё нет */
    }
  }
  try {
    fs.renameSync(config.auditLog, rotatedName(1));
  } catch (err) {
    console.error("audit rotate failed:", (err as Error).message);
  }
}

export function audit(action: string, details: Record<string, unknown> = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), action, ...(redactDeep(details) as object) });
  try {
    rotateIfNeeded();
  } catch (err) {
    console.error("audit rotate failed:", (err as Error).message);
  }
  fs.appendFile(config.auditLog, line + "\n", (err) => {
    if (err) console.error("audit write failed:", err.message);
  });
}

// Читаем только хвост: журнал может быть в несколько мегабайт, и грузить его
// целиком в память на каждый запрос нельзя.
const TAIL_BYTES = 256 * 1024;

function tailLines(file: string, want: number): string[] {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return [];
  }
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - TAIL_BYTES);
    const length = size - start;
    if (length <= 0) return [];
    const buffer = Buffer.alloc(length);
    fs.readSync(fd, buffer, 0, length, start);
    const lines = buffer.toString("utf8").split("\n").filter(Boolean);
    // Если читали не с начала файла, первая строка может быть обрезана посередине.
    if (start > 0 && lines.length > 0) lines.shift();
    return lines.slice(-want);
  } finally {
    fs.closeSync(fd);
  }
}

export function readAudit(limit = 100): unknown[] {
  const want = Math.max(1, Math.min(Math.floor(limit) || 100, 1000));
  const files = [config.auditLog];
  for (let i = 1; i <= Math.max(1, config.auditKeepFiles); i++) files.push(rotatedName(i));
  const lines: string[] = [];
  for (const file of files) {
    if (lines.length >= want) break;
    lines.unshift(...tailLines(file, want - lines.length));
  }
  return lines
    .slice(-want)
    .reverse()
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return { raw: line };
      }
    });
}
