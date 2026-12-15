import "../cmm/cmm.css";
import { createContext, useContext, useEffect, useState, type ReactElement } from "react";
import { api, isTauri } from "../bridge/api";
import type { AppInfo } from "../bridge/types";
import { I18nProvider, detectLocale, useI18n, type Locale } from "../i18n";
import { Skeleton } from "../components/ui";
import { StoreProvider, useStore, type Route } from "./store";
import { SmartScan } from "../cmm/SmartScan";
import { Cleanup } from "../modules/Cleanup";
import { Storage } from "../modules/Storage";
import { Monitor } from "../modules/Monitor";
import { Apps } from "../modules/Apps";
import { Startup } from "../modules/Startup";
import { Security } from "../modules/Security";
import { Recovery } from "../modules/Recovery";
import { Settings } from "../modules/Settings";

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
          <Shell />
        </StoreProvider>
      </AppearanceCtx.Provider>
    </I18nProvider>
  );
}

// ---- Navigation (15 modules CleanMyMac X) ------------------------------

// Icônes SVG inline simplifiées, 24×24, style "squircle" macOS
const ICONS: Record<Route, string> = {
  home:     "🔍",
  cleanup:  "🧹",
  storage:  "💾",
  monitor:  "📊",
  apps:     "📦",
  startup:  "⚡",
  security: "🛡",
  recovery: "♻",
  settings: "⚙",
};

// Structure navigation calquée sur CleanMyMac X (groupes + ordre)
const NAV: { group?: string; items: { route: Route; label: string }[] }[] = [
  {
    items: [
      { route: "home",    label: "Smart Scan" },
    ],
  },
  {
    items: [
      { route: "cleanup", label: "System Junk" },
      { route: "storage", label: "Large & Old Files" },
      { route: "monitor", label: "Trash Bins" },
    ],
  },
  {
    group: "Protection",
    items: [
      { route: "security", label: "Malware Removal" },
      { route: "recovery", label: "Privacy" },
    ],
  },
  {
    group: "Speed",
    items: [
      { route: "startup", label: "Maintenance" },
      { route: "apps",    label: "Optimization" },
    ],
  },
  {
    group: "Files",
    items: [
      { route: "settings", label: "Applications" },
    ],
  },
];

// ---- Shell -------------------------------------------------------------

function Shell() {
  const { t } = useI18n();
  const { route, go, demo, info } = useStore();

  const pages: Record<Route, ReactElement> = {
    home:     <SmartScan />,
    cleanup:  <Cleanup />,
    storage:  <Storage />,
    monitor:  <Monitor />,
    apps:     <Apps />,
    startup:  <Startup />,
    security: <Security />,
    recovery: <Recovery />,
    settings: <Settings />,
  };

  return (
    <div className="shell">
      {/* Sidebar 185 px — specs ModulesListWindowController NIB */}
      <nav className="sidebar cmm-sidebar" aria-label={t("app.name")}>
        {/* En-tête : nom app uniquement, pas d'icône dans CleanMyMac */}
        <div className="cmm-brand">
          <span className="cmm-brand-name">CleanMyMac</span>
        </div>

        {NAV.map((g, gi) => (
          <div key={gi} className="cmm-nav-section">
            {g.group && <div className="cmm-nav-group">{g.group}</div>}
            {g.items.map(({ route: r, label }) => (
              <button
                key={r}
                className="nav-item cmm-nav-item"
                aria-current={route === r ? "page" : undefined}
                onClick={() => go(r)}
                title={label}
              >
                <span className="cmm-nav-icon" aria-hidden>{ICONS[r]}</span>
                <span className="cmm-nav-label">{label}</span>
              </button>
            ))}
          </div>
        ))}

        <div className="sidebar-foot">
          v{info.version}
          {demo && <span className="cmm-demo-badge">Demo</span>}
        </div>
      </nav>

      {/* Zone contenu principale */}
      <main className="main">
        <div key={route} style={{ minHeight: "100%" }}>
          {pages[route]}
        </div>
      </main>
    </div>
  );
}
