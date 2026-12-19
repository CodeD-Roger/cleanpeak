// « Gestionnaire » d'un module (démonstration, 4 min 16 s) : feuille claire, recherche et « Trier par »
// en haut à droite, colonne de groupes facultative, « Sélectionner : Tout », lignes dépliables, puis le
// total et le bouton d'action en bas. Le même pour tous les modules ; chaque module fournit ses lignes.

import { ChevronRight, EyeOff, Info, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../i18n";
import { formatBytes, formatDay, formatNumber } from "../lib/format";
import "./manager.css";

/** `given` : ordre fourni par le module (recommandés d'abord). */
export type SortKey = "size" | "name" | "date" | "given";

export interface MItem {
  id: string;
  name: string;
  /** Deuxième ligne, discrète (dossier, éditeur…). */
  sub?: string;
  icon?: string;
  size?: number | null;
  /** Date en secondes. */
  date?: number | null;
  /** Texte libre à droite, à la place de la date. */
  note?: string;
  /** Non cochable, avec son motif. */
  blocked?: string;
  /** Nom lu par les lecteurs d'écran pour la case. */
  label?: string;
  /** Explication derrière le « i ». */
  info?: string;
  /** Contenu d'un dossier : la ligne se déplie. Seuls les enfants portent alors la sélection. */
  children?: MItem[];
  right?: ReactNode;
}

export interface MGroup {
  glyph?: ReactNode;
  id: string;
  name: string;
  sub?: string;
  badge?: string;
  icon?: string;
  off?: boolean;
  title?: string;
}

export interface ManagerProps {
  title: string;
  text?: string;
  items: MItem[];
  groups?: { header?: ReactNode; title: string; text?: string; list: MGroup[]; active: string; onActive: (id: string) => void };
  /** Absent : liste sans cases. */
  selected?: ReadonlySet<string>;
  onSelected?: (s: Set<string>) => void;
  /** Choix supplémentaire du menu « Sélectionner » (ex. « Copies »). */
  smart?: { label: string; ids: () => string[] };
  sorts?: SortKey[];
  /** Phrase du pied ; à défaut « n éléments sélectionnés | taille ». */
  summary?: ReactNode;
  action?: { label: string; onClick: () => void; disabled?: boolean; reason?: string; danger?: boolean };
  /** Action sur toutes les lignes cochables, sans passer par les cases ; à droite de « Sélectionner ». */
  allAction?: { label: (count: number) => string; onClick: (ids: string[]) => void; disabled?: boolean; reason?: string };
  /** « Ignorer » : ne plus jamais proposer ces lignes. Au-delà de `IGNORE_MAX` fichiers, c'est un dossier à exclure. */
  onIgnore?: (l: readonly MItem[]) => void;
  /** Messages au-dessus de la liste (erreur, réserve). */
  head?: ReactNode;
  empty?: string;
}

const PAGE = 200;
/** Même borne que le moteur. */
const IGNORE_MAX = 200;
export const leaves = (l: readonly MItem[]): MItem[] => l.flatMap((i) => (i.children ? leaves(i.children) : [i]));
const pickable = (l: readonly MItem[]) => leaves(l).filter((i) => !i.blocked);

export function sortItems(items: readonly MItem[], key: SortKey, locale: string): MItem[] {
  if (key === "given") return [...items];
  const by: Record<Exclude<SortKey, "given">, (a: MItem, b: MItem) => number> = {
    size: (a, b) => (b.size ?? -1) - (a.size ?? -1),
    date: (a, b) => (b.date ?? -1) - (a.date ?? -1),
    name: () => 0,
  };
  return [...items]
    .sort((a, b) => by[key](a, b) || a.name.localeCompare(b.name, locale))
    .map((i) => (i.children ? { ...i, children: sortItems(i.children, key, locale) } : i));
}

/** Recherche : une ligne reste si son nom, sa 2e ligne ou l'un de ses enfants correspond. */
export function searchItems(items: readonly MItem[], q: string): MItem[] {
  const f = q.trim().toLowerCase();
  if (!f) return [...items];
  const hit = (i: MItem) => `${i.name} ${i.sub ?? ""}`.toLowerCase().includes(f);
  return items.flatMap((i) => {
    if (hit(i)) return [i];
    const c = i.children ? searchItems(i.children, q) : [];
    return c.length ? [{ ...i, children: c }] : [];
  });
}

/** Range des fichiers par premier dossier sous leur racine commune, comme les lignes par application de
 *  CleanPeak. Un dossier d'un seul fichier reste une ligne simple. */
export function byFolder<T>(files: readonly T[], path: (f: T) => string, item: (f: T, name: string) => MItem): MItem[] {
  const split = files.map((f) => path(f).split(/[\\/]/));
  let depth = 0;
  const first = split[0] ?? [];
  while (first.length > depth + 1 && split.every((p) => p.length > depth + 1 && p[depth] === first[depth])) depth++;
  const out: MItem[] = [];
  const dirs = new Map<string, { item: MItem; path: string }>();
  files.forEach((f, i) => {
    const p = split[i]!;
    if (p.length === depth + 1) return out.push(item(f, p[depth]!));
    const name = p[depth]!;
    let d = dirs.get(name);
    if (!d) {
      const dir = p.slice(0, depth + 1).join(path(f).includes("\\") ? "\\" : "/");
      d = { item: { id: `dir:${dir}`, name, size: 0, date: null, children: [] }, path: dir };
      dirs.set(name, d);
      out.push(d.item);
    }
    const leaf = item(f, p.slice(depth + 1).join("\\"));
    d.item.children!.push(leaf);
    d.item.size = (d.item.size ?? 0) + (leaf.size ?? 0);
    d.item.date = Math.max(d.item.date ?? 0, leaf.date ?? 0) || null;
  });
  return out.map((i) => (i.children?.length === 1 ? { ...i.children[0]!, name: `${i.name}\\${i.children[0]!.name}` } : i));
}

export function Manager(p: ManagerProps) {
  const { t, locale } = useI18n();
  const sorts = p.sorts ?? ["size", "name"];
  const [sort, setSort] = useState<SortKey>(sorts[0]!);
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const groupId = p.groups?.active;
  useEffect(() => {
    if (searching) field.current?.focus();
  }, [searching]);
  const items = useMemo(() => sortItems(searchItems(p.items, q), sort, locale), [p.items, q, sort, locale]);
  const { selected, onSelected } = p;
  const all = useMemo(() => pickable(items), [items]);
  const chosen = useMemo(() => (selected ? leaves(p.items).filter((i) => selected.has(i.id)) : []), [p.items, selected]);
  const on = selected ? all.filter((i) => selected.has(i.id)).length : 0;
  const mode = on === 0 ? "none" : on === all.length ? "all" : "some";
  const setMany = (l: readonly MItem[], value: boolean) => {
    const n = new Set(selected);
    for (const i of l) value ? n.add(i.id) : n.delete(i.id);
    onSelected?.(n);
  };
  const pick = (v: string) => {
    if (v === "all" || v === "none") return setMany(all, v === "all");
    if (v !== "smart" || !p.smart) return;
    const n = new Set(selected);
    for (const i of all) n.delete(i.id);
    for (const id of p.smart.ids()) n.add(id);
    onSelected?.(n);
  };
  return (
    <div className={`mg cm-sheet${p.groups ? " mg-two" : ""}`} data-sheet>
      <div className="mg-tools">
        {searching ? (
          <span className="mg-search">
            <Search aria-hidden />
            <input
              ref={field}
              type="text"
              value={q}
              placeholder={t("common.search")}
              aria-label={t("common.search")}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                e.stopPropagation();
                setQ("");
                setSearching(false);
              }}
            />
            <button type="button" aria-label={t("common.close")} onClick={() => (setQ(""), setSearching(false))}>
              <X aria-hidden />
            </button>
          </span>
        ) : (
          <button type="button" className="mg-loupe" aria-label={t("common.search")} onClick={() => setSearching(true)}>
            <Search aria-hidden />
          </button>
        )}
        {sorts.length > 1 && (
          <label className="mg-menu">
            {t("mg.sort")}
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              {sorts.map((k) => (
                <option key={k} value={k}>
                  {t(`mg.sort.${k}`)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {p.groups && (
        <aside className="mg-side">
          <h1>{p.groups.title}</h1>
          {p.groups.text && <p>{p.groups.text}</p>}
          {p.groups.header}
          <ul role="list">
            {p.groups.list.map((g) => (
              <li key={g.id}>
                <button type="button" className={g.off ? "mg-off" : undefined} title={g.title ?? g.name} aria-current={g.id === groupId ? "true" : undefined} onClick={() => p.groups!.onActive(g.id)}>
                  {g.glyph}
                  {g.icon && <img src={g.icon} alt="" draggable={false} />}
                  <span>
                    <b>{g.name}</b>
                    {g.sub && <small>{g.sub}</small>}
                  </span>
                  {g.badge && <em>{g.badge}</em>}
                </button>
              </li>
            ))}
          </ul>
        </aside>
      )}
      <div className="mg-main">
        <div className="mg-scroll" key={groupId}>
          <h2>{p.title}</h2>
          {p.text && <p className="mg-text">{p.text}</p>}
          {p.head}
          {selected && all.length > 0 && (
            <div className="mg-line">
            <label className="mg-menu mg-pick">
              {t("mg.select")}
              <select value={mode} onChange={(e) => pick(e.target.value)}>
                <option value="all">{t("mg.select.all")}</option>
                <option value="none">{t("mg.select.none")}</option>
                {p.smart && <option value="smart">{p.smart.label}</option>}
                {mode === "some" && (
                  <option value="some" disabled>
                    {t("mg.select.some")}
                  </option>
                )}
              </select>
            </label>
            {p.allAction && (
              <button type="button" className="mg-all" disabled={p.allAction.disabled} title={p.allAction.disabled ? p.allAction.reason : undefined} onClick={() => p.allAction!.onClick(all.map((i) => i.id))}>
                {p.allAction.label(all.length)}
              </button>
            )}
            </div>
          )}
          {items.length === 0 ? <p className="mg-empty">{q ? t("mg.nothing", { q }) : p.empty}</p> : <Rows items={items} selected={selected} onSet={setMany} onIgnore={p.onIgnore} open={!!q} />}
        </div>
        {(p.summary !== undefined || p.action || selected) && (
          <footer className="mg-foot">
            <p aria-live="polite">
              {p.summary ?? (
                <>
                  <b>{t(chosen.length === 1 ? "mg.count.one" : "mg.count", { count: formatNumber(chosen.length, locale) })}</b>
                  {chosen.some((i) => i.size != null) && <span>{formatBytes(chosen.reduce((a, i) => a + (i.size ?? 0), 0), locale)}</span>}
                </>
              )}
            </p>
            {p.action && (
              <button type="button" className="mg-go" disabled={p.action.disabled} title={p.action.disabled ? p.action.reason : undefined} onClick={p.action.onClick}>
                {p.action.label}
              </button>
            )}
          </footer>
        )}
      </div>
    </div>
  );
}

interface RowsProps {
  items: MItem[];
  selected?: ReadonlySet<string>;
  onSet: (l: readonly MItem[], value: boolean) => void;
  onIgnore?: ManagerProps["onIgnore"];
  /** Recherche en cours : les dossiers trouvés s'ouvrent. */
  open: boolean;
}

function Rows({ items, selected, onSet, onIgnore, open }: RowsProps) {
  const { t, locale } = useI18n();
  const [shown, setShown] = useState(PAGE);
  const rest = items.length - shown;
  return (
    <>
      <ul className="mg-rows" role="list">
        {items.slice(0, shown).map((i) => (
          <Row key={i.id} item={i} selected={selected} onSet={onSet} onIgnore={onIgnore} open={open} />
        ))}
      </ul>
      {rest > 0 && (
        <button type="button" className="mg-more" onClick={() => setShown((n) => n + PAGE)}>
          {t("mg.more", { count: formatNumber(Math.min(PAGE, rest), locale), rest: formatNumber(rest, locale) })}
        </button>
      )}
    </>
  );
}

function Row({ item: i, selected, onSet, onIgnore, open }: { item: MItem } & Omit<RowsProps, "items">) {
  const { t, locale } = useI18n();
  const [wanted, setWanted] = useState(false);
  const [about, setAbout] = useState(false);
  const unfolded = wanted || open;
  const mine = i.children ? pickable(i.children) : i.blocked ? [] : [i];
  const on = selected ? mine.filter((x) => selected.has(x.id)).length : 0;
  const some = on > 0 && on < mine.length;
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current) box.current.indeterminate = some;
  }, [some]);
  return (
    <li>
      <div className={`mg-row${i.children && unfolded ? " mg-open" : ""}`}>
        {selected && (
          <input
            ref={box}
            type="checkbox"
            checked={mine.length > 0 && on === mine.length}
            disabled={mine.length === 0}
            title={i.blocked}
            aria-label={i.label ?? i.name}
            onChange={() => onSet(mine, on !== mine.length)}
          />
        )}
        {i.icon ? <img src={i.icon} alt="" draggable={false} /> : <span className={`mg-glyph${i.children ? " mg-dir" : ""}`} aria-hidden="true" />}
        <span className="mg-name" title={i.sub ? `${i.name}\n${i.sub}` : i.name}>
          <b>{i.name}</b>
          {i.sub && <small>{i.sub}</small>}
          {about && <small className="mg-about">{i.info}</small>}
        </span>
        {(i.note || i.date) && <span className="mg-date">{i.note ?? formatDay(i.date!, locale)}</span>}
        {i.size != null && <span className="mg-size">{formatBytes(i.size, locale)}</span>}
        {i.right}
        {onIgnore && mine.length > 0 && mine.length <= IGNORE_MAX && (
          <button type="button" className="mg-i mg-ignore" aria-label={t("mg.ignoreOne", { name: i.name })} title={t("mg.ignore")} onClick={() => onIgnore(mine)}>
            <EyeOff aria-hidden />
          </button>
        )}
        {i.info && (
          <button type="button" className="mg-i" aria-expanded={about} aria-label={t("mg.about", { name: i.name })} onClick={() => setAbout((v) => !v)}>
            <Info aria-hidden />
          </button>
        )}
        {i.children && (
          <button type="button" className="mg-fold" aria-expanded={unfolded} aria-label={t("mg.unfold", { name: i.name })} onClick={() => setWanted((v) => !v)}>
            <ChevronRight aria-hidden />
          </button>
        )}
      </div>
      {i.children && unfolded && (
        <div className="mg-kids">
          <Rows items={i.children} selected={selected} onSet={onSet} onIgnore={onIgnore} open={open} />
        </div>
      )}
    </li>
  );
}
