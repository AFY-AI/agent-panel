import { createElement, type ReactNode } from "react";

// Небольшой рендерер markdown для просмотра документов в панели.
// Собирает React-элементы, а не innerHTML: текст документа не может вставить разметку.
// Поддержано: заголовки, абзацы, списки, цитаты, блоки кода, таблицы, ссылки, выделение.

function safeHref(raw: string): string | null {
  const href = raw.trim();
  if (/^https?:\/\//i.test(href) || /^mailto:/i.test(href)) return href;
  return null;
}

function inline(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*]+\*)|(_[^_]+_)|(\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let index = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${index++}`;
    if (token.startsWith("`")) {
      out.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("**") || token.startsWith("__")) {
      out.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("[")) {
      const parts = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      const href = parts ? safeHref(parts[2]) : null;
      if (parts && href) {
        out.push(
          <a key={key} href={href} target="_blank" rel="noreferrer noopener">
            {parts[1]}
          </a>,
        );
      } else if (parts) {
        out.push(parts[1]);
      } else {
        out.push(token);
      }
    } else {
      out.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    last = match.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function isTableRow(line: string) {
  return /^\s*\|.*\|\s*$/.test(line);
}

function isTableDivider(line: string) {
  return /^\s*\|?[\s:-]*\|[\s|:-]*$/.test(line) && line.includes("-");
}

function splitRow(line: string) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*$/.test(line)) {
      i++;
      continue;
    }

    if (/^```/.test(line)) {
      const lang = line.slice(3).trim();
      const buffer: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) {
        buffer.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(
        <pre className="md-code" key={`b${key++}`}>
          <code data-lang={lang || undefined}>{buffer.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length + 1, 6);
      const id = `b${key++}`;
      blocks.push(createElement(`h${level}`, { key: id }, inline(heading[2], id)));
      i++;
      continue;
    }

    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) {
      blocks.push(<hr key={`b${key++}`} />);
      i++;
      continue;
    }

    if (isTableRow(line) && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      const id = `b${key++}`;
      blocks.push(
        <div className="md-table-wrap" key={id}>
          <table className="md-table">
            <thead>
              <tr>
                {head.map((cell, c) => (
                  <th key={`${id}h${c}`}>{inline(cell, `${id}h${c}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={`${id}r${r}`}>
                  {head.map((_, c) => (
                    <td key={`${id}r${r}c${c}`}>{inline(row[c] ?? "", `${id}r${r}c${c}`)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (/^>\s?/.test(line)) {
      const buffer: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        buffer.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      const id = `b${key++}`;
      blocks.push(<blockquote key={id}>{inline(buffer.join(" "), id)}</blockquote>);
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*[-*+]\s+/.test(lines[i])) {
          items[items.length - 1] += ` ${lines[i].trim()}`;
          i++;
        }
      }
      const id = `b${key++}`;
      blocks.push(
        <ul key={id}>
          {items.map((item, n) => (
            <li key={`${id}i${n}`}>{inline(item, `${id}i${n}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ""));
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i])) {
          items[items.length - 1] += ` ${lines[i].trim()}`;
          i++;
        }
      }
      const id = `b${key++}`;
      blocks.push(
        <ol key={id}>
          {items.map((item, n) => (
            <li key={`${id}i${n}`}>{inline(item, `${id}i${n}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paragraph: string[] = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^(#{1,6})\s|^```|^>\s?|^\s*[-*+]\s+|^\s*\d+[.)]\s+/.test(lines[i])) {
      paragraph.push(lines[i]);
      i++;
    }
    const id = `b${key++}`;
    blocks.push(<p key={id}>{inline(paragraph.join(" "), id)}</p>);
  }

  return <div className="md">{blocks}</div>;
}

export function isMarkdownPath(path: string) {
  return /\.(md|mdx|markdown)$/i.test(path);
}
