import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScanStage, Swap, swapMode } from "./Swap";

describe("Swap — changement d'écran dans un module", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    delete (Element.prototype as { animate?: unknown }).animate;
  });

  it.each(["cleanup", "performance"] as const)("garde l’image d’accueil fixe pendant l’analyse (%s)", (module) => {
    vi.useFakeTimers();
    const r = render(<ScanStage module={module} title="Analyse" text="…" />);
    const disc = r.container.querySelector(`[data-module="${module}"]`);
    expect(disc?.getAttribute("data-state")).toBe("intro");
    act(() => void vi.advanceTimersByTime(6000));
    expect(r.container.querySelector(`[data-module="${module}"]`)).toBe(disc);
    expect(disc?.getAttribute("data-state")).toBe("intro");
    expect(r.container.querySelector("canvas, [style*=animation]")).toBeNull();
  });

  it("choisit le trajet d'après les niveaux", () => {
    expect([swapMode(0, 1), swapMode(1, 2), swapMode(2, 3), swapMode(3, 2), swapMode(3, 1), swapMode(2, 0)]).toEqual([
      "morph", "slide", "zoom", "unzoom", "card", "slide",
    ]);
  });

  it("sans animations, l'ancien écran disparaît tout de suite", () => {
    const r = render(<Swap id="a" level={0}>A</Swap>);
    r.rerender(<Swap id="b" level={2}>B</Swap>);
    expect(r.container.textContent).toBe("B");
  });

  it("avec animations, l'ancien écran reste inerte, après le nouveau dans le DOM, puis part", () => {
    vi.useFakeTimers();
    Element.prototype.animate = vi.fn(() => ({ addEventListener() {}, playbackRate: 1 }) as unknown as Animation);
    const r = render(<Swap id="a" level={2}><p>A</p></Swap>);
    r.rerender(<Swap id="b" level={3}><p data-sheet>B</p></Swap>);
    expect(r.container.textContent).toBe("BA");
    expect(r.container.querySelector(".sw-out")?.hasAttribute("inert")).toBe(true);
    act(() => void vi.advanceTimersByTime(400));
    expect(r.container.textContent).toBe("B");
  });
});
