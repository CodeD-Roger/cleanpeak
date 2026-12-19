// Performance (module modèle §4) — Vague 3 fidélité modèle.
//
// Important :
//   - modèle FUSIONNE Optimization + Maintenance + LoginItems en un seul module Performance
//     (spec `ui-specs-v5-complet.md §4.1`). On livre UN SEUL module à trois catégories
//     affichées comme cartes dans l'intro (`intro_category_maintenance_tasks`,
//     `intro_category_login_items`, `intro_category_background_items`).
//   - Vue intro : hero + trois cartes catégories + sous-titre `intro_subtitle` (§4.4)
//     + CTA « Analyser ». Hors scope Vague 3 pour le HEIF `Performance_Intro.heif` : halo +
//     anneau font office de hero (même parti pris que ProtectionView / SmartCareView).
//   - Vue progression : arc circulaire 280×280 déterminé (§4.5 : « indicateur circulaire
//     déterminé, court »), 389 ms EaseInEaseOut par événement (CMProgressIndicator).
//   - Vue résultats : header §4.6 (`scan_results_header_title`) + CTA
//     « Voir toutes les tâches » (`scan_results_open_data_manager_button`) OU bandeau
//     zéro-state (« Aucune tâche recommandée. Votre PC est en pleine forme. »). Aucune
//     tuile « Exécuter » n'est générée en alpha : règle projet « aucune donnée fictive
//     présentée comme réelle ».
//   - Spec §4.7 : les login / background items se togglent SANS SUPPRESSION ; les tâches
//     d'entretien ont un état `pending/running/done/error`. En alpha, aucun pilote toggle
//     n'existe → toggles désactivés par construction (on n'en affiche pas).
//   - Pas de verdict simulé SANS vrai scan : si aucun pilote n'est câblé (`driver` prop
//     absent), l'intro affiche un message d'indisponibilité et le CTA principal est
//     DÉSACTIVÉ. Règle projet « bouton actif = fonction réelle ».
//   - Repli « Gérer les éléments d'ouverture dans Windows » : action RÉELLE via
//     `api.openPanel("startup_apps")` — seule capacité équivalente aux « login items »
//     côté Windows. Visible dans l'intro, sous le CTA principal, quand les panneaux sont
//     disponibles et qu'on n'est pas en démo. Désactivée autrement avec explication.
//
// Branchement : ce composant accepte un `driver?: ScanDriver` injecté (ex. futur
// `api.scanPerformance`). Sans pilote, il reste en mode « preview » : vue intro visible,
// analyse non lancée. L'agent de branchement importera `PerformanceView` et pourra passer
// un pilote quand le backend arrivera.

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ScanFeed, curves, strictScanFraction, useFrame, useReducedMotion } from "../../motion-engine";
import { api } from "../../bridge/api";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { formatNumber } from "../../lib/format";
import { HERO_DIAMETER, paintHero } from "../../smart-care/hero";
import { HeroImage, type HeroState } from "../../components/HeroImage";
import { CtaGlow } from "../../components/CtaGlow";
import {
  createPerformanceController,
  type PerformanceController,
  type PerformanceState,
  type ScanDriver,
} from "./controller";
import "./performance.css";

/** Arc = `CABasicAnimation("strokeEnd")` 0,389 s EaseInEaseOut (timing-analysis.md §3). */
const STROKE_END_MS = 389;

/** Accent or Performance modèle (sondage pixel dominant, cf. `src/modules/accents.ts`). */
const PERFORMANCE_ACCENT = "#fccc6c";

/** Ramène les 6 états Performance à l'un des 3 états visuels du hero modèle. */
function toHeroState(s: PerformanceState): HeroState {
  if (s === "scanning") return "scanning";
  if (s === "results") return "results";
  // intro / cancelled / error / unavailable : illustration d'intro (état calme).
  return "intro";
}

export interface PerformanceViewProps {
  /** Pilote d'analyse réel. Absent → CTA désactivé et message d'indisponibilité. */
  driver?: ScanDriver | null;
  className?: string;
}

interface CategoryCard {
  id: "maintenance" | "login" | "background";
  titleKey: string;
  fallback: string;
  glyph: string;
}

const CATEGORIES: CategoryCard[] = [
  // Strings modèle (spec §4.4) : `intro_category_maintenance_tasks`,
  // `intro_category_login_items`, `intro_category_background_items`.
  // Les clés i18n à créer sont listées dans le rapport (fallbacks inline ici).
  { id: "maintenance", titleKey: "pf.cat.maintenance", fallback: "Tâches d'entretien", glyph: "⚙" },
  { id: "login", titleKey: "pf.cat.login", fallback: "Éléments d'ouverture", glyph: "↗" },
  { id: "background", titleKey: "pf.cat.background", fallback: "Éléments d'arrière-plan", glyph: "◐" },
];

export function PerformanceView(props: PerformanceViewProps = {}) {
  const { driver = null, className } = props;
  const { t, locale } = useI18n();
  const { info, demo, scan } = useStore();
  const reduced = useReducedMotion();

  const feed = useMemo(() => {
    const f = new ScanFeed();
    f.fraction = (ev) => strictScanFraction(ev) ?? 0;
    // Chaque palier est rejoint en 389 ms EaseInEaseOut depuis la valeur affichée.
    f.follower.setTween({ durationMs: STROKE_END_MS, easing: curves.inOut });
    return f;
  }, []);

  const [state, setState] = useState<PerformanceState>("intro");
  const [known, setKnown] = useState(false);
  const [panelError, setPanelError] = useState<unknown>(null);
  const controller = useRef<PerformanceController | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engineDown = info.engine_error;

  useEffect(() => {
    const c = createPerformanceController({
      feed,
      driver,
      onState: (s) => {
        setState(s);
        setKnown(false);
      },
    });
    controller.current = c;
    return () => {
      c.dispose();
      controller.current = null;
    };
  }, [feed, driver]);

  // Peinture canvas : horloge seulement en « scanning » (règle projet, pas de rAF au repos).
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
        accent: PERFORMANCE_ACCENT,
        accentSoft: `color-mix(in srgb, ${PERFORMANCE_ACCENT} 14%, transparent)`,
        text: styles.getPropertyValue("--text").trim() || "#e8edf5",
        textMuted: styles.getPropertyValue("--text-muted").trim() || "#9aa6ba",
      },
      HERO_DIAMETER,
    );
  }, state === "scanning");

  // Peinture intro / results / unavailable / cancelled / error : une fois (pas d'horloge).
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
        accent: PERFORMANCE_ACCENT,
        accentSoft: `color-mix(in srgb, ${PERFORMANCE_ACCENT} 14%, transparent)`,
        text: styles.getPropertyValue("--text").trim() || "#e8edf5",
        textMuted: styles.getPropertyValue("--text-muted").trim() || "#9aa6ba",
      },
      HERO_DIAMETER,
    );
  }, [state]);

  // Compteurs pour le sous-titre « scanning ».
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

  // Textes — clés `pf.*` à créer côté i18n (listées dans le rapport final). Fallback explicite
  // en français pour que l'alpha reste lisible si l'orchestrateur n'a pas encore ajouté les clés
  // (le helper `t` renvoie la clé elle-même si elle est absente du dictionnaire).
  const text = (key: string, fallback: string, vars?: Record<string, string | number>) => {
    const v = t(key, vars);
    return v === key ? fallback : v;
  };

  let heading = text("pf.welcome", "Performances");
  // Spec §4.4 : `intro_subtitle`, saut de ligne conservé (modèle l'affiche explicitement).
  let subtitle = text(
    "pf.intro",
    "Exécutez les tâches d'entretien recommandées pour optimiser\nles performances de votre PC.",
  );
  let cta = text("pf.analyse", "Analyser");
  const unavailableMsg = text(
    "pf.unavailable",
    "Analyse Performances non disponible en alpha, backend en cours.",
  );

  if (engineDown) {
    heading = text("pf.engineDown", "Moteur indisponible");
    subtitle = text("pf.engineDownText", "Le moteur d'analyse est indisponible : {message}", {
      message: engineDown,
    });
    cta = "";
  } else if (state === "scanning") {
    heading = text("pf.scanning", "Analyse en cours…");
    subtitle = feed.last
      ? text("pf.live", "{seen} éléments inspectés, {found} à examiner.", {
          seen: formatNumber(totals.seen, locale),
          found: formatNumber(totals.found, locale),
        })
      : text("pf.starting", "Préparation de l'analyse…");
    cta = "";
  } else if (state === "results") {
    // Spec §4.6 header : `scan_results_header_title`.
    heading = text(
      "pf.resultsTitle",
      "Suivez nos recommandations\nou exécutez manuellement des tâches d'optimisation des performances.",
    );
    // Aucun backend d'exécution de tâches → zero-state uniquement (spec §4.6).
    subtitle = text("pf.zeroTasksNote", "Aucune tâche recommandée.\nVotre PC est en pleine forme.");
    // CTA §4.6 : `scan_results_open_data_manager_button`. Désactivé en alpha (pas de Data Manager).
    cta = text("pf.openAllTasks", "Voir toutes les tâches");
  } else if (state === "cancelled") {
    heading = text("pf.cancelled", "Analyse arrêtée");
    subtitle = text("pf.cancelledText", "Vous avez interrompu l'analyse Performances.");
    cta = text("pf.retry", "Réessayer");
  } else if (state === "error") {
    heading = text("pf.error", "Analyse en échec");
    subtitle = controller.current?.busy
      ? text("pf.busy", "Une autre analyse est déjà en cours.")
      : text("pf.errorText", "L'analyse Performances a échoué : {message}", {
          message: scan.error instanceof Error ? scan.error.message : String(scan.error ?? ""),
        });
    cta = text("pf.retry", "Réessayer");
  } else if (state === "unavailable") {
    heading = text("pf.unavailableTitle", "Analyse non disponible");
    subtitle = unavailableMsg;
    cta = text("pf.back", "Retour");
  }

  // CTA désactivé quand on n'a pas de pilote ET qu'on est à l'intro : règle projet.
  // En résultats, le CTA « Voir toutes les tâches » est désactivé en alpha (pas de Data Manager
  // côté bridge — on ne simule pas).
  const ctaDisabled =
    !!engineDown ||
    (state === "intro" && !driver) ||
    state === "results";

  const onPrimary = () => {
    const c = controller.current;
    if (!c || engineDown) return;
    if (state === "results") {
      // Désactivé en alpha, pas d'action.
      return;
    }
    if (state === "unavailable") {
      c.reset();
      return;
    }
    void c.run();
  };

  // Fonction RÉELLE : ouvre le panneau Démarrage de Windows (`startup_apps`) — c'est la
  // seule capacité équivalente aux `login_items` modèle exposée par le bridge actuel.
  const panelsAvailable = !!info.capabilities.panels && !demo && !engineDown;
  const onOpenLoginItems = () => {
    if (!panelsAvailable) return;
    setPanelError(null);
    api.openPanel("startup_apps").catch(setPanelError);
  };

  const percent = state === "scanning"
    ? known
      ? `${Math.floor(Math.min(0.99, feed.display) * 100)} %`
      : "—"
    : state === "results"
      ? "100 %"
      : "";

  const subLabel = state === "scanning"
    ? feed.last?.current ?? feed.last?.rule_id ?? ""
    : "";

  const rootStyle = { "--pf-accent": PERFORMANCE_ACCENT } as CSSProperties;

  return (
    <section
      className={["pf", `pf-${state}`, className].filter(Boolean).join(" ")}
      aria-labelledby="pf-heading"
      style={rootStyle}
    >
      <div className="pf-bg" aria-hidden="true" />
      <div className="pf-stage">
        <div className="pf-caption" key={state}>
          <h1 id="pf-heading">{heading}</h1>
          <p>{subtitle}</p>
          {state === "intro" && (
            <p className="pf-preview-note" role="note">
              {text(
                "pf.previewNote",
                "Aperçu · aucun fichier ni réglage n'est modifié sur cet ordinateur.",
              )}
            </p>
          )}
        </div>
        <p className="pf-sr" aria-live="polite">{state === "intro" ? "" : heading}</p>

        <div className="pf-ring">
          <HeroImage module="performance" state={toHeroState(state)} size={HERO_DIAMETER} />
          <canvas ref={canvas} className="pf-canvas" aria-hidden="true" />
          <div className="pf-center">
            {percent && <span className="pf-percent">{percent}</span>}
            {subLabel && <span className="pf-sublabel">{subLabel}</span>}
          </div>
        </div>

        <div className="pf-actions">
          {state === "scanning" ? (
            <button
              type="button"
              className="pf-cta pf-cta-secondary"
              onClick={() => controller.current?.reset()}
            >
              {text("pf.stop", "Arrêter")}
            </button>
          ) : (
            cta && (
              <CtaGlow active={state === "intro"}>
                <button
                  type="button"
                  className="pf-cta"
                  onClick={onPrimary}
                  disabled={ctaDisabled}
                  aria-busy={false}
                  title={
                    ctaDisabled && !engineDown
                      ? state === "results"
                        ? text(
                            "pf.openAllTasksDisabled",
                            "Gestionnaire de tâches non disponible en alpha (backend en cours).",
                          )
                        : unavailableMsg
                      : undefined
                  }
                >
                  {cta}
                </button>
              </CtaGlow>
            )
          )}
          {/* Action RÉELLE en repli : ouvrir le panneau Démarrage Windows depuis l'intro.
              Seule capacité équivalente aux `login_items` modèle côté bridge. */}
          {state === "intro" && (
            <button
              type="button"
              className="pf-cta pf-cta-secondary"
              onClick={onOpenLoginItems}
              disabled={!panelsAvailable}
              title={
                !panelsAvailable
                  ? text(
                      "pf.openLoginItemsDisabled",
                      "Ouverture du panneau système indisponible dans ce contexte.",
                    )
                  : undefined
              }
            >
              {text("pf.openLoginItems", "Gérer les éléments d'ouverture dans Windows")}
            </button>
          )}
        </div>

        {panelError ? (
          <p className="pf-sr" role="alert">
            {panelError instanceof Error ? panelError.message : String(panelError)}
          </p>
        ) : null}

        {state === "intro" && (
          <div className="pf-cards" role="list">
            {CATEGORIES.map((cat, i) => (
              <article
                key={cat.id}
                className="pf-card"
                role="listitem"
                style={{ "--pf-i": String(i) } as CSSProperties}
              >
                <div className="pf-card-icon" aria-hidden="true">{cat.glyph}</div>
                <div className="pf-card-body">
                  <span className="pf-card-title">{text(cat.titleKey, cat.fallback)}</span>
                  <span className="pf-card-sub">
                    {text(`${cat.titleKey}.sub`, categorySub(cat.id))}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}

        {state === "results" && (
          <div className="pf-results">
            <div className="pf-nothing">
              {text(
                "pf.zeroTasksDetail",
                "Aucune tâche recommandée n'a été calculée. L'exécution manuelle des tâches sera disponible dans une prochaine version.",
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/** Sous-titres par défaut des 3 catégories intro (fallback si i18n absente). */
function categorySub(id: CategoryCard["id"]): string {
  switch (id) {
    case "maintenance":
      return "Vidage DNS, réparation des permissions, purge de la mémoire vive.";
    case "login":
      return "Applications lancées à l'ouverture de session (sans suppression).";
    case "background":
      return "Services et agents en arrière-plan (sans suppression).";
  }
}
