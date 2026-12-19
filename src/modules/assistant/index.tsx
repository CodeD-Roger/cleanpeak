import { useEffect, useRef } from "react";
import { useReadings } from "../../app/useReadings";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { checksOf } from "./health";
import { useChat, type Link } from "./chat";
import { briefOf, type Topic } from "./facts";
import { ChatPanel } from "./ChatPanel";
import { HealthCard } from "./HealthCard";
import "./assistant.css";

type Subject = Topic | "tray" | null;
export type Ask = (question: string, topic: Subject, explanation?: string) => void;

export function AssistantView({ request }: { request?: { topic: Link } }) {
  const { analyses, scan } = useStore();
  const { chat } = analyses;
  const state = useChat(chat);
  const { readings, errors } = useReadings(true, state.busy);
  const { locale, t } = useI18n();
  const handled = useRef<typeof request>(undefined);
  // Conserver le sujet pour reconstruire les faits à jour lors d’un nouvel essai.
  const subjects = useRef(new Map<number, Parameters<Ask>>());
  const ask: Ask = (question, topic, explanation) => {
    const brief = briefOf(topic === "tray" ? null : topic, { analyses, scan: scan.report, readings, locale });
    if (topic === "tray") {
      const text = t("tray.hint");
      brief.system += "\n" + text;
      brief.builtin = { text, links: [] };
    }
    if (topic === "security" && readings?.security && !analyses.protection.data && brief.builtin) {
      const check = checksOf(readings).find(c => c.id === "protection");
      if (check) brief.builtin.text = t("as.check.protection") + " · " + t(`as.state.${check.state}`) + "\n\n" + brief.builtin.text;
    }
    if (explanation && brief.builtin) {
      brief.builtin.text = explanation + "\n\n" + brief.builtin.text;
      brief.system += "\n" + explanation;
    }
    void chat.ask(question, brief);
    const reply = chat.snapshot().messages.at(-1);
    if (reply) subjects.current.set(reply.id, [question, topic, explanation]);
  };

  useEffect(() => { void chat.check(); }, [chat]);
  useEffect(() => {
    if (!state.messages.length) subjects.current.clear();
  }, [state.messages.length]);
  useEffect(() => {
    // Relire le contrôleur après l'effet de détection, y compris au second passage de StrictMode.
    const current = chat.snapshot();
    if (!request || handled.current === request || !readings || current.checking || current.busy || current.setup) return;
    handled.current = request;
    ask(t("ai.results"), request.topic);
  });

  return (
    <section className="as mv-solo" aria-label={t("as.title")}>
      <ChatPanel state={state} readings={readings} ask={ask} retry={id => {
        const previous = subjects.current.get(id);
        if (previous) ask(...previous);
      }} />
      <HealthCard readings={readings} errors={errors} />
    </section>
  );
}
