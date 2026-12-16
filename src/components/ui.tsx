import { AlertTriangle, Info, RefreshCw } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { useI18n } from "../i18n";
import { ApiError } from "../bridge/api";

export function Logo() {
  return (
    <svg viewBox="0 0 1024 1024" aria-hidden="true">
      <defs>
        <linearGradient id="logo-sweep" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#2DD4BF" />
          <stop offset="1" stopColor="#818CF8" />
        </linearGradient>
      </defs>
      <rect x="64" y="64" width="896" height="896" rx="220" fill="#151D2B" />
      <path d="M250 640 C 360 420, 560 330, 780 360" fill="none" stroke="url(#logo-sweep)" strokeWidth="92" strokeLinecap="round" />
      <path d="M300 760 C 420 640, 560 590, 720 600" fill="none" stroke="#2DD4BF" strokeOpacity=".45" strokeWidth="56" strokeLinecap="round" />
      <circle cx="742" cy="236" r="58" fill="#E6FFFA" />
    </svg>
  );
}

export function PageHead({ title, sub, actions, icon }: { title: string; sub?: string; actions?: ReactNode; icon?: string }) {
  // Icône CleanPeak duotone (exercice 2.2) inlinée pour que `currentColor` et
  // `var(--cp-cuivre-500)` héritent du style de la page. `icon` = markup SVG brut (string)
  // fourni par ROUTE_ICONS ; `undefined` ⇒ pas d'icône. Le markup provient d'assets au build,
  // jamais d'une entrée utilisateur, d'où `dangerouslySetInnerHTML` sans échappement.
  return (
    <header className="page-head">
      <div className="page-head-main">
        {icon && (
          <span
            className="page-head-icon"
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: icon }}
          />
        )}
        <div>
          <h1 className="page-title">{title}</h1>
          {sub && <p className="page-sub">{sub}</p>}
        </div>
      </div>
      {actions && <div className="row">{actions}</div>}
    </header>
  );
}

export function Note({ kind = "info", children }: { kind?: "info" | "warn" | "error"; children: ReactNode }) {
  const Icon = kind === "info" ? Info : AlertTriangle;
  return (
    <div className={`note ${kind === "info" ? "" : kind}`} role={kind === "error" ? "alert" : undefined}>
      <Icon aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

/** Affiche une erreur IPC telle quelle, avec un bouton pour réessayer. */
export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  const unsupported = error instanceof ApiError && error.code === "unsupported";
  const message = unsupported
    ? t("common.unsupportedOs")
    : error instanceof Error
      ? error.message
      : String(error);
  return (
    <Note kind={unsupported ? "info" : "error"}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span>{message}</span>
        {onRetry && !unsupported && (
          <button className="btn small" onClick={onRetry}>
            <RefreshCw aria-hidden="true" /> {t("common.retry")}
          </button>
        )}
      </div>
    </Note>
  );
}

export function Bar({ value, warn }: { value: number | null; warn?: boolean }) {
  return (
    <div className={`bar ${warn ? "warn" : ""}`} role="presentation">
      <span style={{ width: `${value ?? 0}%` }} />
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="grid" aria-busy="true">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton" style={{ width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}

export function Dialog({
  title,
  children,
  actions,
  onClose,
}: {
  title: string;
  children: ReactNode;
  actions: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus();
    };
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" ref={ref}>
        <h2 id="dialog-title">{title}</h2>
        {children}
        <div className="row">{actions}</div>
      </div>
    </div>
  );
}

/** Courbe simple des derniers échantillons (0–100). Les valeurs inconnues ne sont pas tracées. */
export function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const pts = values.map((v, i) => (v == null ? null : ([i, v] as const))).filter(Boolean) as (readonly [number, number])[];
  const n = Math.max(values.length - 1, 1);
  const x = (i: number) => (i / n) * 100;
  const y = (v: number) => 100 - v;
  const line = pts.map(([i, v], k) => `${k ? "L" : "M"}${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const area = pts.length > 1 ? `${line} L${x(pts[pts.length - 1][0])},100 L${x(pts[0][0])},100 Z` : "";
  return (
    <svg className="spark" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={label}>
      {area && <path className="area" d={area} />}
      {pts.length > 1 && <path className="line" d={line} />}
    </svg>
  );
}
