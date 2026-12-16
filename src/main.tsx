import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Identité « ardoise » (exercice 2 de la Phase 6) : chargée AVANT app.css pour que les
// tokens --cp-* soient disponibles au moment où tokens.css les lit (bascule intégrale
// des variables legacy vers l'identité ardoise). Voir docs/identite-cleanpeak.md §8.
import "./styles/identity.css";
import "./styles/app.css";
import { App } from "./app/App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
