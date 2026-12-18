// ClamAV (programme séparé, GPL) vu de l'interface : état, téléchargement à la demande, base. Aucune
// erreur avalée : elle reste affichée jusqu'à l'action suivante.

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../bridge/api";
import type { ClamProgress, ClamStatus } from "../../bridge/types";

export type ClamBusy = "install" | "update" | null;
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function useClam(initial: ClamStatus | null, onStatus: (s: ClamStatus) => void) {
  const [busy, setBusy] = useState<ClamBusy>(null);
  const [progress, setProgress] = useState<ClamProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  const running = useRef(false);
  /** Arrêt demandé : vérifié avant CHAQUE commande, car le moteur remet son drapeau à zéro en la lançant. */
  const halted = useRef(false);
  const publish = useRef(onStatus);
  publish.current = onStatus;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // Écran quitté : l'opération s'arrête. Différé, pour le double montage de StrictMode.
      setTimeout(() => {
        if (alive.current || !running.current) return;
        halted.current = true;
        api.clamavCancel().catch((e: unknown) => console.error("clamav_cancel", e));
      }, 0);
    };
  }, []);

  const run = useCallback(async (kind: "install" | "update") => {
    if (running.current) return;
    running.current = true;
    halted.current = false;
    setBusy(kind);
    setError(null);
    setProgress(null);
    let un: (() => void) | null = null;
    try {
      un = await api.onClamavProgress((p) => alive.current && setProgress(p));
      if (halted.current) return;
      let s = kind === "install" ? await api.clamavInstall() : await api.clamavUpdate();
      if (kind === "install") {
        publish.current(s);
        // Un moteur sans base ne détecte rien : la base suit aussitôt.
        if (s.installed && !s.database && !halted.current) {
          if (alive.current) setBusy("update");
          s = await api.clamavUpdate();
        }
      }
      publish.current(s);
    } catch (e) {
      if (alive.current) setError(text(e));
    } finally {
      un?.();
      running.current = false;
      if (alive.current) {
        setBusy(null);
        setProgress(null);
      }
    }
  }, []);

  const stop = useCallback(() => {
    halted.current = true;
    api.clamavCancel().catch((e: unknown) => setError(text(e)));
  }, []);

  return { status: initial, busy, progress, error, run, stop };
}
