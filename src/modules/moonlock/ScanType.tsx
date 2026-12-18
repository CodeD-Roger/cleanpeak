// Choix du type d'analyse (démonstration Moonlock, 8 min 10 s) : menu qui s'ouvre vers le haut, puis
// « Configurer ». Chaque réglage correspond à une option réelle de ClamAV ; Defender suit ceux de Windows.

import { ChevronDown, FileArchive, Settings2, ShieldAlert } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ClamOptions } from "../../bridge/types";
import { Dialog } from "../../components/ui";
import { useI18n } from "../../i18n";
import type { ScanChoice } from "./facts";

export interface ScanPrefs {
  choice: ScanChoice | null;
  options: ClamOptions;
}
const KEY = "cmm.antivirus";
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
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = () => [...(root.current?.querySelectorAll<HTMLButtonElement>("[role^=menuitem]") ?? [])];
  useEffect(() => {
    if (!open) return;
    (items().find((b) => b.getAttribute("aria-checked") === "true") ?? items()[0])?.focus();
    const out = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", out);
    return () => document.removeEventListener("pointerdown", out);
  }, [open]);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <div
      ref={root}
      className="ml-menu"
      onKeyDown={(e) => {
        if (!open) return;
        const l = items();
        const i = l.indexOf(document.activeElement as HTMLButtonElement);
        const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: l.length - 1 }[e.key];
        if (to !== undefined) {
          e.preventDefault();
          l[(to + l.length) % l.length]?.focus();
        } else if (e.key === "Escape") {
          e.stopPropagation();
          close();
        } else if (e.key === "Tab") setOpen(false);
      }}
    >
      {open && (
        <div className="ml-pop" role="menu" id={id} aria-label={t("ml.scan.type")}>
          {choices.map((c) => (
            <button
              key={c}
              type="button"
              role="menuitemradio"
              aria-checked={c === value}
              tabIndex={-1}
              onClick={() => {
                onChange(c);
                close();
              }}
            >
              {t(`ml.type.${c}`)}
            </button>
          ))}
          <hr />
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              close();
              onConfigure();
            }}
          >
            <Settings2 aria-hidden /> {t("ml.conf")}
          </button>
        </div>
      )}
      <button ref={trigger} type="button" className="ml-trigger" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={`${t("ml.scan.type")} : ${t(`ml.type.${value}`)}`} onClick={() => setOpen((v) => !v)}>
        {t(`ml.type.${value}`)}
        <ChevronDown aria-hidden />
      </button>
    </div>
  );
}

export function ScanConfig({ choice, onClose }: { choice: ScanChoice; onClose: () => void }) {
  const { t } = useI18n();
  const [prefs, setPrefs] = useState(readPrefs);
  const [saved, setSaved] = useState(true);
  const set = (o: Partial<ClamOptions>) => {
    const next = { ...prefs, options: { ...prefs.options, ...o } };
    setPrefs(next);
    setSaved(savePrefs(next));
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
