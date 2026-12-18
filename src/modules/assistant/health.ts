// Santé du PC et recommandations de l'Assistant. Fonctions pures, testées : uniquement des lectures
// réelles, et une lecture qui manque empêche « Excellent » au lieu d'être comptée comme bonne.

import type { HistoryPage, QuarantineList, SecurityStatus, StartupEntry, SystemSnapshot } from "../../bridge/types";
import type { Route } from "../../app/store";
import { securityLevel } from "../Home";
import { diskHealth } from "../live/Activity";
import { filterStartup, sum } from "../live/facts";

/** `null` : lecture impossible ; `undefined` : fonction absente de ce système. */
export interface Readings {
  snap: SystemSnapshot | null;
  history: HistoryPage | null;
  quarantine: QuarantineList | null;
  security: SecurityStatus | null | undefined;
  startup: StartupEntry[] | null | undefined;
}

export type CheckState = "good" | "watch" | "bad" | "unknown";
export interface HealthCheck {
  id: "disk" | "memory" | "protection";
  state: CheckState;
}
export type HealthLevel = "excellent" | "good" | "fair" | "poor" | "unknown";

export function checksOf(r: Readings): HealthCheck[] {
  const d = diskHealth(r.snap);
  const m = r.snap;
  const used = m?.memory_total && m.memory_used != null ? m.memory_used / m.memory_total : null;
  const out: HealthCheck[] = [
    { id: "disk", state: !d ? "unknown" : d.level === "good" ? "good" : d.level === "watch" ? "watch" : "bad" },
    { id: "memory", state: used === null ? "unknown" : used < 0.9 ? "good" : "watch" },
  ];
  if (r.security !== undefined) {
    const l = securityLevel(r.security);
    out.push({ id: "protection", state: l === "ok" ? "good" : l === "check" ? "bad" : "unknown" });
  }
  return out;
}

export function levelOf(checks: readonly HealthCheck[]): HealthLevel {
  const n = (s: CheckState) => checks.filter((c) => c.state === s).length;
  if (n("unknown") === checks.length) return "unknown";
  if (n("bad") > 0) return "poor";
  if (n("watch") > 0) return "fair";
  return n("unknown") > 0 ? "good" : "excellent";
}

export interface Tip {
  id: "protection" | "disk" | "scan" | "quarantine" | "startup";
  route: Route;
  icon: string;
  bytes?: number;
  count?: number;
}

const WEEK = 7 * 86_400;
/** Au-delà, la liste de démarrage mérite un coup d'œil. */
const MANY_STARTUP = 8;
const BIG_QUARANTINE = 500 * 2 ** 20;

export function tipsOf(r: Readings, now = Date.now() / 1000): Tip[] {
  const out: Tip[] = [];
  if (r.security && securityLevel(r.security) === "check") out.push({ id: "protection", route: "security", icon: "protection" });
  const d = diskHealth(r.snap);
  if (d && d.level !== "good") out.push({ id: "disk", route: "spacelens", icon: "spacelens" });
  if (r.history) {
    const last = r.history.entries.reduce((a, e) => (e.kind === "scan" ? Math.max(a, e.at) : a), 0);
    if (now - last > WEEK) out.push({ id: "scan", route: "home", icon: "smart-care" });
  }
  const kept = r.quarantine ? sum(r.quarantine.operations.map((o) => o.bytes_in_quarantine)) : 0;
  if (kept >= BIG_QUARANTINE) out.push({ id: "quarantine", route: "recovery", icon: "cleanup", bytes: kept });
  const on = r.startup ? filterStartup(r.startup, "on").length : 0;
  if (on > MANY_STARTUP) out.push({ id: "startup", route: "startup", icon: "performance", count: on });
  return out;
}
