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

it("le menu ne peut ni modifier les données ni écouter les événements de la fenêtre principale", async () => {
  const { default: menu } = await import("../../src-tauri/capabilities/menu.json");
  expect(menu.windows).toEqual(["menu"]);
  expect([...menu.permissions].sort()).toEqual([
    "allow-app-info", "allow-history-list", "allow-menu-open", "allow-quarantine-list",
    "allow-security-status", "allow-startup-list", "allow-system-snapshot",
  ]);
});
