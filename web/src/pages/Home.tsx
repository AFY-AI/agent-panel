import { useEffect, useState } from "react";
import { api } from "../api";
import { Card, EmptyState, Page } from "../components/ui";
import { Launcher } from "../components/Launcher";
import { SessionList, useSessions } from "../components/SessionList";
import { WidgetArea } from "../widgets/WidgetArea";

interface Usage {
  note: string;
  updatedAt?: string | null;
  providers: { id: string; name: string; used: number | null; limit: number | null; unit?: string; note?: string }[];
}

export function Home(props: { onOpen: (id: string) => void }) {
  const { sessions, refresh } = useSessions();
  const [usage, setUsage] = useState<Usage | null>(null);

  useEffect(() => {
    api<Usage>("/usage").then(setUsage).catch(console.error);
  }, []);

  return (
    <Page title="Главная" subtitle="Терминалы и агенты на этой машине и на подключённых серверах.">
      <div className="home">
        <Card title="Быстрый запуск">
          <Launcher
            onLaunched={(id) => {
              refresh();
              props.onOpen(id);
            }}
          />
        </Card>

        <Card title={`Сессии (${sessions.length})`}>
          <SessionList sessions={sessions} onOpen={props.onOpen} onChanged={refresh} />
        </Card>

        <Card title="Расходы провайдеров">
          {usage?.providers.length ? (
            <>
              <p className="muted">
                {usage?.note}
                {usage?.updatedAt ? ` · обновлено ${new Date(usage.updatedAt).toLocaleString("ru-RU")}` : ""}
              </p>
              <ul className="list">
                {usage.providers.map((p) => (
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
            </>
          ) : (
            <EmptyState title="Нет данных" hint={usage?.note ?? "Файл расходов пока не создан."} />
          )}
        </Card>

        <Card title="Виджеты" className="wide">
          <WidgetArea />
        </Card>
      </div>
    </Page>
  );
}
