import { aiError } from "./providers";
import { ArrowUp, Check, Copy, Square } from "lucide-react";
import { memo, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { MAX_QUESTION, type ChatMessage, type Link } from "./chat";
import { Markdown } from "./Markdown";

const labels: Record<Link, string> = {
  home: "menu.peak.smartCare", cleanup: "menu.peak.junkCleanup", security: "menu.peak.protection",
  startup: "menu.peak.performance", apps: "menu.peak.applications", storage: "menu.peak.organize",
  spacelens: "menu.peak.spaceLens", monitor: "menu.monitor", recovery: "menu.quarantine",
};

export const Message = memo(function Message({ message: m, retry }: { message: ChatMessage; retry?: () => void }) {
  const { t } = useI18n();
  const { go } = useStore();
  const [copy, setCopy] = useState("");
  if (m.role === "user") return <p className="ai-user">{m.text}</p>;
  const writing = m.state === "streaming";
  async function copyText() {
    try {
      await navigator.clipboard.writeText(m.text);
      setCopy("ai.copied");
    } catch (e) {
      console.error("clipboard", e);
      setCopy("ai.copyError");
    }
  }
  return <article className="ai-reply">
    <strong>{m.source === "builtin" ? t("ai.builtin") : m.model}</strong>
    <div className={writing ? "ai-writing" : ""}><Markdown text={m.text} /></div>
    {m.state !== "done" && !writing && <p>{m.state === "error" ? aiError(m.error, t) : t(`ai.${m.state}`)}</p>}
    {m.cut && <p>{t("ai.cut")}</p>}
    {!writing && m.state !== "waiting" && <div className="ai-actions">
      {m.links.map(link => <button className="lb-btn" key={link} onClick={() => go(link)}>{t(labels[link])}</button>)}
      {retry && <button onClick={retry}>{t("ai.retry")}</button>}
      {m.text && <button onClick={copyText}>{copy === "ai.copied" ? <Check /> : <Copy />}{t(copy || "ai.copy")}</button>}
    </div>}
  </article>;
});

export function Composer({ busy, send }: { busy: boolean; send: (text: string) => void }) {
  const { t } = useI18n();
  const { analyses: { chat } } = useStore();
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = input.current!;
    field.style.height = "auto";
    field.style.height = field.scrollHeight + "px";
  }, [text]);
  function submit() {
    if (busy || !text.trim()) return;
    send(text.trim());
    setText("");
    input.current?.focus();
  }
  return <div className="ai-field">
    <textarea ref={input} rows={1} placeholder={t("ai.placeholder")} aria-label={t("ai.placeholder")}
      value={text} maxLength={MAX_QUESTION} onChange={e => setText(e.target.value)}
      onKeyDown={e => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          submit();
        }
      }} />
    {text.length >= MAX_QUESTION - 100 && <small>{text.length}/{MAX_QUESTION}</small>}
    {busy ? <button onClick={chat.stop}><Square fill="currentColor" />{t("ai.stop")}</button> :
      <button disabled={!text.trim()} onClick={submit} title={t("ai.send")} aria-label={t("ai.send")}><ArrowUp /></button>}
  </div>;
}
