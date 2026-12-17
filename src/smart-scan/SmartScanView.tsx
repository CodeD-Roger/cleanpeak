// Accueil — scène `cleanpeak-slate-scan` v5 (exercice 2.3, direction « ardoise qu'on essuie »).
//
// Narration à quatre phases (décision CodeD-Roger 2026-12-17) :
//   1. intro      → ardoise propre, bouton cuivre « Analyser ». L'analyse ne modifie rien.
//   2. analyse    → la craie APPARAÎT (révélation), pilotée par la progression réelle du moteur.
//   3. résultat   → ardoise entièrement craiée + chiffre d'octets réels + boutons Nettoyer / Détails.
//   4. nettoyage  → l'essuyage joue en 1 200 ms pendant que clean() du store met en quarantaine.
//   5. propre     → ardoise propre + « X Go mis en quarantaine » + Voir la quarantaine / Nouvelle analyse.
//
// Tout vient du vrai : la progression (feed.display, strictScanFraction, 389 ms EaseInEaseOut),
// le compte d'octets (ScanReport renvoyé par l'IPC), la quarantaine (api.cleanupExecute). Aucune
// donnée fictive présentée comme réelle : le mode démo est étiqueté et le bouton Nettoyer y est
// désactivé (le report démo est réel côté structure, mais la quarantaine n'écrit rien).

import "./smart-scan.css";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, Archive, Info } from "lucide-react";
import { ScanFeed, caItemIn, curves, strictScanFraction, ticker, useFeed, useReducedMotion } from "../motion-engine";
import { useStore } from "../app/store";
import { useI18n } from "../i18n";
import { formatBytes, formatNumber } from "../lib/format";
import { createScanController, type CleanResult, type HeroState, type ScanController } from "./controller";
import { createSlateView, type SlateView } from "./slate-render";

/** Arc : `CABasicAnimation("strokeEnd")` de CMProgressIndicator (binaire CMM), 0,389 s EaseInEaseOut. */
const STROKE_END_MS = 389;
/** Durée de l'essuyage visuel (geste unique, honnête : la quarantaine s'exécute pendant). */
const WIPE_MS = 1200;
/** Durée du fondu de la craie après « cleaned » pour revenir visuellement à propre. */
const CHALK_FADE_MS = 400;

export function SmartScanView() {
  const { t, locale } = useI18n();
  const { startScan, cancelScan, go, info, demo, scan, clean } = useStore();
  const reduced = useReducedMotion();
  const feed = useMemo(() => {
    const f = new ScanFeed();
    f.fraction = (ev) => strictScanFraction(ev) ?? 0;
    f.follower.setTween({ durationMs: STROKE_END_MS, easing: curves.inOut });
    return f;
  }, []);
  useFeed(feed);

  const [state, setState] = useState<HeroState>("idle");
  const [noCanvas, setNoCanvas] = useState(false);
  const [known, setKnown] = useState(false);
  const [cleanErr, setCleanErr] = useState<unknown>(null);
  const controller = useRef<ScanController | null>(null);

  const canvas = useRef<HTMLCanvasElement>(null);
  const hero = useRef<HTMLElement>(null);
  const labelPct = useRef<HTMLSpanElement>(null);
  const liveText = useRef<HTMLParagraphElement>(null);
  const bytesEl = useRef<HTMLSpanElement>(null);
  const view = useRef<SlateView | null>(null);
  const wipeT = useRef(0);
  const chalkFadeT = useRef(0);
  const lastFront = useRef(-1);
  const lastChalk = useRef(-1);
  const lastMode = useRef<string>("");

  const engineDown = info.engine_error;

  // --- Contrôleur : pilote le scan réel + l'essuyage réel (quarantaine) ------------------
  useEffect(() => {
    const c = createScanController({
      feed,
      onState: (s) => {
        setState(s);
        setKnown(false);
        wipeT.current = 0;
        chalkFadeT.current = 0;
        lastFront.current = -1;
        lastChalk.current = -1;
        lastMode.current = "";
        setCleanErr(null);
      },
      driver: (onEvent) => startScan(onEvent),
      cleaner: async (): Promise<CleanResult> => {
        const outcome = await clean();
        return { bytes: outcome.bytes_moved, moved: outcome.moved };
      },
    });
    controller.current = c;
    return () => {
      c.dispose();
      controller.current = null;
    };
  }, [feed, startScan, clean]);

  // Reprise d'une analyse déjà en cours (vue quittée puis rouverte).
  const resumeRunning = scan.status === "running" && state === "idle";
  useEffect(() => {
    if (resumeRunning) void controller.current?.run();
  }, [resumeRunning]);

  // --- Slate 2D : créée au premier besoin (scanning, done, cleaning, cleaned), libérée au démontage.
  const wantCanvas = state !== "idle" && !noCanvas;
  useEffect(() => {
    if (!wantCanvas || view.current || !canvas.current) return;
    try {
      view.current = createSlateView(canvas.current);
    } catch (e) {
      console.warn("Smart Scan : canvas 2D indisponible, repli statique", e);
      setNoCanvas(true);
    }
  }, [wantCanvas]);
  useEffect(
    () => () => {
      view.current?.dispose();
      view.current = null;
    },
    [],
  );
  useEffect(() => {
    const el = canvas.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      view.current?.resize();
      lastFront.current = -1;
      lastChalk.current = -1;
      lastMode.current = "";
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // --- Boucle d'images : les paramètres narratifs sont dérivés du flux réel, pas d'un timer -------
  useEffect(() => {
    if (state === "idle") return;
    const off = ticker.add((dt) => {
      // Phase visuelle 1 : révélation (scanning + done, pendant le lissage à 1).
      // Phase visuelle 2 : essuyage (cleaning + cleaned, pendant la retombée).
      let front = 0;
      let chalk = 0;
      let mode: "reveal" | "full" | "wipe" = "reveal";
      const reliable = !!feed.last && strictScanFraction(feed.last) !== null;
      if (reliable && !known) setKnown(true);

      if (state === "scanning") {
        mode = "reveal";
        front = reduced ? feed.follower.real : feed.display;
        chalk = 1;
      } else if (state === "done") {
        mode = "full";
        front = 1;
        chalk = 1;
      } else if (state === "cleaning") {
        mode = "wipe";
        wipeT.current = reduced ? WIPE_MS : wipeT.current + dt;
        front = Math.min(1, wipeT.current / WIPE_MS);
        chalk = 1;
      } else if (state === "cleaned") {
        mode = "wipe";
        front = 1;
        chalkFadeT.current = reduced ? CHALK_FADE_MS : chalkFadeT.current + dt;
        chalk = Math.max(0, 1 - chalkFadeT.current / CHALK_FADE_MS);
      } else {
        // cancelled / error : fondu rapide de la craie, pas d'essuyage.
        chalkFadeT.current = reduced ? CHALK_FADE_MS : chalkFadeT.current + dt;
        chalk = Math.max(0, 1 - chalkFadeT.current / CHALK_FADE_MS);
      }

      // Progression affichée (anneau + pourcentage).
      const h = hero.current;
      if (h && reliable && state === "scanning") {
        const shown = Math.min(front, 0.99);
        h.style.setProperty("--p", String(shown));
        if (labelPct.current) labelPct.current.textContent = `${Math.floor(shown * 100)} %`;
      } else if (h && state === "done") {
        h.style.setProperty("--p", "1");
      }

      // Texte en direct (compteurs réels pendant scan).
      if (state === "scanning" && liveText.current) {
        let seen = 0;
        let found = 0;
        for (const r of Object.values(feed.results)) {
          seen += r.files;
          found += r.candidates;
        }
        liveText.current.textContent = demo
          ? t("ss.demoLive")
          : feed.last
            ? t("ss.live", { seen: formatNumber(seen, locale), found: formatNumber(found, locale) })
            : t("ss.starting");
      }

      // Dessin de la scène (évite les re-dessins si rien n'a changé).
      const v = view.current;
      if (v && (Math.abs(front - lastFront.current) > 1e-3 || Math.abs(chalk - lastChalk.current) > 1e-3 || lastMode.current !== mode)) {
        v.draw(front, chalk, mode);
        lastFront.current = front;
        lastChalk.current = chalk;
        lastMode.current = mode;
      }

      // Libération de l'horloge quand plus rien ne bouge.
      const stillWiping = state === "cleaning" && front < 1;
      const stillFading = (state === "cleaned" || state === "cancelled" || state === "error") && chalk > 0.001;
      if (state !== "scanning" && !stillWiping && !stillFading) {
        off();
      }
    });
    return off;
  }, [state, feed, demo, locale, t, reduced, known]);

  // --- Compositions de texte par phase ----------------------------------------------------
  const outcome = state === "cleaned" ? controller.current?.cleanResult ?? null : null;
  const report = scan.report;
  const totalBytes = report?.total_bytes ?? 0;
  const totalCount = report?.candidates.length ?? 0;
  const emptyDone = state === "done" && totalBytes === 0;

  let heading = t("ss.welcome");
  let text: string = t("ss.intro");
  if (engineDown) {
    heading = t("ss.unavailable");
    text = t("ss.unavailableText", { message: engineDown });
  } else if (state === "scanning") {
    heading = t("ss.scanning");
    text = demo ? t("ss.demoLive") : feed.last ? t("ss.live", { seen: "…", found: "…" }) : t("ss.starting");
  } else if (state === "done" && !emptyDone) {
    heading = t("ss.done");
    text = t("ss.doneText", { size: formatBytes(totalBytes, locale), count: formatNumber(totalCount, locale) });
  } else if (state === "done" && emptyDone) {
    heading = t("ss.done");
    text = t("ss.doneEmpty");
  } else if (state === "cleaning") {
    heading = t("ss.cleaning");
    text = t("ss.intro");
  } else if (state === "cleaned" && outcome) {
    heading = t("ss.cleaned", { size: formatBytes(outcome.bytes, locale) });
    text = t("ss.cleanedText");
  } else if (state === "cancelled") {
    heading = t("ss.cancelled");
    text = t("ss.cancelledText");
  } else if (state === "error") {
    heading = t("ss.error");
    text = cleanErr
      ? t("ss.errorText", { message: cleanErr instanceof Error ? cleanErr.message : String(cleanErr) })
      : controller.current?.busy
        ? t("ss.busy")
        : t("ss.errorText", { message: scan.error instanceof Error ? scan.error.message : String(scan.error ?? "") });
  }

  // --- Actions ----------------------------------------------------------------------------
  const startNew = () => {
    const c = controller.current;
    if (!c || engineDown) return;
    if (state === "idle" || state === "cancelled" || state === "error" || state === "cleaned") {
      c.reset();
      void c.run();
    }
  };
  const doClean = () => {
    const c = controller.current;
    if (!c || state !== "done" || emptyDone) return;
    // Mode démo : le report existe mais la quarantaine est fictive. Pour rester honnête, on ne
    // lance PAS clean() en démo ; le bouton est désactivé via `canClean` dans le rendu.
    void c.wipe().catch((e: unknown) => setCleanErr(e));
  };

  const canClean = state === "done" && !emptyDone && !demo && info.capabilities.cleanup && !engineDown;

  const actionBar = (() => {
    switch (state) {
      case "idle":
      case "cancelled":
      case "error":
        return (
          <div className="ss-actions">
            <button type="button" className="ss-btn ss-btn-primary" onClick={startNew} disabled={!!engineDown}>
              {state === "error" || state === "cancelled" ? t("ss.retry") : t("ss.analyse")}
              <ArrowRight aria-hidden size={18} />
            </button>
          </div>
        );
      case "scanning":
        return (
          <div className="ss-actions">
            <button type="button" className="ss-btn ss-btn-ghost" onClick={cancelScan}>
              {t("ss.stop")}
            </button>
          </div>
        );
      case "done":
        if (emptyDone) {
          return (
            <div className="ss-actions">
              <button type="button" className="ss-btn ss-btn-primary" onClick={startNew}>
                {t("ss.newScan")}
              </button>
            </div>
          );
        }
        return (
          <div className="ss-actions">
            <button type="button" className="ss-btn ss-btn-primary" onClick={doClean} disabled={!canClean}>
              {t("ss.clean", { size: formatBytes(totalBytes, locale) })}
            </button>
            <button type="button" className="ss-btn ss-btn-ghost" onClick={() => go("cleanup")}>
              <Info aria-hidden size={16} /> {t("ss.details")}
            </button>
          </div>
        );
      case "cleaning":
        return (
          <div className="ss-actions">
            <span className="ss-wait" aria-live="polite">
              {t("ss.cleaning")}
            </span>
          </div>
        );
      case "cleaned":
        return (
          <div className="ss-actions">
            <button type="button" className="ss-btn ss-btn-primary" onClick={() => go("recovery")}>
              <Archive aria-hidden size={16} /> {t("ss.openQuarantine")}
            </button>
            <button type="button" className="ss-btn ss-btn-ghost" onClick={startNew}>
              {t("ss.newScan")}
            </button>
          </div>
        );
    }
  })();

  const circumference = 2 * Math.PI * 92; // r=92 em

  return (
    <section
      ref={hero}
      className={`ss ss-${state}${known ? " ss-known" : ""}${noCanvas ? " ss-nocanvas" : ""}${reduced ? " ss-reduced" : ""}${demo ? " ss-demo-on" : ""}`}
      style={{ "--p": "0", "--spring-in": caItemIn.easing } as CSSProperties}
      aria-labelledby="ss-heading"
    >
      {demo && (
        <div className="ss-demo-badge" title={t("app.demo")}>
          {t("app.demo")}
        </div>
      )}
      <div className="ss-stage">
        <div className="ss-slate-box" aria-hidden="true">
          <canvas ref={canvas} className="ss-slate" />
          {/* Repli sans canvas 2D : image radiale simulant l'ardoise + craie CSS. */}
          <div className="ss-slate-fallback" />
          <svg className="ss-ring" viewBox="0 0 200 200" aria-hidden="true">
            <circle className="ss-ring-track" cx="100" cy="100" r="92" />
            <circle
              className="ss-ring-arc"
              cx="100"
              cy="100"
              r="92"
              style={{ strokeDasharray: circumference, strokeDashoffset: `calc(${circumference} * (1 - var(--p)))` }}
            />
          </svg>
          <span className="ss-orbit" />
        </div>

        <div className="ss-caption" key={state}>
          <h1 id="ss-heading">{heading}</h1>
          <p ref={liveText} className="ss-sub">
            {text}
          </p>
          {state === "scanning" && known && (
            <span ref={labelPct} className="ss-pct" aria-label={t("ss.progress")}>
              0 %
            </span>
          )}
          {state === "done" && !emptyDone && (
            <span ref={bytesEl} className="ss-bytes">
              {formatBytes(totalBytes, locale)}
            </span>
          )}
          {state === "cleaned" && outcome && (
            <span className="ss-bytes">{formatBytes(outcome.bytes, locale)}</span>
          )}
        </div>

        {actionBar}

        {/* Barre de progression accessible (indéterminée tant que connu === false). */}
        {state === "scanning" && (
          <progress
            className="ss-progress-a11y"
            max={1}
            aria-label={known ? t("ss.progress") : t("ss.indeterminate")}
            {...(known ? { value: Math.min(0.99, feed.follower.real) } : {})}
          />
        )}
      </div>
    </section>
  );
}
