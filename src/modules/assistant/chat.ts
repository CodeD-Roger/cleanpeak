// Conversation de l'Assistant. Deux sources, toujours distinguées à l'écran (`source`) :
//   « ai »      : l'IA branchée par l'utilisateur (moteur de ce PC, agent, service en ligne avec sa clé) ;
//   « builtin » : explications écrites dans l'application, à partir des mêmes lectures réelles.
// L'application n'exécute rien de ce que dit une IA : une réponse propose au plus des boutons vers un module de la liste fermée `LINKS`.

import { useSyncExternalStore } from "react";
import { api } from "../../bridge/api";
import type { AiProvider, AiSource, AiStatus } from "../../bridge/types";
import type { Route } from "../../app/store";

/** Modules vers lesquels une réponse peut proposer un bouton. */
export const LINKS = ["home", "cleanup", "security", "startup", "apps", "storage", "spacelens", "recovery", "monitor"] as const satisfies readonly Route[];
export type Link = (typeof LINKS)[number];

export interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  text: string;
  source: "ai" | "builtin";
  state: "waiting" | "streaming" | "done" | "stopped" | "error";
  links: Link[];
  /** Nom du modèle qui a répondu. */
  model?: string;
  /** Motif d'une réponse en erreur (`AiErrorCode`), pour dire quoi faire. */
  error?: string;
  /** La réponse a atteint la longueur maximale. */
  cut?: boolean;
}

export interface Choice {
  provider: AiProvider;
  model: string;
}

export interface ChatState {
  messages: ChatMessage[];
  /** `null` : pas encore lu. */
  status: AiStatus | null;
  statusError: unknown;
  checking: boolean;
  /** Modèle utilisé ; `null` : aucune IA prête. */
  choice: Choice | null;
  /** Une réponse est en cours d'écriture. */
  busy: boolean;
  /** Installation, démarrage ou téléchargement en cours. */
  setup: { step: "install" | "start" | "pull"; done: number; total: number } | null;
  setupError: unknown;
}

/** Ce que l'application sait, au moment de la question (voir `facts.ts`). */
export interface Brief {
  system: string;
  /** Réponse intégrée pour ce sujet ; `null` : une IA est nécessaire. */
  builtin: { text: string; links: Link[] } | null;
}

const KEY = "cleanpeak.ai.choice";
/** Échanges récents renvoyés au modèle : au-delà, un petit modèle perd le fil. */
const MEMORY = 8;
export const MAX_QUESTION = 2000;

/** Retire les repères `[[module]]` du texte et en fait des boutons ; un repère inconnu disparaît. */
export function splitLinks(raw: string): { text: string; links: Link[] } {
  const links: Link[] = [];
  const text = raw
    .replace(/\[\[\s*([a-z]*)\s*\]\]/gi, (_, name: string) => {
      const l = LINKS.find((x) => x === name.toLowerCase());
      if (l && !links.includes(l)) links.push(l);
      return "";
    })
    // Repère encore en cours d'écriture.
    .replace(/\[\[?[a-z\s]*\]?$/i, "")
    .replace(/[ \t]+\n/g, "\n")
    .trimEnd();
  return { text, links: links.slice(0, 3) };
}

export class Chat {
  private state: ChatState = { messages: [], status: null, statusError: null, checking: false, choice: null, busy: false, setup: null, setupError: null };
  private listeners = new Set<() => void>();
  private next = 1;
  private run = 0;
  /** « Annuler » pendant la préparation : l'étape en cours se termine, les suivantes ne partent pas. */
  private halted = false;

  snapshot = () => this.state;
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  };
  private set(p: Partial<ChatState>) {
    this.state = { ...this.state, ...p };
    this.listeners.forEach((f) => f());
  }
  private patch(id: number, p: Partial<ChatMessage>) {
    this.set({ messages: this.state.messages.map((m) => (m.id === id ? { ...m, ...p } : m)) });
  }
  private add(m: Omit<ChatMessage, "id">): number {
    const id = this.next++;
    this.set({ messages: [...this.state.messages, { ...m, id }] });
    return id;
  }

  /** Cherche les IA de ce PC et celles dont la clé est enregistrée. Le modèle choisi n'est jamais remplacé en
   *  silence par un autre : il pourrait être en ligne, ou payant. */
  async check(): Promise<void> {
    if (this.state.checking) return;
    this.set({ checking: true, statusError: null });
    try {
      const status = await api.aiStatus();
      const all = choicesOf(status);
      const wanted = this.state.choice ?? savedChoice();
      const choice = all.find((c) => c.provider === wanted?.provider && c.model === wanted.model) ?? (wanted ? null : (all[0] ?? null));
      this.set({ status, choice });
    } catch (e) {
      this.set({ statusError: e, choice: null });
    } finally {
      this.set({ checking: false });
    }
  }
  choose(choice: Choice) {
    this.set({ choice });
    try {
      localStorage.setItem(KEY, JSON.stringify(choice));
    } catch (e) {
      console.warn("préférence non enregistrée", e);
    }
  }

  /** Essaie la clé, puis la garde. Rejette avec un code `AiErrorCode` ; le premier modèle est choisi. */
  async connect(provider: AiProvider, key: string, url: string | null): Promise<AiSource> {
    const s = await api.aiConnect(provider, key, url);
    const status = this.state.status;
    if (status) this.set({ status: { ...status, sources: status.sources.map((x) => (x.id === provider ? s : x)) } });
    if (s.models[0]) this.choose({ provider, model: s.models[0].id });
    return s;
  }
  async forget(provider: AiProvider): Promise<void> {
    await api.aiForget(provider);
    if (this.state.choice?.provider === provider) {
      this.set({ choice: null });
      dropChoice();
    }
    await this.check();
  }

  /** IA locale en un clic, sur demande seulement. Installe Ollama (winget), le démarre s'il dort, télécharge le modèle conseillé : ce qui manque seulement. */
  async prepare(): Promise<void> {
    if (this.state.setup) return;
    this.halted = false;
    const step = (s: "install" | "start" | "pull") => {
      if (this.halted) throw Object.assign(new Error("arrêté"), { code: "cancelled" });
      this.set({ setup: { step: s, done: 0, total: 0 } });
    };
    const ollama = () => this.state.status?.sources.find((s) => s.id === "ollama" && s.state === "ready");
    this.set({ setupError: null });
    let off: (() => void) | undefined;
    try {
      await this.check();
      if (this.state.statusError) throw this.state.statusError;
      if (!ollama()) {
        if (!this.state.status?.ollama_installed) {
          step("install");
          await api.aiInstall();
        }
        step("start");
        await api.aiStart();
        await this.check();
      }
      const model = this.state.status?.suggested;
      if (model && !ollama()?.models.length) {
        step("pull");
        off = await api.onAiPull((p) => this.state.setup?.step === "pull" && this.set({ setup: { step: "pull", ...p } }));
        await api.aiPull(model.id);
        await this.check();
        this.choose({ provider: "ollama", model: model.id });
      }
    } catch (e) {
      if ((e as { code?: string }).code !== "cancelled") this.set({ setupError: e });
    } finally {
      off?.();
      this.set({ setup: null });
    }
  }

  /** Pose une question. `brief` est calculé par l'appelant avec les lectures du moment. */
  async ask(question: string, brief: Brief): Promise<void> {
    const text = question.trim().slice(0, MAX_QUESTION);
    const { choice, busy } = this.state;
    if (!text || busy || (!choice && !brief.builtin)) return;
    const history = this.state.messages.filter((m) => m.text && m.state !== "error").slice(-MEMORY).map((m) => ({ role: m.role, content: m.text }));
    this.add({ role: "user", text, source: "builtin", state: "done", links: [] });
    if (!choice) {
      this.add({ role: "assistant", text: brief.builtin!.text, links: brief.builtin!.links, source: "builtin", state: "done" });
      return;
    }
    const run = ++this.run;
    const id = this.add({ role: "assistant", text: "", source: "ai", state: "waiting", links: [], model: choice.model });
    this.set({ busy: true });
    let raw = "";
    let off: (() => void) | undefined;
    try {
      off = await api.onAiToken((p) => {
        if (p.run !== run || this.run !== run) return;
        raw += p.text;
        this.patch(id, { ...splitLinks(raw), state: "streaming" });
      });
      const end = await api.aiChat({ run, provider: choice.provider, model: choice.model, messages: [{ role: "system", content: brief.system }, ...history, { role: "user", content: text }] });
      if (this.run !== run) return;
      const { text: said, links } = splitLinks(end.text);
      this.patch(id, { text: said, links: links.length ? links : (brief.builtin?.links ?? []), state: end.stopped ? "stopped" : said ? "done" : "error", cut: end.cut });
    } catch (e) {
      console.error("ai_chat", e);
      if (this.run === run) this.patch(id, { state: "error", error: (e as { code?: string }).code ?? "ai_failed" });
    } finally {
      off?.();
      if (this.run === run) this.set({ busy: false });
    }
  }
  /** Arrête la réponse ou la préparation en cours. */
  stop = () => {
    this.halted = true;
    api.aiCancel().catch((e: unknown) => console.error("ai_cancel", e));
  };
  /** Nouvelle conversation. */
  clear() {
    if (this.state.busy) this.stop();
    this.run++;
    this.set({ messages: [], busy: false });
  }
}

/** Modèles utilisables maintenant. Ceux de ce PC d'abord : c'est le choix par défaut. */
export const choicesOf = (s: AiStatus): Choice[] => s.sources.flatMap((x) => (x.state === "ready" ? x.models.map((m) => ({ provider: x.id, model: m.id })) : []));

function dropChoice() {
  try {
    localStorage.removeItem(KEY);
  } catch (e) {
    console.warn("préférence non effacée", e);
  }
}
function savedChoice(): Choice | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Choice> | null;
    return v && typeof v.model === "string" && typeof v.provider === "string" ? { provider: v.provider, model: v.model } : null;
  } catch (e) {
    console.warn("préférence illisible", e);
    return null;
  }
}

export function useChat(chat: Chat) {
  return useSyncExternalStore(chat.subscribe, chat.snapshot);
}
