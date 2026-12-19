import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StoreProvider } from "../../app/store";
import { api } from "../../bridge/api";
import type { AiErrorCode, AiSource } from "../../bridge/types";
import { translator } from "../../i18n";
import { ChooseAI } from "./ChooseAI";
import { aiError, privacy } from "./providers";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const t = translator("fr");

async function show(ready = false) {
  if (ready) localStorage.setItem("cleanpeak.demo.ai", "ready");
  const status = await api.aiStatus();
  render(<StoreProvider info={await api.appInfo()} demo={false}>
    <ChooseAI status={{ ...status, keeps_keys: false }} choice={null} close={vi.fn()} />
  </StoreProvider>);
  fireEvent.click(screen.getByText(t("ai.cloud")));
}

it("efface la clé avant la réponse et ne révèle aucun détail brut du service", async () => {
  await show();
  const secret = "secret-de-test";
  let reject!: (e: unknown) => void;
  const connect = vi.spyOn(api, "aiConnect").mockImplementation(() => new Promise<AiSource>((_, fail) => { reject = fail; }));
  const input = screen.getByLabelText(t("ai.key")) as HTMLInputElement;
  expect(input.type).toBe("password");
  expect(input.autocomplete).toBe("off");
  expect(screen.getByText(t("ai.temporary"))).toBeTruthy();
  fireEvent.change(input, { target: { value: secret } });
  fireEvent.click(screen.getByText(t("ai.connect")));
  expect(connect).toHaveBeenCalledWith("anthropic", secret, null);
  expect(input.value).toBe("");
  await act(async () => reject({ code: "ai_key", message: secret }));
  expect(screen.getByRole("alert").textContent).toBe(t("ai.keyError"));
  expect(document.body.innerHTML).not.toContain(secret);
  expect(JSON.stringify(localStorage)).not.toContain(secret);
});

it("n’oublie une clé qu’après confirmation", async () => {
  await show(true);
  const forget = vi.spyOn(api, "aiForget").mockResolvedValue(undefined);
  fireEvent.click(screen.getByText(t("ai.forget")));
  expect(forget).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(t("ai.cancel")));
  expect(forget).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(t("ai.forget")));
  fireEvent.click(screen.getByText(t("ai.forget")));
  await waitFor(() => expect(forget).toHaveBeenCalledExactlyOnceWith("anthropic"));
});

it("indique le destinataire selon le type de modèle", async () => {
  const { sources } = await api.aiStatus();
  const note = (kind: AiSource["kind"]) => privacy(sources.find(s => s.kind === kind), t);
  expect(note("local")).toContain("Tout reste sur ce PC");
  expect(note("agent")).toContain("peut agir");
  expect(note("cloud")).toContain("envoyée à Claude");
  expect(privacy({ ...sources[0]!, id: "custom", kind: "custom", url: "https://exemple.fr/v1" }, t)).toContain("exemple.fr");
});

it("distingue les sept erreurs en français et en anglais", () => {
  const codes: AiErrorCode[] = ["ai_key", "ai_quota", "ai_missing", "ai_address", "ai_unreachable", "ai_refused", "ai_failed"];
  for (const locale of ["fr", "en"] as const) {
    const messages = codes.map(code => aiError({ code }, translator(locale)));
    expect(new Set(messages).size).toBe(codes.length);
    expect(messages.every(m => !m.startsWith("ai."))).toBe(true);
  }
});

it("demande confirmation, affiche la progression du moteur puis permet d’annuler", async () => {
  const { AssistantView } = await import("./index");
  const install = vi.spyOn(api, "aiInstall").mockResolvedValue(undefined);
  vi.spyOn(api, "aiStart").mockResolvedValue(undefined);
  const cancel = vi.spyOn(api, "aiCancel").mockResolvedValue(undefined);
  let progress!: (p: { done: number; total: number }) => void;
  let finish!: () => void;
  vi.spyOn(api, "onAiPull").mockImplementation(async cb => { progress = cb; return () => {}; });
  vi.spyOn(api, "aiPull").mockImplementation(() => new Promise((_, reject) => {
    finish = () => reject({ code: "cancelled" });
  }));
  render(<StoreProvider info={await api.appInfo()} demo={false}><AssistantView /></StoreProvider>);
  fireEvent.click(await screen.findByText(t("ai.choose")));
  fireEvent.click(screen.getByText(t("ai.enable")));
  expect(install).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(t("ai.confirm")));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  expect(install).toHaveBeenCalledTimes(1);
  act(() => progress({ done: 35, total: 100 }));
  expect(screen.getByText(/35%/)).toBeTruthy();
  fireEvent.click(screen.getByText(t("ai.cancel")));
  expect(cancel).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  expect(screen.queryByRole("progressbar")).toBeNull();
});
