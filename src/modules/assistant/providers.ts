import type { AiErrorCode, AiProvider, AiSource } from "../../bridge/types";
import type { T } from "../../i18n";

const names: Record<AiProvider, string> = {
  ollama: "Ollama", lmstudio: "LM Studio", hermes: "Hermes", openclaw: "OpenClaw",
  anthropic: "Claude", openai: "OpenAI", gemini: "Gemini", mistral: "Mistral", openrouter: "OpenRouter", custom: "",
};

export function service(source: AiSource, t: T) {
  return names[source.id] || source.url || t("ai.custom");
}

export function privacy(source: AiSource | undefined, t: T) {
  if (!source) return t("ai.offline");
  return t(`ai.privacy.${source.kind}`, { name: service(source, t) });
}

// Ne jamais afficher une exception brute du fournisseur. Elle peut reprendre la requête.
const errors = {
  ai_key: "ai.keyError", ai_quota: "ai.quota", ai_missing: "ai.missing", ai_address: "ai.address",
  ai_unreachable: "ai.unreachable", ai_refused: "ai.refused", ai_failed: "ai.error",
} satisfies Record<AiErrorCode, string>;

export function aiError(error: unknown, t: T) {
  const code = typeof error === "string" ? error : (error as { code?: string } | null)?.code;
  return t(code && Object.hasOwn(errors, code) ? errors[code as AiErrorCode] : errors.ai_failed);
}
