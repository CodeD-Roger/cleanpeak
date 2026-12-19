import { RefreshCw, SlidersHorizontal } from "lucide-react";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { DropUp } from "../../peak/DropUp";
import { choicesOf, type ChatState } from "./chat";
import { aiError, service } from "./providers";

type Props = { state: ChatState; open: () => void };

export function AiSetup({ state, open }: Props) {
  const { analyses: { chat } } = useStore();
  const { status, checking, setup, setupError, statusError } = state;
  const { t } = useI18n();
  if (setup) {
    const { step, done, total } = setup;
    return <div className="ai-setup">
      <span>{t(`ai.${step}`)} {total > 0 && Math.floor(done / total * 100) + "%"}</span>
      <progress aria-label={t(`ai.${step}`)} value={total > 0 ? done : undefined} max={total || 1} />
      <button className="lb-btn" onClick={chat.stop}>{t("ai.cancel")}</button>
    </div>;
  }
  if (checking || (!status && !statusError)) return <div role="status">{t("ai.checking")}</div>;
  const missing = status && choicesOf(status).length > 0;
  return <>
    <div className="ai-setup">
      <span>{t(statusError ? "ai.failed" : missing ? "ai.lost" : "ai.invite")}</span>
      {status && !statusError && <button className="lb-btn lb-btn-primary" onClick={open}>{t("ai.choose")}</button>}
      <button title={t("ai.retry")} aria-label={t("ai.retry")} onClick={() => void chat.check()}><RefreshCw /></button>
    </div>
    {setupError ? <p role="alert">{t("ai.setupFailed")} {aiError(setupError, t)}</p> : null}
  </>;
}

export function Model({ state, open }: Props) {
  const { analyses: { chat } } = useStore();
  const { t } = useI18n();
  const { status, choice } = state;
  const source = status?.sources.find(s => s.id === choice?.provider);
  if (!choice || !source || state.busy || state.setup) return <span>{choice?.model ?? t("ai.builtin")}</span>;
  return <DropUp label={t("ai.model")} value={choice.model} className="ai-model"
    items={source.models.map(m => ({ id: m.id, label: m.label ?? m.id, title: service(source, t) + " · " + m.id }))}
    onChange={model => chat.choose({ provider: source.id, model })}
    command={{ label: t("ai.choose"), icon: <SlidersHorizontal />, onClick: open }} />;
}
