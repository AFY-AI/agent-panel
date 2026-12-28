import fs from "node:fs";
import path from "node:path";
import { TextDecoder } from "node:util";
import { config } from "./config.js";

import { MAX_FILE_BYTES as maxRead } from "./file-limits.js";
const utf8 = new TextDecoder("utf-8", { fatal: true });
export const filesRoot = config.projectsRoot;

function parts(input: unknown): string[] {
  if (typeof input !== "string" || input.includes("\0") || input.includes("\\") || path.isAbsolute(input)) throw new Error("Неверный путь");
  if (!input || input === ".") return [];
  const segments = input.split("/");
  if (segments.some((s) => !s || s === "." || s === "..")) throw new Error("Путь должен быть внутри папки проектов");
  if (segments.some((s) => config.filesDeny.has(s))) throw new Error("Доступ к этому пути закрыт настройкой панели");
  return segments;
}
function root() {
  fs.mkdirSync(filesRoot, { recursive: true });
  if (!fs.statSync(filesRoot).isDirectory()) throw new Error("Папка проектов недоступна");
  return fs.realpathSync(filesRoot);
}
function resolve(input: unknown, allowMissing = false) {
  const segments = parts(input);
  let current = root();
  for (let i = 0; i < segments.length; i++) {
    current = path.join(current, segments[i]);
    try {
      const stat = fs.lstatSync(current);
      if (stat.isSymbolicLink()) throw new Error("Ссылки на файлы и папки недоступны");
      if (i < segments.length - 1 && !stat.isDirectory()) throw new Error("Родительская папка не найдена");
    } catch (err) {
      if (allowMissing && i === segments.length - 1 && (err as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw err;
    }
  }
  return { full: current, relative: segments.join("/"), depth: segments.length };
}
function statItem(full: string) {
  const s = fs.lstatSync(full);
  return { kind: s.isSymbolicLink() ? "link" : s.isDirectory() ? "directory" : s.isFile() ? "file" : "other", size: s.size, modified: s.mtimeMs };
}
export type TreeEntry = { name: string; path: string; kind: "file" | "directory" | "link"; size: number; children?: TreeEntry[] };

/**
 * Дерево папки одним ответом: холсту проекта нужны все файлы сразу, а не по запросу на папку.
 * Глубина и общее число узлов ограничены, чтобы случайный огромный каталог не подвесил панель.
 */
export function readTree(input: unknown, opts: { depth?: number; limit?: number } = {}) {
  const { full, relative } = resolve(input);
  if (!fs.statSync(full).isDirectory()) throw new Error("Это не папка");
  const maxDepth = Math.min(Math.max(Math.trunc(Number(opts.depth) || 12), 1), 24);
  const limit = Math.min(Math.max(Math.trunc(Number(opts.limit) || 20000), 100), 50000);
  let count = 0;
  let truncated = false;

  const walk = (dir: string, rel: string, depth: number): TreeEntry[] => {
    let dirents: fs.Dirent[];
    try {
      dirents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    const out: TreeEntry[] = [];
    for (const entry of dirents) {
      if (config.filesDeny.has(entry.name)) continue;
      if (count >= limit) {
        truncated = true;
        break;
      }
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const childFull = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        out.push({ name: entry.name, path: childRel, kind: "link", size: 0 });
        count++;
      } else if (entry.isDirectory()) {
        count++;
        out.push({
          name: entry.name,
          path: childRel,
          kind: "directory",
          size: 0,
          children: depth < maxDepth ? walk(childFull, childRel, depth + 1) : [],
        });
      } else if (entry.isFile()) {
        let size = 0;
        try {
          size = fs.statSync(childFull).size;
        } catch {
          /* файл исчез между чтением каталога и stat */
        }
        out.push({ name: entry.name, path: childRel, kind: "file", size });
        count++;
      }
    }
    out.sort((a, b) => (a.kind === "directory" ? 0 : 1) - (b.kind === "directory" ? 0 : 1) || a.name.localeCompare(b.name));
    return out;
  };

  return { root: filesRoot, path: relative, entries: walk(full, relative, 0), truncated, count };
}

export function listFiles(input: unknown) {
  const { full, relative } = resolve(input);
  if (!fs.statSync(full).isDirectory()) throw new Error("Это не папка");
  const entries = fs
    .readdirSync(full)
    .filter((name) => !config.filesDeny.has(name))
    .map((name) => ({ name, path: relative ? `${relative}/${name}` : name, ...statItem(path.join(full, name)) }));
  entries.sort((a, b) => (a.kind === "directory" ? 0 : 1) - (b.kind === "directory" ? 0 : 1) || a.name.localeCompare(b.name));
  return { root: filesRoot, path: relative, entries };
}
export function readFile(input: unknown) {
  const { full, relative, depth } = resolve(input);
  if (!depth || !fs.statSync(full).isFile()) throw new Error("Это не обычный файл");
  const stats = fs.statSync(full);
  if (stats.size > maxRead) throw new Error("Файл больше 1 МБ. Открой его через терминал");
  const content = utf8.decode(fs.readFileSync(full));
  return { path: relative, content, modified: stats.mtimeMs };
}
export function saveFile(input: unknown, content: unknown, modified: unknown) {
  if (typeof content !== "string" || Buffer.byteLength(content) > maxRead) throw new Error("Можно сохранить только текст до 1 МБ");
  const { full, relative, depth } = resolve(input);
  if (!depth || !fs.statSync(full).isFile()) throw new Error("Это не обычный файл");
  const current = fs.statSync(full).mtimeMs;
  if (typeof modified !== "number" || current !== modified) throw new Error("Файл изменился на диске. Скопируй свои правки и открой его снова");
  fs.writeFileSync(full, content, { encoding: "utf8", flag: "w" });
  return { path: relative, modified: fs.statSync(full).mtimeMs };
}
export function createItem(input: unknown, kind: unknown) {
  const { full, relative, depth } = resolve(input, true);
  if (!depth || (kind !== "file" && kind !== "directory")) throw new Error("Укажи новый файл или папку");
  if (fs.existsSync(full)) throw new Error("Имя уже занято");
  if (kind === "directory") fs.mkdirSync(full);
  else fs.writeFileSync(full, "", { flag: "wx" });
  return { path: relative, kind };
}
export function moveItem(input: unknown, destination: unknown) {
  const src = resolve(input);
  const dst = resolve(destination, true);
  if (!src.depth || !dst.depth) throw new Error("Нельзя перемещать корневую папку");
  if (fs.existsSync(dst.full)) throw new Error("Имя назначения уже занято");
  if (dst.full.startsWith(src.full + path.sep)) throw new Error("Нельзя переместить папку внутрь себя");
  fs.renameSync(src.full, dst.full);
  return { from: src.relative, to: dst.relative };
}
export function deleteItem(input: unknown) {
  const item = resolve(input);
  if (!item.depth) throw new Error("Нельзя удалить корневую папку");
  const kind = statItem(item.full).kind;
  if (kind === "directory") fs.rmSync(item.full, { recursive: true, force: false });
  else fs.unlinkSync(item.full);
  return { path: item.relative, kind };
}

