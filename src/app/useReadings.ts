import { useEffect } from "react";
import { api } from "../bridge/api";
import { useChrome } from "../peak/chrome";
import { useI18n } from "../i18n";
import { useAnalysis } from "./analyses";
import { useStore } from "./store";

/** Les deux tableaux lisent les mêmes instantanés. Une action ou une actualisation
 * remplace la source, et les deux vues reçoivent le changement ensemble. */
export function useReadings(assistant: boolean, replying = false) {
  const { analyses: a, info: { capabilities: c } } = useStore();
  const { t } = useI18n();
  const history = useAnalysis(a.history);
  const snap = useAnalysis(a.snapshot);
  const quarantine = useAnalysis(a.quarantine);
  const security = useAnalysis(a.security);
  const startup = useAnalysis(a.startup);
  const hardware = useAnalysis(a.hardware);
  const windows = c.os === "windows";
  const phases = [history, snap, ...(assistant ? [quarantine, ...(c.security ? [security] : []), ...(c.startup ? [startup] : []), ...(windows ? [hardware] : [])] : [])];
  const pending = phases.some(p => p.s === "intro" || p.s === "scanning");
  const errors = phases.flatMap(p => p.s === "error" ? [p.error instanceof Error ? p.error.message : String(p.error)] : []);
  errors.push(...(assistant ? (a.hardware.data?.errors ?? []) : []));
  const dates = phases.flatMap(p => p.s === "results" ? [p.at] : []);
  function read(restart: boolean) {
    a.history.start(api.historyList, { restart });
    a.snapshot.start(api.systemSnapshot, { restart });
    if (!assistant) return;
    a.quarantine.start(api.quarantineList, { restart });
    if (c.security) a.security.start(api.securityStatus, { restart });
    if (c.startup) a.startup.start(api.startupList, { restart });
    if (windows) a.hardware.start(api.hardwareStatus, { restart });
  }
  useEffect(() => { read(false); }, [a, assistant, c]);
  useChrome({
    badge: assistant ? (replying ? "progress" : "ready") : undefined,
    rail: true, bg: assistant ? "indigo" : "results", title: t(assistant ? "as.title" : "cm.menu.myActivity"),
    analysedAt: !pending && dates.length ? Math.min(...dates) : undefined,
    back: pending ? undefined : { label: t("cm.startOver"), icon: "restart", onClick: () => read(true) },
  });
  return { errors, readings: pending ? null : {
    history: a.history.data, snap: a.snapshot.data, quarantine: a.quarantine.data,
    security: c.security ? a.security.data : undefined, startup: c.startup ? a.startup.data : undefined, hardware: windows ? a.hardware.data : undefined,
  } };
}
