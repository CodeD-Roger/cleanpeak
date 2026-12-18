import { FolderPlus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../bridge/api";
import type { DeletionMode, SettingsView } from "../bridge/types";
import { ErrorNote, Note, PageHead, Skeleton } from "../components/ui";
import { useI18n, type Locale } from "../i18n";
import { useAppearance, type ThemePref } from "../app/App";
import { FILM_EVENT } from "../app/OpeningFilm";
import { useStore } from "../app/store";
import { UpdateCard } from "../app/update";

export function Settings() {
  const { t } = useI18n();
  const { info, demo } = useStore();
  const ap = useAppearance();
  const [s, setS] = useState<SettingsView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    api.settingsGet().then(setS).catch(setError);
  }, []);
  useEffect(load, [load]);
  const act = (p: Promise<unknown>) => p.then(load).catch(setError);

  return (
    <div className="page">
      <PageHead title={t("settings.title")} />
      {error ? <ErrorNote error={error} /> : null}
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
                <input type="checkbox" className="check" checked={on} onChange={(e) => act(api.ruleSetEnabled(r.id, e.target.checked))} />
              </label>
            );
          })}
        </div>
      )}

      <h2 className="section-title">{t("settings.exclusions")}</h2>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <p className="faint" style={{ margin: 0 }}>{t("settings.exclusionsHint")}</p>
        <button className="btn" onClick={() => act(api.exclusionAdd())}>
          <FolderPlus aria-hidden="true" /> {t("settings.addExclusion")}
        </button>
      </div>
      {s && s.excluded_paths.length === 0 && <p className="muted">{t("settings.noExclusions")}</p>}
      {s && s.excluded_paths.length > 0 && (
        <div className="list">
          {s.excluded_paths.map((p) => (
            <div className="list-row" key={p}>
              <span className="mono selectable">{p}</span>
              <button className="btn small ghost" onClick={() => act(api.exclusionRemove(p))}>
                <Trash2 aria-hidden="true" /> {t("settings.remove")}
              </button>
            </div>
          ))}
        </div>
      )}

      <h2 className="section-title">{t("update.title")}</h2>
      <UpdateCard version={info.version} />

      <h2 className="section-title">{t("settings.about")}</h2>
      <p className="muted">{t("settings.aboutText", { version: info.version })}</p>
      <Note kind="warn">{t("settings.unsigned")}</Note>
      <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => window.dispatchEvent(new Event(FILM_EVENT))}>
        {t("settings.film")}
      </button>
    </div>
  );
}
