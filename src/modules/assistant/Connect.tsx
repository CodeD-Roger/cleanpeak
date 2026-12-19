import { useRef, useState } from "react";
import { useStore } from "../../app/store";
import type { AiSource } from "../../bridge/types";
import { useI18n } from "../../i18n";
import { aiError, service } from "./providers";

export function Connect({ source, keeps, pending, setPending }: {
  source: AiSource; keeps: boolean; pending: boolean; setPending: (busy: boolean) => void;
}) {
  const { demo, analyses: { chat } } = useStore();
  const { t } = useI18n();
  const [forget, setForget] = useState(false);
  const [error, setError] = useState("");
  const key = useRef<HTMLInputElement>(null);
  const url = useRef<HTMLInputElement>(null);
  const custom = source.kind === "custom";
  const name = service(source, t);
  async function submit() {
    if (pending || demo) return;
    setError("");
    setPending(true);
    try {
      if (forget) {
        await chat.forget(source.id);
        setForget(false);
      } else {
        const input = key.current!;
        const address = url.current?.value.trim() || null;
        const secret = input.value.trim();
        input.value = "";
        if (address) {
          const endpoint = new URL(address);
          if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
            setError(t("ai.address"));
            return;
          }
        }
        const request = chat.connect(source.id, secret, address);
        const result = await request;
        if (!result.models.length) setError(aiError(result.error ?? "ai_missing", t));
      }
    } catch (e) {
      setError(aiError(e, t));
    } finally {
      setPending(false);
    }
  }
  return <form className="ai-connect" autoComplete="off" onSubmit={e => { e.preventDefault(); void submit(); }}>
    {forget ? <p>{t("ai.confirmForget", { name })}</p> : <>
      {source.state === "needs_key" && <p>{t("ai.needsKey", { name })}</p>}
      {custom && <label>{t("ai.url")}<input type="url" required ref={url} autoComplete="off" defaultValue={source.url ?? ""} placeholder="https://…/v1" /></label>}
      {(source.state !== "ready" || custom) && <>
        <label>{t(custom ? "ai.optional" : "ai.key")}<input type="password" autoComplete="off" ref={key}
          required={!custom} disabled={pending || demo} /></label>
        <small>{t(keeps ? "ai.vault" : "ai.temporary")}</small>
      </>}
    </>}
    {error && <p role="alert">{error}</p>}
    <div className="ai-actions">
      {source.saved && <button type="button" className="lb-btn" disabled={pending}
        onClick={() => { setError(""); setForget(!forget); }}>{t(forget ? "ai.cancel" : "ai.forget")}</button>}
      {(forget || source.state !== "ready" || custom) && <button type="submit" className="lb-btn lb-btn-primary"
        disabled={pending || demo}>{t(pending ? "ai.pending" : forget ? "ai.forget" : "ai.connect")}</button>}
    </div>
  </form>;
}
