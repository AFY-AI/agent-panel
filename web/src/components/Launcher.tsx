import { useCallback, useEffect, useState } from "react";
import { api, type AgentInfo, type HostInfo } from "../api";
import { Button, Field, LoadError, Notice } from "./ui";

interface Projects {
  root: string;
  projects: { name: string; path: string }[];
}

/** Быстрый запуск: машина → агент → папка. Один и тот же блок на главной и на экране машин. */
export function Launcher(props: { onLaunched: (id: string) => void; fixedHostId?: string }) {
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [hosts, setHosts] = useState<HostInfo[]>([]);
  const [projects, setProjects] = useState<Projects | null>(null);
  const [hostId, setHostId] = useState(props.fixedHostId ?? "local");
  const [agentId, setAgentId] = useState("shell");
  const [project, setProject] = useState("");
  const [remoteDir, setRemoteDir] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoadError("");
    Promise.all([api<AgentInfo[]>("/agents"), api<HostInfo[]>("/hosts"), api<Projects>("/projects")])
      .then(([agentList, hostList, projectList]) => {
        setAgents(agentList);
        setHosts(hostList);
        setProjects(projectList);
      })
      .catch((e) => setLoadError((e as Error).message));
  }, []);

  useEffect(load, [load]);

  useEffect(() => {
    if (props.fixedHostId) setHostId(props.fixedHostId);
  }, [props.fixedHostId]);

  const remote = hostId !== "local";
  const currentHost = hosts.find((h) => h.id === hostId);
  const currentAgent = agents.find((a) => a.id === agentId);

  const launch = async () => {
    setError("");
    setBusy(true);
    try {
      const res = await api<{ id: string }>("/sessions", {
        method: "POST",
        body: JSON.stringify({
          agentId,
          hostId,
          project: remote ? undefined : project || undefined,
          remoteDir: remote ? remoteDir || undefined : undefined,
        }),
      });
      props.onLaunched(res.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="launcher">
      {loadError && <LoadError message={`Не удалось загрузить машины и агентов: ${loadError}`} onRetry={load} />}
      {!props.fixedHostId && (
        <Field label="Машина">
          <select value={hostId} onChange={(e) => setHostId(e.target.value)}>
            {hosts.map((h) => (
              <option key={h.id} value={h.id}>
                {h.label}
                {h.local ? "" : ` — ${h.user}@${h.host}`}
              </option>
            ))}
            {hosts.length === 0 && <option value="local">Эта машина</option>}
          </select>
        </Field>
      )}

      <Field label="Агент">
        <select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
          {agents.map((a) => (
            <option key={a.id} value={a.id} disabled={!a.installed && !remote}>
              {a.name}
              {!a.installed && !remote ? " (не установлен)" : ""}
            </option>
          ))}
        </select>
      </Field>

      {remote ? (
        <Field label="Папка на машине" hint="Необязательно. Пусто — домашняя папка пользователя.">
          <input value={remoteDir} onChange={(e) => setRemoteDir(e.target.value)} placeholder="~/projects/app" />
        </Field>
      ) : (
        <Field label="Папка проекта">
          <select value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">{projects ? `${projects.root} (корень)` : "…"}</option>
            {projects?.projects.map((p) => (
              <option key={p.path} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      )}

      <Button variant="primary" busy={busy} onClick={launch}>
        {remote ? `Подключиться${currentHost ? ` к ${currentHost.label}` : ""}` : `Запустить ${currentAgent?.name ?? ""}`}
      </Button>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
