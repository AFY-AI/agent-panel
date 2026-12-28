// Иконки навигации. Инлайн-SVG вместо глифов шрифта: глифы вроде ▣ и ◉ на части
// систем рисуются как «тофу» (пустой прямоугольник), а SVG выглядит одинаково везде.
const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

export function IconHome({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <path d="M4 10.7 12 4.2l8 6.5" />
      <path d="M6.6 9.6V19.8h10.8V9.6" />
    </svg>
  );
}

export function IconServer({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <rect x="3.6" y="4.6" width="16.8" height="6" rx="1.8" />
      <rect x="3.6" y="13.4" width="16.8" height="6" rx="1.8" />
      <path d="M7.2 7.6h.01M7.2 16.4h.01" />
    </svg>
  );
}

export function IconCanvas({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <rect x="3.8" y="3.8" width="7" height="7" rx="1.4" />
      <rect x="13.2" y="3.8" width="7" height="7" rx="1.4" />
      <rect x="3.8" y="13.2" width="7" height="7" rx="1.4" />
      <rect x="13.2" y="13.2" width="7" height="7" rx="1.4" />
    </svg>
  );
}

export function IconFile({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <path d="M6.4 3.8h7.2l4 4v12.4H6.4z" />
      <path d="M13.4 3.9v4.1h4.1" />
      <path d="M9.2 12.6h5.6M9.2 16h3.6" />
    </svg>
  );
}

export function IconFolder({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <path d="M3.8 7.2c0-1 .8-1.8 1.8-1.8h3.1l1.8 2.1h7.9c1 0 1.8.8 1.8 1.8v6.9c0 1-.8 1.8-1.8 1.8H5.6c-1 0-1.8-.8-1.8-1.8z" />
    </svg>
  );
}

export function IconPencil({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <path d="M4.4 19.6h4l9.2-9.2-4-4-9.2 9.2z" />
      <path d="M14.6 5.4l4 4" />
    </svg>
  );
}

export function IconMove({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <path d="M4.6 8.4V6.2c0-.9.7-1.6 1.6-1.6h3l1.7 2h6.9c.9 0 1.6.7 1.6 1.6v1.6" />
      <path d="M13.4 11.6h6.2v6.2h-6.2z" />
      <path d="M9.2 17.6H4.6" />
    </svg>
  );
}

export function IconTrash({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <path d="M4.8 7.2h14.4" />
      <path d="M9.4 7.2V5.4c0-.6.5-1 1-1h3.2c.5 0 1 .4 1 1v1.8" />
      <path d="M6.6 7.2l.9 11.2c0 .8.7 1.4 1.5 1.4h6c.8 0 1.5-.6 1.5-1.4l.9-11.2" />
    </svg>
  );
}

export function IconClose({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <path d="M6.6 6.6l10.8 10.8M17.4 6.6L6.6 17.4" />
    </svg>
  );
}

export function IconChevronDown({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <path d="M6.4 9.4L12 15l5.6-5.6" />
    </svg>
  );
}

export function IconArrowUpRight({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <path d="M7.4 16.6L16.6 7.4" />
      <path d="M9.6 7.4h7v7" />
    </svg>
  );
}

export function IconRefresh({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <path d="M19 12a7 7 0 1 1-2.1-5" />
      <path d="M19.4 4.6v4.2h-4.2" />
    </svg>
  );
}

export function IconPlus({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <path d="M12 5.4v13.2M5.4 12h13.2" />
    </svg>
  );
}

export function IconProject({ size = 18 }: { size?: number }) {
  return (
    <svg {...base(size)}>
      <circle cx="6.2" cy="6.4" r="2.4" />
      <circle cx="17.8" cy="6.4" r="2.4" />
      <circle cx="12" cy="17.6" r="2.4" />
      <path d="M8.3 7.4l2.5 7.6M15.7 7.4l-2.5 7.6M8.6 6.4h6.8" />
    </svg>
  );
}
