import { useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { getToken, wsUrl } from "../api";
import { useIsMobile } from "../useIsMobile";

// Клавиши, которых нет на клавиатуре телефона.
const KEYS: { label: string; data: string }[] = [
  { label: "Esc", data: "\x1b" },
  { label: "Tab", data: "\t" },
  { label: "↑", data: "\x1b[A" },
  { label: "↓", data: "\x1b[B" },
  { label: "←", data: "\x1b[D" },
  { label: "→", data: "\x1b[C" },
  { label: "^C", data: "\x03" },
  { label: "^D", data: "\x04" },
  { label: "^L", data: "\x0c" },
];

// Один терминал = одно WebSocket-соединение к сессии на сервере.
export function Terminal({ sessionId }: { sessionId: string }) {
  const mobile = useIsMobile();
  const hostRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const ctrlRef = useRef(false);
  const [ctrl, setCtrl] = useState(false);

  const send = (data: string) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "input", data }));
  };

  useEffect(() => {
    const term = new XTerm({
      fontSize: window.matchMedia("(max-width: 768px)").matches ? 12 : 13,
      cursorBlink: true,
      theme: { background: "#0a0d12" },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hostRef.current!);
    termRef.current = term;

    const ws = new WebSocket(wsUrl());
    wsRef.current = ws;
    const sendResize = () =>
      ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "auth", token: getToken(), sessionId }));
      sendResize();
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "output") term.write(msg.data);
      if (msg.type === "exit") term.write(`\r\n\x1b[33m[процесс завершён, код ${msg.code}]\x1b[0m\r\n`);
    };
    ws.onclose = (ev) => term.write(`\r\n\x1b[31m[соединение закрыто: ${ev.reason || ev.code}]\x1b[0m\r\n`);

    const sub = term.onData((data) => {
      // Экранная кнопка Ctrl: следующая буква уходит как Ctrl+буква.
      if (ctrlRef.current && data.length === 1 && /[a-z@\[\\\]^_]/i.test(data)) {
        data = String.fromCharCode(data.toUpperCase().charCodeAt(0) & 31);
        ctrlRef.current = false;
        setCtrl(false);
      }
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "input", data }));
    });

    // Подгоняем размер терминала под контейнер (поворот экрана, клавиатура, изменение карточки).
    const ro = new ResizeObserver(() => {
      try {
        fit.fit();
        sendResize();
      } catch {
        /* контейнер скрыт */
      }
    });
    ro.observe(hostRef.current!);

    return () => {
      ro.disconnect();
      sub.dispose();
      ws.close();
      term.dispose();
    };
  }, [sessionId]);

  return (
    <div className="terminal">
      <div className="xterm-host" ref={hostRef} />
      {mobile && (
        <div className="keybar">
          <button
            className={ctrl ? "active" : ""}
            onClick={() => {
              ctrlRef.current = !ctrlRef.current;
              setCtrl(ctrlRef.current);
              termRef.current?.focus();
            }}
          >
            Ctrl
          </button>
          {KEYS.map((k) => (
            <button
              key={k.label}
              onClick={() => {
                send(k.data);
                termRef.current?.focus();
              }}
            >
              {k.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

