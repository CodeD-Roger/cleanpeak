import { describe, expect, it } from "vitest";
import type { BatteryCell } from "../../bridge/types";
import { chargeLevel, doing, manufacturerTool, minutesLeft, wearLevel } from "./facts";

const cell: BatteryCell = { percent: 50, charging: false, on_ac: false, remaining_mwh: 30_000, full_mwh: 60_000, design_mwh: 70_000, health: 85, cycles: null, rate_mw: -10_000 };

describe("batterie", () => {
  it("estime le temps restant dans les deux sens, et se tait quand elle ne sait pas", () => {
    expect(minutesLeft(cell, 100)).toBe(180);
    expect(minutesLeft({ ...cell, charging: true, on_ac: true, rate_mw: 36_000 }, 80)).toBe(30);
    expect(minutesLeft({ ...cell, rate_mw: null }, 100)).toBeNull();
    expect(minutesLeft({ ...cell, rate_mw: -5 }, 100)).toBeNull();
    // Déjà au-dessus de la limite.
    expect(minutesLeft({ ...cell, percent: 90, remaining_mwh: 54_000, charging: true, rate_mw: 1_000 }, 80)).toBeNull();
  });
  it("distingue une charge retenue par la limite d'un simple branchement", () => {
    const plugged = { ...cell, on_ac: true, rate_mw: null };
    expect(doing({ ...plugged, percent: 79 }, 80)).toBe("held");
    expect(doing({ ...plugged, percent: 50 }, 80)).toBe("plugged");
    expect(doing({ ...plugged, percent: 100 }, null)).toBe("plugged");
    expect(doing({ ...cell, on_ac: null, charging: null }, 80)).toBe("unknown");
  });
  it("classe l'usure et le niveau", () => {
    expect([wearLevel(80), wearLevel(79), wearLevel(40), wearLevel(null)]).toEqual(["good", "watch", "critical", null]);
    expect([chargeLevel(50), chargeLevel(20), chargeLevel(5)]).toEqual(["good", "watch", "critical"]);
  });
});

it("oriente vers le bon outil sans inventer de prise en charge", () => {
  expect(manufacturerTool("ASUSTeK COMPUTER INC.")).toBe("MyASUS");
  expect(manufacturerTool("LENOVO")).toBe("Lenovo Vantage");
  expect(manufacturerTool("Micro-Star International Co., Ltd.")).toBe("MSI Center");
  expect(manufacturerTool(null)).toBeUndefined();
  expect(manufacturerTool("Acme")).toBeUndefined();
});
