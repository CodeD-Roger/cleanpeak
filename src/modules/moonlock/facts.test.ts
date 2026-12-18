import { describe, expect, it } from "vitest";
import type { ClamStatus, SecurityStatus } from "../../bridge/types";
import { adviceFor, clamVerdict, defenderVerdict, protectionLevel, realtimeState, scanChoices } from "./facts";

const sec = (p: Partial<SecurityStatus> = {}): SecurityStatus => ({
  antivirus: [{ name: "Microsoft Defender Antivirus", enabled: true, up_to_date: true }],
  defender: { antivirus_enabled: true, realtime_enabled: true, signature_age_days: 0, quick_scan_age_days: 1, signature_version: "1" },
  firewall: [{ name: "Public", enabled: true }],
  errors: [],
  checked_at: 0,
  ...p,
});
const clam = (p: Partial<ClamStatus> = {}): ClamStatus => ({ installed: true, version: "1.5.5", database: true, database_at: 1, age_days: 0, install_command: null, ...p });
const ids = (s: SecurityStatus | null, c: ClamStatus | null) => adviceFor({ security: s, clam: c, clamError: null }).map((a) => a.id);

describe("Protection — faits", () => {
  it("rien à recommander sur un PC sain", () => expect(ids(sec(), clam())).toEqual([]));
  it("chaque conseil vient d'une lecture", () => {
    expect(ids(sec({ firewall: [{ name: "Public", enabled: false }] }), clam({ age_days: 10 }))).toEqual(["fw", "clamBase"]);
    expect(ids(sec({ defender: { ...sec().defender!, realtime_enabled: false, quick_scan_age_days: null, signature_age_days: 12 } }), null)).toEqual(["paused", "sig", "scan"]);
    // Bitdefender actif, Defender suspendu : le PC reste protégé.
    const bit = sec({ antivirus: [{ name: "Bitdefender Antivirus", enabled: true, up_to_date: true }], defender: { ...sec().defender!, realtime_enabled: false } });
    expect(ids(bit, clam())).toEqual([]);
    expect(ids(null, clam({ installed: false, database: false, install_command: "sudo apt install clamav" }))).toEqual(["clamCommand"]);
  });
  it("un antivirus illisible ne déclenche pas une alerte de désactivation", () => {
    const s = sec({ antivirus: [{ name: "AV", enabled: null, up_to_date: null }], defender: null });
    expect(realtimeState(s)).toBeNull();
    expect(ids(s, null)).toEqual([]);
  });
  it("sans lecture de Windows, jamais « protégé »", () => {
    expect(protectionLevel({ security: null, clam: clam(), clamError: null })).toBe("unknown");
  });
  it("un moteur n'est proposé que s'il peut vraiment analyser", () => {
    expect(scanChoices({ security: sec(), clam: clam({ database: false }), clamError: null })).toEqual(["defender"]);
    expect(scanChoices({ security: null, clam: clam(), clamError: null })).toEqual(["quick", "balanced", "deep", "folder"]);
    expect(scanChoices({ security: null, clam: null, clamError: "x" })).toEqual([]);
  });
  it("« aucun logiciel malveillant » exige une analyse complète qui a lu des fichiers", () => {
    const r = { scanned: 10, duration_ms: 1, detections: [], incomplete: false, reason: null };
    expect(clamVerdict(r)).toBe("clean");
    expect(clamVerdict({ ...r, scanned: 0 })).toBe("incomplete");
    expect(clamVerdict({ ...r, incomplete: true })).toBe("incomplete");
    expect(clamVerdict({ ...r, incomplete: true, detections: [{ id: null, path: "a", signature: "Eicar" }] })).toBe("threats");
    expect(defenderVerdict({ cancelled: true, threats: [] })).toBe("cancelled");
    expect(defenderVerdict({ cancelled: true, threats: [{ name: "x", active: true }] })).toBe("threats");
  });
});
