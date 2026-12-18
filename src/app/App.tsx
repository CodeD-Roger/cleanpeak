import "./shell.css";
import { FlaskConical, TriangleAlert } from "lucide-react";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { api, isTauri } from "../bridge/api";
import type { AppInfo } from "../bridge/types";
import { I18nProvider, detectLocale, translator, useI18n, type Locale } from "../i18n";
import { Skeleton } from "../components/ui";
import { useReducedMotion } from "../motion-engine";
import { StoreProvider, useStore, type Route } from "./store";
import { SmartCareView } from "../smart-care";
import { paintGradient } from "../smart-scan/gradient";
import { ModuleHeroView } from "../modules-3d/ModuleHeroView";
import { isModuleRoute, type ModuleId } from "../modules-3d/modules";
import { ACCENTS, M3D_ACCENTS } from "../modules/accents";
import { CleanupView } from "../modules/cleanup-cmm5";
// Storage.tsx (explorateur par dossier via api.storageScan) conservé en place mais plus monté :
// la route `storage` affiche désormais la vue My Clutter CMM 5 §6 (Vague 6).
import { StorageView } from "../modules/storage-cmm5";
import { Monitor } from "../modules/Monitor";
// Apps.tsx conservé en place mais plus monté : la route `apps` affiche désormais
// la vue Applications CMM 5 §5 (Vague 3). Apps.tsx reste pour d'éventuels composants
// réutilisables (règle projet : ne pas supprimer sans accord).
import { ApplicationsView } from "../modules/applications-cmm5";
// Startup.tsx conservé en place (fonction `openPanel("startup_apps")` toujours exposée
// par le repli de PerformanceView) mais plus monté : la route `startup` affiche désormais
// la vue Performances CMM 5 §4 (Vague 3).
import { PerformanceView } from "../modules/performance-cmm5";
import { ProtectionView } from "../modules/protection-cmm5";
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

/** Filet de démontage d'une vue sortante si `transitionend` ne vient pas. La transition elle-même
 *  (490 ms EaseInEaseOut, fabrique 4 × CABasicAnimation 0,49 s du binaire CMM) est dans shell.css. */
const VIEW_FALLBACK_MS = 3000;

/** Vues plein cadre (fond dégradé, scène) : l'accueil et les modules en volume. */
const isHero = (r: Route) => r === "home" || isModuleRoute(r);

function Shell() {
  const { route, demo, info } = useStore();
  const { t } = useI18n();
  const reduced = useReducedMotion();
  // Vues montées, dans l'ordre d'insertion : la vue courante et celles qui sortent. Une vue qui
  // sort reste le temps du fondu enchaîné, puis est démontée ; y revenir pendant ce temps la
  // reprend telle quelle. `enter` : insérée par une navigation (pas d'entrée au démarrage).
  const [views, setViews] = useState(() => [{ route, enter: false }]);
  if (!views.some((v) => v.route === route)) setViews([...views, { route, enter: true }]);
  // Démontage à la fin réelle du fondu (`transitionend`) : la transition CSS ne part qu'à la
  // première image après le commit, parfois bien plus tard qu'un minuteur (montage d'une scène
  // WebGL). Filet si l'événement ne vient pas (transition annulée, déjà invisible) : 3 s ;
  // mouvement réduit : tout de suite. Effet de mise en page : réarmé dans le même commit que la route.
  const drop = (r: Route) => setViews((vs) => vs.filter((v) => v.route !== r));
  useLayoutEffect(() => {
    if (views.length < 2) return;
    const id = window.setTimeout(
      () => setViews((vs) => vs.filter((v) => v.route === route)),
      reduced ? 0 : VIEW_FALLBACK_MS,
    );
    return () => window.clearTimeout(id);
  }, [views, route, reduced]);
  // Fond commun des vues plein cadre (le même que .ss-bg), peint une fois : c'est lui que
  // découvrent le fondu enchaîné et la réduction quand la vue courante est plein cadre.
  const backdrop = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (backdrop.current) paintGradient(backdrop.current);
  }, []);

  const pages: Record<Route, ReactElement> = {
    home: <SmartCareView />,
    attachments: <ModuleHeroView id="attachments" />,
    trash: <ModuleHeroView id="trash" />,
    threats: <ModuleHeroView id="threats" />,
    privacy: <ModuleHeroView id="privacy" />,
    maintenance: <ModuleHeroView id="maintenance" />,
    optimization: <ModuleHeroView id="optimization" />,
    cleanup: <CleanupView />,
    storage: <StorageView />,
    monitor: <Monitor />,
    apps: <ApplicationsView />,
    startup: <PerformanceView />,
    security: <ProtectionView />,
    recovery: <Recovery />,
    settings: <Settings />,
  };

  return (
    <div className="cp-shell">
      <Sidebar />
      <main className={`cp-main${isHero(route) ? " cp-main-hero" : ""}`}>
        <canvas ref={backdrop} className="cp-backdrop" aria-hidden="true" />
        {views.map(({ route: r, enter }) => {
          const hero = isHero(r);
          const leaving = r !== route;
          // Phase 6, Tâche 7 : accent CMM X (`moduleGlowColor`) exposé à la vue en variable CSS.
          // Boutons, barres et pastilles de la page lisent `--accent` pour prendre la teinte
          // du module (System Junk bleu, LAOF orange, Trash rouge…).
          const accent = isModuleRoute(r) ? M3D_ACCENTS[r as ModuleId] : ACCENTS[r];
          const style = accent ? ({ "--accent": accent } as CSSProperties) : undefined;
          return (
            <div
              key={r}
              className={`cp-view${hero ? " cp-view-hero" : " main"}${enter ? " cp-view-in" : ""}${leaving ? " cp-view-out" : ""}`}
              inert={leaving}
              style={style}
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
              {pages[r]}
            </div>
          );
        })}
      </main>
    </div>
  );
}
