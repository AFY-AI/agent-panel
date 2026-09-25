// Заглушка встроенного браузера для агентов. Будет сделан позже.
export function BrowserStub() {
  return (
    <div className="browser-stub">
      <p>Встроенный браузер агента — ещё не реализован.</p>
      <p className="muted">План: отдельный headless-браузер в контейнере, которым может управлять агент.</p>
    </div>
  );
}
