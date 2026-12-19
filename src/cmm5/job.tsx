// Une action lancée depuis un gestionnaire : le module décrit quoi faire (`Job`), cette carte l'exécute
// une seule fois, affiche l'état réel de chaque ligne puis le bilan. Une exception devient un échec lisible.

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { HeroModule } from "../components/HeroImage";
import { useI18n } from "../i18n";
import { chime } from "../lib/chime";
import { ExecCard, type ExecRow, type RowState } from "./Exec";

export interface JobResult {
  /** Tout ce qui était demandé est fait : la carte des résultats sera marquée « OK ». */
  ok: boolean;
  title: string;
  text?: ReactNode;
  /** Suite proposée à la place de « Terminé » (ex. les restes d'une application). */
  next?: { label: string; key: string };
}

export interface JobControl {
  set: (id: string, state: RowState, detail?: string) => void;
  stopped: () => boolean;
}

export interface Job {
  title: string;
  text?: string;
  rows: Omit<ExecRow, "state">[];
  history: string;
  /** Présent : bouton Stop. Le travail s'arrête après l'élément en cours (`stopped`). */
  stop?: () => void;
  go: (c: JobControl) => Promise<JobResult>;
}

const SHOWN = 300;

export function JobCard({ hero, job, onEnd, onClose }: { hero: HeroModule; job: Job; onEnd: (ok: boolean) => void; onClose: (next?: string) => void }) {
  const { t } = useI18n();
  const [rows, setRows] = useState<ExecRow[]>(() => job.rows.slice(0, SHOWN).map((r) => ({ ...r, state: "wait" })));
  const [result, setResult] = useState<JobResult | null>(null);
  const [stopping, setStopping] = useState(false);
  const stop = useRef(false);
  const started = useRef(false);
  useEffect(() => {
    // Gardé par la référence : le double montage de StrictMode ne doit pas lancer l'action deux fois.
    if (started.current) return;
    started.current = true;
    const end = (r: JobResult) => {
      setResult(r);
      chime(r.ok);
      onEnd(r.ok);
    };
    job
      .go({
        set: (id, state, detail) => setRows((l) => l.map((r) => (r.id === id ? { ...r, state, detail: detail ?? r.detail } : r))),
        stopped: () => stop.current,
      })
      .then(end, (e: unknown) => {
        setRows((l) => l.map((r) => (r.state === "run" || r.state === "wait" ? { ...r, state: "fail" } : r)));
        end({ ok: false, title: t("exec.error"), text: e instanceof Error ? e.message : String(e) });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <ExecCard
      hero={hero}
      done={!!result}
      title={result ? result.title : job.title}
      text={result ? result.text : stopping ? t("exec.stopping") : job.text}
      rows={rows}
      historyTitle={job.history}
      actions={
        result ? (
          <>
            {result.next && (
              <button type="button" className="cc5-glass-btn" onClick={() => onClose(result.next!.key)}>
                {result.next.label}
              </button>
            )}
            <button type="button" className="cc5-glass-btn cc5-white" onClick={() => onClose()}>
              {t("exec.done")}
            </button>
          </>
        ) : job.stop ? (
          <button
            type="button"
            className="cc5-glass-btn"
            disabled={stopping}
            onClick={() => {
              stop.current = true;
              setStopping(true);
              job.stop!();
            }}
          >
            {t("cm.btn.stop")}
          </button>
        ) : null
      }
    />
  );
}
