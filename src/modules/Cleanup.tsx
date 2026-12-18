import { ArrowLeft, CheckCircle2, ChevronDown, ChevronRight, ShieldCheck, Archive } from "lucide-react";
import { useMemo, useState, type CSSProperties } from "react";
import type { CleanupOutcome, RuleView, SkipCount } from "../bridge/types";
import { Dialog, ErrorNote, Note, PageHead } from "../components/ui";
import { useI18n, type T } from "../i18n";
import { daysSince, formatBytes, formatNumber } from "../lib/format";
import { caItemIn } from "../motion-engine/easing";
import { useStore } from "../app/store";
import { ROUTE_ICONS } from "./accents";

const PAGE = 300;
/** Entrée d'un résultat d'analyse : ressort de Core Animation (`caItemIn`), lu par `.item-in`. */
const ITEM_IN = { "--item-in": caItemIn.easing } as CSSProperties;

export function SkipList({ skipped, t }: { skipped: SkipCount[]; t: T }) {
  if (!skipped.length) return null;
  return (
    <ul className="faint" style={{ margin: "4px 0 0", paddingLeft: 18 }}>
      {skipped.map((s) => (
        <li key={s.reason}>
          {s.count} — {t(`skip.${s.reason}`)}
        </li>
      ))}
    </ul>
  );
}

function statusText(r: RuleView, t: T): string | null {
  switch (r.status.kind) {
    case "root_missing":
      return t("cleanup.status.root_missing");
    case "unsupported":
      return t("cleanup.status.unsupported");
    case "disabled":
      return t("cleanup.status.disabled");
    case "failed":
      return t("cleanup.status.failed", { message: r.status.message });
    default:
      return null;
  }
}

export function Cleanup() {
  const { t, locale } = useI18n();
  const { scan, setSelection, clean, go, info, demo, planExpired } = useStore();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState<Record<string, number>>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<CleanupOutcome | null>(null);
  const [error, setError] = useState<unknown>(null);
  const report = scan.report;

  const byRule = useMemo(() => {
    const m = new Map<string, NonNullable<typeof report>["candidates"]>();
    for (const c of report?.candidates ?? []) m.set(c.rule_id, [...(m.get(c.rule_id) ?? []), c]);
    return m;
  }, [report]);

  const sizes = useMemo(() => new Map((report?.candidates ?? []).map((c) => [c.id, c.size])), [report]);
  const selectedBytes = [...scan.selection].reduce((a, id) => a + (sizes.get(id) ?? 0), 0);
  // Pendant une analyse, le plan affiché va être remplacé : aucun nettoyage possible.
  const scanning = scan.status === "running";
  const canClean = info.capabilities.cleanup && !demo && !info.engine_error && !scanning;
  // La confirmation porte sur UNE session : elle se referme si le plan change.
  const sessionId = report?.session_id ?? null;
  const [confirmFor, setConfirmFor] = useState<string | null>(null);
  if (confirm && confirmFor !== sessionId) {
    setConfirm(false);
    setConfirmFor(sessionId);
  }

  if (outcome) {
    const skippedTotal = outcome.skipped.reduce((a, s) => a + s.count, 0);
    return (
      <div className="page">
        <PageHead title={t("cleanup.doneTitle")} icon={ROUTE_ICONS.cleanup} />
        <div className="card result-card">
          <div className="row">
            <CheckCircle2 aria-hidden="true" style={{ color: "var(--ok)", width: 28, height: 28 }} />
            <div className="stat-value">{t("cleanup.doneMoved", { count: formatNumber(outcome.moved, locale), size: formatBytes(outcome.bytes_moved, locale) })}</div>
          </div>
          <p className="muted">{t("cleanup.doneFreed", { size: formatBytes(outcome.bytes_freed, locale) })}</p>
          <Note>{t("recovery.sameDisk")}</Note>
          {skippedTotal > 0 && (
            <div style={{ marginTop: 16 }}>
              <div className="muted">{t("cleanup.doneSkipped", { count: skippedTotal })}</div>
              <SkipList skipped={outcome.skipped} t={t} />
            </div>
          )}
          {outcome.warning && <Note kind="warn">{outcome.warning}</Note>}
          <p className="faint">{t("cleanup.doneRestoreHint")}</p>
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn" onClick={() => go("recovery")}>
              <Archive aria-hidden="true" /> {t("nav.recovery")}
            </button>
            <button className="btn ghost" onClick={() => go("home")}>
              {t("nav.home")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="page">
        <PageHead title={t("cleanup.title")} sub={t("cleanup.subtitle")} icon={ROUTE_ICONS.cleanup} />
        <div className="card empty">
          <p>{t("cleanup.noScan")}</p>
          <button className="btn primary" onClick={() => go("home")}>
            <ArrowLeft aria-hidden="true" /> {t("cleanup.goHome")}
          </button>
        </div>
      </div>
    );
  }

  const toggleRule = (ruleId: string, on: boolean) => {
    const next = new Set(scan.selection);
    for (const c of byRule.get(ruleId) ?? []) (on ? next.add(c.id) : next.delete(c.id));
    setSelection(next);
  };
  const toggleFile = (id: string) => {
    const next = new Set(scan.selection);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelection(next);
  };

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setOutcome(await clean("quarantine"));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };

  const expired = planExpired();

  return (
    <div className="page">
      <PageHead
        title={t("cleanup.title")}
        sub={t("cleanup.subtitle")}
        icon={ROUTE_ICONS.cleanup}
        actions={
          <>
            <button className="btn small" onClick={() => setSelection(new Set(report.candidates.map((c) => c.id)))}>
              {t("cleanup.selectAll")}
            </button>
            <button className="btn small ghost" onClick={() => setSelection(new Set())}>
              {t("cleanup.selectNone")}
            </button>
          </>
        }
      />
      {error ? <ErrorNote error={error} /> : null}
      {report.rules.map((r) => {
        const files = byRule.get(r.id) ?? [];
        const sel = files.filter((c) => scan.selection.has(c.id));
        const bytes = files.reduce((a, c) => a + c.size, 0);
        const st = statusText(r, t);
        const isOpen = open.has(r.id);
        return (
          <section className="rule item-in" key={r.id} aria-labelledby={`rule-${r.id}`} style={ITEM_IN}>
            <div className="rule-head">
              <input
                type="checkbox"
                className="check"
                aria-label={t(r.label_key)}
                disabled={files.length === 0}
                checked={files.length > 0 && sel.length === files.length}
                ref={(el) => {
                  if (el) el.indeterminate = sel.length > 0 && sel.length < files.length;
                }}
                onChange={(e) => toggleRule(r.id, e.target.checked)}
              />
              <div>
                <div className="row" style={{ gap: 8 }}>
                  <span className="rule-name" id={`rule-${r.id}`}>
                    {t(r.label_key)}
                  </span>
                  <span className={`pill ${r.risk === "low" ? "ok" : "warn"}`}>{t(`cleanup.risk.${r.risk}`)}</span>
                </div>
                <div className="rule-reason">{t(r.reason_key)}</div>
                <div className="faint">
                  {t("cleanup.minAge", { days: r.min_age_days })} · <span className="mono">{r.root_display}</span>
                </div>
                {st && <div className="faint">{st}</div>}
                {r.status.kind === "scanned" && r.status.truncated && <div className="faint">{t("cleanup.status.truncated")}</div>}
              </div>
              <div className="size-cell">
                <div style={{ fontWeight: 600 }}>{formatBytes(bytes, locale)}</div>
                <div className="faint">{t(files.length === 1 ? "common.file" : "common.files", { count: formatNumber(files.length, locale) })}</div>
              </div>
              {files.length > 0 ? (
                <button
                  className="btn small ghost"
                  aria-expanded={isOpen}
                  onClick={() => {
                    const n = new Set(open);
                    isOpen ? n.delete(r.id) : n.add(r.id);
                    setOpen(n);
                  }}
                >
                  {isOpen ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
                  <span className="visually-hidden">{isOpen ? t("cleanup.hideFiles") : t("cleanup.showFiles")}</span>
                </button>
              ) : (
                <span />
              )}
            </div>
            {isOpen && (
              <div className="rule-files">
                {files.slice(0, shown[r.id] ?? PAGE).map((c) => {
                  const age = daysSince(c.modified);
                  return (
                    <label className="file-row" key={c.id}>
                      <input type="checkbox" className="check" checked={scan.selection.has(c.id)} onChange={() => toggleFile(c.id)} />
                      <span className="mono selectable" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={c.display_path}>
                        {c.display_path}
                      </span>
                      <span className="faint">{age != null ? t("common.daysAgo", { count: age }) : ""}</span>
                      <span className="size-cell">{formatBytes(c.size, locale)}</span>
                    </label>
                  );
                })}
                {files.length > (shown[r.id] ?? PAGE) && (
                  <button className="btn small ghost" style={{ margin: "6px 20px" }} onClick={() => setShown({ ...shown, [r.id]: (shown[r.id] ?? PAGE) + 1000 })}>
                    {t("cleanup.moreFiles", { count: files.length - (shown[r.id] ?? PAGE) })}
                  </button>
                )}
              </div>
            )}
          </section>
        );
      })}

      {report.skipped.length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary className="faint">{t("cleanup.skippedDuringScan")}</summary>
          <SkipList skipped={report.skipped} t={t} />
        </details>
      )}

      <div className="action-bar">
        <div>
          <div className="action-total">{formatBytes(selectedBytes, locale)}</div>
          <div className="faint">
            {!canClean
              ? demo
                ? t("cleanup.disabledDemo")
                : t("cleanup.disabledReason")
              : expired
                ? t("cleanup.expired")
                : t("cleanup.selected", { count: formatNumber(scan.selection.size, locale), size: formatBytes(selectedBytes, locale) })}
          </div>
        </div>
        <button className="btn primary big" disabled={!canClean || expired || scan.selection.size === 0 || busy} onClick={() => {
            setConfirmFor(sessionId);
            setConfirm(true);
          }}>
          <ShieldCheck aria-hidden="true" /> {t("cleanup.action")}
        </button>
      </div>

      {confirm && (
        <Dialog
          title={t("cleanup.confirmTitle")}
          onClose={() => !busy && setConfirm(false)}
          actions={
            <>
              <button className="btn" onClick={() => setConfirm(false)} disabled={busy}>
                {t("common.cancel")}
              </button>
              <button className="btn primary" onClick={run} disabled={busy}>
                {busy ? t("cleanup.running") : t("cleanup.confirm")}
              </button>
            </>
          }
        >
          <p>{t("cleanup.confirmBody", { count: formatNumber(scan.selection.size, locale), size: formatBytes(selectedBytes, locale) })}</p>
          <Note kind="warn">{t("cleanup.confirmNote")}</Note>
        </Dialog>
      )}
    </div>
  );
}
