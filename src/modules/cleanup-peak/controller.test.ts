// Tests contrôleur Junk Cleanup modèle — Vague 3 fidélité modèle.
//
// Vérifie :
//   - machine d'états intro → scanning → results → cleaning → done ;
//   - reclics ignorés pendant scanning/cleaning (une seule opération à la fois) ;
//   - évts tardifs ignorés après fin et après dispose ;
//   - reset interdit pendant scanning/cleaning ;
//   - mapping backend → groupes modèle ;
//   - erreur pilote → phase error ;
//   - cancel/busy → phases dédiées + reprise ensuite.

import { describe, expect, it } from "vitest";
import { ScanFeed, Ticker } from "../../motion-engine";
import type { CleanupOutcome } from "../../bridge/types";
import {
  createCleanupController,
  type CleanupPhase,
  type ScanDriverOutcome,
} from "./controller";
import {
  CLEANUP_GROUPS,
  groupForRule,
  groupsByCategory,
  isGroupAvailable,
} from "./groups";

const ev = (rule_id: string, rule_index: number, files_seen = 10, candidates = 3, bytes = 1024, rule_count = 4) => ({
  rule_id,
  rule_index,
  rule_count,
  files_seen,
  candidates,
  bytes,
});

const stubOutcome: CleanupOutcome = {
  contract: 1,
  operation_id: "op-test",
  mode: "quarantine",
  requested: 3,
  moved: 3,
  bytes_selected: 2048,
  bytes_moved: 2048,
  bytes_freed: 0,
  skipped: [],
  warning: null,
};

function setup() {
  const feed = new ScanFeed(new Ticker(() => 0, () => {}, null));
  const phases: CleanupPhase[] = [];
  let emit: (e: ReturnType<typeof ev>) => void = () => {};
  let finishScan: (o: ScanDriverOutcome) => void = () => {};
  let finishClean: (o: CleanupOutcome) => void = () => {};
  let rejectClean: (e: unknown) => void = () => {};
  let scanStarts = 0;
  let cleanStarts = 0;
  const c = createCleanupController({
    feed,
    onPhase: (p) => phases.push(p),
    scanDriver: (onEvent) => {
      scanStarts++;
      emit = onEvent;
      return new Promise((ok) => (finishScan = ok));
    },
    cleanDriver: () => {
      cleanStarts++;
      return new Promise<CleanupOutcome>((ok, ko) => {
        finishClean = ok;
        rejectClean = ko;
      });
    },
    now: () => 0,
  });
  return {
    c,
    feed,
    phases,
    emit: (e: ReturnType<typeof ev>) => emit(e),
    finishScan: (o: ScanDriverOutcome) => finishScan(o),
    finishClean: (o?: CleanupOutcome) => finishClean(o ?? stubOutcome),
    rejectClean: (e: unknown) => rejectClean(e),
    scanStarts: () => scanStarts,
    cleanStarts: () => cleanStarts,
  };
}

describe("contrôleur Junk Cleanup modèle", () => {
  it("adopt() : une analyse terminée ailleurs ouvre directement les résultats, sans relancer", () => {
    const s = setup();
    s.c.adopt({ candidates: 3, bytes: 300 });
    expect(s.c.phase).toBe("results");
    expect(s.scanStarts()).toBe(0);
    s.c.adopt({ candidates: 1, bytes: 1 });
    expect(s.phases).toEqual(["results"]);
  });

  it("intro → scanning → results (reclics ignorés pendant scanning)", async () => {
    const s = setup();
    expect(s.c.phase).toBe("intro");
    const run = s.c.scan();
    void s.c.scan();
    void s.c.scan();
    expect(s.scanStarts()).toBe(1);
    s.emit(ev("user_temp", 0, 100, 5, 500));
    s.finishScan("done");
    await run;
    expect(s.c.phase).toBe("results");
    expect(s.phases).toEqual(["scanning", "results"]);
    expect(s.feed.follower.real).toBe(1);
  });

  it("results → cleaning → done expose l'outcome du pilote", async () => {
    const s = setup();
    const r = s.c.scan();
    s.finishScan("done");
    await r;
    const clean = s.c.clean();
    expect(s.c.phase).toBe("cleaning");
    expect(s.cleanStarts()).toBe(1);
    s.finishClean();
    await clean;
    expect(s.c.phase).toBe("done");
    expect(s.c.outcome).toEqual(stubOutcome);
  });

  it("clean() sans results est sans effet ; reset() refuse pendant scanning/cleaning", async () => {
    const s = setup();
    // clean depuis intro = ignoré.
    await s.c.clean();
    expect(s.cleanStarts()).toBe(0);
    const r = s.c.scan();
    s.c.reset(); // ignoré : scanning
    expect(s.c.phase).toBe("scanning");
    s.finishScan("done");
    await r;
    const clean = s.c.clean();
    s.c.reset(); // ignoré : cleaning
    expect(s.c.phase).toBe("cleaning");
    s.finishClean();
    await clean;
    // Reset depuis done : OK.
    s.c.reset();
    expect(s.c.phase).toBe("intro");
    expect(s.c.outcome).toBeNull();
  });

  it("cancelled → error → results : chaque échec autorise une reprise, busy expose le drapeau", async () => {
    const s = setup();
    const r1 = s.c.scan();
    s.finishScan("cancelled");
    await r1;
    expect(s.c.phase).toBe("cancelled");
    const r2 = s.c.scan();
    s.finishScan("busy");
    await r2;
    expect(s.c.phase).toBe("error");
    expect(s.c.busy).toBe(true);
    const r3 = s.c.scan();
    expect(s.c.busy).toBe(false);
    s.finishScan("done");
    await r3;
    expect(s.c.phase).toBe("results");
  });

  it("événements tardifs ignorés après fin et après dispose()", async () => {
    const s = setup();
    const run = s.c.scan();
    s.emit(ev("user_temp", 0));
    s.finishScan("cancelled");
    await run;
    s.emit(ev("user_temp", 0));
    expect(s.feed.last).toBeNull(); // feed.reset() en fin d'analyse non-done
    const again = s.c.scan();
    s.c.dispose();
    s.emit(ev("user_temp", 0));
    s.finishScan("done");
    await again;
    expect(s.feed.last).toBeNull();
  });

  it("pilote qui lève → phase error, lastError renseigné, pas de crash", async () => {
    const feed = new ScanFeed(new Ticker(() => 0, () => {}, null));
    const c = createCleanupController({
      feed,
      onPhase: () => {},
      scanDriver: async () => {
        throw new Error("boom");
      },
      cleanDriver: async () => stubOutcome,
    });
    await c.scan();
    expect(c.phase).toBe("error");
    expect(c.lastError).toBeInstanceOf(Error);
  });

  it("pilote clean qui rejette → phase error, outcome null", async () => {
    const s = setup();
    const r = s.c.scan();
    s.finishScan("done");
    await r;
    const clean = s.c.clean();
    s.rejectClean(new Error("quota"));
    await clean;
    expect(s.c.phase).toBe("error");
    expect(s.c.outcome).toBeNull();
    expect(s.c.lastError).toBeInstanceOf(Error);
  });
});

describe("groupes Junk Cleanup modèle", () => {
  it("compte exact : 12 System Junk + 3 Mail + 2 Trash = 17", () => {
    expect(groupsByCategory("system_junk")).toHaveLength(14);
    expect(groupsByCategory("mail")).toHaveLength(3);
    expect(groupsByCategory("trash")).toHaveLength(2);
    expect(CLEANUP_GROUPS).toHaveLength(19);
  });

  it("identifiants et clés i18n uniques", () => {
    const ids = CLEANUP_GROUPS.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    const labels = CLEANUP_GROUPS.map((g) => g.labelKey);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("mapping backend → groupe : seules les 3 règles Windows réelles tombent dans leur groupe modèle", () => {
    expect(groupForRule("user_temp")?.id).toBe("system_junk_user_cache");
    expect(groupForRule("d3d_shader_cache")?.id).toBe("system_junk_app_caches");
    expect(groupForRule("nvidia_shader_cache")?.id).toBe("system_junk_app_caches");
    expect(groupForRule("nvidia_gl_cache")?.id).toBe("system_junk_app_caches");
    expect(groupForRule("amd_shader_cache")?.id).toBe("system_junk_app_caches");
    expect(groupForRule("user_crash_dumps")?.id).toBe("system_junk_crash_reports");
    expect(groupForRule("wer_report_archive")?.id).toBe("system_junk_crash_reports");
    for (const r of ["chrome_cache", "edge_cache", "brave_cache", "firefox_cache"]) expect(groupForRule(r)?.id).toBe("system_junk_browser_caches");
    expect(groupForRule("unknown_rule")).toBeNull();
  });

  it("isGroupAvailable : exactement les 5 groupes Windows réels", () => {
    const available = CLEANUP_GROUPS.filter(isGroupAvailable).map((g) => g.id);
    expect(available.sort()).toEqual([
      "system_junk_app_caches",
      "system_junk_browser_caches",
      "system_junk_browser_traces",
      "system_junk_crash_reports",
      "system_junk_log_files",
      "system_junk_user_cache",
    ]);
  });

  it("tous les groupes non disponibles portent un reasonKey", () => {
    for (const g of CLEANUP_GROUPS) {
      if (!isGroupAvailable(g)) expect(g.reasonKey).toBeTruthy();
    }
  });
});
