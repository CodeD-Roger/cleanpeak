import { adjustedLevel } from "./live/storageChanges";
import { FolderOpen, FolderSearch, Home as HomeIcon, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../bridge/api";
import type { FileView, StorageLevel, StorageSummary } from "../bridge/types";
import { ErrorNote, Note, PageHead, Skeleton } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes, formatDay, formatNumber } from "../lib/format";
import { useStore } from "../app/store";
import { ROUTE_ICONS } from "./accents";
import { TrashBar, TrashCheck, useTrash } from "./live/trash";

export interface StorageProps {
  /** Analyse déjà faite par l'écran de résultats. */
  initial?: { summary: StorageSummary; level: StorageLevel; files: FileView[] };
  gone?: FileView[];
  initialTab?: "folders" | "files";
  title?: string;
  subtitle?: string;
  /** Fichiers mis à la Corbeille : l'écran de résultats les retire aussi. */
  onGone?: (ids: number[]) => void;
}

export function Storage({ initial, gone, initialTab = "folders", title, subtitle, onGone }: StorageProps = {}) {
  const { t, locale } = useI18n();
  const { info, demo } = useStore();
  const [rawSummary, setSummary] = useState<StorageSummary | null>(initial?.summary ?? null);
  const [rawLevel, setLevel] = useState<StorageLevel | null>(initial?.level ?? null);
  const summary = initial?.summary ?? rawSummary;
  const level = rawLevel && adjustedLevel(rawLevel, gone ?? []);
  const [top, setTop] = useState<FileView[]>(initial?.files ?? []);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [filter, setFilter] = useState("");
  const [tab, setTab] = useState<"folders" | "files">(initialTab);

  const trash = useTrash("largest", summary?.scan_id, top, (ids) => {
    setTop((l) => l.filter((f) => !ids.includes(f.id)));
    onGone?.(ids);
  });

  const openLevel = useCallback((id: number) => {
    api.storageLevel(id).then(setLevel).catch(setError);
  }, []);

  const alive = useRef(true);
  const busy = useRef(false);

  const start = async (target: "home" | "pick") => {
    if (busy.current) return;
    busy.current = true;
    setRunning(true);
    setError(null);
    setProgress(null);
    const un = await api.onStorageProgress(setProgress);
    try {
      const s = await api.storageScan(target);
      if (s) {
        setSummary(s);
        trash.setPicked(new Set());
        openLevel(s.root_id);
        setTop(await api.storageTopFiles());
      }
    } catch (e) {
      setError(e);
    } finally {
      un();
      busy.current = false;
      setRunning(false);
    }
  };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // Vue quittée pendant l'analyse : on l'arrête, sinon la suivante serait refusée (« busy »).
      // Différé : le double montage de StrictMode ne doit pas l'annuler.
      setTimeout(() => {
        if (!alive.current && busy.current) {
          api.storageCancel().catch((e: unknown) => console.error("storage_cancel", e));
        }
      }, 0);
    };
  }, []);

  const reveal = (kind: "folder" | "file", id: number) => api.storageReveal(kind, id).catch(setError);
  const max = level?.children[0]?.size ?? 1;
  const f = filter.trim().toLowerCase();
  const children = (level?.children ?? []).filter((c) => !f || c.name.toLowerCase().includes(f));
  const files = top.filter((x) => !f || x.name.toLowerCase().includes(f));
  const canReveal = info.capabilities.panels && !demo;

  return (
    <div className="page">
      <PageHead
        title={title ?? t("storage.title")}
        sub={subtitle ?? t("storage.subtitle")}
        icon={ROUTE_ICONS.storage}
        actions={
          initial ? null : running ? (
            <button className="btn" onClick={() => api.storageCancel().catch(setError)}>
              <Square aria-hidden="true" /> {t("home.cancel")}
            </button>
          ) : (
            <>
              <button className="btn primary" onClick={() => start("home")}>
                <HomeIcon aria-hidden="true" /> {t("storage.scanHome")}
              </button>
              <button className="btn" onClick={() => start("pick")}>
                <FolderSearch aria-hidden="true" /> {t("storage.pick")}
              </button>
            </>
          )
        }
      />
      {error ? <ErrorNote error={error} /> : null}
      {running && (
        <div className="card" aria-live="polite">
          <div className="stat-label">{t("storage.scanning")}</div>
          <div className="stat-value">
            {progress ? t("storage.progress", { count: formatNumber(progress[0], locale), size: formatBytes(progress[1], locale) }) : "…"}
          </div>
          <Skeleton lines={2} />
        </div>
      )}
      {!running && !summary && <div className="card empty">{t("storage.empty")}</div>}
      {!running && summary && (
        <>
          <div className="card">
            <div className="stat-label mono selectable">{summary.root_display}</div>
            <div className="stat-value">{formatBytes(summary.total_bytes, locale)}</div>
            <div className="stat-sub">
              {t("storage.summary", {
                size: formatBytes(summary.total_bytes, locale),
                files: formatNumber(summary.files, locale),
                dirs: formatNumber(summary.dirs, locale),
                secs: (summary.duration_ms / 1000).toFixed(1),
              })}
            </div>
            <div className="faint">{t("storage.skipped", { special: summary.skipped_special, unreadable: summary.unreadable })}</div>
          </div>
          {summary.truncated && <Note kind="warn">{t("storage.truncated")}</Note>}
          {summary.cancelled && <Note kind="warn">{t("storage.cancelled")}</Note>}
          <div className="row" style={{ margin: "24px 0 12px", justifyContent: "space-between" }}>
            <div className="seg" role="group">
              <button aria-pressed={tab === "folders"} onClick={() => setTab("folders")}>{t("storage.folders")}</button>
              <button aria-pressed={tab === "files"} onClick={() => setTab("files")}>{t("storage.largest")}</button>
            </div>
            <input className="input" placeholder={t("storage.filter")} aria-label={t("storage.filter")} value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          {tab === "folders" && level && (
            <>
              <nav className="crumbs" aria-label="Fil d'Ariane">
                {level.crumbs.map((c, i) => (
                  <span key={c.id}>
                    {i > 0 && <span className="faint"> / </span>}
                    <button onClick={() => openLevel(c.id)}>{c.name}</button>
                  </span>
                ))}
              </nav>
              <div className="list">
                {children.map((c) => (
                  <div key={c.id} className={`list-row ${c.has_children ? "clickable" : ""}`} onClick={() => c.has_children && openLevel(c.id)}>
                    <div style={{ minWidth: 0 }}>
                      <div className="list-title">{c.name}</div>
                      <div className="list-meta">{t("common.files", { count: formatNumber(c.files, locale) })}</div>
                      <div className="size-bar" style={{ width: `${Math.max(1, (c.size / max) * 100)}%` }} />
                    </div>
                    <div className="row">
                      <span className="size-cell">{formatBytes(c.size, locale)}</span>
                      <button className="btn small ghost" disabled={!canReveal} title={t("storage.reveal")} onClick={(e) => { e.stopPropagation(); void reveal("folder", c.id); }}>
                        <FolderOpen aria-hidden="true" /><span className="visually-hidden">{t("storage.reveal")}</span>
                      </button>
                    </div>
                  </div>
                ))}
                {level.own_files_count > 0 && (
                  <div className="list-row">
                    <div className="list-meta">{t("storage.ownFiles")} · {t("common.files", { count: formatNumber(level.own_files_count, locale) })}</div>
                    <span className="size-cell">{formatBytes(level.own_files_bytes, locale)}</span>
                  </div>
                )}
              </div>
            </>
          )}
          {tab === "files" && <TrashBar trash={trash} />}
          {tab === "files" && (
            <div className="list">
              {files.map((x) => (
                <div key={x.id} className="list-row">
                  <label className="row" style={{ minWidth: 0, flexWrap: "nowrap" }}>
                    <TrashCheck trash={trash} file={x} />
                    <span style={{ minWidth: 0 }}>
                      <span className="list-title">{x.name}</span>
                      <span className="list-meta mono" style={{ display: "block" }}>{x.folder || "."} · {formatDay(x.modified, locale)}</span>
                    </span>
                  </label>
                  <div className="row">
                    <span className="size-cell">{formatBytes(x.size, locale)}</span>
                    <button className="btn small ghost" disabled={!canReveal} title={t("storage.reveal")} onClick={() => void reveal("file", x.id)}>
                      <FolderOpen aria-hidden="true" /><span className="visually-hidden">{t("storage.reveal")}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
