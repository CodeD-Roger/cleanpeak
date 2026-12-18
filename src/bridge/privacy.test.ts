import { expect, it } from "vitest";
import { api } from "./api";

it("filtre les navigateurs et refuse toute action de vie privée en démo", async () => {
  const permissions = await api.privacyPermissions();
  expect(permissions.some(p => p.in_use && p.last_used === null)).toBe(true);
  expect(permissions.every(p => !p.revocable)).toBe(true);
  expect(await api.recentStatus()).toBeGreaterThan(0);
  expect(await api.browsersOpen(["chrome", "edge", "edge"])).toEqual(["edge"]);
  expect(await api.browsersOpen([])).toEqual([]);
  await expect(api.browserClose("edge")).rejects.toMatchObject({ code: "demo" });
  await expect(api.recentClear()).rejects.toMatchObject({ code: "demo" });
  await expect(api.privacyRevoke("demo-1")).rejects.toMatchObject({ code: "demo" });
  await expect(api.privacyOpen("camera")).rejects.toMatchObject({ code: "demo" });
});
