import {
  Activity,
  AppWindow,
  FlaskConical,
  HardDrive,
  Home,
  LifeBuoy,
  Power,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { createContext, useContext, useEffect, useState, type ComponentType, type ReactElement } from "react";
import { api, isTauri } from "../bridge/api";
import type { AppInfo } from "../bridge/types";
import { I18nProvider, detectLocale, useI18n, type Locale } from "../i18n";
import { Logo, Skeleton } from "../components/ui";
import { StoreProvider, useStore, type Route } from "./store";
import { Home as HomePage } from "../modules/Home";
import { Cleanup } from "../modules/Cleanup";
import { Storage } from "../modules/Storage";
import { Monitor } from "../modules/Monitor";
import { Apps } from "../modules/Apps";
import { Startup } from "../modules/Startup";
import { Security } from "../modules/Security";
import { Recovery } from "../modules/Recovery";
import { Settings } from "../modules/Settings";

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
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const locale = localePref ?? detectLocale();
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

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
    return (
      <div className="empty" role="alert">
        {String(fatal instanceof Error ? fatal.message : fatal)}
      </div>
    );
  }
  if (!info) {
    return (
      <div className="page">
        <Skeleton lines={4} />
      </div>
    );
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

const NAV: { group?: string; items: { route: Route; icon: ComponentType<{ "aria-hidden"?: boolean }>; key: string }[] }[] = [
  {
    items: [
      { route: "home", icon: Home, key: "nav.home" },
      { route: "cleanup", icon: Sparkles, key: "nav.cleanup" },
      { route: "storage", icon: HardDrive, key: "nav.storage" },
      { route: "monitor", icon: Activity, key: "nav.monitor" },
    ],
  },
  {
    group: "nav.groupInspect",
    items: [
      { route: "apps", icon: AppWindow, key: "nav.apps" },
      { route: "startup", icon: Power, key: "nav.startup" },
      { route: "security", icon: ShieldCheck, key: "nav.security" },
    ],
  },
  {
    group: "nav.groupMaintain",
    items: [
      { route: "recovery", icon: LifeBuoy, key: "nav.recovery" },
      { route: "settings", icon: SettingsIcon, key: "nav.settings" },
    ],
  },
];

function Shell() {
  const { t } = useI18n();
  const { route, go, demo, info, scan } = useStore();
  const pages: Record<Route, ReactElement> = {
    home: <HomePage />,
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
    <div className="shell">
      <nav className="sidebar" aria-label="Navigation">
        <div className="brand">
          <Logo />
          <span className="brand-name">{t("app.name")}</span>
          <span className="brand-badge">alpha</span>
        </div>
        {NAV.map((g, gi) => (
          <div key={gi}>
            {g.group && <div className="nav-group">{t(g.group)}</div>}
            {g.items.map(({ route: r, icon: Icon, key }) => (
              <button
                key={r}
                className="nav-item"
                aria-current={route === r ? "page" : undefined}
                onClick={() => go(r)}
                title={t(key)}
              >
                <Icon aria-hidden />
                <span>{t(key)}</span>
                {r === "cleanup" && scan.report && scan.report.candidates.length > 0 && (
                  <span className="nav-dot" aria-label={t("home.resultsTitle")} />
                )}
              </button>
            ))}
          </div>
        ))}
        <div className="sidebar-foot">
          {t("app.tagline")}
          <br />v{info.version}
        </div>
      </nav>
      <main className="main">
        {demo && (
          <div className="banner demo" role="status">
            <FlaskConical aria-hidden /> {t("app.demo")}
          </div>
        )}
        {info.engine_error && (
          <div className="banner error" role="alert">
            <TriangleAlert aria-hidden /> {t("app.engineError", { message: info.engine_error })}
          </div>
        )}
        {info.prefs_warning && (
          <div className="banner error" role="alert">
            <TriangleAlert aria-hidden /> {info.prefs_warning}
          </div>
        )}
        <div key={route}>{pages[route]}</div>
      </main>
    </div>
  );
}
