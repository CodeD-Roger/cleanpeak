import { LINKS, type Link } from "../modules/assistant/chat";
import { BatteryView } from "../modules/battery";
import { AssistantView } from "../modules/assistant";
import "./shell.css";
import { Activity, Sparkles, Archive, FlaskConical, Settings2, TriangleAlert } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState, type CSSProperties, type ReactElement } from "react";
import { api, isTauri } from "../bridge/api";
import type { AppInfo } from "../bridge/types";
import { I18nProvider, detectLocale, translator, useI18n, type Locale } from "../i18n";
import { tree, applications } from "../modules/live/loaders";
import { Dialog } from "../components/ui";
import { Skeleton } from "../components/ui";
import { useReducedMotion, useTier } from "../motion-engine";
import { StoreProvider, useStore, type Route } from "./store";
import { SmartCareView } from "../smart-care";
import { ModuleHeroView } from "../modules-3d/ModuleHeroView";
import { isModuleRoute, type ModuleId } from "../modules-3d/modules";
import { ACCENTS, M3D_ACCENTS } from "../modules/accents";
import { CleanupView } from "../modules/cleanup-peak";
import { Monitor } from "../modules/Monitor";
// Protection, Performances, Applications, Mes fichiers inutiles et Télescope : accueil modèle, puis
// écran branché sur le moteur (src/modules/live). Les vues `*-peak/` de la Vague 3, sans pilote,
// restent sur disque, plus montées (règle projet : ne rien supprimer sans accord).
import { ActivityView, ApplicationsLive, ClutterLive, PerformanceLive, ProtectionLive, SpaceLensLive } from "../modules/live";
import { Recovery } from "../modules/Recovery";
import { Settings } from "../modules/Settings";
import { Sidebar } from "./Sidebar";
import { FILM_EVENT, OpeningFilm, filmDue } from "./OpeningFilm";
import { UpdateProvider, useUpdate } from "./update";
import { ChromeProvider, ViewRoute, useChromeOf } from "../peak/chrome";
import { ROUTE_MODULE } from "../peak/modules";
import { SoonIntroView } from "../peak/SoonIntroView";
import badgeDone from "../peak/assets/misc/badge-done.png";
import "../peak/tokens.css";
import "../peak/peak.css";
import "../peak/motion.css";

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

// ---- Shell modèle ------------------------------------------------

/** Filet de démontage d'une vue sortante si `transitionend` ne vient pas. La chorégraphie
 *  (src/peak/motion.css) et la fin de vie de la vue (opacité, shell.css) sont en CSS. */
const VIEW_FALLBACK_MS = 3000;
/** Arrivée d'une vue : attente + entrée, marge comprise (motion.css). */
const VIEW_FRESH_MS = 800;

/** Vues plein cadre modèle (fond dégradé du module) ; les autres sont des pages Windows classiques. */
const isHero = (r: Route) => r !== "settings" && r !== "recovery" && r !== "monitor";

/** Raccourcis Windows sans équivalent modèle : en haut à droite de la fenêtre. */
const TOOLS: { route: Route; key: string; Icon: typeof Settings2 }[] = [
  { route: "recovery", key: "menu.quarantine", Icon: Archive },
  { route: "monitor", key: "menu.monitor", Icon: Activity },
  { route: "settings", key: "cm.settings", Icon: Settings2 },
];

const MENU_ROUTES: Route[] = ["home", "cleanup", "security", "startup", "apps", "storage", "spacelens", "monitor", "recovery", "settings"];

export function Shell() {
  // Film d'ouverture au tout premier lancement (ou redemandé dans Réglages), puis l'accueil arrive.
  const [film, setFilm] = useState(filmDue);
  useEffect(() => {
    const again = () => setFilm(true);
    window.addEventListener(FILM_EVENT, again);
    return () => window.removeEventListener(FILM_EVENT, again);
  }, []);
  const end = useCallback(() => setFilm(false), []);

  return (
    <ChromeProvider>
      <div style={{ display: film ? "none" : "contents" }}><ShellInner /></div>
      {film && <OpeningFilm onEnd={end} />}
    </ChromeProvider>
  );
}

const remembered = new Set<Route>(["home", "cleanup", "security", "startup", "apps", "storage", "spacelens", "activity", "assistant"]);

function ResultAge({ at }: { at: number }) {
  const { locale } = useI18n();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick(n => n + 1), 15000);
    return () => window.clearInterval(id);
  }, []);
  const minutes = Math.max(0, Math.floor((Date.now() - at) / 60000));
  const age = new Intl.RelativeTimeFormat(locale, { style: "short" }).format(-minutes, "minute");
  return <small data-analysed-at={at}>{locale === "fr" ? minutes ? `Analysé ${age}` : "Analysé à l’instant" : minutes ? `Scanned ${age}` : "Scanned just now"}</small>;
}

function ShellInner() {
  const { route, demo, info, go, analyses } = useStore();
  const { t, locale } = useI18n();
  const [shellError, setShellError] = useState("");
  const [focusApp, setFocusApp] = useState<{id:string}>();
  useEffect(() => {
    if (demo || !info.capabilities.panels) return;
    let gone = false;
    let off: (() => void) | undefined;
    const take = async () => {
      try {
        const request = await api.explorerTake();
        if (!request) return;
        const [verb, value] = request;
        if (verb === "scan") {
          if (analyses.spacelens.snapshot().s === "scanning" || analyses.myclutter.snapshot().s === "scanning") throw new Error(t("ss.busy"));
          go("spacelens");
          analyses.spacelens.start(tree(analyses, "picked", t, locale, true), { restart: true, stop: api.storageCancel });
        } else {
          const data = await analyses.applications.read(applications);
          const app = data?.apps.find(a => a.id === value);
          if (!app || app.uninstall_blocked) throw new Error(app?.uninstall_blocked || t("shell.unknown"));
          setFocusApp({id:value});
          go("apps");
        }
      } catch (e) {
        setShellError(e instanceof Error ? e.message : String(e));
      }
    };
    api.onExplorer(() => void take()).then(f => {
      if (gone) return f();
      off = f;
      void take();
    }).catch(e => setShellError(String(e)));
    return () => { gone = true; off?.(); };
  }, [demo, info.capabilities.panels, analyses, go, t, locale]);
  const reduced = useReducedMotion();
  const { caps } = useTier();
  const chrome = useChromeOf(route);
  const [request, setRequest] = useState<{ topic: Link }>();
  const topic = LINKS.find(link => link === route);
  const { status: updateStatus } = useUpdate();
  // Le menu près de l'horloge ouvre un écran précis (liste fermée, vérifiée aussi par le moteur).
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    api
      .onNavigate((r) => {
        if (MENU_ROUTES.includes(r as Route)) go(r as Route);
      })
      .then((f) => (gone ? f() : (off = f)))
      .catch((e: unknown) => console.error("navigate", e));
    return () => {
      gone = true;
      off?.();
    };
  }, [go]);
  // Les feuilles, les contrôleurs et les cartes d’exécution conservent leur état local.
  // Une fois le fondu terminé, ces vues sont inertes et hors mise en page. Les outils
  // (notamment le moniteur qui sonde le système) restent démontés à la sortie.
  const [views, setViews] = useState<{ route: Route; enter: boolean; fresh?: boolean; hidden?: boolean }[]>([{ route, enter: false }]);
  const active = views.find(v => v.route === route);
  if (!active) setViews([...views, { route, enter: true, fresh: true }]);
  else if (active.hidden) setViews(views.map(v => v === active ? { ...v, hidden: false, enter: true, fresh: true } : v));
  const drop = useCallback((r: Route) => setViews(vs => vs.flatMap(v =>
    v.route !== r ? [v] : remembered.has(r) ? [{ ...v, hidden: true }] : [],
  )), []);
  // « fresh » ne dure que le temps de l'arrivée : ensuite, les écrans du module changent à leur façon.
  useEffect(() => {
    if (!views.some(v => v.fresh)) return;
    const id = window.setTimeout(() => setViews(all => all.map(v => ({ ...v, fresh: false }))), VIEW_FRESH_MS);
    return () => window.clearTimeout(id);
  }, [views]);
  useLayoutEffect(() => {
    const leaving = views.filter(v => !v.hidden && v.route !== route);
    if (!leaving.length) return;
    const id = window.setTimeout(() => leaving.forEach(v => drop(v.route)), reduced ? 0 : VIEW_FALLBACK_MS);
    return () => window.clearTimeout(id);
  }, [views, route, reduced, drop]);

  // Fond de fenêtre : dégradé du module courant, variante accueil ou résultats. Le précédent
  // reste le temps du fondu (jeton --cm-window-dur), puis est retiré.
  const bgKey = `${ROUTE_MODULE[route]}-${chrome.bg ?? "intro"}`;
  const [bgs, setBgs] = useState<string[]>([bgKey]);
  if (bgs[bgs.length - 1] !== bgKey) setBgs([...bgs.filter((k) => k !== bgKey), bgKey]);
  useEffect(() => {
    if (bgs.length < 2) return;
    const id = window.setTimeout(() => setBgs((b) => b.slice(-1)), reduced ? 0 : 700);
    return () => window.clearTimeout(id);
  }, [bgs, reduced]);

  const pages: Record<Route, ReactElement> = {
    home: <SmartCareView />,
    attachments: <ModuleHeroView id="attachments" />,
    trash: <ModuleHeroView id="trash" />,
    threats: <ModuleHeroView id="threats" />,
    privacy: <ModuleHeroView id="privacy" />,
    maintenance: <ModuleHeroView id="maintenance" />,
    optimization: <ModuleHeroView id="optimization" />,
    cleanup: <CleanupView />,
    storage: <ClutterLive />,
    spacelens: <SpaceLensLive />,
    cloud: <SoonIntroView module="cloud" />,
    battery: <BatteryView />,
    activity: <ActivityView />,
    assistant: <AssistantView request={request} />,
    monitor: <Monitor />,
    apps: <ApplicationsLive focusApp={focusApp} />,
    startup: <PerformanceLive />,
    security: <ProtectionLive />,
    recovery: <Recovery />,
    settings: <Settings />,
  };

  // Arrivée de l'accueil au lancement : le moniteur, puis les textes et la barre, puis le bouton.
  const [arriving, setArriving] = useState(!reduced);
  useEffect(() => {
    const id = window.setTimeout(() => setArriving(false), 1800);
    return () => window.clearTimeout(id);
  }, []);

  const railed = !!chrome.rail || !isHero(route);
  const shellStyle = { "--cm-check": `url(${badgeDone})` } as CSSProperties;

  return (
    <div className={`cp-shell cm-at-${ROUTE_MODULE[route]}${railed ? " cm-railed" : ""}${arriving ? " cm-arriving" : ""}${chrome.sheet ? " cm-sheeted" : ""}${chrome.badge === "progress" ? " cm-scanning" : ""}${caps.blur ? "" : " cm-lowfx"}`} style={shellStyle}>
      <div className="cm-bgs" aria-hidden="true">
        {bgs.map((k, i) => (
          <div key={k} className={`cm-bg cm-bg-${k}${i < bgs.length - 1 ? " cm-bg-out" : ""}`} />
        ))}
        <div className="cm-drift" />
      </div>
      {shellError && <Dialog title={t("shell.title")} onClose={() => setShellError("")}
        actions={<button className="btn" onClick={() => setShellError("")}>OK</button>}>{shellError}</Dialog>}
      <Sidebar />
      <header className="cm-titlebar">
        {chrome.back && (
          <button
            type="button"
            className={`cm-back${chrome.back.icon === "restart" ? " cm-back-restart" : ""}`}
            onClick={chrome.back.onClick}
          >
            {chrome.back.icon === "restart" ? (
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M3.2 6.2A5.2 5.2 0 1 1 2.8 9.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M2.6 2.6v3.9h3.9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 10 17" aria-hidden="true">
                <path d="M8 1.5 1.8 8.5 8 15.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
            {chrome.back.label}
          </button>
        )}
        {(chrome.title || chrome.analysedAt) && <span className="cm-wtitle">{chrome.title}
          {chrome.analysedAt && <ResultAge at={chrome.analysedAt} />}
        </span>}
        <nav className="cm-tools" aria-label={t("cm.settings")}>
          {topic && chrome.rail && chrome.badge !== "progress" && (
            <button type="button" className="ai-ask" title={t("ai.ask")} aria-label={t("ai.ask")}
              onClick={() => { setRequest({ topic }); go("assistant"); }}>
              <Sparkles aria-hidden /><span>{t("ai.ask")}</span>
            </button>
          )}
          {TOOLS.map(({ route: r, key, Icon }) => (
            <button
              key={r}
              type="button"
              className={`cm-tool${route === r ? " active" : ""}`}
              aria-current={route === r ? "page" : undefined}
              title={t(key)}
              aria-label={t(key)}
              onClick={() => go(r)}
            >
              <Icon aria-hidden />
              {r === "settings" && updateStatus === "available" && <span className="cp-badge">{t("update.badge")}</span>}
            </button>
          ))}
        </nav>
      </header>
      <main className={`cp-main${isHero(route) ? " cp-main-hero" : ""}`}>
        {views.map(({ route: r, enter, fresh, hidden }) => {
          const hero = isHero(r);
          const leaving = r !== route;
          const accent = isModuleRoute(r) ? M3D_ACCENTS[r as ModuleId] : ACCENTS[r];
          const style = accent ? ({ "--accent": accent } as CSSProperties) : undefined;
          return (
            <div
              key={r}
              className={`cp-view${hero ? " cp-view-hero" : " main"}${enter ? " cp-view-in" : ""}${fresh ? " cp-view-fresh" : ""}${leaving ? " cp-view-out" : ""}`}
              inert={leaving}
              style={hidden ? { ...style, display: "none" } : style}
              onTransitionEnd={(e) => {
                if (leaving && e.target === e.currentTarget && e.propertyName === "opacity") drop(r);
              }}
            >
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
              <ViewRoute route={r}>{pages[r]}</ViewRoute>
            </div>
          );
        })}
      </main>
    </div>
  );
}
