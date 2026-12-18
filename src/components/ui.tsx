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
  // Icône CMM X 4.15.15 (PNG 512×512) alignée sur le titre : même repère visuel que la sidebar,
  // fidélité Phase 6. `icon` optionnel : rien s'affiche si la route n'a pas d'équivalent CMM X.
  return (
    <header className="page-head">
      <div className="page-head-main">
        {icon && <img className="page-head-icon" src={icon} alt="" aria-hidden="true" draggable={false} />}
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

/**
 * Boîte de dialogue VRAIMENT modale : `<dialog>` natif ouvert par `showModal()`. Le navigateur la
 * place dans la couche supérieure (au-dessus de la barre de titre et du shell), rend tout le reste
 * inerte et garde le focus dedans ; Échap passe par l'événement `cancel`. Le premier bouton reçoit
 * le focus (pour une action destructive : Annuler en premier), le focus revient à l'élément
 * d'origine à la fermeture. Couleur du texte fixée par `.dialog` (audit Codex 2026-12-18 : elle
 * héritait du blanc des vues CMM 5 et devenait illisible en thème clair).
 */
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
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const prev = document.activeElement as HTMLElement | null;
    // jsdom (tests) n'implémente pas showModal : repli sur l'attribut `open`.
    if (typeof d.showModal === "function") d.showModal();
    else d.setAttribute("open", "");
    d.querySelector<HTMLElement>("button")?.focus();
    const onCancel = (e: Event) => {
      e.preventDefault();
      close.current();
    };
    d.addEventListener("cancel", onCancel);
    return () => {
      d.removeEventListener("cancel", onCancel);
      if (typeof d.close === "function" && d.open) d.close();
      prev?.focus();
    };
  }, []);
  return (
    <dialog
      className="dialog"
      aria-labelledby="dialog-title"
      ref={ref}
      onMouseDown={(e) => {
        // Le fond (::backdrop) appartient au <dialog> : on ne ferme que hors de sa boîte.
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (!inside) close.current();
      }}
    >
      <h2 id="dialog-title">{title}</h2>
      {children}
      <div className="row">{actions}</div>
    </dialog>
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
