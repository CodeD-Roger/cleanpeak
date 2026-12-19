// Protection (module modèle §3) — Vague 3 fidélité modèle.
//
// Important :
//   - modèle FUSIONNE MalwareRemoval + Privacy dans un seul module Protection (spec
//     `ui-specs-v5-complet.md §3`, nœuds `MalwareNodeMapper` + `PrivacyNodeMapper`
//     + navigateurs + réseau Wi-Fi). On livre UN SEUL module à trois catégories affichées
//     comme cartes dans l'intro — c'est aussi la mise en page modèle (`intro_category_*`).
//   - Vue intro : hero + trois cartes catégories (malware / privacy / permissions) +
//     CTA « Analyser ». Hors scope Vague 3 pour le HEIF `Protection_Intro.heif` : halo +
//     anneau font office de hero (même parti pris que SmartCareView).
//   - Vue progression : arc circulaire 280×280 déterminé, 389 ms EaseInEaseOut par
//     événement (CMProgressIndicator). modèle fait DEUX passes (malware puis privacy),
//     visibles via `rule_count=2` / `rule_index` du pilote.
//   - Vue résultats : bandeau zéro-menace (strings §3.6) + CTA « Gérer les éléments
//     confidentiels ». Aucune tuile de menace simulée : règle projet « aucune donnée
//     fictive présentée comme réelle ».
//   - Pas de verdict simulé « Votre PC est sain » SANS vrai scan : si aucun pilote
//     n'est câblé (`driver` prop absent), l'intro affiche un message d'indisponibilité
//     et le CTA est DÉSACTIVÉ. Règle projet « bouton actif = fonction réelle ».
//
// Branchement : ce composant accepte un `driver?: ScanDriver` injecté (ex. futur
// `api.scanThreats`). Sans pilote, il reste en mode « preview » : vue intro visible,
// analyse non lancée. L'agent C importera `ProtectionView` et pourra passer un pilote
// quand le backend arrivera.

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ScanFeed, curves, strictScanFraction, useFrame, useReducedMotion } from "../../motion-engine";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { formatNumber } from "../../lib/format";
import { HERO_DIAMETER, paintHero } from "../../smart-care/hero";
import { HeroImage, type HeroState } from "../../components/HeroImage";
import { CtaGlow } from "../../components/CtaGlow";
import {
  createProtectionController,
  type ProtectionController,
  type ProtectionState,
  type ScanDriver,
} from "./controller";
import "./protection.css";

/** Arc = `CABasicAnimation("strokeEnd")` 0,389 s EaseInEaseOut (timing-analysis.md §3). */
const STROKE_END_MS = 389;

/** Accent rose Protection modèle (sondage pixel dominant, cf. `src/modules/accents.ts`). */
const PROTECTION_ACCENT = "#fc3c84";

/** Ramène les 5 états Protection à l'un des 3 états visuels du hero modèle. */
function toHeroState(s: ProtectionState): HeroState {
  if (s === "scanning") return "scanning";
  if (s === "results") return "results";
  // intro / cancelled / error / unavailable : illustration d'intro (état calme).
  return "intro";
}

export interface ProtectionViewProps {
  /** Pilote d'analyse réel. Absent → CTA désactivé et message d'indisponibilité. */
  driver?: ScanDriver | null;
  className?: string;
}

interface CategoryCard {
  id: "malware" | "privacy" | "permissions";
  titleKey: string;
  fallback: string;
  glyph: string;
}

const CATEGORIES: CategoryCard[] = [
  // Strings modèle (spec §3.4) : `intro_category_malware_removal`, `intro_category_privacy_check`,
  // `intro_category_application_permissions`. Les clés i18n à créer sont listées dans le rapport.
  { id: "malware", titleKey: "pc.cat.malware", fallback: "Suppression des fichiers malveillants", glyph: "⚠" },
  { id: "privacy", titleKey: "pc.cat.privacy", fallback: "Contrôle de confidentialité", glyph: "◉" },
  { id: "permissions", titleKey: "pc.cat.permissions", fallback: "Autorisations des applications", glyph: "⚙" },
];

export function ProtectionView(props: ProtectionViewProps = {}) {
  const { driver = null, className } = props;
  const { t, locale } = useI18n();
  const { go, info, scan } = useStore();
  const reduced = useReducedMotion();

  const feed = useMemo(() => {
    const f = new ScanFeed();
    f.fraction = (ev) => strictScanFraction(ev) ?? 0;
    // Chaque palier est rejoint en 389 ms EaseInEaseOut depuis la valeur affichée.
    f.follower.setTween({ durationMs: STROKE_END_MS, easing: curves.inOut });
    return f;
  }, []);

  const [state, setState] = useState<ProtectionState>("intro");
  const [known, setKnown] = useState(false);
  const controller = useRef<ProtectionController | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engineDown = info.engine_error;

  useEffect(() => {
    const c = createProtectionController({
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
        accent: PROTECTION_ACCENT,
        accentSoft: `color-mix(in srgb, ${PROTECTION_ACCENT} 14%, transparent)`,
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
        accent: PROTECTION_ACCENT,
        accentSoft: `color-mix(in srgb, ${PROTECTION_ACCENT} 14%, transparent)`,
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

  // Textes — clés `pc.*` à créer côté i18n (listées dans le rapport final). Fallback explicite
  // en français pour que l'alpha reste lisible si l'orchestrateur n'a pas encore ajouté les clés
  // (le helper `t` renvoie la clé elle-même si elle est absente du dictionnaire).
  const text = (key: string, fallback: string, vars?: Record<string, string | number>) => {
    const v = t(key, vars);
    return v === key ? fallback : v;
  };

  let heading = text("pc.welcome", "Protection");
  let subtitle = text(
    "pc.intro",
    "Analysez votre PC pour détecter toutes sortes de menaces et de failles.",
  );
  let cta = text("pc.analyse", "Analyser");
  const unavailableMsg = text(
    "pc.unavailable",
    "Analyse Protection non disponible en alpha, backend en cours.",
  );

  if (engineDown) {
    heading = text("pc.engineDown", "Moteur indisponible");
    subtitle = text("pc.engineDownText", "Le moteur d'analyse est indisponible : {message}", {
      message: engineDown,
    });
    cta = "";
  } else if (state === "scanning") {
    heading = text("pc.scanning", "Analyse en cours…");
    subtitle = feed.last
      ? text("pc.live", "{seen} éléments inspectés, {found} à examiner.", {
          seen: formatNumber(totals.seen, locale),
          found: formatNumber(totals.found, locale),
        })
      : text("pc.starting", "Préparation de l'analyse…");
    cta = "";
  } else if (state === "results") {
    // modèle §3.6 zéro-menace. Pas de tuile de menace fabriquée en alpha.
    heading = text("pc.zeroThreatsTitle", "Votre PC est protégé contre les menaces.");
    subtitle = text(
      "pc.zeroThreatsText",
      "CleanPeak n'a pas détecté d'élément malveillant ni de faille.",
    );
    cta = text("pc.managePrivacy", "Gérer les éléments confidentiels");
  } else if (state === "cancelled") {
    heading = text("pc.cancelled", "Analyse arrêtée");
    subtitle = text("pc.cancelledText", "Vous avez interrompu l'analyse Protection.");
    cta = text("pc.retry", "Réessayer");
  } else if (state === "error") {
    heading = text("pc.error", "Analyse en échec");
    subtitle = controller.current?.busy
      ? text("pc.busy", "Une autre analyse est déjà en cours.")
      : text("pc.errorText", "L'analyse Protection a échoué : {message}", {
          message: scan.error instanceof Error ? scan.error.message : String(scan.error ?? ""),
        });
    cta = text("pc.retry", "Réessayer");
  } else if (state === "unavailable") {
    heading = text("pc.unavailableTitle", "Analyse non disponible");
    subtitle = unavailableMsg;
    cta = text("pc.back", "Retour");
  }

  // CTA désactivé quand on n'a pas de pilote ET qu'on est à l'intro : règle projet.
  const ctaDisabled = !!engineDown || (state === "intro" && !driver);

  const onPrimary = () => {
    const c = controller.current;
    if (!c || engineDown) return;
    if (state === "results") {
      // « Gérer les éléments confidentiels » → ouvre la vue Privacy la plus proche côté
      // app. En attendant un vrai gestionnaire, on redirige vers le module en volume `privacy`.
      go("privacy");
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

  const rootStyle = { "--pc-accent": PROTECTION_ACCENT } as CSSProperties;

  return (
    <section
      className={["pc", `pc-${state}`, className].filter(Boolean).join(" ")}
      aria-labelledby="pc-heading"
      style={rootStyle}
    >
      <div className="pc-bg" aria-hidden="true" />
      <div className="pc-stage">
        <div className="pc-caption" key={state}>
          <h1 id="pc-heading">{heading}</h1>
          <p>{subtitle}</p>
        </div>
        <p className="pc-sr" aria-live="polite">{state === "intro" ? "" : heading}</p>

        <div className="pc-ring">
          <HeroImage module="protection" state={toHeroState(state)} size={HERO_DIAMETER} />
          <canvas ref={canvas} className="pc-canvas" aria-hidden="true" />
          <div className="pc-center">
            {percent && <span className="pc-percent">{percent}</span>}
            {subLabel && <span className="pc-sublabel">{subLabel}</span>}
          </div>
        </div>

        <div className="pc-actions">
          {state === "scanning" ? (
            <button
              type="button"
              className="pc-cta pc-cta-secondary"
              onClick={() => controller.current?.reset()}
            >
              {text("pc.stop", "Arrêter")}
            </button>
          ) : (
            cta && (
              <CtaGlow active={state === "intro"}>
                <button
                  type="button"
                  className="pc-cta"
                  onClick={onPrimary}
                  disabled={ctaDisabled}
                  aria-busy={false}
                  title={ctaDisabled && !engineDown ? unavailableMsg : undefined}
                >
                  {cta}
                </button>
              </CtaGlow>
            )
          )}
        </div>

        {state === "intro" && (
          <div className="pc-cards" role="list">
            {CATEGORIES.map((cat, i) => (
              <article
                key={cat.id}
                className="pc-card"
                role="listitem"
                style={{ "--pc-i": String(i) } as CSSProperties}
              >
                <div className="pc-card-icon" aria-hidden="true">{cat.glyph}</div>
                <div className="pc-card-body">
                  <span className="pc-card-title">{text(cat.titleKey, cat.fallback)}</span>
                  <span className="pc-card-sub">
                    {text(`${cat.titleKey}.sub`, categorySub(cat.id))}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}

        {state === "results" && (
          <div className="pc-results">
            <div className="pc-nothing">
              {text(
                "pc.zeroThreatsNote",
                "Aucune menace détectée. Vous pouvez ajuster vos éléments confidentiels.",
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
    case "malware":
      return "Moonlock : adwares, chevaux de Troie, mineurs clandestins.";
    case "privacy":
      return "Historique, cookies, caches des navigateurs, fichiers récents.";
    case "permissions":
      return "Accès complet au disque, caméra, micro, localisation.";
  }
}
