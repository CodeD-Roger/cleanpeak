// Corbeille de Windows dans Nettoyage : contenu réel, vidage à part. Vider est irréversible et ne
// passe ni par la quarantaine ni par la sélection de fichiers : bouton propre, confirmation propre,
// et le moteur refuse si la Corbeille a changé depuis l'affichage.

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../bridge/api";
import type { RecycleBin } from "../../bridge/types";
import { Dialog } from "../../components/ui";
import { formatBytes, formatNumber } from "../../lib/format";
import iconTrash from "./assets/trash-bins.png";

type Tr = (k: string, v?: Record<string, string | number>) => string;

export interface BinState {
  bin: RecycleBin | null;
  error: string | null;
  working: boolean;
  /** Espace libéré par le dernier vidage de cette vue. */
  freed: number | null;
  empty: (seen: RecycleBin) => Promise<void>;
}

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Lit la Corbeille à chaque passage de `active` à vrai. */
export function useRecycleBin(active: boolean): BinState {
  const [bin, setBin] = useState<RecycleBin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [freed, setFreed] = useState<number | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    setBin(null);
    setError(null);
    setFreed(null);
    if (!active) return;
    let live = true;
    api
      .recycleBinStatus()
      .then((b) => live && setBin(b))
      .catch((e: unknown) => live && setError(text(e)));
    return () => {
      live = false;
    };
  }, [active]);

  const empty = useCallback(async (seen: RecycleBin) => {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    setError(null);
    try {
      const left = await api.recycleBinEmpty(seen);
      setBin(left);
      setFreed(Math.max(0, seen.bytes - left.bytes));
    } catch (e) {
      setError(text(e));
      // Contenu relu : c'est lui que la prochaine confirmation montrera.
      await api.recycleBinStatus().then(setBin, (e2: unknown) => console.error("recycle_bin_status", e2));
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }, []);

  return { bin, error, working, freed, empty };
}

/** Quelque chose à montrer : contenu, vidage fait ou erreur. */
export const binVisible = (s: BinState) => !!s.error || s.freed !== null || (s.bin?.items ?? 0) > 0;

export function RecycleBinPanel({
  state,
  card,
  blocked,
  tr,
  locale,
}: {
  state: BinState;
  /** Carte des résultats ; sinon ligne sous la scène (rien à nettoyer, bilan). */
  card: boolean;
  /** Motif d'inactivité du bouton. */
  blocked: string | null;
  tr: Tr;
  locale: "fr" | "en";
}) {
  const { bin, error, working, freed, empty } = state;
  const [confirming, setConfirming] = useState<RecycleBin | null>(null);
  const items = bin?.items ?? 0;
  const size = formatBytes(bin?.bytes ?? 0, locale);
  const count = formatNumber(items, locale);
  const title =
    items > 0 ? tr("cc5.card.trash", { size }) : freed !== null ? tr("cc5.bin.done", { size: formatBytes(freed, locale) }) : tr("cc5.group.trash_user");
  const status = error
    ? tr("cc5.bin.error", { message: error })
    : working
      ? tr("cc5.bin.working")
      : items > 0
        ? tr(freed !== null ? "cc5.bin.partial" : "cc5.bin.count", { count })
        : "";
  const button = items > 0 && (
    <button
      type="button"
      className="cc5-glass-btn"
      disabled={!!blocked || working}
      title={blocked ?? undefined}
      onClick={() => setConfirming(bin)}
    >
      {tr("cc5.bin.empty")}
    </button>
  );
  const foot = (
    <span className={error ? "cc5-warn" : "cc5-card-sel"} role={error ? "alert" : "status"}>
      {status}
    </span>
  );
  return (
    <>
      {card ? (
        <li className="cc5-card cc5-card-trash cc5-card-big" aria-labelledby="cc5-card-trash">
          <h2 id="cc5-card-trash" className="cc5-card-title">
            {title}
          </h2>
          <p className="cc5-card-desc">{tr("cc5.card.trash.desc")}</p>
          <div className="cc5-card-art cc5-card-art-one" aria-hidden="true">
            <img src={iconTrash} alt="" draggable={false} />
          </div>
          <div className="cc5-card-foot">
            {foot}
            {button}
          </div>
        </li>
      ) : (
        <div className="cc5-bin-line">
          <img src={iconTrash} alt="" aria-hidden="true" draggable={false} />
          <strong>{title}</strong>
          {foot}
          {button}
        </div>
      )}
      {confirming && (
        <Dialog
          title={tr("cc5.bin.confirm.title")}
          onClose={() => setConfirming(null)}
          actions={
            <>
              <button className="btn" autoFocus onClick={() => setConfirming(null)}>
                {tr("cc5.confirm.cancel")}
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  setConfirming(null);
                  void empty(confirming);
                }}
              >
                {tr("cc5.bin.confirm.go")}
              </button>
            </>
          }
        >
          <p>{tr("cc5.bin.confirm.body", { count: formatNumber(confirming.items, locale), size: formatBytes(confirming.bytes, locale) })}</p>
        </Dialog>
      )}
    </>
  );
}
