// Feuille « mode d'emploi » de Moonlock (démonstration de 10 min, 4 min et 6 min 25 s) : liste à gauche
// avec l'état de chaque ligne, explication à droite, pied avec l'action. Deux usages : les réglages de
// Windows (état lu par le moteur) et les conseils du coach (engagements gardés sur ce PC).

import { useState, type ReactNode } from "react";
import { AppWindow, Check, Clock, DatabaseBackup, Download, KeyRound, Lock, MousePointerClick, Share2, SlidersHorizontal, Smartphone, Vault, Wifi, type LucideIcon } from "lucide-react";
import { api } from "../../bridge/api";
import type { HardeningSetting } from "../../bridge/types";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { HABITS, SETTINGS } from "./guides";

interface Line {
  id: string;
  title: string;
  pill?: { text: string; tone: "ok" | "todo" | "wait" };
}

function Sheet({ title, text, lines, active, onActive, children, foot }: { title: string; text: string; lines: Line[]; active: string; onActive: (id: string) => void; children: ReactNode; foot: ReactNode }) {
  return (
    <div className="mg cm-sheet mg-two gd" data-sheet>
      <aside className="mg-side">
        <h1>{title}</h1>
        <p>{text}</p>
        <ul role="list">
          {lines.map((l) => (
            <li key={l.id}>
              <button type="button" aria-current={l.id === active ? "true" : undefined} onClick={() => onActive(l.id)}>
                <span>
                  <b>{l.title}</b>
                </span>
                {l.pill && (
                  <i className={`gd-pill gd-${l.pill.tone}`}>
                    {l.pill.tone === "ok" && <Check aria-hidden />}
                    {l.pill.text}
                  </i>
                )}
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <div className="mg-main">
        <article className="mg-scroll" key={active}>
          {children}
        </article>
        <footer className="mg-foot">{foot}</footer>
      </div>
    </div>
  );
}

const RANK = { attention: 0, unknown: 1, ok: 2 };
/** Réglages qui ont un mode d'emploi, ceux à revoir en premier. */
export function reviewable(list: HardeningSetting[]): HardeningSetting[] {
  return list.filter((s) => s.id in SETTINGS.fr).sort((a, b) => RANK[a.state] - RANK[b.state]);
}

export function SystemSheet({ list, at, onChecked }: { list: HardeningSetting[]; at: number; onChecked: (l: HardeningSetting[]) => void }) {
  const { t, locale } = useI18n();
  const { demo } = useStore();
  // L'ordre reste celui de l'ouverture : une ligne réglée ne saute pas ailleurs pendant la lecture.
  const [order] = useState(() => reviewable(list).map((s) => s.id));
  const [active, setActive] = useState<string>(order[0] ?? "");
  const [busy, setBusy] = useState<"one" | "all" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const by = new Map(list.map((s) => [s.id, s]));
  const s = by.get(active as HardeningSetting["id"]);
  const guide = s && SETTINGS[locale][s.id];
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  const check = (what: "one" | "all") => {
    setBusy(what);
    setError(null);
    api
      .hardeningCheck()
      .then(onChecked, fail)
      .finally(() => setBusy(null));
  };
  return (
    <Sheet
      title={t("ms.list.title")}
      text={t("ms.list.text")}
      active={active}
      onActive={setActive}
      lines={order.map((id) => {
        const st = by.get(id)?.state ?? "unknown";
        return {
          id,
          title: SETTINGS[locale][id]!.title,
          pill: busy === "all" || (busy === "one" && id === active) ? { text: t("ms.waiting"), tone: "wait" as const } : st === "ok" ? { text: t("ms.done"), tone: "ok" as const } : st === "attention" ? undefined : { text: t("ms.unknown"), tone: "todo" as const },
        };
      })}
      foot={
        <>
          <p>{t("ms.last", { date: new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(at) })}</p>
          <button type="button" className="mg-go" disabled={!!busy || demo} title={demo ? t("app.demo") : undefined} onClick={() => check("all")}>
            {t("ml.check")}
          </button>
        </>
      }
    >
      {s && guide && (
        <>
          <h2>{guide.title}</h2>
          <p className="mg-text">{guide.why}</p>
          {s.state === "unknown" && <p className="mg-text gd-note">{t("ms.unknownText")}</p>}
          <hr />
          <h3>{t("ms.how")}</h3>
          <ol className="gd-steps">
            {guide.steps.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
          {s.panel && (
            <button
              type="button"
              className="gd-btn"
              disabled={demo}
              onClick={() => {
                setError(null);
                api.hardeningOpen(s.panel!).catch(fail);
              }}
            >
              {t("ms.open")}
            </button>
          )}
          <hr />
          <h3>{t(s.state === "ok" ? "ms.good" : "ms.ready")}</h3>
          <p className="mg-text">{t(s.state === "ok" ? "ms.goodText" : "ms.readyText")}</p>
          {s.state !== "ok" && (
            <button type="button" className="gd-btn" disabled={!!busy || demo} onClick={() => check("one")}>
              <Check aria-hidden /> {t("ms.send")}
            </button>
          )}
          {error && (
            <p className="mg-text gd-error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </Sheet>
  );
}

const ICONS: Record<string, LucideIcon> = { key: KeyRound, vault: Vault, phone: Smartphone, mouse: MousePointerClick, wifi: Wifi, sliders: SlidersHorizontal, window: AppWindow, download: Download, backup: DatabaseBackup, lock: Lock, share: Share2, clock: Clock };
const PLEDGES = "cleanpeak.coach";

export function readPledges(): string[] | Error {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(PLEDGES) ?? "[]");
    if (!Array.isArray(v)) throw new Error("Liste des engagements invalide");
    return [...new Set(v.filter((x): x is string => HABITS.fr.some((h) => h.id === x)))];
  } catch (e) {
    console.warn("engagements illisibles", e);
    return e instanceof Error ? e : new Error(String(e));
  }
}

export function CoachSheet() {
  const { t, locale } = useI18n();
  const habits = HABITS[locale];
  const [active, setActive] = useState(habits[0]!.id);
  const [kept, setKept] = useState(readPledges);
  const [error, setError] = useState(false);
  const h = habits.find((x) => x.id === active)!;
  const Icon = ICONS[h.icon]!;
  if (kept instanceof Error) return <p role="alert" className="mg cm-sheet">{kept.message}</p>;
  const on = kept.includes(h.id);
  const pledge = () => {
    const next = on ? kept.filter((x) => x !== h.id) : [...kept, h.id];
    try {
      localStorage.setItem(PLEDGES, JSON.stringify(next));
      setError(false);
    } catch {
      setError(true);
      return;
    }
    setKept(next);
    if (on) return;
    // Conseil suivant pas encore adopté.
    const i = habits.findIndex((x) => x.id === h.id);
    const after = [...habits.slice(i + 1), ...habits.slice(0, i)].find((x) => !next.includes(x.id));
    if (after) setActive(after.id);
  };
  return (
    <Sheet
      title={t("mh.list.title")}
      text={t("mh.list.text")}
      active={active}
      onActive={setActive}
      lines={habits.map((x) => ({ id: x.id, title: x.title, pill: kept.includes(x.id) ? { text: t("mh.kept"), tone: "ok" } : undefined }))}
      foot={
        <>
          <p aria-live="polite">
            <b>{t("mh.count", { count: kept.length, total: habits.length })}</b>
            {error && <span>{t("mh.notSaved")}</span>}
          </p>
          <button type="button" className="mg-go" onClick={pledge}>
            {t(on ? "mh.undo" : "mh.deal")}
          </button>
        </>
      }
    >
      <h2>{h.title}</h2>
      <p className="mg-text">{h.intro}</p>
      <div className="gd-art" aria-hidden="true">
        <Icon />
      </div>
      {h.parts.map(([a, b]) => (
        <section key={a}>
          <h3>{a}</h3>
          <p className="mg-text">{b}</p>
        </section>
      ))}
    </Sheet>
  );
}
