import { RefreshCw, Sparkles } from "lucide-react";
import { useState } from "react";
import { useStore } from "../../app/store";
import { Dialog, ErrorNote } from "../../components/ui";
import { useI18n } from "../../i18n";
import { formatBytes } from "../../lib/format";
import type { ChatState } from "./chat";

export function AiSetup({ state }: { state: ChatState }) {
  const { demo, analyses: { chat } } = useStore();
  const { status, checking, setup, setupError, statusError } = state;
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  if (setup) {
    const { step, done, total } = setup;
    return <div className="ai-setup">
      <span>{t(`ai.${step}`)} {total > 0 && Math.floor(done / total * 100) + "%"}</span>
      <progress aria-label={t(`ai.${step}`)} value={total > 0 ? done : undefined} max={total || 1} />
      <button onClick={chat.stop}>{t("ai.cancel")}</button>
    </div>;
  }
  if (checking || (!status && !statusError)) return <div role="status">{t("ai.checking")}</div>;
  const model = status?.suggested;
  const possible = status?.can_setup && model && !statusError;
  return <>
    <div className="ai-setup">
      <span>{t(statusError ? "ai.failed" : !status?.can_setup ? "ai.manual" : !model ? "ai.memory" : "ai.invite")}</span>
      {possible && <button className="ai-primary" onClick={() => setOpen(true)}><Sparkles />{t("ai.enable")}</button>}
      <button title={t("ai.retry")} aria-label={t("ai.retry")} onClick={() => void chat.check()}><RefreshCw /></button>
    </div>
    {statusError || setupError ? <ErrorNote error={statusError || setupError} /> : null}
    {open && possible && <Dialog title={t("ai.enable")} onClose={() => setOpen(false)} actions={<>
      <button className="btn" onClick={() => setOpen(false)}>{t("ai.cancel")}</button>
      <button className="btn primary" disabled={demo} onClick={() => { setOpen(false); void chat.prepare(); }}>{t("ai.confirm")}</button>
    </>}>
      <p>{t(status.ollama_installed ? "ai.existing" : "ai.download", { model: model.id, size: formatBytes(model.bytes, locale) })}</p>
      {demo && <p>{t("app.demo")}</p>}
    </Dialog>}
  </>;
}

export function Model({ state }: { state: ChatState }) {
  const { analyses: { chat } } = useStore();
  const { t } = useI18n();
  const { status, choice } = state;
  const models = status?.engines.flatMap(e => e.models.map(m => ({ engine: e.id, model: m.id }))) ?? [];
  if (!choice || models.length < 2) return <span>{choice?.model ?? t("ai.builtin")}</span>;
  return <select aria-label={t("ai.model")} disabled={state.busy}
    value={models.findIndex(m => m.engine === choice.engine && m.model === choice.model)}
    onChange={e => chat.choose(models[Number(e.target.value)]!)}>
    {models.map((m, i) => <option value={i} key={i}>{m.model} · {m.engine === "ollama" ? "Ollama" : "LM Studio"}</option>)}
  </select>;
}
