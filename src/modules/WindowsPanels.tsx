// Raccourcis vers les réglages de Windows, dans Réglages → Général (ancienne page « Mes outils »).
import { useState } from "react";
import { api } from "../bridge/api";
import type { SystemPanel } from "../bridge/types";
import { useStore } from "../app/store";
import { ErrorNote } from "../components/ui";
import { useI18n } from "../i18n";

const PANELS: SystemPanel[] = ["storage_settings", "recycle_bin", "installed_apps", "startup_apps", "windows_security", "windows_update"];

export function WindowsPanels() {
  const { t } = useI18n();
  const { info, demo } = useStore();
  const [error, setError] = useState<unknown>(null);
  const usable = info.capabilities.panels && !demo;
  const open = (p: SystemPanel) => {
    setError(null);
    api.openPanel(p).catch(setError);
  };
  return (
    <>
      <h2 className="section-title">{t("cm.tools.windows")}</h2>
      {error ? <ErrorNote error={error} /> : null}
      {!usable && <p className="muted">{demo ? t("app.demo") : t("common.unsupportedOs")}</p>}
      <div className="grid cols-3 set-panels">
        {PANELS.map((p) => (
          <button key={p} type="button" className="card wm-tool" disabled={!usable} onClick={() => open(p)}>
            {t(`cm.tools.${p}`)}
          </button>
        ))}
      </div>
    </>
  );
}
