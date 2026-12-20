import { useEffect, useState } from "react";
import { type SessionInfo, api } from "../api";
import { TerminalCard, type CardRect } from "../components/TerminalCard";
import { TerminalLazy } from "../components/TerminalLazy";
import { SessionList, useSessions } from "../components/SessionList";
import { Badge, Button, Card, EmptyState, Notice } from "../components/ui";
import { IconClose } from "../components/icons";
import { useIsMobile } from "../useIsMobile";

const LAYOUT_KEY = "agent-panel-layout";

function loadLayout(): Record<string, CardRect> {
  try {
    return JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "{}");
  } catch {
    return {};
  }
}

type Mode = "tabs" | "canvas";

export function Canvas(props: { sessionIds: string[]; onClose: (id: string) => void; onOpen: (id: string) => void }) {
  const mobile = useIsMobile();
  const { sessions, refresh } = useSessions();
  const [layout, setLayout] = useState<Record<string, CardRect>>(loadLayout);
  const [order, setOrder] = useState<string[]>([]);
  const [zoom, setZoom] = useState(1);
  // На телефоне по умолчанию — вкладки (один терминал на весь экран), на компьютере — холст.
  const [mode, setMode] = useState<Mode>(mobile ? "tabs" : "canvas");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [showList, setShowList] = useState(false);
  const [notice, setNotice] = useState("");

  // Пароль ssh подставляется только по кнопке и только если он реально сохранён у машины.
  const injectPassword = async (id: string) => {
    setNotice("");
    try {
      await api(`/sessions/${id}/password`, { method: "POST" });
    } catch (e) {
      setNotice((e as Error).message);
    }
  };
  const passwordButton = (s: SessionInfo) =>
    s.passwordAvailable && !s.exited ? (
      <Button onClick={() => injectPassword(s.id)} title="Подставить сохранённый пароль ssh">
        Подставить пароль
      </Button>
    ) : null;

  useEffect(() => localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)), [layout]);

  const visible = sessions.filter((s) => props.sessionIds.includes(s.id));
  const hidden = sessions.filter((s) => !props.sessionIds.includes(s.id));
  const active = visible.find((s) => s.id === activeId) ?? visible[visible.length - 1];

  const defaultRect = (i: number): CardRect =>
    mobile
      ? { x: 8, y: 8 + i * 24, w: Math.max(320, window.innerWidth - 16), h: 360 }
      : { x: 24 + i * 36, y: 24 + i * 36, w: 640, h: 380 };

  const subtitle = (s: SessionInfo) => (s.exited ? "завершена" : s.hostId === "local" ? "эта машина" : s.hostLabel);

  return (
    <div className="canvas-page">
      <header className="page-head">
        <div className="page-head-text">
          <h1>Холст</h1>
          <p className="muted">
            {visible.length > 0
              ? `На холсте ${visible.length} из ${sessions.length}. Положение карточек запоминается в браузере.`
              : "Терминалы в карточках: двигай за заголовок, тяни за угол, масштабируй."}
          </p>
        </div>
        <div className="page-head-actions">
          <div className="segmented">
            <button className={mode === "tabs" ? "active" : ""} onClick={() => setMode("tabs")}>
              Вкладки
            </button>
            <button className={mode === "canvas" ? "active" : ""} onClick={() => setMode("canvas")}>
              Холст
            </button>
          </div>
          {mode === "canvas" && (
            <label className="zoom">
              {Math.round(zoom * 100)}%
              <input type="range" min={0.3} max={1.5} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
            </label>
          )}
          <Button onClick={() => setShowList((v) => !v)}>
            Сессии <span className="count">{sessions.length}</span>
          </Button>
        </div>
      </header>

      {notice && <Notice tone="error">{notice}</Notice>}

      {showList && (
        <Card className="canvas-sessions">
          <SessionList
            sessions={sessions}
            onOpen={props.onOpen}
            onChanged={() => {
              refresh();
              if (sessions.length <= 1) setShowList(false);
            }}
            emptyHint="Запусти сессию на главной или на экране машин."
          />
        </Card>
      )}

      {visible.length === 0 ? (
        <EmptyState
          title="На холсте пусто"
          hint={
            hidden.length > 0
              ? "Сессии есть, но не открыты здесь."
              : "Запусти сессию на главной или на экране машин — она появится здесь."
          }
          action={
            hidden.length > 0 ? (
              <div className="row-wrap">
                {hidden.map((s) => (
                  <Button key={s.id} onClick={() => props.onOpen(s.id)}>
                    {s.title}
                  </Button>
                ))}
              </div>
            ) : undefined
          }
        />
      ) : mode === "tabs" ? (
        <div className="tabs-view">
          <div className="tabbar">
            {visible.map((s) => (
              <div key={s.id} className={`tab ${active?.id === s.id ? "active" : ""}`}>
                <button className="tab-title" onClick={() => setActiveId(s.id)}>
                  {s.title}
                </button>
                <button className="tab-close" onClick={() => props.onClose(s.id)} aria-label="Убрать с холста">
                  <IconClose size={16} />
                </button>
              </div>
            ))}
          </div>
          {active && (
            <div className="tab-body" key={active.id}>
              <div className="terminal-head">
                <Badge>{active.hostLabel}</Badge>
                <span className="muted">{subtitle(active)}</span>
                {passwordButton(active)}
              </div>
              <TerminalLazy sessionId={active.id} />
            </div>
          )}
        </div>
      ) : (
        <div className="canvas-viewport">
          <div className="canvas-world" style={{ transform: `scale(${zoom})` }}>
            {visible.map((s, i) => (
              <TerminalCard
                key={s.id}
                title={s.title}
                badge={s.hostLabel}
                rect={layout[s.id] ?? defaultRect(i)}
                zoom={zoom}
                z={order.indexOf(s.id) + 1}
                subtitle={subtitle(s)}
                headerAction={passwordButton(s)}
                onFocus={() => setOrder((o) => [...o.filter((x) => x !== s.id), s.id])}
                onChange={(r) => setLayout((l) => ({ ...l, [s.id]: r }))}
                onClose={() => props.onClose(s.id)}
              >
                <TerminalLazy sessionId={s.id} />
              </TerminalCard>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
