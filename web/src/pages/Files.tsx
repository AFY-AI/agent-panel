import { useEffect, useState } from "react";
import { api } from "../api";

type Entry = { name: string; path: string; kind: "file" | "directory" | "link" | "other"; size: number; modified: number };
type Listing = { root: string; path: string; entries: Entry[] };
type FileData = { path: string; content: string; modified: number };
type Action = "file" | "directory" | "rename" | "move" | null;

function parentOf(p: string) { return p.split("/").slice(0, -1).join("/"); }
function basename(p: string) { return p.split("/").at(-1) ?? ""; }
function breadcrumbs(p: string) { const bits = p ? p.split("/") : []; return ["", ...bits.map((_, i) => bits.slice(0, i + 1).join("/"))]; }

export function Files({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const [folder, setFolder] = useState("");
  const [listing, setListing] = useState<Listing | null>(null);
  const [opened, setOpened] = useState<FileData | null>(null);
  const [text, setText] = useState("");
  const [action, setAction] = useState<Action>(null);
  const [target, setTarget] = useState<Entry | null>(null);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const dirty = opened !== null && text !== opened.content;
  useEffect(() => { onDirtyChange(dirty); return () => onDirtyChange(false); }, [dirty, onDirtyChange]);

  async function load(path: string) {
    setNotice("");
    try { const data = await api<Listing>(`/files?path=${encodeURIComponent(path)}`); setListing(data); setFolder(data.path); }
    catch (e) { setNotice((e as Error).message); }
  }
  useEffect(() => { void load(""); }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function leaveEditor() {
    if (dirty && !window.confirm("Есть несохранённые правки. Закрыть файл?")) return false;
    setOpened(null); setText(""); setAction(null); setTarget(null); return true;
  }
  async function navigate(path: string) { if (opened && !leaveEditor()) return; await load(path); }
  async function open(entry: Entry) {
    if (entry.kind === "directory") return navigate(entry.path);
    if (entry.kind !== "file") { setNotice("Ссылки и специальные файлы здесь не открываются."); return; }
    if (opened && !leaveEditor()) return;
    setNotice("");
    try { const data = await api<FileData>(`/files/content?path=${encodeURIComponent(entry.path)}`); setOpened(data); setText(data.content); }
    catch (e) { setNotice((e as Error).message); }
  }
  async function save() {
    if (!opened) return;
    setBusy(true); setNotice("");
    try {
      const result = await api<{ modified: number }>("/files/content", { method: "PUT", body: JSON.stringify({ path: opened.path, content: text, modified: opened.modified }) });
      setOpened({ ...opened, content: text, modified: result.modified }); setNotice("Сохранено"); await load(folder);
    } catch (e) { setNotice((e as Error).message); }
    finally { setBusy(false); }
  }
  function start(next: Action, entry: Entry | null = null) {
    const chosen = entry ?? (opened ? { name: basename(opened.path), path: opened.path, kind: "file" as const, size: 0, modified: 0 } : null);
    setTarget(chosen); setAction(next);
    setName(next === "rename" && chosen ? basename(chosen.path) : next === "move" && chosen ? chosen.path : "");
    setNotice("");
  }
  async function perform() {
    if (!name.trim()) return setNotice("Укажи имя или путь.");
    setBusy(true); setNotice("");
    try {
      if (action === "file" || action === "directory") {
        const path = folder ? `${folder}/${name}` : name;
        await api("/files", { method: "POST", body: JSON.stringify({ path, kind: action }) });
        await load(folder);
        if (action === "file") await open({ name, path, kind: "file", size: 0, modified: 0 });
      } else if (target && action) {
        if (dirty && opened?.path === target.path && !window.confirm("Несохранённые правки будут потеряны. Продолжить?")) return;
        const destination = action === "rename" ? (parentOf(target.path) ? `${parentOf(target.path)}/${name}` : name) : name;
        await api("/files/move", { method: "POST", body: JSON.stringify({ path: target.path, destination }) });
        if (opened?.path === target.path || opened?.path.startsWith(`${target.path}/`)) { setOpened(null); setText(""); }
        await load(action === "move" ? parentOf(destination) : folder);
      }
      setAction(null); setTarget(null); setName("");
    } catch (e) { setNotice((e as Error).message); }
    finally { setBusy(false); }
  }
  async function remove(entry: Entry) {
    if (!window.confirm(`Удалить ${entry.kind === "directory" ? "папку со всем содержимым" : "файл"} «${entry.path}»? Отменить удаление нельзя.`)) return;
    setBusy(true); setNotice("");
    try {
      await api("/files", { method: "DELETE", body: JSON.stringify({ path: entry.path }) });
      if (opened?.path === entry.path || opened?.path.startsWith(`${entry.path}/`)) { setOpened(null); setText(""); }
      if (target?.path === entry.path) { setAction(null); setTarget(null); }
      await load(folder);
    } catch (e) { setNotice((e as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="files-page">
    <header className="files-heading"><div><h2>Файлы</h2><p className="muted">Только внутри папки проектов. Ссылки не открываются.</p></div><button onClick={() => load(folder)}>Обновить</button></header>
    <nav className="crumbs" aria-label="Путь">{breadcrumbs(folder).map((p) => <button key={p} onClick={() => navigate(p)}>{p ? basename(p) : "Проекты"}</button>)}</nav>
    {notice && <p className={notice === "Сохранено" ? "muted files-notice" : "error files-notice"} role="status">{notice}</p>}
    <div className="files-layout">
      <section className="card files-browser">
        <div className="files-actions"><button onClick={() => start("file")}>+ Файл</button><button onClick={() => start("directory")}>+ Папка</button>{folder && <button onClick={() => navigate(parentOf(folder))}>↑ Выше</button>}</div>
        {action && <div className="file-form"><label>{action === "file" ? "Новый файл" : action === "directory" ? "Новая папка" : action === "rename" ? `Новое имя: ${target?.path}` : `Новый путь от папки проектов: ${target?.path}`}<input aria-label="Имя или путь" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === "Enter" && void perform()} autoFocus /></label><div><button disabled={busy} onClick={perform}>Готово</button><button onClick={() => setAction(null)}>Отмена</button></div></div>}
        <ul className="file-list">{listing?.entries.map(e => <li key={e.path}><button className="file-entry" onClick={() => open(e)}><span aria-hidden="true">{e.kind === "directory" ? "▣" : e.kind === "file" ? "▤" : "↗"}</span><span>{e.name}</span></button><button className="file-item-action" aria-label={`Переименовать ${e.name}`} onClick={() => start("rename", e)}>Имя</button><button className="file-item-action" aria-label={`Переместить ${e.name}`} onClick={() => start("move", e)}>→</button><button className="file-delete danger" disabled={busy} aria-label={`Удалить ${e.name}`} onClick={() => remove(e)}>×</button></li>)}</ul>
        {listing?.entries.length === 0 && <p className="muted">Папка пуста.</p>}
      </section>
      <section className="card files-editor">
        {opened ? <><div className="files-editor-head"><strong title={opened.path}>{opened.path}{dirty ? " *" : ""}</strong><button onClick={leaveEditor}>Закрыть</button></div><div className="files-actions"><button disabled={!dirty || busy} onClick={save}>Сохранить</button><button onClick={() => start("rename")}>Переименовать</button><button onClick={() => start("move")}>Переместить</button><button className="danger" onClick={() => remove({ name: basename(opened.path), path: opened.path, kind: "file", size: 0, modified: 0 })}>Удалить</button></div><textarea spellCheck={false} aria-label="Содержимое файла" value={text} onChange={e => setText(e.target.value)} /></> : <p className="muted">Выбери текстовый файл для просмотра и редактирования. До 1 МБ.</p>}
      </section>
    </div>
  </div>;
}
