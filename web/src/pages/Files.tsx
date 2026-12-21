import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { Button, Card, Collapsible, EmptyState, Notice, Page } from "../components/ui";
import { IconPencil, IconMove, IconTrash, IconPlus, IconRefresh, IconArrowUpRight } from "../components/icons";
import { IconFile, IconFolder } from "../components/icons";
import { formatSize, groupEntries, isTextFile, type FileEntry } from "../lib/fileGroups";
import { Markdown, isMarkdownPath } from "../components/Markdown";

type Listing = { root: string; path: string; entries: FileEntry[] };
type FileData = { path: string; content: string; modified: number };
type Action = "file" | "directory" | "rename" | "move" | null;

function parentOf(p: string) {
  return p.split("/").slice(0, -1).join("/");
}
function basename(p: string) {
  return p.split("/").at(-1) ?? "";
}
function breadcrumbs(p: string) {
  const bits = p ? p.split("/") : [];
  return ["", ...bits.map((_, i) => bits.slice(0, i + 1).join("/"))];
}

export function Files(props: { onDirtyChange: (dirty: boolean) => void }) {
  const [folder, setFolder] = useState("");
  const [listing, setListing] = useState<Listing | null>(null);
  const [opened, setOpened] = useState<FileData | null>(null);
  const [text, setText] = useState("");
  const [action, setAction] = useState<Action>(null);
  const [target, setTarget] = useState<FileEntry | null>(null);
  const [name, setName] = useState("");
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");
  const [mode, setMode] = useState<"read" | "edit">("read");
  const dirty = opened !== null && text !== opened.content;

  useEffect(() => {
    props.onDirtyChange(dirty);
    return () => props.onDirtyChange(false);
  }, [dirty, props]);

  async function load(path: string) {
    setNotice(null);
    try {
      const data = await api<Listing>(`/files?path=${encodeURIComponent(path)}`);
      setListing(data);
      setFolder(data.path);
    } catch (e) {
      setNotice({ tone: "error", text: (e as Error).message });
    }
  }

  useEffect(() => {
    void load("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function leaveEditor() {
    if (dirty && !window.confirm("Есть несохранённые правки. Закрыть файл?")) return false;
    setOpened(null);
    setText("");
    setAction(null);
    setTarget(null);
    return true;
  }

  async function navigate(path: string) {
    if (opened && !leaveEditor()) return;
    await load(path);
  }

  async function open(entry: FileEntry) {
    if (entry.kind === "directory") return navigate(entry.path);
    if (entry.kind !== "file") {
      setNotice({ tone: "error", text: "Ссылки и специальные файлы здесь не открываются." });
      return;
    }
    if (!isTextFile(entry.name)) {
      setNotice({ tone: "error", text: "Это не текстовый файл: редактор открывает только текст до 1 МБ." });
      return;
    }
    if (opened && !leaveEditor()) return;
    setNotice(null);
    try {
      const data = await api<FileData>(`/files/content?path=${encodeURIComponent(entry.path)}`);
      setOpened(data);
      setText(data.content);
      setMode("read");
    } catch (e) {
      setNotice({ tone: "error", text: (e as Error).message });
    }
  }

  async function save() {
    if (!opened) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await api<{ modified: number }>("/files/content", {
        method: "PUT",
        body: JSON.stringify({ path: opened.path, content: text, modified: opened.modified }),
      });
      setOpened({ ...opened, content: text, modified: result.modified });
      setMode("read");
      // load() сбрасывает уведомление, поэтому сначала обновляем список, потом пишем «сохранено»
      await load(folder);
      const at = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
      setNotice({ tone: "ok", text: `Сохранено в ${at}` });
    } catch (e) {
      setNotice({ tone: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function start(next: Action, entry: FileEntry | null = null) {
    const chosen = entry ?? (opened ? { name: basename(opened.path), path: opened.path, kind: "file" as const, size: 0, modified: 0 } : null);
    setTarget(chosen);
    setAction(next);
    setName(next === "rename" && chosen ? basename(chosen.path) : next === "move" && chosen ? chosen.path : "");
    setNotice(null);
  }

  async function perform() {
    if (!name.trim()) return setNotice({ tone: "error", text: "Укажи имя или путь." });
    setBusy(true);
    setNotice(null);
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
        if (opened?.path === target.path || opened?.path.startsWith(`${target.path}/`)) {
          setOpened(null);
          setText("");
        }
        await load(action === "move" ? parentOf(destination) : folder);
      }
      setAction(null);
      setTarget(null);
      setName("");
    } catch (e) {
      setNotice({ tone: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function remove(entry: FileEntry) {
    if (!window.confirm(`Удалить ${entry.kind === "directory" ? "папку со всем содержимым" : "файл"} «${entry.path}»? Отменить удаление нельзя.`)) return;
    setBusy(true);
    setNotice(null);
    try {
      await api("/files", { method: "DELETE", body: JSON.stringify({ path: entry.path }) });
      if (opened?.path === entry.path || opened?.path.startsWith(`${entry.path}/`)) {
        setOpened(null);
        setText("");
      }
      if (target?.path === entry.path) {
        setAction(null);
        setTarget(null);
      }
      await load(folder);
    } catch (e) {
      setNotice({ tone: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const entries = listing?.entries ?? [];
    const query = filter.trim().toLowerCase();
    return query ? entries.filter((e) => e.name.toLowerCase().includes(query)) : entries;
  }, [listing, filter]);

  const groups = useMemo(() => groupEntries(filtered), [filtered]);
  const total = listing?.entries.length ?? 0;

  return (
    <Page
      title="Файлы"
      subtitle={listing ? `${listing.root}` : "Только внутри папки проектов. Ссылки не открываются."}
      actions={
        <>
          <Button variant="primary" onClick={() => start("file")}>
            <IconPlus /> Файл
          </Button>
          <Button onClick={() => start("directory")}>
            <IconPlus /> Папка
          </Button>
          <Button variant="quiet" onClick={() => load(folder)}>
            <IconRefresh /> Обновить
          </Button>
        </>
      }
    >
      <nav className="crumbs" aria-label="Путь">
        {breadcrumbs(folder).map((p) => (
          <button key={p} onClick={() => navigate(p)}>
            {p ? basename(p) : "Проекты"}
          </button>
        ))}
      </nav>

      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}

      <div className={opened ? "files-layout open" : "files-layout"}>
        <Card className="files-browser">
          <div className="files-tools">
            <input
              className="filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Фильтр по имени"
              aria-label="Фильтр по имени"
            />
            <span className="muted">{filter ? `${filtered.length} из ${total}` : `${total} объектов`}</span>
            {folder && <Button onClick={() => navigate(parentOf(folder))}>↑ Выше</Button>}
          </div>

          {action && (
            <div className="file-form">
              <label>
                {action === "file"
                  ? "Новый файл"
                  : action === "directory"
                    ? "Новая папка"
                    : action === "rename"
                      ? `Новое имя: ${target?.path}`
                      : `Новый путь от папки проектов: ${target?.path}`}
                <input
                  aria-label="Имя или путь"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void perform()}
                  autoFocus
                />
              </label>
              <div className="form-actions">
                <Button variant="primary" busy={busy} onClick={perform}>
                  Готово
                </Button>
                <Button onClick={() => setAction(null)}>Отмена</Button>
              </div>
            </div>
          )}

          {groups.map((group) => (
            <Collapsible
              key={group.def.id}
              id={`files:${group.def.id}`}
              title={group.def.title}
              count={group.entries.length}
              defaultOpen={group.def.open}
              hint={group.def.hint}
            >
              <ul className="file-list">
                {group.entries.map((entry) => (
                  <li key={entry.path}>
                    <button className="file-entry" onClick={() => open(entry)}>
                      <span className="file-icon" aria-hidden="true">
                        {entry.kind === "directory" ? <IconFolder size={18} /> : entry.kind === "file" ? <IconFile size={18} /> : <IconArrowUpRight size={18} />}
                      </span>
                      <span className="file-name">{entry.name}</span>
                      {entry.kind === "file" && <span className="file-size muted">{formatSize(entry.size)}</span>}
                    </button>
                    <button className="file-item-action" title="Переименовать" aria-label={`Переименовать ${entry.name}`} onClick={() => start("rename", entry)}>
                      <IconPencil />
                    </button>
                    <button className="file-item-action" title="Переместить" aria-label={`Переместить ${entry.name}`} onClick={() => start("move", entry)}>
                      <IconMove />
                    </button>
                    <button className="file-item-action danger" title="Удалить" disabled={busy} aria-label={`Удалить ${entry.name}`} onClick={() => remove(entry)}>
                      <IconTrash />
                    </button>
                  </li>
                ))}
              </ul>
            </Collapsible>
          ))}

          {total === 0 && <EmptyState title="Папка пуста" hint="Создай файл или папку кнопками выше." />}
          {total > 0 && filtered.length === 0 && <EmptyState title="Ничего не найдено" hint="Измени фильтр." />}
        </Card>

        {opened && (
          <Card className="files-editor">
            <>
              <div className="files-editor-head">
                <button className="files-back" onClick={leaveEditor} aria-label="Вернуться к списку файлов">
                  <span aria-hidden="true">←</span> К списку
                </button>
                <strong title={opened.path}>
                  {opened.path}
                  {dirty ? " *" : ""}
                </strong>
              </div>
              <div className="files-modes" role="group" aria-label="Режим документа">
                <button aria-pressed={mode === "read"} className={mode === "read" ? "on" : ""} onClick={() => setMode("read")}>
                  Чтение
                </button>
                <button aria-pressed={mode === "edit"} className={mode === "edit" ? "on" : ""} onClick={() => setMode("edit")}>
                  Правка
                </button>
              </div>
              <div className="files-actions">
                <Button variant="primary" disabled={!dirty || busy} onClick={save}>
                  Сохранить
                </Button>
                <Button onClick={() => start("rename")}>Переименовать</Button>
                <Button onClick={() => start("move")}>Переместить</Button>
                <Button variant="danger" onClick={() => remove({ name: basename(opened.path), path: opened.path, kind: "file", size: 0, modified: 0 })}>
                  Удалить
                </Button>
              </div>
              {mode === "edit" ? (
                <textarea spellCheck={false} aria-label="Содержимое файла" value={text} onChange={(e) => setText(e.target.value)} />
              ) : isMarkdownPath(opened.path) ? (
                <article className="files-read">
                  <Markdown text={text} />
                </article>
              ) : (
                <pre className="files-read files-read-plain">{text}</pre>
              )}
            </>
          </Card>
        )}
      </div>
    </Page>
  );
}
