// « Mon activité » CMM 5 (kit `cmm.myActivity.dashboard.*.jpg`) : tableau de bord alimenté par le
// journal réel (analyses, nettoyages, restaurations) et l'état des disques. Pas de « temps gagné » ni
// de « fichiers cloud » : rien ne les mesure.

import { useEffect, useState } from "react";
import { api } from "../../bridge/api";
import type { HistoryEntry, HistoryPage, SystemSnapshot } from "../../bridge/types";
import { useStore } from "../../app/store";
import { useChrome } from "../../cmm5/chrome";
import { sidebarIcon } from "../../cmm5/modules";
import { ErrorNote } from "../../components/ui";
import { useI18n } from "../../i18n";
import { formatBytes, formatDate, formatDay, formatNumber, percent } from "../../lib/format";
import { sum } from "./facts";
import "./live.css";

/** État du disque système : place libre ≥ 15 % bon, ≥ 7 % à surveiller, sinon critique. */
export function diskHealth(s: SystemSnapshot | null): { level: "good" | "watch" | "critical"; used: number; total: number; mount: string } | null {
  const d = s?.disks.find((x) => x.is_system);
  if (!d) return null;
  const free = (d.available / d.total) * 100;
  return { level: free >= 15 ? "good" : free >= 7 ? "watch" : "critical", used: d.total - d.available, total: d.total, mount: d.label ?? d.mount };
}

export function activityOf(h: HistoryEntry[]) {
  const of = (k: HistoryEntry["kind"]) => h.filter((e) => e.kind === k);
  const cleaned = of("cleanup");
  return {
    cleanedBytes: sum(cleaned.map((e) => e.bytes_moved)),
    freedBytes: sum(h.map((e) => e.bytes_freed)),
    cleanedFiles: sum(cleaned.map((e) => e.files)),
    scans: of("scan").length,
    cleanups: cleaned.length,
    restores: of("restore").length,
    purges: of("purge").length,
    since: h.length ? Math.min(...h.map((e) => e.at)) : null,
    lastScan: h.filter((e) => e.kind === "scan").reduce<number | null>((a, e) => Math.max(a ?? 0, e.at), null),
  };
}

export function ActivityView() {
  const { t, locale } = useI18n();
  const { go, demo, info } = useStore();
  const [hist, setHist] = useState<HistoryPage | null>(null);
  const [snap, setSnap] = useState<SystemSnapshot | null>(null);
  const [error, setError] = useState<unknown>(null);
  useChrome({ rail: true, bg: "results" });
  useEffect(() => {
    let live = true;
    api.historyList().then((h) => live && setHist(h)).catch((e: unknown) => live && setError(e));
    api.systemSnapshot().then((s) => live && setSnap(s)).catch((e: unknown) => live && setError(e));
    return () => {
      live = false;
    };
  }, []);

  const a = hist ? activityOf(hist.entries) : null;
  const h = diskHealth(snap);
  const bars = a ? ([["scan", a.scans], ["cleanup", a.cleanups], ["restore", a.restores], ["purge", a.purges]] as const) : [];
  const total = sum(bars.map((b) => b[1]));
  const advice = !a
    ? null
    : h && h.level !== "good"
      ? { title: t("cm.ac.adviceDisk"), text: t("cm.ac.adviceDiskText"), route: "spacelens" as const, icon: sidebarIcon("spacelens", true) }
      : a.lastScan == null || Date.now() / 1000 - a.lastScan > 7 * 86_400
        ? { title: t("cm.ac.adviceScan"), text: t("cm.ac.adviceScanText"), route: "home" as const, icon: sidebarIcon("smart-care", true) }
        : { title: t("cm.ac.adviceStartup"), text: t("cm.ac.adviceStartupText"), route: "startup" as const, icon: sidebarIcon("performance", true) };

  return (
    <section className="ac mv-solo" aria-labelledby="ac-title">
      {demo && (
        <p className="cm-demo" role="status">
          {t("app.demo")}
        </p>
      )}
      <header className="mv">
        <h1 id="ac-title">{t("cm.menu.myActivity")}</h1>
        {a?.since != null && <span>{t("cm.ac.since", { date: formatDay(a.since, locale) })}</span>}
      </header>
      {error ? <ErrorNote error={error} /> : null}
      {hist && hist.corrupt_lines > 0 && <p className="ac-warn">{t("recovery.corrupt", { count: hist.corrupt_lines })}</p>}
      <div className="ac-grid mv">
        <article className={`ac-card ac-health ac-${h?.level ?? "unknown"}`}>
          <p>{t("cm.ac.health")}</p>
          <strong>{h ? t(`cm.ac.${h.level}`) : t("common.unknown")}</strong>
          <small>{snap?.os_name ?? ""}</small>
          <i className="ac-orbit" aria-hidden="true" />
          {h && (
            <footer>
              <b>{h.mount}</b>
              <span>{t("cm.sl.used", { used: formatBytes(h.used, locale), total: formatBytes(h.total, locale) })}</span>
              <div className="sl-bar" aria-hidden="true">
                <i style={{ width: `${percent(h.used, h.total) ?? 0}%` }} />
              </div>
            </footer>
          )}
        </article>
        <article className="ac-card">
          <p>{t("cm.ac.cleaned")}</p>
          <strong>{a ? formatBytes(a.cleanedBytes, locale) : "…"}</strong>
          {a && <small>{t("common.files", { count: formatNumber(a.cleanedFiles, locale) })}</small>}
        </article>
        <article className="ac-card">
          <p>{t("cm.ac.freed")}</p>
          <strong>{a ? formatBytes(a.freedBytes, locale) : "…"}</strong>
          <small>{t("cm.ac.freedHint")}</small>
        </article>
        <article className="ac-card ac-ops">
          <p>{t("cm.ac.operations")}</p>
          <strong>{a ? formatNumber(total, locale) : "…"}</strong>
          {total > 0 && (
            <div className="ac-split" aria-hidden="true">
              {bars.filter((b) => b[1] > 0).map(([k, n]) => (
                <i key={k} className={`ac-c-${k}`} style={{ flexGrow: n }} />
              ))}
            </div>
          )}
          <dl>
            {bars.map(([k, n]) => (
              <div key={k}>
                <dt className={`ac-c-${k}`}>{t(`history.kind.${k}`)}</dt>
                <dd>{formatNumber(n, locale)}</dd>
              </div>
            ))}
          </dl>
        </article>
        <article className="ac-card ac-recent">
          <p>{t("cm.ac.recent")}</p>
          {hist && hist.entries.length === 0 && <small>{t("recovery.noHistory")}</small>}
          <dl>
            {hist?.entries.slice(0, 5).map((e, i) => (
              <div key={`${e.id}-${i}`}>
                <dt>{t(`history.kind.${e.kind}`)}</dt>
                <dd>{formatDate(e.at, locale)}</dd>
              </div>
            ))}
          </dl>
          <button type="button" className="lb-btn" disabled={!!info.engine_error} onClick={() => go("recovery")}>
            {t("cm.sc.viewLog")}
          </button>
        </article>
        {advice && (
          <button type="button" className="ac-card ac-advice" onClick={() => go(advice.route)}>
            {advice.icon && <img src={advice.icon} alt="" aria-hidden="true" draggable={false} />}
            <span>
              <b>{advice.title}</b>
              {advice.text}
            </span>
          </button>
        )}
      </div>
    </section>
  );
}
