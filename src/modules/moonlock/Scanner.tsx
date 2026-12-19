import { expired } from "../../app/analyses";
// Analyse antivirus, d'après l'écran « Malware Scanner » de Moonlock : octogone aux lunettes, choix du
// type d'analyse, bouton rond, verdict. Moteurs réels : Microsoft Defender d'abord (Windows), ClamAV en
// second avis. Une analyse interrompue ou incomplète n'affiche jamais « aucun logiciel malveillant ».

import { useEffect, useState, type CSSProperties } from "react";
import { api } from "../../bridge/api";
import type { ClamScan, CleanupOutcome } from "../../bridge/types";
import { useStore } from "../../app/store";
import { ScanButton } from "../../peak/ScanButton";
import { Swap } from "../../peak/Swap";
import { useI18n } from "../../i18n";
import { formatNumber } from "../../lib/format";
import { GlassesHero } from "./art";
import { ScanConfig, TypeMenu, readPrefs, savePrefs } from "./ScanType";
import { scanChoices, type ProtectionData, type ScanChoice } from "./facts";
import { useAntivirus, type AvState } from "./antivirus";

const late = { "--mv-i": 1 } as CSSProperties;

export function Scanner({ data, home, setBusy, lock }: { data: ProtectionData; home: () => void; setBusy: (on: boolean) => void; lock: (on: boolean) => void }) {
  const { t, locale } = useI18n();
  const { demo, analyses } = useStore();
  const choices = scanChoices(data);
  const [choice, setChoice] = useState<ScanChoice | null>(() => {
    const last = readPrefs().choice;
    return last && choices.includes(last) ? last : (choices[0] ?? null);
  });
  const [saved, setSaved] = useState(true);
  const [config, setConfig] = useState(false);
  const run = analyses.antivirus;
  const av = useAntivirus(run);
  /** Échec d'une action de l'écran (Stop, panneau de Windows) : affiché à la place du verdict. */
  const [failure, setFailure] = useState<string | null>(null);
  const state: AvState = failure ? { s: "error", message: failure } : av;
  const current = av.s === "scanning" ? av.current : "";
  const count = av.s === "scanning" ? av.count : 0;
  /** Mise en quarantaine en cours : aucune autre action tant que le bilan n'est pas connu. */
  const [moving, setMoving] = useState(false);
  const fail = (e: unknown) => setFailure(e instanceof Error ? e.message : String(e));
  // Pastille de progression du rail, y compris quand on revient sur une analyse déjà lancée.
  const scanning = av.s === "scanning";
  useEffect(() => {
    setBusy(scanning);
  }, [scanning, setBusy]);
  const start = () => {
    if (!choice) return;
    setFailure(null);
    void run.start(choice, readPrefs().options);
  };
  const again = () => {
    setFailure(null);
    run.reset();
  };

  if (state.s === "scanning") {
    return (
      <Swap id="scanning" level={1}>
        <section className="ml-scan" aria-busy="true">
          <div className="ml-hero" data-morph>
            <div className="sw-rock">
              <GlassesHero />
            </div>
          </div>
          <h1 className="mv">{t("ml.scan.running")}</h1>
          <p className="mv ml-path" style={late} title={current}>
            {state.choice === "defender" ? t("ml.scan.defenderRunning") : current || t("ml.scan.loadingBase")}
          </p>
          {count > 0 && <p className="ml-count">{t("ml.scan.count", { count: formatNumber(count, locale) })}</p>}
          <ScanButton module="protection" label={t("cm.btn.stop")} progress={null} onClick={() => run.stop().catch(fail)} />
        </section>
      </Swap>
    );
  }
  if (state.s === "result" || state.s === "error") {
    const v = state.s === "error" ? "error" : state.verdict;
    const clam = state.s === "result" ? state.clam : null;
    return (
      <Swap id={v} level={2}>
        <section className={`ml-scan ml-v-${v}${clam?.detections.length ? " ml-listed" : ""}`}>
          <div className="ml-hero ml-hero-sm mv">
            <GlassesHero calm />
          </div>
          <h1 className="mv ml-strong">{t(`ml.v.${v}`)}</h1>
          <p className="mv" style={late}>
            {state.s === "error" ? (state.message ?? t("cm.sc.cancelledTitle")) : v === "incomplete" ? t("ml.v.incomplete.text", { reason: clam?.reason ?? t("common.unknown") }) : t(`ml.v.${v}.text`)}
          </p>
          {state.s === "result" && state.names.length > 0 && (
            <ul className="ml-names mv">
              {state.names.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          {state.s === "result" && clam && clam.detections.length > 0 && <Detections
              at={state.at}
              scan={clam}
              setMoving={(on) => {
                setMoving(on);
                lock(on);
              }}
            />}
          <div className="ml-after mv">
            {v === "threats" && !clam && (
              <button type="button" className="lb-btn lb-btn-primary" disabled={demo} onClick={() => api.openPanel("windows_security").catch(fail)}>
                {t("security.open")}
              </button>
            )}
            <button type="button" className="lb-btn" disabled={moving} onClick={home}>
              {t("ml.home")}
            </button>
            <button type="button" className="lb-btn" disabled={moving} onClick={again}>
              {t("ml.again")}
            </button>
          </div>
        </section>
      </Swap>
    );
  }
  return (
    <Swap id="idle" level={0}>
      <section className="ml-scan">
        <div className="ml-hero mv" data-morph>
          <GlassesHero />
        </div>
        <h1 className="mv">{t("ml.scan.title")}</h1>
        <p className="mv" style={late}>
          {t(choices.length ? "ml.scan.text" : "ml.scan.none")}
        </p>
        {choice && (
          <div className="ml-type mv" style={late}>
            <TypeMenu
              value={choice}
              choices={choices}
              onChange={(c) => {
                setChoice(c);
                setSaved(savePrefs({ ...readPrefs(), choice: c }));
              }}
              onConfigure={() => setConfig(true)}
            />
          </div>
        )}
        <ScanButton module="protection" label={t("cm.btn.scan")} onClick={start} disabled={!choice || demo} reason={demo ? t("app.demo") : undefined} />
        {!saved && <p role="alert">{t("ml.conf.notSaved")}</p>}
        {config && choice && <ScanConfig choice={choice} onClose={() => setConfig(false)} />}
      </section>
    </Swap>
  );
}

/** Détections ClamAV : seules celles que le moteur accepte de déplacer sont cochables ; un second
 *  avis peut se tromper, rien n'est coché d'avance ni supprimé (quarantaine, restaurable). */
function Detections({ scan, at, setMoving }: { at: number; scan: ClamScan; setMoving: (on: boolean) => void }) {
  const { t, locale } = useI18n();
  const { go, analyses } = useStore();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [working, setWorking] = useState(false);
  const [outcome, setOutcome] = useState<CleanupOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const apply = async () => {
    setWorking(true);
    setMoving(true);
    setError(null);
    try {
      if (expired(at)) throw new Error(t("cm.sc.runDisabledExpired"));
      setOutcome(await api.clamavQuarantine([...picked]));
      analyses.refreshHistory(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
      setMoving(false);
    }
  };
  return (
    <div className="ml-found mv">
      <ul role="list">
        {scan.detections.map((d, i) => (
          <li key={`${d.path}-${i}`}>
            <label>
              <input
                type="checkbox"
                disabled={!d.id || working || !!outcome || !!error}
                checked={!!d.id && picked.has(d.id)}
                onChange={() =>
                  setPicked((p) => {
                    const n = new Set(p);
                    if (!n.delete(d.id!)) n.add(d.id!);
                    return n;
                  })
                }
              />
              <span>
                <b>{d.signature}</b>
                <small title={d.path}>{d.path}</small>
                {!d.id && <small>{t("ml.found.locked")}</small>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {scan.incomplete && <p className="ml-warn">{t("ml.v.incomplete.text", { reason: scan.reason ?? t("common.unknown") })}</p>}
      {error && (
        <p className="ml-warn" role="alert">
          {error} {t("ml.found.retry")}
        </p>
      )}
      {outcome ? (
        <p role="status">
          {t("ml.found.moved", { count: formatNumber(outcome.moved, locale), total: formatNumber(outcome.requested, locale) })}{" "}
          {outcome.moved < outcome.requested &&
            `${t("ml.found.kept", { reasons: outcome.skipped.map((k) => `${formatNumber(k.count, locale)} ${t(`skip.${k.reason}`)}`).join(", ") || t("common.unknown") })} `}
          {outcome.warning && `${t("ml.found.warning", { message: outcome.warning })} `}
          <button type="button" className="ml-link" onClick={() => go("recovery")}>
            {t("menu.quarantine")}
          </button>
        </p>
      ) : (
        <button type="button" className="lb-btn lb-btn-primary" disabled={picked.size === 0 || working || !!error} onClick={() => void apply()}>
          {t("ml.found.move")}
        </button>
      )}
    </div>
  );
}
