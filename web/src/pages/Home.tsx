import { useEffect, useState } from "react";
import { api, type SessionInfo } from "../api";
import { Launcher } from "../components/Launcher";
import { WidgetArea } from "../widgets/WidgetArea";

interface Usage {
  note: string;
  updatedAt?: string | null;
  providers: { id: string; name: string; used: number | null; limit: number | null; unit?: string; note?: string }[];
}

export function Home({ onOpen }: { onOpen: (id: string) => void }) {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);

  const refresh = () => api<SessionInfo[]>("/sessions").then(setSessions).catch(console.error);

  useEffect(() => {
    refresh();
    api<Usage>("/usage").then(setUsage).catch(console.error);
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="home">
      <section className="card">
        <h3>Быстрый запуск</h3>
        <Launcher
          onLaunched={(id) => {
            refresh();
            onOpen(id);
          }}
        />
      </section>

      <section className="card">
        <h3>Сессии ({sessions.length})</h3>
        {sessions.length === 0 && <p className="muted">Пока нет запущенных сессий.</p>}
        <ul className="list">
          {sessions.map((s) => (
            <li key={s.id}>
              <span className={s.exited ? "dot off" : "dot on"} />
              <span className="grow">{s.title}</span>
              <button onClick={() => onOpen(s.id)}>Открыть</button>
              <button
                className="danger"
                onClick={async () => {
                  await api(`/sessions/${s.id}`, { method: "DELETE" });
                  refresh();
                }}
              >
                Остановить
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h3>Расходы провайдеров</h3>
        <p className="muted">
          {usage?.note}
          {usage?.updatedAt ? ` · обновлено ${new Date(usage.updatedAt).toLocaleString("ru-RU")}` : ""}
        </p>
        <ul className="list">
          {usage?.providers.map((p) => (
            <li key={p.id}>
              <span className="grow">{p.name}</span>
              {p.note && <span className="muted">{p.note}</span>}
              <span className="muted">
                {p.used ?? "—"} / {p.limit ?? "—"}
                {p.unit ? ` ${p.unit}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card wide">
        <h3>Виджеты</h3>
        <WidgetArea />
      </section>
    </div>
  );
}
