import { useCallback, useEffect, useRef, type ReactNode } from "react";
import type { ProjectGraph } from "../lib/projectGraph";
import {
  FRAME_HEAD,
  NODE_H,
  NODE_W,
  frameSize,
  layoutBounds,
  nodePosition,
  type FramePos,
  type TreeFile,
  type TreeFolder,
} from "../lib/projectTree";

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 2;
const FIT_PAD = 28;
// Масштаб, с которого открывается карта на телефоне: рамка читается, но видно, что холст больше экрана.
const MOBILE_OPEN_ZOOM = 0.6;

type Props = {
  folders: TreeFolder[];
  frames: Record<string, FramePos>;
  onMove: (key: string, pos: FramePos) => void;
  onArrange: () => void;
  onOpenNode: (file: TreeFile) => void;
  graph: ProjectGraph;
  selected: string | null;
  activeTag: string | null;
  onSelect: (path: string | null) => void;
  /** Слой поверх холста: окно документа. */
  children?: ReactNode;
};

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/**
 * Холст проекта: рамки папок с узлами документов.
 * Панорама и масштаб живут в ref и применяются прямо к DOM: 301 узел не перерисовывается
 * на каждый пиксель перетаскивания. React обновляется только когда двигается рамка или меняется раскладка.
 */
export function ProjectCanvas({ folders, frames, onMove, onArrange, onOpenNode, graph, selected, activeTag, onSelect, children }: Props) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const zoomLabelRef = useRef<HTMLSpanElement | null>(null);
  const view = useRef({ x: 0, y: 0, z: 1 });

  const foldersRef = useRef(folders);
  const framesRef = useRef(frames);
  foldersRef.current = folders;
  framesRef.current = frames;

  const apply = useCallback(() => {
    const world = worldRef.current;
    if (!world) return;
    const { x, y, z } = view.current;
    world.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${z})`;
    if (zoomLabelRef.current) zoomLabelRef.current.textContent = `${Math.round(z * 100)}%`;
  }, []);

  const fit = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const box = layoutBounds(foldersRef.current, framesRef.current);
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    const z = clampZoom(Math.min((vw - FIT_PAD * 2) / box.w, (vh - FIT_PAD * 2) / box.h));
    view.current = {
      z,
      x: (vw - box.w * z) / 2 - box.x * z,
      y: (vh - box.h * z) / 2 - box.y * z,
    };
    apply();
  }, [apply]);

  // Первый показ проекта. На широком экране — сразу по размеру экрана; на телефоне
  // карта из трёх сотен узлов в размер экрана превращается в точку, поэтому там
  // открываем верхний левый угол в читаемом масштабе, а «по размеру экрана» остаётся кнопкой.
  // Масштаб выставляется один раз за открытие: обновление дерева на лету не должно
  // сбрасывать то, куда человек уже уехал.
  const fittedFor = useRef(false);
  useEffect(() => {
    if (folders.length === 0 || fittedFor.current) return;
    fittedFor.current = true;
    const viewport = viewportRef.current;
    const box = layoutBounds(foldersRef.current, framesRef.current);
    const narrow = viewport ? viewport.clientWidth < 768 : false;
    const fitZoom = viewport ? clampZoom(Math.min((viewport.clientWidth - FIT_PAD * 2) / box.w, (viewport.clientHeight - FIT_PAD * 2) / box.h)) : 1;
    if (narrow && fitZoom < MOBILE_OPEN_ZOOM) {
      view.current = { z: MOBILE_OPEN_ZOOM, x: FIT_PAD - box.x * MOBILE_OPEN_ZOOM, y: FIT_PAD - box.y * MOBILE_OPEN_ZOOM };
      apply();
      return;
    }
    fit();
  }, [folders, fit, apply]);

  useEffect(() => {
    apply();
  }, [apply]);

  const zoomAt = useCallback(
    (clientX: number, clientY: number, factor: number) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const rect = viewport.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const { x, y, z } = view.current;
      const next = clampZoom(z * factor);
      if (next === z) return;
      const wx = (px - x) / z;
      const wy = (py - y) / z;
      view.current = { z: next, x: px - wx * next, y: py - wy * next };
      apply();
    },
    [apply],
  );

  const zoomCenter = useCallback(
    (factor: number) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const rect = viewport.getBoundingClientRect();
      zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
    },
    [zoomAt],
  );

  // ---------- жесты: панорама одним пальцем, щипок двумя ----------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pan = useRef<{ x: number; y: number; viewX: number; viewY: number; moved: boolean } | null>(null);
  const pinch = useRef<{ dist: number; mx: number; my: number; z: number; viewX: number; viewY: number } | null>(null);

  // Захват указателя берём только когда человек реально поехал: иначе обычный клик
  // по узлу не дойдёт до кнопки документа.
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) {
      pan.current = { x: e.clientX, y: e.clientY, viewX: view.current.x, viewY: view.current.y, moved: false };
      pinch.current = null;
    } else if (pointers.current.size === 2) {
      viewport.setPointerCapture(e.pointerId);
      viewport.classList.add("is-panning");
      const [a, b] = [...pointers.current.values()];
      pinch.current = {
        dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        mx: (a.x + b.x) / 2,
        my: (a.y + b.y) / 2,
        z: view.current.z,
        viewX: view.current.x,
        viewY: view.current.y,
      };
      pan.current = null;
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const viewport = viewportRef.current;
    if (!viewport) return;

    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const rect = viewport.getBoundingClientRect();
      const start = pinch.current;
      const next = clampZoom(start.z * (dist / start.dist));
      const wx = (start.mx - rect.left - start.viewX) / start.z;
      const wy = (start.my - rect.top - start.viewY) / start.z;
      view.current = { z: next, x: mx - rect.left - wx * next, y: my - rect.top - wy * next };
      apply();
      return;
    }

    if (pan.current) {
      const dx = e.clientX - pan.current.x;
      const dy = e.clientY - pan.current.y;
      if (!pan.current.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        pan.current.moved = true;
        viewport.setPointerCapture(e.pointerId);
        viewport.classList.add("is-panning");
      }
      view.current = { z: view.current.z, x: pan.current.viewX + dx, y: pan.current.viewY + dy };
      apply();
    }
  };

  const endPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasPanning = pan.current?.moved ?? false;
    const target = e.target as HTMLElement;
    pointers.current.delete(e.pointerId);
    if (!wasPanning && (target === viewportRef.current || target === worldRef.current)) onSelect(null);
    const viewport = viewportRef.current;
    if (pointers.current.size === 0) {
      pan.current = null;
      pinch.current = null;
      viewport?.classList.remove("is-panning");
    } else if (pointers.current.size === 1) {
      const [only] = [...pointers.current.values()];
      pan.current = { x: only.x, y: only.y, viewX: view.current.x, viewY: view.current.y, moved: true };
      pinch.current = null;
    }
  };

  // Колесо: панорама; ctrl/⌘ (и щипок на тачпаде) — масштаб. Слушатель не passive: нужен preventDefault.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.0025));
        return;
      }
      view.current = {
        z: view.current.z,
        x: view.current.x - event.deltaX,
        y: view.current.y - event.deltaY,
      };
      apply();
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [apply, zoomAt]);

  // ---------- перетаскивание рамки ----------
  const drag = useRef<{ key: string; el: HTMLElement; startX: number; startY: number; origin: FramePos } | null>(null);

  const onHeadDown = (e: React.PointerEvent<HTMLDivElement>, key: string) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const head = e.currentTarget;
    const el = head.closest(".pc-frame") as HTMLElement | null;
    if (!el) return;
    e.stopPropagation();
    head.setPointerCapture(e.pointerId);
    drag.current = { key, el, startX: e.clientX, startY: e.clientY, origin: framesRef.current[key] ?? { x: 0, y: 0 } };
    el.classList.add("is-dragging");
  };

  const onHeadMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    const z = view.current.z;
    state.el.style.left = `${state.origin.x + (e.clientX - state.startX) / z}px`;
    state.el.style.top = `${state.origin.y + (e.clientY - state.startY) / z}px`;
  };

  const onHeadUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    state.el.classList.remove("is-dragging");
    const z = view.current.z;
    onMove(state.key, {
      x: Math.round(state.origin.x + (e.clientX - state.startX) / z),
      y: Math.round(state.origin.y + (e.clientY - state.startY) / z),
    });
  };

  // Геометрия для линий: узлы в мировых координатах, связи — из graph.
  const nodeBoxes = new Map<string, { x: number; y: number; key: string }>();
  for (const folder of folders) {
    const pos = frames[folder.key];
    if (!pos) continue;
    const size = frameSize(folder.files.length);
    folder.files.forEach((file, index) => {
      const at = nodePosition(index, size.cols);
      nodeBoxes.set(file.path, { x: pos.x + at.x, y: pos.y + at.y, key: folder.key });
    });
  }
  const center = (x: number, y: number, w: number, h: number) => ({ x: x + w / 2, y: y + h / 2 });
  const box = layoutBounds(folders, frames);
  const frameCenters = new Map<string, { x: number; y: number }>();
  for (const folder of folders) {
    const pos = frames[folder.key];
    if (!pos) continue;
    const size = frameSize(folder.files.length);
    frameCenters.set(folder.key, center(pos.x, pos.y, size.w, size.h));
  }
  const innerEdges = (key: string) => {
    const frame = frames[key] ?? { x: 0, y: 0 };
    return graph.edges
      .filter((edge) => edge.fromKey === key && edge.toKey === key)
      .map((edge) => {
        const a = nodeBoxes.get(edge.from);
        const b = nodeBoxes.get(edge.to);
        if (!a || !b) return null;
        // Если узлы стоят друг под другом, линия идёт сверху вниз, иначе — слева направо.
        const vertical = Math.abs(a.y - b.y) > Math.abs(a.x - b.x);
        const ax = a.x - frame.x;
        const ay = a.y - frame.y;
        const bx = b.x - frame.x;
        const by = b.y - frame.y;
        const forward = vertical ? ay <= by : ax <= bx;
        return {
          id: `${edge.from}->${edge.to}`,
          vertical,
          x1: vertical ? ax + NODE_W / 2 : forward ? ax + NODE_W : ax,
          y1: vertical ? (forward ? ay + NODE_H : ay) : ay + NODE_H / 2,
          x2: vertical ? bx + NODE_W / 2 : forward ? bx : bx + NODE_W,
          y2: vertical ? (forward ? by : by + NODE_H) : by + NODE_H / 2,
        };
      })
      .filter((edge): edge is { id: string; vertical: boolean; x1: number; y1: number; x2: number; y2: number } => edge !== null);
  };

  return (
    <div className="pc-viewport" ref={viewportRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endPointer} onPointerCancel={endPointer}>
      <div className="pc-world" ref={worldRef}>
        {graph.frameEdges.length > 0 && (
          <svg className="pc-frame-edges" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} aria-hidden="true">
            {graph.frameEdges.map((edge) => {
              const a = frameCenters.get(edge.a);
              const b = frameCenters.get(edge.b);
              if (!a || !b) return null;
              return <line key={`${edge.a}|${edge.b}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="pc-edge-frame" />;
            })}
          </svg>
        )}
        {folders.map((folder) => {
          const pos = frames[folder.key] ?? { x: 0, y: 0 };
          const size = frameSize(folder.files.length);
          return (
            <div className="pc-frame" key={folder.key} style={{ left: pos.x, top: pos.y, width: size.w, height: size.h }}>
              <div className="pc-frame-head" onPointerDown={(e) => onHeadDown(e, folder.key)} onPointerMove={onHeadMove} onPointerUp={onHeadUp} onPointerCancel={onHeadUp}>
                <span className="pc-frame-title" title={folder.title}>
                  {folder.title}
                </span>
                <span className="pc-frame-count">{folder.files.length}</span>
              </div>
              {folder.files.length > 1 && innerEdges(folder.key).length > 0 && (
                <svg className="pc-node-edges" viewBox={`0 0 ${size.w} ${size.h}`} width={size.w} height={size.h} aria-hidden="true">
                  {innerEdges(folder.key).map((edge) => (
                    <path
                      key={edge.id}
                      d={
                        edge.vertical
                          ? `M ${edge.x1} ${edge.y1} C ${edge.x1} ${edge.y1 + 24}, ${edge.x2} ${edge.y2 - 24}, ${edge.x2} ${edge.y2}`
                          : `M ${edge.x1} ${edge.y1} C ${edge.x1 + 40} ${edge.y1}, ${edge.x2 - 40} ${edge.y2}, ${edge.x2} ${edge.y2}`
                      }
                      className="pc-edge-node"
                    />
                  ))}
                </svg>
              )}
              {folder.files.map((file, index) => {
                const at = nodePosition(index, size.cols);
                return (
                  <button
                    type="button"
                    className={`pc-node${selected === file.path ? " is-selected" : ""}${activeTag ? (file.tags.includes(activeTag) ? " is-hit" : " is-dim") : ""}`}
                    key={file.path}
                    title={file.path}
                    data-linked={graph.linked.has(file.path) ? "1" : undefined}
                    style={{ left: at.x, top: at.y, width: NODE_W, height: NODE_H }}
                    onClick={() => {
                      onSelect(file.path);
                      onOpenNode(file);
                    }}
                  >
                    {file.label}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>

      <div className="pc-controls" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" className="pc-ctl" onClick={() => zoomCenter(1 / 1.25)} aria-label="Уменьшить масштаб">
          −
        </button>
        <span className="pc-zoom" ref={zoomLabelRef}>
          100%
        </span>
        <button type="button" className="pc-ctl" onClick={() => zoomCenter(1.25)} aria-label="Увеличить масштаб">
          +
        </button>
        <button type="button" className="pc-ctl wide" onClick={fit} title="По размеру экрана">
          <span className="long">по размеру экрана</span>
          <span className="short">по размеру</span>
        </button>
        <button type="button" className="pc-ctl wide" onClick={onArrange} title="Разложить автоматически">
          <span className="long">разложить автоматически</span>
          <span className="short">разложить</span>
        </button>
      </div>

      {children}

      <p className="pc-hint">Рамку тяни за заголовок. Колесо — панорама, ctrl+колесо или щипок — масштаб.</p>
    </div>
  );
}
