// Faits affichés par les cartes, déduits des données du moteur. Fonctions pures, testées.

import type { SecurityStatus, FileView, InstalledApp, StartupEntry } from "../../bridge/types";

export type AppFilter = "all" | "heavy" | "recent" | "x86" | "nopublisher" | "store";
const DAY = 86_400_000;

function installedAt(a: InstalledApp): number | null {
  const d = a.install_date;
  if (!d || !/^\d{8}$/.test(d)) return null;
  const v = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
  return Number.isNaN(v) ? null : v;
}

export function filterApps(apps: InstalledApp[], f: AppFilter, now = Date.now()): InstalledApp[] {
  switch (f) {
    case "all":
      return apps;
    case "heavy":
      return [...apps]
        .filter((a) => a.estimated_size != null)
        .sort((a, b) => b.estimated_size! - a.estimated_size!)
        .slice(0, 10);
    case "recent":
      return apps.filter((a) => {
        const at = installedAt(a);
        return at != null && now - at <= 30 * DAY && at - now < 2 * DAY;
      });
    case "x86":
      return apps.filter((a) => a.source === "machine_x86");
    case "nopublisher":
      return apps.filter((a) => !a.publisher && a.source !== "store");
    case "store":
      return apps.filter((a) => a.source === "store");
  }
}

export type StartFilter = "all" | "on" | "off" | "common";
export function filterStartup(list: StartupEntry[], f: StartFilter): StartupEntry[] {
  if (f === "on") return list.filter((e) => e.enabled === true);
  if (f === "off") return list.filter((e) => e.enabled === false);
  if (f === "common") return list.filter((e) => e.source !== "run_user" && e.source !== "startup_folder_user");
  return list;
}

/** Programme disparu, mais toujours lancé : le seul cas où il y a quelque chose à faire. */
export const brokenStartup = (l: StartupEntry[]) => l.filter((e) => e.broken === true && e.enabled !== false);

export type FileFilter = "all" | "old" | "archives" | "videos";
const EXT: Record<"archives" | "videos", RegExp> = {
  archives: /\.(zip|7z|rar|tar|gz|iso|msi|dmg|cab|vhdx?)$/i,
  videos: /\.(mp4|mov|mkv|avi|wmv|webm|m4v)$/i,
};
export function filterFiles(files: FileView[], f: FileFilter, now = Date.now()): FileView[] {
  if (f === "old") return files.filter((x) => x.modified != null && now - x.modified * 1000 > 365 * DAY);
  if (f === "archives" || f === "videos") return files.filter((x) => EXT[f].test(x.name));
  return files;
}

export const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);

// ---- Bulles du Télescope ------------------------------------------------------------------

export interface Bubble {
  x: number;
  y: number;
  r: number;
}

/** Place des disques (aire ∝ taille, rayon minimal lisible) sans chevauchement, du plus gros au plus
 *  petit, au plus près du centre ; puis cadre le tout dans un carré de côté 100. */
export function packBubbles(sizes: number[]): Bubble[] {
  const max = Math.max(1, ...sizes);
  const rs = sizes.map((s) => Math.max(0.4, Math.sqrt(Math.max(0, s) / max)));
  const gap = 0.08;
  const out: Bubble[] = [];
  for (const r of rs) {
    if (out.length === 0) {
      out.push({ x: 0, y: 0, r });
      continue;
    }
    let best: { x: number; y: number; d: number } | null = null;
    for (const b of out) {
      for (let k = 0; k < 72; k++) {
        const a = (k / 72) * 2 * Math.PI;
        const x = b.x + (b.r + r + gap) * Math.cos(a);
        const y = b.y + (b.r + r + gap) * Math.sin(a);
        const d = Math.hypot(x, y);
        if (best && d >= best.d - 1e-9) continue;
        if (out.every((o) => Math.hypot(o.x - x, o.y - y) >= o.r + r + gap - 1e-6)) best = { x, y, d };
      }
    }
    // Toujours une place : autour du disque le plus extérieur, une direction est libre.
    if (best) out.push({ x: best.x, y: best.y, r });
  }
  const x0 = Math.min(...out.map((b) => b.x - b.r));
  const x1 = Math.max(...out.map((b) => b.x + b.r));
  const y0 = Math.min(...out.map((b) => b.y - b.r));
  const y1 = Math.max(...out.map((b) => b.y + b.r));
  const k = 100 / Math.max(x1 - x0, y1 - y0);
  const dx = (100 - (x1 - x0) * k) / 2;
  const dy = (100 - (y1 - y0) * k) / 2;
  return out.map((b) => ({ x: (b.x - x0) * k + dx, y: (b.y - y0) * k + dy, r: b.r * k }));
}

/** Antivirus en marche : ceux du Centre de sécurité, sinon Defender s'il protège en temps réel (le
 *  Centre de sécurité n'existe pas partout, par exemple sur Windows Server). */
export function activeAntivirus(s: SecurityStatus): string[] {
  const on = s.antivirus.filter((a) => a.enabled === true).map((a) => a.name);
  const d = s.defender;
  return on.length === 0 && d?.antivirus_enabled === true && d.realtime_enabled === true ? ["Microsoft Defender"] : on;
}

/** Defender est le seul antivirus et sa protection en temps réel est coupée : PC non protégé. */
export function defenderPaused(s: SecurityStatus): boolean {
  return s.antivirus.every((a) => /^(microsoft|windows) defender/i.test(a.name.trim())) && s.defender?.antivirus_enabled === true && s.defender.realtime_enabled === false;
}
