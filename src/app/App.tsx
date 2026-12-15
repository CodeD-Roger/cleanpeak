import "../cmm/cmm.css";
import { createContext, useContext, useEffect, useState, type ReactElement } from "react";
import { api, isTauri } from "../bridge/api";
import type { AppInfo } from "../bridge/types";
import { I18nProvider, detectLocale, useI18n, type Locale } from "../i18n";
import { Skeleton } from "../components/ui";
import { StoreProvider, useStore, type Route } from "./store";
import { SmartScan } from "../cmm/SmartScan";
import {
  SystemJunk, Mail, Photos, Trash, Laof,
  Malware, Privacy, Maintenance, Optimization,
  Apps, Updater, Extensions, Files, Shredder,
} from "../cmm/modules";
import { MODULE_ICONS } from "../cmm/icons";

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

// ---- Navigation — 15 modules CleanMyMac X (specs ModulesListWindowController) ---

// Structure exacte de la sidebar extraite du NIB (ordre + groupes)
const NAV: { group?: string; separator?: true; items: { route: Route; label: string }[] }[] = [
  {
    items: [
      { route: "home", label: "Smart Scan" },
    ],
  },
  {
    separator: true,
    items: [
      { route: "system-junk",  label: "System Junk" },
      { route: "mail",         label: "Mail Attachments" },
      { route: "photos",       label: "Photo Junk" },
      { route: "trash",        label: "Trash Bins" },
      { route: "laof",         label: "Large & Old Files" },
    ],
  },
  {
    group: "Protection",
    items: [
      { route: "malware",  label: "Malware Removal" },
      { route: "privacy",  label: "Privacy" },
    ],
  },
  {
    group: "Speed",
    items: [
      { route: "maintenance",  label: "Maintenance" },
      { route: "optimization", label: "Optimization" },
    ],
  },
  {
    group: "Files",
    items: [
      { route: "apps",       label: "Applications" },
      { route: "updater",    label: "Updater" },
      { route: "extensions", label: "Extensions" },
      { route: "files",      label: "File Manager" },
      { route: "shredder",   label: "Shredder" },
    ],
  },
];

// ---- Shell -------------------------------------------------------------

function NavIcon({ route, active }: { route: Route; active: boolean }) {
  const src = MODULE_ICONS[route];
  return (
    <span className="cmm-nav-icon" aria-hidden>
      <img
        src={src}
        width={22}
        height={22}
        alt=""
        style={{
          borderRadius: "22%",
          objectFit: "contain",
          opacity: active ? 1 : 0.75,
          transition: "opacity 160ms",
        }}
      />
    </span>
  );
}

function Shell() {
  const { t } = useI18n();
  const { route, go, demo, info } = useStore();

  const pages: Record<Route, ReactElement> = {
    home:         <SmartScan />,
    "system-junk": <SystemJunk />,
    mail:         <Mail />,
    photos:       <Photos />,
    trash:        <Trash />,
    laof:         <Laof />,
    malware:      <Malware />,
    privacy:      <Privacy />,
    maintenance:  <Maintenance />,
    optimization: <Optimization />,
    apps:         <Apps />,
    updater:      <Updater />,
    extensions:   <Extensions />,
    files:        <Files />,
    shredder:     <Shredder />,
  };

  return (
    <div className="shell">
      {/* Sidebar 185 px — specs ModulesListWindowController NIB */}
      <nav className="sidebar cmm-sidebar" aria-label={t("app.name")}>
        {/* En-tête : nom app uniquement, pas de barre de titre (NSWindowTitle=false) */}
        <div className="cmm-brand">
          <span className="cmm-brand-name">CleanMyMac</span>
        </div>

        {NAV.map((section, si) => (
          <div key={si} className="cmm-nav-section">
            {section.separator && <div className="cmm-nav-separator" aria-hidden />}
            {section.group && <div className="cmm-nav-group">{section.group}</div>}
            {section.items.map(({ route: r, label }) => (
              <button
                key={r}
                className={`nav-item cmm-nav-item${route === r ? " active" : ""}`}
                aria-current={route === r ? "page" : undefined}
                onClick={() => go(r)}
                title={label}
              >
                <NavIcon route={r} active={route === r} />
                <span className="cmm-nav-label">{label}</span>
              </button>
            ))}
          </div>
        ))}

        <div className="sidebar-foot">
          v{info.version}
          {demo && <span className="cmm-demo-badge"> Demo</span>}
        </div>
      </nav>

      {/* Zone contenu principale */}
      <main className="main">
        <div
          key={route}
          style={{
            minHeight: "100%",
            opacity: 1,
            animation: "cmm-fadein 490ms cubic-bezier(0.65,0,0.35,1)",
          }}
        >
          {pages[route]}
        </div>
      </main>
    </div>
  );
}
