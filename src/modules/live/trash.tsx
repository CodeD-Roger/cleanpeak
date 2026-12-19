// Mise à la Corbeille de fichiers personnels : sélection un par un, confirmation, puis bilan réel du
// moteur. Rien n'est coché d'avance. Le moteur revérifie tout (fichier inchangé, dossier permis,
// dernier exemplaire d'un doublon) : l'écran ne fait que proposer.

import { useState } from "react";
import { api } from "../../bridge/api";
import type { CleanupOutcome, FileView } from "../../bridge/types";
import { outcomeComplete } from "../../app/scanHealth";
import { useStore } from "../../app/store";
import { Dialog, ErrorNote, Note } from "../../components/ui";
import { useI18n } from "../../i18n";
import { formatBytes, formatNumber } from "../../lib/format";
import { sum } from "./facts";

export function useTrash(source: "largest" | "duplicates", scanId: string | undefined, files: FileView[], onGone: (ids: number[]) => void) {
  const { info, demo } = useStore();
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<CleanupOutcome | null>(null);
  const chosen = files.filter((f) => picked.has(f.id));
  const toggle = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const run = () => {
    setAsk(false);
    setBusy(true);
    setError(null);
    setDone(null);
    api
      .personalTrash(source, scanId ?? "", chosen.map((f) => f.id))
      .then((r) => {
        setDone(r.outcome);
        setPicked(new Set());
        onGone(r.gone);
      })
      .catch(setError)
      .finally(() => setBusy(false));
  };
  /** Autre liste affichée : sélection et bilan de la précédente oubliés. */
  const reset = () => {
    setPicked(new Set());
    setDone(null);
    setError(null);
  };
  return { reset, enabled: info.capabilities.cleanup && !demo, picked, setPicked, toggle, chosen, ask, setAsk, busy, error, done, run };
}

type Trash = ReturnType<typeof useTrash>;

export function TrashCheck({ trash, file, blocked }: { trash: Trash; file: FileView; blocked?: string }) {
  const { t } = useI18n();
  const on = trash.picked.has(file.id);
  const why = !file.removable ? t("trash.protected") : !on && blocked ? blocked : undefined;
  return (
    <input
      type="checkbox"
      checked={on}
      disabled={trash.busy || !!why}
      title={why}
      aria-label={t("trash.pick", { name: file.name, folder: file.folder || "." })}
      onChange={() => trash.toggle(file.id)}
    />
  );
}

export function TrashBar({ trash }: { trash: Trash }) {
  const { t, locale } = useI18n();
  const v = { count: formatNumber(trash.chosen.length, locale), size: formatBytes(sum(trash.chosen.map((f) => f.size)), locale) };
  const o = trash.done;
  return (
    <>
      <div className="row tr-bar">
        <span className="muted">{trash.chosen.length ? t("trash.selected", v) : t("trash.none")}</span>
        <button
          type="button"
          className="btn primary"
          disabled={!trash.enabled || trash.busy || trash.chosen.length === 0}
          title={trash.enabled ? undefined : t("trash.unavailable")}
          onClick={() => trash.setAsk(true)}
        >
          {trash.busy ? t("trash.running") : t("trash.action")}
        </button>
      </div>
      {trash.error ? <ErrorNote error={trash.error} /> : null}
      <div role="status">
        {o && (
          <Note kind={outcomeComplete(o) ? "info" : "warn"}>
            {t("trash.done", { count: formatNumber(o.moved, locale), size: formatBytes(o.bytes_moved, locale) })}
            {o.skipped.length > 0 && (
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {o.skipped.map((s) => (
                  <li key={s.reason}>
                    {formatNumber(s.count, locale)} {t(`skip.${s.reason}`)}
                  </li>
                ))}
              </ul>
            )}
            {o.warning && <div>{o.warning}</div>}
          </Note>
        )}
      </div>
      {trash.ask && (
        <Dialog
          title={t("trash.askTitle", v)}
          onClose={() => trash.setAsk(false)}
          actions={
            <>
              <button className="btn" onClick={() => trash.setAsk(false)}>
                {t("common.cancel")}
              </button>
              <button className="btn danger" onClick={trash.run}>
                {t("trash.action")}
              </button>
            </>
          }
        >
          <p>{t("trash.askBody")}</p>
        </Dialog>
      )}
    </>
  );
}
