import { useEffect, useState, type ComponentType } from "react";
import { api } from "../api";
import { BrowserStub } from "../components/BrowserStub";

// Реестр виджетов. Чтобы добавить виджет: напиши компонент и добавь его сюда
// (и в список на сервере: server/plugins.ts).
const REGISTRY: Record<string, ComponentType> = {
  clock: ClockWidget,
  audit: AuditWidget,
  browser: BrowserStub,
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
            {C ? <C /> : <p className="muted">{w.description}</p>}
          </div>
        );
      })}
    </div>
  );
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
