import { FolderOpen, RotateCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../bridge/api";
import type { HistoryPage, PurgeOutcome, QuarantineList, RestoreOutcome } from "../bridge/types";
import { Dialog, ErrorNote, Note, PageHead, Skeleton } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes, formatDate, formatNumber } from "../lib/format";
import { useStore } from "../app/store";
import { SkipList } from "./Cleanup";
import { ROUTE_ICONS } from "./accents";
import { caItemIn } from "../motion-engine/easing";
import type { CSSProperties } from "react";

export function Recovery() {
  const { t, locale } = useI18n();
  const { info, demo, analyses } = useStore();
  const [list, setList] = useState<QuarantineList | null>(null);
  const ops = list?.operations ?? null;
  const [hist, setHist] = useState<HistoryPage | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [ask, setAsk] = useState<{ op: string; items: number[] | null; count: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(300);
  const [result, setResult] = useState<RestoreOutcome | null>(null);
  // Opérations figées à l'ouverture du dialogue : seules elles seront purgées (revue Codex C5).
  const [askPurge, setAskPurge] = useState<{ items: { operation_id: string; n: number }[]; count: number; bytes: number } | null>(null);
  const [purged, setPurged] = useState<PurgeOutcome | null>(null);
  const canRestore = info.capabilities.cleanup && !demo;

  const load = useCallback(() => {
    setError(null);
    analyses.quarantine.read(api.quarantineList, { restart: true }).then(setList).catch(setError);
    analyses.history.read(api.historyList, { restart: true }).then(setHist).catch(setError);
  }, [analyses]);
  useEffect(load, [load]);

  const restore = async () => {
    if (!ask) return;
    setBusy(true);
    try {
      setResult(await api.quarantineRestore(ask.op, ask.items));
      load();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
      setAsk(null);
    }
  };

  // Seuls les fichiers « en quarantaine » affichés, au fichier près (revue Codex 3, C5) : une
  // restauration échouée ou un fichier arrivé après l'affichage n'est jamais emporté.
  const purgeable = (ops ?? []).flatMap((o) =>
    o.items.filter((i) => i.status === "moved").map((i) => ({ operation_id: o.operation_id, n: i.n, size: i.size })),
  );
  const openPurge = () =>
    setAskPurge({
      items: purgeable.map(({ operation_id, n }) => ({ operation_id, n })),
      count: purgeable.length,
      bytes: purgeable.reduce((a, i) => a + i.size, 0),
    });

  const purge = async () => {
    setBusy(true);
    try {
      if (!askPurge) return;
      setPurged(await api.quarantinePurge(askPurge.items));
      load();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
      setAskPurge(null);
    }
  };

  return (
    <div className="page">
      <PageHead
        title={t("recovery.title")}
        sub={t("recovery.subtitle")}
        icon={ROUTE_ICONS.recovery}
        actions={
          <>
            <button className="btn" disabled={!info.capabilities.panels || demo} onClick={() => api.quarantineReveal().catch(setError)}>
              <FolderOpen aria-hidden="true" /> {t("recovery.openFolder")}
            </button>
            <button className="btn danger" disabled={!canRestore || purgeable.length === 0 || busy} onClick={openPurge}>
              <Trash2 aria-hidden="true" /> {t("recovery.purge")}
            </button>
          </>
        }
      />
      {error ? <ErrorNote error={error} onRetry={load} /> : null}
      {result && (
        <Note>
          {t("recovery.restored", { count: result.restored })}
          {result.warning && ` — ${result.warning}`}
          {result.renamed_on_collision > 0 && ` (${t("recovery.renamed", { count: result.renamed_on_collision })})`}
          {result.failed.length > 0 && (
            <>
              {" — "}
              {t("recovery.failed", { count: result.failed.reduce((a, s) => a + s.count, 0) })}
              <SkipList skipped={result.failed} t={t} />
            </>
          )}
        </Note>
      )}
      {purged && (
        <Note kind={purged.failed.length > 0 || purged.warning ? "warn" : undefined}>
          {t("recovery.purged", { count: formatNumber(purged.purged, locale), size: formatBytes(purged.bytes_purged, locale) })}
          {purged.warning && ` — ${purged.warning}`}
          {purged.failed.length > 0 && (
            <>
              {" — "}
              {t("recovery.purgeFailed", { count: purged.failed.reduce((a, s) => a + s.count, 0) })}
              <SkipList skipped={purged.failed} t={t} />
            </>
          )}
        </Note>
      )}
      <div style={{ margin: "16px 0" }}>
        <Note>{t("recovery.sameDisk")}</Note>
      </div>
      {list && list.invalid_manifests > 0 && <Note kind="warn">{t("recovery.invalid", { count: list.invalid_manifests })}</Note>}
      {!ops && !error && <Skeleton lines={3} />}
      {ops && ops.length === 0 && <div className="card empty">{t("recovery.empty")}</div>}
      {ops?.map((op) => (
        <section className="rule item-in" style={{ "--item-in": caItemIn.easing } as CSSProperties} key={op.operation_id}>
          <div className="rule-head" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
            <div>
              <div className="rule-name">{t("recovery.op", { date: formatDate(op.created_at, locale) })}</div>
              <div className="faint">{t("recovery.inQuarantine", { count: formatNumber(op.in_quarantine, locale), size: formatBytes(op.bytes_in_quarantine, locale) })}</div>
              {op.unresolved > 0 && <div className="faint">{t("recovery.unresolvedNote", { count: op.unresolved })}</div>}
              {op.purged > 0 && <div className="faint">{t("recovery.purgedNote", { count: formatNumber(op.purged, locale) })}</div>}
            </div>
            <button className="btn" disabled={!canRestore || op.in_quarantine === 0} onClick={() => setAsk({ op: op.operation_id, items: null, count: op.in_quarantine })}>
              <RotateCcw aria-hidden="true" /> {t("recovery.restoreAll")}
            </button>
          </div>
          <div className="rule-files">
            {op.items.slice(0, limit).map((it) => (
              <div className="file-row" key={it.n} style={{ gridTemplateColumns: "minmax(0,1fr) auto auto auto" }}>
                <span className="mono selectable" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={it.original}>
                  {it.original.replace(/^\\\\\?\\/, "")}
                </span>
                <span className={`pill ${it.status === "restored" ? "ok" : it.status === "restore_failed" ? "danger" : it.status === "purged" ? "muted" : ""}`}>{t(`recovery.status.${it.status}`)}</span>
                <span className="size-cell">{formatBytes(it.size, locale)}</span>
                <button className="btn small ghost" disabled={!canRestore || (it.status !== "moved" && it.status !== "restore_failed")} onClick={() => setAsk({ op: op.operation_id, items: [it.n], count: 1 })}>
                  {t("recovery.restoreOne")}
                </button>
              </div>
            ))}
            {op.items.length > limit && (
              <button className="btn small ghost" onClick={() => setLimit((l) => l + 500)}>
                {t("cleanup.moreFiles", { count: op.items.length - limit })}
              </button>
            )}
          </div>
        </section>
      ))}

      <h2 className="section-title">{t("recovery.history")}</h2>
      {hist && hist.corrupt_lines > 0 && <Note kind="warn">{t("recovery.corrupt", { count: hist.corrupt_lines })}</Note>}
      {hist && hist.entries.length === 0 && <p className="muted">{t("recovery.noHistory")}</p>}
      {hist && hist.entries.length > 0 && (
        <div className="list">
          {hist.entries.map((h, i) => (
            <div className="list-row" key={`${h.id}-${i}`}>
              <div style={{ minWidth: 0 }}>
                <div className="list-title">
                  {t(`history.kind.${h.kind}`)} <span className={`pill ${h.status === "ok" ? "ok" : h.status === "failed" ? "danger" : "warn"}`}>{t(`history.status.${h.status}`)}</span>
                </div>
                <div className="list-meta">
                  {h.kind !== "system_cleanup" && t("history.detail", {
                    files: formatNumber(h.files, locale),
                    selected: formatBytes(h.bytes_selected, locale),
                    moved: formatBytes(h.bytes_moved, locale),
                    freed: formatBytes(h.bytes_freed, locale),
                  })}
                  {h.error && (h.kind === "system_cleanup" ? h.error : ` · ${h.error}`)}
                </div>
              </div>
              <span className="faint">{formatDate(h.at, locale)}</span>
            </div>
          ))}
        </div>
      )}

      {ask && (
        <Dialog
          title={t("recovery.restoreAll")}
          onClose={() => !busy && setAsk(null)}
          actions={
            <>
              <button className="btn" onClick={() => setAsk(null)} disabled={busy}>{t("common.cancel")}</button>
              <button className="btn primary" onClick={restore} disabled={busy}>{t("cleanup.confirm")}</button>
            </>
          }
        >
          <p>{t("recovery.confirmRestore", { count: ask.count })}</p>
        </Dialog>
      )}
      {askPurge && (
        <Dialog
          title={t("recovery.purge")}
          onClose={() => !busy && setAskPurge(null)}
          actions={
            <>
              <button className="btn" onClick={() => setAskPurge(null)} disabled={busy} autoFocus>{t("common.cancel")}</button>
              <button className="btn danger" onClick={purge} disabled={busy}>{t("recovery.purgeConfirm")}</button>
            </>
          }
        >
          <p>{t("recovery.confirmPurge", { count: formatNumber(askPurge.count, locale), size: formatBytes(askPurge.bytes, locale) })}</p>
          {ops?.some((o) => o.items.some((i) => i.status === "moved" && i.rule_id.startsWith("apple_"))) && <p><strong>{t("tools.purge")}</strong></p>}
        </Dialog>
      )}
    </div>
  );
}
