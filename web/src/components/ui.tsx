import { useEffect, useState, type ReactNode } from "react";
import { IconChevronDown } from "./icons";

// Мелкие строительные блоки интерфейса. Один вид на все экраны:
// страница = заголовок + блоки, блок = карточка с заголовком и действиями.

export function Page(props: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="page">
      <header className="page-head">
        <div className="page-head-text">
          <h1>{props.title}</h1>
          {props.subtitle && <p className="muted">{props.subtitle}</p>}
        </div>
        {props.actions && <div className="page-head-actions">{props.actions}</div>}
      </header>
      {props.children}
    </div>
  );
}

export function Card(props: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section className={`card${props.className ? ` ${props.className}` : ""}`} id={props.id}>
      {(props.title || props.actions) && (
        <div className="card-head">
          {props.title && <h2>{props.title}</h2>}
          {props.actions && <div className="card-actions">{props.actions}</div>}
        </div>
      )}
      {props.children}
    </section>
  );
}

type ButtonProps = {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "ghost" | "quiet" | "danger";
  disabled?: boolean;
  type?: "button" | "submit";
  title?: string;
  busy?: boolean;
};

export function Button({ children, onClick, variant = "ghost", disabled, type = "button", title, busy }: ButtonProps) {
  return (
    <button className={`btn ${variant}${busy ? " busy" : ""}`} onClick={onClick} disabled={disabled || busy} type={type} title={title}>
      {busy ? "…" : children}
    </button>
  );
}

export function Field(props: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{props.label}</span>
      {props.children}
      {props.hint && <span className="field-hint muted">{props.hint}</span>}
    </label>
  );
}

export function Badge(props: { children: ReactNode; tone?: "neutral" | "ok" | "warn" | "bad" }) {
  return <span className={`badge ${props.tone ?? "neutral"}`}>{props.children}</span>;
}

export function Notice(props: { tone: "ok" | "error"; children: ReactNode }) {
  return (
    <p className={`notice ${props.tone}`} role="status">
      {props.children}
    </p>
  );
}

export function EmptyState(props: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{props.title}</strong>
      {props.hint && <p className="muted">{props.hint}</p>}
      {props.action}
    </div>
  );
}

const STORAGE_PREFIX = "agent-panel-collapse:";

/** Сворачиваемый блок. Состояние запоминается в браузере по ключу. */
export function Collapsible(props: {
  id: string;
  title: string;
  count?: number;
  defaultOpen?: boolean;
  hint?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const key = STORAGE_PREFIX + props.id;
  const [open, setOpen] = useState(() => {
    const saved = localStorage.getItem(key);
    if (saved === "1") return true;
    if (saved === "0") return false;
    return props.defaultOpen ?? true;
  });
  useEffect(() => localStorage.setItem(key, open ? "1" : "0"), [key, open]);
  return (
    <section className={`collapse${open ? " open" : ""}`}>
      <div className="collapse-head">
        <button className="collapse-toggle" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <span className={open ? "chevron" : "chevron closed"} aria-hidden="true">
            <IconChevronDown size={16} />
          </span>
          <span className="collapse-title">{props.title}</span>
          {props.count !== undefined && <span className="count">{props.count}</span>}
        </button>
        {props.actions && <div className="collapse-actions">{props.actions}</div>}
      </div>
      {props.hint && open && <p className="collapse-hint muted">{props.hint}</p>}
      {open && <div className="collapse-body">{props.children}</div>}
    </section>
  );
}

/** Ошибка загрузки блока: текст и кнопка повтора вместо пустого места. */
export function LoadError(props: { message: string; onRetry?: () => void }) {
  return (
    <div className="load-error" role="alert">
      <span className="load-error-text">{props.message}</span>
      {props.onRetry && <Button onClick={props.onRetry}>Повторить</Button>}
    </div>
  );
}
