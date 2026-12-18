// Écran de résultats CMM 5 (kit presse `cmm.<module>.scan.results.jpg`, 4 modules superposables) :
// titre centré sur une ou deux lignes, bouton vitré, une grande carte à gauche (trois pictogrammes),
// puis des cartes empilées à droite. Une carte n'existe que si ses données existent.

import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { useI18n } from "../../i18n";

export interface BoardCard {
  id: string;
  title: string;
  text?: string;
  /** Grande carte : jusqu'à trois pictogrammes, le principal au centre. Autres : le premier. */
  icons: (string | undefined)[];
  /** Boutons du bas : `primary` = bouton blanc du kit. */
  actions: { label: string; onClick: () => void; primary?: boolean; disabled?: boolean }[];
}

/** Cartes déjà traitées : « OK » au retour, même si leurs données ont disparu avec le nettoyage. */
export interface TreatedStore {
  done: ReadonlySet<string>;
  memo: Map<string, { card: BoardCard; at: number }>;
}
export const Treated = createContext<TreatedStore>({ done: new Set(), memo: new Map() });

export function Board({
  title,
  action,
  cards,
  note,
}: {
  title: string;
  action?: { label: string; onClick: () => void };
  cards: BoardCard[];
  note?: ReactNode;
}) {
  const { t } = useI18n();
  const { done, memo } = useContext(Treated);
  const shown = [...cards];
  for (const id of done) {
    const old = memo.get(id);
    if (old && !cards.some((c) => c.id === id)) shown.splice(old.at, 0, { ...old.card, actions: [] });
  }
  cards.forEach((card, at) => {
    if (!done.has(card.id)) memo.set(card.id, { card, at });
  });
  return (
    <section className="lb" aria-labelledby="lb-title">
      <h1 id="lb-title" className="lb-title mv">
        {title}
      </h1>
      {action && (
        <button type="button" className="lb-all mv" onClick={action.onClick}>
          {action.label}
        </button>
      )}
      {note && <div className="lb-note mv">{note}</div>}
      <ul className={`lb-cards mv lb-n${Math.min(shown.length, 4)}`} style={{ "--mv-i": 1 } as CSSProperties} role="list">
        {shown.slice(0, 4).map((c, i) => {
          const icons = c.icons.filter((x): x is string => !!x);
          return (
            <li key={c.id} className={`lb-card${i === 0 ? " lb-big" : ""}${done.has(c.id) ? " lb-done" : ""}`}>
              <h2>{c.title}</h2>
              {c.text && <p>{c.text}</p>}
              <div className="lb-art" aria-hidden="true">
                {(i === 0 ? icons : icons.slice(0, 1)).map((src, n) => (
                  <img key={n} src={src} alt="" draggable={false} />
                ))}
              </div>
              <footer>
                {done.has(c.id) && <span className="lb-ok">{t("exec.okBadge")}</span>}
                {c.actions.map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    className={a.primary ? "lb-btn lb-btn-primary" : "lb-btn"}
                    disabled={a.disabled}
                    aria-label={`${a.label} : ${c.title}`}
                    onClick={a.onClick}
                  >
                    {a.label}
                  </button>
                ))}
              </footer>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
