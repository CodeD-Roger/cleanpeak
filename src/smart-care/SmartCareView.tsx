// Smart Care — hero CMM 5 (équivalent du Smart Scan de CMM X). Trois vues : intro, scanning,
// results. Implémentation Vague 2 fidélité CMM 5.
//
// Important :
//   - Les 10 modules CMM 5 sont fusionnés (ex. SystemJunk+MailAttachments+TrashBins = Cleanup) ;
//     Smart Care AGRÈGE Junk Cleanup, Applications, Performance, Protection (spec §1.7).
//   - Vue intro CMM 5 : hero HEIF `SmartCare_Intro.heif` (bascule hiver via `ScheduledContent`),
//     CTA `ubiquitous_button_scan` = « Analyser ». Hors scope Vague 2 pour le HEIF binaire :
//     on affiche un halo + anneau en attendant.
//   - Vue progression : arc circulaire 280×280 déterminé, 389 ms EaseInEaseOut par événement
//     (CMProgressIndicator, confirmé statique + dynamique §1.8). Sous-titre dynamique = texte
//     scan_progress_* du module courant (visible via `feed.last.rule_id`).
//   - Vue résultats : cartes par sous-module (SmartCare tiles §1.6). CTA pied « Exécuter »
//     (`ubiquitous_button_run`). Règle projet « bouton actif = fonction réelle » → chaque tuile
//     a un bouton « Examiner » qui navigue vers le module ciblé, pas de « Nettoyer » simulé.
//
// Branchement : ce composant utilise `useStore().startScan()` et `go()` du store existant.
// L'agent C importera ce composant depuis `App.tsx`. i18n : préférence aux clés `ss.*`
// existantes (Smart Care remplace Smart Scan côté hero), et clés `sc.*` nouvelles listées
// dans le rapport final (à ajouter par l'agent C dans fr.ts/en.ts).

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ScanFeed, curves, strictScanFraction, useFrame, useReducedMotion } from "../motion-engine";
import type { ScanReport } from "../bridge/types";
import { useStore } from "../app/store";
import { useI18n, type T } from "../i18n";
import { formatBytes, formatNumber } from "../lib/format";
import { createCareController, type CareController, type CareState } from "./controller";
import { HERO_DIAMETER, paintHero } from "./hero";
import { HeroImage, type HeroState } from "../components/HeroImage";
import { CtaGlow } from "../components/CtaGlow";
import { ModuleIntro } from "../cmm5/ModuleIntro";
import { useChrome } from "../cmm5/chrome";
import "./smart-care.css";

/** Arc = `CABasicAnimation("strokeEnd")` de CMProgressIndicator, 0,389 s EaseInEaseOut. */
const STROKE_END_MS = 389;

/** Ramène les 5 états Smart Care à l'un des 3 états visuels du hero CMM 5. */
function toHeroState(s: CareState): HeroState {
  if (s === "scanning") return "scanning";
  if (s === "results") return "results";
  // intro / cancelled / error : illustration d'intro (état calme).
  return "intro";
}

interface CareTile {
  id: string;
  title: string;
  verdict: string;
  /** Route à ouvrir au clic « Examiner ». Garantit la règle « bouton actif = fonction réelle ». */
  route: "cleanup" | "apps" | "security" | "optimization" | "storage";
}

/**
 * Catégories agrégées par Smart Care — mapping sous-module → route réelle du shell. Chiffres tirés
 * du RAPPORT FINAL (complet), pas des événements de progression (limités à un toutes les 100 ms :
 * le dernier d'une règle peut manquer — audit Codex E2, 2026-12-18).
 */
function buildTiles(report: ScanReport | null, t: T, locale: "fr" | "en"): CareTile[] {
  const tiles: CareTile[] = [];
  if (!report) return tiles;
  const totalCandidates = report.candidates.length;
  const cleanBytes = report.candidates.reduce((n, c) => n + c.size, 0);
  if (totalCandidates > 0) {
    tiles.push({
      id: "cleanup",
      title: t("sc.card.cleanup.title"),
      verdict: t("sc.card.cleanup.verdict", {
        count: formatNumber(totalCandidates, locale),
        size: formatBytes(cleanBytes, locale),
      }),
      route: "cleanup",
    });
  }
  // Catégories CMM 5 agrégées (visibles dans la vidéo 03 §1) : Applications / Performance /
  // Protection. Sans backend dédié on les n'affiche que s'il y a de la matière : ici, rien de
  // réel à montrer en alpha → tuile « placeholder » désactivée explicitement. Aucune donnée
  // simulée présentée comme réelle (règle projet).
  return tiles;
}

export interface SmartCareViewProps {
  /** Classe optionnelle appliquée au conteneur racine (pour tests, intégration). */
  className?: string;
}

export function SmartCareView(_props: SmartCareViewProps = {}) {
  const { t, locale } = useI18n();
  const { startScan, cancelScan, go, info, demo, scan } = useStore();
  const reduced = useReducedMotion();

  const feed = useMemo(() => {
    const f = new ScanFeed();
    f.fraction = (ev) => strictScanFraction(ev) ?? 0;
    // Chaque palier réel est rejoint en 389 ms EaseInEaseOut depuis la valeur affichée.
    f.follower.setTween({ durationMs: STROKE_END_MS, easing: curves.inOut });
    return f;
  }, []);

  const [state, setState] = useState<CareState>("intro");
  const [known, setKnown] = useState(false);
  const controller = useRef<CareController | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engineDown = info.engine_error;
  useChrome({ rail: false, bg: state === "intro" ? "intro" : "results" });

  useEffect(() => {
    const c = createCareController({
      feed,
      onState: (s) => {
        setState(s);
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

  // Reprise d'une analyse déjà en cours (vue quittée puis rouverte).
  const resumeRunning = scan.status === "running" && state === "intro";
  useEffect(() => {
    if (resumeRunning) void controller.current?.run();
  }, [resumeRunning]);

  // Peinture canvas : UNE SEULE lecture par image, valeur lissée (feed.display). L'horloge ne
  // tourne qu'en « scanning » (pas de rAF au repos : règle projet).
  useFrame((_dt, now) => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const reliable = !!feed.last && strictScanFraction(feed.last) !== null;
    if (reliable && !known) setKnown(true);
    const styles = getComputedStyle(c.parentElement ?? c);
    paintHero(
      ctx,
      {
        progress: feed.display,
        tMs: now,
        indeterminate: !reliable,
        reduced,
        accent: styles.getPropertyValue("--accent").trim() || "#2dd4bf",
        accentSoft: styles.getPropertyValue("--accent-soft").trim() || "rgba(45,212,191,0.12)",
        text: styles.getPropertyValue("--text").trim() || "#e8edf5",
        textMuted: styles.getPropertyValue("--text-muted").trim() || "#9aa6ba",
      },
      HERO_DIAMETER,
    );
  }, state === "scanning");

  // Peinture intro / results : une fois (pas d'horloge).
  useEffect(() => {
    if (state === "scanning") return;
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const styles = getComputedStyle(c.parentElement ?? c);
    paintHero(
      ctx,
      {
        progress: state === "results" ? 1 : 0,
        tMs: 0,
        indeterminate: false,
        reduced: true,
        accent: styles.getPropertyValue("--accent").trim() || "#2dd4bf",
        accentSoft: styles.getPropertyValue("--accent-soft").trim() || "rgba(45,212,191,0.12)",
        text: styles.getPropertyValue("--text").trim() || "#e8edf5",
        textMuted: styles.getPropertyValue("--text-muted").trim() || "#9aa6ba",
      },
      HERO_DIAMETER,
    );
  }, [state]);

  // Textes (mêmes clés que le shell existant quand elles existent ; sc.* à créer par l'agent C).
  const totals = useMemo(() => {
    let seen = 0;
    let found = 0;
    for (const r of Object.values(feed.results)) {
      seen += r.files;
      found += r.candidates;
    }
    return { seen, found };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed, scan.progress]);

  let heading = t("ss.welcome");
  let text = t("ss.intro");
  let cta = t("ss.analyse");
  if (engineDown) {
    heading = t("ss.unavailable");
    text = t("ss.unavailableText", { message: engineDown });
    cta = "";
  } else if (state === "scanning") {
    heading = t("ss.scanning");
    text = demo
      ? t("ss.demoLive")
      : feed.last
        ? t("ss.live", { seen: formatNumber(totals.seen, locale), found: formatNumber(totals.found, locale) })
        : t("ss.starting");
    cta = "";
  } else if (state === "results") {
    heading = t("sc.resultsTitle");
    text = t("sc.resultsText");
    cta = t("sc.startOver");
  } else if (state === "cancelled") {
    heading = t("ss.cancelled");
    text = t("ss.cancelledText");
    cta = t("ss.retry");
  } else if (state === "error") {
    heading = t("ss.error");
    text = controller.current?.busy
      ? t("ss.busy")
      : t("ss.errorText", { message: scan.error instanceof Error ? scan.error.message : String(scan.error ?? "") });
    cta = t("ss.retry");
  }

  const onPrimary = () => {
    const c = controller.current;
    if (!c || engineDown) return;
    if (state === "results") c.reset();
    else void c.run();
  };

  const percent = state === "scanning"
    ? known
      ? `${Math.floor(Math.min(0.99, feed.display) * 100)} %`
      : "—"
    : state === "results"
      ? "100 %"
      : "";

  // Sous-titre dynamique sous l'anneau : règle courante CMM 5 (spec §1.5 ; les strings
  // scan_progress_* appartiennent au module courant — ici on affiche juste le rule_id lisible).
  const subLabel = state === "scanning"
    ? feed.last?.current ?? feed.last?.rule_id ?? ""
    : "";

  const tiles = state === "results" ? buildTiles(scan.report, t, locale) : [];

  // Accueil : gabarit CMM 5 commun (kit presse `cmm.smartCare.intro.jpg`), bouton réel.
  if (state === "intro" && !engineDown) {
    return (
      <ModuleIntro
        module="smart-care"
        signature
        demo={demo ? t("app.demo") : null}
        button={{ label: t("cm.btn.scan"), onClick: onPrimary }}
      />
    );
  }

  return (
    <section className={`sc sc-${state}`} aria-labelledby="sc-heading">
      <div className="sc-bg" aria-hidden="true" />
      {demo && <div className="sc-demo" title={t("app.demo")}>{t("app.demo")}</div>}
      <div className="sc-stage">
        <div className="sc-caption" key={state}>
          <h1 id="sc-heading">{heading}</h1>
          <p>{text}</p>
        </div>
        <p className="sc-sr" aria-live="polite">{state === "intro" ? "" : heading}</p>
        <div className="sc-ring">
          <HeroImage module="smart-care" state={toHeroState(state)} size={HERO_DIAMETER} />
          <canvas ref={canvas} className="sc-canvas" aria-hidden="true" />
          <div className="sc-center">
            {percent && <span className="sc-percent">{percent}</span>}
            {subLabel && <span className="sc-sublabel">{subLabel}</span>}
          </div>
        </div>
        <div className="sc-actions">
          {state === "scanning" ? (
            <button type="button" className="sc-cta sc-cta-secondary" onClick={cancelScan}>
              {t("ss.stop")}
            </button>
          ) : (
            cta && (
              <CtaGlow active={state === "intro"}>
                <button
                  type="button"
                  className="sc-cta"
                  onClick={onPrimary}
                  disabled={!!engineDown}
                  aria-busy={false}
                >
                  {cta}
                </button>
              </CtaGlow>
            )
          )}
          {state === "results" && (
            <button
              type="button"
              className="sc-cta sc-cta-secondary"
              onClick={() => go("cleanup")}
            >
              {t("sc.openCleanup")}
            </button>
          )}
        </div>
        {state === "results" && (
          <div className="sc-tiles" role="list">
            {tiles.length === 0 ? (
              <div className="sc-nothing">{t("sc.nothingFound")}</div>
            ) : (
              tiles.map((tile, i) => (
                <article
                  key={tile.id}
                  className="sc-tile"
                  role="listitem"
                  style={{ "--sc-tile-i": String(i) } as CSSProperties}
                >
                  <div className="sc-tile-icon" aria-hidden="true">●</div>
                  <div className="sc-tile-body">
                    <span className="sc-tile-title">{tile.title}</span>
                    <span className="sc-tile-verdict">{tile.verdict}</span>
                  </div>
                  <button
                    type="button"
                    className="sc-tile-action"
                    onClick={() => go(tile.route)}
                  >
                    {t("sc.review")}
                  </button>
                </article>
              ))
            )}
          </div>
        )}
      </div>
    </section>
  );
}
