// Accueil CMM 5 d'un module qui n'a pas encore de moteur sous Windows (Protection, Performances,
// Applications, Mes fichiers inutiles, Télescope, Nettoyage cloud) : même écran que CleanMyMac 5,
// bouton « Analyser » désactivé avec son motif (règle « bouton actif = fonction réelle »), aucune
// donnée inventée. Une action Windows réelle peut être proposée sous les puces (`extra`).

import type { ReactNode } from "react";
import { useI18n } from "../i18n";
import { useStore } from "../app/store";
import { useChrome } from "./chrome";
import { ModuleIntro } from "./ModuleIntro";
import type { Cmm5Module } from "./modules";

export function SoonIntroView({ module, extra }: { module: Cmm5Module; extra?: ReactNode }) {
  const { t } = useI18n();
  const { demo, info } = useStore();
  useChrome({ rail: false, bg: "intro" });
  return (
    <div className="mv-solo">
    <ModuleIntro
      module={module}
      demo={demo ? t("app.demo") : null}
      extra={extra}
      button={{
        label: t("cm.btn.scan"),
        disabled: true,
        reason: info.engine_error ? t("app.engineError", { message: info.engine_error }) : t("cm.soon.note"),
      }}
    />
    </div>
  );
}
