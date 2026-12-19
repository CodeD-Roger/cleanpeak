import { adjustedLevel } from "./storageChanges";
// Télescope CMM 5 (kit `cmm.spaceLens.result.jpg`) : volume et contenu du dossier à gauche, fil
// d'Ariane et bulles proportionnelles à droite. Les fichiers du dossier ouvert se cochent un à un et
// partent à la Corbeille après confirmation ; un dossier entier ne se supprime pas d'ici.

import { ChevronLeft, File, Folder, HardDrive } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../bridge/api";
import type { DiskInfo, FileView, FolderFiles, NodeView, StorageLevel, StorageSummary } from "../../bridge/types";
import { useAnalysis } from "../../app/analyses";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { formatBytes, formatNumber, percent } from "../../lib/format";
import { packBubbles } from "./facts";
import { TrashBar, TrashCheck, useTrash } from "./trash";

const SHOWN = 8;

/** Disque qui contient le chemin : le plus long point de montage qui le préfixe. */
export function diskOf(disks: DiskInfo[], root: string): DiskInfo | null {
  const low = root.toLowerCase();
  return (
    disks
      .filter((d) => low.startsWith(d.mount.toLowerCase()))
      .sort((a, b) => b.mount.length - a.mount.length)[0] ?? null
  );
}

export function SpaceLens({ summary, first, gone, onGone }: { gone?: FileView[]; onGone: (files: FileView[]) => void; summary: StorageSummary; first: StorageLevel }) {
  const { t, locale } = useI18n();
  const { analyses, info, demo } = useStore();
  const [raw, setLevel] = useState(first);
  const level = useMemo(() => adjustedLevel(raw, gone ?? []), [raw, gone]);
  const [picked, setPicked] = useState<number | null>(null);
  const snapshot = useAnalysis(analyses.snapshot);
  const disk = snapshot.s === "results" ? diskOf(snapshot.data.disks, summary.root_display) : null;
  const [error, setError] = useState<unknown>(null);
  const canReveal = info.capabilities.panels && !demo;

  useEffect(() => {
    analyses.snapshot.start(api.systemSnapshot);
  }, [analyses]);

  /** Fichiers du dossier ouvert, demandés au clic ; `null` : liste des dossiers. */
  const [own, setOwn] = useState<FolderFiles | null>(null);
  const trash = useTrash("largest", summary.scan_id, own?.files ?? [], (ids) => {
    const left = own?.files.filter((f) => ids.includes(f.id)) ?? [];
    if (!left.length) return;
    setOwn((o) => o && { ...o, files: o.files.filter((f) => !ids.includes(f.id)) });
    onGone(left);
  });

  const open = useCallback((id: number) => {
    setOwn(null);
    trash.reset();
    setError(null);
    api
      .storageLevel(id)
      .then((l) => {
        setLevel(l);
        setPicked(null);
      })
      .catch(setError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const here = level.crumbs[level.crumbs.length - 1];
  const parent = level.crumbs[level.crumbs.length - 2];
  // Un dossier ouvert entre-temps rend la réponse inutile.
  const wanted = useRef(here.id);
  wanted.current = here.id;
  const showFiles = () => {
    setError(null);
    const id = here.id;
    api
      .storageFolderFiles(summary.scan_id, id)
      .then((f) => wanted.current === id && f && setOwn(f))
      .catch(setError);
  };
  const shown = level.children.slice(0, SHOWN);
  const rest = level.children.slice(SHOWN);
  const otherBytes = rest.reduce((a, c) => a + c.size, 0) + level.own_files_bytes;
  const items = useMemo(
    () => [...shown.map((n) => ({ n, size: n.size })), ...(otherBytes > 0 ? [{ n: null, size: otherBytes }] : [])],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [level],
  );
  const bubbles = useMemo(() => packBubbles(items.map((i) => i.size)), [items]);
  const used = disk ? disk.total - disk.available : null;
  const sel = level.children.find((c) => c.id === picked);

  // Clic : sélectionne ; second clic (ou Entrée) sur un dossier qui en contient : l'ouvre.
  const act = (n: NodeView) => (picked === n.id && n.has_children ? open(n.id) : setPicked(n.id));

  return (
    <section className="sl mv" aria-label={t("cm.sl.title")}>
      <aside className="sl-side">
        <div className="sl-disk">
          <strong>{disk ? (disk.label ? `${disk.label} (${disk.mount})` : disk.mount) : summary.root_display}</strong>
          <span>
            {disk ? t("cm.sl.used", { used: formatBytes(used, locale), total: formatBytes(disk.total, locale) }) : formatBytes(summary.total_bytes, locale)}
          </span>
          {disk && (
            <div className="sl-bar" aria-hidden="true">
              <i style={{ width: `${percent(used, disk.total) ?? 0}%` }} />
            </div>
          )}
        </div>
        <div className="sl-list">
          <header>
            <Folder aria-hidden="true" className="sl-folder" />
            <div>
              <strong>{here.name}</strong>
              <span>
                {formatBytes(here.size, locale)} | {t("common.files", { count: formatNumber(here.files, locale) })}
              </span>
            </div>
          </header>
          {own ? (
            <>
              <button type="button" className="sl-back" onClick={() => (setOwn(null), trash.reset())}>
                <ChevronLeft aria-hidden="true" />
                {t("cm.sl.folders")}
              </button>
              <ul role="list" aria-label={t("storage.ownFiles")}>
                {own.files.map((f) => (
                  <li key={f.id} className="sl-file" title={f.name}>
                    <TrashCheck trash={trash} file={f} />
                    <span>{f.name}</span>
                    <b>{formatBytes(f.size, locale)}</b>
                  </li>
                ))}
                {own.files.length === 0 && <li className="sl-file">{t("cm.sl.noFiles")}</li>}
                {own.partial && <li className="sl-file">{t("cm.sl.partial")}</li>}
              </ul>
              <TrashBar trash={trash} />
            </>
          ) : (
          <ul role="list">
            {level.children.map((c) => (
              <li key={c.id}>
                <button type="button" aria-pressed={picked === c.id} onClick={() => act(c)} title={c.has_children ? t("cm.sl.openHint") : c.name}>
                  <Folder aria-hidden="true" className="sl-folder" />
                  <span>{c.name}</span>
                  <b>{formatBytes(c.size, locale)}</b>
                </button>
              </li>
            ))}
            {level.own_files_count > 0 && (
              <li className="sl-mine">
                <button type="button" onClick={showFiles} title={t("cm.sl.showFiles")}>
                  <File aria-hidden="true" />
                  <span>{t("storage.ownFiles")}</span>
                  <b>{formatBytes(level.own_files_bytes, locale)}</b>
                </button>
              </li>
            )}
          </ul>
          )}
        </div>
      </aside>
      <div className="sl-main">
        <nav className="sl-crumbs" aria-label={t("cm.sl.path")}>
          <button type="button" className="sl-up" disabled={!parent} aria-label={t("cm.back")} onClick={() => parent && open(parent.id)}>
            <ChevronLeft aria-hidden="true" />
          </button>
          {level.crumbs.map((c, i) => (
            <span key={c.id}>
              {i > 0 && <em aria-hidden="true">›</em>}
              <button type="button" aria-current={c.id === here.id ? "page" : undefined} onClick={() => open(c.id)}>
                {i === 0 ? <HardDrive aria-hidden="true" /> : <Folder aria-hidden="true" className="sl-folder" />}
                {c.name}
              </button>
            </span>
          ))}
        </nav>
        <div className="sl-field">
          <div className="sl-pack" key={here.id}>
          {items.length === 0 && <p className="sl-empty">{t("cm.sl.empty")}</p>}
          {items.map(({ n, size }, i) => {
            const b = bubbles[i];
            const style = { left: `${b.x - b.r}%`, top: `${b.y - b.r}%`, width: `${2 * b.r}%`, height: `${2 * b.r}%`, fontSize: `${Math.max(0.62, b.r / 22)}em` };
            return n ? (
              <button key={n.id} type="button" className="sl-bubble" style={style} aria-pressed={picked === n.id} aria-label={`${n.name}, ${formatBytes(size, locale)}`} onClick={() => act(n)}>
                <Folder aria-hidden="true" className="sl-folder" />
                <span>{n.name}</span>
                <b>{formatBytes(size, locale)}</b>
              </button>
            ) : (
              <div key="other" className="sl-bubble sl-other" style={style}>
                <span>{t("cm.sl.other")}</span>
                <b>{formatBytes(size, locale)}</b>
              </div>
            );
          })}
          </div>
        </div>
        <footer className="sl-foot">
          <p role="status">
            {snapshot.s === "error" ? String(snapshot.error) : error
              ? error instanceof Error
                ? error.message
                : String(error)
              : sel
                ? `${sel.name} | ${formatBytes(sel.size, locale)}`
                : [
                    summary.cancelled ? t("storage.cancelled") : summary.truncated ? t("storage.truncated") : "",
                    t("storage.skipped", { special: formatNumber(summary.skipped_special, locale), unreadable: formatNumber(summary.unreadable, locale) }),
                  ]
                    .filter(Boolean)
                    .join(" ")}
          </p>
          {sel?.has_children && (
            <button type="button" className="lb-btn" onClick={() => open(sel.id)}>
              {t("cm.card.open")}
            </button>
          )}
          <button
            type="button"
            className="sl-reveal"
            disabled={!sel || !canReveal}
            title={canReveal ? undefined : demo ? t("app.demo") : t("common.unsupportedOs")}
            onClick={() => sel && api.storageReveal("folder", sel.id).catch(setError)}
          >
            {t("storage.reveal")}
          </button>
        </footer>
      </div>
    </section>
  );
}
