import { useEffect, useState } from "react";
import { api, type AgentInfo } from "../api";

interface Projects {
  root: string;
  projects: { name: string; path: string }[];
}

export function Launcher({ onLaunched }: { onLaunched: (id: string) => void }) {
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [projects, setProjects] = useState<Projects | null>(null);
  const [agentId, setAgentId] = useState("shell");
  const [project, setProject] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<AgentInfo[]>("/agents").then(setAgents).catch(console.error);
    api<Projects>("/projects").then(setProjects).catch(console.error);
  }, []);

  const launch = async () => {
    setError("");
    try {
      const res = await api<{ id: string }>("/sessions", {
        method: "POST",
        body: JSON.stringify({ agentId, project: project || undefined }),
      });
      onLaunched(res.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="launcher">
      <label>
        Папка проекта
        <select value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">{projects ? `${projects.root} (корень)` : "…"}</option>
          {projects?.projects.map((p) => (
            <option key={p.path} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Агент
        <select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
          {agents.map((a) => (
            <option key={a.id} value={a.id} disabled={!a.installed}>
              {a.name}
              {a.installed ? "" : " (не установлен)"}
            </option>
          ))}
        </select>
      </label>
      <button onClick={launch}>Запустить</button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
