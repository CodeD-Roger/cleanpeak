import { expired } from "../../app/analyses";
// Analyse antivirus, d'après l'écran « Malware Scanner » de Moonlock : octogone aux lunettes, choix du
// type d'analyse, bouton rond, verdict. Moteurs réels : Microsoft Defender d'abord (Windows), ClamAV en
// second avis. Une analyse interrompue ou incomplète n'affiche jamais « aucun logiciel malveillant ».

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { api, ApiError } from "../../bridge/api";
import type { ClamScan, CleanupOutcome } from "../../bridge/types";
import { useStore } from "../../app/store";
import { ScanButton } from "../../cmm5/ScanButton";
import { Swap } from "../../cmm5/Swap";
import { useI18n } from "../../i18n";
import { formatNumber } from "../../lib/format";
import { GlassesHero } from "./art";
import { ScanConfig, TypeMenu, readPrefs, savePrefs } from "./ScanType";
import { clamVerdict, defenderVerdict, scanChoices, type ProtectionData, type ScanChoice, type Verdict } from "./facts";

type State =
  | { s: "idle" }
  | { s: "scanning"; choice: ScanChoice }
  | { s: "result"; at: number; verdict: Verdict; names: string[]; clam: ClamScan | null }
  | { s: "error"; message: string };

const late = { "--mv-i": 1 } as CSSProperties;

export function Scanner({ data, home, setBusy, lock }: { data: ProtectionData; home: () => void; setBusy: (on: boolean) => void; lock: (on: boolean) => void }) {
  const { t, locale } = useI18n();
  const { demo } = useStore();
  const choices = scanChoices(data);
  const [choice, setChoice] = useState<ScanChoice | null>(() => {
    const last = readPrefs().choice;
    return last && choices.includes(last) ? last : (choices[0] ?? null);
  });
  const [saved, setSaved] = useState(true);
  const [config, setConfig] = useState(false);
  const [state, setState] = useState<State>({ s: "idle" });
  const [current, setCurrent] = useState("");
  const [count, setCount] = useState(0);
  const running = useRef<ScanChoice | null>(null);
  const alive = useRef(true);
  /** Arrêt demandé avant que le moteur ait reçu la commande (il remet son drapeau à zéro au départ). */
  const halted = useRef(false);
  /** Mise en quarantaine en cours : aucune autre action tant que le bilan n'est pas connu. */
  const [moving, setMoving] = useState(false);

  const stop = useCallback((c: ScanChoice) => {
    halted.current = true;
    return c === "defender" ? api.defenderCancel() : api.clamavCancel();
  }, []);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      setTimeout(() => {
        if (!alive.current && running.current) stop(running.current).catch((e: unknown) => console.error("arrêt antivirus", e));
      }, 0);
    };
  }, [stop]);

  const start = async () => {
    if (!choice || running.current) return;
    running.current = choice;
    halted.current = false;
    setCurrent("");
    setCount(0);
    setState({ s: "scanning", choice });
    setBusy(true);
    let un: (() => void) | null = null;
    let next: State;
    try {
      if (choice === "defender") {
        const r = await api.defenderScan();
        next = { s: "result", at: Date.now(), verdict: defenderVerdict(r), names: r.threats.map((x) => x.name), clam: null };
      } else {
        un = await api.onClamavProgress((p) => {
          if (!alive.current || p.operation !== "scan") return;
          setCurrent(p.current);
          setCount(p.scanned);
        });
        if (halted.current) next = { s: "idle" };
        else {
          const r = await api.clamavScan(choice, readPrefs().options);
          next = { s: "result", at: Date.now(), verdict: clamVerdict(r), names: [], clam: r };
        }
      }
    } catch (e) {
      // Sélecteur de dossier refermé : retour à l'écran, ce n'est pas une erreur.
      next = e instanceof ApiError && e.code === "cancelled" ? { s: "idle" } : { s: "error", message: e instanceof Error ? e.message : String(e) };
    } finally {
      un?.();
      running.current = null;
    }
    if (!alive.current) return;
    setBusy(false);
    setState(next);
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
          <ScanButton module="protection" label={t("cm.btn.stop")} progress={null} onClick={() => stop(state.choice).catch((e: unknown) => setState({ s: "error", message: String(e) }))} />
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
            {state.s === "error" ? state.message : v === "incomplete" ? t("ml.v.incomplete.text", { reason: clam?.reason ?? t("common.unknown") }) : t(`ml.v.${v}.text`)}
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
              <button type="button" className="lb-btn lb-btn-primary" disabled={demo} onClick={() => api.openPanel("windows_security").catch((e: unknown) => setState({ s: "error", message: String(e) }))}>
                {t("security.open")}
              </button>
            )}
            <button type="button" className="lb-btn" disabled={moving} onClick={home}>
              {t("ml.home")}
            </button>
            <button type="button" className="lb-btn" disabled={moving} onClick={() => setState({ s: "idle" })}>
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
        <ScanButton module="protection" label={t("cm.btn.scan")} onClick={() => void start()} disabled={!choice || demo} reason={demo ? t("app.demo") : undefined} />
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
  const { go } = useStore();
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
