import { describe, expect, it } from "vitest";
import type { CandidateView, ScanReport } from "../../bridge/types";
import { categorySummaries, filesByGroup, groupState, selectionTotals, setMany, toggleOne, visibleSelection } from "./selection";

const c = (id: string, rule_id: string, size: number): CandidateView => ({
  id,
  rule_id,
  display_path: `C:\\Temp\\${id}`,
  size,
  modified: 1_700_000_000,
});

const report = (candidates: CandidateView[]): ScanReport => ({
  contract: 1,
  session_id: "s",
  started_at: 0,
  finished_at: 1,
  cancelled: false,
  rules: [],
  candidates,
  total_bytes: candidates.reduce((n, x) => n + x.size, 0),
  skipped: [],
  expires_in_secs: 600,
});

describe("sélection fine du Nettoyage", () => {
  const r = report([
    c("a", "user_temp", 10),
    c("b", "user_temp", 300),
    c("d", "user_crash_dumps", 50),
    c("x", "regle_inconnue", 999),
  ]);
  const groups = filesByGroup(r);

  it("range par groupe, du plus gros au plus petit, sans les règles sans groupe", () => {
    expect(groups.get("system_junk_user_cache")?.files.map((f) => f.id)).toEqual(["b", "a"]);
    expect(groups.get("system_junk_user_cache")?.bytes).toBe(310);
    expect(groups.get("system_junk_crash_reports")?.files.map((f) => f.id)).toEqual(["d"]);
    expect([...groups.values()].flatMap((g) => g.files).some((f) => f.id === "x")).toBe(false);
  });

  it("un identifiant non affiché ne part jamais au nettoyage", () => {
    expect([...visibleSelection(new Set(["a", "x"]), groups)]).toEqual(["a"]);
  });

  it("un seul fichier peut être décoché ou coché", () => {
    const all = setMany(new Set(), groups.get("system_junk_user_cache")!.files, true);
    const oneOff = toggleOne(all, "a");
    expect([...oneOff]).toEqual(["b"]);
    expect(groupState(groups.get("system_junk_user_cache")!.files, oneOff)).toBe("some");
    expect([...toggleOne(new Set(), "d")]).toEqual(["d"]);
  });

  it("case de groupe : toutes / certaines / aucune, et (dé)cochage en bloc", () => {
    const files = groups.get("system_junk_user_cache")!.files;
    expect(groupState(files, new Set())).toBe("none");
    expect(groupState(files, new Set(["a", "b"]))).toBe("all");
    expect(setMany(new Set(["a", "b", "d"]), files, false)).toEqual(new Set(["d"]));
  });

  it("totaux = somme exacte des fichiers cochés et affichés", () => {
    expect(selectionTotals(new Set(["b", "d", "x"]), groups)).toEqual({ count: 2, bytes: 350 });
  });
});

describe("cartes de résultats par catégorie", () => {
  it("une carte par catégorie réellement trouvée, avec la part sélectionnée", () => {
    const g = filesByGroup(
      report([c("a", "user_temp", 10), c("b", "d3d_shader_cache", 300), c("d", "user_crash_dumps", 50), c("x", "règle_inconnue", 9)]),
    );
    const cards = categorySummaries(g, new Set(["b", "x"]));
    expect(cards.map((k) => k.id)).toEqual(["system_junk"]);
    expect(cards[0].bytes).toBe(360);
    expect(cards[0].files).toHaveLength(3);
    expect(cards[0].selectedCount).toBe(1);
    expect(cards[0].selectedBytes).toBe(300);
    expect(cards[0].firstGroup).toBe("system_junk_user_cache");
  });
  it("aucune carte sans fichier", () => {
    expect(categorySummaries(filesByGroup(report([])), new Set())).toEqual([]);
    expect(categorySummaries(filesByGroup(null), new Set())).toEqual([]);
  });
});

describe("resultCards — composition des cartes de résultats", () => {
  const f = (id: string, size: number) => ({ id, rule_id: "x", display_path: id, size, modified: null });
  it("une seule catégorie remplie, trois groupes : une carte par groupe, ordre modèle", async () => {
    const { resultCards } = await import("./selection");
    const groups = new Map([
      ["system_junk_crash_reports", { files: [f("c", 3)], bytes: 3 }],
      ["system_junk_user_cache", { files: [f("a", 1)], bytes: 1 }],
      ["system_junk_app_caches", { files: [f("b", 2)], bytes: 2 }],
    ]);
    const cards = resultCards(groups, new Set(["a"]));
    expect(cards.map((c) => c.id)).toEqual(["system_junk_user_cache", "system_junk_app_caches", "system_junk_crash_reports"]);
    expect(cards[0]).toMatchObject({ selectedCount: 1, selectedBytes: 1, firstGroup: "system_junk_user_cache" });
  });
  it("un seul groupe : une carte de catégorie", async () => {
    const { resultCards } = await import("./selection");
    const cards = resultCards(new Map([["system_junk_user_cache", { files: [f("a", 1)], bytes: 1 }]]), new Set());
    expect(cards.map((c) => c.id)).toEqual(["system_junk"]);
  });
});
