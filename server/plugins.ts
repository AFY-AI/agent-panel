// Плагины/виджеты на стороне сервера + данные по расходам провайдеров.
//
// Ядро (core): виджеты с React-компонентами в web/src/widgets/WidgetArea.tsx.
// Плагины: папки в ./plugins с manifest.json. Сервер читает их и отдаёт
// через /api/widgets и /api/widgets/<id>. Формат manifest.json:
//   {
//     "id": "my-widget",            // необязательно; по умолчанию — имя папки
//     "name": "Мой виджет",
//     "description": "что показывает",
//     "type": "text" | "json-file",
//     "text": "...",                // для type=text
//     "file": "data.json"           // для type=json-file: путь внутри папки плагина
//   }
// json-file удобен для скриптов: Hermes/радары пишут JSON, панель показывает.

import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

export interface WidgetInfo {
  id: string;
  name: string;
  description: string;
  status: "ready" | "stub";
  source: "core" | "plugin";
}

interface PluginManifest {
  id?: string;
  name?: string;
  description?: string;
  type?: "text" | "json-file";
  text?: string;
  file?: string;
}

const CORE_WIDGETS: WidgetInfo[] = [
  { id: "clock", name: "Часы", description: "Пример простого виджета", status: "ready", source: "core" },
  { id: "audit", name: "Журнал действий", description: "Последние события из audit.jsonl", status: "ready", source: "core" },
  { id: "browser", name: "Браузер агента", description: "Чтение публичных веб-страниц с сервера (без JS)", status: "ready", source: "core" },
];

function pluginDirs(): string[] {
  try {
    return fs
      .readdirSync(config.pluginsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(config.pluginsDir, d.name));
  } catch {
    return [];
  }
}

function readManifest(dir: string): (PluginManifest & { id: string }) | null {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    const id = typeof raw.id === "string" && /^[a-z0-9-]{1,40}$/.test(raw.id) ? raw.id : path.basename(dir);
    return { ...raw, id };
  } catch {
    return null;
  }
}

export function listWidgets(): WidgetInfo[] {
  const plugins: WidgetInfo[] = [];
  for (const dir of pluginDirs()) {
    const m = readManifest(dir);
    if (!m) continue;
    plugins.push({
      id: m.id,
      name: m.name ?? m.id,
      description: m.description ?? "",
      status: "ready",
      source: "plugin",
    });
  }
  const coreIds = new Set(CORE_WIDGETS.map((w) => w.id));
  return [...CORE_WIDGETS, ...plugins.filter((p) => !coreIds.has(p.id))];
}

// Данные одного виджета для /api/widgets/<id>.
export function widgetData(id: string) {
  for (const dir of pluginDirs()) {
    const m = readManifest(dir);
    if (!m || m.id !== id) continue;
    if (m.type === "json-file" && m.file) {
      const target = path.resolve(dir, m.file);
      if (!target.startsWith(path.resolve(dir) + path.sep)) throw new Error("file должен лежать внутри папки плагина");
      if (!fs.existsSync(target)) return { id, name: m.name ?? id, type: m.type, data: null, note: "файл данных ещё не создан" };
      return { id, name: m.name ?? id, type: m.type, data: JSON.parse(fs.readFileSync(target, "utf8")) };
    }
    return { id, name: m.name ?? id, type: m.type ?? "text", text: m.text ?? m.description ?? "" };
  }
  const core = CORE_WIDGETS.find((w) => w.id === id);
  if (!core) throw new Error("unknown widget");
  return { id: core.id, name: core.name, type: "core", note: "Данные этого виджета загружает его компонент на фронтенде" };
}

// Расходы провайдеров: читаем JSON, который пишут внешние скрипты (Hermes, радары, cron).
// Формат файла (AGENT_PANEL_USAGE_FILE, по умолчанию ~/usage/providers.json):
//   { "updatedAt": "...", "providers": [{ "id": "gemini", "name": "Gemini", "used": 12, "limit": 1500, "unit": "req/day", "note": "..." }] }
export function providerUsage() {
  try {
    if (fs.existsSync(config.usageFile)) {
      const raw = JSON.parse(fs.readFileSync(config.usageFile, "utf8"));
      const providers = Array.isArray(raw.providers) ? raw.providers : [];
      return {
        note: raw.note ?? "Данные из файла, который обновляют скрипты на сервере.",
        updatedAt: raw.updatedAt ?? null,
        source: config.usageFile,
        providers,
      };
    }
  } catch (err) {
    return { note: `Не смог прочитать файл расходов: ${(err as Error).message}`, updatedAt: null, providers: [] };
  }
  return {
    note: "Пока нет данных. Скрипт на сервере может записать их в ~/usage/providers.json — формат в README.",
    updatedAt: null,
    providers: [],
  };
}
