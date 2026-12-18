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
  const { info, demo, startScan, scan, planExpired } = useStore();
  const [config, setConfig] = useState(false);
  /** L'analyse du nettoyage en cours a été lancée d'ici : Stop ne coupe jamais celle d'un autre écran. */
  const mine = useRef(false);
  const windows = info.capabilities.security;
  return (
    <>
    <LiveModule<ProtectionData>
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
        // ClamAV est un second avis : son échec s'affiche, il n'efface pas l'état de Windows.
        const clam = api.clamavStatus().then(
          (c) => ({ clam: c, clamError: null }),
          (e: unknown) => ({ clam: null, clamError: e instanceof Error ? e.message : String(e) }),
        );
        const privacyErrors: string[] = [];
        const optional = <X,>(p: Promise<X>) =>
          p.catch((e: unknown) => {
            privacyErrors.push(e instanceof Error ? e.message : String(e));
            return null;
          });
        const permissions = windows ? optional(api.privacyPermissions()) : null;
        const recent = windows ? optional(api.recentStatus()) : null;
        // Caches des navigateurs : l'analyse du nettoyage, partagée ; reprise telle quelle si elle est valable.
        const sweep = (demo || info.capabilities.cleanup) && (!scan.report || planExpired()) ? startScan() : null;
        mine.current = sweep !== null && scan.status !== "running";
        const security = windows ? await api.securityStatus() : null;
        const out = { security, ...(await clam), permissions: await permissions, recent: await recent, privacyErrors };
        if (sweep) show(out);
        if ((await sweep) === "error") privacyErrors.push(t("cm.sc.errorTitle"));
        return out;
      }}
      alert={(d) => protectionLevel(d) !== "ok"}
      results={(d, review, update, run) => <ProtectionBoard data={d} review={review} update={update} run={run} />}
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
