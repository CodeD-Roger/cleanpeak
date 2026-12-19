import { BatteryCharging, Cpu, HardDrive, MemoryStick } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../bridge/api";
import type { SystemSnapshot } from "../bridge/types";
import { Bar, ErrorNote, Note, PageHead, Skeleton, Sparkline } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes, formatDuration, percent } from "../lib/format";

const POINTS = 60;

export function Monitor() {
  const { t, locale } = useI18n();
  const [snap, setSnap] = useState<SystemSnapshot | null>(null);
  const [cpu, setCpu] = useState<(number | null)[]>([]);
  const [mem, setMem] = useState<(number | null)[]>([]);
  const [error, setError] = useState<unknown>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const s = await api.systemSnapshot();
        if (!alive.current) return;
        setSnap(s);
        setError(null);
        setCpu((v) => [...v, s.cpu_percent].slice(-POINTS));
        setMem((v) => [...v, percent(s.memory_used, s.memory_total)].slice(-POINTS));
      } catch (e) {
        if (alive.current) setError(e);
      }
      // Rafraîchissement modéré, suspendu quand la fenêtre est masquée.
      if (alive.current) timer = setTimeout(tick, document.hidden ? 10_000 : 2_000);
    };
    void tick();
    return () => {
      alive.current = false;
      clearTimeout(timer);
    };
  }, []);

  const memPct = snap ? percent(snap.memory_used, snap.memory_total) : null;
  return (
    <div className="page">
      {/* Pas d'équivalent modèle : la surveillance n'existe pas dans modèle. Pas d'icône, accent neutre. */}
      <PageHead title={t("monitor.title")} sub={t("monitor.subtitle")} />
      {error ? <ErrorNote error={error} /> : null}
      {!snap ? (
        <Skeleton lines={4} />
      ) : (
        <>
          <div className="grid cols-2">
            <div className="card">
              <div className="stat-label"><Cpu aria-hidden="true" /> {t("monitor.cpu")}</div>
              <div className="stat-value">{snap.cpu_percent != null ? `${snap.cpu_percent.toFixed(0)} %` : t("monitor.measuring")}</div>
              <div className="stat-sub">
                {snap.cpu_brand ?? t("common.unknown")}
                {snap.cpu_cores != null && ` · ${t("monitor.cores", { count: snap.cpu_cores })}`}
              </div>
              <Sparkline values={cpu} label={t("monitor.cpu")} />
            </div>
            <div className="card">
              <div className="stat-label"><MemoryStick aria-hidden="true" /> {t("monitor.memory")}</div>
              <div className="stat-value">{memPct != null ? `${memPct.toFixed(0)} %` : t("common.unavailable")}</div>
              <div className="stat-sub">
                {snap.memory_total != null ? t("monitor.used", { used: formatBytes(snap.memory_used, locale), total: formatBytes(snap.memory_total, locale) }) : ""}
              </div>
              <Sparkline values={mem} label={t("monitor.memory")} />
            </div>
          </div>
          <h2 className="section-title">{t("monitor.disks")}</h2>
          <div className="grid cols-3">
            {snap.disks.map((d) => {
              const used = percent(d.total - d.available, d.total);
              return (
                <div className="card" key={d.mount}>
                  <div className="stat-label">
                    <HardDrive aria-hidden="true" /> {d.mount} {d.label && <span className="faint">{d.label}</span>}
                  </div>
                  <div className="stat-value">{formatBytes(d.available, locale)}</div>
                  <div className="stat-sub">
                    {t("home.diskFree", { free: formatBytes(d.available, locale), total: formatBytes(d.total, locale) })}
                    {d.is_system && ` · ${t("monitor.system")}`}
                    {d.removable && ` · ${t("monitor.removable")}`}
                    {d.file_system && ` · ${d.file_system}`}
                  </div>
                  <Bar value={used} warn={used != null && used > 90} />
                </div>
              );
            })}
          </div>
          <h2 className="section-title">{t("monitor.battery")}</h2>
          <div className="card">
            {snap.battery ? (
              <>
                <div className="stat-label"><BatteryCharging aria-hidden="true" /> {t("monitor.battery")}</div>
                <div className="stat-value">{snap.battery.percent != null ? `${snap.battery.percent} %` : t("common.unknown")}</div>
                <div className="stat-sub">
                  {snap.battery.charging ? t("monitor.charging") : snap.battery.on_ac ? t("monitor.onAc") : snap.battery.on_ac === false ? t("monitor.onBattery") : ""}
                </div>
                <Bar value={snap.battery.percent} warn={(snap.battery.percent ?? 100) < 15} />
              </>
            ) : (
              <span className="muted">{t("monitor.noBattery")}</span>
            )}
          </div>
          <p className="faint" style={{ marginTop: 24 }}>
            {snap.os_name} {snap.os_version}
            {snap.uptime_secs != null && ` · ${t("monitor.uptime", { time: formatDuration(snap.uptime_secs, locale) })}`}
          </p>
          <Note>{t("monitor.noPlacebo")}</Note>
        </>
      )}
    </div>
  );
}
