// Restes d'une application qui vient d'être désinstallée. Rien n'est coché d'avance : un dossier de
// réglages peut contenir des sauvegardes. Retirés dans le mode de suppression des Réglages, relu au
// moment de confirmer et affiché dans la confirmation.

import { useState } from "react";
import { useStore } from "../app/store";
import { outcomeComplete } from "../app/scanHealth";
import { api } from "../bridge/api";
import type { AppRemoval, CleanupOutcome, DeletionMode } from "../bridge/types";
import { Dialog, ErrorNote, Note } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes, formatNumber } from "../lib/format";
import { SkipList } from "./Cleanup";

export function Leftovers({ name, removal, onClose }: { name: string; removal: AppRemoval; onClose: () => void }) {
  const { t, locale } = useI18n();
  const { freshDeletionMode } = useStore();
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [mode, setMode] = useState<DeletionMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<CleanupOutcome | null>(null);
  const chosen = removal.leftovers.filter((l) => picked.has(l.id));
  const size = formatBytes(chosen.reduce((a, l) => a + l.bytes, 0), locale);
  const toggle = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const ask = () => {
    setError(null);
    freshDeletionMode().then(setMode).catch(setError);
  };
  const run = (m: DeletionMode) => {
    setMode(null);
    setBusy(true);
    api
      .leftoversClean(removal.scan_id ?? "", chosen.map((l) => l.id), m)
      .then((r) => setDone(r.outcome))
      .catch(setError)
      .finally(() => setBusy(false));
  };
  return (
    <section className="list left-box" aria-label={t("left.title", { name })}>
      <header className="list-row">
        <div>
          <div className="list-title">{t("left.title", { name })}</div>
          <div className="list-meta">{t("left.hint")}</div>
        </div>
        <button type="button" className="btn" disabled={busy} onClick={onClose}>
          {t(done ? "common.close" : "left.keep")}
        </button>
      </header>
      {!done &&
        removal.leftovers.map((l) => (
          <label key={l.id} className="list-row">
            <span className="row" style={{ minWidth: 0, flexWrap: "nowrap" }}>
              <input type="checkbox" checked={picked.has(l.id)} disabled={busy} onChange={() => toggle(l.id)} />
              <span className="mono" style={{ overflowWrap: "anywhere" }}>
                {l.display_path}
              </span>
            </span>
            <span className="size-cell">
              {formatBytes(l.bytes, locale)} · {t("common.files", { count: formatNumber(l.files, locale) })}
            </span>
          </label>
        ))}
      {!done && (
        <div className="list-row">
          <span className="muted">{chosen.length ? t("left.selected", { count: chosen.length, size }) : t("left.none")}</span>
          <button type="button" className="btn primary" disabled={busy || chosen.length === 0} onClick={ask}>
            {t(busy ? "left.running" : "left.go")}
          </button>
        </div>
      )}
      {error ? <ErrorNote error={error} /> : null}
      <div role="status">
        {done && (
          <Note kind={outcomeComplete(done) ? "info" : "warn"}>
            {t(`left.done.${done.mode}`, { count: formatNumber(done.moved, locale), size: formatBytes(done.bytes_moved, locale) })}
            <SkipList skipped={done.skipped} t={t} />
            {done.warning && <div>{done.warning}</div>}
          </Note>
        )}
      </div>
      {mode && (
        <Dialog
          title={t("left.askTitle", { count: chosen.length, size })}
          onClose={() => setMode(null)}
          actions={
            <>
              <button className="btn" onClick={() => setMode(null)}>
                {t("common.cancel")}
              </button>
              <button className="btn danger" onClick={() => run(mode)}>
                {t("left.go")}
              </button>
            </>
          }
        >
          <p>{t("left.askBody")}</p>
          <p>
            <strong>{t(`settings.deletion.${mode}`)}</strong> : {t(`settings.deletion.${mode}.hint`)}
          </p>
        </Dialog>
      )}
    </section>
  );
}
