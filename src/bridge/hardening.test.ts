import { expect, it } from "vitest";
import { api, isTauri } from "./api";

it("fournit les exemples en démo et refuse toute ouverture", async () => {
  expect(isTauri()).toBe(false);
  const items = await api.hardeningCheck();
  expect(items).toHaveLength(17);
  expect(new Set(items.map(item => item.id)).size).toBe(items.length);
  expect(new Set(items.map(item => item.state))).toEqual(new Set(["ok", "attention", "unknown"]));
  await expect(api.hardeningOpen("uac")).rejects.toMatchObject({ code: "demo" });
});
