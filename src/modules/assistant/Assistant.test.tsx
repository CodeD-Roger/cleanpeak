import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { StoreProvider } from "../../app/store";
import { api } from "../../bridge/api";
import { AssistantView } from "./index";
import { Markdown } from "./Markdown";
import { Composer } from "./Conversation";
import { Recommendations } from "./Recommendations";
import type { Readings } from "./health";
import { MAX_QUESTION } from "./chat";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

it("rend le Markdown en texte sûr, y compris les liens et le HTML injecté", () => {
  const { container } = render(<Markdown text={"**Bon** *jour* et `code`\n\n- un\n- deux\n1. trois\n<img src=x onerror=alert(1)> [clic](javascript:alert(1))"} />);
  expect(container.querySelector("strong")?.textContent).toBe("Bon");
  expect(container.querySelector("em")?.textContent).toBe("jour");
  expect(container.querySelector("code")?.textContent).toBe("code");
  expect(container.querySelectorAll("ul li")).toHaveLength(2);
  expect(container.querySelector("ol li")?.textContent).toBe("trois");
  expect(container.querySelector("img, a, script")).toBeNull();
  expect(container.textContent).toContain("<img src=x");
});

it("garde les conseils ignorés, permet de les remettre et réarme un constat résolu", async () => {
  const info = await api.appInfo();
  const base: Readings = { history: await api.historyList(), snap: null, quarantine: null, security: undefined, startup: undefined };
  const view = (readings: Readings | null) => <StoreProvider info={info} demo>
    <Recommendations readings={readings} ask={vi.fn()} disabled={false} />
  </StoreProvider>;
  const first = render(view(base));
  fireEvent.click(screen.getByText("Ignorer"));
  first.unmount();
  const second = render(view(base));
  fireEvent.click(screen.getByText(/Remettre/));
  fireEvent.click(screen.getByText("Ignorer"));
  second.rerender(view(null));
  second.rerender(view(base));
  expect(screen.getByText(/Remettre/)).toBeTruthy();
  second.rerender(view({ ...base, history: { ...base.history!, entries: [{ kind: "scan", at: Date.now() / 1000 } as NonNullable<Readings["history"]>["entries"][number]] } }));
  second.rerender(view(base));
  expect(screen.getByText("Lancez un entretien")).toBeTruthy();
});

it("envoie avec Entrée, sauf pendant une composition ou avec Maj", async () => {
  const send = vi.fn();
  render(<StoreProvider info={await api.appInfo()} demo><Composer busy={false} send={send} /></StoreProvider>);
  const input = screen.getByRole("textbox") as HTMLTextAreaElement;
  expect(input.maxLength).toBe(MAX_QUESTION);
  fireEvent.change(input, { target: { value: "  Bonjour  " } });
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(send).toHaveBeenCalledExactlyOnceWith("Bonjour");
  expect(input.value).toBe("");
});

it("attend le modèle et les lectures et pose une seule question du module sous StrictMode", async () => {
  const info = await api.appInfo();
  const status = await api.aiStatus();
  const snapshot = await api.systemSnapshot();
  let resolveStatus!: () => void;
  let resolveSnap!: () => void;
  vi.spyOn(api, "aiStatus").mockImplementation(() => new Promise(resolve => { resolveStatus = () => resolve(status); }));
  vi.spyOn(api, "systemSnapshot").mockImplementation(() => new Promise(resolve => { resolveSnap = () => resolve(snapshot); }));
  render(<StrictMode><StoreProvider info={info} demo><AssistantView request={{ topic: "cleanup" }} /></StoreProvider></StrictMode>);
  await waitFor(() => expect(resolveSnap).toBeTypeOf("function"));
  const question = "Explique-moi ces résultats";
  expect(screen.queryByText(question)).toBeNull();
  await act(async () => resolveStatus());
  expect(screen.queryByText(question)).toBeNull();
  await act(async () => resolveSnap());
  expect(screen.getAllByText(question)).toHaveLength(1);
  expect(screen.getByText(/caches et des fichiers temporaires/, { selector: ".ai-reply p" })).toBeTruthy();
});

it("la demande du module attend la fin de la réponse sans l’interrompre", async () => {
  localStorage.setItem("cleanpeak.demo.ai", "ready");
  const info = await api.appInfo();
  let finish!: () => void;
  const ask = vi.spyOn(api, "aiChat").mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ text: "Première réponse", stopped: false, cut: false });
  })).mockResolvedValue({ text: "Deuxième réponse", stopped: false, cut: false });
  const cancel = vi.spyOn(api, "aiCancel");
  const request = { topic: "apps" } as const;
  const view = (fromModule: boolean) => <StrictMode><StoreProvider info={info} demo>
    <AssistantView request={fromModule ? request : undefined} />
  </StoreProvider></StrictMode>;
  const page = render(view(false));
  const field = await screen.findByRole("textbox");
  fireEvent.change(field, { target: { value: "Bonjour" } });
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
  page.rerender(view(true));
  expect(ask).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
  expect(ask.mock.calls[1][0].messages[0].content).toContain("Désinstallez");
  expect(cancel).not.toHaveBeenCalled();
});

it("propose un autre modèle quand le choix enregistré a disparu", async () => {
  localStorage.setItem("cleanpeak.demo.ai", "ready");
  localStorage.setItem("cleanpeak.ai.choice", JSON.stringify({ provider: "ollama", model: "ancien" }));
  render(<StoreProvider info={await api.appInfo()} demo><AssistantView /></StoreProvider>);
  expect(await screen.findByText(/Le modèle choisi est indisponible/)).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
});
