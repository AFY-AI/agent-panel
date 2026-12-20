// Каталог машин, к которым подключается панель.
//
// Профиль машины хранится в JSON-файле (HOSTS_FILE, по умолчанию ~/.agent-panel/hosts.json).
// Пароль, если он сохранён, лежит там же в зашифрованном виде (AES-256-GCM), а ключ
// шифрования — в отдельном файле с правами 0600 (HOSTS_KEY_FILE). В API пароль
// никогда не возвращается: наружу отдаётся только признак hasPassword.
//
// Панель не изобретает свой транспорт: подключение — это обычный ssh в pty.
// Поэтому работают ключи, ssh-agent, ~/.ssh/config, known_hosts и всё остальное,
// что уже настроено у пользователя на этой машине.

import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { config, expandHome } from "./config.js";
import { audit } from "./audit.js";

export type HostAuth = "key" | "agent" | "password";

export interface HostRecord {
  id: string;
  label: string;
  host: string;
  port: number;
  user: string;
  auth: HostAuth;
  keyPath?: string;
  /** Зашифрованный пароль: v1.<iv>.<tag>.<ciphertext> (base64url). */
  secret?: string;
  group?: string;
  createdAt: string;
  lastUsedAt?: string | null;
}

export interface HostPublic extends Omit<HostRecord, "secret"> {
  hasPassword: boolean;
  /** local — псевдомашина, на которой работает сама панель. */
  local?: boolean;
}

export interface HostInput {
  label?: unknown;
  host?: unknown;
  port?: unknown;
  user?: unknown;
  auth?: unknown;
  keyPath?: unknown;
  password?: unknown;
  clearPassword?: unknown;
  group?: unknown;
}

interface HostsFile {
  version: 1;
  hosts: HostRecord[];
}

const LOCAL_ID = "local";

// ---------- шифрование паролей ----------

function keyFile(): string {
  return config.hostsKeyFile;
}

function loadKey(): Buffer {
  const file = keyFile();
  try {
    const raw = fs.readFileSync(file);
    if (raw.length === 32) return raw;
    throw new Error("файл ключа повреждён");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const key = crypto.randomBytes(32);
  fs.writeFileSync(file, key, { mode: 0o600 });
  return key;
}

export function encryptSecret(plain: string): string {
  const key = loadKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), data.toString("base64url")].join(".");
}

export function decryptSecret(stored: string): string | null {
  try {
    const [version, iv, tag, data] = stored.split(".");
    if (version !== "v1" || !iv || !tag || !data) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", loadKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    // Ключ потерян или подменён: профиль остаётся, пароль придётся ввести заново.
    return null;
  }
}

// ---------- хранилище ----------

function readStore(): HostsFile {
  const file = config.hostsFile;
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, hosts: [] };
    throw new Error(`Не удалось прочитать файл каталога машин: ${file} (${(err as Error).message})`);
  }
  let raw: { hosts?: unknown } | null;
  try {
    raw = JSON.parse(text) as { hosts?: unknown } | null;
  } catch {
    // Файл битый: не подменяем его пустым списком и не перезаписываем —
    // иначе потеряются все сохранённые машины и пароли.
    throw new Error(
      `Файл каталога машин повреждён: ${file}. Панель его не перезаписывает: исправь JSON вручную или убери файл.`,
    );
  }
  const hosts = Array.isArray(raw?.hosts) ? (raw.hosts as HostRecord[]) : [];
  return {
    version: 1,
    hosts: hosts
      .filter((h): h is HostRecord => !!h && typeof h === "object" && typeof h.id === "string")
      .map((h) => ({
        ...h,
        port: Number.isInteger(h.port) ? h.port : 22,
        auth: h.auth === "password" || h.auth === "agent" ? h.auth : "key",
      })),
  };
}

function writeStore(store: HostsFile) {
  const file = config.hostsFile;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// ---------- валидация ----------

function str(value: unknown, field: string, max: number): string {
  if (typeof value !== "string") throw new Error(`Поле «${field}» обязательно`);
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`Поле «${field}» обязательно`);
  if (trimmed.length > max) throw new Error(`Поле «${field}» слишком длинное`);
  if (/[\u0000-\u001f]/.test(trimmed)) throw new Error(`Поле «${field}» содержит недопустимые символы`);
  return trimmed;
}

const HOST_RE = /^[a-zA-Z0-9]([a-zA-Z0-9._-]{0,251}[a-zA-Z0-9])?$|^\[[0-9a-fA-F:.]+\]$/;
const USER_RE = /^[a-zA-Z0-9._@-]{1,64}$/;

function normalize(input: HostInput): Omit<HostRecord, "id" | "createdAt"> {
  const label = str(input.label, "Название", 60);
  const host = str(input.host, "Адрес", 255);
  if (!HOST_RE.test(host)) throw new Error("Адрес машины: имя хоста или IP без пробелов и схемы");
  const port = input.port === undefined || input.port === "" ? 22 : Number(input.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Порт: число от 1 до 65535");
  const user = str(input.user, "Пользователь", 64);
  if (!USER_RE.test(user)) throw new Error("Пользователь: буквы, цифры, точка, дефис, подчёркивание");
  const auth: HostAuth = input.auth === "password" || input.auth === "agent" ? input.auth : "key";
  const out: Omit<HostRecord, "id" | "createdAt"> = { label, host, port, user, auth };
  if (auth === "key") {
    const keyPath = str(input.keyPath, "Путь к ключу", 400);
    if (!/^[~/\w.@-]+$/.test(keyPath)) throw new Error("Путь к ключу: без пробелов и кавычек");
    out.keyPath = keyPath;
  }
  if (typeof input.group === "string" && input.group.trim()) out.group = input.group.trim().slice(0, 40);
  return out;
}

// ---------- публичные операции ----------

function toPublic(rec: HostRecord): HostPublic {
  const { secret, ...rest } = rec;
  return { ...rest, hasPassword: !!secret };
}

export function localHost(): HostPublic {
  return {
    id: LOCAL_ID,
    label: "Эта машина",
    host: os.hostname(),
    port: 0,
    user: os.userInfo().username,
    auth: "agent",
    createdAt: new Date(0).toISOString(),
    hasPassword: false,
    local: true,
  };
}

export function listHosts(): HostPublic[] {
  const hosts = readStore().hosts.map(toPublic);
  hosts.sort((a, b) => (b.lastUsedAt ?? "").localeCompare(a.lastUsedAt ?? "") || a.label.localeCompare(b.label));
  return [localHost(), ...hosts];
}

export function getHost(id: string): HostRecord | null {
  return readStore().hosts.find((h) => h.id === id) ?? null;
}

export function createHost(input: HostInput): HostPublic {
  const base = normalize(input);
  const store = readStore();
  const rec: HostRecord = {
    ...base,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  if (base.auth === "password") {
    const password = typeof input.password === "string" ? input.password : "";
    if (!password) throw new Error("Для входа по паролю нужен пароль");
    rec.secret = encryptSecret(password);
  }
  store.hosts.push(rec);
  writeStore(store);
  audit("host.create", { id: rec.id, host: rec.host, user: rec.user, auth: rec.auth });
  return toPublic(rec);
}

export function updateHost(id: string, input: HostInput): HostPublic {
  const store = readStore();
  const index = store.hosts.findIndex((h) => h.id === id);
  if (index < 0) throw new Error("Машина не найдена");
  const current = store.hosts[index];
  const base = normalize(input);
  const rec: HostRecord = { ...current, ...base };

  if (base.auth !== "password") {
    delete rec.secret;
  } else if (typeof input.password === "string" && input.password) {
    rec.secret = encryptSecret(input.password);
  } else if (input.clearPassword === true || !current.secret) {
    throw new Error("Для входа по паролю нужен пароль");
  }
  store.hosts[index] = rec;
  writeStore(store);
  audit("host.update", { id: rec.id, host: rec.host, auth: rec.auth });
  return toPublic(rec);
}

export function deleteHost(id: string): boolean {
  const store = readStore();
  const next = store.hosts.filter((h) => h.id !== id);
  if (next.length === store.hosts.length) return false;
  writeStore({ version: 1, hosts: next });
  audit("host.delete", { id });
  return true;
}

export function markHostUsed(id: string) {
  if (id === LOCAL_ID) return;
  const store = readStore();
  const rec = store.hosts.find((h) => h.id === id);
  if (!rec) return;
  rec.lastUsedAt = new Date().toISOString();
  writeStore(store);
}

/** Пароль для подключения. null — пароль не сохранён или не расшифровывается. */
export function hostPassword(id: string): string | null {
  const rec = getHost(id);
  if (!rec?.secret) return null;
  return decryptSecret(rec.secret);
}

/**
 * Аргументы ssh для машины. Ничего не выполняется здесь — команду запускает
 * sessions.ts в pty, чтобы пользователь видел всё то же, что в обычном терминале.
 */
export function sshInvocation(rec: HostRecord, remoteCommand: string): { command: string; args: string[] } {
  const args = [
    "-tt",
    "-p",
    String(rec.port),
    "-o",
    "ServerAliveInterval=30",
    "-o",
    "ServerAliveCountMax=3",
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    "ConnectTimeout=15",
  ];
  if (rec.auth === "key" && rec.keyPath) args.push("-i", expandHome(rec.keyPath));
  if (rec.auth === "agent") args.push("-o", "PreferredAuthentications=publickey");
  if (rec.auth === "password") args.push("-o", "PreferredAuthentications=password,keyboard-interactive", "-o", "PubkeyAuthentication=no");
  args.push(`${rec.user}@${rec.host}`);
  if (remoteCommand) args.push(remoteCommand);
  return { command: "ssh", args };
}

/** Проверка доступности: TCP-коннект к порту. Учётные данные не нужны. */
export function probeHost(id: string): Promise<{ reachable: boolean; ms: number; detail: string }> {
  const rec = getHost(id);
  if (!rec) return Promise.resolve({ reachable: false, ms: 0, detail: "машина не найдена" });
  const started = Date.now();
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (reachable: boolean, detail: string) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve({ reachable, ms: Date.now() - started, detail });
    };
    socket.setTimeout(5000);
    socket.once("connect", () => finish(true, "порт открыт"));
    socket.once("timeout", () => finish(false, "нет ответа за 5 с"));
    socket.once("error", (err) => finish(false, (err as NodeJS.ErrnoException).code ?? "ошибка сети"));
    socket.connect(rec.port, rec.host);
  });
}

/** Экранирование одного аргумента для удалённой команды. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export const LOCAL_HOST_ID = LOCAL_ID;
