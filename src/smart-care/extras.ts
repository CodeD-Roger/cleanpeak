// Les quatre lectures qui accompagnent le nettoyage dans Entretien intelligent : protection,
// démarrage, applications, plus gros fichiers. Lecture seule, en parallèle de l'analyse ; chaque
// carte a son propre état. Un échec s'affiche comme un échec, jamais comme « rien à signaler ».

import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "../app/store";
import { api } from "../bridge/api";
import type { FileView, InstalledApp, SecurityStatus, StartupEntry } from "../bridge/types";
import type { T } from "../i18n";
import { formatBytes, formatNumber } from "../lib/format";
import { securityLevel } from "../modules/Home";
import { activeAntivirus, defenderPaused, filterStartup, sum } from "../modules/live/facts";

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

const all = (e: Extra): Extras => ({ protection: e, performance: e, applications: e, myclutter: e }) as Extras;

export function useCareExtras() {
  const { info, route } = useStore();
  const [extras, setExtras] = useState<Extras>(() => all({ s: "stopped" }));
  const run = useRef(0);
  /** NOTRE analyse du dossier personnel est en cours (on n'arrête jamais celle d'un autre module). */
  const walking = useRef(false);

  const start = useCallback(() => {
    const id = ++run.current;
    setExtras(all({ s: "loading" }));
    const put = <K extends ExtraId>(k: K, e: Extra<K>) => {
      if (id === run.current) setExtras((x) => ({ ...x, [k]: e }));
    };
    const load = async <K extends ExtraId>(k: K, on: boolean, read: () => Promise<ExtraData[K] | null>) => {
      if (!on) return put(k, { s: "unsupported" });
      try {
        const data = await read();
        put(k, data === null ? { s: "stopped" } : { s: "ready", data });
      } catch (e) {
        put(k, { s: "error", message: e instanceof Error ? e.message : String(e) });
      }
    };
    const c = info.capabilities;
    void load("protection", c.security, api.securityStatus);
    void load("performance", c.startup, api.startupList);
    void load("applications", c.apps, api.appsList);
    void load("myclutter", true, async () => {
      walking.current = true;
      try {
        const s = await api.storageScan("home");
        return !s || s.cancelled ? null : await api.storageTopFiles();
      } finally {
        walking.current = false;
      }
    });
  }, [info.capabilities]);

  const stop = useCallback(() => {
    if (walking.current) api.storageCancel().catch((e: unknown) => console.error("storage_cancel", e));
  }, []);

  // Vue quittée : on libère le disque, sinon « Mes fichiers inutiles » et Télescope seraient
  // refusés (une seule analyse de stockage à la fois).
  useEffect(() => {
    if (route !== "home") stop();
  }, [route, stop]);
  useEffect(() => stop, [stop]);

  return { extras, start, stop };
}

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
