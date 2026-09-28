import dns from "node:dns/promises";
import net from "node:net";

// Простой "браузер" для агентов: сервер скачивает страницу и возвращает текст.
// Не headless-Chrome: только чтение публичных страниц, без JS и авторизации.

const MAX_BYTES = 1_000_000; // скачиваем не больше 1 МБ
const MAX_TEXT = 8_000; // отдаём не больше 8000 символов текста
const TIMEOUT_MS = 15_000;

function isPrivateIp(ip: string): boolean {
  if (net.isIPv6(ip)) {
    const n = ip.toLowerCase();
    return n === "::1" || n.startsWith("fc") || n.startsWith("fd") || n.startsWith("fe80") || n === "::";
  }
  const p = ip.split(".").map(Number);
  return (
    p[0] === 10 ||
    p[0] === 127 ||
    p[0] === 0 ||
    (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 192 && p[1] === 168) ||
    (p[0] === 169 && p[1] === 254) ||
    p[0] >= 224
  );
}

async function assertPublicHost(hostname: string) {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".localhost")) {
    throw new Error("Локальные адреса недоступны из виджета браузера");
  }
  if (net.isIP(h)) {
    if (isPrivateIp(h)) throw new Error("Приватные адреса недоступны из виджета браузера");
    return;
  }
  const { address } = await dns.lookup(h);
  if (isPrivateIp(address)) throw new Error("Приватные адреса недоступны из виджета браузера");
}

function htmlToText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  let body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  const decode = (s: string) =>
    s
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'");
  const title = decode(titleMatch?.[1] ?? "").trim();
  const text = decode(body)
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
  return { title, text: text.slice(0, MAX_TEXT) };
}

export interface BrowserPage {
  url: string;
  finalUrl: string;
  status: number;
  title: string;
  text: string;
  truncated: boolean;
  fetchedAt: string;
}

export async function fetchPage(input: unknown): Promise<BrowserPage> {
  if (typeof input !== "string" || !input.trim()) throw new Error("Укажи адрес страницы");
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("Некорректный адрес");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Поддерживаются только http/https");
  await assertPublicHost(url.hostname);

  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "user-agent": "agent-panel browser-widget/1.0", accept: "text/html,application/xhtml+xml,*/*" },
  });
  const finalUrl = new URL(res.url || url.href);
  await assertPublicHost(finalUrl.hostname); // редирект мог увести внутрь сети

  const reader = res.body?.getReader();
  if (!reader) throw new Error("Пустой ответ");
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  const html = new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
  const { title, text } = htmlToText(html);
  return {
    url: url.href,
    finalUrl: finalUrl.href,
    status: res.status,
    title,
    text,
    truncated,
    fetchedAt: new Date().toISOString(),
  };
}
