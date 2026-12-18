import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../bridge/api";
import type { StartupEntry } from "../bridge/types";
import { ErrorNote, PageHead, Skeleton } from "../components/ui";
import { useI18n } from "../i18n";
import { useStore } from "../app/store";
import { ROUTE_ICONS } from "./accents";

/** `initial` : liste déjà lue (et filtrée) par l'écran de résultats. */
export function Startup({ initial, onChange }: { initial?: StartupEntry[]; onChange?: (e: StartupEntry) => void } = {}) {
  const { t } = useI18n();
  const { info, demo } = useStore();
  const [list, setList] = useState<StartupEntry[] | null>(initial ?? null);
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    api.startupList().then(setList).catch(setError);
  }, []);
  useEffect(() => {
    if (!initial) load();
  }, [initial, load]);
  // Ce qui s'affiche est toujours l'état relu par Windows après l'écriture, jamais l'état demandé.
  const toggle = (e: StartupEntry) => {
    setError(null);
    setPending(e.id);
    api
      .startupSetEnabled(e.id, e.enabled === false)
      .then((after) => {
        setList((l) => l && l.map((x) => (x.id === after.id ? after : x)));
        onChange?.(after);
      })
      .catch(setError)
      .finally(() => setPending(null));
  };
  const enabled = list?.filter((e) => e.enabled === true).length ?? 0;

  return (
    <div className="page">
      <PageHead
        title={t("startup.title")}
        sub={t("startup.subtitle")}
        icon={ROUTE_ICONS.startup}
        actions={
          <button className="btn primary" disabled={!info.capabilities.panels || demo} onClick={() => api.openPanel("startup_apps").catch(setError)}>
            <ExternalLink aria-hidden="true" /> {t("startup.manage")}
          </button>
        }
      />
      {error ? <ErrorNote error={error} onRetry={load} /> : null}
      {!list && !error && <Skeleton lines={5} />}
      {list && (
        <>
          <p className="muted">{t("startup.count", { enabled, count: list.length })}</p>
          <div className="list">
            {list.map((e) => (
              <div className="list-row" key={e.id}>
                <div style={{ minWidth: 0 }}>
                  <div className="list-title selectable">{e.name}</div>
                  <div className="list-meta mono selectable" title={e.command}>{e.command}</div>
                  <div className="list-meta">{t(`startup.source.${e.source}`)}</div>
                </div>
                {e.enabled === null ? (
                  <span className="pill warn">{t("startup.unknown")}</span>
                ) : (
                  <button
                    type="button"
                    role="switch"
                    className="wm-switch"
                    aria-checked={e.enabled}
                    aria-label={t("startup.toggle", { name: e.name })}
                    title={e.source === "run_user" || e.source === "startup_folder_user" ? undefined : t("startup.admin")}
                    disabled={demo || pending !== null}
                    onClick={() => toggle(e)}
                  >
                    <i aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
