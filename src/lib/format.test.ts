import { describe, expect, it } from "vitest";
import { daysSince, formatBytes, formatInstallDate, percent } from "./format";

describe("format", () => {
  it("formate les tailles en base 1024 sans inventer de valeur", () => {
    expect(formatBytes(0, "en")).toBe("0 B");
    expect(formatBytes(1536, "en")).toBe("1.5 KB");
    expect(formatBytes(5 * 2 ** 30, "en")).toBe("5.0 GB");
    expect(formatBytes(null)).toBe("—");
    expect(formatBytes(-1)).toBe("—");
  });
  it("refuse les dates d'installation invalides", () => {
    expect(formatInstallDate("20261215", "en")).not.toBeNull();
    expect(formatInstallDate("2026-12", "en")).toBeNull();
    expect(formatInstallDate(null)).toBeNull();
  });
  it("calcule pourcentages et âges de façon bornée", () => {
    expect(percent(50, 200)).toBe(25);
    expect(percent(1, 0)).toBeNull();
    expect(percent(null, 10)).toBeNull();
    expect(daysSince(0, 86_400 * 3)).toBe(3);
    expect(daysSince(null)).toBeNull();
  });
});
