// Связи и метки проекта. Связь существует только если она написана в тексте документа:
// [[имя]] или markdown-ссылка на файл проекта. Ничего не додумываем.
import type { TreeFile, TreeFolder } from "./projectTree";

export type LinkEdge = { from: string; to: string; fromKey: string; toKey: string; cross: boolean };
export type FrameEdge = { a: string; b: string; count: number };
export type ProjectGraph = {
  edges: LinkEdge[];
  frameEdges: FrameEdge[];
  outgoing: Map<string, LinkEdge[]>;
  incoming: Map<string, LinkEdge[]>;
  linked: Set<string>;
  tags: { tag: string; count: number }[];
  totalNodes: number;
  nodesWithLinks: number;
  totalLinks: number;
  rawTargets: number;
};

const norm = (path: string) => path.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
const stripExt = (path: string) => path.replace(/\.(md|markdown|txt)$/i, "");

function cleanTarget(raw: string) {
  let target = raw.trim().replace(/^<|>$/g, "");
  try {
    target = decodeURIComponent(target);
  } catch {
    /* оставляем как есть */
  }
  return target.split("#")[0].split("?")[0].trim();
}

function normalizePath(path: string) {
  const parts: string[] = [];
  for (const segment of path.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return parts.join("/");
}

export function buildGraph(folders: TreeFolder[]): ProjectGraph {
  const byPath = new Map<string, TreeFile>();
  const byName = new Map<string, TreeFile[]>();
  const folderOf = new Map<string, string>();
  let totalNodes = 0;

  for (const folder of folders) {
    for (const file of folder.files) {
      totalNodes++;
      byPath.set(norm(file.path), file);
      byPath.set(norm(stripExt(file.path)), file);
      const name = norm(stripExt(file.name));
      byName.set(name, [...(byName.get(name) ?? []), file]);
      folderOf.set(file.path, folder.key);
    }
  }

  const resolve = (from: TreeFile, raw: string): TreeFile | null => {
    const target = cleanTarget(raw);
    if (!target) return null;
    const dir = from.path.split("/").slice(0, -1).join("/");
    for (const candidate of [normalizePath(`${dir}/${target}`), normalizePath(target)]) {
      const hit = byPath.get(norm(candidate)) ?? byPath.get(norm(stripExt(candidate)));
      if (hit) return hit;
    }
    // ссылка по имени без пути: только если такое имя в проекте одно
    const nameHits = byName.get(norm(stripExt(target.split("/").at(-1) ?? target)));
    if (nameHits && nameHits.length === 1) return nameHits[0];
    // путь, записанный от корня проекта
    const suffix = `/${norm(stripExt(target))}`;
    for (const [key, file] of byPath) {
      if (key.endsWith(suffix)) return file;
    }
    return null;
  };

  const edges: LinkEdge[] = [];
  const seen = new Set<string>();
  let rawTargets = 0;

  for (const folder of folders) {
    for (const file of folder.files) {
      for (const raw of file.links) {
        rawTargets++;
        const to = resolve(file, raw);
        if (!to || to.path === file.path) continue;
        const key = `${file.path}->${to.path}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const fromKey = folderOf.get(file.path) ?? "";
        const toKey = folderOf.get(to.path) ?? "";
        edges.push({ from: file.path, to: to.path, fromKey, toKey, cross: fromKey !== toKey });
      }
    }
  }

  const outgoing = new Map<string, LinkEdge[]>();
  const incoming = new Map<string, LinkEdge[]>();
  const linked = new Set<string>();
  const frameCounts = new Map<string, number>();
  for (const edge of edges) {
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge]);
    incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), edge]);
    linked.add(edge.from);
    linked.add(edge.to);
    if (edge.cross) {
      const pair = [edge.fromKey, edge.toKey].sort().join("\u0000");
      frameCounts.set(pair, (frameCounts.get(pair) ?? 0) + 1);
    }
  }
  const frameEdges: FrameEdge[] = [...frameCounts.entries()].map(([pair, count]) => {
    const [a, b] = pair.split("\u0000");
    return { a, b, count };
  });

  const tagCounts = new Map<string, number>();
  for (const folder of folders) {
    for (const file of folder.files) {
      for (const tag of file.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
  }

  return {
    edges,
    frameEdges,
    outgoing,
    incoming,
    linked,
    tags: [...tagCounts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "ru")),
    totalNodes,
    nodesWithLinks: linked.size,
    totalLinks: edges.length,
    rawTargets,
  };
}
