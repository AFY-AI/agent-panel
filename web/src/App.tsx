import { useCallback, useEffect, useState } from "react";
import { api, clearToken, getToken, setToken, UnauthorizedError } from "./api";
import { Home } from "./pages/Home";
import { Canvas } from "./pages/Canvas";
import { Login } from "./pages/Login";
import { Files } from "./pages/Files";
import { Hosts } from "./pages/Hosts";

type Page = "home" | "hosts" | "canvas" | "files";

const PAGES: { id: Page; title: string; icon: string }[] = [
  { id: "home", title: "Главная", icon: "◉" },
  { id: "hosts", title: "Машины", icon: "⌂" },
  { id: "canvas", title: "Холст", icon: "▦" },
  { id: "files", title: "Файлы", icon: "▤" },
];

export function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [page, setPage] = useState<Page>("home");
  const [openSessions, setOpenSessions] = useState<string[]>([]);
  const [filesDirty, setFilesDirty] = useState(false);
  const onDirtyChange = useCallback((dirty: boolean) => setFilesDirty(dirty), []);

  const goTo = (next: Page) => {
    if (page === "files" && next !== "files" && filesDirty && !window.confirm("Есть несохранённые правки. Закрыть файл?")) return;
    setPage(next);
  };

  useEffect(() => {
    if (!getToken()) return setAuthed(false);
    api("/ping")
      .then(() => setAuthed(true))
      .catch((e) => setAuthed(!(e instanceof UnauthorizedError)));
  }, []);

  if (authed === null) return <div className="center muted">Загрузка…</div>;
  if (!authed)
    return (
      <Login
        onLogin={async (token) => {
          setToken(token);
          try {
            await api("/ping");
            setAuthed(true);
            return true;
          } catch {
            clearToken();
            return false;
          }
        }}
      />
    );

  const openOnCanvas = (id: string) => {
    setOpenSessions((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setPage("canvas");
  };

  return (
    <div className="app">
      <header className="topbar">
        <strong className="brand">Agent Panel</strong>
        <span className="spacer" />
        <button
          className="logout"
          onClick={() => {
            if (filesDirty && !window.confirm("Есть несохранённые правки. Выйти?")) return;
            clearToken();
            setAuthed(false);
          }}
        >
          Выйти
        </button>
      </header>

      <nav className="tabs" aria-label="Разделы">
        {PAGES.map((item) => (
          <button key={item.id} className={page === item.id ? "tab-link active" : "tab-link"} onClick={() => goTo(item.id)}>
            <span className="tab-icon" aria-hidden="true">
              {item.icon}
            </span>
            <span className="tab-label">{item.title}</span>
          </button>
        ))}
      </nav>

      <main>
        {page === "home" && <Home onOpen={openOnCanvas} />}
        {page === "hosts" && <Hosts onOpenSession={openOnCanvas} />}
        {page === "files" && <Files onDirtyChange={onDirtyChange} />}
        {page === "canvas" && (
          <Canvas
            sessionIds={openSessions}
            onClose={(id) => setOpenSessions((prev) => prev.filter((x) => x !== id))}
            onOpen={openOnCanvas}
          />
        )}
      </main>
    </div>
  );
}
