// Applications (module modèle §5) — Vague 3 fidélité modèle.
//
// Important :
//   - modèle FUSIONNE Uninstaller + Updater + Leftovers dans un seul module Applications
//     (spec `ui-specs-v5-complet.md §5`, classes `ApplicationsRootNode` +
//     `UpdaterTilesMapper` + `LeftoversTilesMapper` + `SystemUpdater`). On livre UN SEUL
//     module à trois catégories affichées comme cartes dans l'intro — mise en page modèle
//     (`intro_category_app_uninstaller`, `intro_category_app_updater`,
//     `intro_category_file_leftovers`).
//   - Vue intro : hero + trois cartes catégories + CTA « Analyser ». Hors scope Vague 3
//     pour le HEIF `Applications_Intro.heif` : halo + anneau font office de hero (même
//     parti pris que SmartCareView et ProtectionView).
//   - Vue progression : arc circulaire 280×280 déterminé, phase courte (inventaire fichiers
//     système, spec §5.5). 389 ms EaseInEaseOut par événement (CMProgressIndicator).
//     modèle enchaîne 3 passes (uninstaller / updater / leftovers), visibles via
//     `rule_count=3` / `rule_index` du pilote.
//   - Vue résultats : zéro-state (strings §5.6) avec ton humoristique « Il peut être
//     judicieux d'installer des logiciels. ». Aucune tuile d'application simulée : règle
//     projet « aucune donnée fictive présentée comme réelle ». Le CTA « Gérer mes
//     applications » est DÉSACTIVÉ en alpha (pas de gestionnaire inventorié).
//   - Pas de verdict simulé SANS vrai scan : si aucun pilote n'est câblé (`driver` prop
//     absent), l'intro affiche un message d'indisponibilité et le CTA est DÉSACTIVÉ.
//     Règle projet « bouton actif = fonction réelle » — mention « Aperçu · aucune
//     application n'est modifiée ni désinstallée » visible sous le CTA.
//
// Branchement : ce composant accepte un `driver?: ScanDriver` injecté (ex. futur
// `api.scanApplications`). Sans pilote, il reste en mode « preview » : vue intro visible,
// analyse non lancée.

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ScanFeed, curves, strictScanFraction, useFrame, useReducedMotion } from "../../motion-engine";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { formatNumber } from "../../lib/format";
import { HERO_DIAMETER, paintHero } from "../../smart-care/hero";
import { HeroImage, type HeroState } from "../../components/HeroImage";
import { CtaGlow } from "../../components/CtaGlow";
import {
  createApplicationsController,
  type ApplicationsController,
  type ApplicationsState,
  type ScanDriver,
} from "./controller";
import "./applications.css";

/** Arc = `CABasicAnimation("strokeEnd")` 0,389 s EaseInEaseOut (timing-analysis.md §3). */
const STROKE_END_MS = 389;

/** Accent bleu Applications modèle (sondage pixel dominant, cf. `src/modules/accents.ts`). */
const APPLICATIONS_ACCENT = "#6cb4fc";

/** Ramène les 4 états Applications à l'un des 3 états visuels du hero modèle. */
function toHeroState(s: ApplicationsState): HeroState {
  if (s === "scanning") return "scanning";
  if (s === "results") return "results";
  // intro / unavailable : illustration d'intro (état calme).
  return "intro";
}

export interface ApplicationsViewProps {
  /** Pilote d'analyse réel. Absent → CTA désactivé et message d'indisponibilité. */
  driver?: ScanDriver | null;
  className?: string;
}

interface CategoryCard {
  id: "uninstaller" | "updater" | "leftovers";
  titleKey: string;
  fallback: string;
  glyph: string;
}

const CATEGORIES: CategoryCard[] = [
  // Strings modèle (spec §5.4) : `intro_category_app_uninstaller`, `intro_category_app_updater`,
  // `intro_category_file_leftovers`. Les clés i18n à créer sont listées dans le rapport.
  { id: "uninstaller", titleKey: "ac.cat.uninstaller", fallback: "Désinstallateur d'applications", glyph: "⌫" },
  { id: "updater", titleKey: "ac.cat.updater", fallback: "Mise à jour des applications", glyph: "↻" },
  { id: "leftovers", titleKey: "ac.cat.leftovers", fallback: "Résidus de fichiers", glyph: "◇" },
];

export function ApplicationsView(props: ApplicationsViewProps = {}) {
  const { driver = null, className } = props;
  const { t, locale } = useI18n();
  const { info, scan } = useStore();
  const reduced = useReducedMotion();

  const feed = useMemo(() => {
    const f = new ScanFeed();
    f.fraction = (ev) => strictScanFraction(ev) ?? 0;
    // Chaque palier est rejoint en 389 ms EaseInEaseOut depuis la valeur affichée.
    f.follower.setTween({ durationMs: STROKE_END_MS, easing: curves.inOut });
    return f;
  }, []);

  const [state, setState] = useState<ApplicationsState>("intro");
  const [known, setKnown] = useState(false);
  const controller = useRef<ApplicationsController | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engineDown = info.engine_error;

  useEffect(() => {
    const c = createApplicationsController({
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
        accent: APPLICATIONS_ACCENT,
        accentSoft: `color-mix(in srgb, ${APPLICATIONS_ACCENT} 14%, transparent)`,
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
        accent: APPLICATIONS_ACCENT,
        accentSoft: `color-mix(in srgb, ${APPLICATIONS_ACCENT} 14%, transparent)`,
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

  // Textes — clés `ac.*` à créer côté i18n (listées dans le rapport final). Fallback explicite
  // en français pour que l'alpha reste lisible si l'orchestrateur n'a pas encore ajouté les clés
  // (le helper `t` renvoie la clé elle-même si elle est absente du dictionnaire).
  const text = (key: string, fallback: string, vars?: Record<string, string | number>) => {
    const v = t(key, vars);
    return v === key ? fallback : v;
  };

  let heading = text("ac.welcome", "Applications");
  let subtitle = text(
    "ac.intro",
    "Prenez le contrôle de vos applications : désinstallez-les, mettez-les à jour et supprimez les résidus d'applications précédemment désinstallées.",
  );
  let cta = text("ac.analyse", "Analyser");
  const unavailableMsg = text(
    "ac.unavailable",
    "Inventaire d'applications non disponible en alpha, backend en cours.",
  );

  if (engineDown) {
    heading = text("ac.engineDown", "Moteur indisponible");
    subtitle = text("ac.engineDownText", "Le moteur d'analyse est indisponible : {message}", {
      message: engineDown,
    });
    cta = "";
  } else if (state === "scanning") {
    heading = text("ac.scanning", "Inventaire des applications…");
    subtitle = feed.last
      ? text("ac.live", "{seen} éléments inspectés, {found} à examiner.", {
          seen: formatNumber(totals.seen, locale),
          found: formatNumber(totals.found, locale),
        })
      : text("ac.starting", "Préparation de l'analyse…");
    cta = "";
  } else if (state === "results") {
    // modèle §5.6 zéro-state. Ton humoristique conservé.
    heading = text("ac.zeroTitle", "Aucune application détectée sur ce Mac.");
    subtitle = text(
      "ac.zeroText",
      "Il peut être judicieux d'installer des logiciels.",
    );
    cta = text("ac.manage", "Gérer mes applications");
  } else if (state === "cancelled") {
    heading = text("ac.cancelled", "Analyse arrêtée");
    subtitle = text("ac.cancelledText", "Vous avez interrompu l'inventaire des applications.");
    cta = text("ac.retry", "Réessayer");
  } else if (state === "error") {
    heading = text("ac.error", "Analyse en échec");
    subtitle = controller.current?.busy
      ? text("ac.busy", "Une autre analyse est déjà en cours.")
      : text("ac.errorText", "L'inventaire des applications a échoué : {message}", {
          message: scan.error instanceof Error ? scan.error.message : String(scan.error ?? ""),
        });
    cta = text("ac.retry", "Réessayer");
  } else if (state === "unavailable") {
    heading = text("ac.unavailableTitle", "Analyse non disponible");
    subtitle = unavailableMsg;
    cta = text("ac.back", "Retour");
  }

  // CTA désactivé quand on n'a pas de pilote ET qu'on est à l'intro : règle projet.
  // Également désactivé sur l'écran résultats (« Gérer mes applications » n'a pas de
  // gestionnaire inventorié en alpha — règle « bouton actif = fonction réelle »).
  const ctaDisabled =
    !!engineDown ||
    (state === "intro" && !driver) ||
    state === "results";

  const onPrimary = () => {
    const c = controller.current;
    if (!c || engineDown) return;
    if (state === "results") {
      // Désactivé : aucun gestionnaire d'applications n'est câblé en alpha.
      return;
    }
    if (state === "unavailable") {
      c.reset();
      return;
    }
    void c.run();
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

  const rootStyle = { "--ac-accent": APPLICATIONS_ACCENT } as CSSProperties;

  const previewNote = text(
    "ac.previewNote",
    "Aperçu · aucune application n'est modifiée ni désinstallée.",
  );
  const resultsHint = text(
    "ac.manageUnavailable",
    "Le gestionnaire d'applications n'est pas disponible en alpha.",
  );

  return (
    <section
      className={["ac", `ac-${state}`, className].filter(Boolean).join(" ")}
      aria-labelledby="ac-heading"
      style={rootStyle}
    >
      <div className="ac-bg" aria-hidden="true" />
      <div className="ac-stage">
        <div className="ac-caption" key={state}>
          <h1 id="ac-heading">{heading}</h1>
          <p>{subtitle}</p>
        </div>
        <p className="ac-sr" aria-live="polite">{state === "intro" ? "" : heading}</p>

        <div className="ac-ring">
          <HeroImage module="applications" state={toHeroState(state)} size={HERO_DIAMETER} />
          <canvas ref={canvas} className="ac-canvas" aria-hidden="true" />
          <div className="ac-center">
            {percent && <span className="ac-percent">{percent}</span>}
            {subLabel && <span className="ac-sublabel">{subLabel}</span>}
          </div>
        </div>

        <div className="ac-actions">
          {state === "scanning" ? (
            <button
              type="button"
              className="ac-cta ac-cta-secondary"
              onClick={() => controller.current?.reset()}
            >
              {text("ac.stop", "Arrêter")}
            </button>
          ) : (
            cta && (
              <CtaGlow active={state === "intro"}>
                <button
                  type="button"
                  className="ac-cta"
                  onClick={onPrimary}
                  disabled={ctaDisabled}
                  aria-busy={false}
                  title={
                    ctaDisabled
                      ? state === "intro"
                        ? unavailableMsg
                        : state === "results"
                          ? resultsHint
                          : undefined
                      : undefined
                  }
                >
                  {cta}
                </button>
              </CtaGlow>
            )
          )}
        </div>

        {state === "intro" && (
          <p className="ac-preview-note">{previewNote}</p>
        )}

        {state === "intro" && (
          <div className="ac-cards" role="list">
            {CATEGORIES.map((cat, i) => (
              <article
                key={cat.id}
                className="ac-card"
                role="listitem"
                style={{ "--ac-i": String(i) } as CSSProperties}
              >
                <div className="ac-card-icon" aria-hidden="true">{cat.glyph}</div>
                <div className="ac-card-body">
                  <span className="ac-card-title">{text(cat.titleKey, cat.fallback)}</span>
                  <span className="ac-card-sub">
                    {text(`${cat.titleKey}.sub`, categorySub(cat.id))}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}

        {state === "results" && (
          <div className="ac-results">
            <div className="ac-nothing">{resultsHint}</div>
          </div>
        )}
      </div>
    </section>
  );
}

/** Sous-titres par défaut des 3 catégories intro (fallback si i18n absente).
 *  Textes dérivés des strings modèle §5.4 et §5.6 (`tile_uninstall_button`,
 *  `tile_update_button`, `tile_remove_button`) sans inventer de données. */
function categorySub(id: CategoryCard["id"]): string {
  switch (id) {
    case "uninstaller":
      return "Désinstalle proprement une application et ses fichiers.";
    case "updater":
      return "Détecte les mises à jour disponibles (App Store, Setapp, site éditeur).";
    case "leftovers":
      return "Résidus laissés par des applications déjà désinstallées.";
  }
}
