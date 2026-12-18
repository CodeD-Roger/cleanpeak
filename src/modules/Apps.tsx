import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../bridge/api";
import type { AppRemoval, InstalledApp } from "../bridge/types";
import { Dialog, ErrorNote, Note, PageHead, Skeleton } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes, formatInstallDate } from "../lib/format";
import { useStore } from "../app/store";
import { ROUTE_ICONS } from "./accents";
import { Leftovers } from "./Leftovers";

/** `initial` : liste déjà lue (et filtrée) par l'écran de résultats. */
export function Apps({
  initial,
  initialSort = "name",
  onRemoved,
}: { initial?: InstalledApp[]; initialSort?: "name" | "size"; onRemoved?: (id: string) => void } = {}) {
  const { t, locale } = useI18n();
  const { info, demo } = useStore();
  const [apps, setApps] = useState<InstalledApp[] | null>(initial ?? null);
  const [error, setError] = useState<unknown>(null);
  const [ask, setAsk] = useState<InstalledApp | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [left, setLeft] = useState<{ name: string; removal: AppRemoval } | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"name" | "size">(initialSort);

  const load = useCallback(() => {
    setError(null);
    api.appsList().then(setApps).catch(setError);
  }, []);
  useEffect(() => {
    if (!initial) load();
  }, [initial, load]);

  const uninstall = (a: InstalledApp) => {
    setAsk(null);
    setError(null);
    setResult(null);
    setLeft(null);
    setRunning(a.id);
    api
      .appUninstall(a.id)
      .then((r) => {
        setResult(
          t(r.removed ? "apps.removed" : "apps.stillThere", { name: a.name }) +
            (r.leftovers_error ? ` ${t("left.error", { message: r.leftovers_error })}` : r.removed && r.leftovers.length + r.registry.length === 0 ? ` ${t("left.clean")}` : ""),
        );
        if (!r.removed) return;
        if (r.leftovers.length + r.registry.length > 0) setLeft({ name: a.name, removal: r });
        setApps((l) => l && l.filter((x) => x.id !== a.id));
        onRemoved?.(a.id);
      })
      .catch(setError)
      .finally(() => setRunning(null));
  };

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
      <div role="status">{result && <Note>{result}</Note>}</div>
      {left && <Leftovers key={left.removal.scan_id} name={left.name} removal={left.removal} onClose={() => setLeft(null)} />}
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
                <div className="row" style={{ flexWrap: "nowrap" }}>
                  <span className="size-cell">{a.estimated_size != null ? formatBytes(a.estimated_size, locale) : "—"}</span>
                  <button
                    type="button"
                    className="btn"
                    aria-label={`${t("cm.live.uninstall")} : ${a.name}`}
                    title={a.uninstall_blocked ?? undefined}
                    disabled={demo || running !== null || !!a.uninstall_blocked}
                    onClick={() => setAsk(a)}
                  >
                    {running === a.id ? t("apps.running") : t("cm.live.uninstall")}
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 12 }}>
            <Note>{t("apps.sizeNote")}</Note>
          </div>
        </>
      )}
      {ask && (
        <Dialog
          title={t("apps.askTitle", { name: ask.name })}
          onClose={() => setAsk(null)}
          actions={
            <>
              <button className="btn" onClick={() => setAsk(null)}>
                {t("common.cancel")}
              </button>
              <button className="btn danger" onClick={() => uninstall(ask)}>
                {t("cm.live.uninstall")}
              </button>
            </>
          }
        >
          <p>{t("apps.askBody")}</p>
        </Dialog>
      )}
    </div>
  );
}
