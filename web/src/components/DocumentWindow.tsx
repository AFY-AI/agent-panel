import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { Markdown, isMarkdownPath } from "./Markdown";
import { Button, Notice } from "./ui";
import { IconClose } from "./icons";
import { useIsMobile } from "../useIsMobile";

// Черновики живут в памяти вкладки: переключился на другой раздел панели и вернулся —
// правки на месте, пока окно не закрыли сохранением или выбросом.
const drafts = new Map<string, string>();

// Шапка файла — это метки и служебные поля, а не текст документа: в чтении её не показываем,
// в правке показываем целиком, иначе сохранение стёрло бы метки.
const stripFrontmatter = (text: string) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");

const MIN_W = 320;
const MIN_H = 220;

type Rect = { x: number; y: number; w: number; h: number };
type FileData = { path: string; content: string; modified: number };

export function DocumentWindow(props: { path: string; tags?: string[]; onClose: () => void }) {
  const mobile = useIsMobile();
  const [data, setData] = useState<FileData | null>(null);
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"read" | "edit">("read");
  // Предпросмотр в правке: тот же рендер, что в чтении, по текущему тексту без сохранения.
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [ask, setAsk] = useState(false);
  const [restored, setRestored] = useState(false);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const rect = useRef<Rect | null>(null);
  const dirty = data !== null && text !== data.content;

  const load = useCallback(async () => {
    setError("");
    try {
      const file = await api<FileData>(`/files/content?path=${encodeURIComponent(props.path)}`);
      setData(file);
      const draft = drafts.get(props.path);
      if (draft !== undefined && draft !== file.content) {
        setText(draft);
        setMode("edit");
        setRestored(true);
      } else {
        setText(file.content);
        setRestored(false);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, [props.path]);

  useEffect(() => {
    void load();
  }, [load]);

  // Черновик: пока окно открыто, набранное лежит в памяти вкладки.
  useEffect(() => {
    if (!data) return;
    if (text !== data.content) drafts.set(props.path, text);
    else drafts.delete(props.path);
  }, [text, data, props.path]);

  const save = useCallback(async () => {
    if (!data) return false;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ modified: number }>("/files/content", {
        method: "PUT",
        body: JSON.stringify({ path: data.path, content: text, modified: data.modified }),
      });
      setData({ ...data, content: text, modified: result.modified });
      drafts.delete(props.path);
      setMode("read");
      setRestored(false);
      const at = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
      setSaved(`Сохранено в ${at}`);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, [data, text, props.path]);

  const requestClose = () => {
    if (dirty) {
      setAsk(true);
      return;
    }
    drafts.delete(props.path);
    props.onClose();
  };

  const discard = () => {
    drafts.delete(props.path);
    props.onClose();
  };

  // ---------- перетаскивание и растягивание окна ----------
  const apply = () => {
    const el = frameRef.current;
    const r = rect.current;
    if (!el || !r) return;
    el.style.left = `${r.x}px`;
    el.style.top = `${r.y}px`;
    el.style.width = `${r.w}px`;
    el.style.height = `${r.h}px`;
  };

  const capture = () => {
    const el = frameRef.current;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) return null;
    const p = parent.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    rect.current = { x: b.left - p.left, y: b.top - p.top, w: b.width, h: b.height };
    return { parent: { w: p.width, h: p.height } };
  };

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mobile || e.button !== 0) return;
    const head = e.currentTarget;
    const box = capture();
    if (!box) return;
    head.setPointerCapture(e.pointerId);
    const from = { px: e.clientX, py: e.clientY, x: rect.current!.x, y: rect.current!.y };
    const move = (ev: PointerEvent) => {
      const r = rect.current!;
      r.x = Math.min(Math.max(from.x + ev.clientX - from.px, -r.w + 140), box.parent.w - 140);
      r.y = Math.min(Math.max(from.y + ev.clientY - from.py, 0), box.parent.h - 56);
      apply();
    };
    const up = () => {
      head.removeEventListener("pointermove", move);
      head.removeEventListener("pointerup", up);
    };
    head.addEventListener("pointermove", move);
    head.addEventListener("pointerup", up);
    e.stopPropagation();
  };

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mobile || e.button !== 0) return;
    const handle = e.currentTarget;
    const box = capture();
    if (!box) return;
    handle.setPointerCapture(e.pointerId);
    const from = { px: e.clientX, py: e.clientY, w: rect.current!.w, h: rect.current!.h };
    const move = (ev: PointerEvent) => {
      const r = rect.current!;
      r.w = Math.min(Math.max(from.w + ev.clientX - from.px, MIN_W), box.parent.w - Math.max(r.x, 0));
      r.h = Math.min(Math.max(from.h + ev.clientY - from.py, MIN_H), box.parent.h - Math.max(r.y, 0));
      apply();
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    e.stopPropagation();
  };

  const name = props.path.split("/").at(-1) ?? props.path;

  return (
    <div
      className={mobile ? "dw full" : "dw"}
      ref={frameRef}
      onPointerDown={(e) => e.stopPropagation()}
      role="dialog"
      aria-label={`Документ ${name}`}
    >
      <div className="dw-head" onPointerDown={startDrag}>
        <div className="dw-title">
          <strong>{name}</strong>
          <span className="dw-path muted" title={props.path}>
            {props.path}
          </span>
          {props.tags && props.tags.length > 0 && (
            <span className="dw-tags">
              {props.tags.map((tag) => (
                <span className="dw-tag" key={tag}>
                  {tag}
                </span>
              ))}
            </span>
          )}
        </div>
        <div className="dw-head-actions">
          {dirty && <span className="dw-dot" title="Есть несохранённые правки" />}
          <button className="dw-close" onClick={requestClose} aria-label="Закрыть документ">
            <IconClose size={18} />
          </button>
        </div>
      </div>

      <div className="dw-bar">
        <div className="files-modes" role="group" aria-label="Режим документа">
          <button aria-pressed={mode === "read"} className={mode === "read" ? "on" : ""} onClick={() => setMode("read")}>
            Чтение
          </button>
          <button aria-pressed={mode === "edit"} className={mode === "edit" ? "on" : ""} onClick={() => setMode("edit")}>
            Правка
          </button>
        </div>
        {mode === "edit" && data && isMarkdownPath(data.path) && (
          <button className={`dw-preview${preview ? " on" : ""}`} aria-pressed={preview} onClick={() => setPreview((v) => !v)}>
            Предпросмотр
          </button>
        )}
        <span className="spacer" />
        <span className="dw-state muted">{saved && !dirty ? saved : dirty ? "не сохранено" : ""}</span>
        <Button variant="primary" disabled={!dirty || busy} busy={busy} onClick={() => void save()}>
          Сохранить
        </Button>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {restored && !error && <Notice tone="ok">Восстановлен несохранённый черновик</Notice>}

      {ask && (
        <div className="dw-ask">
          <span>Есть несохранённые правки.</span>
          <span className="spacer" />
          <Button variant="primary" busy={busy} onClick={() => void save().then((ok) => ok && props.onClose())}>
            Сохранить
          </Button>
          <Button variant="danger" onClick={discard}>
            Выбросить
          </Button>
          <Button variant="quiet" onClick={() => setAsk(false)}>
            Отмена
          </Button>
        </div>
      )}

      <div className="dw-body">
        {!data && !error && <p className="muted">Читаю файл…</p>}
        {data && mode === "edit" && preview && isMarkdownPath(data.path) && (
          <article className="dw-read md dw-preview-body">
            <Markdown text={stripFrontmatter(text)} />
          </article>
        )}
        {data && mode === "edit" && !preview && (
          <textarea
            className="dw-text"
            spellCheck={false}
            aria-label="Содержимое файла"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setSaved("");
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                if (dirty) void save();
              }
            }}
          />
        )}
        {data && mode === "read" &&
          (isMarkdownPath(data.path) ? (
            <article className="dw-read md">
              <Markdown text={stripFrontmatter(text)} />
            </article>
          ) : (
            <pre className="dw-read dw-plain">{stripFrontmatter(text)}</pre>
          ))}
      </div>

      {!mobile && <div className="dw-resize" onPointerDown={startResize} title="Потяни, чтобы изменить размер" />}
    </div>
  );
}
