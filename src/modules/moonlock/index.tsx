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
import { Scanner } from "./Scanner";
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
      sceneBg="plum"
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
      scene={(d, key, ctl) => (key === "scanner" ? <Scanner data={d} home={ctl.back} setBusy={ctl.setBusy} lock={ctl.lock} /> : null)}
      detail={(d) => (d.security ? <Security initial={d.security} /> : null)}
    />
  );
}
