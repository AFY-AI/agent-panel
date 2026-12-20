import { useCallback, useEffect, useState, type ComponentType } from "react";
import { api } from "../api";
import { LoadError } from "../components/ui";
import { BrowserWidget } from "../components/BrowserWidget";
import { type CoreWidgetId } from "../../../server/widgets";

// Список core-виджетов один на сервер и фронтенд — server/widgets.ts.
// Здесь только компоненты: тип Record<CoreWidgetId, ...> не даст забыть ни один.
const REGISTRY: Record<CoreWidgetId, ComponentType> = {
  clock: ClockWidget,
  audit: AuditWidget,
  browser: BrowserWidget,
};

interface WidgetInfo {
  id: string;
  name: string;
  description: string;
}

export function WidgetArea() {
  const [widgets, setWidgets] = useState<WidgetInfo[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    api<WidgetInfo[]>("/widgets")
      .then(setWidgets)
      .catch((e) => setError((e as Error).message));
  }, []);

  useEffect(load, [load]);

  if (error) return <LoadError message={`Не удалось загрузить виджеты: ${error}`} onRetry={load} />;
  if (widgets.length === 0) return null;
  return (
    <div className="widgets">
      {widgets.map((w) => {
        const C = REGISTRY[w.id as CoreWidgetId];
        return (
          <div key={w.id} className="widget">
            <div className="widget-title">{w.name}</div>
            {C ? <C /> : <PluginWidget id={w.id} description={w.description} />}
          </div>
        );
      })}
    </div>
  );
}

// Виджет-плагин без своего React-компонента: показывает данные из /api/widgets/<id>.
function PluginWidget({ id, description }: { id: string; description: string }) {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    api<Record<string, unknown>>(`/widgets/${id}`)
      .then(setData)
      .catch((e) => setError((e as Error).message));
  }, [id]);

  useEffect(load, [load]);

  if (error) return <LoadError message={`Виджет не загрузился: ${error}`} onRetry={load} />;
  if (!data) return <p className="muted">{description}</p>;
  if (typeof data.text === "string") return <p>{data.text}</p>;
  if (data.data !== undefined && data.data !== null) return <pre className="plugin-data">{JSON.stringify(data.data, null, 2)}</pre>;
  return <p className="muted">{String(data.note ?? description)}</p>;
}

function ClockWidget() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="clock">
      {now.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}
      <span className="clock-date">{now.toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}</span>
    </div>
  );
}

// Что показывать человеку. Служебные записи (каждый запрос к API) — шум,
// поэтому их отбрасываем, а одинаковые события подряд сворачиваем в одну строку со счётчиком.
const LABELS: Record<string, string> = {
  "session.create": "сессия запущена",
  "session.kill": "сессия остановлена",
  "session.reap": "сессия закрыта по таймауту",
  "session.password.inject": "пароль подставлен",
  "file.save": "файл сохранён",
  "file.create": "создан файл или папка",
  "file.delete": "удаление файла",
  "file.move": "файл перемещён",
  "host.create": "машина добавлена",
  "host.update": "машина изменена",
  "host.delete": "машина удалена",
  "host.probe": "проверка машины",
  "auth.fail": "неудачный вход",
  "ws.auth.fail": "неудачный вход в терминал",
  "ws.origin.reject": "отклонено чужое подключение",
  "server.start": "панель запущена",
  "browser.fetch": "чтение страницы",
};

const NOISE = new Set(["api.request", "ws.attach"]);

interface Row {
  action: string;
  ts: string;
  count: number;
}

function group(rows: { action?: unknown; ts?: unknown }[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    const action = String(row.action ?? "");
    if (!action || NOISE.has(action)) continue;
    const known = LABELS[action] || action.endsWith(".fail") || action.startsWith("file.");
    if (!known) continue;
    const ts = String(row.ts ?? "");
    const last = out[out.length - 1];
    if (last && last.action === action) last.count += 1;
    else out.push({ action, ts, count: 1 });
  }
  return out.slice(0, 6);
}

function AuditWidget() {
  const [rows, setRows] = useState<{ action?: unknown; ts?: unknown }[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    api<{ action?: unknown; ts?: unknown }[]>("/audit?limit=60")
      .then(setRows)
      .catch((e) => setError((e as Error).message));
  }, []);

  useEffect(load, [load]);

  if (error) return <LoadError message={`Журнал не загрузился: ${error}`} onRetry={load} />;
  const items = group(rows);
  if (items.length === 0) return <p className="muted">Пока ничего не происходило.</p>;
  return (
    <ul className="audit">
      {items.map((row, i) => (
        <li key={i}>
          <span className="audit-time">{row.ts.slice(11, 16)}</span>
          <span className="audit-text">{LABELS[row.action] ?? row.action}</span>
          {row.count > 1 && <span className="count">×{row.count}</span>}
        </li>
      ))}
    </ul>
  );
}

