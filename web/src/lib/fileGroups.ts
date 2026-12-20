// Категории для файлового менеджера: один и тот же каталог показывается
// несколькими сворачиваемыми группами. Служебное (то, что открывают редко)
// по умолчанию свёрнуто.

export type EntryKind = "file" | "directory" | "link" | "other";

export interface FileEntry {
  name: string;
  path: string;
  kind: EntryKind;
  size: number;
  modified: number;
}

export type CategoryId = "folders" | "code" | "docs" | "media" | "logs" | "archives" | "system";

export interface CategoryDef {
  id: CategoryId;
  title: string;
  /** По умолчанию открыта? */
  open: boolean;
  hint?: string;
}

export const CATEGORIES: CategoryDef[] = [
  { id: "folders", title: "Папки", open: true },
  { id: "code", title: "Код", open: true },
  { id: "docs", title: "Текст и документы", open: true },
  { id: "media", title: "Изображения и медиа", open: true },
  { id: "logs", title: "Логи и бэкапы", open: false, hint: "Вывод процессов, старые копии и бэкапы." },
  { id: "archives", title: "Архивы и бинарники", open: false },
  { id: "system", title: "Системное и служебное", open: false, hint: "Скрыто по умолчанию: служебные файлы, кэши, зависимости." },
];

const CODE = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "json", "jsonc", "css", "scss", "less", "html", "htm",
  "py", "rb", "go", "rs", "java", "kt", "c", "h", "cc", "cpp", "hpp", "cs", "php", "swift",
  "sh", "bash", "zsh", "fish", "ps1", "bat", "sql", "graphql", "proto", "lua", "dart", "vue", "svelte",
  "yml", "yaml", "toml", "ini", "conf", "env", "tf", "dockerfile", "makefile",
]);
const DOCS = new Set(["md", "mdx", "txt", "rst", "pdf", "doc", "docx", "rtf", "csv", "tsv", "log"]);
const MEDIA = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "ico", "bmp", "tiff", "heic", "mp3", "wav", "ogg", "flac", "mp4", "webm", "mov", "mkv", "avi"]);
const ARCHIVES = new Set(["zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar", "jar", "apk", "deb", "rpm", "iso", "exe", "dll", "so", "dylib", "bin", "wasm", "map"]);

const SYSTEM_NAMES = new Set([
  "node_modules", ".git", ".github", ".vscode", ".idea", "dist", "build", "out", "target",
  "coverage", "__pycache__", ".cache", ".next", ".nuxt", ".venv", "venv", "tmp", "temp",
  "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock", "composer.lock",
  ".gitignore", ".gitattributes", ".editorconfig", ".dockerignore", ".npmrc", ".nvmrc",
  ".DS_Store", "Thumbs.db",
]);

const SYSTEM_SUFFIX = [".map", ".lock", ".swp", ".pyc", ".o", ".a"];
const LOG_SUFFIX = [".log", ".err", ".out", ".bak", ".old", ".save"];
const LOG_NAMES = new Set(["logs", "log", "backups", "backup", "archive", "archives", "old", "tmp"]);

function extension(name: string): string {
  const clean = name.toLowerCase();
  if (clean.startsWith(".") && !clean.slice(1).includes(".")) return clean.slice(1);
  const index = clean.lastIndexOf(".");
  return index > 0 ? clean.slice(index + 1) : "";
}

export function isSystemEntry(entry: FileEntry): boolean {
  const name = entry.name.toLowerCase();
  if (SYSTEM_NAMES.has(name)) return true;
  if (name.startsWith(".")) return true;
  return SYSTEM_SUFFIX.some((suffix) => name.endsWith(suffix));
}

function isLogEntry(entry: FileEntry): boolean {
  const name = entry.name.toLowerCase();
  if (LOG_NAMES.has(name)) return true;
  if (name.includes(".bak")) return true;
  return LOG_SUFFIX.some((suffix) => name.endsWith(suffix));
}

export function categorize(entry: FileEntry): CategoryId {
  if (entry.kind === "directory") {
    if (isSystemEntry(entry)) return "system";
    return isLogEntry(entry) ? "logs" : "folders";
  }
  if (entry.kind === "link") return "system";
  if (isSystemEntry(entry)) return "system";
  if (isLogEntry(entry)) return "logs";
  const ext = extension(entry.name);
  if (CODE.has(ext)) return "code";
  if (DOCS.has(ext)) return "docs";
  if (MEDIA.has(ext)) return "media";
  if (ARCHIVES.has(ext)) return "archives";
  // Неизвестное расширение — не прячем от пользователя.
  return "docs";
}

export function groupEntries(entries: FileEntry[]): { def: CategoryDef; entries: FileEntry[] }[] {
  const buckets = new Map<CategoryId, FileEntry[]>();
  for (const entry of entries) {
    const id = categorize(entry);
    const list = buckets.get(id) ?? [];
    list.push(entry);
    buckets.set(id, list);
  }
  return CATEGORIES.map((def) => ({
    def,
    entries: (buckets.get(def.id) ?? []).sort(
      (a, b) => (a.kind === "directory" ? 0 : 1) - (b.kind === "directory" ? 0 : 1) || a.name.localeCompare(b.name),
    ),
  })).filter((group) => group.entries.length > 0);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function isTextFile(name: string): boolean {
  const ext = extension(name);
  return CODE.has(ext) || DOCS.has(ext) || ext === "";
}
