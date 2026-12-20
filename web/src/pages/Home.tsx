import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { Card, LoadError, Page } from "../components/ui";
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
  const [usageError, setUsageError] = useState("");

  const loadUsage = useCallback(() => {
    setUsageError("");
    api<Usage>("/usage")
      .then(setUsage)
      .catch((e) => setUsageError((e as Error).message));
  }, []);

  useEffect(loadUsage, [loadUsage]);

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

        <Card title={<>Сессии <span className="card-count">({sessions.length})</span></>}>
          <SessionList sessions={sessions} onOpen={props.onOpen} onChanged={refresh} />
        </Card>

        {usageError && (
          <Card title="Расходы провайдеров">
            <LoadError message={`Не удалось загрузить расходы: ${usageError}`} onRetry={loadUsage} />
          </Card>
        )}

        {usage && usage.providers.length > 0 && (
          <Card title="Расходы провайдеров">
            <>
              <p className="muted">
                {usage.note}
                {usage.updatedAt ? ` · обновлено ${new Date(usage.updatedAt).toLocaleString("ru-RU")}` : ""}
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
          </Card>
        )}

        <Card title="Виджеты" className="wide">
          <WidgetArea />
        </Card>
      </div>
    </Page>
  );
}
