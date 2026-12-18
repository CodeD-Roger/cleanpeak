import { ArrowRight, Cpu, HardDrive, MemoryStick, Power, ShieldAlert, ShieldCheck, ShieldQuestion, Sparkles, Square } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../bridge/api";
import type { RuleView, SecurityStatus, StartupEntry, SystemSnapshot } from "../bridge/types";
import { Bar, ErrorNote, Note } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes, formatDate, formatNumber, percent } from "../lib/format";
import { useStore } from "../app/store";
import { activeAntivirus, defenderPaused } from "./live/facts";

/** Résumé sécurité honnête : « actif » seulement si tout ce qui est lisible est actif. */
export function securityLevel(s: SecurityStatus | null): "ok" | "check" | "unknown" {
  if (!s) return "unknown";
  const av = activeAntivirus(s).length > 0;
  const fw = s.firewall.length > 0 && s.firewall.every((f) => f.enabled === true);
  const anyOff = !av && s.antivirus.length > 0 && s.antivirus.every((a) => a.enabled === false);
  const fwOff = s.firewall.some((f) => f.enabled === false);
  if (anyOff || fwOff || defenderPaused(s)) return "check";
  if (av && fw) return "ok";
  return "unknown";
}

function Orb({ progress, scanning, big, small }: { progress: number; scanning: boolean; big: string; small: string }) {
  const r = 120;
  const c = 2 * Math.PI * r;
  return (
    <div className={`orb ${scanning ? "scanning" : ""}`} aria-hidden="true">
      <svg viewBox="0 0 300 300">
        <defs>
          <linearGradient id="orb-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--accent)" />
            <stop offset="1" stopColor="var(--indigo)" />
          </linearGradient>
        </defs>
        <g className="drift">
          <circle cx="150" cy="150" r="142" fill="none" stroke="var(--accent)" strokeOpacity=".18" strokeWidth="1" strokeDasharray="2 10" />
        </g>
        <g className="drift reverse">
          <path d="M40 150 A110 110 0 0 1 150 40" fill="none" stroke="var(--indigo)" strokeOpacity=".35" strokeWidth="2" strokeLinecap="round" />
          <path d="M260 150 A110 110 0 0 1 150 260" fill="none" stroke="var(--accent)" strokeOpacity=".35" strokeWidth="2" strokeLinecap="round" />
        </g>
        <circle className="ring-track" cx="150" cy="150" r={r} fill="none" strokeWidth="10" />
        <circle
          className="ring-progress"
          cx="150"
          cy="150"
          r={r}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - progress)}
          transform="rotate(-90 150 150)"
        />
      </svg>
      <div className="orb-center">
        <div className="orb-big">{big}</div>
        <div className="orb-small">{small}</div>
      </div>
    </div>
  );
}

export function Home() {
  const { t, locale } = useI18n();
  const { scan, startScan, cancelScan, go, info } = useStore();
  const [snap, setSnap] = useState<SystemSnapshot | null>(null);
  const [security, setSecurity] = useState<SecurityStatus | null>(null);
  const [startup, setStartup] = useState<StartupEntry[] | null>(null);
  const [sideError, setSideError] = useState<unknown>(null);

  const refreshSide = useCallback(() => {
    api.systemSnapshot().then(setSnap).catch(setSideError);
    if (info.capabilities.security) api.securityStatus().then(setSecurity).catch(() => setSecurity(null));
    if (info.capabilities.startup) api.startupList().then(setStartup).catch(() => setStartup(null));
  }, [info.capabilities.security, info.capabilities.startup]);

  useEffect(refreshSide, [refreshSide]);

  const smartScan = () => {
    refreshSide();
    void startScan();
  };

  const running = scan.status === "running";
  const p = scan.progress;
  const fraction = running && p ? (p.rule_index + 0.5) / p.rule_count : scan.report ? 1 : 0;
  const report = scan.report;
  const sys = snap?.disks.find((d) => d.is_system) ?? snap?.disks[0] ?? null;
  const used = sys ? percent(sys.total - sys.available, sys.total) : null;
  const sec = securityLevel(security);
  const enabledStartup = startup?.filter((s) => s.enabled !== false).length ?? null;

  const orbBig = running
    ? `${Math.round(fraction * 100)} %`
    : report
      ? formatBytes(report.total_bytes, locale)
      : sys
        ? formatBytes(sys.available, locale)
        : "—";
  const orbSmall = running
    ? p
      ? t("home.found", { count: formatNumber(p.candidates, locale) })
      : t("home.scanning")
    : report
      ? t("home.reclaimable")
      : sys
        ? t("home.diskFree", { free: "", total: formatBytes(sys.total, locale) }).trim()
        : "";

  return (
    <div className="page">
      <section className="hero" aria-live="polite">
        <div>
          <h1>{running ? t("home.scanning") : t("home.title")}</h1>
          <p>{t("home.subtitle")}</p>
          {running ? (
            <>
              {p && (
                <div className="scan-steps" aria-label={t("home.phase", { index: p.rule_index + 1, count: p.rule_count })}>
                  {Array.from({ length: p.rule_count }, (_, i) => (
                    <span key={i} className={i < p.rule_index ? "done" : i === p.rule_index ? "active" : ""} />
                  ))}
                </div>
              )}
              <div className="row">
                <button className="btn big" onClick={cancelScan}>
                  <Square aria-hidden="true" /> {t("home.cancel")}
                </button>
                {p && <span className="muted">{t("home.seen", { count: formatNumber(p.files_seen, locale) })}</span>}
              </div>
            </>
          ) : (
            <div className="row">
              <button className="btn primary big" onClick={smartScan} disabled={!!info.engine_error}>
                <Sparkles aria-hidden="true" /> {report ? t("home.rescan") : t("home.scan")}
              </button>
              {report && report.candidates.length > 0 && (
                <button className="btn big" onClick={() => go("cleanup")}>
                  {t("home.reviewCleanup")} <ArrowRight aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          <div className="hero-meta">
            {scan.status === "cancelled"
              ? t("home.cancelled")
              : report
                ? t("home.lastScan", { when: formatDate(report.finished_at, locale) })
                : t("home.noAutoClean")}
          </div>
        </div>
        <Orb progress={fraction} scanning={running} big={orbBig} small={orbSmall} />
      </section>

      {scan.status === "error" && (
        <div style={{ marginTop: 16 }}>
          <ErrorNote error={scan.error} onRetry={smartScan} />
        </div>
      )}

      {report && !running && (
        <>
          <h2 className="section-title">{t("home.resultsTitle")}</h2>
          {report.rules.some(
            (r) => r.status.kind === "failed" || (info.capabilities.cleanup && r.status.kind === "unsupported") || (r.status.kind === "scanned" && r.status.truncated),
          ) && (
            <div style={{ marginBottom: 12 }}>
              <Note kind="warn">{t("home.partial")}</Note>
            </div>
          )}
          {report.candidates.length === 0 ? (
            <Note>{t("home.nothing")}</Note>
          ) : (
            <div className="results-grid">
              {groupByCategory(report.rules).map(([cat, rules], i) => {
                const bytes = rules.reduce((a, r) => a + (r.status.kind === "scanned" ? r.status.bytes : 0), 0);
                const files = rules.reduce((a, r) => a + (r.status.kind === "scanned" ? r.status.files : 0), 0);
                if (files === 0) return null;
                return (
                  <button
                    key={cat}
                    className="card result-card list-row clickable"
                    style={{ animationDelay: `${i * 70}ms`, display: "block", textAlign: "left" }}
                    onClick={() => go("cleanup")}
                  >
                    <div className="stat-label">{t(`category.${cat}`)}</div>
                    <div className="stat-value">{formatBytes(bytes, locale)}</div>
                    <div className="stat-sub">{t("common.files", { count: formatNumber(files, locale) })}</div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      <h2 className="section-title">{t("nav.monitor")}</h2>
      {sideError ? <ErrorNote error={sideError} onRetry={refreshSide} /> : null}
      <div className="grid cols-3">
        <div className="card">
          <div className="stat-label">
            <HardDrive aria-hidden="true" /> {t("home.disk")} {sys ? sys.mount : ""}
          </div>
          <div className="stat-value">{sys ? formatBytes(sys.available, locale) : "—"}</div>
          <div className="stat-sub">
            {sys ? t("home.diskFree", { free: formatBytes(sys.available, locale), total: formatBytes(sys.total, locale) }) : t("common.unavailable")}
          </div>
          <Bar value={used} warn={used != null && used > 90} />
        </div>
        <div className="card">
          <div className="stat-label">
            <Cpu aria-hidden="true" /> {t("home.cpu")} · <MemoryStick aria-hidden="true" /> {t("home.memory")}
          </div>
          <div className="stat-value">
            {snap?.cpu_percent != null ? `${Math.round(snap.cpu_percent)} %` : "—"} ·{" "}
            {snap?.memory_used != null && snap.memory_total ? `${Math.round((snap.memory_used / snap.memory_total) * 100)} %` : "—"}
          </div>
          <div className="stat-sub">
            {snap?.memory_total != null ? `${formatBytes(snap.memory_used, locale)} / ${formatBytes(snap.memory_total, locale)}` : t("monitor.measuring")}
          </div>
        </div>
        <button className="card list-row clickable" style={{ display: "block", textAlign: "left" }} onClick={() => go("security")}>
          <div className="stat-label">
            {sec === "ok" ? <ShieldCheck aria-hidden="true" /> : sec === "check" ? <ShieldAlert aria-hidden="true" /> : <ShieldQuestion aria-hidden="true" />}
            {t("nav.security")}
          </div>
          <div className="stat-value" style={{ fontSize: "var(--fs-lg)" }}>
            <span className={`pill ${sec === "ok" ? "ok" : sec === "check" ? "warn" : ""}`}>
              {sec === "ok" ? t("home.securityOk") : sec === "check" ? t("home.securityCheck") : t("home.securityUnknown")}
            </span>
          </div>
          <div className="stat-sub" style={{ marginTop: 8 }}>
            <Power aria-hidden="true" style={{ width: 14, height: 14, verticalAlign: "-2px" }} />{" "}
            {enabledStartup != null ? t("home.startupCount", { count: enabledStartup }) : t("common.unavailable")}
          </div>
        </button>
      </div>
    </div>
  );
}

function groupByCategory(rules: RuleView[]): [string, RuleView[]][] {
  const m = new Map<string, RuleView[]>();
  for (const r of rules) m.set(r.category, [...(m.get(r.category) ?? []), r]);
  return [...m.entries()];
}
