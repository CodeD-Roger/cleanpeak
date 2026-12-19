// Tests HeroImage : vérifie que le calque visible suit `state`, que la source AVIF/WebP
// correcte est servie par <picture>, et que `prefers-reduced-motion` annule la transition
// de crossfade. Couvre les 5 modules portés modèle.

import { describe, expect, it, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import { HeroImage, assetForState } from "./HeroImage";

const MODULES = ["smart-care", "cleanup", "protection", "performance", "applications"] as const;

function setReduced(value: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: q.includes("reduce") ? value : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
}

beforeEach(() => {
  setReduced(false);
});

describe("HeroImage — intégration HEIF modèle", () => {
  it.each(MODULES)("module %s expose une paire intro + scanning distincte", (m) => {
    const intro = assetForState(m, "intro");
    const scanning = assetForState(m, "scanning");
    expect(intro.webp).toMatch(/\.webp(\?.*)?$/);
    expect(intro.avif).toMatch(/\.avif(\?.*)?$/);
    expect(scanning.webp).toMatch(/\.webp(\?.*)?$/);
    expect(scanning.avif).toMatch(/\.avif(\?.*)?$/);
    // SmartCare : pas de HEIF `ScanProgress` distinct dans le bundle modèle — le fichier
    // scanning.* est produit à partir de la même source intro par convert.py (contenu
    // identique, fichier distinct). Pour les 4 autres modules : sources HEIF distinctes.
    if (m !== "smart-care") {
      expect(scanning.webp).not.toBe(intro.webp);
      expect(scanning.avif).not.toBe(intro.avif);
    }
  });

  it("state=results réutilise l'image d'intro (calme final)", () => {
    for (const m of MODULES) {
      expect(assetForState(m, "results")).toEqual(assetForState(m, "intro"));
    }
  });

  it("intro : calque intro visible (opacity 1), scanning masqué (opacity 0)", () => {
    const { container } = render(<HeroImage module="cleanup" state="intro" />);
    const layers = container.querySelectorAll(".hero-img-layer") as NodeListOf<HTMLElement>;
    expect(layers.length).toBe(2);
    expect(layers[0].style.opacity).toBe("1");
    expect(layers[1].style.opacity).toBe("0");
  });

  it("scanning : calque scanning visible, intro masqué", () => {
    const { container } = render(<HeroImage module="protection" state="scanning" />);
    const layers = container.querySelectorAll(".hero-img-layer") as NodeListOf<HTMLElement>;
    expect(layers[0].style.opacity).toBe("0");
    expect(layers[1].style.opacity).toBe("1");
  });

  it("results : ramène sur le calque intro", () => {
    const { container } = render(<HeroImage module="performance" state="results" />);
    const layers = container.querySelectorAll(".hero-img-layer") as NodeListOf<HTMLElement>;
    expect(layers[0].style.opacity).toBe("1");
    expect(layers[1].style.opacity).toBe("0");
  });

  it("srcSet AVIF puis WebP sont rendus par <picture>", () => {
    const { container } = render(<HeroImage module="applications" state="intro" />);
    const sources = container.querySelectorAll("source");
    // 2 calques × 2 sources = 4
    expect(sources.length).toBe(4);
    expect(sources[0].getAttribute("type")).toBe("image/avif");
    expect(sources[1].getAttribute("type")).toBe("image/webp");
  });

  it("prefers-reduced-motion : transition vaut 'none', bascule instantanée", () => {
    setReduced(true);
    const { container } = render(<HeroImage module="smart-care" state="scanning" />);
    const layers = container.querySelectorAll(".hero-img-layer") as NodeListOf<HTMLElement>;
    expect(layers[0].style.transition).toBe("none");
    expect(layers[1].style.transition).toBe("none");
  });

  it("mouvement actif : transition CSS 490 ms caEaseInOut", () => {
    const { container } = render(<HeroImage module="smart-care" state="intro" />);
    const layer = container.querySelector(".hero-img-layer") as HTMLElement;
    expect(layer.style.transition).toContain("490ms");
    expect(layer.style.transition).toContain("cubic-bezier(0.42, 0, 0.58, 1)");
  });

  it("dimensions explicites sur <img> pour prévenir toute CLS", () => {
    const { container } = render(<HeroImage module="cleanup" state="intro" size={320} />);
    const imgs = container.querySelectorAll("img");
    for (const img of imgs) {
      expect(img.getAttribute("width")).toBe("320");
      expect(img.getAttribute("height")).toBe("320");
    }
  });
});
