// Module CMM 5 branché sur le moteur : accueil commun (`ModuleIntro`, bouton réel), puis écran de
// résultats en rail sur le fond du module. L'écran charge ses données à son montage et affiche
// lui-même attente et erreurs. Fonction absente du système : bouton désactivé, avec le motif.

import { useState, type ReactNode } from "react";
import { useStore } from "../../app/store";
import { useChrome } from "../../cmm5/chrome";
import { ModuleIntro } from "../../cmm5/ModuleIntro";
import { INTROS, type Cmm5Module } from "../../cmm5/modules";
import { useI18n } from "../../i18n";
import "./live.css";

export function LiveModule({
  module,
  available,
  children,
}: {
  module: Cmm5Module;
  /** Le système sait fournir ces données (`Capabilities`, calculé côté Rust). */
  available: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { demo } = useStore();
  const [open, setOpen] = useState(false);
  const spec = INTROS[module];
  useChrome(
    open
      ? {
          rail: true,
          bg: "results",
          title: spec ? t(spec.titleKey) : undefined,
          back: { label: t("cm.startOver"), onClick: () => setOpen(false), icon: "chevron" },
        }
      : { rail: false, bg: "intro" },
  );
  if (!open) {
    return (
      <ModuleIntro
        module={module}
        demo={demo ? t("app.demo") : null}
        button={{
          label: t("cm.btn.scan"),
          onClick: () => setOpen(true),
          disabled: !available,
          reason: available ? undefined : t("common.unsupportedOs"),
        }}
      />
    );
  }
  return (
    <div className="wm">
      {demo && (
        <p className="cm-demo" role="status">
          {t("app.demo")}
        </p>
      )}
      {children}
    </div>
  );
}
