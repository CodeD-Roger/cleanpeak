// Écran de résultats CMM 5 (kit presse `cmm.<module>.scan.results.jpg`, 4 modules superposables) :
// titre centré sur une ou deux lignes, bouton vitré, une grande carte à gauche (trois pictogrammes),
// puis des cartes empilées à droite. Une carte n'existe que si ses données existent.

import type { CSSProperties, ReactNode } from "react";

export interface BoardCard {
  id: string;
  title: string;
  text?: string;
  /** Grande carte : jusqu'à trois pictogrammes, le principal au centre. Autres : le premier. */
  icons: (string | undefined)[];
  /** Boutons du bas : `primary` = bouton blanc du kit. */
  actions: { label: string; onClick: () => void; primary?: boolean; disabled?: boolean }[];
}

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
      <ul className={`lb-cards mv lb-n${Math.min(cards.length, 4)}`} style={{ "--mv-i": 1 } as CSSProperties} role="list">
        {cards.slice(0, 4).map((c, i) => {
          const icons = c.icons.filter((x): x is string => !!x);
          return (
            <li key={c.id} className={`lb-card${i === 0 ? " lb-big" : ""}`}>
              <h2>{c.title}</h2>
              {c.text && <p>{c.text}</p>}
              <div className="lb-art" aria-hidden="true">
                {(i === 0 ? icons : icons.slice(0, 1)).map((src, n) => (
                  <img key={n} src={src} alt="" draggable={false} />
                ))}
              </div>
              <footer>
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
