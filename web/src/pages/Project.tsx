import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { DocumentWindow } from "../components/DocumentWindow";
import { buildGraph, type ProjectGraph } from "../lib/projectGraph";
import { ProjectCanvas } from "../components/ProjectCanvas";
import { Button, EmptyState, Notice } from "../components/ui";
import { IconFolder, IconRefresh } from "../components/icons";
import {
  autoArrange,
  loadProjectTree,
  mergePositions,
  readLayout,
  writeLayout,
  type FramePos,
  type ProjectTree,
  type TreeFile,
  type TreeFolder,
} from "../lib/projectTree";

const STORE_KEY = "agent-panel-project";

// Кэш на время жизни вкладки браузера: возврат на «Проект» показывает карту сразу,
// а свежие папки подтягиваются следом. Иначе каждый переход по вкладкам — это снова
// полсотни запросов к серверу и две секунды ожидания.
const cache = new Map<string, { tree: ProjectTree; frames: Record<string, FramePos> }>();

type Listing = { root: string; path: string; entries: { name: string; path: string; kind: string }[] };

function basename(path: string) {
  return path.split("/").filter(Boolean).at(-1) ?? "проект";
}

/** Выбор папки проекта: только папки, с хлебными крошками от корня панели. */
function FolderPicker(props: { start: string; onPick: (path: string) => void; onCancel: () => void }) {
  const [path, setPath] = useState(props.start);
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    api<Listing>(`/files?path=${encodeURIComponent(path)}`)
      .then((data) => {
        if (!alive) return;
        setListing(data);
        setError("");
      })
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [path]);

  const crumbs = ["", ...path.split("/").filter(Boolean).map((_, i, all) => all.slice(0, i + 1).join("/"))];
  const dirs = (listing?.entries ?? []).filter((e) => e.kind === "directory");

  return (
    <div className="pc-picker-backdrop" onClick={props.onCancel}>
      <div className="pc-picker" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Папка проекта">
        <div className="pc-picker-head">
          <strong>Папка проекта</strong>
          <Button variant="quiet" onClick={props.onCancel}>
            Отмена
          </Button>
        </div>
        <div className="crumbs">
          {crumbs.map((crumb, i) => (
            <button key={crumb || "root"} onClick={() => setPath(crumb)} disabled={i === crumbs.length - 1}>
              {crumb ? crumb.split("/").at(-1) : "корень"}
            </button>
          ))}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <ul className="pc-picker-list">
          {path !== "" && (
            <li>
              <button className="pc-picker-item" onClick={() => setPath(path.split("/").slice(0, -1).join("/"))}>
                <IconFolder size={16} /> <span className="muted">Выше</span>
              </button>
            </li>
          )}
          {dirs.map((dir) => (
            <li key={dir.path}>
              <button className="pc-picker-item" onClick={() => setPath(dir.path)}>
                <IconFolder size={16} /> <span>{dir.name}</span>
              </button>
            </li>
          ))}
          {dirs.length === 0 && !error && <li className="muted pc-picker-empty">Вложенных папок нет</li>}
        </ul>
        <div className="pc-picker-foot">
          <span className="muted">{path || "корень"}</span>
          <Button variant="primary" onClick={() => props.onPick(path)}>
            Открыть холст
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Связи выбранного узла: с кем он связан и из какой папки тот документ. */
function LinksPanel(props: { path: string; folders: TreeFolder[]; graph: ProjectGraph; onClose: () => void }) {
  const index = new Map<string, { file: TreeFile; frame: number; folder: string }>();
  props.folders.forEach((folder, frame) => {
    for (const file of folder.files) index.set(file.path, { file, frame: frame + 1, folder: folder.title });
  });
  const self = index.get(props.path);
  const outgoing = props.graph.outgoing.get(props.path) ?? [];
  const incoming = props.graph.incoming.get(props.path) ?? [];
  const row = (edge: { to: string; from: string; cross: boolean }, direction: "out" | "in") => {
    const target = index.get(direction === "out" ? edge.to : edge.from);
    if (!target) return null;
    return (
      <li key={`${direction}:${target.file.path}`}>
        <span className="pc-link-frame">{target.frame}</span>
        <span className="pc-link-name">{target.file.label}</span>
        <span className="pc-link-folder muted">{target.folder}</span>
        {edge.cross && <span className="pc-link-cross">другая папка</span>}
      </li>
    );
  };
  return (
    <aside className="pc-links" aria-label="Связи документа">
      <div className="pc-links-head">
        <div className="pc-links-title">
          <strong>{self?.file.label ?? props.path}</strong>
          <span className="muted">
            папка {self?.frame ?? "—"} · {self?.folder ?? ""}
          </span>
        </div>
        <button className="pc-links-close" onClick={props.onClose} aria-label="Скрыть связи">
          ×
        </button>
      </div>
      {outgoing.length + incoming.length === 0 ? (
        <p className="pc-links-empty muted">Явных ссылок в тексте нет.</p>
      ) : (
        <>
          {outgoing.length > 0 && (
            <>
              <h3 className="pc-links-sub">Ссылается на</h3>
              <ul className="pc-links-list">{outgoing.map((edge) => row(edge, "out"))}</ul>
            </>
          )}
          {incoming.length > 0 && (
            <>
              <h3 className="pc-links-sub">Ссылаются сюда</h3>
              <ul className="pc-links-list">{incoming.map((edge) => row(edge, "in"))}</ul>
            </>
          )}
        </>
      )}
    </aside>
  );
}

export function Project() {
  const [project, setProject] = useState<string | null>(() => localStorage.getItem(STORE_KEY));
  const [tree, setTree] = useState<ProjectTree | null>(null);
  const [frames, setFrames] = useState<Record<string, FramePos>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<"idle" | "saving" | "ok" | "fail">("idle");
  const [picking, setPicking] = useState(false);
  const [opened, setOpened] = useState<TreeFile | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [activeTag, setActiveTag] = useState<string | null>(null);

  const saveTimer = useRef<number | null>(null);
  const pending = useRef<{ project: string; frames: Record<string, FramePos> } | null>(null);

  const flush = useCallback(async () => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const job = pending.current;
    if (!job) return;
    pending.current = null;
    setSaved("saving");
    try {
      await writeLayout(job.project, { version: 1, frames: job.frames });
      setSaved("ok");
    } catch {
      setSaved("fail");
    }
  }, []);

  const scheduleSave = useCallback(
    (target: string, next: Record<string, FramePos>) => {
      pending.current = { project: target, frames: next };
      setSaved("saving");
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => void flush(), 500);
    },
    [flush],
  );

  const load = useCallback(async (path: string) => {
    const cached = cache.get(path);
    if (cached) {
      setTree(cached.tree);
      setFrames(cached.frames);
    }
    setLoading(true);
    setError("");
    try {
      const nextTree = await loadProjectTree(path);
      const layout = await readLayout(path);
      // Сохранённая раскладка главнее; первый заход в папку раскладываем автоматически.
      const nextFrames = layout ? mergePositions(nextTree.folders, layout.frames) : autoArrange(nextTree.folders);
      cache.set(path, { tree: nextTree, frames: nextFrames });
      setTree(nextTree);
      setFrames(nextFrames);
      if (!layout) {
        // Первый заход в папку: раскладываем и сразу сохраняем, чтобы следующий заход был тем же.
        pending.current = { project: path, frames: nextFrames };
        void flush();
      } else {
        setSaved("idle");
      }
    } catch (e) {
      setError((e as Error).message);
      setTree(null);
    } finally {
      setLoading(false);
    }
  }, [flush]);

  useEffect(() => {
    if (project) void load(project);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  const choose = (path: string) => {
    setPicking(false);
    localStorage.setItem(STORE_KEY, path);
    if (path === project) void load(path);
    else setProject(path);
  };

  const graph = useMemo(() => (tree ? buildGraph(tree.folders) : null), [tree]);

  const onMove = (key: string, pos: FramePos) => {
    const next = { ...frames, [key]: pos };
    setFrames(next);
    if (project) {
      const entry = cache.get(project);
      if (entry) entry.frames = next;
      scheduleSave(project, next);
    }
  };

  const onArrange = () => {
    if (!tree) return;
    const next = autoArrange(tree.folders);
    setFrames(next);
    if (project) scheduleSave(project, next);
  };

  if (!project) {
    return (
      <div className="pc-page">
        <EmptyState
          title="Холст проекта"
          hint="Выбери папку проекта на сервере — холст нарисует рамки папок и узлы документов."
          action={
            <Button variant="primary" onClick={() => setPicking(true)}>
              Выбрать папку
            </Button>
          }
        />
        {picking && <FolderPicker start="projects" onPick={choose} onCancel={() => setPicking(false)} />}
      </div>
    );
  }

  return (
    <div className="pc-page">
      <header className="pc-bar">
        <button className="pc-project" onClick={() => setPicking(true)} title="Сменить папку проекта">
          <IconFolder size={16} />
          <span>{basename(project)}</span>
        </button>
        {tree && (
          <span className="pc-stats muted">
            {tree.fileCount} файлов · {tree.folderCount} папок · загрузка {tree.ms} мс
            {saved === "saving" && " · сохраняю раскладку"}
            {saved === "ok" && " · раскладка сохранена"}
            {saved === "fail" && " · раскладка не сохранилась"}
          </span>
        )}
        <span className="spacer" />
        <Button variant="quiet" onClick={() => void load(project)} busy={loading} title="Перечитать папки проекта">
          <IconRefresh size={16} /> Обновить
        </Button>
      </header>

      {error && <Notice tone="error">{error}</Notice>}

      {loading && !tree && <p className="muted pc-loading">Читаю папки проекта…</p>}

      {tree && tree.folders.length === 0 && (
        <EmptyState title="В папке нет документов" hint="Холст рисует папки верхнего уровня и файлы внутри них." />
      )}

      {graph && tree && tree.folders.length > 0 && (
        <div className="pc-tags" role="group" aria-label="Метки документов">
          <button className={activeTag === null ? "pc-tag is-on" : "pc-tag"} onClick={() => setActiveTag(null)}>
            все
          </button>
          {graph.tags.map((tag) => (
            <button
              key={tag.tag}
              className={activeTag === tag.tag ? "pc-tag is-on" : "pc-tag"}
              onClick={() => setActiveTag(activeTag === tag.tag ? null : tag.tag)}
              title={`${tag.count} документов с меткой ${tag.tag}`}
            >
              {tag.tag} <span className="pc-tag-count">{tag.count}</span>
            </button>
          ))}
          {graph.tags.length === 0 && <span className="pc-tags-note muted">в шапках документов меток нет</span>}
          <span className="spacer" />
          <span className="pc-tags-count muted">
            {activeTag
              ? `${graph.tags.find((t) => t.tag === activeTag)?.count ?? 0} из ${graph.totalNodes}`
              : `${graph.totalNodes} узлов · ${graph.totalLinks} связей`}
          </span>
        </div>
      )}

      {graph && tree && tree.folders.length > 0 && (
        <ProjectCanvas
          folders={tree.folders}
          frames={frames}
          onMove={onMove}
          onArrange={onArrange}
          onOpenNode={setOpened}
          graph={graph}
          selected={selected}
          activeTag={activeTag}
          onSelect={setSelected}
        >
          {selected && <LinksPanel path={selected} folders={tree.folders} graph={graph} onClose={() => setSelected(null)} />}
          {opened && <DocumentWindow path={opened.path} tags={opened.tags} onClose={() => setOpened(null)} />}
        </ProjectCanvas>
      )}

      {picking && <FolderPicker start={project} onPick={choose} onCancel={() => setPicking(false)} />}
    </div>
  );
}
