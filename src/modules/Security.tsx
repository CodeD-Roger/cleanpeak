import { ExternalLink, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../bridge/api";
import type { DefenderScan, SecurityStatus } from "../bridge/types";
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
  const { info, demo } = useStore();
  const [s, setS] = useState<SecurityStatus | null>(initial ?? null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(() => {
    setError(null);
    setLoading(true);
    api.securityStatus().then(setS).catch(setError).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (!initial) load();
  }, [initial, load]);

  const [scanning, setScanning] = useState(false);
  const [scan, setScan] = useState<DefenderScan | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);
  const scanDefender = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    setScan(null);
    setScanning(true);
    api
      .defenderScan()
      .then((r) => {
        setScan(r);
        if (!r.cancelled) load();
      })
      .catch(setError)
      .finally(() => {
        busy.current = false;
        setScanning(false);
      });
  }, [load]);
  useEffect(() => {
    alive.current = true;
    if (scanNow) scanDefender();
    return () => {
      alive.current = false;
      // Vue quittée : l'analyse s'arrête. Différé, pour le double montage de StrictMode.
      setTimeout(() => {
        if (!alive.current && busy.current) api.defenderCancel().catch((e: unknown) => console.error("arrêt", e));
      }, 0);
    };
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
                  <button className="btn" onClick={() => api.defenderCancel().catch(setError)}>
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
