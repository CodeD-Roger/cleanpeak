import "./shell.css";
import { FlaskConical, TriangleAlert } from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactElement } from "react";
import { api, isTauri } from "../bridge/api";
import type { AppInfo } from "../bridge/types";
import { I18nProvider, detectLocale, translator, useI18n, type Locale } from "../i18n";
import { Skeleton } from "../components/ui";
import { StoreProvider, useStore, type Route } from "./store";
import { SmartScanView } from "../smart-scan/SmartScanView";
import { ModuleHeroView } from "../modules-3d/ModuleHeroView";
import { isModuleRoute } from "../modules-3d/modules";
import { Cleanup } from "../modules/Cleanup";
import { Storage } from "../modules/Storage";
import { Monitor } from "../modules/Monitor";
import { Apps } from "../modules/Apps";
import { Startup } from "../modules/Startup";
import { Security } from "../modules/Security";
import { Recovery } from "../modules/Recovery";
import { Settings } from "../modules/Settings";
import { Sidebar } from "./Sidebar";
import { UpdateProvider } from "./update";

// ---- Appearance context ------------------------------------------------

export type ThemePref = "light" | "dark" | null;
interface Appearance {
  localePref: Locale | null;
  themePref: ThemePref;
  set: (locale: Locale | null, theme: ThemePref) => Promise<void>;
}
const AppearanceCtx = createContext<Appearance | null>(null);
export const useAppearance = () => useContext(AppearanceCtx)!;

function systemTheme(): "light" | "dark" {
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

// ---- App root ----------------------------------------------------------

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [fatal, setFatal] = useState<unknown>(null);
  const [localePref, setLocalePref] = useState<Locale | null>(null);
  const [themePref, setThemePref] = useState<ThemePref>(null);
  const [sysTheme, setSysTheme] = useState(systemTheme);

  useEffect(() => {
    // Le pilote de démonstration est réservé au développement et aux tests : une version
    // compilée sans pont Tauri affiche une indisponibilité explicite, jamais des données fictives.
    if (!isTauri() && import.meta.env.PROD) {
      setFatal(new Error(translator(detectLocale())("ss.unavailableText", { message: "Tauri" })));
      return;
    }
    api
      .appInfo()
      .then((i) => {
        setInfo(i);
        setLocalePref(i.locale === "fr" || i.locale === "en" ? i.locale : null);
        setThemePref(i.theme === "light" || i.theme === "dark" ? i.theme : null);
      })
      .catch(setFatal);
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    const onChange = () => setSysTheme(systemTheme());
    mq?.addEventListener("change", onChange);
    return () => mq?.removeEventListener("change", onChange);
  }, []);

  const theme = themePref ?? sysTheme;
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  const locale = localePref ?? detectLocale();
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  const appearance: Appearance = {
    localePref,
    themePref,
    set: async (l, th) => {
      setLocalePref(l);
      setThemePref(th);
      await api.setAppearance(l, th);
    },
  };

  if (fatal) {
    return <div className="empty" role="alert">{String(fatal instanceof Error ? fatal.message : fatal)}</div>;
  }
  if (!info) {
    return <div className="page"><Skeleton lines={4} /></div>;
  }
  return (
    <I18nProvider locale={locale}>
      <AppearanceCtx.Provider value={appearance}>
        <StoreProvider info={info} demo={!isTauri()}>
          <UpdateProvider demo={!isTauri()}>
            <Shell />
          </UpdateProvider>
        </StoreProvider>
      </AppearanceCtx.Provider>
    </I18nProvider>
  );
}

// ---- Shell (maquette CleanPeak-UI-01) -----------------------------------

function Shell() {
  const { route, demo, info } = useStore();
  const { t } = useI18n();
  // Vues plein cadre (fond dégradé, scène) : l'accueil et les modules en volume.
  const hero = route === "home" || isModuleRoute(route);

  const pages: Record<Route, ReactElement> = {
    home: <SmartScanView />,
    attachments: <ModuleHeroView id="attachments" />,
    trash: <ModuleHeroView id="trash" />,
    threats: <ModuleHeroView id="threats" />,
    privacy: <ModuleHeroView id="privacy" />,
    maintenance: <ModuleHeroView id="maintenance" />,
    optimization: <ModuleHeroView id="optimization" />,
    cleanup: <Cleanup />,
    storage: <Storage />,
    monitor: <Monitor />,
    apps: <Apps />,
    startup: <Startup />,
    security: <Security />,
    recovery: <Recovery />,
    settings: <Settings />,
  };

  return (
    <div className="cp-shell">
      <Sidebar />
      <main className={`cp-main${hero ? " cp-main-hero" : " main"}`}>
        {/* Vues plein cadre : la mention démo (et l'indisponibilité du moteur) sont dans la vue. */}
        {demo && !hero && (
          <div className="banner demo" role="status">
            <FlaskConical aria-hidden /> {t("app.demo")}
          </div>
        )}
        {info.engine_error && !hero && (
          <div className="banner error" role="alert">
            <TriangleAlert aria-hidden /> {t("app.engineError", { message: info.engine_error })}
          </div>
        )}
        {info.prefs_warning && (
          <div className="banner error cp-prefs" role="alert">
            <TriangleAlert aria-hidden /> {info.prefs_warning}
          </div>
        )}
        <div key={route} className="cp-view">
          {pages[route]}
        </div>
      </main>
    </div>
  );
}
