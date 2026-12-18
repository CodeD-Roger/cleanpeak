// Doublons exacts : un groupe par contenu, du plus ancien au plus récent. On ne peut pas cocher tous
// les exemplaires d'un groupe ; « Sélectionner les copies » garde le plus ancien.

import { FolderOpen } from "lucide-react";
import { useMemo, useState } from "react";
import { useStore } from "../app/store";
import { api } from "../bridge/api";
import type { DuplicateReport } from "../bridge/types";
import { ErrorNote, Note, PageHead } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes, formatDay, formatNumber } from "../lib/format";
import { ROUTE_ICONS } from "./accents";
import { TrashBar, TrashCheck, useTrash } from "./live/trash";

/** Retire les fichiers partis ; un groupe réduit à un exemplaire n'est plus un doublon. */
export function withoutFiles(r: DuplicateReport, gone: number[]): DuplicateReport {
  const before = r.groups.reduce((a, g) => a + g.size * (g.files.length - 1), 0);
  const groups = r.groups
    .map((g) => ({ ...g, files: g.files.filter((f) => !gone.includes(f.id)) }))
    .filter((g) => g.files.length > 1);
  const after = groups.reduce((a, g) => a + g.size * (g.files.length - 1), 0);
  return {
    ...r,
    groups,
    total_groups: r.total_groups - (r.groups.length - groups.length),
    wasted_bytes: r.wasted_bytes - (before - after),
  };
}

export function Duplicates({ report, onGone }: { report: DuplicateReport; onGone: (ids: number[]) => void }) {
  const { t, locale } = useI18n();
  const { info, demo } = useStore();
  const [error, setError] = useState<unknown>(null);
  const files = useMemo(() => report.groups.flatMap((g) => g.files), [report]);
  const trash = useTrash("duplicates", report.scan_id, files, onGone);
  const canReveal = info.capabilities.panels && !demo;
  const copies = () => trash.setPicked(new Set(report.groups.flatMap((g) => g.files.slice(1).filter((f) => f.removable).map((f) => f.id))));
  return (
    <div className="page">
      <PageHead
        title={t("dup.title")}
        sub={t("dup.subtitle")}
        icon={ROUTE_ICONS.storage}
        actions={
          <button type="button" className="btn" disabled={trash.busy || report.groups.length === 0} onClick={copies}>
            {t("dup.selectCopies")}
          </button>
        }
      />
      {error ? <ErrorNote error={error} /> : null}
      <TrashBar trash={trash} />
      {report.groups.length < report.total_groups && (
        <Note>{t("dup.limited", { shown: formatNumber(report.groups.length, locale), count: formatNumber(report.total_groups, locale) })}</Note>
      )}
      {report.groups.length === 0 && <div className="card empty">{t("dup.none")}</div>}
      {report.groups.map((g) => {
        const left = g.files.filter((f) => !trash.picked.has(f.id)).length;
        return (
          <section key={g.files[0].id} className="list dup-group" aria-label={g.files[0].name}>
            <header className="list-row">
              <div className="list-title">{g.files[0].name}</div>
              <span className="size-cell">{t("dup.copies", { count: g.files.length, size: formatBytes(g.size, locale) })}</span>
            </header>
            {g.files.map((f) => (
              <div key={f.id} className="list-row">
                <label className="row" style={{ minWidth: 0, flexWrap: "nowrap" }}>
                  <TrashCheck trash={trash} file={f} blocked={left <= 1 ? t("dup.keepOne") : undefined} />
                  <span style={{ minWidth: 0 }}>
                    <span className="list-title">{f.name}</span>
                    <span className="list-meta mono" style={{ display: "block" }}>
                      {f.folder || "."} · {formatDay(f.modified, locale)}
                    </span>
                  </span>
                </label>
                <button className="btn small ghost" disabled={!canReveal} title={t("storage.reveal")} onClick={() => api.duplicatesReveal(f.id).catch(setError)}>
                  <FolderOpen aria-hidden="true" />
                  <span className="visually-hidden">{t("storage.reveal")}</span>
                </button>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
