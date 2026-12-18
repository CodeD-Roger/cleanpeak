// Assistant (démonstration, 17 min 46 s) : à gauche la santé du PC dans son anneau lumineux, à droite les
// recommandations ; « Parfait ! Aucune recommandation » quand rien ne justifie d'en faire.

import { ChevronDown } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { api } from "../../bridge/api";
import { useStore } from "../../app/store";
import { Dialog, ErrorNote } from "../../components/ui";
import { useChrome } from "../../cmm5/chrome";
import { sidebarIcon } from "../../cmm5/modules";
import { useI18n } from "../../i18n";
import { formatBytes } from "../../lib/format";
import { checksOf, levelOf, tipsOf, type Readings } from "./health";
import "./assistant.css";

export function AssistantView() {
  const { t, locale } = useI18n();
  const { info, demo, go } = useStore();
  const [r, setR] = useState<Readings | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [why, setWhy] = useState(false);
  // Le menu près de l'horloge se propose une fois ; refusé, il reste dans Réglages.
  const [menu, setMenu] = useState<"no" | "tip" | "ask">("no");
  const [menuError, setMenuError] = useState<unknown>(null);
  useChrome({ rail: true, bg: "results", title: t("as.title") });
  useEffect(() => {
    if (menuDismissed()) return;
    let live = true;
    api
      .settingsGet()
      .then((s) => live && s.tray_available && !s.tray && setMenu("tip"))
      .catch((e: unknown) => console.error("settings_get", e));
    return () => {
      live = false;
    };
  }, []);
  const refuseMenu = () => {
    dismissMenu();
    setMenu("no");
  };
  const enableMenu = () => {
    setMenuError(null);
    api.traySet(true).then(() => setMenu("no"), setMenuError);
  };

  useEffect(() => {
    let live = true;
    const failed: string[] = [];
    const read = <T,>(p: Promise<T>): Promise<T | null> =>
      p.catch((e: unknown) => {
        failed.push(e instanceof Error ? e.message : String(e));
        return null;
      });
    const c = info.capabilities;
    void Promise.all([
      read(api.systemSnapshot()),
      read(api.historyList()),
      read(api.quarantineList()),
      c.security ? read(api.securityStatus()) : undefined,
      c.startup ? read(api.startupList()) : undefined,
    ]).then(([snap, history, quarantine, security, startup]) => {
      if (!live) return;
      setR({ snap, history, quarantine, security, startup });
      setErrors(failed);
    });
    return () => {
      live = false;
    };
  }, [info.capabilities]);

  const checks = r ? checksOf(r) : [];
  const level = r ? levelOf(checks) : null;
  const tips = r ? tipsOf(r).filter((x) => !closed.has(x.id)) : [];

  return (
    <section className={`as as-${level ?? "loading"}`} aria-labelledby="as-health">
      {demo && (
        <p className="cm-demo" role="status">
          {t("app.demo")}
        </p>
      )}
      <div className="as-main mv">
        <div className="as-ring" aria-hidden="true">
          <i />
          <i />
          <i />
          <svg viewBox="0 0 120 70">
            <defs>
              <linearGradient id="as-pc" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#2b4bd8" />
                <stop offset="1" stopColor="#38c9ff" />
              </linearGradient>
            </defs>
            <rect x="22" y="4" width="76" height="50" rx="6" fill="#10143a" stroke="url(#as-pc)" strokeWidth="3" />
            <path d="M25 12a5 5 0 0 1 5-5h60a5 5 0 0 1 5 5v39H25z" fill="url(#as-pc)" opacity=".85" />
            <path d="M8 56h104l-5 7a5 5 0 0 1-4 2H17a5 5 0 0 1-4-2z" fill="url(#as-pc)" />
          </svg>
          <b>{r?.snap?.os_name ?? ""}</b>
        </div>
        <div className="as-text" aria-live="polite">
          <h1 id="as-health">{t("as.health")}</h1>
          <p className="as-level">
            <strong>{level ? t(`as.level.${level}`) : t("as.reading")}</strong>
            {level && (
              <button type="button" aria-expanded={why} aria-controls="as-why" onClick={() => setWhy((w) => !w)}>
                {t("as.why")}
                <ChevronDown aria-hidden />
              </button>
            )}
          </p>
          {why ? (
            <ul id="as-why" role="list">
              {checks.map((c) => (
                <li key={c.id} className={`as-c-${c.state}`}>
                  {t(`as.check.${c.id}`)}
                  <span>{t(`as.state.${c.state}`)}</span>
                </li>
              ))}
            </ul>
          ) : (
            level && <p id="as-why">{t(`as.level.${level}.text`)}</p>
          )}
          {errors.length > 0 && (
            <p className="as-error" role="alert">
              {t("as.partial", { message: errors[0] })}
            </p>
          )}
        </div>
      </div>
      <div className="as-side mv" style={{ "--mv-i": 1 } as CSSProperties}>
        {tips.length > 0 || menu !== "no" ? (
          <ul role="list">
            {tips.map((x) => (
              <li key={x.id}>
                <img src={sidebarIcon(x.icon, true)} alt="" draggable={false} />
                <div>
                  <h2>{t(`as.tip.${x.id}`, { count: x.count ?? 0 })}</h2>
                  <p>{t(`as.tip.${x.id}.text`, { size: formatBytes(x.bytes ?? 0, locale) })}</p>
                  <footer>
                    <button type="button" className="as-flat" onClick={() => setClosed((c) => new Set(c).add(x.id))}>
                      {t("as.ignore")}
                    </button>
                    <button type="button" className="lb-btn" onClick={() => go(x.route)}>
                      {t(`as.tip.${x.id}.go`)}
                    </button>
                  </footer>
                </div>
              </li>
            ))}
            {menu !== "no" && (
              <li>
                <img src={sidebarIcon("smart-care", true)} alt="" draggable={false} />
                <div>
                  <h2>{t("tray.title")}</h2>
                  <p>{t("tray.text")}</p>
                  <footer>
                    <button type="button" className="as-flat" onClick={refuseMenu}>
                      {t("as.ignore")}
                    </button>
                    <button type="button" className="lb-btn" onClick={() => setMenu("ask")}>
                      {t("tray.discover")}
                    </button>
                  </footer>
                </div>
              </li>
            )}
          </ul>
        ) : (
          r &&
          // Sans l'essentiel des lectures, « aucune recommandation » ne voudrait rien dire.
          (errors.length === 0 ? (
            <div className="as-none">
              <svg viewBox="0 0 96 96" aria-hidden="true">
                <defs>
                  <linearGradient id="as-hand" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#ffffff" />
                    <stop offset="1" stopColor="#c8b5f5" />
                  </linearGradient>
                </defs>
                <rect x="10" y="46" width="22" height="38" rx="9" fill="#a98ee6" />
                <path d="M34 48c10-6 14-16 15-30 1-9 15-9 16 2 1 8-1 14-3 20h17c8 0 11 8 7 13 4 4 3 10-1 12 2 5 0 9-4 11 0 6-4 9-10 9H50c-7 0-12-3-16-5z" fill="url(#as-hand)" />
              </svg>
              <h2>{t(closed.size ? "as.none.ignored" : "as.none")}</h2>
              <p>{t(closed.size ? "as.none.ignoredText" : "as.none.text")}</p>
            </div>
          ) : (
            <p className="as-none">{t("as.noneUnknown")}</p>
          ))
        )}
      </div>
      {menu === "ask" && (
        <Dialog
          title={t("tray.title")}
          onClose={() => setMenu("tip")}
          actions={
            <>
              <button className="btn" onClick={() => setMenu("tip")}>
                {t("tray.later")}
              </button>
              <button className="btn primary" onClick={enableMenu} disabled={demo}>
                {t("tray.go")}
              </button>
            </>
          }
        >
          <p>{t("tray.hint")}</p>
          {menuError ? <ErrorNote error={menuError} /> : null}
        </Dialog>
      )}
    </section>
  );
}

const MENU_KEY = "cmm.menu.refused";
function menuDismissed(): boolean {
  try {
    return localStorage.getItem(MENU_KEY) === "1";
  } catch (e) {
    console.warn("préférence illisible", e);
    return false;
  }
}
function dismissMenu() {
  try {
    localStorage.setItem(MENU_KEY, "1");
  } catch (e) {
    console.warn("préférence non enregistrée", e);
  }
}
