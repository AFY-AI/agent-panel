import { useCallback, useEffect, useState } from "react";
import { api, type AgentInfo, type HostInfo, type HostPayload, type ProbeResult } from "../api";
import { Badge, Button, Card, EmptyState, Field, LoadError, Notice, Page } from "../components/ui";

const EMPTY: HostPayload = { label: "", host: "", port: 22, user: "", auth: "key", keyPath: "~/.ssh/id_ed25519" };

function authLabel(host: HostInfo): string {
  if (host.auth === "password") return host.hasPassword ? "пароль сохранён" : "пароль не сохранён";
  if (host.auth === "agent") return "ssh-agent / ~/.ssh/config";
  return host.keyPath ? `ключ ${host.keyPath}` : "ключ";
}

function lastUsed(host: HostInfo): string {
  if (!host.lastUsedAt) return "ещё не подключались";
  const date = new Date(host.lastUsedAt);
  return `последнее подключение ${date.toLocaleDateString("ru-RU")} ${date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`;
}

export function Hosts(props: { onOpenSession: (id: string) => void }) {
  const [hosts, setHosts] = useState<HostInfo[]>([]);
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [meta, setMeta] = useState<{ ssh: boolean } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [probes, setProbes] = useState<Record<string, ProbeResult | "pending">>({});
  const [busy, setBusy] = useState("");
  const [loadError, setLoadError] = useState("");

  const load = () =>
    api<HostInfo[]>("/hosts")
      .then(setHosts)
      .catch((e) => setNotice({ tone: "error", text: (e as Error).message }));

  const loadSupport = useCallback(() => {
    setLoadError("");
    Promise.all([api<AgentInfo[]>("/agents"), api<{ ssh: boolean }>("/meta")])
      .then(([agentList, metaInfo]) => {
        setAgents(agentList);
        setMeta(metaInfo);
      })
      .catch((e) => setLoadError((e as Error).message));
  }, []);

  useEffect(() => {
    load();
    loadSupport();
  }, [loadSupport]);

  async function connect(host: HostInfo, agentId = "shell") {
    setBusy(host.id);
    setNotice(null);
    try {
      const res = await api<{ id: string }>("/sessions", {
        method: "POST",
        body: JSON.stringify({ agentId, hostId: host.id }),
      });
      props.onOpenSession(res.id);
      load();
    } catch (e) {
      setNotice({ tone: "error", text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }

  async function probe(host: HostInfo) {
    setProbes((p) => ({ ...p, [host.id]: "pending" }));
    try {
      const result = await api<ProbeResult>(`/hosts/${host.id}/probe`, { method: "POST" });
      setProbes((p) => ({ ...p, [host.id]: result }));
    } catch (e) {
      setProbes((p) => ({ ...p, [host.id]: { reachable: false, ms: 0, detail: (e as Error).message } }));
    }
  }

  async function remove(host: HostInfo) {
    if (!window.confirm(`Удалить машину «${host.label}» из каталога? Сохранённый пароль тоже удалится.`)) return;
    try {
      await api(`/hosts/${host.id}`, { method: "DELETE" });
      setNotice({ tone: "ok", text: `Машина «${host.label}» удалена` });
      load();
    } catch (e) {
      setNotice({ tone: "error", text: (e as Error).message });
    }
  }

  return (
    <Page
      title="Машины"
      subtitle="Подключение к своим серверам из браузера. Данные профилей хранятся только на этом сервере."
      actions={<Button variant="primary" onClick={() => { setCreating(true); setEditing(null); }}>Добавить машину</Button>}
    >
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {loadError && <LoadError message={`Не удалось загрузить список агентов: ${loadError}`} onRetry={loadSupport} />}
      {meta && !meta.ssh && (
        <Notice tone="error">
          На сервере не найден ssh. Установи openssh-client — без него подключение к другим машинам работать не будет.
        </Notice>
      )}

      {(creating || editing) && (
        <Card title={editing ? "Изменить машину" : "Новая машина"}>
          <HostForm
            host={editing ? hosts.find((h) => h.id === editing) ?? null : null}
            onCancel={() => {
              setCreating(false);
              setEditing(null);
            }}
            onSaved={(message) => {
              setCreating(false);
              setEditing(null);
              setNotice({ tone: "ok", text: message });
              load();
            }}
            onError={(message) => setNotice({ tone: "error", text: message })}
          />
        </Card>
      )}

      <div className="host-grid">
        {hosts.map((host) => {
          const probeResult = probes[host.id];
          return (
            <Card key={host.id} className={host.local ? "host-card local" : "host-card"}>
              <div className="host-head">
                <div className="host-title">
                  <strong>{host.label}</strong>
                  {host.local && <Badge tone="ok">локально</Badge>}
                  {!host.local && <Badge>{host.auth === "password" ? "пароль" : host.auth === "agent" ? "ssh-agent" : "ключ"}</Badge>}
                </div>
                <span className="muted host-address">{host.local ? host.host : `${host.user}@${host.host}:${host.port}`}</span>
              </div>

              {!host.local && (
                <p className="muted host-meta">
                  {authLabel(host)} · {lastUsed(host)}
                </p>
              )}

              {probeResult && (
                <p className={probeResult === "pending" ? "muted" : probeResult.reachable ? "notice ok" : "notice error"}>
                  {probeResult === "pending" ? "Проверяю…" : `${probeResult.detail} · ${probeResult.ms} мс`}
                </p>
              )}

              <div className="host-actions">
                <Button variant="primary" busy={busy === host.id} onClick={() => connect(host, "shell")}>
                  Терминал
                </Button>
                {agents
                  .filter((a) => a.id !== "shell" && (host.local ? a.installed : true))
                  .map((agent) => (
                    <Button key={agent.id} onClick={() => connect(host, agent.id)}>
                      {agent.name}
                    </Button>
                  ))}
                {!host.local && <Button onClick={() => probe(host)}>Проверить</Button>}
                {!host.local && (
                  <Button
                    onClick={() => {
                      setEditing(host.id);
                      setCreating(false);
                    }}
                  >
                    Изменить
                  </Button>
                )}
                {!host.local && (
                  <Button variant="danger" onClick={() => remove(host)}>
                    Удалить
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {hosts.length <= 1 && !creating && (
        <EmptyState
          title="Каталог пуст"
          hint="Добавь машину — панель запомнит адрес, пользователя и способ входа. Пароль, если он нужен, шифруется и обратно не отдаётся."
        />
      )}
    </Page>
  );
}

function HostForm(props: {
  host: HostInfo | null;
  onCancel: () => void;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [form, setForm] = useState<HostPayload>(() =>
    props.host
      ? {
          label: props.host.label,
          host: props.host.host,
          port: props.host.port,
          user: props.host.user,
          auth: props.host.auth,
          keyPath: props.host.keyPath ?? "",
          group: props.host.group,
        }
      : { ...EMPTY },
  );
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const set = <K extends keyof HostPayload>(key: K, value: HostPayload[K]) => setForm((f) => ({ ...f, [key]: value }));

  async function save() {
    setBusy(true);
    setError("");
    try {
      const payload: HostPayload = { ...form, port: Number(form.port) };
      if (form.auth === "password") {
        if (password) payload.password = password;
        else if (!props.host?.hasPassword) throw new Error("Введи пароль для входа");
      } else {
        delete payload.password;
      }
      if (form.auth !== "key") delete payload.keyPath;
      if (props.host) {
        await api(`/hosts/${props.host.id}`, { method: "PUT", body: JSON.stringify(payload) });
        props.onSaved(`Машина «${payload.label}» обновлена`);
      } else {
        await api("/hosts", { method: "POST", body: JSON.stringify(payload) });
        props.onSaved(`Машина «${payload.label}» добавлена`);
      }
    } catch (e) {
      setError((e as Error).message);
      props.onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="host-form">
      <div className="form-grid">
        <Field label="Название">
          <input value={form.label} onChange={(e) => set("label", e.target.value)} placeholder="Домашний сервер" />
        </Field>
        <Field label="Адрес" hint="Имя хоста или IP, без ssh://">
          <input value={form.host} onChange={(e) => set("host", e.target.value)} placeholder="server.example.com" />
        </Field>
        <Field label="Порт">
          <input value={String(form.port)} onChange={(e) => set("port", Number(e.target.value) || 0)} inputMode="numeric" />
        </Field>
        <Field label="Пользователь">
          <input value={form.user} onChange={(e) => set("user", e.target.value)} placeholder="root" autoCapitalize="off" />
        </Field>
      </div>

      <Field label="Вход">
        <div className="segmented">
          <button className={form.auth === "key" ? "active" : ""} onClick={() => set("auth", "key")}>
            Ключ
          </button>
          <button className={form.auth === "agent" ? "active" : ""} onClick={() => set("auth", "agent")}>
            ssh-agent
          </button>
          <button className={form.auth === "password" ? "active" : ""} onClick={() => set("auth", "password")}>
            Пароль
          </button>
        </div>
      </Field>

      {form.auth === "key" && (
        <Field label="Путь к ключу" hint="Файл на этом сервере, например ~/.ssh/id_ed25519">
          <input value={form.keyPath ?? ""} onChange={(e) => set("keyPath", e.target.value)} />
        </Field>
      )}
      {form.auth === "agent" && (
        <p className="muted">
          Используется ssh-agent и ~/.ssh/config этого сервера. Самый безопасный вариант: пароли нигде не хранятся.
        </p>
      )}
      {form.auth === "password" && (
        <Field
          label={props.host?.hasPassword ? "Новый пароль" : "Пароль"}
          hint="Хранится в зашифрованном виде и никогда не возвращается в браузер. Оставь пустым, чтобы не менять."
        >
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </Field>
      )}

      <div className="form-actions">
        <Button variant="primary" busy={busy} onClick={save}>
          {props.host ? "Сохранить" : "Добавить"}
        </Button>
        <Button onClick={props.onCancel}>Отмена</Button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
