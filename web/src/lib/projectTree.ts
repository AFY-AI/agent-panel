// Дерево проекта для холста: обход папок через файловый API панели,
// геометрия рамок и узлов, чтение и запись файла раскладки в корне проекта.
import { api } from "../api";

export type TreeFile = { path: string; name: string; label: string; size: number; tags: string[]; links: string[] };
export type TreeFolder = { key: string; title: string; files: TreeFile[] };
export type FramePos = { x: number; y: number };
export type CanvasLayout = { version: 1; frames: Record<string, FramePos> };
export type ProjectTree = { folders: TreeFolder[]; fileCount: number; folderCount: number; ms: number };

type Entry = { name: string; path: string; kind: "file" | "directory" | "link" | "other"; size: number; modified: number };
type Listing = { root: string; path: string; entries: Entry[] };

// Файл раскладки лежит в корне проекта и в дерево не попадает.
export const LAYOUT_FILE = ".canvas-layout.json";
// Служебные папки: в карту проекта не идут, иначе она превращается в свалку.
const SKIP_DIRS = new Set([".git", "node_modules", ".venv", "__pycache__", "dist", ".next", ".cache", "build"]);

// Геометрия в мировых координатах, при масштабе 1.
export const NODE_W = 208;
export const NODE_H = 42;
export const NODE_GAP = 8;
export const FRAME_PAD = 12;
export const FRAME_HEAD = 38;
export const FRAME_GAP = 56;
export const ROOT_TITLE = "Корень проекта";

const DOC_EXT = /\.(md|markdown|txt)$/i;

function join(a: string, b: string) {
  return a ? `${a}/${b}` : b;
}

function label(name: string) {
  return name.replace(DOC_EXT, "");
}

function isHidden(name: string) {
  return name.startsWith(".") && name !== LAYOUT_FILE;
}

type TreeResponse = {
  path: string;
  entries: {
    name: string;
    path: string;
    kind: "file" | "directory" | "link";
    size: number;
    children?: TreeResponse["entries"];
    tags?: string[];
    links?: string[];
  }[];
  truncated: boolean;
  count: number;
};

/**
 * Обходит папку проекта и собирает по файлу на узел.
 * Рамка — папка верхнего уровня, внутри все файлы на любой глубине.
 * Всё дерево приходит одним ответом /api/tree: 49 папок — один запрос вместо 49.
 */
export async function loadProjectTree(projectPath: string): Promise<ProjectTree> {
  const started = performance.now();
  const tree = await api<TreeResponse>(`/tree?path=${encodeURIComponent(projectPath)}&depth=16&meta=1`);
  const buckets = new Map<string, TreeFile[]>();
  const top: { key: string; title: string; path: string }[] = [];
  const loose: TreeFile[] = [];
  let folderCount = 1; // сам корень проекта

  const collect = (nodes: TreeResponse["entries"], key: string, bucket: TreeFile[]) => {
    for (const node of nodes) {
      if (node.kind === "directory") {
        if (SKIP_DIRS.has(node.name) || isHidden(node.name)) continue;
        folderCount++;
        collect(node.children ?? [], key, bucket);
      } else if (node.kind === "file") {
        if (isHidden(node.name) || node.name === LAYOUT_FILE) continue;
        bucket.push({ path: node.path, name: node.name, label: label(node.name), size: node.size, tags: node.tags ?? [], links: node.links ?? [] });
      }
    }
  };

  for (const node of tree.entries) {
    if (node.kind === "directory") {
      if (SKIP_DIRS.has(node.name) || isHidden(node.name)) continue;
      const bucket: TreeFile[] = [];
      buckets.set(node.name, bucket);
      folderCount++; // сама папка верхнего уровня тоже считается
      top.push({ key: node.name, title: node.name, path: node.path });
      collect(node.children ?? [], node.name, bucket);
    } else if (node.kind === "file") {
      if (isHidden(node.name) || node.name === LAYOUT_FILE) continue;
      loose.push({ path: node.path, name: node.name, label: label(node.name), size: node.size, tags: node.tags ?? [], links: node.links ?? [] });
    }
  }

  const folders: TreeFolder[] = [];
  if (loose.length > 0) folders.push({ key: "", title: ROOT_TITLE, files: loose.sort(byName) });
  for (const t of top) {
    const files = (buckets.get(t.key) ?? []).sort(byName);
    if (files.length === 0) continue; // пустая папка не рисуется: рамка без узлов только мешает
    folders.push({ key: t.key, title: t.title, files });
  }
  folders.sort((a, b) => (a.key === "" ? -1 : b.key === "" ? 1 : a.title.localeCompare(b.title, "ru")));

  return {
    folders,
    fileCount: folders.reduce((sum, f) => sum + f.files.length, 0),
    folderCount,
    ms: Math.round(performance.now() - started),
  };
}

function byName(a: TreeFile, b: TreeFile) {
  return a.name.localeCompare(b.name, "ru");
}

/** Размер рамки зависит только от числа узлов, поэтому не хранится в раскладке. */
export function frameSize(count: number) {
  // 6 колонок при полусотне файлов: рамка остаётся обозримой, а карта проекта — ближе к квадрату.
  const cols = Math.max(1, Math.min(8, Math.round(Math.sqrt(Math.max(count, 1) * 0.75))));
  const rows = Math.max(1, Math.ceil(count / cols));
  return {
    cols,
    rows,
    w: FRAME_PAD * 2 + cols * NODE_W + (cols - 1) * NODE_GAP,
    h: FRAME_HEAD + FRAME_PAD * 2 + rows * NODE_H + (rows - 1) * NODE_GAP,
  };
}

/** Узел внутри рамки: раскладка-сетка, координаты локальные для рамки. */
export function nodePosition(index: number, cols: number) {
  const col = index % cols;
  const row = Math.floor(index / cols);
  return {
    x: FRAME_PAD + col * (NODE_W + NODE_GAP),
    y: FRAME_HEAD + FRAME_PAD + row * (NODE_H + NODE_GAP),
  };
}

/**
 * Раскладка «полками»: рамки идут слева направо в порядке папок, ряд переносится по ширине.
 * Ширину полки подбираем перебором: берём ту, при которой карта целиком крупнее на экране
 * и плотнее заполнена. Иначе шесть рамок разного размера встают в столбик с пустотами.
 */
export function autoArrange(folders: TreeFolder[]): Record<string, FramePos> {
  const boxes = folders.map((f) => ({ key: f.key, ...frameSize(f.files.length) }));
  if (boxes.length === 0) return {};
  const totalW = boxes.reduce((sum, b) => sum + b.w + FRAME_GAP, 0);
  const widest = Math.max(...boxes.map((b) => b.w));
  const contentArea = boxes.reduce((sum, b) => sum + b.w * b.h, 0);

  let best: { score: number; frames: Record<string, FramePos> } | null = null;
  for (let target = widest; target <= totalW; target += 120) {
    const frames: Record<string, FramePos> = {};
    let x = 0;
    let y = 0;
    let rowH = 0;
    for (const box of boxes) {
      if (x > 0 && x + box.w > target) {
        x = 0;
        y += rowH + FRAME_GAP;
        rowH = 0;
      }
      frames[box.key] = { x, y };
      x += box.w + FRAME_GAP;
      rowH = Math.max(rowH, box.h);
    }
    const bounds = layoutBounds(folders, frames);
    const fit = Math.min(1280 / bounds.w, 800 / bounds.h);
    const fill = contentArea / (bounds.w * bounds.h);
    const score = fit * (0.5 + 0.5 * fill);
    if (!best || score > best.score) best = { score, frames };
  }
  return best!.frames;
}

/** Дополняет сохранённую раскладку новыми рамками, не сдвигая уже поставленные. */
export function mergePositions(folders: TreeFolder[], saved: Record<string, FramePos> | undefined) {
  const frames: Record<string, FramePos> = {};
  let right = 0;
  let bottom = 0;
  for (const folder of folders) {
    const pos = saved?.[folder.key];
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      frames[folder.key] = { x: pos.x, y: pos.y };
      const size = frameSize(folder.files.length);
      right = Math.max(right, pos.x + size.w);
      bottom = Math.max(bottom, pos.y + size.h);
    }
  }
  let nextY = bottom + (bottom > 0 ? FRAME_GAP : 0);
  for (const folder of folders) {
    if (frames[folder.key]) continue;
    frames[folder.key] = { x: 0, y: nextY };
    nextY += frameSize(folder.files.length).h + FRAME_GAP;
  }
  return frames;
}

export function layoutBounds(folders: TreeFolder[], frames: Record<string, FramePos>) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const folder of folders) {
    const pos = frames[folder.key];
    if (!pos) continue;
    const size = frameSize(folder.files.length);
    minX = Math.min(minX, pos.x);
    minY = Math.min(minY, pos.y);
    maxX = Math.max(maxX, pos.x + size.w);
    maxY = Math.max(maxY, pos.y + size.h);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Раскладка проекта. Файл лежит в корне проекта; его можно править руками. */
export async function readLayout(projectPath: string): Promise<CanvasLayout | null> {
  try {
    const file = await api<{ content: string }>(`/files/content?path=${encodeURIComponent(`${projectPath}/${LAYOUT_FILE}`)}`);
    const parsed = JSON.parse(file.content) as CanvasLayout;
    if (!parsed || typeof parsed !== "object" || typeof parsed.frames !== "object" || parsed.frames === null) return null;
    return { version: 1, frames: parsed.frames };
  } catch {
    return null;
  }
}

/**
 * Запись раскладки. Панель требует точное время изменения файла, поэтому при гонке
 * (файл успел поменяться) перечитываем и пробуем ещё раз; отсутствующий файл сначала создаём.
 */
export async function writeLayout(projectPath: string, layout: CanvasLayout): Promise<void> {
  const path = `${projectPath}/${LAYOUT_FILE}`;
  const content = `${JSON.stringify(layout, null, 2)}\n`;
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let modified: number | null = null;
    try {
      const current = await api<{ modified: number }>(`/files/content?path=${encodeURIComponent(path)}`);
      modified = current.modified;
    } catch {
      try {
        await api("/files", { method: "POST", body: JSON.stringify({ path, kind: "file" }) });
        const created = await api<{ modified: number }>(`/files/content?path=${encodeURIComponent(path)}`);
        modified = created.modified;
      } catch (err) {
        lastError = err as Error;
        continue;
      }
    }
    try {
      await api("/files/content", { method: "PUT", body: JSON.stringify({ path, content, modified }) });
      return;
    } catch (err) {
      lastError = err as Error;
    }
  }
  throw lastError ?? new Error("Не удалось сохранить раскладку");
}
