import { lazy, Suspense } from "react";

// xterm весит больше, чем весь остальной фронтенд, поэтому грузим его отдельным
// чанком только когда терминал действительно нужен.
const Terminal = lazy(() => import("./Terminal").then((m) => ({ default: m.Terminal })));

export function TerminalLazy({ sessionId }: { sessionId: string }) {
  return (
    <Suspense
      fallback={
        <div className="terminal">
          <div className="terminal-placeholder muted">Загрузка терминала…</div>
        </div>
      }
    >
      <Terminal sessionId={sessionId} />
    </Suspense>
  );
}
