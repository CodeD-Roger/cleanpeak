import { useMoonlockNavigation } from "./navigation";
import { MoonlockTools } from "./Tools";
import { useAnalysis } from "../../app/analyses";
import { protectionData } from "../live/loaders";
// Module Protection : accueil CleanMyMac 5, puis tableau de bord et analyse au dessin de Moonlock
// (accord MacPaw : reprise visuelle ; aucun code ni fichier de Moonlock), sur les lectures de Windows,
// Microsoft Defender et ClamAV.

import { useRef, useState } from "react";
import { api } from "../../bridge/api";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { LiveModule } from "../live/LiveModule";
import { Security } from "../Security";
import { Dashboard } from "./Dashboard";
import { protectionLevel, type ProtectionData } from "./facts";
import { CoachSheet, SystemSheet } from "./Guide";
import { DevicesSheet, ProtectionBoard } from "./ProtectionBoard";
import { ScanConfig, readPrefs } from "./ScanType";
import { Scanner } from "./Scanner";
import { CoachStage, SystemStage } from "./Stage";
import "./moonlock.css";

export function ProtectionLive() {
  const { t } = useI18n();
  const { analyses, info, demo, startScan, scan, planExpired } = useStore();
  const [config, setConfig] = useState(false);
  /** L'analyse du nettoyage en cours a été lancée d'ici : Stop ne coupe jamais celle d'un autre écran. */
  const mine = useRef(false);
  const restart = useAnalysis(analyses.protection).s === "results";
  const windows = info.capabilities.security;
  const moon = useMoonlockNavigation();
  if (moon.tool) return <MoonlockTools />;
  return (
    <>
    <LiveModule<ProtectionData>
      entry={analyses.protection}
      module="protection"
      hero="protection"
      available
      scanTitle={t(windows ? "cm.live.pr.scanning" : "ml.reading")}
      intro={
        <button type="button" className="pb-conf" onClick={() => setConfig(true)}>
          {t("pb.configure")}
        </button>
      }
      sceneBg={(k) => (k.startsWith("system") ? "olive" : k.startsWith("coach") ? "indigo" : (k === "scanner" || k === "dashScanner") ? "plum" : "moon")}
      parent={{ dashScanner: "dash", systemList: "system", coachList: "coach", system: "dash", coach: "dash", all: "dash" }}
      stop={async () => {
        if (mine.current) await api.scanCancel();
      }}
      load={async (_progress, show) => {
        // Caches des navigateurs : l'analyse du nettoyage, partagée ; reprise telle quelle si elle est valable.
        const sweep = (demo || info.capabilities.cleanup) && (!scan.report || planExpired()) ? startScan() : null;
        mine.current = sweep !== null && scan.status !== "running";
        const out = await protectionData(analyses, windows, restart);
        if (sweep) show(out);
        const result = await sweep;
        if (result === "error" || result === "busy") out.privacyErrors?.push(t("cm.sc.errorTitle"));
        mine.current = false;
        return out;
      }}
      alert={(d) => protectionLevel(d) !== "ok"}
      results={(d, review, update, run) => <ProtectionBoard data={d} review={(key) => key === "dash" || key === "scanner" ? moon.show(key) : review(key)} update={update} run={run} />}
      scene={(d, key, ctl) => {
        if (key === "dash") return <Dashboard data={d} review={(to) => ctl.show(to === "scanner" ? "dashScanner" : to)} onClam={(clam) => ctl.update((x) => ({ ...x, clam, clamError: null }))} />;
        if (key === "scanner" || key === "dashScanner") return <Scanner data={d} home={ctl.back} setBusy={ctl.setBusy} lock={ctl.lock} />;
        if (key === "system") return <SystemStage list={d.hardening?.list ?? null} onChecked={(list) => ctl.update((x) => ({ ...x, hardening: { list, at: Date.now() } }))} review={() => ctl.show("systemList")} setBusy={ctl.setBusy} />;
        return key === "coach" ? <CoachStage open={() => ctl.show("coachList")} /> : null;
      }}
      detail={(d, key, update, ctl) => {
        if (key === "camera" || key === "microphone") return <DevicesSheet list={d.permissions ?? []} active={key} onActive={ctl.show} />;
        if (key === "coachList") return <CoachSheet />;
        if (key === "systemList" && d.hardening) return <SystemSheet list={d.hardening.list} at={d.hardening.at} onChecked={(list) => update((x) => ({ ...x, hardening: { list, at: Date.now() } }))} />;
        return d.security ? (
          <div className="wm cm-sheet" data-sheet>
            <Security initial={d.security} />
          </div>
        ) : null;
      }}
    />
    {config && <ScanConfig choice={readPrefs().choice ?? "defender"} onClose={() => setConfig(false)} />}
    </>
  );
}
