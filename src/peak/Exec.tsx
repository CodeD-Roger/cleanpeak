// Carte d'exécution commune (démonstration, 5 min 22 s, 9 min 10 s, 11 min 46 s) : petite illustration à
// gauche et une ligne par élément ; à la fin l'illustration grandit et déborde, le bilan remplace la
// liste, « Afficher l'historique » la remontre. L'état d'une ligne vient du moteur, jamais d'un minuteur.

import { Check, Minus, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { HeroImage, type HeroModule } from "../components/HeroImage";
import { useI18n } from "../i18n";
import "./exec.css";

export type RowState = "wait" | "run" | "ok" | "fail" | "skip";

export interface ExecRow {
  id: string;
  label: string;
  icon?: string;
  detail?: string;
  /** Absent : le moteur ne donne pas d'état pour cette ligne. */
  state?: RowState;
}

export function ExecRows({ rows, className }: { rows: ExecRow[]; className?: string }) {
  const { t } = useI18n();
  return (
    <ul role="list" className={className}>
      {rows.map((r) => (
        <li key={r.id} className={r.state && `cc5-exec-${r.state}`}>
          {r.icon && <img src={r.icon} alt="" draggable={false} />}
          <span title={r.label}>{r.label}</span>
          <small>{r.detail}</small>
          {r.state && <State state={r.state} label={t(`exec.${r.state}`)} />}
        </li>
      ))}
    </ul>
  );
}

export function ExecCard({
  hero,
  done,
  title,
  text,
  rows,
  historyTitle,
  actions,
  extra,
  headingId = "exec-title",
}: {
  hero: HeroModule;
  done: boolean;
  title: string;
  text?: ReactNode;
  rows: ExecRow[];
  /** Présent : « Afficher l'historique » une fois terminé. */
  historyTitle?: string;
  actions?: ReactNode;
  extra?: ReactNode;
  headingId?: string;
}) {
  const { t } = useI18n();
  const [history, setHistory] = useState(false);
  const list = !done || history;
  return (
    <div className={`cc5-exec mv${done && !history ? " cc5-exec-done" : ""}`} data-exec>
      <div className="cc5-exec-glass" aria-hidden="true" />
      <div className="cc5-exec-art" aria-hidden="true">
        <HeroImage module={hero} state="intro" size={190} />
      </div>
      <div className="cc5-exec-body" key={`${done}-${history}`} aria-live="polite">
        <h1 id={headingId}>{history ? historyTitle : title}</h1>
        {text && !history && <div className="cc5-exec-text">{text}</div>}
        {list ? (
          <ExecRows rows={rows} />
        ) : (
          extra
        )}
      </div>
      {done && historyTitle && rows.length > 0 && (
        <button type="button" className="cc5-exec-log" onClick={() => setHistory((h) => !h)}>
          {t(history ? "exec.hide" : "cm.sc.viewLog")}
        </button>
      )}
      {actions && <div className="cc5-exec-foot">{actions}</div>}
    </div>
  );
}

function State({ state, label }: { state: RowState; label: string }) {
  return (
    <i className={state === "run" ? "cc5-exec-pie" : "cc5-exec-mark"} role="img" aria-label={label}>
      {state === "ok" ? <Check aria-hidden /> : state === "fail" ? <X aria-hidden /> : state === "skip" ? <Minus aria-hidden /> : null}
    </i>
  );
}
