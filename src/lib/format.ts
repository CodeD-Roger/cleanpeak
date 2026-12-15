import type { Locale } from "../i18n";

const UNITS = { fr: ["o", "Ko", "Mo", "Go", "To"], en: ["B", "KB", "MB", "GB", "TB"] };

/** Taille lisible, en puissances de 1024 (comme l'explorateur Windows). */
export function formatBytes(n: number | null | undefined, locale: Locale = "fr"): string {
  if (n == null || !Number.isFinite(n) || n < 0) return "—";
  const units = UNITS[locale];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const digits = i === 0 ? 0 : v < 10 ? 1 : 0;
  return `${v.toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits })} ${units[i]}`;
}

export function formatNumber(n: number, locale: Locale = "fr"): string {
  return n.toLocaleString(locale);
}

export function formatDate(secs: number | null | undefined, locale: Locale = "fr"): string {
  if (secs == null) return "—";
  return new Date(secs * 1000).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
}

export function formatDay(secs: number | null | undefined, locale: Locale = "fr"): string {
  if (secs == null) return "—";
  return new Date(secs * 1000).toLocaleDateString(locale, { dateStyle: "medium" });
}

/** AAAAMMJJ → date lisible, ou null si invalide. */
export function formatInstallDate(s: string | null, locale: Locale = "fr"): string | null {
  if (!s || !/^\d{8}$/.test(s)) return null;
  const d = new Date(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)));
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(locale, { dateStyle: "medium" });
}

export function formatDuration(secs: number, locale: Locale = "fr"): string {
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const parts: string[] = [];
  if (d) parts.push(`${d} ${locale === "fr" ? "j" : "d"}`);
  if (h) parts.push(`${h} h`);
  parts.push(`${m} min`);
  return parts.join(" ");
}

export function daysSince(secs: number | null, now = Date.now() / 1000): number | null {
  if (secs == null) return null;
  return Math.max(0, Math.floor((now - secs) / 86400));
}

export function percent(part: number | null | undefined, total: number | null | undefined): number | null {
  if (part == null || total == null || total <= 0) return null;
  return Math.min(100, Math.max(0, (part / total) * 100));
}
