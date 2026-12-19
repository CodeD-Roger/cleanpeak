import { useEffect, useState } from "react";
import { useStore } from "../../app/store";
import { useChrome } from "../../cmm5/chrome";
import { useI18n } from "../../i18n";
import { protectionData } from "../live/loaders";
import { Security } from "../Security";
import { Dashboard } from "./Dashboard";
import { Scanner } from "./Scanner";
import { SystemStage, CoachStage } from "./Stage";
import { SystemSheet, CoachSheet } from "./Guide";
import type { ProtectionData } from "./facts";
import { useMoonlockNavigation, type MoonlockTool } from "./navigation";
import { Vpn } from "./Vpn";

export function MoonlockTools() {
  const { analyses, info, demo } = useStore();
  const { t } = useI18n();
  const { tool, show, busy, setBusy } = useMoonlockNavigation();
  const [data, update] = useState<ProtectionData>(() => analyses.protection.data ?? { security: null, clam: null, clamError: null });
  const [error, setError] = useState<string | null>(null);
  const [locked, lock] = useState(false);
  const [loading, setLoading] = useState(tool !== "vpn" && tool !== "coach" && tool !== "coachList");
  useEffect(() => {
    let alive = true;
    protectionData(analyses, info.capabilities.security).then(d => { if (alive) { update(d); setError(null); } }, (e: unknown) => { if (alive) setError(e instanceof Error ? e.message : String(e)); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [analyses, info.capabilities.security]);
  useEffect(() => () => setBusy(false), [setBusy]);
  const back = () => show(tool === "systemList" ? "system" : tool === "coachList" ? "coach" : tool === "dash" ? null : "dash");
  useChrome({ rail: tool === "scanner" && busy, bg: tool?.startsWith("system") ? "olive" : tool?.startsWith("coach") ? "indigo" : tool === "scanner" ? "plum" : "moon", title: "Protection", badge: busy ? "progress" : "ready", sheet: tool === "systemList" || tool === "coachList" || tool === "all", back: busy || locked ? undefined : { label: t("cm.back"), onClick: back, icon: "chevron" } });
  return <div className="lv ml-tools">
    {demo && <p className="cm-demo" role="status">{t("app.demo")}</p>}
    {error && <p className="ml-tools-error" role="alert">{error}</p>}
    {loading ? <p className="ml-tools-loading" role="status">{t("ml.reading")}</p> : <>
      {tool === "vpn" && <Vpn />}
      {tool === "dash" && <Dashboard data={data} review={key => show(key as MoonlockTool)} onClam={clam => update(d => ({ ...d, clam }))} />}
      {tool === "scanner" && <Scanner data={data} home={back} setBusy={setBusy} lock={lock} />}
      {tool === "system" && <SystemStage list={data.hardening?.list ?? null} onChecked={list => update(d => ({ ...d, hardening: { list, at: Date.now() } }))} review={() => show("systemList")} setBusy={setBusy} />}
      {tool === "systemList" && data.hardening && <SystemSheet list={data.hardening.list} at={data.hardening.at} onChecked={list => update(d => ({ ...d, hardening: { list, at: Date.now() } }))} />}
      {tool === "coach" && <CoachStage open={() => show("coachList")} />}
      {tool === "coachList" && <CoachSheet />}
      {tool === "all" && data.security && <div className="wm cm-sheet" data-sheet><Security initial={data.security}/></div>}
    </>}
  </div>;
}
