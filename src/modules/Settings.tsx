// Réglages à onglets (démonstration, 19 min 10 s) : icônes en haut, un sujet par onglet.

import { chime, setSound, soundOn } from "../lib/chime";
import { Download, FolderPlus, FolderX, PanelBottom, ShieldCheck, SlidersHorizontal, Sparkles, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { api } from "../bridge/api";
import type { DeletionMode, SettingsView } from "../bridge/types";
import { ErrorNote, Note, PageHead, Skeleton } from "../components/ui";
import { useI18n, type Locale } from "../i18n";
import { useAppearance, type ThemePref } from "../app/App";
import { FILM_EVENT } from "../app/OpeningFilm";
import { useStore } from "../app/store";
import { UpdateCard, useUpdate } from "../app/update";
import { readPrefs, savePrefs, type ScanPrefs } from "./moonlock/ScanType";
import { WindowsPanels } from "./WindowsPanels";
import { useIgnored } from "./ignored";
import "./settings.css";

const TABS = [
  { id: "general", Icon: SlidersHorizontal },
  { id: "cleanup", Icon: Sparkles },
  { id: "protection", Icon: ShieldCheck },
  { id: "menu", Icon: PanelBottom },
  { id: "exclusions", Icon: FolderX },
  { id: "updates", Icon: Download },
] as const;
type Tab = (typeof TABS)[number]["id"];

function SwitchRow({ title, meta, on, disabled, onClick }: { title: string; meta?: string; on: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <div className="list-row">
      <div style={{ minWidth: 0 }}>
        <div className="list-title">{title}</div>
        {meta && <div className="list-meta">{meta}</div>}
      </div>
      <button type="button" role="switch" className="wm-switch" aria-checked={on} aria-label={title} disabled={disabled} onClick={onClick}>
        <i aria-hidden="true" />
      </button>
    </div>
  );
}

export function Settings() {
  const { t, locale } = useI18n();
  const { info, demo, invalidatePlan } = useStore();
  const ap = useAppearance();
  const [s, setS] = useState<SettingsView | null>(null);
  const ignored = useIgnored();
  const [error, setError] = useState<unknown>(null);
  const { status } = useUpdate();
  // Une mise à jour attend : la pastille de la barre de titre mène droit à son bouton.
  const [tab, setTab] = useState<Tab>(status === "available" ? "updates" : "general");
  const open = (id: Tab) => {
    setError(null);
    setTab(id);
  };
  const onKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex((x) => x.id === tab);
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? TABS.length - 1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = TABS[(i + step) % TABS.length].id;
    open(next);
    document.getElementById(`set-${next}`)?.focus();
  };
  const load = useCallback(() => {
    api.settingsGet().then(setS).catch(setError);
  }, []);
  useEffect(load, [load]);
  const [sound, setSoundState] = useState(soundOn);
  const changeRules = (p: Promise<unknown>) => p.then(() => {
    invalidatePlan();
    load();
  }).catch(setError);
  const act = (p: Promise<unknown>) => p.then(load).catch(setError);

  return (
    <div className="page">
      <PageHead title={t("settings.title")} />
      <div className="set-tabs" role="tablist" aria-label={t("settings.title")} onKeyDown={onKey}>
        {TABS.map(({ id, Icon }) => (
          <button key={id} type="button" role="tab" id={`set-${id}`} aria-selected={tab === id} aria-controls="set-panel" tabIndex={tab === id ? 0 : -1} onClick={() => open(id)}>
            <Icon aria-hidden />
            {t(`settings.tab.${id}`)}
            {id === "updates" && status === "available" && <i role="img" aria-label={t("update.badge")} />}
          </button>
        ))}
      </div>
      {error ? <ErrorNote error={error} /> : null}
      <div className="set-panel" id="set-panel" role="tabpanel" aria-labelledby={`set-${tab}`} key={tab}>
      {tab === "general" && (
        <>
          <div className="grid cols-2">
            <div className="card">
              <div className="stat-label">{t("settings.language")}</div>
              <div className="seg" role="group" style={{ marginTop: 8 }}>
                {([null, "fr", "en"] as (Locale | null)[]).map((l) => (
                  <button key={l ?? "auto"} aria-pressed={ap.localePref === l} onClick={() => ap.set(l, ap.themePref).catch(setError)}>
                    {l === null ? t("settings.languageAuto") : l === "fr" ? "Français" : "English"}
                  </button>
                ))}
              </div>
            </div>
            <div className="card">
              <div className="stat-label">{t("settings.theme")}</div>
              <div className="seg" role="group" style={{ marginTop: 8 }}>
                {([null, "light", "dark"] as ThemePref[]).map((th) => (
                  <button key={th ?? "auto"} aria-pressed={ap.themePref === th} onClick={() => ap.set(ap.localePref, th).catch(setError)}>
                    {th === null ? t("settings.themeAuto") : th === "light" ? t("settings.themeLight") : t("settings.themeDark")}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="list" style={{ marginTop: 16 }}>
            <div className="list-row">
              <div style={{ minWidth: 0 }}>
                <div className="list-title">{t("settings.sound")}</div>
                <div className="list-meta">{t("settings.soundHint")}</div>
              </div>
              <button
                type="button"
                role="switch"
                className="wm-switch"
                aria-checked={sound}
                aria-label={t("settings.sound")}
                onClick={() => {
                  setSound(!sound);
                  setSoundState(!sound);
                  chime(true);
                }}
              >
                <i aria-hidden="true" />
              </button>
            </div>
          </div>

          {s && (info.capabilities.panels || demo) && <>
            <h2 className="section-title">{t("shell.title")}</h2>
            {"Err" in s.explorer ? <ErrorNote error={s.explorer.Err} /> : <div className="list">
              {(["scan", "uninstall"] as const).map((v) => {
                const on = "Ok" in s.explorer && s.explorer.Ok.includes(v);
                return <SwitchRow key={v} title={t("shell." + v)} meta={t(`shell.${v}.hint`)} on={on} disabled={demo} onClick={() => act(api.explorerSet(v, !on, locale === "fr"))} />;
              })}
            </div>}
          </>}
          <WindowsPanels />
          <h2 className="section-title">{t("settings.about")}</h2>
          <p className="muted">{t("settings.aboutText", { version: info.version })}</p>
          <Note kind="warn">{t("settings.unsigned")}</Note>
          <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => window.dispatchEvent(new Event(FILM_EVENT))}>
            {t("settings.film")}
          </button>
        </>
      )}
      {tab === "cleanup" && (
        <>
          <h2 className="section-title">{t("settings.deletion")}</h2>
          <p className="faint">{t("settings.deletionHint")}</p>
          {!s ? (
            <Skeleton lines={3} />
          ) : (
            <>
              <div className="list" role="radiogroup" aria-label={t("settings.deletion")}>
                {(["quarantine", "recycle_bin", "permanent"] as DeletionMode[]).map((m) => {
                  const off = m === "recycle_bin" && !s.recycle_bin_available;
                  return (
                    <label className={`list-row${off ? "" : " clickable"}`} key={m} aria-disabled={off || undefined}>
                      <div style={{ minWidth: 0 }}>
                        <div className="list-title">{t(`settings.deletion.${m}`)}</div>
                        <div className="list-meta">{t(off ? "settings.deletion.recycle_bin.off" : `settings.deletion.${m}.hint`)}</div>
                      </div>
                      <input
                        type="radio"
                        name="deletion-mode"
                        className="check"
                        checked={s.deletion_mode === m}
                        disabled={off || demo}
                        onChange={() => act(api.deletionModeSet(m))}
                      />
                    </label>
                  );
                })}
              </div>
              <div className="row" style={{ gap: 12, marginTop: 12, alignItems: "center", flexWrap: "wrap" }}>
                <label htmlFor="auto-purge" className="faint" style={{ margin: 0 }}>
                  {t("settings.autoPurge")}
                </label>
                <select
                  id="auto-purge"
                  className="select"
                  value={s.auto_purge_days ?? 0}
                  disabled={demo}
                  onChange={(e) => {
                    const d = Number(e.target.value);
                    act(api.autoPurgeSet(d > 0 ? d : null));
                  }}
                >
                  {[1, 3, 7, 14, 30, 0].map((d) => (
                    <option key={d} value={d}>
                      {d === 0 ? t("settings.autoPurge.never") : t("settings.autoPurge.days", { days: d })}
                    </option>
                  ))}
                </select>
                {s.auto_purge_days != null && <span className="faint">{t("settings.autoPurge.scope")}</span>}
              </div>
              {s.auto_purge_error && <Note kind="warn">{t("settings.autoPurge.error", { message: s.auto_purge_error })}</Note>}
            </>
          )}

          <h2 className="section-title">{t("settings.rules")}</h2>
          <p className="faint">{t("settings.rulesHint")}</p>
          {!s ? (
            <Skeleton lines={4} />
          ) : (
            <div className="list">
              {s.rules.map((r) => {
                const on = !s.disabled_rules.includes(r.id);
                return (
                  <label className="list-row clickable" key={r.id}>
                    <div style={{ minWidth: 0 }}>
                      <div className="list-title">{t(`rule.${r.id}.label`)}</div>
                      <div className="list-meta mono">{r.root_display} · ≥ {r.min_age_days} j</div>
                    </div>
                    <input type="checkbox" className="check" checked={on} onChange={(e) => changeRules(api.ruleSetEnabled(r.id, e.target.checked))} />
                  </label>
                );
              })}
            </div>
          )}
        </>
      )}
      {tab === "protection" && <Protection />}
      {tab === "menu" && (
        <>
          <h2 className="section-title">{t("tray.title")}</h2>
          <p className="faint">{t("tray.text")}</p>
          {!s ? (
            <Skeleton lines={2} />
          ) : (
            <div className="list">
              <div className="list-row">
                <div style={{ minWidth: 0 }}>
                  <div className="list-title">{t("tray.enable")}</div>
                  <div className="list-meta">{t(s.tray_available ? "tray.hint" : "tray.off")}</div>
                </div>
                <button type="button" role="switch" className="wm-switch" aria-checked={s.tray} aria-label={t("tray.enable")} disabled={demo || !s.tray_available} onClick={() => act(api.traySet(!s.tray))}>
                  <i aria-hidden="true" />
                </button>
              </div>
              {s.tray_available && (<>
                <div className="list-row">
                  <div style={{ minWidth: 0 }}>
                    <div className="list-title">{t("tray.alerts")}</div>
                    <div className="list-meta">{t("tray.alertsHint")}</div>
                  </div>
                  <button type="button" role="switch" className="wm-switch" aria-checked={s.tray && s.notifications} aria-label={t("tray.alerts")} disabled={demo || !s.tray} onClick={() => act(api.notificationsSet(!s.notifications))}>
                    <i aria-hidden="true" />
                  </button>
                </div>
              {(["external", "memory", "frozen", "bluetooth", "disk_full", "bin_full", "reminder", "drive_failing", "protection_off"] as const).map(a =>
                <SwitchRow key={a} title={t("watch." + a)} on={!s.muted.includes(a)} disabled={demo || !s.tray || !s.notifications} onClick={() => act(api.notificationsSet(s.muted.includes(a), a))} />)}
              </>)}
            </div>
          )}
        </>
      )}
      {tab === "exclusions" && (
        <>
          {ignored.error ? <ErrorNote error={ignored.error} /> : null}
          <h2 className="section-title">{t("settings.exclusions")}</h2>
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
            <p className="faint" style={{ margin: 0 }}>{t("settings.exclusionsHint")}</p>
            <button className="btn" onClick={() => changeRules(api.exclusionAdd())}>
              <FolderPlus aria-hidden="true" /> {t("settings.addExclusion")}
            </button>
          </div>
          {s && s.excluded_paths.length === 0 && <p className="muted">{t("settings.noExclusions")}</p>}
          {s && s.excluded_paths.length > 0 && (
            <div className="list">
              {s.excluded_paths.map((p) => (
                <div className="list-row" key={p}>
                  <span className="mono selectable">{p}</span>
                  <button className="btn small ghost" onClick={() => changeRules(api.exclusionRemove(p))}>
                    <Trash2 aria-hidden="true" /> {t("settings.remove")}
                  </button>
                </div>
              ))}
            </div>
          )}
          {(["applications", "performance", "myclutter"] as const).map((area) => {
            const rows = ignored.rows.filter((x) => x.area === area);
            return rows.length > 0 && (
              <section key={area}>
                <h2 className="section-title">{t("settings.ignored", { module: t("cm.card." + area) })}</h2>
                <div className="list">
                  {rows.map((x) => (
                    <div key={x.key} className="list-row">
                      <span className="selectable" style={{ overflowWrap: "anywhere" }}>{x.label}</span>
                      <button className="btn small ghost" onClick={() => ignored.remove(x)}>{t("settings.remove")}</button>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}
      {tab === "updates" && (
        <>
          <h2 className="section-title">{t("update.title")}</h2>
          <UpdateCard version={info.version} />
        </>
      )}
      </div>
    </div>
  );
}

/** Type d'analyse et réglages réels de ClamAV : les mêmes que dans l'écran antivirus. */
function Protection() {
  const { t } = useI18n();
  const { info } = useStore();
  const [prefs, setPrefs] = useState(readPrefs);
  const [saved, setSaved] = useState(true);
  const save = (p: ScanPrefs) => {
    const ok = savePrefs(p);
    setSaved(ok);
    if (ok) setPrefs(p);
  };
  const choices = (["defender", "quick", "balanced", "deep"] as const).filter((c) => c !== "defender" || info.capabilities.os === "windows");
  return (
    <>
      <h2 className="section-title">{t("ml.scan.type")}</h2>
      <div className="list" role="radiogroup" aria-label={t("ml.scan.type")}>
        {choices.map((c) => (
          <label className="list-row clickable" key={c}>
            <div style={{ minWidth: 0 }}>
              <div className="list-title">{t(`ml.type.${c}`)}</div>
              <div className="list-meta">{t(`ml.conf.goal.${c}`)}</div>
            </div>
            <input type="radio" name="scan-type" className="check" checked={prefs.choice === c} onChange={() => save({ ...prefs, choice: c })} />
          </label>
        ))}
      </div>
      <h2 className="section-title">{t("settings.clam")}</h2>
      <div className="list">
        {(["archives", "unwanted"] as const).map((k) => (
          <div className="list-row" key={k}>
            <div style={{ minWidth: 0 }}>
              <div className="list-title">{t(`ml.conf.${k}`)}</div>
              <div className="list-meta">{t(`ml.conf.${k}Text`)}</div>
            </div>
            <button type="button" role="switch" className="wm-switch" aria-checked={prefs.options[k]} aria-label={t(`ml.conf.${k}`)} onClick={() => save({ ...prefs, options: { ...prefs.options, [k]: !prefs.options[k] } })}>
              <i aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
      {!saved && <p role="alert">{t("ml.conf.notSaved")}</p>}
    </>
  );
}
