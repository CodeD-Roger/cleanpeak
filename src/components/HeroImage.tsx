// Hero fidèle modèle — illustration centrale sous l'anneau de progression des 5 modules
// portés (Smart Care, Cleanup, Protection, Performance, Applications). Les HEIF natifs du
// bundle modèle (`SmartCare_Intro.heif`, `JunkCleanup_Intro.heif` + `_ScanProgress.heif`, etc.)
// sont convertis en WebP + AVIF par `~/atelier/projet-nettoyeur/2026-12-17-heif-hero/outils/
// convert.py` (WebView2 Windows ne lit pas HEIF). Deux calques `<picture>` empilés, crossfade
// 490 ms `cubic-bezier(0.42,0,0.58,1)` entre les états intro ↔ scanning (jeton
// `--caEaseInOut`, Phase 6 §easing.ts).
//
// Position : calque de fond inséré DANS le conteneur ring (`.sc-ring`, `.pc-ring`, …). Le
// canvas et le centre texte restent au-dessus via leur `z-index` propre (déjà posé dans
// chaque CSS). Composition modèle : illustration en fond, anneau de progression par-dessus.
//
// Accessibilité : décoratif (`aria-hidden`). Dimensions explicites (width/height) pour éviter
// toute CLS au premier rendu. `prefers-reduced-motion` OU `motion-engine.useReducedMotion()`
// → bascule instantanée, aucune transition opacity.
//
// Ratio : les HEIF modèle sont carrés (400×400 ou 800×800) ; on les affiche en carré,
// `object-fit: contain` au cas où un futur asset viendrait rectangulaire.
//
// Aucun filtre de teinte (`hue-rotate`, `color-mix`) appliqué : les HEIF portent déjà la
// palette modèle propre à chaque module, l'accent reste sur l'anneau et les CTA.

import { memo } from "react";
import { useReducedMotion } from "../motion-engine";

import smartCareIntroWebp from "../assets/heroes/smart-care/intro.webp";
import smartCareIntroAvif from "../assets/heroes/smart-care/intro.avif";
import smartCareScanningWebp from "../assets/heroes/smart-care/scanning.webp";
import smartCareScanningAvif from "../assets/heroes/smart-care/scanning.avif";

import cleanupIntroWebp from "../assets/heroes/cleanup/intro.webp";
import cleanupIntroAvif from "../assets/heroes/cleanup/intro.avif";
import cleanupScanningWebp from "../assets/heroes/cleanup/scanning.webp";
import cleanupScanningAvif from "../assets/heroes/cleanup/scanning.avif";

import protectionIntroWebp from "../assets/heroes/protection/intro.webp";
import protectionIntroAvif from "../assets/heroes/protection/intro.avif";
import protectionScanningWebp from "../assets/heroes/protection/scanning.webp";
import protectionScanningAvif from "../assets/heroes/protection/scanning.avif";

import performanceIntroWebp from "../assets/heroes/performance/intro.webp";
import performanceIntroAvif from "../assets/heroes/performance/intro.avif";
import performanceScanningWebp from "../assets/heroes/performance/scanning.webp";
import performanceScanningAvif from "../assets/heroes/performance/scanning.avif";

import applicationsIntroWebp from "../assets/heroes/applications/intro.webp";
import applicationsIntroAvif from "../assets/heroes/applications/intro.avif";
import applicationsScanningWebp from "../assets/heroes/applications/scanning.webp";
import applicationsScanningAvif from "../assets/heroes/applications/scanning.avif";

import storageIntroWebp from "../assets/heroes/storage/intro.webp";
import storageIntroAvif from "../assets/heroes/storage/intro.avif";
import storageScanningWebp from "../assets/heroes/storage/scanning.webp";
import storageScanningAvif from "../assets/heroes/storage/scanning.avif";

// Télescope et Nettoyage cloud : accueil seulement (pas d'analyse côté Windows), HEIF modèle
// `SpaceLens_Intro.heif` / `CloudStorage_Intro.heif` convertis le 2026-12-18.
import spaceLensIntroWebp from "../assets/heroes/spacelens/intro.webp";
import spaceLensIntroAvif from "../assets/heroes/spacelens/intro.avif";
import cloudIntroWebp from "../assets/heroes/cloud/intro.webp";
import cloudIntroAvif from "../assets/heroes/cloud/intro.avif";

export type HeroModule =
  | "smart-care"
  | "cleanup"
  | "protection"
  | "performance"
  | "applications"
  | "storage"
  | "spacelens"
  | "cloud";
export type HeroState = "intro" | "scanning" | "results";

interface HeroAsset {
  avif: string;
  webp: string;
}

const HEROES: Record<HeroModule, { intro: HeroAsset; scanning: HeroAsset }> = {
  "smart-care": {
    intro: { avif: smartCareIntroAvif, webp: smartCareIntroWebp },
    scanning: { avif: smartCareScanningAvif, webp: smartCareScanningWebp },
  },
  cleanup: {
    intro: { avif: cleanupIntroAvif, webp: cleanupIntroWebp },
    scanning: { avif: cleanupScanningAvif, webp: cleanupScanningWebp },
  },
  protection: {
    intro: { avif: protectionIntroAvif, webp: protectionIntroWebp },
    scanning: { avif: protectionScanningAvif, webp: protectionScanningWebp },
  },
  performance: {
    intro: { avif: performanceIntroAvif, webp: performanceIntroWebp },
    scanning: { avif: performanceScanningAvif, webp: performanceScanningWebp },
  },
  applications: {
    intro: { avif: applicationsIntroAvif, webp: applicationsIntroWebp },
    scanning: { avif: applicationsScanningAvif, webp: applicationsScanningWebp },
  },
  storage: {
    intro: { avif: storageIntroAvif, webp: storageIntroWebp },
    scanning: { avif: storageScanningAvif, webp: storageScanningWebp },
  },
  spacelens: {
    intro: { avif: spaceLensIntroAvif, webp: spaceLensIntroWebp },
    scanning: { avif: spaceLensIntroAvif, webp: spaceLensIntroWebp },
  },
  cloud: {
    intro: { avif: cloudIntroAvif, webp: cloudIntroWebp },
    scanning: { avif: cloudIntroAvif, webp: cloudIntroWebp },
  },
};

export interface HeroImageProps {
  module: HeroModule;
  state: HeroState;
  /** Taille CSS côté long (carré). Par défaut = diamètre anneau 280 px. */
  size?: number;
  className?: string;
}

/** Retourne l'asset affiché pour l'état courant. Results = retour à l'intro (calme final). */
export function assetForState(module: HeroModule, state: HeroState): HeroAsset {
  const bundle = HEROES[module];
  if (state === "scanning") return bundle.scanning;
  // intro ET results → image d'introduction. Le HEIF modèle ne distingue pas un état final
  // dédié ; modèle ramène l'illustration au calme une fois l'analyse terminée (confirmé sur
  // vidéo 03, segment 54 s+). L'anneau superposé dessine 100 % en parallèle.
  return bundle.intro;
}

interface LayerProps {
  asset: HeroAsset;
  visible: boolean;
  transition: string;
  width: number;
  height: number;
}

function Layer({ asset, visible, transition, width, height }: LayerProps) {
  return (
    <picture
      className="hero-img-layer"
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        display: "grid",
        placeItems: "center",
        opacity: visible ? 1 : 0,
        transition,
        pointerEvents: "none",
      }}
    >
      <source srcSet={asset.avif} type="image/avif" />
      <source srcSet={asset.webp} type="image/webp" />
      <img
        src={asset.webp}
        width={width}
        height={height}
        alt=""
        draggable={false}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          userSelect: "none",
        }}
      />
    </picture>
  );
}

/**
 * Hero modèle. Deux calques superposés (intro + scanning), crossfade 490 ms EaseInEaseOut.
 */
function HeroImageInner({ module, state, size = 280, className }: HeroImageProps) {
  const reduced = useReducedMotion();
  // 490 ms = `caEaseInOut` du projet (`src/motion-engine/easing.ts`), cubic-bezier(0.42,0,0.58,1)
  // ≡ mot-clé CSS `ease-in-out`. Phase 6 Tâche 5, commit d9a4170.
  const transition = reduced ? "none" : "opacity 490ms cubic-bezier(0.42,0,0.58,1)";

  const introBundle = HEROES[module].intro;
  const scanningBundle = HEROES[module].scanning;

  // intro ET results → calque intro visible. scanning → calque scanning visible.
  const showScanning = state === "scanning";

  return (
    <div
      className={["hero-img", className].filter(Boolean).join(" ")}
      data-state={state}
      data-module={module}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        display: "grid",
        placeItems: "center",
        width: size,
        height: size,
        pointerEvents: "none",
        // Pas de z-index : l'ordre DOM place déjà <HeroImage/> AVANT le <canvas>, donc
        // sous l'anneau. Un `z-index:0` créerait un stacking context qui passerait au-dessus
        // du canvas (z-index:auto).
      }}
    >
      <Layer asset={introBundle} visible={!showScanning} transition={transition} width={size} height={size} />
      <Layer asset={scanningBundle} visible={showScanning} transition={transition} width={size} height={size} />
    </div>
  );
}

export const HeroImage = memo(HeroImageInner);
