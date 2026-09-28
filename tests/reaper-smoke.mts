// Проверка автоочистки сессий. Запуск: SESSION_IDLE_TTL_MIN=0.02 SESSION_EXITED_TTL_MIN=0.02 npx tsx tests/reaper-smoke.mts
import { createSession, listSessions, startReaper } from "../server/sessions.js";

const idle = createSession({ agentId: "shell" });
const done = createSession({ agentId: "shell" });
done.pty.write("exit\n");
startReaper();

setTimeout(() => {
  const left = listSessions();
  console.log("REMAINING", left.length, JSON.stringify(left.map((s) => s.id)));
  console.log("idle reaped:", !left.some((s) => s.id === idle.id));
  console.log("exited reaped:", !left.some((s) => s.id === done.id));
  process.exit(left.length === 0 ? 0 : 1);
}, 75_000);
