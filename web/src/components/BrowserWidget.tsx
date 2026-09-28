import { useState } from "react";
import { api } from "../api";

interface BrowserPage {
  url: string;
  finalUrl: string;
  status: number;
  title: string;
  text: string;
  truncated: boolean;
  fetchedAt: string;
}

// Встроенный "браузер" агента: сервер скачивает страницу и показывает её текст.
// Это не headless-Chrome — только чтение публичных страниц, без JS и логинов.
export function BrowserWidget() {
  const [url, setUrl] = useState("");
  const [page, setPage] = useState<BrowserPage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const open = async () => {
    setBusy(true);
    setError("");
    try {
      setPage(await api<BrowserPage>("/browser/fetch", { method: "POST", body: JSON.stringify({ url }) }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="browser-widget">
      <div className="browser-bar">
        <input
          type="url"
          placeholder="https://…"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && open()}
        />
        <button onClick={open} disabled={busy || !url.trim()}>
          {busy ? "…" : "Открыть"}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {page && (
        <div className="browser-page">
          <div className="browser-page-head">
            <strong>{page.title || page.finalUrl}</strong>
            <a href={page.finalUrl} target="_blank" rel="noreferrer">
              {page.finalUrl}
            </a>
            <span className="muted">
              HTTP {page.status}
              {page.truncated ? " · текст обрезан" : ""}
            </span>
          </div>
          <pre className="browser-text">{page.text || "(страница без текста)"}</pre>
        </div>
      )}
    </div>
  );
}
