// Menu près de l'horloge (démonstration, 18 min 34 s). Fenêtre à part, sans le reste de l'application :
// lectures seules ; toute action ouvre l'écran correspondant. Aucune mesure quand le menu est masqué.

import { BatteryMedium, Cpu, HardDrive, MemoryStick, Rocket, Settings2, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api, isTauri } from "../../bridge/api";
import type { Route } from "../../app/store";
import type { SystemSnapshot } from "../../bridge/types";
import { sidebarIcon } from "../../cmm5/modules";
import { I18nProvider, detectLocale, useI18n, type Locale } from "../../i18n";
import { formatBytes } from "../../lib/format";
import { checksOf, levelOf, tipsOf, type Readings } from "../assistant/health";
import { activeAntivirus } from "../live/facts";
import { diskHealth } from "../live/Activity";
import { securityLevel } from "../Home";
import "./menu.css";

const TICK = 2000;

export function MenuPopup() {
  const [locale, setLocale] = useState<Locale>(detectLocale);
  const readLocale = useCallback(() => {
    api
      .appInfo()
      .then((i) => setLocale(i.locale === "fr" || i.locale === "en" ? i.locale : detectLocale()))
      .catch((e: unknown) => console.error("app_info", e));
  }, []);
  return (
    <I18nProvider locale={locale}>
      <Popup onShown={readLocale} />
    </I18nProvider>
  );
}

function Popup({ onShown }: { onShown: () => void }) {
  const { t, locale } = useI18n();
  const [r, setR] = useState<Readings | null>(null);
  const [snap, setSnap] = useState<SystemSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const shown = useRef(!isTauri());
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  useEffect(() => {
    let live = true;
    let off: (() => void) | undefined;
    let timer: number | undefined;
    const tick = () => {
      window.clearTimeout(timer);
      if (!live || !shown.current) return;
      api
        .systemSnapshot()
        .then((s) => live && setSnap(s), (e: unknown) => live && fail(e))
        .finally(() => {
          if (live && shown.current) timer = window.setTimeout(tick, TICK);
        });
    };
    const show = () => {
      shown.current = true;
      setError(null);
      setMore(false);
      onShown();
      tick();
      const read = <T,>(p: Promise<T>): Promise<T | null> =>
        p.catch((e: unknown) => {
          if (live) fail(e);
          return null;
        });
      void api
        .appInfo()
        .then(({ capabilities: c }) =>
          Promise.all([
            read(api.historyList()),
            read(api.quarantineList()),
            c.security ? read(api.securityStatus()) : undefined,
            c.startup ? read(api.startupList()) : undefined,
          ]),
        )
        .then(([history, quarantine, security, startup]) => live && setR({ snap: null, history, quarantine, security, startup }))
        .catch((e: unknown) => live && fail(e));
    };
    const hide = () => {
      if (isTauri()) shown.current = false;
    };
    window.addEventListener("blur", hide);
    api
      .onMenuShown(show)
      .then((f) => {
        if (!live) return f();
        off = f;
        // Ouvert avant d'être prêt à écouter : le signal est passé, la fenêtre a déjà le focus.
        if (document.hasFocus()) show();
      })
      .catch(fail);
    if (shown.current) show();
    return () => {
      live = false;
      window.clearTimeout(timer);
      window.removeEventListener("blur", hide);
      off?.();
    };
  }, [onShown]);

  const open = (route: Route) => api.menuOpen(route).catch(fail);
  const all: Readings | null = r && { ...r, snap };
  // « Excellent » attend toutes les lectures : sans mesure du PC, rien n'est annoncé.
  const level = all && snap ? levelOf(checksOf(all)) : null;
  const tip = all && snap ? tipsOf(all)[0] : undefined;
  const disk = diskHealth(snap);
  const mem = snap?.memory_total && snap.memory_used != null ? snap.memory_used / snap.memory_total : null;
  const pct = (x: number) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(x);
  const sec = r?.security;
  return (
    <main className={`mn mn-${level ?? "loading"}`}>
      <header>
        <h1>
          {t("mn.health")} <b>{level ? t(`as.level.${level}`) : t("as.reading")}</b>
        </h1>
      </header>
      <div className="mn-grid">
        {sec !== undefined && (
          <Card wide icon={<ShieldCheck aria-hidden />} title={sec ? t(`cm.care.pr.${securityLevel(sec)}`) : t("mn.protection")} text={sec ? (activeAntivirus(sec)[0] ?? t("mn.protection")) : t(r ? "mn.unread" : "as.reading")} action={t("mn.details")} onClick={() => void open("security")} />
        )}
        <Card icon={<HardDrive aria-hidden />} title={disk?.mount ?? t("mn.disk")} text={disk ? t("mn.free", { size: formatBytes(disk.total - disk.used, locale) }) : "—"} bar={disk ? disk.used / disk.total : undefined} action={t("mn.clean")} onClick={() => void open("cleanup")} />
        <Card icon={<MemoryStick aria-hidden />} title={t("mn.memory")} text={mem === null ? "—" : t("mn.used", { percent: pct(mem) })} bar={mem ?? undefined} action={t("mn.details")} onClick={() => void open("monitor")} />
        <Card icon={<Cpu aria-hidden />} title={t("mn.cpu")} text={snap?.cpu_percent == null ? "—" : t("mn.used", { percent: pct(snap.cpu_percent / 100) })} bar={snap?.cpu_percent == null ? undefined : snap.cpu_percent / 100} action={t("mn.details")} onClick={() => void open("monitor")} />
        {snap?.battery?.percent != null ? (
          <Card icon={<BatteryMedium aria-hidden />} title={t("mn.battery")} text={pct(snap.battery.percent / 100)} bar={snap.battery.percent / 100} action={t("mn.details")} onClick={() => void open("monitor")} />
        ) : (
          <Card icon={<Rocket aria-hidden />} title={t("mn.startup")} text={r?.startup ? String(r.startup.filter((e) => e.enabled === true).length) : "—"} action={t("mn.details")} onClick={() => void open("startup")} />
        )}
        {tip && (
          <section className="mn-tip">
            <img src={sidebarIcon(tip.icon, true)} alt="" draggable={false} />
            <div>
              <small>{t("mn.tip")}</small>
              <h2>{t(`as.tip.${tip.id}`, { count: tip.count ?? 0 })}</h2>
            </div>
            <button type="button" onClick={() => void open(tip.route)}>
              {t(`as.tip.${tip.id}.go`)}
            </button>
          </section>
        )}
      </div>
      {error && (
        <p className="mn-error" role="alert">
          {error}
        </p>
      )}
      <footer>
        <button type="button" className="mn-open" onClick={() => void open("home")}>
          {t("mn.open")}
        </button>
        <div className="mn-more">
          <button type="button" aria-label={t("mn.more")} aria-expanded={more} onClick={() => setMore((m) => !m)}>
            <Settings2 aria-hidden />
          </button>
          {more && (
            <ul role="list">
              <li>
                <button type="button" onClick={() => void open("settings")}>
                  {t("cm.settings")}
                </button>
              </li>
              <li>
                <button type="button" onClick={() => void api.menuQuit().catch(fail)}>
                  {t("mn.quit")}
                </button>
              </li>
            </ul>
          )}
        </div>
      </footer>
    </main>
  );
}

function Card({ icon, title, text, bar, action, onClick, wide }: { icon: ReactNode; title: string; text: string; bar?: number; action: string; onClick: () => void; wide?: boolean }) {
  return (
    <section className={`mn-card${wide ? " mn-wide" : ""}`}>
      {icon}
      <h2 title={title}>{title}</h2>
      <p>{text}</p>
      {bar !== undefined && (
        <i aria-hidden="true">
          <i style={{ width: `${Math.min(100, Math.max(0, bar * 100))}%` }} />
        </i>
      )}
      <button type="button" onClick={onClick} aria-label={`${action} : ${title}`}>
        {action}
      </button>
    </section>
  );
}
