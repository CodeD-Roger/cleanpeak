// Bouton universel CMM 5 (« Analyser », « Stop », « Exécuter ») : disque de 100 pt, liseré clair
// de 2 pt, dégradé du module, halo « aurora » derrière. Mesures : kit presse
// `cmm.smartCare.intro.jpg` (bord 1411..1611 px → Ø 100 pt, centre x = milieu de la zone de
// contenu), mesures-kit-presse.md §4. Le halo reprend la texture du bundle
// (`CMM5UbiquitousButton.bundle/auroraColor<Module>`), floutée et tournant lentement : version
// CSS du flou radial tournant du shader Metal (shaders-cmm5.md), sans WebGL.
//
// Stop : un arc de progression fait le tour du liseré quand la progression réelle est connue
// (vidéo main-topper, 3,5 s : arc blanc sur le bord du bouton).

import { useId, type CSSProperties, type ReactNode } from "react";
import { auroraOf, type Cmm5Module } from "./modules";

export interface ScanButtonProps {
  module: Cmm5Module;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  /** Motif affiché sous le bouton quand il est désactivé (règle « bouton actif = fonction réelle »). */
  reason?: ReactNode;
  /** Progression réelle 0..1 dessinée sur le liseré (bouton Stop). `null` : indéterminée. */
  progress?: number | null;
  /** Le halo tourne (accueil, analyse) ; immobile sinon. */
  live?: boolean;
  className?: string;
}

/** Rayon de l'arc dans la boîte SVG 100 × 100 (liseré de 2 pt centré à 1 pt du bord). */
const R = 49;
const C = 2 * Math.PI * R;

export function ScanButton({ module, label, onClick, disabled, reason, progress, live = true, className }: ScanButtonProps) {
  const reasonId = useId();
  const aurora = auroraOf(module);
  const style = aurora ? ({ "--cm-aurora": `url(${aurora})` } as CSSProperties) : undefined;
  const showArc = progress !== undefined;
  return (
    <div className={`cm-scan cm-mod-${module}${live ? " cm-scan-live" : ""}${className ? ` ${className}` : ""}`} style={style}>
      <span className="cm-scan-halo" aria-hidden="true" />
      <button
        type="button"
        className="cm-scan-btn"
        onClick={onClick}
        disabled={disabled}
        aria-describedby={disabled && reason ? reasonId : undefined}
      >
        {showArc && (
          <svg className={`cm-scan-arc${progress == null ? " cm-scan-arc-spin" : ""}`} viewBox="0 0 100 100" aria-hidden="true">
            <circle
              cx="50"
              cy="50"
              r={R}
              strokeDasharray={`${progress == null ? C * 0.12 : C * Math.max(0, Math.min(1, progress))} ${C}`}
            />
          </svg>
        )}
        <span className="cm-scan-label">{label}</span>
      </button>
      {disabled && reason && (
        <p className="cm-scan-reason" id={reasonId} role="note">
          {reason}
        </p>
      )}
    </div>
  );
}
