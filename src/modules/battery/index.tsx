// « Batterie » : niveau, limite de charge, usure et consommation, sur le gabarit de « Mon activité »
// (kit `myActivity.dashboard`). Tout vient du pilote de la batterie ; la limite n'est réglable que
// si le portable le permet vraiment, sinon l'écran dit où la trouver.

import { useEffect, useState, type CSSProperties } from "react";
import { api } from "../../bridge/api";
import type { BatteryStatus, ChargeLimit } from "../../bridge/types";
import { useAnalysis } from "../../app/analyses";
import { useStore } from "../../app/store";
import { ErrorNote } from "../../components/ui";
import { Spin } from "../../components/Spin";
import { useI18n } from "../../i18n";
import { formatNumber } from "../../lib/format";
import { useChrome } from "../../peak/chrome";
import { chargeLevel, doing, minutesLeft, wearLevel } from "./facts";
import "../live/live.css";
import "./battery.css";

const LIMITS: ChargeLimit[] = [60, 80, 100];
const REFRESH = 15_000;

export function BatteryView() {
  const { t } = useI18n();
  const { analyses, demo, route } = useStore();
  const phase = useAnalysis(analyses.battery);
  const open = route === "battery";
  const [stale, setStale] = useState<unknown>(null);
  useChrome({ rail: true, bg: "results", title: t("bt.title") });
  useEffect(() => {
    if (!open) return;
    analyses.battery.start(api.batteryStatus);
    let live = true;
    const read = () =>
      api.batteryStatus().then(
        (b) => {
          if (!live) return;
          setStale(null);
          analyses.battery.update(() => b);
        },
        (e: unknown) => live && setStale(e),
      );
    void read();
    const id = setInterval(read, REFRESH);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [open, analyses]);
  const b = phase.s === "results" ? phase.data : null;
  const error = phase.s === "error" ? phase.error : stale;
  return (
    <section className="ac bt mv-solo" aria-labelledby="bt-title">
      {demo && <p className="cm-demo" role="status">{t("app.demo")}</p>}
      <header className="mv">
        <h1 id="bt-title">{t("bt.title")}</h1>
        {b?.maker && <span>{b.maker}</span>}
      </header>
      {error ? <ErrorNote error={error} /> : null}
      {phase.s === "scanning" && <Spin />}
      {b && (b.cells.length ? <Cards b={b} /> : <p className="ac-warn">{t("bt.none")}</p>)}
    </section>
  );
}

function Cards({ b }: { b: BatteryStatus }) {
  const { t, locale } = useI18n();
  const { demo } = useStore();
  const [error, setError] = useState<unknown>(null);
  const c = b.cells[0]!;
  const limit = b.full_once ? 100 : (b.chosen ?? 100);
  const state = doing(c, b.full_once ? null : b.chosen);
  const left = minutesLeft(c, limit);
  const wear = wearLevel(c.health);
  const wh = (v: number | null) => (v == null ? t("common.unknown") : `${formatNumber(Math.round(v / 100) / 10, locale)} Wh`);
  const time = left == null ? null : left < 60 ? t("bt.min", { m: left }) : t("bt.hours", { h: Math.floor(left / 60), m: String(left % 60).padStart(2, "0") });
  return (
    <>
      {error ? <ErrorNote error={error} /> : null}
      <div className="ac-grid mv">
        <article className={`ac-card ac-health bt-main bt-${chargeLevel(c.percent)}`}>
          <p>{t(`bt.state.${state}`)}</p>
          <strong>{c.percent == null ? t("common.unknown") : `${c.percent} %`}</strong>
          <small>{time ? t(state === "charging" ? "bt.untilFull" : "bt.untilEmpty", { time }) : " "}</small>
          <Drawing percent={c.percent} limit={b.full_once ? null : b.chosen} charging={state === "charging"} />
          {b.cells.length > 1 && <footer><b>{t("bt.several", { n: b.cells.length })}</b><span>{b.cells.map((x) => (x.percent == null ? "?" : `${x.percent} %`)).join(" · ")}</span></footer>}
        </article>
        <Limit b={b} onError={setError} />
        <article className={`ac-card bt-wear${wear ? ` bt-${wear}` : ""}`}>
          <p>{t("bt.health")}</p>
          <strong>{c.health == null ? t("common.unknown") : `${c.health} %`}</strong>
          <small>{t(wear ? `bt.wear.${wear}` : "bt.wear.unknown")}</small>
          <dl>
            <div><dt>{t("bt.full")}</dt><dd>{wh(c.full_mwh)}</dd></div>
            <div><dt>{t("bt.design")}</dt><dd>{wh(c.design_mwh)}</dd></div>
            <div><dt>{t("bt.cycles")}</dt><dd>{c.cycles == null ? t("bt.notGiven") : formatNumber(c.cycles, locale)}</dd></div>
          </dl>
        </article>
        <article className="ac-card bt-use">
          <p>{t("bt.power")}</p>
          <strong>{c.rate_mw == null ? "—" : `${formatNumber(Math.round(Math.abs(c.rate_mw) / 100) / 10, locale)} W`}</strong>
          <small>{t(c.rate_mw == null ? "bt.power.none" : c.rate_mw < 0 ? "bt.power.out" : "bt.power.in")}</small>
          <span className="bt-text">{t("bt.apps")}</span>
          <button type="button" className="lb-btn" disabled={demo} onClick={() => { setError(null); api.openPanel("battery_usage").catch(setError); }}>{t("bt.apps.go")}</button>
        </article>
        <article className="ac-card bt-advice">
          <p>{t("bt.advice")}</p>
          <span className="bt-text">{t(b.limit === "available" ? "bt.advice.limit" : "bt.advice.plain")}</span>
        </article>
      </div>
    </>
  );
}

/** Le niveau réel, le repère de la limite. Décoratif : les chiffres sont écrits à côté. */
function Drawing({ percent, limit, charging }: { percent: number | null; limit: number | null; charging: boolean }) {
  return (
    <div className={`bt-cell${charging ? " bt-charging" : ""}`} style={{ "--fill": (percent ?? 0) / 100 } as CSSProperties} aria-hidden="true">
      <div className="bt-case">
        <i className="bt-fill" />
        {limit != null && limit < 100 && <i className="bt-mark" style={{ "--at": limit / 100 } as CSSProperties} />}
      </div>
      <i className="bt-cap" />
    </div>
  );
}

function Limit({ b, onError }: { b: BatteryStatus; onError: (e: unknown) => void }) {
  const { t } = useI18n();
  const { analyses, demo } = useStore();
  const [busy, setBusy] = useState(false);
  const set = async (percent: ChargeLimit, once = false) => {
    setBusy(true);
    onError(null);
    try {
      const next = await api.batteryLimit(percent, once);
      analyses.battery.update(() => next);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  if (b.limit !== "available") {
    return (
      <article className="ac-card bt-limit">
        <p>{t("bt.limit")}</p>
        <strong>{t(b.limit === "unavailable" ? "bt.limit.silent" : "bt.limit.no")}</strong>
        <span className="bt-text">{t(b.limit === "unavailable" ? "bt.limit.silentText" : "bt.limit.noText", { maker: b.maker ?? t("bt.maker") })}</span>
        {b.detail && <small>{b.detail}</small>}
      </article>
    );
  }
  const off = busy || demo;
  return (
    <article className="ac-card bt-limit" aria-busy={busy}>
      <p>{t("bt.limit")}</p>
      <div className="bt-choices" role="group" aria-label={t("bt.limit")}>
        {LIMITS.map((l) => (
          <button key={l} type="button" aria-pressed={b.chosen === l} disabled={off} onClick={() => void set(l)}>
            <b>{l} %</b>
            <span>{t(`bt.limit.${l}`)}</span>
          </button>
        ))}
      </div>
      <footer>
        <small role="status">{b.reapply_error ? t("bt.limit.lost", { message: b.reapply_error }) : t(b.chosen == null ? "bt.limit.unset" : b.full_once ? "bt.limit.onceOn" : "bt.limit.kept", { limit: b.chosen ?? 100 })}</small>
        {b.chosen != null && b.chosen < 100 && (
          <button type="button" className="lb-btn" disabled={off} onClick={() => void set(b.chosen!, !b.full_once)}>{t(b.full_once ? "bt.limit.onceOff" : "bt.limit.once")}</button>
        )}
      </footer>
    </article>
  );
}
