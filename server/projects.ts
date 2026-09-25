import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

export function listProjects() {
  if (!fs.existsSync(config.projectsRoot)) return [];
  return fs
    .readdirSync(config.projectsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map((d) => ({ name: d.name, path: path.join(config.projectsRoot, d.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Разрешаем запуск только внутри PROJECTS_ROOT (или в самой папке).
export function resolveProjectDir(input: string | undefined): string {
  const target = path.resolve(config.projectsRoot, input ?? ".");
  const rel = path.relative(config.projectsRoot, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("folder is outside PROJECTS_ROOT");
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    throw new Error("folder does not exist");
  }
  return target;
}
