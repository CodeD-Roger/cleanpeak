// Tests CtaGlow — jsdom n'a pas de WebGL 2, donc toute la partie GPU emprunte le chemin
// « fallback CSS ». On vérifie : structure DOM, dataset de fallback posé, respect de
// `prefers-reduced-motion`, propagation de `--cta-glow-spread`, démontage propre.

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { CtaGlow } from "./CtaGlow";
import { DEFAULT_UNIFORMS, FRAGMENT_SRC, VERTEX_SRC } from "./shader";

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
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CtaGlow — enveloppe du CTA CMM 5", () => {
  it("rend un canvas + ses enfants", () => {
    const { container, getByRole } = render(
      <CtaGlow>
        <button type="button">Lancer</button>
      </CtaGlow>,
    );
    expect(container.querySelector(".cta-glow-root")).not.toBeNull();
    expect(container.querySelector("canvas.cta-glow-canvas")).not.toBeNull();
    expect(getByRole("button").textContent).toBe("Lancer");
  });

  it("jsdom sans WebGL 2 → fallback CSS activé via data-fallback", () => {
    const { container } = render(
      <CtaGlow>
        <button type="button">X</button>
      </CtaGlow>,
    );
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    expect(canvas.dataset.fallback).toBe("1");
  });

  it("propage `spread` dans la variable CSS --cta-glow-spread", () => {
    const { container } = render(
      <CtaGlow spread={72}>
        <button type="button">X</button>
      </CtaGlow>,
    );
    const root = container.querySelector(".cta-glow-root") as HTMLElement;
    expect(root.style.getPropertyValue("--cta-glow-spread")).toBe("72px");
  });

  it("démontage propre : plus de canvas dans le DOM après cleanup()", () => {
    const { container, unmount } = render(
      <CtaGlow>
        <button type="button">X</button>
      </CtaGlow>,
    );
    expect(container.querySelector("canvas")).not.toBeNull();
    unmount();
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("prefers-reduced-motion : le composant se rend quand même (fallback CSS)", () => {
    setReduced(true);
    const { container } = render(
      <CtaGlow>
        <button type="button">X</button>
      </CtaGlow>,
    );
    // En reduced-motion + jsdom sans WebGL : chemin statique. Vérification = pas d'erreur
    // au montage et data-fallback posé.
    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    expect(canvas.dataset.fallback).toBe("1");
  });

  it("GLSL : le fragment déclare les uniforms attendus (BlurUniforms partiel)", () => {
    for (const name of [
      "u_time",
      "u_canvas",
      "u_accent",
      "u_sigma",
      "u_directionPower",
      "u_spinPower",
      "u_dirSamples",
      "u_spinSamples",
      "u_noisePower",
      "u_timeMultiplier",
      "u_motion",
    ]) {
      expect(FRAGMENT_SRC).toContain(name);
    }
    expect(VERTEX_SRC).toContain("a_pos");
  });

  it("uniformes par défaut : bornés dans l'enveloppe mesurée vidéo", () => {
    // Si ces valeurs changent, la section Vague 5 de shaders-cmm5.md doit suivre.
    expect(DEFAULT_UNIFORMS.sigma).toBeGreaterThan(0);
    expect(DEFAULT_UNIFORMS.sigma).toBeLessThanOrEqual(1);
    expect(DEFAULT_UNIFORMS.dirSamples).toBeGreaterThanOrEqual(4);
    expect(DEFAULT_UNIFORMS.dirSamples).toBeLessThanOrEqual(16);
    expect(DEFAULT_UNIFORMS.spinSamples).toBeGreaterThanOrEqual(4);
    expect(DEFAULT_UNIFORMS.spinSamples).toBeLessThanOrEqual(16);
    expect(DEFAULT_UNIFORMS.timeMultiplier).toBeGreaterThan(0);
  });
});
