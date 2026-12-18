import { ExternalLink, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../bridge/api";
import { useAnalysis } from "../app/analyses";
import type { SecurityStatus } from "../bridge/types";
import { ErrorNote, Note, PageHead, Skeleton } from "../components/ui";
import { useI18n, type T } from "../i18n";
import { formatDate } from "../lib/format";
import { useStore } from "../app/store";
import { ROUTE_ICONS } from "./accents";

function OnOff({ v, t }: { v: boolean | null; t: T }) {
  return <span className={`pill ${v === true ? "ok" : v === false ? "danger" : ""}`}>{v === true ? t("security.on") : v === false ? t("security.off") : t("common.unknown")}</span>;
}

/** `initial` : état déjà lu par l'écran de résultats (Actualiser le relit). `scanNow` : lance
 *  l'analyse antivirus à l'ouverture. */
export function Security({ initial, scanNow = false }: { initial?: SecurityStatus; scanNow?: boolean } = {}) {
  const { t, locale } = useI18n();
  const { info, demo, analyses } = useStore();
  const security = useAnalysis(analyses.security);
  const defender = useAnalysis(analyses.defender);
  const [problem, setError] = useState<unknown>(null);
  const s = analyses.security.data ?? initial;
  const scan = analyses.defender.data;
  const loading = security.s === "scanning";
  const scanning = defender.s === "scanning";
  const error = problem ?? (defender.s === "error" ? defender.error : security.s === "error" ? security.error : null);
  const load = () => {
    setError(null);
    analyses.security.start(api.securityStatus, { restart: true });
  };
  const scanDefender = useCallback(() => {
    setError(null);
    analyses.scanDefender().catch(setError);
  }, [analyses]);
  useEffect(() => {
    if (!initial) analyses.security.start(api.securityStatus);
  }, [initial, analyses]);
  useEffect(() => {
    if (scanNow) scanDefender();
  }, [scanNow, scanDefender]);
  const active = scan?.threats.filter((x) => x.active).length ?? 0;

  return (
    <div className="page">
      <PageHead
        title={t("security.title")}
        sub={t("security.subtitle")}
        icon={ROUTE_ICONS.security}
        actions={
          <>
            <button className="btn" onClick={load} disabled={loading}>
              <RefreshCw aria-hidden="true" /> {t("common.refresh")}
            </button>
            <button className="btn primary" disabled={!info.capabilities.panels || demo} onClick={() => api.openPanel("windows_security").catch(setError)}>
              <ExternalLink aria-hidden="true" /> {t("security.open")}
            </button>
          </>
        }
      />
      {error ? <ErrorNote error={error} onRetry={load} /> : null}
      {!s && !error && <Skeleton lines={5} />}
      {s && (
        <>
          <div className="grid cols-2">
            <div className="card">
              <div className="stat-label">{t("security.antivirus")}</div>
              {s.antivirus.length === 0 ? (
                <p className="muted">{t("security.noAv")}</p>
              ) : (
                s.antivirus.map((a) => (
                  <div key={a.name} className="row" style={{ justifyContent: "space-between", marginTop: 8 }}>
                    <span>{a.name}</span>
                    <span className="row" style={{ gap: 6 }}>
                      <OnOff v={a.enabled} t={t} />
                      {a.up_to_date != null && <span className={`pill ${a.up_to_date ? "ok" : "warn"}`}>{a.up_to_date ? t("security.upToDate") : t("security.outdated")}</span>}
                    </span>
                  </div>
                ))
              )}
            </div>
            <div className="card">
              <div className="stat-label">{t("security.firewall")}</div>
              {s.firewall.length === 0 ? (
                <p className="muted">{t("common.unavailable")}</p>
              ) : (
                s.firewall.map((f) => (
                  <div key={f.name} className="row" style={{ justifyContent: "space-between", marginTop: 8 }}>
                    <span>{t(`security.profile.${f.name}`) === `security.profile.${f.name}` ? f.name : t(`security.profile.${f.name}`)}</span>
                    <OnOff v={f.enabled} t={t} />
                  </div>
                ))
              )}
            </div>
          </div>
          {s.defender && (
            <div className="card" style={{ marginTop: 16 }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <div className="stat-label">{t("security.defender")}</div>
                {scanning ? (
                  <button className="btn" onClick={analyses.defender.stop}>
                    {t("cm.btn.stop")}
                  </button>
                ) : (
                  <button className="btn primary" disabled={demo || s.defender.antivirus_enabled !== true} onClick={scanDefender}>
                    {t("security.scan")}
                  </button>
                )}
              </div>
              <div role="status">
                {scanning && <p className="muted">{t("security.scanning")}</p>}
                {scan && (
                  <Note kind={active ? "warn" : undefined}>
                    {scan.cancelled
                      ? t("security.scanCancelled")
                      : active
                        ? t("security.scanActive", { count: active })
                        : scan.threats.length
                          ? t("security.scanHandled", { count: scan.threats.length })
                          : t("security.scanClean")}
                    {scan.threats.length > 0 && (
                      <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                        {scan.threats.map((x) => (
                          <li key={`${x.name}-${x.active}`} className="selectable">
                            {x.name}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Note>
                )}
              </div>
              <div className="row" style={{ justifyContent: "space-between", marginTop: 8 }}>
                <span>{t("security.realtime")}</span>
                <OnOff v={s.defender.realtime_enabled} t={t} />
              </div>
              <div className="row" style={{ justifyContent: "space-between", marginTop: 8 }}>
                <span>{t("security.signatures")}</span>
                <span className="muted">
                  {s.defender.signature_age_days != null ? t("security.signaturesAge", { days: s.defender.signature_age_days }) : t("common.unknown")}
                  {s.defender.signature_version && <span className="faint mono"> · {s.defender.signature_version}</span>}
                </span>
              </div>
              <div className="row" style={{ justifyContent: "space-between", marginTop: 8 }}>
                <span>{t("security.quickScan")}</span>
                <span className="muted">{s.defender.quick_scan_age_days != null ? t("common.daysAgo", { count: s.defender.quick_scan_age_days }) : t("common.unknown")}</span>
              </div>
            </div>
          )}
          {s.errors.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <Note kind="warn">
                {t("security.partial")}
                <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                  {s.errors.map((e, i) => <li key={i}>{e}</li>)}
                </ul>
              </Note>
            </div>
          )}
          <p className="faint" style={{ marginTop: 16 }}>{formatDate(s.checked_at, locale)}</p>
        </>
      )}
    </div>
  );
}
