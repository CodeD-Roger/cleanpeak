// Accueil + Smart Scan (maquette CleanPeak-UI-01, repère 1536 × 1024 ; zone principale 1222 × 1024).
//
// Au repos : portable de la maquette (cadrage CSS de l'image), textes et bouton menthe vivants.
// Pendant l'analyse : la dalle affiche les vrais maillages WebGL 2 de la scène V4, pilotés par la
// progression RÉELLE du moteur (ScanFeed : lissée, jamais devant le réel, 100 % à la fin seulement).
// Fin : la vue Nettoyage existante prend le relais. Aucune boucle d'images au repos.

import "./smart-scan.css";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ScanFeed, governor, useFrame, useReducedMotion, cubicBezier, curves, strictScanFraction } from "../motion-engine";
import { useStore } from "../app/store";
import { useI18n } from "../i18n";
import { formatNumber } from "../lib/format";
import { createScanController, type HeroState, type ScanController } from "./controller";
import { createDisplay, type Display } from "./display";
import { paintGradient } from "./gradient";

/** Phase V4 : 0,225 = dalle au repos, 0,89 = vague arrivée à droite, 1 = applications reposées. */
export const PHASE_REST = 0.225;
export const PHASE_WAVE_END = 0.89;
const SETTLE_MS = 720;
const HOLD_BEFORE_RESULTS_MS = 650;
/** Arc : `CABasicAnimation("strokeEnd")` de CMProgressIndicator (binaire modèle), 0,389 s EaseInEaseOut. */
const STROKE_END_MS = 389;

export function scanPhase(display: number): number {
  return PHASE_REST + (PHASE_WAVE_END - PHASE_REST) * Math.min(1, Math.max(0, display));
}

const settleEase = cubicBezier(0.45, 0, 0.2, 1);

export function SmartScanView() {
  const { t, locale } = useI18n();
  const { startScan, cancelScan, go, info, demo, scan } = useStore();
  const reduced = useReducedMotion();
  const feed = useMemo(() => {
    const f = new ScanFeed();
    // Total fiable seulement : règles terminées / nombre de règles. Aucune estimation intra-règle.
    f.fraction = (ev) => strictScanFraction(ev) ?? 0;
    // Chaque palier réel est rejoint en 389 ms EaseInEaseOut depuis la valeur affichée (anneau,
    // pourcentage et dalle suivent la même valeur).
    f.follower.setTween({ durationMs: STROKE_END_MS, easing: curves.inOut });
    return f;
  }, []);
  const [state, setState] = useState<HeroState>("idle");
  const [settled, setSettled] = useState(false);
  const [noGl, setNoGl] = useState(false);
  /** Premier événement réel reçu : avant, aucun pourcentage (état indéterminé). */
  const [known, setKnown] = useState(false);
  const controller = useRef<ScanController | null>(null);

  const bg = useRef<HTMLCanvasElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);
  const hero = useRef<HTMLElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const display = useRef<Display | null>(null);
  const displayPending = useRef(false);
  const lastPhase = useRef(-1);
  const settleT = useRef(0);

  const engineDown = info.engine_error;

  // Fond : peint une seule fois.
  useEffect(() => {
    if (bg.current) paintGradient(bg.current);
  }, []);

  // Contrôleur : un par montage. Une analyse déjà en cours (vue quittée puis rouverte) est reprise.
  useEffect(() => {
    const c = createScanController({
      feed,
      onState: (s) => {
        setState(s);
        setSettled(false);
        settleT.current = 0;
        setKnown(false);
      },
      driver: (onEvent) => startScan(onEvent),
    });
    controller.current = c;
    return () => {
      c.dispose();
      controller.current = null;
    };
  }, [feed, startScan]);

  const resumeRunning = scan.status === "running" && state === "idle";
  useEffect(() => {
    if (resumeRunning) void controller.current?.run();
  }, [resumeRunning]);

  // Dalle WebGL : créée au premier lancement (pas au repos), libérée au démontage.
  const wantGl = state === "scanning" && !reduced && !noGl;
  useEffect(() => {
    if (!wantGl || display.current || displayPending.current || !screen.current) return;
    displayPending.current = true;
    const scale = governor.tier === "low" ? Math.max(1, devicePixelRatio * 0.75) : Math.min(2.5, Math.max(1.5, devicePixelRatio));
    let alive = true;
    createDisplay(screen.current, {
      scale,
      // Contexte perdu (pilote GPU réinitialisé…) : libération puis faisceau CSS de secours.
      onLost: () => {
        display.current?.dispose();
        display.current = null;
        setNoGl(true);
      },
    })
      .then((d) => {
        displayPending.current = false;
        if (!alive) return d.dispose();
        display.current = d;
        lastPhase.current = -1;
      })
      .catch((e: unknown) => {
        displayPending.current = false;
        console.warn("Smart Scan : rendu simplifié (sans WebGL 2)", e);
        if (alive) setNoGl(true);
      });
    return () => {
      alive = false;
    };
  }, [wantGl]);

  useEffect(
    () => () => {
      display.current?.dispose();
      display.current = null;
    },
    [],
  );

  useEffect(() => {
    const el = screen.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const d = display.current;
      if (!d) return;
      d.resize();
      if (lastPhase.current >= 0) d.draw(lastPhase.current);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Une image : progression affichée → bouton, anneau, faisceau, dalle. Actif seulement en
  // mouvement (analyse, puis retombée des applications) : l'horloge s'arrête ensuite.
  const animating = state === "scanning" || (state === "done" && !settled);
  useFrame((dt) => {
    const p = reduced ? feed.follower.real : feed.display;
    const h = hero.current;
    const reliable = !!feed.last && strictScanFraction(feed.last) !== null;
    if (reliable && !known) setKnown(true);
    if (reliable || state === "done") {
      const shown = state === "done" ? p : Math.min(p, 0.99);
      h?.style.setProperty("--p", String(shown));
      if (label.current && state === "scanning") label.current.textContent = `${Math.floor(shown * 100)} %`;
    }
    let phase = scanPhase(p);
    if (state === "done" && feed.follower.finished) {
      settleT.current = reduced ? SETTLE_MS : settleT.current + dt;
      const k = Math.min(1, settleT.current / SETTLE_MS);
      phase = PHASE_WAVE_END + (1 - PHASE_WAVE_END) * settleEase(k);
      if (k >= 1) setSettled(true);
    }
    const d = display.current;
    if (d && Math.abs(phase - lastPhase.current) > 1e-5) {
      d.draw(phase);
      lastPhase.current = phase;
    }
  }, animating);

  // Fin réelle → vue des résultats existante, après la retombée des applications.
  useEffect(() => {
    if (state !== "done" || !settled) return;
    const id = window.setTimeout(() => go("cleanup"), reduced ? 0 : HOLD_BEFORE_RESULTS_MS);
    return () => window.clearTimeout(id);
  }, [state, settled, reduced, go]);

  // Compteurs réels cumulés (somme des dernières valeurs connues par règle).
  const totals = useMemo(() => {
    let seen = 0;
    let found = 0;
    for (const r of Object.values(feed.results)) {
      seen += r.files;
      found += r.candidates;
    }
    return { seen, found };
    // `scan.progress` change à chaque événement réel : c'est le signal de recalcul.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed, scan.progress]);

  let heading = t("ss.welcome");
  let text = t("ss.intro");
  let action = t("ss.analyse");
  if (engineDown) {
    heading = t("ss.unavailable");
    text = t("ss.unavailableText", { message: engineDown });
  } else if (state === "scanning") {
    heading = t("ss.scanning");
    text = demo
      ? t("ss.demoLive")
      : feed.last
        ? t("ss.live", { seen: formatNumber(totals.seen, locale), found: formatNumber(totals.found, locale) })
        : t("ss.starting");
    action = "";
  } else if (state === "done") {
    heading = t("ss.done");
    text = t("ss.doneText");
    action = t("ss.results");
  } else if (state === "cancelled") {
    heading = t("ss.cancelled");
    text = t("ss.cancelledText");
  } else if (state === "error") {
    heading = t("ss.error");
    text = controller.current?.busy
      ? t("ss.busy")
      : t("ss.errorText", { message: scan.error instanceof Error ? scan.error.message : String(scan.error ?? "") });
    action = t("ss.retry");
  }

  const onAction = () => {
    const c = controller.current;
    if (!c || engineDown) return;
    if (state === "done") go("cleanup");
    else void c.run();
  };

  return (
    <section
      ref={hero}
      className={`ss ss-${state}${known ? " ss-known" : ""}${noGl ? " ss-nogl" : ""}${reduced ? " ss-reduced" : ""}`}
      style={{ "--p": "0" } as CSSProperties}
      aria-labelledby="ss-heading"
    >
      <canvas ref={bg} className="ss-bg" aria-hidden="true" />
      {demo && (
        <div className="ss-demo" title={t("app.demo")}>
          {t("app.demo")}
        </div>
      )}
      <div className="ss-stage">
        <div className="ss-pc" aria-hidden="true">
          <div className="ss-art ss-lid" />
          <div className="ss-art ss-deck" />
          <div className="ss-display">
            <canvas ref={screen} className="ss-screen" />
            <div className="ss-beam" />
          </div>
        </div>
        <div className="ss-caption" key={state}>
          <h1 id="ss-heading">{heading}</h1>
          <p>{text}</p>
        </div>
        {/* Région stable : annonce les changements d'état, pas les compteurs. */}
        <p className="ss-sr" aria-live="polite">
          {state === "idle" ? "" : heading}
        </p>
        <div className="ss-ring">
          <span className="ss-orbit" aria-hidden="true" />
          <button
            type="button"
            className="ss-action"
            onClick={onAction}
            disabled={!!engineDown || state === "scanning"}
            aria-busy={state === "scanning"}
          >
            <span ref={label}>{action}</span>
          </button>
          {state === "scanning" && (
            <progress
              className="ss-progress"
              max={1}
              aria-label={known ? t("ss.progress") : t("ss.indeterminate")}
              {...(known ? { value: Math.min(0.99, feed.follower.real) } : {})}
            />
          )}
        </div>
        {state === "scanning" && (
          <button type="button" className="ss-stop" onClick={cancelScan}>
            <span>{t("ss.stop")}</span>
          </button>
        )}
      </div>
    </section>
  );
}
