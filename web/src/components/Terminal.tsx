import { useEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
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

// Большая вставка уходит кусками: pty не любит, когда в него за один раз
// выливают сотни килобайт, а строка в каноническом режиме ограничена 4096 байтами.
const CHUNK = 4096;
const CHUNK_DELAY_MS = 8;
const RECONNECT_DELAYS_MS = [500, 1500, 3000, 6000];

// Один терминал = одно WebSocket-соединение к сессии на сервере.
export function Terminal({ sessionId }: { sessionId: string }) {
  const mobile = useIsMobile();
  const hostRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const ctrlRef = useRef(false);
  const queueRef = useRef<string[]>([]);
  const pumpingRef = useRef(false);
  const [ctrl, setCtrl] = useState(false);

  const pump = () => {
    if (pumpingRef.current) return;
    pumpingRef.current = true;
    const step = () => {
      const ws = wsRef.current;
      const next = queueRef.current.shift();
      if (next === undefined) {
        pumpingRef.current = false;
        return;
      }
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        queueRef.current.unshift(next);
        pumpingRef.current = false;
        return;
      }
      ws.send(JSON.stringify({ type: "input", data: next }));
      if (queueRef.current.length) setTimeout(step, CHUNK_DELAY_MS);
      else pumpingRef.current = false;
    };
    step();
  };

  const send = (data: string) => {
    if (!data) return;
    for (let i = 0; i < data.length; i += CHUNK) queueRef.current.push(data.slice(i, i + CHUNK));
    pump();
  };

  useEffect(() => {
    const term = new XTerm({
      fontSize: window.matchMedia("(max-width: 768px)").matches ? 12 : 13,
      cursorBlink: true,
      theme: { background: getComputedStyle(document.documentElement).getPropertyValue("--term-bg").trim() || "#0a0d12" },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hostRef.current!);
    termRef.current = term;

    let closed = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let exited = false;

    const connect = () => {
      const ws = new WebSocket(wsUrl());
      wsRef.current = ws;
      const sendResize = () =>
        ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));

      ws.onopen = () => {
        attempt = 0;
        ws.send(JSON.stringify({ type: "auth", token: getToken(), sessionId }));
        sendResize();
        pump();
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === "output") term.write(msg.data);
        if (msg.type === "exit") {
          exited = true;
          term.write(`\r\n\x1b[33m[процесс завершён, код ${msg.code}]\x1b[0m\r\n`);
        }
      };
      ws.onclose = (ev) => {
        if (closed || exited) {
          if (!exited) term.write(`\r\n\x1b[31m[соединение закрыто: ${ev.reason || ev.code}]\x1b[0m\r\n`);
          return;
        }
        // Сокет могли прибить молча (мобильная сеть, прокси, спящий ноутбук).
        // Переподключаемся сами: сервер при подключении отдаст весь scrollback.
        if (attempt >= RECONNECT_DELAYS_MS.length) {
          term.write(`\r\n\x1b[31m[соединение потеряно, переподключение не удалось]\x1b[0m\r\n`);
          return;
        }
        term.write(`\r\n\x1b[33m[соединение потеряно, переподключаюсь…]\x1b[0m\r\n`);
        const delay = RECONNECT_DELAYS_MS[attempt++];
        retryTimer = setTimeout(() => {
          if (!closed) connect();
        }, delay);
      };
    };
    connect();

    const sub = term.onData((data) => {
      // Экранная кнопка Ctrl: следующая буква уходит как Ctrl+буква.
      if (ctrlRef.current && data.length === 1 && /[a-z@\[\\\]^_]/i.test(data)) {
        data = String.fromCharCode(data.toUpperCase().charCodeAt(0) & 31);
        ctrlRef.current = false;
        setCtrl(false);
      }
      send(data);
    });

    // Подгоняем размер терминала под контейнер (поворот экрана, клавиатура, изменение карточки).
    const ro = new ResizeObserver(() => {
      try {
        fit.fit();
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
      } catch {
        /* контейнер скрыт */
      }
    });
    ro.observe(hostRef.current!);

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      ro.disconnect();
      sub.dispose();
      wsRef.current?.close();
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
