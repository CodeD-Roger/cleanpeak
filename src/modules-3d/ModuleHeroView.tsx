// Vue d'un module en volume (Pièces jointes, Corbeilles, Détection des menaces, Confidentialité,
// Maintenance, Optimisation), sur le modèle de l'accueil Smart Scan : même repère 1222 × 1024 em,
// même fond, même anneau menthe. Seule la scène change.
//
// Ces modules n'ont pas encore de moteur. Le bouton lance donc un APERÇU de la chorégraphie,
// annoncé comme tel (pastille, légende, bouton « Aperçu ») : aucune lecture, aucune
// modification, aucun chiffre. Là où une fonction réelle existe, un lien y mène.
//
// Rendu : images fixes au repos (aucun WebGL tant qu'on n'a pas demandé l'aperçu) ; WebGL 2 créé
// au premier aperçu, une image par changement de phase, libéré au démontage. Sans WebGL 2,
// contexte perdu ou mouvement réduit : images fixes (repos → fin) et faisceau CSS.

import "../smart-scan/smart-scan.css";
import "./modules-3d.css";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { governor, useFrame, useReducedMotion } from "../motion-engine";
import { api } from "../bridge/api";
import { useStore } from "../app/store";
import { useI18n } from "../i18n";
import { MODULE_TINT, paintSlate } from "./backdrop";
import { createDisplay, type Display } from "./display";
import { MODULES, type ModuleId } from "./modules";
import { sample, type Stage } from "./timeline";

type ViewState = "idle" | "loading" | "playing" | "done";

/** Fondu de la scène quand on revient au début (fin → repos), ms. */
const REWIND_MS = 180;

function glScale(): number {
  const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  return governor.tier === "low" ? Math.max(1, dpr * 0.75) : Math.min(2.5, Math.max(1.5, dpr));
}

export function ModuleHeroView({ id }: { id: ModuleId }) {
  const def = MODULES[id];
  const { t } = useI18n();
  const { go, demo, info } = useStore();
  const reduced = useReducedMotion() || governor.tier === "reduced";

  const [state, setState] = useState<ViewState>("idle");
  const [stage, setStage] = useState<Stage>("analysis");
  const [noGl, setNoGl] = useState(false);
  const [glReady, setGlReady] = useState(false);
  const [rewinding, setRewinding] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const root = useRef<HTMLElement>(null);
  const bg = useRef<HTMLCanvasElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const display = useRef<Display | null>(null);
  const elapsed = useRef(0);
  const lastPhase = useRef(-1);
  const alive = useRef(true);
  const rewindTimer = useRef(0);

  useEffect(() => {
    if (bg.current) paintSlate(bg.current, MODULE_TINT[id] ?? null);
  }, [id]);

  // Maillages préchargés quand le navigateur est libre : l'aperçu démarre sans attente.
  useEffect(() => {
    const idle = (cb: () => void) =>
      typeof requestIdleCallback === "function" ? requestIdleCallback(cb, { timeout: 2500 }) : window.setTimeout(cb, 600);
    const h = idle(() => {
      def.scene.geometry().catch((e: unknown) => console.warn(`Module ${id} : maillages non préchargés`, e));
    });
    return () => {
      if (typeof cancelIdleCallback === "function") cancelIdleCallback(h);
      else window.clearTimeout(h);
    };
  }, [def, id]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      window.clearTimeout(rewindTimer.current);
      display.current?.dispose();
      display.current = null;
    };
  }, []);

  const drawPhase = useCallback((phase: number, force = false) => {
    const d = display.current;
    if (!d || (!force && Math.abs(phase - lastPhase.current) < 1e-5)) return;
    d.draw(phase);
    lastPhase.current = phase;
  }, []);

  /** Crée la scène WebGL (une fois par montage). Résout `false` si elle est indisponible. */
  const ensureDisplay = useCallback(async (): Promise<boolean> => {
    if (display.current) return true;
    const el = canvas.current;
    if (!el || noGl) return false;
    try {
      const d = await createDisplay(el, def.scene, {
        scale: glScale(),
        onLost: () => {
          // Pilote GPU réinitialisé… : libération, puis images fixes jusqu'au prochain montage.
          display.current?.dispose();
          display.current = null;
          setGlReady(false);
          setNoGl(true);
        },
      });
      if (!alive.current) {
        d.dispose();
        return false;
      }
      display.current = d;
      lastPhase.current = -1;
      return true;
    } catch (e) {
      console.warn(`Module ${id} : rendu simplifié (sans WebGL 2)`, e);
      if (alive.current) setNoGl(true);
      return false;
    }
  }, [def, id, noGl]);

  const setProgress = (p: number) => root.current?.style.setProperty("--p", String(p));

  const begin = useCallback(async () => {
    setLinkError(null);
    elapsed.current = 0;
    setStage("analysis");
    setProgress(0);
    if (reduced) {
      // Mouvement réduit : pas de chorégraphie, l'état final s'affiche directement (fondu court).
      setProgress(1);
      setState("done");
      return;
    }
    setState("loading");
    const ok = await ensureDisplay();
    if (!alive.current) return;
    if (ok) {
      drawPhase(0, true);
      setGlReady(true);
    }
    setState("playing");
  }, [reduced, ensureDisplay, drawPhase]);

  /** Retour au début avec un court fondu (évite le saut fin → repos). */
  const rewind = useCallback(
    (then: () => void) => {
      if (!display.current || reduced) {
        then();
        return;
      }
      setRewinding(true);
      window.clearTimeout(rewindTimer.current);
      rewindTimer.current = window.setTimeout(() => {
        if (!alive.current) return;
        drawPhase(0, true);
        setRewinding(false);
        then();
      }, REWIND_MS);
    },
    [reduced, drawPhase],
  );

  const stop = () =>
    rewind(() => {
      setState("idle");
      setStage("analysis");
      setProgress(0);
    });

  const onAction = () => {
    if (state === "idle") void begin();
    // Mouvement réduit : l'aperçu n'a pas de chorégraphie, « Revoir » ramène simplement au repos.
    else if (state === "done" && reduced) stop();
    else if (state === "done") rewind(() => void begin());
  };

  // Une image par changement de phase, seulement pendant l'aperçu (horloge arrêtée sinon,
  // suspendue fenêtre cachée).
  useFrame((dt) => {
    elapsed.current += dt;
    const s = sample(def.timing, elapsed.current);
    setProgress(s.progress);
    root.current?.style.setProperty("--scan", String(Math.min(1, s.phase)));
    drawPhase(s.phase);
    if (s.stage !== stage) setStage(s.stage);
    if (s.stage === "done") setState("done");
  }, state === "playing");

  // Taille de la zone modifiée : résolution interne et dernière image recalculées.
  useEffect(() => {
    const el = canvas.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const d = display.current;
      if (!d) return;
      d.resize();
      if (lastPhase.current >= 0) drawPhase(lastPhase.current, true);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [drawPhase]);

  // ---- Textes -------------------------------------------------------------------------------
  const playing = state === "playing" || state === "loading";
  let heading = t(`m3d.${id}.title`);
  let text = t(`m3d.${id}.text`);
  if (playing) {
    const acting = stage === "action";
    heading = t(acting ? `m3d.${id}.action` : `m3d.${id}.analysis`);
    text = acting ? t(`m3d.${id}.actionNote`) : t("m3d.analysisNote");
  } else if (state === "done") {
    heading = t("m3d.done");
    text = t("m3d.doneText");
  }
  const action = state === "done" ? t("m3d.replay") : t("m3d.preview");

  // ---- Lien vers la fonction réelle ---------------------------------------------------------
  const link = def.link;
  const panelOff = link?.kind === "panel" && (demo || !info.capabilities.panels);
  const followLink = () => {
    if (!link) return;
    setLinkError(null);
    if (link.kind === "route") go(link.route);
    else
      api.openPanel(link.panel).catch((e: unknown) => {
        setLinkError(t("m3d.linkError", { message: e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e) }));
      });
  };

  // Image de fin (repli) : seulement si le module a une action ; sinon la fin = le repos.
  const showEnd = state === "done" && !!def.stills.end && (!glReady || noGl);
  const classes = [
    "ss",
    "m3d",
    `m3d-${id}`,
    playing ? "ss-scanning ss-known m3d-playing" : "",
    state === "done" ? "ss-done" : "",
    glReady && !noGl ? "m3d-gl" : "",
    noGl ? "m3d-nogl" : "",
    rewinding ? "m3d-rewind" : "",
    showEnd ? "m3d-showend" : "",
    reduced ? "ss-reduced" : "",
    stage === "analysis" ? "m3d-analysis" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section
      ref={root}
      className={classes}
      style={{ "--p": "0", "--scan": "0", "--rest": `url(${def.stills.rest})` } as CSSProperties}
      aria-labelledby={`m3d-heading-${id}`}
    >
      <canvas ref={bg} className="ss-bg" aria-hidden="true" />
      <div className="ss-demo m3d-badge" title={demo ? t("app.demo") : undefined}>
        {t("m3d.badge")}
      </div>
      <div className="ss-stage">
        <div className="m3d-scene" aria-hidden="true">
          <div className="m3d-still m3d-rest" style={{ backgroundImage: `url(${def.stills.rest})` }} />
          {def.stills.end && (
            <div className={`m3d-still m3d-end${showEnd ? " on" : ""}`} style={{ backgroundImage: `url(${def.stills.end})` }} />
          )}
          <div className="m3d-sweep" />
          <canvas ref={canvas} className="m3d-canvas" />
        </div>
        <div className="ss-caption" key={`${state === "loading" ? "playing" : state}-${playing ? stage === "action" : ""}`}>
          <h1 id={`m3d-heading-${id}`}>{heading}</h1>
          <p>{text}</p>
        </div>
        <p className="ss-sr" aria-live="polite">
          {state === "idle" ? "" : `${heading}. ${text}`}
        </p>
        <div className="ss-ring">
          <button type="button" className="ss-action" onClick={onAction} disabled={playing || rewinding} aria-busy={playing}>
            <span>{action}</span>
          </button>
          {playing && <progress className="ss-progress" max={1} aria-label={t("m3d.progress")} />}
        </div>
        {playing ? (
          <button type="button" className="ss-stop" onClick={stop} disabled={rewinding}>
            <span>{t("m3d.stop")}</span>
          </button>
        ) : (
          link && (
            <button
              type="button"
              className="ss-stop m3d-link"
              onClick={followLink}
              disabled={panelOff}
              title={panelOff ? t("m3d.unavailable") : undefined}
            >
              <span>
                {t(link.key)} <i className="m3d-arrow" aria-hidden="true">→</i>
              </span>
            </button>
          )
        )}
        {linkError && (
          <p className="m3d-error" role="alert">
            {linkError}
          </p>
        )}
      </div>
    </section>
  );
}
