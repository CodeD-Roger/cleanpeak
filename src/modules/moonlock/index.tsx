// Module Protection : accueil CleanMyMac 5, puis tableau de bord et analyse au dessin de Moonlock
// (accord MacPaw : reprise visuelle ; aucun code ni fichier de Moonlock), sur les lectures de Windows,
// Microsoft Defender et ClamAV.

import { api } from "../../bridge/api";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { LiveModule } from "../live/LiveModule";
import { Security } from "../Security";
import { Dashboard } from "./Dashboard";
import { protectionLevel, type ProtectionData } from "./facts";
import { CoachSheet, SystemSheet } from "./Guide";
import { Scanner } from "./Scanner";
import { CoachStage, SystemStage } from "./Stage";
import "./moonlock.css";

export function ProtectionLive() {
  const { t } = useI18n();
  const { info } = useStore();
  const windows = info.capabilities.security;
  return (
    <LiveModule<ProtectionData>
      module="protection"
      hero="protection"
      available
      scanTitle={t(windows ? "cm.live.pr.scanning" : "ml.reading")}
      resultsBg="moon"
      sceneBg={(k) => (k.startsWith("system") ? "olive" : k.startsWith("coach") ? "indigo" : k === "scanner" ? "plum" : "moon")}
      parent={{ systemList: "system", coachList: "coach" }}
      load={async () => {
        // ClamAV est un second avis : son échec s'affiche, il n'efface pas l'état de Windows.
        const clam = api.clamavStatus().then(
          (c) => ({ clam: c, clamError: null }),
          (e: unknown) => ({ clam: null, clamError: e instanceof Error ? e.message : String(e) }),
        );
        const security = windows ? await api.securityStatus() : null;
        return { security, ...(await clam) };
      }}
      alert={(d) => protectionLevel(d) !== "ok"}
      results={(d, review, update) => <Dashboard data={d} review={review} onClam={(clam) => update((x) => ({ ...x, clam, clamError: null }))} />}
      scene={(d, key, ctl) => {
        if (key === "scanner") return <Scanner data={d} home={ctl.back} setBusy={ctl.setBusy} lock={ctl.lock} />;
        if (key === "system") return <SystemStage list={d.hardening?.list ?? null} onChecked={(list) => ctl.update((x) => ({ ...x, hardening: { list, at: Date.now() } }))} review={() => ctl.show("systemList")} setBusy={ctl.setBusy} />;
        return key === "coach" ? <CoachStage open={() => ctl.show("coachList")} /> : null;
      }}
      detail={(d, key, update) => {
        if (key === "coachList") return <CoachSheet />;
        if (key === "systemList" && d.hardening) return <SystemSheet list={d.hardening.list} at={d.hardening.at} onChecked={(list) => update((x) => ({ ...x, hardening: { list, at: Date.now() } }))} />;
        return d.security ? (
          <div className="wm cm-sheet" data-sheet>
            <Security initial={d.security} />
          </div>
        ) : null;
      }}
    />
  );
}
