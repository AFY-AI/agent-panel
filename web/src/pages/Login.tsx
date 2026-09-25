import { useState } from "react";

export function Login({ onLogin }: { onLogin: (token: string) => Promise<boolean> }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="center">
      <form
        className="card login"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          if (!(await onLogin(token.trim()))) setError("Неверный токен");
        }}
      >
        <h2>Agent Panel</h2>
        <p>Введи свой токен доступа из .env (или временный токен из консоли сервера).</p>
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="токен" autoFocus />
        <button type="submit">Войти</button>
        {error && <p className="error">{error}</p>}
      </form>
    </div>
  );
}
