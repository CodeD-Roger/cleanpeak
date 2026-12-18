// Dossier à analyser, choisi avant l'analyse (démonstration, 12 min 50 s). Le chemin reste côté moteur :
// l'interface n'en connaît que l'affichage et demande « personnel » ou « celui qui a été choisi ».

import { FolderOpen } from "lucide-react";
import { useState, type ReactNode } from "react";
import { api } from "../../bridge/api";
import { useStore } from "../../app/store";
import { DropUp } from "../../cmm5/DropUp";
import { useI18n } from "../../i18n";

export type FolderTarget = "home" | "picked";
const Dir = () => <i className="mg-glyph mg-dir cm-drop-dir" aria-hidden="true" />;

export function useFolder(): { target: FolderTarget; menu: ReactNode } {
  const { t } = useI18n();
  const { demo } = useStore();
  const [target, setTarget] = useState<FolderTarget>("home");
  const [path, setPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pick = () => {
    setError(null);
    api.storagePick().then(
      (p) => {
        if (p === null) return;
        setPath(p);
        setTarget("picked");
      },
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  };
  const menu = (
    <>
      <DropUp<FolderTarget>
        label={t("cm.folder")}
        value={target}
        onChange={setTarget}
        items={[
          { id: "home", label: t("cm.folder.home"), icon: <Dir /> },
          ...(path ? [{ id: "picked" as const, label: path.split(/[\\/]/).filter(Boolean).pop() ?? path, title: path, icon: <Dir /> }] : []),
        ]}
        command={{ label: t("cm.folder.pick"), icon: <FolderOpen aria-hidden />, onClick: pick, disabled: demo, reason: t("app.demo") }}
      />
      {error && <p role="alert">{error}</p>}
    </>
  );
  return { target, menu };
}
