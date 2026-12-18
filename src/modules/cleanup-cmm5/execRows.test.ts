import { describe, expect, it } from "vitest";
import type { CandidateView, CleanStep } from "../../bridge/types";
import { cleanFraction, cleanPlan, planRows } from "./execRows";

const f = (id: string, rule_id: string, size: number) => ({ id, rule_id, size }) as CandidateView;
const files = [f("a", "d3d_shader_cache", 5), f("b", "user_temp", 10), f("c", "user_temp", 20), f("d", "amd_shader_cache", 7), f("e", "user_temp", 99)];
const step = (rule_id: string, total: number, seen: number, moved: number, bytes: number): CleanStep => ({ rule_id, total, seen, moved, bytes });

describe("lignes d'exécution du nettoyage", () => {
  const plan = cleanPlan(files, ["a", "b", "c", "d"]);
  it("regroupe seulement ce qui part, dans l'ordre du gestionnaire", () => {
    expect(plan.map((p) => [p.group?.id, p.count, p.bytes])).toEqual([
      ["system_junk_user_cache", 2, 30],
      ["system_junk_app_caches", 2, 12],
    ]);
  });
  it("suit le moteur : en attente, en cours, terminé", () => {
    expect(planRows(plan, [], false).map((r) => r.state)).toEqual(["wait", "wait"]);
    const s = [step("user_temp", 2, 2, 2, 30), step("d3d_shader_cache", 1, 1, 1, 5), step("amd_shader_cache", 1, 0, 0, 0)];
    expect(planRows(plan, s, false).map((r) => [r.state, r.bytes])).toEqual([["ok", 30], ["run", 5]]);
    expect(cleanFraction(s)).toBe(0.75);
  });
  it("ne coche jamais une ligne incomplète, même à la fin ou après un arrêt", () => {
    const s = [step("user_temp", 2, 2, 1, 10), step("d3d_shader_cache", 1, 0, 0, 0)];
    expect(planRows(plan, s, true).map((r) => r.state)).toEqual(["skip", "skip"]);
    expect(cleanFraction([])).toBeNull();
  });
});
