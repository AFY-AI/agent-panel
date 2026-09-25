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
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error ?? res.statusText);
  return body as T;
}

export interface SessionInfo {
  id: string;
  agentId: string;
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

export function wsUrl() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/ws`;
}
