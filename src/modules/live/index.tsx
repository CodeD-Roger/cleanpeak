// Écrans réels des modules CMM 5 : chacun reprend la vue Windows existante (Security, Startup, Apps,
// Storage) derrière l'accueil du module.

import { useState } from "react";
import { api } from "../../bridge/api";
import type { SystemPanel } from "../../bridge/types";
import { useStore, type Route } from "../../app/store";
import { useChrome } from "../../cmm5/chrome";
import { ErrorNote, PageHead } from "../../components/ui";
import { useI18n } from "../../i18n";
import { Apps } from "../Apps";
import { Security } from "../Security";
import { Startup } from "../Startup";
import { Storage } from "../Storage";
import { LiveModule } from "./LiveModule";

export function ProtectionLive() {
  const { info } = useStore();
  return (
    <LiveModule module="protection" available={info.capabilities.security}>
      <Security />
    </LiveModule>
  );
}

export function PerformanceLive() {
  const { info } = useStore();
  return (
    <LiveModule module="performance" available={info.capabilities.startup}>
      <Startup />
    </LiveModule>
  );
}

export function ApplicationsLive() {
  const { info } = useStore();
  return (
    <LiveModule module="applications" available={info.capabilities.apps}>
      <Apps />
    </LiveModule>
  );
}

/** Analyse de dossiers en lecture seule : disponible sur les trois systèmes. */
export function ClutterLive() {
  const { t } = useI18n();
  return (
    <LiveModule module="myclutter" available>
      <Storage autoStart initialTab="files" title={t("cm.mc.title")} />
    </LiveModule>
  );
}

export function SpaceLensLive() {
  const { t } = useI18n();
  return (
    <LiveModule module="spacelens" available>
      <Storage autoStart initialTab="folders" title={t("cm.sl.title")} />
    </LiveModule>
  );
}

const IN_APP: { route: Route; key: string }[] = [
  { route: "spacelens", key: "cm.sl.title" },
  { route: "storage", key: "cm.mc.b1" },
  { route: "monitor", key: "menu.monitor" },
  { route: "recovery", key: "menu.quarantine" },
];
const PANELS: SystemPanel[] = ["storage_settings", "recycle_bin", "installed_apps", "startup_apps", "windows_security"];

/** « Mes outils » : raccourcis vers des fonctions existantes et vers les panneaux de Windows. */
export function ToolsView() {
  const { t } = useI18n();
  const { go, info, demo } = useStore();
  const [error, setError] = useState<unknown>(null);
  const panels = info.capabilities.panels && !demo;
  useChrome({ rail: true, bg: "results", title: t("menu.cmm5.toolbox") });
  return (
    <div className="wm">
      <div className="page">
        <PageHead title={t("menu.cmm5.toolbox")} sub={t("cm.tools.subtitle")} />
        {error ? <ErrorNote error={error} /> : null}
        <h2 className="section-title">{t("cm.tools.inApp")}</h2>
        <div className="grid cols-3">
          {IN_APP.map((x) => (
            <button key={x.route} type="button" className="card wm-tool" onClick={() => go(x.route)}>
              {t(x.key)}
            </button>
          ))}
        </div>
        <h2 className="section-title">{t("cm.tools.windows")}</h2>
        {!panels && <p className="muted">{demo ? t("app.demo") : t("common.unsupportedOs")}</p>}
        <div className="grid cols-3">
          {PANELS.map((p) => (
            <button
              key={p}
              type="button"
              className="card wm-tool"
              disabled={!panels}
              onClick={() => {
                setError(null);
                api.openPanel(p).catch(setError);
              }}
            >
              {t(`cm.tools.${p}`)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
