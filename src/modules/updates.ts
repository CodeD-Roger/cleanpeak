// Résultat d'une mise à jour winget : une phrase que l'utilisateur peut suivre, jamais un code seul. Et la
// mémoire des mises à jour que Windows ne peut pas appliquer (application installée d'une autre façon) :
// les reproposer mènerait au même échec. Une nouvelle version proposée remet la ligne à zéro.

import type { AppUpdate, AppUpgrade } from "../bridge/types";
import type { useI18n } from "../i18n";

const KEY = "cleanpeak.updates.mismatch";
const key = (u: Pick<AppUpdate, "id" | "available">) => `${u.id}@${u.available}`;

function read(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch (e) {
    console.error("mises à jour écartées illisibles", e);
    return [];
  }
}

/** Windows a déjà répondu que cette version ne peut pas être installée par-dessus l'actuelle. */
export const cannotUpdate = (u: AppUpdate) => read().includes(key(u));

export function remember(u: AppUpdate, r: AppUpgrade) {
  if (r.detail !== "mismatch") return;
  try {
    localStorage.setItem(KEY, JSON.stringify([...read().filter((k) => !k.startsWith(`${u.id}@`)), key(u)]));
  } catch (e) {
    // Sans mémoire, la ligne reste proposée : rien de perdu.
    console.error("mise à jour écartée non mémorisée", e);
  }
}

export const upgradeText = (t: ReturnType<typeof useI18n>["t"], r: AppUpgrade) =>
  t(`cm.up.o.${r.detail}`, { code: r.code === null ? "?" : `0x${(r.code >>> 0).toString(16).toUpperCase()}` });
