import { useCallback, useEffect, useState } from "react";
import { api, clearToken, getToken, setToken, UnauthorizedError } from "./api";
import { Home } from "./pages/Home";
import { Canvas } from "./pages/Canvas";
import { Login } from "./pages/Login";
import { Files } from "./pages/Files";

type Page = "home" | "canvas" | "files";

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

  if (authed === null) return <div className="center">Загрузка…</div>;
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
      <nav className="topbar">
        <strong>Agent Panel</strong>
        <button className={page === "home" ? "active" : ""} onClick={() => goTo("home")}>
          Главная
        </button>
        <button className={page === "canvas" ? "active" : ""} onClick={() => goTo("canvas")}>
          Холст
        </button>
        <button className={page === "files" ? "active" : ""} onClick={() => goTo("files")}>
          Файлы
        </button>
        <span className="spacer" />
        <button
          onClick={() => {
            if (filesDirty && !window.confirm("Есть несохранённые правки. Выйти?")) return;
            clearToken();
            setAuthed(false);
          }}
        >
          Выйти
        </button>
      </nav>
      <main>
        {page === "home" && <Home onOpen={openOnCanvas} />}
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
