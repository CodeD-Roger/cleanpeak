// Chiffres de la page Batterie, purs et testés. Une valeur que Windows ne donne pas reste absente.
import type { BatteryCell } from "../../bridge/types";

export type Level = "good" | "watch" | "critical";

/** Moins de 80 % de la capacité d'origine : le seuil d'usure habituel des fabricants. */
export const wearLevel = (health: number | null): Level | null => (health == null ? null : health >= 80 ? "good" : health >= 60 ? "watch" : "critical");
export const chargeLevel = (percent: number | null): Level => (percent == null || percent > 20 ? "good" : percent > 10 ? "watch" : "critical");

/** Minutes avant d'être vide (décharge) ou d'atteindre `limit` (charge), au rythme de cet instant. */
export function minutesLeft(c: BatteryCell, limit: number): number | null {
  if (c.rate_mw == null || c.remaining_mwh == null) return null;
  const energy = c.rate_mw < 0 ? c.remaining_mwh : c.full_mwh == null || !c.charging ? 0 : (c.full_mwh * limit) / 100 - c.remaining_mwh;
  const minutes = (energy / Math.abs(c.rate_mw)) * 60;
  // Juste après un branchement, la puissance est presque nulle : l'estimation ne voudrait rien dire.
  return minutes >= 1 && minutes < 24 * 60 ? Math.round(minutes) : null;
}

export type Doing = "charging" | "discharging" | "held" | "plugged" | "unknown";
/** `held` : branché et retenu par la limite choisie. */
export function doing(c: BatteryCell, limit: number | null): Doing {
  if (c.charging) return "charging";
  if (c.on_ac == null) return "unknown";
  if (!c.on_ac) return "discharging";
  return limit != null && limit < 100 && c.percent != null && c.percent >= limit - 2 ? "held" : "plugged";
}

export function manufacturerTool(maker: string | null) {
  const apps: [RegExp, string][] = [
    [/asus/i, "MyASUS"], [/lenovo/i, "Lenovo Vantage"], [/dell/i, "Dell Power Manager"],
    [/hewlett|^hp\b/i, "HP Battery Health Manager (BIOS)"], [/acer/i, "Acer Care Center"],
    [/micro.star|^msi/i, "MSI Center"], [/samsung/i, "Samsung Settings"], [/^lg/i, "LG Smart Assistant"],
    [/huawei/i, "Huawei PC Manager"], [/microsoft/i, "Surface UEFI"], [/framework/i, "Framework BIOS"],
  ];
  return apps.find(([pattern]) => pattern.test(maker ?? ""))?.[1];
}
