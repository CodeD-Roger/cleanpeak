// Choix du type d'analyse (démonstration Moonlock, 8 min 10 s) : menu qui s'ouvre vers le haut, puis
// « Configurer ». Chaque réglage correspond à une option réelle de ClamAV ; Defender suit ceux de Windows.

import { FileArchive, Settings2, ShieldAlert } from "lucide-react";
import { useState } from "react";
import type { ClamOptions } from "../../bridge/types";
import { DropUp } from "../../peak/DropUp";
import { Dialog } from "../../components/ui";
import { useI18n } from "../../i18n";
import type { ScanChoice } from "./facts";

export interface ScanPrefs {
  choice: ScanChoice | null;
  options: ClamOptions;
}
const KEY = "cleanpeak.antivirus";
const CHOICES: ScanChoice[] = ["defender", "quick", "balanced", "deep", "folder"];

export function readPrefs(): ScanPrefs {
  const out: ScanPrefs = { choice: null, options: { archives: true, unwanted: false } };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<ScanPrefs> | null;
    if (v?.choice && CHOICES.includes(v.choice)) out.choice = v.choice;
    if (typeof v?.options?.archives === "boolean") out.options.archives = v.options.archives;
    if (typeof v?.options?.unwanted === "boolean") out.options.unwanted = v.options.unwanted;
  } catch (e) {
    console.warn("réglages antivirus illisibles : valeurs par défaut", e);
  }
  return out;
}
/** Faux si le réglage n'a pas pu être enregistré. */
export function savePrefs(p: ScanPrefs): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
    return true;
  } catch (e) {
    console.warn("réglages antivirus non enregistrés", e);
    return false;
  }
}

export function TypeMenu({ value, choices, onChange, onConfigure }: { value: ScanChoice; choices: ScanChoice[]; onChange: (c: ScanChoice) => void; onConfigure: () => void }) {
  const { t } = useI18n();
  return (
    <DropUp
      label={t("ml.scan.type")}
      value={value}
      items={choices.map((id) => ({ id, label: t(`ml.type.${id}`) }))}
      onChange={onChange}
      command={{ label: t("ml.conf"), icon: <Settings2 aria-hidden />, onClick: onConfigure }}
    />
  );
}

export function ScanConfig({ choice, onClose }: { choice: ScanChoice; onClose: () => void }) {
  const { t } = useI18n();
  const [prefs, setPrefs] = useState(readPrefs);
  const [saved, setSaved] = useState(true);
  const set = (o: Partial<ClamOptions>) => {
    const next = { ...prefs, options: { ...prefs.options, ...o } };
    const ok = savePrefs(next);
    setSaved(ok);
    if (ok) setPrefs(next);
  };
  const rows = [
    ["archives", FileArchive],
    ["unwanted", ShieldAlert],
  ] as const;
  return (
    <Dialog
      title={t("ml.conf.title")}
      onClose={onClose}
      actions={
        <button className="btn primary" onClick={onClose}>
          {t("common.close")}
        </button>
      }
    >
      <dl className="ml-conf">
        {(["type", "speed", "depth", "goal"] as const).map((k) => (
          <div key={k}>
            <dt>{t(k === "type" ? "ml.scan.type" : `ml.conf.${k}`)}</dt>
            <dd>{t(k === "type" ? `ml.type.${choice}` : `ml.conf.${k}.${choice}`)}</dd>
          </div>
        ))}
      </dl>
      {choice === "defender" ? (
        <p>{t("ml.conf.defender")}</p>
      ) : (
        <ul className="ml-opts" role="list">
          {rows.map(([k, Icon]) => (
            <li key={k}>
              <Icon aria-hidden />
              <span>
                <b>{t(`ml.conf.${k}`)}</b>
                <small>{t(`ml.conf.${k}Text`)}</small>
              </span>
              <button type="button" role="switch" className="wm-switch" aria-checked={prefs.options[k]} aria-label={t(`ml.conf.${k}`)} onClick={() => set({ [k]: !prefs.options[k] })}>
                <i aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!saved && <p role="alert">{t("ml.conf.notSaved")}</p>}
    </Dialog>
  );
}
