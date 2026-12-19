import { expect, it } from "vitest";
import rust from "../../crates/core/src/rules.rs?raw";
import { groupForRule } from "../modules/cleanup-cmm5/groups";
import { en } from "./en";
import { fr } from "./fr";

it("chaque règle du moteur a un groupe, un libellé et une raison dans les deux langues", () => {
  const src = rust.split("#[cfg(test)]")[0]!;
  const ids = [...src.matchAll(/(?:id: |cache\(\s*|traces\(\s*)"([a-z0-9_]+)"/g)].map((m) => m[1]!);
  expect(ids.length).toBeGreaterThan(35);
  for (const id of ids) {
    expect(groupForRule(id), id).not.toBeNull();
    for (const d of [fr, en] as Record<string, string>[]) for (const k of ["label", "reason"]) expect(d[`rule.${id}.${k}`], `${id}.${k}`).toBeTruthy();
  }
});
