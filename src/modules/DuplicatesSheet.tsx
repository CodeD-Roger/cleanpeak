// Doublons (démonstration, 13 min 38 s) : un groupe par ligne à gauche ; à droite les exemplaires en
// vignettes, l'aperçu et la fiche de celui qu'on regarde. Un exemplaire reste toujours dans le groupe.

import { FolderOpen } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../bridge/api";
import type { DuplicateReport, FileView } from "../bridge/types";
import { useStore } from "../app/store";
import { ErrorNote, Note } from "../components/ui";
import { useI18n } from "../i18n";
import { sum } from "./live/facts";
import { extra } from "./ClutterManager";
import { formatBytes, formatDay, formatNumber } from "../lib/format";
import "./duplicates.css";

const IMAGE = /\.(jpe?g|png|gif|webp|bmp)$/i;
/** Comme le moteur : au-delà, l'icône suffit. */
const MAX = 25 * 2 ** 20;
const PAGE = 100;
const ext = (n: string) => /\.([^.\\/]{1,5})$/.exec(n)?.[1]?.toUpperCase() ?? "";

/** Aperçu lu par le moteur, par identifiant de l'analyse. `null` : pas une image, trop lourde, ou illisible (l'icône reste). */
function usePreview(f: FileView, similar: boolean): string | null {
  const [shown, setShown] = useState<{ id: number; url: string } | null>(null);
  useEffect(() => {
    if (!IMAGE.test(f.name) || f.size > MAX) return;
    let url: string | null = null;
    let live = true;
    api.duplicatesPreview(f.id, similar).then(
      (b) => {
        if (!live) return;
        url = URL.createObjectURL(new Blob([b]));
        setShown({ id: f.id, url });
      },
      (e: unknown) => console.warn("aperçu indisponible", e),
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [f.id, f.name, f.size, similar]);
  return shown?.id === f.id ? shown.url : null;
}

function Picture({ url, name }: { url: string | null; name: string }) {
  const [bad, setBad] = useState<string | null>(null);
  return url && bad !== url ? (
    <img src={url} alt="" draggable={false} onError={() => setBad(url)} />
  ) : (
    <span className="dp-file" aria-hidden="true">
      <i className="mg-glyph" />
      <b>{ext(name)}</b>
    </span>
  );
}

/** Vignette d'une image similaire : chacune a la sienne. */
function Own({ f }: { f: FileView }) {
  return <Picture url={usePreview(f, true)} name={f.name} />;
}

export interface DuplicatesSheetProps {
  /** Images qui se ressemblent, au lieu de copies exactes. */
  similar?: boolean;
  report: DuplicateReport;
  selected: ReadonlySet<string>;
  /** Demande de sélection : l'appelant garantit un exemplaire par groupe. */
  onSelected: (next: Set<string>) => void;
  error: unknown;
  onError: (e: unknown) => void;
  canReveal: boolean;
  action: { label: string; onClick: () => void; disabled: boolean; reason?: string };
}

export function DuplicatesSheet({ similar = false, report, selected, onSelected, error, onError, canReveal, action }: DuplicatesSheetProps) {
  const { t, locale } = useI18n();
  const { demo } = useStore();
  const [sort, setSort] = useState<"size" | "name">("size");
  const [at, setAt] = useState<number | null>(null);
  const [file, setFile] = useState<number | null>(null);
  const [shown, setShown] = useState(PAGE);
  const groups = useMemo(() => {
    const total = (g: DuplicateReport["groups"][number]) => extra(g.files);
    return [...report.groups].sort((a, b) => (sort === "size" ? total(b) - total(a) : 0) || a.files[0]!.name.localeCompare(b.files[0]!.name, locale));
  }, [report, sort, locale]);
  // L'exemplaire le plus ancien identifie le groupe ; s'il part, le premier groupe reprend la main.
  const group = groups.find((g) => g.files.some((f) => f.id === at)) ?? groups[0];
  const copies = (gs: typeof groups) => gs.flatMap((g) => g.files.slice(1).filter((f) => f.removable).map((f) => String(f.id)));
  const of = (g: (typeof groups)[number]) => g.files.filter((f) => selected.has(String(f.id))).length;
  const chosen = groups.flatMap((g) => g.files.filter((f) => selected.has(String(f.id))));
  const current = group && (group.files.find((f) => f.id === file) ?? group.files[0]!);
  const rest = groups.length - shown;
  const pick = (v: string) => {
    const n = new Set(selected);
    const scope = v.endsWith("-all") ? groups : group ? [group] : [];
    for (const g of scope) for (const f of g.files) n.delete(String(f.id));
    if (v.startsWith("smart")) for (const id of copies(scope)) n.add(id);
    onSelected(n);
  };
  const mine = group ? group.files.filter((f) => selected.has(String(f.id))).map((f) => String(f.id)) : [];
  const smart = group ? copies([group]) : [];
  const mode = mine.length === 0 ? "none" : mine.length === smart.length && smart.every((x) => mine.includes(x)) ? "smart" : "some";
  return (
    <div className="mg cm-sheet mg-two dp" data-sheet>
      <div className="mg-tools">
        <label className="mg-menu">
          {t("mg.sort")}
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="size">{t("mg.sort.size")}</option>
            <option value="name">{t("mg.sort.name")}</option>
          </select>
        </label>
      </div>
      <aside className="mg-side">
        <h1>{t(similar ? "sim.found" : "dup.found")}</h1>
        <p>{t(similar ? "sim.foundText" : "dup.foundText")}</p>
        {report.groups.length < report.total_groups && <Note>{t("dup.limited", { shown: formatNumber(report.groups.length, locale), count: formatNumber(report.total_groups, locale) })}</Note>}
        <ul role="list">
          {groups.slice(0, shown).map((g) => {
            const n = of(g);
            return (
              <li key={g.files[0]!.id}>
                <button type="button" title={g.files[0]!.name} aria-current={g === group ? "true" : undefined} onClick={() => (setAt(g.files[0]!.id), setFile(null))}>
                  <i className="mg-glyph" aria-hidden="true" />
                  <span>
                    <b>{g.files[0]!.name}</b>
                    <small>{formatBytes(sum(g.files.map((f) => f.size)), locale)}</small>
                  </span>
                  <em className={n ? "dp-on" : "dp-off"}>{n ? `${n} / ${g.files.length}` : g.files.length}</em>
                </button>
              </li>
            );
          })}
        </ul>
        {rest > 0 && (
          <button type="button" className="mg-more" onClick={() => setShown((n) => n + PAGE)}>
            {t("mg.more", { count: formatNumber(Math.min(PAGE, rest), locale), rest: formatNumber(rest, locale) })}
          </button>
        )}
      </aside>
      <div className="mg-main">
        {error ? <ErrorNote error={error} /> : null}
        {group && current ? (
          <div className="dp-body" key={group.files[0]!.id}>
            <label className="mg-menu">
              {t("mg.select")}
              <select value={mode} onChange={(e) => pick(e.target.value)}>
                <option value="none">{t("mg.select.none")}</option>
                <option value="smart">{t("dup.smart")}</option>
                <option value="smart-all">{t("dup.smartAll")}</option>
                <option value="none-all">{t("dup.noneAll")}</option>
                {mode === "some" && (
                  <option value="some" disabled>
                    {t("mg.select.some")}
                  </option>
                )}
              </select>
            </label>
            <Copies
              similar={similar}
              files={group.files}
              current={current}
              selected={selected}
              onLook={(f) => setFile(f.id)}
              onToggle={(f) => {
                const n = new Set(selected);
                if (!n.delete(String(f.id))) n.add(String(f.id));
                setFile(f.id);
                onSelected(n);
              }}
              reveal={
                <button type="button" className="mg-i" disabled={!canReveal} title={demo ? t("app.demo") : t("storage.reveal")} aria-label={`${t("storage.reveal")} : ${current.name}`} onClick={() => (onError(null), api.duplicatesReveal(current.id, similar).catch(onError))}>
                  <FolderOpen aria-hidden />
                </button>
              }
            />
          </div>
        ) : (
          <p className="mg-empty dp-none">{t(similar ? "sim.none" : "dup.none")}</p>
        )}
        <footer className="mg-foot">
          <p aria-live="polite">
            <b>{t(chosen.length === 1 ? "mg.count.one" : "mg.count", { count: formatNumber(chosen.length, locale) })}</b>
            <span>{formatBytes(chosen.reduce((a, f) => a + f.size, 0), locale)}</span>
          </p>
          <button type="button" className="mg-go" disabled={action.disabled} title={action.disabled ? action.reason : undefined} onClick={action.onClick}>
            {action.label}
          </button>
        </footer>
      </div>
    </div>
  );
}

function Copies({ similar, files, current, selected, onLook, onToggle, reveal }: { similar: boolean; files: FileView[]; current: FileView; selected: ReadonlySet<string>; onLook: (f: FileView) => void; onToggle: (f: FileView) => void; reveal: React.ReactNode }) {
  const { t, locale } = useI18n();
  // Copies exactes : l'aperçu du premier exemplaire vaut pour tous.
  const url = usePreview(similar ? current : files[0]!, similar);
  return (
    <div className="dp-view">
      <ul className="dp-thumbs" role="list">
        {files.map((f) => (
          <li key={f.id} className={f.id === current.id ? "dp-now" : undefined}>
            <button type="button" aria-label={t("dup.look", { name: f.name, folder: f.folder || "." })} aria-pressed={f.id === current.id} onClick={() => onLook(f)}>
              {similar ? <Own f={f} /> : <Picture url={url} name={f.name} />}
            </button>
            <input type="checkbox" checked={selected.has(String(f.id))} disabled={!f.removable} title={f.removable ? undefined : t("trash.protected")} aria-label={t("trash.pick", { name: f.name, folder: f.folder || "." })} onChange={() => onToggle(f)} />
          </li>
        ))}
      </ul>
      <div className="dp-card">
        <div className="dp-big">
          <Picture url={url} name={current.name} />
        </div>
        <h2>{current.name}</h2>
        <p>
          <span title={current.folder}>{current.folder || "."}</span>
          {reveal}
        </p>
        <dl>
          <dt>{t("dup.modified")}</dt>
          <dd>{current.modified ? formatDay(current.modified, locale) : t("common.unknown")}</dd>
          <dt>{t("dup.size")}</dt>
          <dd>{formatBytes(current.size, locale)}</dd>
          <dt>{t("dup.type")}</dt>
          <dd>{ext(current.name) || t("common.unknown")}</dd>
        </dl>
      </div>
    </div>
  );
}
