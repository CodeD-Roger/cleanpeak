// Écran d'accueil d'un module CMM 5 : illustration à gauche, titre + sous-titre + puces à droite,
// bouton universel en bas au centre de la zone de contenu. Gabarit commun à tous les modules
// (kit presse `cmm.<module>.intro.jpg`, 2744 × 1740 px Retina, fenêtre 1256 × 754 pt) :
//   - illustration : boîte carrée de 380 pt centrée à 25,1 % de la zone de contenu, 48,7 % en
//     hauteur (Smart Care 743 px visibles pour 779 px utiles du HEIF 800 → 380 pt) ;
//   - texte : bord gauche à 50,4 % de la zone de contenu, bloc centré verticalement sur l'image ;
//   - bouton : centré sur la zone de contenu.
// Toutes les mesures : docs/motion-design/mesures-kit-presse.md §3.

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
  /** Contenu sous les puces (mode de suppression, lien vers un panneau Windows…). */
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
        {hero && <HeroImage module={hero} state="intro" size={380} className="cm-intro-img" />}
        {module === "smart-care" && !title && <Wiper />}
      </div>
      <div className="cm-intro-text mv" style={{ "--mv-i": 1 } as CSSProperties}>
        <h1 id={`cm-intro-${module}`} className="cm-intro-title">
          {title ?? (spec ? t(spec.titleKey) : "")}
        </h1>
        <p className="cm-intro-sub">{subtitle ?? (spec ? t(spec.subtitleKey) : "")}</p>
        {spec && spec.bullets.length > 0 && !title && (
          <ul className="cm-intro-list">
            {spec.bullets.map((b) => (
              <li key={b.key}>
                {b.icon ? <img src={b.icon} alt="" aria-hidden="true" draggable={false} /> : <i aria-hidden="true" />}
                <span>{t(b.key)}</span>
              </li>
            ))}
          </ul>
        )}
        {extra && <div className="cm-intro-extra">{extra}</div>}
      </div>
      {button && <ScanButton module={module} {...button} />}
      {signature && <img className="cm-signature mv" src={byMacPaw} alt={t("cm.byMacPaw")} draggable={false} />}
    </section>
  );
}
