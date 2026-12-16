// Mise à jour intégrée : vérification au démarrage (une fois, silencieuse en cas d'échec réseau
// mais jamais confondue avec « à jour »), carte « Mises à jour » pour les Réglages, état partagé
// pour le badge du menu. Le téléchargement, la vérification de signature et l'installation sont
// faits côté Rust (`update_check` / `update_install`) : l'interface ne fournit ni URL ni version.

import { Download, RefreshCw } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../bridge/api";
import type { UpdateCheck, UpdateProgress } from "../bridge/types";
import { ErrorNote, Note } from "../components/ui";
import { useI18n } from "../i18n";
import { formatBytes } from "../lib/format";

export type UpdateStatus =
  | "idle" // pas encore vérifié
  | "checking"
  | "upToDate"
  | "available"
  | "installing" // téléchargement + installation ; l'application se relance ensuite
  | "error"
  | "unavailable"; // mode démo

interface UpdateState {
  status: UpdateStatus;
  check: UpdateCheck | null;
  progress: UpdateProgress | null;
  error: unknown;
  runCheck: () => Promise<void>;
  install: () => Promise<void>;
}

const Ctx = createContext<UpdateState | null>(null);

export function UpdateProvider({ demo, children }: { demo: boolean; children: ReactNode }) {
  const [status, setStatus] = useState<UpdateStatus>(demo ? "unavailable" : "idle");
  const [check, setCheck] = useState<UpdateCheck | null>(null);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [error, setError] = useState<unknown>(null);
  const busy = useRef(false);

  const runCheck = useCallback(async () => {
    if (demo || busy.current) return;
    busy.current = true;
    setStatus("checking");
    setError(null);
    try {
      const c = await api.updateCheck();
      setCheck(c);
      setStatus(c.available ? "available" : "upToDate");
    } catch (e) {
      setError(e);
      setStatus("error");
    } finally {
      busy.current = false;
    }
  }, [demo]);

  const install = useCallback(async () => {
    if (demo || busy.current) return;
    busy.current = true;
    setStatus("installing");
    setProgress(null);
    setError(null);
    let off: (() => void) | null = null;
    try {
      off = await api.onUpdateProgress(setProgress);
      // Ne revient qu'en cas d'échec : en cas de succès l'application se relance.
      await api.updateInstall();
    } catch (e) {
      setError(e);
      // La mise à jour vérifiée a été consommée côté Rust : il faut revérifier.
      setStatus("error");
    } finally {
      off?.();
      busy.current = false;
    }
  }, [demo]);

  // Une vérification au démarrage, après l'affichage de l'interface.
  useEffect(() => {
    if (demo) return;
    const id = window.setTimeout(() => void runCheck(), 4000);
    return () => window.clearTimeout(id);
  }, [demo, runCheck]);

  const value = useMemo(
    () => ({ status, check, progress, error, runCheck, install }),
    [status, check, progress, error, runCheck, install],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useUpdate(): UpdateState {
  const u = useContext(Ctx);
  if (!u) throw new Error("UpdateProvider manquant");
  return u;
}

/** Carte des Réglages. */
export function UpdateCard({ version }: { version: string }) {
  const { t, locale } = useI18n();
  const { status, check, progress, error, runCheck, install } = useUpdate();

  let line: string | null = null;
  if (status === "upToDate") line = t("update.upToDate");
  if (status === "available" && check?.available) line = t("update.available", { version: check.available.version });
  if (status === "installing") {
    if (!progress) line = t("update.installing");
    else if (progress.total)
      line = t("update.downloading", {
        percent: `${Math.floor((progress.downloaded / progress.total) * 100)} %`,
      });
    else line = t("update.downloadingUnknown", { size: formatBytes(progress.downloaded, locale) });
  }

  return (
    <div className="card">
      <div className="stat-label">{t("update.title")}</div>
      <p className="muted" style={{ margin: "6px 0 10px" }}>
        {t("update.current", { version: check?.current ?? version })}
      </p>
      {status === "unavailable" ? (
        <Note>{t("update.demo")}</Note>
      ) : (
        <>
          {line && (
            <p role="status" style={{ margin: "0 0 10px" }}>
              {line}
            </p>
          )}
          {status === "available" && check?.available?.notes && (
            <p className="faint" style={{ margin: "0 0 10px", whiteSpace: "pre-line" }}>
              {check.available.notes}
            </p>
          )}
          {status === "error" && <ErrorNote error={error} />}
          <div className="row">
            {status === "available" ? (
              <button className="btn primary" onClick={() => void install()}>
                <Download aria-hidden="true" /> {t("update.install")}
              </button>
            ) : (
              <button
                className="btn"
                disabled={status === "checking" || status === "installing"}
                onClick={() => void runCheck()}
              >
                <RefreshCw aria-hidden="true" /> {status === "checking" ? t("update.checking") : t("update.check")}
              </button>
            )}
          </div>
          <p className="faint" style={{ margin: "10px 0 0" }}>
            {t("update.signed")}
          </p>
        </>
      )}
    </div>
  );
}
