// « Batterie » : niveau, limite de charge, usure et consommation, sur le gabarit de « Mon activité »
// (kit `myActivity.dashboard`). Tout vient du pilote de la batterie ; la limite n'est réglable que
// si le portable le permet vraiment, sinon l'écran dit où la trouver.

import { useEffect, useState, type CSSProperties } from "react";
import { api } from "../../bridge/api";
import type { BatteryStatus, ChargeControls } from "../../bridge/types";
import { useAnalysis } from "../../app/analyses";
import { useStore } from "../../app/store";
import { ErrorNote } from "../../components/ui";
import { Spin } from "../../components/Spin";
import { useI18n } from "../../i18n";
import { formatNumber } from "../../lib/format";
import { useChrome } from "../../peak/chrome";
import { chargeLevel, doing, manufacturerTool, minutesLeft, wearLevel } from "./facts";
import "../live/live.css";
import "./battery.css";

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
    if (!analyses.battery.data) analyses.battery.start(api.batteryStatus);
    let live = true;
    const read = () => {
      if (!analyses.battery.data) {
        analyses.battery.start(api.batteryStatus);
        return;
      }
      const previous = analyses.battery.data;
      void api.batteryStatus().then(
        (b) => {
          if (!live) return;
          setStale(null);
          analyses.battery.update(value => value === previous ? b : value);
        },
        (e: unknown) => live && setStale(e),
      );
    };
    if (analyses.battery.data) read();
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
  const active = !b.reapply_error && !!b.controls && !b.full_once;
  const limit = active ? (b.chosen ?? 100) : 100;
  const state = doing(c, active ? b.chosen : null);
  const paused = active && (b.holding || b.capability === "native") && c.on_ac && c.charging === false
    && c.percent != null && b.resume != null && c.percent > b.resume;
  const left = c.charging && b.reapply_error ? null : minutesLeft(c, limit);
  const wear = wearLevel(c.health);
  const wh = (v: number | null) => (v == null ? t("common.unknown") : `${formatNumber(Math.round(v / 100) / 10, locale)} Wh`);
  const time = left == null ? null : left < 60 ? t("bt.min", { m: left }) : t("bt.hours", { h: Math.floor(left / 60), m: String(left % 60).padStart(2, "0") });
  return (
    <>
      {error ? <ErrorNote error={error} /> : null}
      <div className="ac-grid mv">
        <article className={`ac-card ac-health bt-main bt-${chargeLevel(c.percent)}`}>
          <p>{paused ? t("bt.paused", { start: b.resume! }) : t(`bt.state.${state}`)}</p>
          <strong>{c.percent == null ? t("common.unknown") : `${c.percent} %`}</strong>
          <small>{time ? t(state === "charging" ? "bt.untilFull" : "bt.untilEmpty", { time }) : " "}</small>
          <Drawing percent={c.percent} limit={active ? b.chosen : null} resume={active ? b.resume : null} charging={state === "charging"} />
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
function Drawing({ percent, limit, resume, charging }: { percent: number | null; resume: number | null; limit: number | null; charging: boolean }) {
  return (
    <div className={`bt-cell${charging ? " bt-charging" : ""}`} style={{ "--fill": (percent ?? 0) / 100 } as CSSProperties} aria-hidden="true">
      <div className="bt-case">
        {percent != null && percent > 0 && <i className="bt-fill" />}
        {resume != null && <i className="bt-mark bt-resume" style={{ "--at": resume / 100 } as CSSProperties}><b>{resume} %</b></i>}
        {limit != null && <i className="bt-mark" style={{ "--at": limit / 100 } as CSSProperties}><b>{limit} %</b></i>}
      </div>
      <i className="bt-cap" />
    </div>
  );
}

function Limit({ b, onError }: { b: BatteryStatus; onError: (e: unknown) => void }) {
  const { t } = useI18n();
  if (b.controls) return <Thresholds key={`${b.model}-${b.chosen}-${b.resume}`} b={b} controls={b.controls} onError={onError} />;
  const app = manufacturerTool(b.maker);
  const model = /(?:^|[^a-z0-9])FA506IU(?:$|[^a-z0-9])/i.test(b.model ?? "");
  if (b.asus_issue) return <article className="ac-card bt-limit">
    <p>{t("bt.limit")}</p>
    <strong>{t("bt.issue." + b.asus_issue)}</strong>
    <span className="bt-text">{t("bt.help." + b.asus_issue)} {model && b.asus_issue === "missing" && t("bt.v3")}</span>
    {b.reapply_error && <small role="alert">{b.reapply_error}</small>}
    <footer>
      <small>{b.detail}</small>
      <button type="button" className="lb-btn" onClick={() => { onError(null); api.openPanel(model ? "asus_fa506iu" : "asus_support").catch(onError); }}>{t(b.asus_issue === "missing" ? "bt.support.driver" : "bt.support")}</button>
    </footer>
  </article>;
  return (
    <article className="ac-card bt-limit">
      <p>{t("bt.limit")}</p>
      <strong>{t("bt.limit.no")}</strong>
      <span className="bt-text">{app ? t("bt.vendor", { app }) : t("bt.limit.noText", { maker: b.maker ?? t("bt.maker") })}</span>
      {b.detail && <small role="alert">{b.detail}</small>}
      {b.reapply_error && <small role="alert">{b.reapply_error}</small>}
    </article>
  );
}

function Thresholds({ b, controls, onError }: { b: BatteryStatus; controls: ChargeControls; onError: (e: unknown) => void }) {
  const { t } = useI18n();
  const { analyses, demo } = useStore();
  const [busy, setBusy] = useState(false);
  const asus = controls.provider === "asus";
  const current = controls.current;
  const native = current && typeof current === "object" ? current.custom : null;
  const enabled = b.chosen != null;
  const [stop, setStop] = useState(b.chosen ?? native?.stop ?? (controls.stops.includes(80) ? 80 : controls.stops.at(-1)!));
  const [start, setStart] = useState<number | null>(enabled ? b.resume : asus ? null : native?.start ?? (controls.starts.includes(60) && stop >= 60 + controls.gap ? 60 : controls.starts[0]!));
  const starts = controls.starts.filter(x => x + controls.gap <= stop);
  const stops = controls.stops.filter(y => asus || y >= controls.starts[0]! + controls.gap);
  const fixed = asus && stop < 100;
  const valid = stops.includes(stop) && (start == null ? fixed : starts.includes(start));
  const changed = stop !== b.chosen || start !== b.resume;
  const off = busy || demo;
  const set = async (enable: boolean, once = false) => {
    setBusy(true);
    onError(null);
    try {
      const next = await api.batteryLimit(enable, enable ? start : null, enable ? stop : 100, once);
      analyses.battery.update(() => next);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <article className="ac-card bt-limit" aria-busy={busy}>
      <div className="bt-heading">
        <b>{t("bt.limit")}</b>
        <button type="button" className="wm-switch" role="switch" aria-label={t("bt.limit")} aria-checked={enabled}
          disabled={off || (!enabled && !valid)} onClick={() => void set(!enabled)}><i aria-hidden="true" /></button>
      </div>
      <div className="bt-choices">
        <label>{t("bt.resume")}
          <select value={start ?? ""} disabled={off || !starts.length} onChange={e => setStart(e.target.value ? Number(e.target.value) : null)}>
            {fixed && <option value="">{t("bt.auto")}</option>}
            {starts.map(x => <option key={x} value={x}>{x} %</option>)}
          </select>
        </label>
        <label>{t("bt.stop")}
          <select value={stop} disabled={off} onChange={e => {
            const y = Number(e.target.value);
            setStop(y);
            const allowed = controls.starts.filter(x => x + controls.gap <= y);
            if (start == null && asus && y < 100) return;
            if (start == null || !allowed.includes(start)) setStart(allowed[0] ?? null);
          }}>
            {stops.map(y => <option key={y} value={y}>{y} %</option>)}
          </select>
        </label>
      </div>
      <small>{t(asus ? "bt.asus" : "bt.dell")}</small>
      {native && <small>{t("bt.actual", native)}</small>}
      {b.reapply_error && <small role="alert">{t("bt.limit.lost", { message: b.reapply_error })}</small>}
      <footer>
        <small role="status">{!b.reapply_error && t(!enabled ? "bt.disabled" : b.full_once ? "bt.limit.onceOn" : b.holding ? "bt.low" : "bt.saved", { limit: b.chosen ?? stop })}</small>
        {enabled && (changed || b.reapply_error ? (
          <button type="button" className="lb-btn" disabled={off || !valid} onClick={() => void set(true)}>{t("bt.apply")}</button>
        ) : stop < 100 && (
          <button type="button" className="lb-btn" disabled={off} onClick={() => void set(true, !b.full_once)}>{t(b.full_once ? "bt.limit.onceOff" : "bt.limit.once")}</button>
        ))}
      </footer>
    </article>
  );
}
