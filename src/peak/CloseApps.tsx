// « Certaines applications doivent être fermées » (démonstration, 6 min 58 s). Le cache d'un navigateur
// ouvert n'est jamais nettoyé : on propose de le fermer proprement. Il peut refuser (téléchargement,
// onglets à confirmer) : c'est alors dit, et « Ignorer » continue sans lui. Rien n'est jamais forcé.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../bridge/api";
import type { BrowserId } from "../bridge/types";
import { useStore } from "../app/store";
import { Dialog } from "../components/ui";
import { useI18n } from "../i18n";
import "./closeapps.css";

export const BROWSER_OF: Record<string, BrowserId> = {
  chrome_cache: "chrome",
  edge_cache: "edge",
  brave_cache: "brave",
  firefox_cache: "firefox",
  chrome_history: "chrome",
  chrome_cookies: "chrome",
  edge_history: "edge",
  edge_cookies: "edge",
  brave_history: "brave",
  brave_cookies: "brave",
  firefox_cookies: "firefox",
};
export const BROWSER_NAME: Record<BrowserId, string> = { chrome: "Google Chrome", edge: "Microsoft Edge", brave: "Brave", firefox: "Firefox" };

/** Navigateurs concernés par des règles de nettoyage. */
export const browsersOf = (rules: Iterable<string>): BrowserId[] => [...new Set([...rules].flatMap((r) => BROWSER_OF[r] ?? []))];

type Ask = { open: BrowserId[]; done: (go: boolean) => void };

/** `ask` rend `true` pour continuer (tout est fermé, rien à fermer, ou « Ignorer »), `false` pour renoncer. */
export function useCloseApps(): { ask: (rules: Iterable<string>) => Promise<boolean>; dialog: ReactNode } {
  const { info, demo } = useStore();
  const [state, setState] = useState<Ask | null>(null);
  const pending = useRef<Ask | null>(null);
  const checking = useRef(false);
  const alive = useRef(true);
  // Vue quittée pendant la question : on renonce, rien ne part dans le dos de l'utilisateur.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      pending.current?.done(false);
    };
  }, []);
  const ask = useCallback(
    async (rules: Iterable<string>) => {
      const names = browsersOf(rules);
      if (names.length === 0 || demo || info.capabilities.os !== "windows") return true;
      if (checking.current || pending.current || !alive.current) return false;
      checking.current = true;
      try {
        const open = await api.browsersOpen(names);
        if (!alive.current) return false;
        if (open.length === 0) return true;
        return new Promise<boolean>((resolve) => {
          const question: Ask = {
            open,
            done: (go) => {
              pending.current = null;
              if (alive.current) setState(null);
              resolve(go);
            },
          };
          pending.current = question;
          setState(question);
        });
      } finally {
        checking.current = false;
      }
    },
    [demo, info.capabilities.os],
  );
  return { ask, dialog: state && <CloseApps initial={state.open} onDone={state.done} /> };
}

function CloseApps({ initial, onDone }: { initial: BrowserId[]; onDone: (go: boolean) => void }) {
  const { t } = useI18n();
  const [rows, setRows] = useState<Partial<Record<BrowserId, "busy" | "refused" | "closed" | "error">>>({});
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const left = initial.filter((b) => rows[b] !== "closed");
  const busy = initial.some((b) => rows[b] === "busy");
  const finished = left.length === 0;
  useEffect(() => {
    if (!finished) return;
    const id = window.setTimeout(() => onDone(true), 450);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);
  const quit = async (b: BrowserId) => {
    setRows((r) => ({ ...r, [b]: "busy" }));
    let next: "closed" | "refused" | "error";
    try {
      next = (await api.browserClose(b)).still_open ? "refused" : "closed";
    } catch (e) {
      console.error("browser_close", e);
      next = "error";
    }
    if (alive.current) setRows((r) => ({ ...r, [b]: next }));
  };
  return (
    <Dialog
      title={t("ca.title")}
      onClose={() => onDone(false)}
      actions={
        <>
          <button className="btn" onClick={() => onDone(true)} disabled={busy || finished}>
            {t("ca.ignore")}
          </button>
          <button className="btn primary" disabled={busy || finished} onClick={() => void Promise.all(left.map(quit))}>
            {t("ca.all")}
          </button>
        </>
      }
    >
      <p>{t("ca.text")}</p>
      <ul className="ca" role="list">
        {initial.map((b) => (
          <li key={b}>
            <i className={`ca-ic ca-${b}`} aria-hidden="true">
              {BROWSER_NAME[b].replace(/^(Google|Microsoft) /, "")[0]}
            </i>
            <span>
              {BROWSER_NAME[b]}
              {(rows[b] === "refused" || rows[b] === "error") && <small role="status">{t(`ca.${rows[b]}`)}</small>}
            </span>
            {rows[b] === "closed" ? (
              <em>{t("ca.closed")}</em>
            ) : (
              <button className="btn small" disabled={busy} onClick={() => void quit(b)} aria-label={`${t("ca.quit")} ${BROWSER_NAME[b]}`}>
                {t(rows[b] === "busy" ? "ca.closing" : "ca.quit")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
