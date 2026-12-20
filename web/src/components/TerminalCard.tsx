import { useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { IconClose } from "./icons";

export interface CardRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Перемещаемая карточка с изменяемым размером (без сторонних библиотек).
export function TerminalCard(props: {
  title: string;
  badge?: string;
  rect: CardRect;
  zoom: number;
  onChange: (r: CardRect) => void;
  onFocus: () => void;
  onClose: () => void;
  z: number;
  subtitle?: string;
  /** Действие в заголовке карточки (например, кнопка подстановки пароля). */
  headerAction?: ReactNode;
  children: ReactNode;
}) {
  const { rect, zoom } = props;
  const drag = useRef<{ mode: "move" | "resize"; sx: number; sy: number; start: CardRect } | null>(null);
  const [, force] = useState(0);

  const begin = (mode: "move" | "resize") => (e: RPointerEvent) => {
    e.stopPropagation();
    props.onFocus();
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { mode, sx: e.clientX, sy: e.clientY, start: { ...rect } };
  };
  const move = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.sx) / zoom;
    const dy = (e.clientY - d.sy) / zoom;
    if (d.mode === "move") props.onChange({ ...d.start, x: d.start.x + dx, y: d.start.y + dy });
    else props.onChange({ ...d.start, w: Math.max(320, d.start.w + dx), h: Math.max(200, d.start.h + dy) });
  };
  const end = () => {
    drag.current = null;
    force((n) => n + 1);
  };

  // Семантический зум: при сильном отдалении карточка показывает только заголовок и статус.
  const compact = zoom < 0.5;

  return (
    <div
      className="term-card"
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: props.z }}
      onPointerDown={props.onFocus}
    >
      <div className="term-card-header" onPointerDown={begin("move")} onPointerMove={move} onPointerUp={end}>
        {props.badge && <span className="badge">{props.badge}</span>}
        <span className="grow">{props.title}</span>
        {props.headerAction && (
          <span className="term-card-action" onPointerDown={(e) => e.stopPropagation()}>
            {props.headerAction}
          </span>
        )}
        <button onPointerDown={(e) => e.stopPropagation()} onClick={props.onClose} title="Скрыть с холста" aria-label="Скрыть с холста">
          <IconClose size={18} />
        </button>
      </div>
      <div className="term-card-body">
        {/* Семантический зум: терминал остаётся смонтированным (сессия и ввод не теряются),
            но при сильном отдалении прячется за карточкой с названием. */}
        <div className="term-card-content" style={compact ? { display: "none" } : undefined}>
          {props.children}
        </div>
        {compact && (
          <div className="compact">
            {props.badge && <span className="badge">{props.badge}</span>}
            <span className="compact-title">{props.title}</span>
            {props.subtitle && <span className="muted">{props.subtitle}</span>}
            <span className="muted">Приблизь (зум &ge; 50%), чтобы работать с терминалом</span>
          </div>
        )}
      </div>
      <div className="term-card-resize" onPointerDown={begin("resize")} onPointerMove={move} onPointerUp={end} />
    </div>
  );
}

