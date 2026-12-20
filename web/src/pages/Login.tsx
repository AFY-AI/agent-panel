import { useState } from "react";

export function Login({ onLogin }: { onLogin: (token: string) => Promise<boolean> }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <div className="center">
      <form
        className="card login"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          if (!(await onLogin(token.trim()))) setError("Неверный токен");
          setBusy(false);
        }}
      >
        <h1>Agent Panel</h1>
        <p className="muted">Токен доступа из файла .env на сервере (или временный токен из консоли при первом запуске).</p>
        <label className="field">
          <span className="field-label">Токен</span>
          <input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="токен"
            autoFocus
            autoComplete="current-password"
          />
        </label>
        <button className="btn primary" type="submit" disabled={busy || !token.trim()}>
          {busy ? "…" : "Войти"}
        </button>
        {error && <p className="notice error">{error}</p>}
        <p className="field-hint muted">Токен хранится только в этом браузере и передаётся в заголовке запроса.</p>
      </form>
    </div>
  );
}
