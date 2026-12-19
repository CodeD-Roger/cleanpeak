// Accueil Performances modèle. Pas encore d'analyse sous Windows (bouton désactivé), mais une
// action réelle : ouvrir le panneau Windows des applications au démarrage (`open_panel`).

import { useState } from "react";
import { api } from "../bridge/api";
import { useStore } from "../app/store";
import { useI18n } from "../i18n";
import { SoonIntroView } from "./SoonIntroView";

export function PerformanceIntroView() {
  const { t } = useI18n();
  const { info, demo } = useStore();
  const [error, setError] = useState<unknown>(null);
  const available = !!info.capabilities.panels && !demo && !info.engine_error;
  return (
    <SoonIntroView
      module="performance"
      extra={
        <>
          <button
            type="button"
            className="cm-link"
            disabled={!available}
            title={available ? undefined : t("cm.soon.note")}
            onClick={() => {
              setError(null);
              api.openPanel("startup_apps").catch(setError);
            }}
          >
            {t("cm.pf.openPanel")}
          </button>
          {error != null && (
            <p role="alert">{error instanceof Error ? error.message : String(error)}</p>
          )}
        </>
      }
    />
  );
}
