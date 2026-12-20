import { useCallback, useEffect, useState } from "react";
import { api, type SessionInfo } from "../api";
import { Badge, Button, EmptyState } from "./ui";

/** Один список сессий на всю панель: главная, холст, экран машин выглядят одинаково. */
export function useSessions(pollMs = 5000) {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [error, setError] = useState("");
  const refresh = useCallback(() => {
    api<SessionInfo[]>("/sessions")
      .then((list) => {
        setSessions(list);
        setError("");
      })
      .catch((e) => setError((e as Error).message));
  }, []);
  useEffect(() => {
    refresh();
    if (!pollMs) return;
    const t = setInterval(refresh, pollMs);
    return () => clearInterval(t);
  }, [refresh, pollMs]);
  return { sessions, refresh, error };
}

export function uptime(createdAt: string, exited: boolean): string {
  if (exited) return "завершена";
  const ms = Date.now() - new Date(createdAt).getTime();
  const min = Math.floor(ms / 60000);
  if (min < 1) return "только что";
  if (min < 60) return `${min} мин`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} ч ${min % 60} мин`;
  return `${Math.floor(hours / 24)} дн`;
}

export function SessionList(props: {
  sessions: SessionInfo[];
  onOpen: (id: string) => void;
  onChanged: () => void;
  emptyHint?: string;
}) {
  const [busy, setBusy] = useState<string>("");

  async function stop(id: string) {
    setBusy(id);
    try {
      await api(`/sessions/${id}`, { method: "DELETE" });
      props.onChanged();
    } finally {
      setBusy("");
    }
  }

  if (props.sessions.length === 0) {
    return <EmptyState title="Сессий нет" hint={props.emptyHint ?? "Запусти терминал или агента — сессия появится здесь."} />;
  }

  return (
    <ul className="sessions">
      {props.sessions.map((s) => (
        <li key={s.id} className={s.exited ? "session exited" : "session"}>
          <span className={s.exited ? "dot off" : "dot on"} aria-hidden="true" />
          <div className="session-main">
            <div className="session-title">{s.title}</div>
            <div className="session-meta">
              <Badge>{s.hostLabel}</Badge>
              <span className="muted">{s.agentId}</span>
              <span className="muted">·</span>
              <span className="muted">{uptime(s.createdAt, s.exited)}</span>
              {s.exited && s.exitCode !== undefined && <span className="muted">· код {s.exitCode}</span>}
            </div>
          </div>
          <div className="session-actions">
            {!s.exited && <Button onClick={() => props.onOpen(s.id)}>Открыть</Button>}
            <Button variant="danger" busy={busy === s.id} onClick={() => stop(s.id)}>
              Остановить
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
