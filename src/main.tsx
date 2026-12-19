import { StrictMode, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import "./styles/app.css";
import { isTauri } from "./bridge/api";
import { renameOldKeys } from "./app/oldNames";

// Même page pour deux fenêtres : l'application, et le menu près de l'horloge (`#menu` en développement).
async function view(): Promise<ReactElement> {
  const menu = isTauri()
    ? (await import("@tauri-apps/api/window")).getCurrentWindow().label === "menu"
    : import.meta.env.DEV && location.hash === "#menu";
  if (menu) {
    const { MenuPopup } = await import("./modules/menu/MenuPopup");
    return <MenuPopup />;
  }
  const { App } = await import("./app/App");
  return <App />;
}

try {
  renameOldKeys();
} catch (e) {
  // Préférences d'origine au pire : l'application démarre quand même.
  console.error("anciennes préférences non reprises", e);
}

const root = document.getElementById("root")!;
view().then(
  (v) => createRoot(root).render(<StrictMode>{v}</StrictMode>),
  (e: unknown) => {
    console.error("démarrage", e);
    root.textContent = String(e);
  },
);
