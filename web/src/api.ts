// Небольшой клиент для API. Токен хранится в localStorage этого браузера.
const TOKEN_KEY = "agent-panel-token";

export const getToken = () => localStorage.getItem(TOKEN_KEY) ?? "";
export const setToken = (t: string) => localStorage.setItem(TOKEN_KEY, t);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

export class UnauthorizedError extends Error {}

export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getToken()}`,
      ...(init.headers ?? {}),
    },
  });
  if (res.status === 401) throw new UnauthorizedError("unauthorized");
  let body: any;
  try {
    body = await res.json();
  } catch {
    if (res.status === 413) throw new Error("Запрос слишком большой. Файловый редактор сохраняет текст до 1 МБ; сократи содержимое и повтори сохранение.");
    throw new Error(`Сервер вернул нечитаемый ответ (HTTP ${res.status}). Повтори запрос; несохранённый текст остаётся в редакторе.`);
  }
  if (!res.ok) throw new Error(body?.error ?? `Ошибка запроса (HTTP ${res.status})`);
  return body as T;
}

export interface SessionInfo {
  id: string;
  agentId: string;
  hostId: string;
  hostLabel: string;
  /** У машины сохранён пароль: в терминале показываем кнопку подстановки. */
  passwordAvailable: boolean;
  title: string;
  cwd: string;
  createdAt: string;
  exited: boolean;
  exitCode?: number;
}

export interface AgentInfo {
  id: string;
  name: string;
  description: string;
  installed: boolean;
}

export interface HostInfo {
  id: string;
  label: string;
  host: string;
  port: number;
  user: string;
  auth: "key" | "agent" | "password";
  keyPath?: string;
  group?: string;
  createdAt: string;
  lastUsedAt?: string | null;
  hasPassword: boolean;
  local?: boolean;
}

export interface HostPayload {
  label: string;
  host: string;
  port: number;
  user: string;
  auth: "key" | "agent" | "password";
  keyPath?: string;
  password?: string;
  group?: string;
}

export interface ProbeResult {
  reachable: boolean;
  ms: number;
  detail: string;
}

export interface Meta {
  root: string;
  ssh: boolean;
  version: string;
}

export function wsUrl() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/ws`;
}
