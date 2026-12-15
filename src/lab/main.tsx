import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LabShell } from "./LabShell";
import { ardoiseScenes } from "./scenes";
import type { ScanTrace } from "../motion-engine";
import scan30k from "./traces/scan-30k.json";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LabShell title="Ardoise — Animation Lab" scenes={ardoiseScenes} traces={{ "Moteur, 30 000 fichiers": scan30k as unknown as ScanTrace }} />
  </StrictMode>,
);
