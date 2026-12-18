// Écran d'accueil d'un module CMM 5 : illustration au centre, titre et une phrase dessous, bouton
// universel en bas. Gabarit commun, d'après la démonstration de 20 min (2 min 22 s, 16 min 04 s…) en
// points de la fenêtre 1256 × 754 : illustration de 405 pt centrée à 294 pt du haut, titre à 514 pt,
// phrase à partir de 565 pt. Tout est remonté de 18 pt : ici le bouton ne déborde pas de la fenêtre.

import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "../i18n";
import { HeroImage, type HeroModule } from "../components/HeroImage";
import { Wiper } from "./Wiper";
import { ScanButton, type ScanButtonProps } from "./ScanButton";
import { INTROS, type Cmm5Module } from "./modules";
import byMacPaw from "./assets/misc/by-macpaw.png";

const HERO: Partial<Record<Cmm5Module, HeroModule>> = {
  "smart-care": "smart-care",
  cleanup: "cleanup",
  protection: "protection",
  performance: "performance",
  applications: "applications",
  myclutter: "storage",
  spacelens: "spacelens",
  cloud: "cloud",
};

export interface ModuleIntroProps {
  module: Cmm5Module;
  /** Bouton universel. Absent : pas de bouton (moteur indisponible…). */
  button?: Omit<ScanButtonProps, "module">;
  /** Remplace le titre officiel (états d'erreur, d'annulation). */
  title?: string;
  /** Remplace le sous-titre officiel. */
  subtitle?: string;
  /** Contenu sous la phrase (mode de suppression, lien vers un panneau Windows…). */
  extra?: ReactNode;
  /** « by MacPaw » en bas à droite (accueil Smart Care seulement, comme CMM 5). */
  signature?: boolean;
  /** Mention de démonstration, discrète, en haut. */
  demo?: string | null;
}

export function ModuleIntro({ module, button, title, subtitle, extra, signature, demo }: ModuleIntroProps) {
  const { t } = useI18n();
  const spec = INTROS[module];
  const hero = HERO[module];
  return (
    <section className={`cm-intro cm-mod-${module}`} aria-labelledby={`cm-intro-${module}`}>
      {demo && (
        <p className="cm-demo" role="status">
          {demo}
        </p>
      )}
      <div className="cm-intro-hero mv" data-morph>
        {hero && <HeroImage module={hero} state="intro" size={405} className="cm-intro-img" />}
        {module === "smart-care" && button && !button.disabled && <Wiper />}
      </div>
      <div className="cm-intro-text mv" style={{ "--mv-i": 1 } as CSSProperties}>
        <h1 id={`cm-intro-${module}`} className="cm-intro-title">
          {title ?? (spec ? t(spec.titleKey) : "")}
        </h1>
        <p className="cm-intro-sub">{subtitle ?? (spec ? t(spec.subtitleKey) : "")}</p>
        {extra && <div className="cm-intro-extra">{extra}</div>}
      </div>
      {button && <ScanButton module={module} {...button} />}
      {signature && <img className="cm-signature mv" src={byMacPaw} alt={t("cm.byMacPaw")} draggable={false} />}
    </section>
  );
}
