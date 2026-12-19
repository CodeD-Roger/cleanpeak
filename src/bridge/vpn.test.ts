import { expect, it } from "vitest";
import { api } from "./api";
import { elapsed } from "../modules/moonlock/Vpn";
it("la démonstration ne détecte aucun fournisseur réel et refuse toutes les actions VPN", async () => {
  const rows = await api.vpnList();
  expect(rows).toHaveLength(12);
  expect(new Set(rows.map(r => r.id)).size).toBe(12);
  expect(rows.every(r => r.level === "absent" && !r.can_open)).toBe(true);
  for (const p of rows) {
    await expect(api.vpnConnect(p.id)).rejects.toMatchObject({ code: "demo" });
    await expect(api.vpnDisconnect(p.id)).rejects.toMatchObject({ code: "demo" });
    await expect(api.vpnOpen(p.id)).rejects.toMatchObject({ code: "demo" });
  }
  expect(await api.vpnStatus("mullvad")).toEqual({ state: "unknown", observed_since: null });
});
it("le minuteur utilise l'observation du moteur et supporte un recul de l'horloge", () => {
  expect(elapsed(null, 999999)).toBe("00:00");
  expect(elapsed(100, 104500)).toBe("00:04");
  expect(elapsed(100, 90000)).toBe("00:00");
  expect(elapsed(100, 3761000)).toBe("61:01");
});
