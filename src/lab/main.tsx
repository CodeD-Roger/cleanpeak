import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LabShell } from "./LabShell";
import { cleanPeakScenes } from "./scenes";
import type { ScanTrace } from "../motion-engine";
import scan30k from "./traces/scan-30k.json";
import { ticker } from "../motion-engine";

// `?record=1` : horloge pilotée par l'enregistreur (tools/motion/enregistre.py). Chaque
// `__labRecord.step(ms)` avance l'horloge commune ET les animations WAAPI/CSS du document
// d'exactement `ms`, puis l'outil capture l'image : 60 i/s exactes, sans dépendre du GPU.
if (new URLSearchParams(location.search).get("record") === "1") {
  const step = ticker.manual();
  let frames = 0;
  (window as unknown as { __labRecord: object }).__labRecord = {
    step(ms: number) {
      for (const a of document.getAnimations()) {
        if (a.playState === "running") a.pause();
        if (a.playState === "paused") a.currentTime = Number(a.currentTime ?? 0) + ms * a.playbackRate;
      }
      step(ms);
      const probe = (window as unknown as { __sceneProbe?: () => object }).__sceneProbe?.() ?? null;
      return { frame: ++frames, active: ticker.activeCount, running: ticker.running, probe };
    },
  };
  document.documentElement.classList.add("lab-recording");
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LabShell title="CleanMyMac — Animation Lab" scenes={cleanPeakScenes} traces={{ "Moteur, 30 000 fichiers": scan30k as unknown as ScanTrace }} />
  </StrictMode>,
);
