import { Bot, Cloud, Globe, Laptop, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useStore } from "../../app/store";
import type { AiKind, AiProvider, AiSource, AiStatus } from "../../bridge/types";
import { Dialog } from "../../components/ui";
import { useI18n } from "../../i18n";
import { formatBytes } from "../../lib/format";
import type { Choice } from "./chat";
import { Connect } from "./Connect";
import { aiError, service } from "./providers";
import "./choose.css";

const categories = { local: Laptop, agent: Bot, cloud: Cloud, custom: Globe };

function LocalInstall({ status, close }: { status: AiStatus; close: () => void }) {
  const { demo, analyses: { chat } } = useStore();
  const { t, locale } = useI18n();
  const [confirm, setConfirm] = useState(false);
  const model = status.suggested;
  if (!status.can_setup || !model) return <p>{t(!status.can_setup ? "ai.manual" : "ai.memory")}</p>;
  return <>
    <p>{t(status.ollama_installed ? "ai.existing" : "ai.download", { model: model.id, size: formatBytes(model.bytes, locale) })}</p>
    {confirm ? <div className="ai-actions">
      <button className="lb-btn" onClick={() => setConfirm(false)}>{t("ai.cancel")}</button>
      <button className="lb-btn lb-btn-primary" disabled={demo} onClick={() => { close(); void chat.prepare(); }}>{t("ai.confirm")}</button>
    </div> : <button className="lb-btn lb-btn-primary" onClick={() => setConfirm(true)}>{t("ai.enable")}</button>}
  </>;
}

function Models({ source, choice, close }: { source: AiSource; choice: Choice | null; close: () => void }) {
  const { analyses: { chat } } = useStore();
  const { t } = useI18n();
  const [model, setModel] = useState(choice?.provider === source.id ? choice.model : source.models[0]?.id);
  return <div className="ai-actions">
    <select aria-label={t("ai.model")} value={model} onChange={e => setModel(e.target.value)}>
      {source.models.map(m => <option key={m.id} value={m.id}>{m.label ?? m.id}</option>)}
    </select>
    <button className="lb-btn lb-btn-primary" disabled={!model} onClick={() => {
      chat.choose({ provider: source.id, model: model! });
      close();
    }}>{t("ai.use")}</button>
  </div>;
}

export function ChooseAI({ status, choice, close }: { status: AiStatus; choice: Choice | null; close: () => void }) {
  const { demo, analyses: { chat } } = useStore();
  const { t } = useI18n();
  const [id, setId] = useState<AiProvider>(choice?.provider ?? "ollama");
  const [pending, setPending] = useState(false);
  const source = status.sources.find(s => s.id === id)!;
  const kind = source.kind;
  const group = status.sources.filter(s => s.kind === kind);
  const local = kind === "local";
  const absent = source.state === "absent";
  const ready = source.state === "ready" && source.models.length > 0;
  return <Dialog title={t("ai.choose")} onClose={() => { if (!pending) close(); }} actions={<>
    <button className="lb-btn" disabled={pending} onClick={() => { close(); void chat.check(); }}><RefreshCw />{t("ai.search")}</button>
    <button className="lb-btn" disabled={pending} onClick={close}>{t("ai.close")}</button>
  </>}>
    <div className="ai-picker">
      <nav aria-label={t("ai.choose")}>
        {(Object.keys(categories) as AiKind[]).map(k => {
          const Icon = categories[k];
          return <button key={k} aria-pressed={kind === k} disabled={pending} onClick={() => {
            const sources = status.sources.filter(s => s.kind === k);
            setId((sources.find(s => s.state === "ready") ?? sources[0]!).id);
          }}><Icon />{t(`ai.${k}`)}</button>;
        })}
      </nav>
      <section key={id}>
        <p>{t(`ai.about.${kind}`)}</p>
        {group.length > 1 && <div className="ai-sources">{group.map(s =>
          <button key={s.id} disabled={pending} aria-pressed={s.id === id} onClick={() => setId(s.id)}>
            {service(s, t)}<small>{t(`ai.state.${s.state}${s.kind === "cloud" && s.state === "absent" ? ".cloud" : ""}`)}</small>
          </button>)}</div>}
        {source.state === "error" && <p role="alert">{aiError(source.error, t)}</p>}
        {ready && <Models source={source} choice={choice} close={close} />}
        {local && !group.some(s => s.state === "ready" && s.models.length) && <LocalInstall status={status} close={close} />}
        {kind === "agent" && absent && <p>{t(`ai.${id}`)}</p>}
        {!local && (!(kind === "agent" && absent) || source.saved) &&
          <Connect source={source} keeps={status.keeps_keys} pending={pending} setPending={setPending} />}
        {demo && <small>{t("app.demo")}</small>}
      </section>
    </div>
  </Dialog>;
}
