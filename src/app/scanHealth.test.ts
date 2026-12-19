import { describe, expect, it } from "vitest";
import type { CleanupOutcome, RuleView, ScanReport } from "../bridge/types";
import { outcomeComplete, scanHealth, withoutFiles } from "./scanHealth";

const rule = (id: string, status: RuleView["status"]): RuleView => ({
  id, version: 1, category: "temp_files", risk: "low", label_key: id, reason_key: id, min_age_days: 0, root_display: id, status,
});
const report = (over: Partial<ScanReport> = {}): ScanReport => ({
  contract: 1, session_id: "s", started_at: 0, finished_at: 0, cancelled: false,
  rules: [rule("a", { kind: "scanned", files: 0, bytes: 0, truncated: false })],
  candidates: [], total_bytes: 0, skipped: [], expires_in_secs: 1800, ...over,
});

describe("scanHealth", () => {
  it("rapport complet sans fichier : propre", () => {
    expect(scanHealth(report())).toMatchObject({ clean: true, partial: false, foundCount: 0 });
  });
  it("un fichier trouvé, même non sélectionné ou de 0 octet : pas propre", () => {
    const h = scanHealth(report({ candidates: [{ id: "c1", rule_id: "a", display_path: "x", size: 0, modified: null }] }));
    expect(h.clean).toBe(false);
    expect(h.foundCount).toBe(1);
  });
  it("règle en échec ou tronquée : analyse partielle, jamais « propre »", () => {
    const h = scanHealth(report({ rules: [rule("a", { kind: "failed", message: "accès refusé" }), rule("b", { kind: "scanned", files: 9, bytes: 9, truncated: true })] }));
    expect(h).toMatchObject({ partial: true, clean: false, incomplete: ["a", "b"] });
  });
  it("dossier absent, règle non prise en charge ou désactivée : normal", () => {
    const h = scanHealth(report({ rules: [rule("a", { kind: "root_missing" }), rule("b", { kind: "unsupported" }), rule("c", { kind: "disabled" })] }));
    expect(h.partial).toBe(false);
  });
});

describe("outcomeComplete", () => {
  const o = (over: Partial<CleanupOutcome>): CleanupOutcome => ({
    contract: 1, operation_id: "o", mode: "quarantine", requested: 3, moved: 3, bytes_selected: 3, bytes_moved: 3, bytes_freed: 0, skipped: [], warning: null, ...over,
  });
  it("tout parti, sans avertissement", () => expect(outcomeComplete(o({}))).toBe(true));
  it("fichiers ignorés", () => expect(outcomeComplete(o({ moved: 2 }))).toBe(false));
  it("avertissement (journal…)", () => expect(outcomeComplete(o({ warning: "journal illisible" }))).toBe(false));
});

describe("withoutFiles", () => {
  it("retire les fichiers ignorés et corrige les totaux", () => {
    const r = {
      candidates: [{ id: "a", rule_id: "x", size: 10 }, { id: "b", rule_id: "x", size: 5 }, { id: "c", rule_id: "y", size: 1 }],
      total_bytes: 16,
      rules: [{ id: "x", status: { kind: "scanned", files: 2, bytes: 15, truncated: false } }, { id: "y", status: { kind: "failed" } }],
    } as unknown as ScanReport;
    const n = withoutFiles(r, ["a"]);
    expect(n.candidates.map((c) => c.id)).toEqual(["b", "c"]);
    expect(n.total_bytes).toBe(6);
    expect(n.rules[0]!.status).toMatchObject({ files: 1, bytes: 5 });
    expect(r.candidates).toHaveLength(3);
  });
});
