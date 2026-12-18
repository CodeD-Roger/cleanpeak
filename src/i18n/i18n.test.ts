import { describe, expect, it } from "vitest";
import { fr } from "./fr";
import { en } from "./en";
import { translator } from "./index";

describe("i18n", () => {
  it("FR et EN ont exactement les mêmes clés et des valeurs non vides", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fr).sort());
    for (const [k, v] of Object.entries(en)) expect(v, k).not.toBe("");
  });
  it("les variables d'interpolation sont identiques dans les deux langues", () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of Object.keys(fr) as (keyof typeof fr)[]) expect(vars(en[k]), k).toBe(vars(fr[k]));
  });
  it("interpole et retombe sur la clé si absente", () => {
    const t = translator("en");
    expect(t("common.files", { count: 3 })).toBe("3 files");
    expect(t("missing.key")).toBe("missing.key");
  });
  it("chaque règle du moteur a un libellé et une justification", () => {
    for (const id of ["user_temp", "d3d_shader_cache", "nvidia_shader_cache", "nvidia_gl_cache", "amd_shader_cache", "user_crash_dumps", "wer_report_archive", "dotnet_logs", "dotnet32_logs", "npm_logs", "app_update_logs"]) {
      expect(fr).toHaveProperty(`rule.${id}.label`);
      expect(fr).toHaveProperty(`rule.${id}.reason`);
    }
  });
});
