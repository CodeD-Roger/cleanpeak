import { useEffect, useRef } from "react";
import { useReadings } from "../../app/useReadings";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { useChat, type Link } from "./chat";
import { briefOf, type Topic } from "./facts";
import { ChatPanel } from "./ChatPanel";
import { HealthCard } from "./HealthCard";
import "./assistant.css";

export type Ask = (question: string, topic: Topic | "tray" | null) => void;

export function AssistantView({ request }: { request?: { topic: Link } }) {
  const { analyses, scan } = useStore();
  const { chat } = analyses;
  const state = useChat(chat);
  const { readings, errors } = useReadings(true, state.busy);
  const { locale, t } = useI18n();
  const handled = useRef<typeof request>(undefined);
  const ask: Ask = (question, topic) => {
    const brief = briefOf(topic === "tray" ? null : topic, { analyses, scan: scan.report, readings, locale });
    if (topic === "tray") {
      const text = t("tray.hint");
      brief.system += "\n" + text;
      brief.builtin = { text, links: [] };
    }
    void chat.ask(question, brief);
  };

  useEffect(() => { void chat.check(); }, [chat]);
  useEffect(() => {
    // Relire le contrôleur après l'effet de détection, y compris au second passage de StrictMode.
    const current = chat.snapshot();
    if (!request || handled.current === request || !readings || current.checking || current.busy || current.setup) return;
    handled.current = request;
    ask(t("ai.results"), request.topic);
  });

  return (
    <section className="as" aria-label={t("as.title")}>
      <ChatPanel state={state} readings={readings} ask={ask} />
      <HealthCard readings={readings} errors={errors} />
    </section>
  );
}
