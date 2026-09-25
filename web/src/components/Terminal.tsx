import { useEffect, useRef } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { getToken, wsUrl } from "../api";

// Один терминал = одно WebSocket-соединение к сессии на сервере.
export function Terminal({ sessionId, size }: { sessionId: string; size: { w: number; h: number } }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const termRef = useRef<XTerm | null>(null);

  useEffect(() => {
    const term = new XTerm({ fontSize: 13, cursorBlink: true, theme: { background: "#0b0e14" } });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hostRef.current!);
    fit.fit();
    termRef.current = term;
    fitRef.current = fit;

    const ws = new WebSocket(wsUrl());
    wsRef.current = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "auth", token: getToken(), sessionId }));
      ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "output") term.write(msg.data);
      if (msg.type === "exit") term.write(`\r\n\x1b[33m[процесс завершён, код ${msg.code}]\x1b[0m\r\n`);
    };
    ws.onclose = (ev) => term.write(`\r\n\x1b[31m[соединение закрыто: ${ev.reason || ev.code}]\x1b[0m\r\n`);
    const sub = term.onData((data) => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ type: "input", data })));

    return () => {
      sub.dispose();
      ws.close();
      term.dispose();
    };
  }, [sessionId]);

  // Подгоняем размер терминала под карточку.
  useEffect(() => {
    const fit = fitRef.current;
    const term = termRef.current;
    const ws = wsRef.current;
    if (!fit || !term) return;
    fit.fit();
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
  }, [size.w, size.h]);

  return <div className="xterm-host" ref={hostRef} />;
}
