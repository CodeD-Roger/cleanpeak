import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useStore } from "../../app/store";
import { api } from "../../bridge/api";
import { Dialog, ErrorNote } from "../../components/ui";
import { useI18n } from "../../i18n";
import { formatBytes } from "../../lib/format";
import { sidebarIcon } from "../../peak/modules";
import { LINKS } from "./chat";
import { tipsOf, type Readings } from "./health";
import type { Ask } from "./index";

const KEY = "cleanpeak.assistant.ignored";
function loadIgnored(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (Array.isArray(saved)) return saved.filter(id => typeof id === "string");
    return localStorage.getItem("cleanpeak.menu.refused") === "1" ? ["tray"] : [];
  } catch (error) {
    console.warn(KEY, error);
    return [];
  }
}

export function Recommendations({ readings, ask, disabled }: { readings: Readings | null; ask: Ask; disabled: boolean }) {
  const { t, locale } = useI18n();
  const { demo, go, route } = useStore();
  const [page, setPage] = useState(0);
  const [ignored, setIgnored] = useState(loadIgnored);
  const [tray, setTray] = useState<boolean | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (route !== "assistant") return;
    let live = true;
    api.settingsGet().then(s => {
      if (live) setTray(s.tray_available && !s.tray);
    }, e => { if (live) setError(e); });
    return () => { live = false; };
  }, [route]);

  const tips = readings ? tipsOf(readings) : [];
  const cards = tips.map(x => ({
    id: x.id as string, topic: LINKS.find(link => link === x.route), icon: x.icon, action: () => go(x.route), label: t(`as.tip.${x.id}.go`),
    title: t(`as.tip.${x.id}`, { count: x.count ?? 0 }),
    text: t(`as.tip.${x.id}.text`, { size: formatBytes(x.bytes ?? 0, locale) }),
  }));
  if (tray) cards.push({ id: "tray", topic: undefined, icon: "smart-care", title: t("tray.title"), text: t("tray.text"),
    label: t("tray.discover"), action: () => { setError(null); setConfirm(true); } });

  // Une lecture manquante ne prouve pas que le problème est résolu.
  const observed: Record<string, unknown> = {
    tray: tray !== null, scan: readings?.history, quarantine: readings?.quarantine,
    startup: readings?.startup, protection: readings?.security,
    disk: readings?.snap?.disks.find(d => d.is_system),
    drives: readings?.hardware?.drives.length, battery: readings?.hardware?.battery_percent != null,
  };
  const visible = cards.filter(c => !ignored.includes(c.id));
  const index = Math.max(0, Math.min(page, visible.length - 1));
  const count = cards.length - visible.length;
  useEffect(() => {
    const kept = ignored.filter(id => !observed[id] || cards.some(c => c.id === id));
    if (kept.length !== ignored.length) setIgnored(kept);
  });
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(ignored)); }
    catch (e) { setError(e); }
  }, [ignored]);

  function enable() {
    api.traySet(true).then(() => { setConfirm(false); setTray(false); setError(null); }, setError);
  }
  return <>
    {visible.length > 1 && <div className="ai-pages">
      <span>{t("ai.tips")}</span>
      <button aria-label={t("ai.prev")} onClick={() => setPage((index + visible.length - 1) % visible.length)}><ChevronLeft /></button>
      <span aria-live="polite">{index + 1} / {visible.length}</span>
      <button aria-label={t("ai.next")} onClick={() => setPage((index + 1) % visible.length)}><ChevronRight /></button>
    </div>}
    {visible.slice(index, index + 1).map(c => <article className="ai-tip" key={c.id}>
      <img src={sidebarIcon(c.icon, true)} alt="" />
      <div>
        <strong>{c.title}</strong>
        <p>{c.text}</p>
        <div className="ai-actions">
          <button className="lb-btn" onClick={c.action}>{c.label}</button>
          <button disabled={disabled} onClick={() => ask(t("ai.explainTip", { tip: c.title }), c.id === "tray" ? "tray" : c.topic ?? "health", c.text)}>{t("ai.explain")}</button>
          <button onClick={() => setIgnored([...ignored, c.id])}>{t("as.ignore")}</button>
        </div>
      </div>
    </article>)}
    {count > 0 && <button className="ai-restore" onClick={() => setIgnored(ignored.filter(id => !cards.some(c => c.id === id)))}>
      {t(count === 1 ? "ai.one" : "ai.restore", { count })}
    </button>}
    {error && !confirm ? <ErrorNote error={error} /> : null}
    {confirm && <Dialog title={t("tray.title")} onClose={() => setConfirm(false)} actions={<>
      <button className="btn" onClick={() => setConfirm(false)}>{t("tray.later")}</button>
      <button className="btn primary" onClick={enable} disabled={demo}>{t("tray.go")}</button>
    </>}>
      <p>{t("tray.hint")}</p>
      {demo && <p>{t("app.demo")}</p>}
      {error ? <ErrorNote error={error} /> : null}
    </Dialog>}
  </>;
}
