import { useEffect, useState } from "react";
import { api, type SessionInfo } from "../api";
import { TerminalCard, type CardRect } from "../components/TerminalCard";
import { Terminal } from "../components/Terminal";

const LAYOUT_KEY = "agent-panel-layout";

function loadLayout(): Record<string, CardRect> {
  try {
    return JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function Canvas(props: { sessionIds: string[]; onClose: (id: string) => void; onOpen: (id: string) => void }) {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [layout, setLayout] = useState<Record<string, CardRect>>(loadLayout);
  const [order, setOrder] = useState<string[]>([]);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    api<SessionInfo[]>("/sessions").then(setSessions).catch(console.error);
  }, [props.sessionIds.length]);

  useEffect(() => localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)), [layout]);

  const rectFor = (id: string, i: number): CardRect => layout[id] ?? { x: 40 + i * 40, y: 40 + i * 40, w: 640, h: 380 };
  const visible = sessions.filter((s) => props.sessionIds.includes(s.id));
  const hidden = sessions.filter((s) => !props.sessionIds.includes(s.id));

  return (
    <div className="canvas-page">
      <div className="canvas-toolbar">
        <label>
          Масштаб {Math.round(zoom * 100)}%
          <input type="range" min={0.3} max={1.5} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
        </label>
        {hidden.length > 0 && (
          <select value="" onChange={(e) => e.target.value && props.onOpen(e.target.value)}>
            <option value="">+ добавить сессию на холст</option>
            {hidden.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="canvas-viewport">
        <div className="canvas-world" style={{ transform: `scale(${zoom})` }}>
          {visible.length === 0 && <p className="muted canvas-empty">Запусти сессию на главной странице — она появится здесь.</p>}
          {visible.map((s, i) => (
            <TerminalCard
              key={s.id}
              title={s.title}
              rect={rectFor(s.id, i)}
              zoom={zoom}
              z={order.indexOf(s.id) + 1}
              onFocus={() => setOrder((o) => [...o.filter((x) => x !== s.id), s.id])}
              onChange={(r) => setLayout((l) => ({ ...l, [s.id]: r }))}
              onClose={() => props.onClose(s.id)}
            >
              {(size) => <Terminal sessionId={s.id} size={size} />}
            </TerminalCard>
          ))}
        </div>
      </div>
    </div>
  );
}
