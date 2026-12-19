import { describe, expect, it } from "vitest";
import type { SecurityStatus, StartupEntry, SystemSnapshot } from "../../bridge/types";
import { checksOf, levelOf, tipsOf, type Readings } from "./health";

const GO = 2 ** 30;
const snap = (free: number, mem = 0.5) =>
  ({ memory_total: 100, memory_used: mem * 100, disks: [{ mount: "C:", label: null, total: 100 * GO, available: free * GO, is_system: true }] }) as unknown as SystemSnapshot;
const sec = (on: boolean) =>
  ({ antivirus: [{ name: "Defender", enabled: on, up_to_date: true }], firewall: [{ name: "public", enabled: true }], defender: null, errors: [] }) as unknown as SecurityStatus;
const base: Readings = {
  snap: snap(50),
  history: { entries: [{ kind: "scan", at: 1000 }], corrupt_lines: 0 } as unknown as Readings["history"],
  quarantine: { operations: [], invalid_manifests: 0 },
  security: sec(true),
  startup: [],
};
const level = (r: Partial<Readings>) => levelOf(checksOf({ ...base, ...r }));

describe("Assistant — santé", () => {
  it("excellent seulement si tout est lu et bon", () => {
    expect(level({})).toBe("excellent");
    expect(level({ security: null })).toBe("good");
    expect(level({ security: undefined })).toBe("excellent");
    expect(level({ snap: null })).toBe("good");
    expect(level({ snap: null, security: null })).toBe("unknown");
  });
  it("matériel : une panne alerte, une absence ne compte pas", () => {
    const hw = (health: string, battery_percent: number | null = null) => ({ drives: [{ name: "D", health }], battery_percent, errors: [] }) as unknown as NonNullable<Readings["hardware"]>;
    expect(level({ hardware: hw("healthy", 95) })).toBe("excellent");
    expect(level({ hardware: hw("unhealthy") })).toBe("poor");
    expect(level({ hardware: hw("unknown") })).toBe("good");
    expect(level({ hardware: null })).toBe("good");
    expect(level({ hardware: hw("healthy", 70) })).toBe("fair");
    expect(level({ hardware: { drives: [], battery_percent: null, errors: [] } })).toBe("excellent");
    expect(tipsOf({ ...base, hardware: hw("warning", 70) }, 2000).map((x) => x.id)).toEqual(["drives", "battery"]);
  });
  it("signale ce qui ne va pas", () => {
    expect(level({ snap: snap(10) })).toBe("fair");
    expect(level({ snap: snap(50, 0.95) })).toBe("fair");
    expect(level({ snap: snap(3) })).toBe("poor");
    expect(level({ security: sec(false) })).toBe("poor");
  });
});

describe("Assistant — recommandations", () => {
  it("aucune quand rien ne le justifie", () => expect(tipsOf(base, 2000)).toEqual([]));
  it("une lecture manquante ne recommande rien", () => {
    expect(tipsOf({ snap: null, history: null, quarantine: null, security: null, startup: null })).toEqual([]);
  });
  it("chaque recommandation vient d'un fait", () => {
    const r: Readings = {
      ...base,
      snap: snap(3),
      security: sec(false),
      quarantine: { operations: [{ bytes_in_quarantine: GO }], invalid_manifests: 0 } as unknown as Readings["quarantine"],
      startup: Array.from({ length: 9 }, () => ({ enabled: true }) as StartupEntry),
    };
    expect(tipsOf(r, 1000 + 8 * 86_400).map((x) => x.id)).toEqual(["protection", "disk", "scan", "quarantine", "startup"]);
  });
});
