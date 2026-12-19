// Les quatre lectures qui accompagnent le nettoyage dans Entretien intelligent : protection,
// démarrage, applications, plus gros fichiers. Lecture seule, en parallèle de l'analyse ; chaque
// carte a son propre état. Un échec s'affiche comme un échec, jamais comme « rien à signaler ».

import { useIgnored, updateKey, fileKey } from "../modules/ignored";
import { useCallback, useRef } from "react";
import { useStore } from "../app/store";
import { useAnalysis, type Phase } from "../app/analyses";
import { applications, clutter, performanceData, protectionData } from "../modules/live/loaders";
import { useI18n } from "../i18n";
import { cannotUpdate } from "../modules/updates";
import type { AppUpdate, FileView, InstalledApp, SecurityStatus, StartupEntry } from "../bridge/types";
import type { T } from "../i18n";
import { formatBytes, formatNumber } from "../lib/format";
import { securityLevel } from "../modules/Home";
import { api } from "../bridge/api";
import { activeAntivirus, brokenStartup, defenderPaused, filterStartup, sum } from "../modules/live/facts";

export interface ExtraData {
  protection: SecurityStatus;
  performance: StartupEntry[];
  applications: InstalledApp[];
  myclutter: FileView[];
}
export type ExtraId = keyof ExtraData;
export const EXTRAS: ExtraId[] = ["protection", "performance", "applications", "myclutter"];

export type Extra<K extends ExtraId = ExtraId> =
  | { s: "loading" }
  | { s: "ready"; data: ExtraData[K] }
  /** Non lue : fonction absente de ce système, ou lecture arrêtée. */
  | { s: "unsupported" }
  | { s: "stopped" }
  | { s: "error"; message: string };
export type Extras = { [K in ExtraId]: Extra<K> };

function card<D, K extends ExtraId>(on: boolean, phase: Phase<D>, select: (data: D) => ExtraData[K] | null): Extra<K> {
  if (!on) return { s: "unsupported" };
  if (phase.s === "error") return { s: "error", message: phase.error instanceof Error ? phase.error.message : String(phase.error) };
  if (phase.s === "scanning") return { s: "loading" };
  const data = phase.s === "results" ? select(phase.data) : null;
  return data === null ? { s: "stopped" } : { s: "ready", data };
}

export function useCareExtras(selected: readonly string[] = EXTRAS) {
  const { info: { capabilities: c }, analyses: a } = useStore();
  const ignored = useIgnored();
  const current = useI18n();
  const i18n = useRef(current);
  i18n.current = current;
  const walking = useRef(false);
  const start = useCallback(() => {
    if (selected.includes("protection") && c.security) a.protection.start(() => protectionData(a, true));
    if (selected.includes("performance") && c.startup) a.performance.start(performanceData(a));
    if (selected.includes("applications") && c.apps) {
      a.applications.start(applications);
      // Lues à part : la carte n'attend pas winget, elle se complète quand il répond.
      a.updates.start(api.appUpdates);
    }
    if (!selected.includes("myclutter")) return;
    const files = clutter(a, "home", i18n.current.t, i18n.current.locale);
    walking.current = a.myclutter.snapshot().s !== "scanning" && a.spacelens.snapshot().s !== "scanning" && !a.myclutter.data;
    a.myclutter.start(files.load, { stop: files.stop });
  }, [a, c, selected]);
  const stop = useCallback(() => {
    if (walking.current) a.myclutter.stop();
    walking.current = false;
  }, [a]);
  const extras: Extras = {
    protection: card(c.security, useAnalysis(a.protection), d => d.security),
    performance: card(c.startup, useAnalysis(a.performance), d => d.entries),
    applications: card(c.apps, useAnalysis(a.applications), d => d.apps),
    myclutter: card(true, useAnalysis(a.myclutter), d => d.summary.cancelled ? null : d.files.filter(f => !ignored.has("myclutter", fileKey(f)))),
  };
  const performance = useAnalysis(a.performance);
  const updates = useAnalysis(a.updates);
  const todo: CareTodo = {
    performance: !ignored.error && selected.includes("performance") && performance.s === "results" ? fixable([...performance.data.entries, ...(performance.data.background ?? [])]).filter(e => !ignored.has("performance", e.id)) : [],
    applications: !ignored.error && selected.includes("applications") && updates.s === "results" ? updates.data.list.filter((u) => !cannotUpdate(u) && !ignored.has("applications", updateKey(u))) : [],
  };
  return { extras, todo, start, stop, updates };
}

/** Ce qu'« Exécuter » peut faire en plus du nettoyage : uniquement des actions réelles. */
export interface CareTodo {
  performance: StartupEntry[];
  applications: AppUpdate[];
}
export type CareAct = keyof CareTodo;
/** Éléments cassés que l'utilisateur peut désactiver sans droits administrateur ; réversible. */
export const fixable = (l: StartupEntry[]) => brokenStartup(l).filter((e) => e.source === "run_user" || e.source === "startup_folder_user" || e.source === "task");

/** Constat réellement bon : seule la protection peut être « bonne » ou non, le reste est un inventaire. */
export function extraGood(id: ExtraId, extras: Extras): boolean {
  const e = extras[id];
  return id === "protection" && e.s === "ready" && securityLevel(e.data as SecurityStatus) === "ok";
}

/** Texte d'une carte, déduit des données réelles. Fonction pure (testée). */
export function extraValue(id: ExtraId, extras: Extras, t: T, locale: "fr" | "en"): { big: string; sub: string; off?: boolean } {
  const e = extras[id];
  if (e.s === "loading") return { big: t("cm.care.loading"), sub: "", off: true };
  if (e.s === "unsupported") return { big: t("cm.care.unsupported"), sub: t("common.unsupportedOs"), off: true };
  if (e.s === "stopped") return { big: t("cm.card.unavailable"), sub: t("cm.card.unavailableSub"), off: true };
  if (e.s === "error") return { big: t("cm.care.error"), sub: e.message, off: true };
  const n = (x: number) => formatNumber(x, locale);
  switch (id) {
    case "protection": {
      const s = e.data as SecurityStatus;
      const av = activeAntivirus(s)[0];
      return { big: t(`cm.care.pr.${securityLevel(s)}`), sub: av ? t("cm.live.pr.avOn", { name: av }) : t(defenderPaused(s) ? "cm.live.pr.avPausedText" : "cm.live.pr.avOffText") };
    }
    case "performance": {
      const l = e.data as StartupEntry[];
      const on = filterStartup(l, "on").length;
      return { big: t(on === 1 ? "cm.care.pe.one" : "cm.care.pe", { count: n(on) }), sub: t(on === 1 ? "cm.care.peSub.one" : "cm.care.peSub") };
    }
    case "applications": {
      const l = e.data as InstalledApp[];
      return { big: t(l.length === 1 ? "cm.care.ap.one" : "cm.care.ap", { count: n(l.length) }), sub: t("cm.care.apSub", { size: formatBytes(sum(l.map((a) => a.estimated_size)), locale) }) };
    }
    case "myclutter": {
      const l = e.data as FileView[];
      return { big: formatBytes(sum(l.map((f) => f.size)), locale), sub: t("cm.care.mcSub", { count: n(l.length) }) };
    }
  }
}
