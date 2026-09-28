import { useEffect, useState, type ComponentType } from "react";
import { api } from "../api";
import { BrowserWidget } from "../components/BrowserWidget";

// Реестр виджетов. Чтобы добавить виджет: напиши компонент и добавь его сюда
// (и в список на сервере: server/plugins.ts).
const REGISTRY: Record<string, ComponentType> = {
  clock: ClockWidget,
  audit: AuditWidget,
  browser: BrowserWidget,
};

interface WidgetInfo {
  id: string;
  name: string;
  description: string;
  status: "ready" | "stub";
}

export function WidgetArea() {
  const [widgets, setWidgets] = useState<WidgetInfo[]>([]);
  useEffect(() => {
    api<WidgetInfo[]>("/widgets").then(setWidgets).catch(console.error);
  }, []);
  return (
    <div className="widgets">
      {widgets.map((w) => {
        const C = REGISTRY[w.id];
        return (
          <div key={w.id} className="widget">
            <div className="widget-title">
              {w.name} {w.status === "stub" && <span className="badge">заглушка</span>}
            </div>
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
  useEffect(() => {
    api<Record<string, unknown>>(`/widgets/${id}`).then(setData).catch(console.error);
  }, [id]);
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
  return <div className="clock">{now.toLocaleTimeString("ru-RU")}</div>;
}

function AuditWidget() {
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  useEffect(() => {
    api<Record<string, unknown>[]>("/audit?limit=8").then(setRows).catch(console.error);
  }, []);
  return (
    <ul className="audit">
      {rows.map((r, i) => (
        <li key={i}>
          <code>{String(r.ts ?? "").slice(11, 19)}</code> {String(r.action ?? "")}
        </li>
      ))}
    </ul>
  );
}
