import { useCallback, useEffect, useState, type ComponentType } from "react";
import { api, clearToken, getToken, setToken, UnauthorizedError } from "./api";
import { Home } from "./pages/Home";
import { Canvas } from "./pages/Canvas";
import { Login } from "./pages/Login";
import { Files } from "./pages/Files";
import { Project } from "./pages/Project";
import { Hosts } from "./pages/Hosts";
import { IconCanvas, IconFile, IconHome, IconProject, IconServer } from "./components/icons";

type Page = "home" | "hosts" | "canvas" | "project" | "files";

const PAGES: { id: Page; title: string; icon: ComponentType<{ size?: number }> }[] = [
  { id: "home", title: "Главная", icon: IconHome },
  { id: "hosts", title: "Машины", icon: IconServer },
  { id: "canvas", title: "Холст", icon: IconCanvas },
  { id: "project", title: "Проект", icon: IconProject },
  { id: "files", title: "Файлы", icon: IconFile },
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
          className="logout logout-mobile"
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
        {PAGES.map((item) => {
          const Icon = item.icon;
          return (
            <button key={item.id} className={page === item.id ? "tab-link active" : "tab-link"} onClick={() => goTo(item.id)}>
              <span className="tab-icon" aria-hidden="true">
                <Icon size={18} />
              </span>
              <span className="tab-label">{item.title}</span>
            </button>
          );
        })}
        <button
          className="logout logout-desktop"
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
        {page === "hosts" && <Hosts onOpenSession={openOnCanvas} />}
        {page === "project" && <Project />}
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
