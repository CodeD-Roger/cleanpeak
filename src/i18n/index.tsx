import { createContext, useContext, type ReactNode } from "react";
import { fr, type Key } from "./fr";
import { en } from "./en";

export type Locale = "fr" | "en";
const dicts = { fr, en };

export function detectLocale(): Locale {
  const langs = typeof navigator !== "undefined" ? navigator.languages ?? [navigator.language] : [];
  for (const l of langs) {
    const base = l?.slice(0, 2).toLowerCase();
    if (base === "fr" || base === "en") return base;
  }
  return "en";
}

export type T = (key: Key | string, vars?: Record<string, string | number>) => string;

export function translator(locale: Locale): T {
  const d = dicts[locale] as Record<string, string>;
  return (key, vars) => {
    const raw = d[key] ?? (fr as Record<string, string>)[key] ?? key;
    if (!vars) return raw;
    return raw.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`));
  };
}

const Ctx = createContext<{ t: T; locale: Locale }>({ t: translator("fr"), locale: "fr" });

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <Ctx.Provider value={{ t: translator(locale), locale }}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);
