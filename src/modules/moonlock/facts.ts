// Faits et recommandations du tableau de bord Protection. Fonctions pures, testées : rien n'est
// recommandé sans une lecture réelle qui le justifie, et « inconnu » ne devient jamais « protégé ».

import type { AppPermission, ClamScan, ClamStatus, DefenderScan, HardeningSetting, SecurityStatus } from "../../bridge/types";
import { securityLevel } from "../Home";
import { activeAntivirus, defenderPaused } from "../live/facts";

export interface ProtectionData {
  /** `null` : le système ne fournit pas ces lectures (Linux, macOS). */
  security: SecurityStatus | null;
  clam: ClamStatus | null;
  clamError: string | null;
  /** Réglages de Windows, lus à la demande (« Protection du système ») ; absent : jamais vérifiés. */
  /** Accès à la caméra et au micro, éléments récents : `null` si la lecture a échoué ou n'existe pas ici. */
  permissions?: AppPermission[] | null;
  recent?: number | null;
  privacyErrors?: string[];
  hardening?: { list: HardeningSetting[]; at: number } | null;
}

export type Advice =
  | { id: "av" | "paused" | "fw" | "scan" | "clamInstall" | "clamBase" | "clamCommand" }
  | { id: "sig"; days: number };

export type Level = "ok" | "check" | "unknown";

export function protectionLevel(d: ProtectionData): Level {
  if (d.security) return securityLevel(d.security);
  // Sans les lectures de Windows, on ne sait rien de la protection permanente.
  return "unknown";
}

export function realtimeState(s: SecurityStatus | null): boolean | null {
  if (!s) return null;
  if (defenderPaused(s)) return false;
  if (activeAntivirus(s).length) return true;
  if (s.antivirus.length) return s.antivirus.every((a) => a.enabled === false) ? false : null;
  return s.defender?.realtime_enabled ?? null;
}

export function adviceFor(d: ProtectionData): Advice[] {
  const out: Advice[] = [];
  const s = d.security;
  if (s) {
    if (defenderPaused(s)) out.push({ id: "paused" });
    else if (s.antivirus.length > 0 && realtimeState(s) === false) out.push({ id: "av" });
    if (s.firewall.some((f) => f.enabled === false)) out.push({ id: "fw" });
    const def = s.defender;
    if (def?.antivirus_enabled === true) {
      if (def.signature_age_days != null && def.signature_age_days > 7) out.push({ id: "sig", days: def.signature_age_days });
      if (def.quick_scan_age_days == null || def.quick_scan_age_days > 7) out.push({ id: "scan" });
    }
  }
  const c = d.clam;
  if (c && !c.installed) out.push({ id: c.install_command ? "clamCommand" : "clamInstall" });
  else if (c && (!c.database || (c.age_days ?? 0) > 3)) out.push({ id: "clamBase" });
  return out;
}

export type ScanChoice = "defender" | "quick" | "balanced" | "deep" | "folder";

export function scanChoices(d: ProtectionData): ScanChoice[] {
  const out: ScanChoice[] = [];
  if (d.security?.defender?.antivirus_enabled === true) out.push("defender");
  if (d.clam?.installed && d.clam.database) out.push("quick", "balanced", "deep", "folder");
  return out;
}

export type Verdict = "clean" | "threats" | "handled" | "incomplete" | "cancelled";

export function defenderVerdict(r: DefenderScan): Verdict {
  if (r.threats.some((x) => x.active)) return "threats";
  if (r.cancelled) return "cancelled";
  return r.threats.length > 0 ? "handled" : "clean";
}

/** « Aucun logiciel malveillant » seulement si l'analyse est allée au bout ET a lu des fichiers. */
export function clamVerdict(r: ClamScan): Verdict {
  if (r.detections.length > 0) return "threats";
  return r.incomplete || r.scanned === 0 ? "incomplete" : "clean";
}
