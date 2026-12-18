import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../bridge/api";
import type { InstalledApp } from "../bridge/types";
import { ErrorNote, Note, PageHead, Skeleton } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes, formatInstallDate } from "../lib/format";
import { useStore } from "../app/store";
import { ROUTE_ICONS } from "./accents";

/** `initial` : liste déjà lue (et filtrée) par l'écran de résultats. */
export function Apps({ initial, initialSort = "name" }: { initial?: InstalledApp[]; initialSort?: "name" | "size" } = {}) {
  const { t, locale } = useI18n();
  const { info, demo } = useStore();
  const [apps, setApps] = useState<InstalledApp[] | null>(initial ?? null);
  const [error, setError] = useState<unknown>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"name" | "size">(initialSort);

  const load = useCallback(() => {
    setError(null);
    api.appsList().then(setApps).catch(setError);
  }, []);
  useEffect(() => {
    if (!initial) load();
  }, [initial, load]);

  const f = q.trim().toLowerCase();
  const list = (apps ?? [])
    .filter((a) => !f || a.name.toLowerCase().includes(f) || (a.publisher ?? "").toLowerCase().includes(f))
    .sort((a, b) => (sort === "size" ? (b.estimated_size ?? -1) - (a.estimated_size ?? -1) : a.name.localeCompare(b.name, locale)));

  return (
    <div className="page">
      <PageHead
        title={t("apps.title")}
        sub={t("apps.subtitle")}
        icon={ROUTE_ICONS.apps}
        actions={
          <button className="btn primary" disabled={!info.capabilities.panels || demo} onClick={() => api.openPanel("installed_apps").catch(setError)}>
            <ExternalLink aria-hidden="true" /> {t("apps.uninstall")}
          </button>
        }
      />
      {error ? <ErrorNote error={error} onRetry={load} /> : null}
      {!apps && !error && <Skeleton lines={6} />}
      {apps && (
        <>
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
            <span className="muted">{t("apps.count", { count: list.length })}</span>
            <div className="row">
              <div className="seg" role="group">
                <button aria-pressed={sort === "name"} onClick={() => setSort("name")}>{t("storage.sortName")}</button>
                <button aria-pressed={sort === "size"} onClick={() => setSort("size")}>{t("storage.sortSize")}</button>
              </div>
              <input className="input" placeholder={t("common.search")} aria-label={t("common.search")} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          <div className="list">
            {list.map((a) => (
              <div className="list-row" key={a.id}>
                <div style={{ minWidth: 0 }}>
                  <div className="list-title selectable">{a.name}</div>
                  <div className="list-meta">
                    {[a.publisher, a.version && `v${a.version}`, formatInstallDate(a.install_date, locale), t(`apps.scope.${a.source}`)].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <span className="size-cell">{a.estimated_size != null ? formatBytes(a.estimated_size, locale) : "—"}</span>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 12 }}>
            <Note>{t("apps.sizeNote")}</Note>
          </div>
        </>
      )}
    </div>
  );
}
