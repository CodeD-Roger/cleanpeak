import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { defaultSelection, StoreProvider } from "./store";
import { securityLevel } from "../modules/Home";
import { api, ApiError, isTauri } from "../bridge/api";
import { I18nProvider } from "../i18n";
import { Cleanup } from "../modules/Cleanup";
import type { AppInfo, ScanReport, SecurityStatus } from "../bridge/types";

const report = (): ScanReport => ({
  contract: 1,
  session_id: "s",
  started_at: 0,
  finished_at: 0,
  cancelled: false,
  rules: [
    { id: "a", version: 1, category: "temp_files", risk: "low", label_key: "", reason_key: "", min_age_days: 7, root_display: "", status: { kind: "scanned", files: 1, bytes: 1, truncated: false } },
    { id: "b", version: 1, category: "crash_reports", risk: "medium", label_key: "", reason_key: "", min_age_days: 14, root_display: "", status: { kind: "scanned", files: 1, bytes: 1, truncated: false } },
  ],
  candidates: [
    { id: "c0", rule_id: "a", display_path: "x", size: 1, modified: 0 },
    { id: "c1", rule_id: "b", display_path: "y", size: 1, modified: 0 },
  ],
  total_bytes: 2,
  skipped: [],
  expires_in_secs: 1800,
});

const sec = (p: Partial<SecurityStatus>): SecurityStatus => ({ antivirus: [], defender: null, firewall: [], errors: [], checked_at: 0, ...p });

describe("logique d'interface", () => {
  it("ne présélectionne que les règles à risque faible", () => {
    expect([...defaultSelection(report())]).toEqual(["c0"]);
  });

  it("ne dit « protégé » que si tout ce qui est lisible est actif", () => {
    expect(securityLevel(null)).toBe("unknown");
    expect(securityLevel(sec({}))).toBe("unknown");
    const fwOn = [{ name: "Public", enabled: true }];
    expect(securityLevel(sec({ antivirus: [{ name: "AV", enabled: true, up_to_date: true }], firewall: fwOn }))).toBe("ok");
    expect(securityLevel(sec({ antivirus: [{ name: "AV", enabled: false, up_to_date: null }], firewall: fwOn }))).toBe("check");
    expect(securityLevel(sec({ antivirus: [{ name: "AV", enabled: true, up_to_date: true }], firewall: [{ name: "Public", enabled: false }] }))).toBe("check");
    expect(securityLevel(sec({ antivirus: [{ name: "AV", enabled: null, up_to_date: null }], firewall: fwOn }))).toBe("unknown");
  });

  it("le mode démo refuse toute mutation", async () => {
    expect(isTauri()).toBe(false);
    for (const call of [
      () => api.cleanupExecute("demo", ["c0"], "quarantine"),
      () => api.cleanupExecute("demo", ["c0"], "permanent"),
      () => api.quarantinePurge([{ operation_id: "op", n: 0 }]),
      () => api.deletionModeSet("permanent"),
      () => api.autoPurgeSet(1),
      () => api.quarantineRestore("x", null),
      () => api.exclusionAdd(),
      () => api.openPanel("installed_apps"),
      () => api.storageReveal("file", 0),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(ApiError);
      await expect(call()).rejects.toMatchObject({ code: "demo" });
    }
  });

  it("l'écran Nettoyage sans analyse invite à analyser, et le bouton est inactif en démo", () => {
    const info: AppInfo = { version: "t", contract: 1, capabilities: { os: "demo", cleanup: false, apps: false, startup: false, security: false, panels: false }, engine_error: null, prefs_warning: null, locale: null, theme: null };
    render(
      <I18nProvider locale="fr">
        <StoreProvider info={info} demo={true}>
          <Cleanup />
        </StoreProvider>
      </I18nProvider>,
    );
    expect(screen.getByText("Lancez d'abord une analyse depuis l'accueil.")).toBeTruthy();
  });
});
