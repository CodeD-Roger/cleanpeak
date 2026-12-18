import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../bridge/api";
import type { StartupEntry } from "../bridge/types";
import { ErrorNote, PageHead, Skeleton } from "../components/ui";
import { useI18n } from "../i18n";
import { useStore } from "../app/store";
import { ROUTE_ICONS } from "./accents";

/** `initial` : liste déjà lue (et filtrée) par l'écran de résultats. */
export function Startup({ initial }: { initial?: StartupEntry[] } = {}) {
  const { t } = useI18n();
  const { info, demo } = useStore();
  const [list, setList] = useState<StartupEntry[] | null>(initial ?? null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    setError(null);
    api.startupList().then(setList).catch(setError);
  }, []);
  useEffect(() => {
    if (!initial) load();
  }, [initial, load]);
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
                <span className={`pill ${e.enabled === true ? "accent" : e.enabled === false ? "" : "warn"}`}>
                  {e.enabled === true ? t("startup.enabled") : e.enabled === false ? t("startup.disabled") : t("startup.unknown")}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
