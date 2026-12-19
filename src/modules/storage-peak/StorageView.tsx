// Storage / My Clutter (module modèle §6) — Vague 6 fidélité modèle.
//
// Important :
//   - modèle « My Clutter » (`OrganizeModule`) détecte 4 catégories de fichiers encombrants :
//     fichiers volumineux (LAOF), doublons, images similaires, téléchargements oubliés
//     (spec `ui-specs-v5-complet.md §6.4`). Nom FR : « Mes fichiers inutiles ». Route de
//     l'app Windows : `storage` (héritée de l'ancien explorateur par dossier).
//   - Vue intro : hero HEIF (`MyClutter_Intro.heif`) + anneau 280 px + sous-titre §6.4
//     + CTA « Aperçu » + 4 cartes catégories. Le hero est désormais branché via
//     `<HeroImage module="storage" .../>` (Vague 4 : WebP + AVIF générés par le script
//     `~/atelier/projet-nettoyeur/2026-12-17-storage-peak/outils/convert-storage.py`).
//   - Vue progression : arc circulaire 280×280 déterminé, phase longue (lecture hash,
//     spec §6.5). 389 ms EaseInEaseOut par événement (CMProgressIndicator). modèle enchaîne
//     4 passes (large / duplicates / similar / downloads).
//   - Vue résultats : zéro-state §6.6 avec la punchline « Comment faites-vous pour
//     entretenir si bien votre PC ? ». Aucune tuile de fichier simulée : règle projet
//     « aucune donnée fictive présentée comme réelle ». Le CTA « Examiner tous les
//     fichiers » est DÉSACTIVÉ en alpha (pas de Data Manager côté bridge).
//   - Pas de verdict simulé SANS vrai scan : si aucun pilote n'est câblé (`driver` prop
//     absent), l'intro affiche un message d'indisponibilité et le CTA est DÉSACTIVÉ.
//     Règle projet « bouton actif = fonction réelle » — mention « Aperçu · aucun fichier
//     n'est consulté ni modifié » visible sous le CTA.
//   - L'ancien `src/modules/Storage.tsx` (explorateur par dossier via `api.storageScan`)
//     n'est plus monté — mais il reste sur disque (règle projet : ne pas supprimer sans
//     accord), et son action `api.storageTopFiles` pourra être recâblée plus tard sous ce
//     module si le besoin se confirme.
//
// Branchement : ce composant accepte un `driver?: ScanDriver` injecté (ex. futur
// `api.scanClutter`). Sans pilote, il reste en mode « preview » : vue intro visible,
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
  createStorageController,
  type StorageController,
  type StorageState,
  type ScanDriver,
} from "./controller";
import "./storage.css";

/** Arc = `CABasicAnimation("strokeEnd")` 0,389 s EaseInEaseOut (timing-analysis.md §3). */
const STROKE_END_MS = 389;

/** Accent cyan Storage / My Clutter modèle (sondage pixel dominant, cf. `src/modules/accents.ts`). */
const STORAGE_ACCENT = "#6ce4fc";

/** Ramène les 6 états Storage à l'un des 3 états visuels du hero modèle. */
function toHeroState(s: StorageState): HeroState {
  if (s === "scanning") return "scanning";
  if (s === "results") return "results";
  // intro / cancelled / error / unavailable : illustration d'intro (état calme).
  return "intro";
}

export interface StorageViewProps {
  /** Pilote d'analyse réel. Absent → CTA désactivé et message d'indisponibilité. */
  driver?: ScanDriver | null;
  className?: string;
}

interface CategoryCard {
  id: "large" | "duplicates" | "similar" | "downloads";
  titleKey: string;
  fallback: string;
  glyph: string;
}

const CATEGORIES: CategoryCard[] = [
  // Strings modèle (spec §6.4) : `intro_category_large_files`, `intro_category_duplicates`,
  // `intro_category_similar_images`, `intro_category_downloads`. Fallbacks inline,
  // style Performance (le dictionnaire i18n reste intact).
  { id: "large", titleKey: "sl.cat.large", fallback: "Fichiers volumineux", glyph: "◰" },
  { id: "duplicates", titleKey: "sl.cat.duplicates", fallback: "Doublons", glyph: "⧉" },
  { id: "similar", titleKey: "sl.cat.similar", fallback: "Images similaires", glyph: "◫" },
  { id: "downloads", titleKey: "sl.cat.downloads", fallback: "Téléchargements", glyph: "↓" },
];

export function StorageView(props: StorageViewProps = {}) {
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

  const [state, setState] = useState<StorageState>("intro");
  const [known, setKnown] = useState(false);
  const controller = useRef<StorageController | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engineDown = info.engine_error;

  useEffect(() => {
    const c = createStorageController({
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
        accent: STORAGE_ACCENT,
        accentSoft: `color-mix(in srgb, ${STORAGE_ACCENT} 14%, transparent)`,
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
        accent: STORAGE_ACCENT,
        accentSoft: `color-mix(in srgb, ${STORAGE_ACCENT} 14%, transparent)`,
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

  // Textes — clés `sl.*` non ajoutées au dictionnaire : fallback inline, style Performance.
  // Le helper `t` renvoie la clé elle-même si elle est absente (le helper `text` la remplace
  // par le fallback explicite).
  const text = (key: string, fallback: string, vars?: Record<string, string | number>) => {
    const v = t(key, vars);
    return v === key ? fallback : v;
  };

  let heading = text("sl.welcome", "Mes fichiers inutiles");
  let subtitle = text(
    "sl.intro",
    "Passez en revue vos fichiers et faites du tri en quelques clics.",
  );
  let cta = text("sl.analyse", "Aperçu");
  const unavailableMsg = text(
    "sl.unavailable",
    "Analyse My Clutter non disponible en alpha, backend en cours.",
  );

  if (engineDown) {
    heading = text("sl.engineDown", "Moteur indisponible");
    subtitle = text("sl.engineDownText", "Le moteur d'analyse est indisponible : {message}", {
      message: engineDown,
    });
    cta = "";
  } else if (state === "scanning") {
    heading = text("sl.scanning", "Recherche de fichiers inutiles…");
    subtitle = feed.last
      ? text("sl.live", "{seen} fichiers inspectés, {found} à examiner.", {
          seen: formatNumber(totals.seen, locale),
          found: formatNumber(totals.found, locale),
        })
      : text("sl.starting", "Préparation de l'analyse…");
    cta = "";
  } else if (state === "results") {
    // Spec §6.6 zéro-state. Punchline ton personnel conservée.
    heading = text(
      "sl.zeroTitle",
      "Comment faites-vous pour entretenir si bien votre PC ?",
    );
    subtitle = text("sl.zeroText", "Aucun fichier inutile détecté.");
    cta = text("sl.openAll", "Examiner tous les fichiers");
  } else if (state === "cancelled") {
    heading = text("sl.cancelled", "Analyse arrêtée");
    subtitle = text("sl.cancelledText", "Vous avez interrompu la recherche de fichiers inutiles.");
    cta = text("sl.retry", "Réessayer");
  } else if (state === "error") {
    heading = text("sl.error", "Analyse en échec");
    subtitle = controller.current?.busy
      ? text("sl.busy", "Une autre analyse est déjà en cours.")
      : text("sl.errorText", "La recherche de fichiers inutiles a échoué : {message}", {
          message: scan.error instanceof Error ? scan.error.message : String(scan.error ?? ""),
        });
    cta = text("sl.retry", "Réessayer");
  } else if (state === "unavailable") {
    heading = text("sl.unavailableTitle", "Analyse non disponible");
    subtitle = unavailableMsg;
    cta = text("sl.back", "Retour");
  }

  // CTA désactivé quand on n'a pas de pilote ET qu'on est à l'intro : règle projet.
  // Également désactivé sur l'écran résultats (« Examiner tous les fichiers » n'a pas de
  // Data Manager inventorié en alpha — règle « bouton actif = fonction réelle »).
  const ctaDisabled =
    !!engineDown ||
    (state === "intro" && !driver) ||
    state === "results";

  const onPrimary = () => {
    const c = controller.current;
    if (!c || engineDown) return;
    if (state === "results") {
      // Désactivé : aucun Data Manager My Clutter n'est câblé en alpha.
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

  const rootStyle = { "--sl-accent": STORAGE_ACCENT } as CSSProperties;

  const previewNote = text(
    "sl.previewNote",
    "Aperçu · aucun fichier n'est consulté ni modifié.",
  );
  const resultsHint = text(
    "sl.openAllDisabled",
    "Le gestionnaire de fichiers inutiles n'est pas disponible en alpha.",
  );

  return (
    <section
      className={["sl", `sl-${state}`, className].filter(Boolean).join(" ")}
      aria-labelledby="sl-heading"
      style={rootStyle}
    >
      <div className="sl-bg" aria-hidden="true" />
      <div className="sl-stage">
        <div className="sl-caption" key={state}>
          <h1 id="sl-heading">{heading}</h1>
          <p>{subtitle}</p>
        </div>
        <p className="sl-sr" aria-live="polite">{state === "intro" ? "" : heading}</p>

        <div className="sl-ring">
          <HeroImage module="storage" state={toHeroState(state)} size={HERO_DIAMETER} />
          <canvas ref={canvas} className="sl-canvas" aria-hidden="true" />
          <div className="sl-center">
            {percent && <span className="sl-percent">{percent}</span>}
            {subLabel && <span className="sl-sublabel">{subLabel}</span>}
          </div>
        </div>

        <div className="sl-actions">
          {state === "scanning" ? (
            <button
              type="button"
              className="sl-cta sl-cta-secondary"
              onClick={() => controller.current?.reset()}
            >
              {text("sl.stop", "Arrêter")}
            </button>
          ) : (
            cta && (
              <CtaGlow active={state === "intro"}>
                <button
                  type="button"
                  className="sl-cta"
                  onClick={onPrimary}
                  disabled={ctaDisabled}
                  aria-busy={false}
                  title={
                    ctaDisabled && !engineDown
                      ? state === "results"
                        ? resultsHint
                        : state === "intro"
                          ? unavailableMsg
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
          <p className="sl-preview-note">{previewNote}</p>
        )}

        {state === "intro" && (
          <div className="sl-cards" role="list">
            {CATEGORIES.map((cat, i) => (
              <article
                key={cat.id}
                className="sl-card"
                role="listitem"
                style={{ "--sl-i": String(i) } as CSSProperties}
              >
                <div className="sl-card-icon" aria-hidden="true">{cat.glyph}</div>
                <div className="sl-card-body">
                  <span className="sl-card-title">{text(cat.titleKey, cat.fallback)}</span>
                  <span className="sl-card-sub">
                    {text(`${cat.titleKey}.sub`, categorySub(cat.id))}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}

        {state === "results" && (
          <div className="sl-results">
            <div className="sl-nothing">{resultsHint}</div>
          </div>
        )}
      </div>
    </section>
  );
}

/** Sous-titres par défaut des 4 catégories intro (fallback si i18n absente).
 *  Textes dérivés des strings modèle §6.4 sans inventer de données. */
function categorySub(id: CategoryCard["id"]): string {
  switch (id) {
    case "large":
      return "Fichiers volumineux rarement consultés (seuil ~100 Mo).";
    case "duplicates":
      return "Copies identiques à l'octet près réparties sur le disque.";
    case "similar":
      return "Photos et images proches visuellement, à trier en galerie.";
    case "downloads":
      return "Téléchargements oubliés dans le dossier Téléchargements.";
  }
}
