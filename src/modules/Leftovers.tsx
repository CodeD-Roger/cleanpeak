// Restes d'une application qui vient d'être désinstallée. Rien n'est coché d'avance : un dossier de
// réglages peut contenir des sauvegardes. Retirés dans le mode de suppression des Réglages, relu au
// moment de confirmer et affiché dans la confirmation.

import { useState } from "react";
import { useStore } from "../app/store";
import { outcomeComplete } from "../app/scanHealth";
import { api } from "../bridge/api";
import type { AppRemoval, DeletionMode, LeftoversDone } from "../bridge/types";
import { Dialog, ErrorNote, Note } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes, formatNumber } from "../lib/format";
import { SkipList } from "./Cleanup";

export function Leftovers({ name, removal, onClose }: { name: string; removal: AppRemoval; onClose: () => void }) {
  const { t, locale } = useI18n();
  const { freshDeletionMode } = useStore();
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [keys, setKeys] = useState<ReadonlySet<number>>(new Set());
  const [mode, setMode] = useState<DeletionMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<LeftoversDone | null>(null);
  const chosen = removal.leftovers.filter((l) => picked.has(l.id));
  const size = formatBytes(chosen.reduce((a, l) => a + l.bytes, 0), locale);
  const total = chosen.length + keys.size;
  const flip = (id: number) => (p: ReadonlySet<number>) => {
    const n = new Set(p);
    if (!n.delete(id)) n.add(id);
    return n;
  };
  const out = done?.outcome;
  const ask = () => {
    setError(null);
    freshDeletionMode().then(setMode).catch(setError);
  };
  const run = (m: DeletionMode) => {
    setMode(null);
    setBusy(true);
    api
      .leftoversClean(removal.scan_id ?? "", chosen.map((l) => l.id), [...keys], m)
      .then(setDone)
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
              <input type="checkbox" checked={picked.has(l.id)} disabled={busy} onChange={() => setPicked(flip(l.id))} />
              <span className="mono" style={{ overflowWrap: "anywhere" }}>
                {l.display_path}
              </span>
            </span>
            <span className="size-cell">
              {formatBytes(l.bytes, locale)} · {t("common.files", { count: formatNumber(l.files, locale) })}
            </span>
          </label>
        ))}
      {!done &&
        removal.registry.map((k, i) => (
          <label key={k} className="list-row">
            <span className="row" style={{ minWidth: 0, flexWrap: "nowrap" }}>
              <input type="checkbox" checked={keys.has(i)} disabled={busy} onChange={() => setKeys(flip(i))} />
              <span className="mono" style={{ overflowWrap: "anywhere" }}>
                HKCU\Software\{k}
              </span>
            </span>
            <span className="size-cell">{t("left.registry")}</span>
          </label>
        ))}
      {!done && (
        <div className="list-row">
          <span className="muted">{total ? t("left.selected", { count: total, size }) : t("left.none")}</span>
          <button type="button" className="btn primary" disabled={busy || total === 0} onClick={ask}>
            {t(busy ? "left.running" : "left.go")}
          </button>
        </div>
      )}
      {error ? <ErrorNote error={error} /> : null}
      <div role="status">
        {done && (
          <Note kind={(!out || outcomeComplete(out)) && done.registry_failed.length === 0 ? "info" : "warn"}>
            {out && t(`left.done.${out.mode}`, { count: formatNumber(out.moved, locale), size: formatBytes(out.bytes_moved, locale) })}
            {out && <SkipList skipped={out.skipped} t={t} />}
            {out?.warning && <div>{out.warning}</div>}
            {done.registry_removed > 0 && (
              <div>
                {t("left.registryDone", { count: done.registry_removed })}{" "}
                <button type="button" className="btn" onClick={() => void api.registryBackupsReveal().catch(setError)}>
                  {t("left.registryShow")}
                </button>
              </div>
            )}
            {done.registry_failed.map((m) => (
              <div key={m}>{m}</div>
            ))}
          </Note>
        )}
      </div>
      {mode && (
        <Dialog
          title={t("left.askTitle", { count: total, size })}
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
          {chosen.length > 0 && (
            <>
              <p>{t("left.askBody")}</p>
              <p>
                <strong>{t(`settings.deletion.${mode}`)}</strong> : {t(`settings.deletion.${mode}.hint`)}
              </p>
            </>
          )}
          {keys.size > 0 && <p>{t("left.askRegistry")}</p>}
        </Dialog>
      )}
    </section>
  );
}
