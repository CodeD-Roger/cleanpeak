// Menu qui s'ouvre vers le haut sur un écran d'accueil (type d'analyse, dossier à analyser) : choix
// coché, puis une commande à part. Clavier : flèches, Début, Fin, Échap.

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import "./dropup.css";

export interface DropUpProps<K extends string> {
  label: string;
  value: K;
  items: { id: K; label: string; title?: string; icon?: ReactNode }[];
  onChange: (id: K) => void;
  command?: { label: string; icon?: ReactNode; onClick: () => void; disabled?: boolean; reason?: string };
  className?: string;
}

export function DropUp<K extends string>({ label, value, items, onChange, command, className }: DropUpProps<K>) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const rows = () => [...(root.current?.querySelectorAll<HTMLButtonElement>("[role^=menuitem]:not(:disabled)") ?? [])];
  useEffect(() => {
    if (!open) return;
    (rows().find((b) => b.getAttribute("aria-checked") === "true") ?? rows()[0])?.focus();
    const out = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", out);
    return () => document.removeEventListener("pointerdown", out);
  }, [open]);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const now = items.find((i) => i.id === value);
  return (
    <div
      ref={root}
      className={`cm-drop${className ? ` ${className}` : ""}`}
      onKeyDown={(e) => {
        if (!open) return;
        const l = rows();
        const i = l.indexOf(document.activeElement as HTMLButtonElement);
        const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: l.length - 1 }[e.key];
        if (to !== undefined) {
          e.preventDefault();
          l[(to + l.length) % l.length]?.focus();
        } else if (e.key === "Escape") {
          e.stopPropagation();
          close();
        } else if (e.key === "Tab") setOpen(false);
      }}
    >
      {open && (
        <div className="cm-drop-pop" role="menu" id={id} aria-label={label}>
          {items.map((i) => (
            <button
              key={i.id}
              type="button"
              role="menuitemradio"
              aria-checked={i.id === value}
              title={i.title}
              tabIndex={-1}
              onClick={() => {
                onChange(i.id);
                close();
              }}
            >
              {i.icon}
              <span>{i.label}</span>
            </button>
          ))}
          {command && (
            <>
              <hr />
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                disabled={command.disabled}
                title={command.disabled ? command.reason : undefined}
                onClick={() => {
                  close();
                  command.onClick();
                }}
              >
                {command.icon}
                <span>{command.label}</span>
              </button>
            </>
          )}
        </div>
      )}
      <button ref={trigger} type="button" className="cm-drop-btn" title={now?.title} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={`${label} : ${now?.label ?? ""}`} onClick={() => setOpen((v) => !v)}>
        {now?.icon}
        <span>{now?.label}</span>
        <ChevronDown className="cm-drop-v" aria-hidden />
      </button>
    </div>
  );
}
