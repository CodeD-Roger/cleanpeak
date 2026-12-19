import { ArrowDown, HeartPulse, LockKeyhole, MessageSquarePlus, ShieldCheck, Gauge, Brush, HardDrive, Sparkles } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import assistantIcon from "../../peak/assets/sidebar/assistant.svg";
import { ChooseAI } from "./ChooseAI";
import { aiError, privacy } from "./providers";
import { AiSetup, Model } from "./AiSetup";
import { Composer, Message } from "./Conversation";
import { Recommendations } from "./Recommendations";
import type { ChatState } from "./chat";
import type { Readings } from "./health";
import type { Ask } from "./index";

function Orb({ phase }: { phase?: string }) {
  return <span aria-hidden className="ai-orb" data-phase={phase}><i /><i /><i /><img src={assistantIcon} alt="" /></span>;
}

function Questions({ readings, ask, disabled }: { readings: Readings; ask: Ask; disabled: boolean }) {
  const { t } = useI18n();
  const { scan } = useStore();
  const choices = [
    ["health", HeartPulse],
    ...(scan.report ? [["cleanup", Brush] as const] : []),
    ...(readings.security ? [["security", ShieldCheck] as const] : []),
    ...(readings.startup ? [["startup", Gauge] as const] : []),
    ...(readings.quarantine?.operations.length ? [["recovery", HardDrive] as const] : []),
    ["home", Sparkles], ["cleanup", Brush],
  ] as const;
  return <div className="ai-questions">
    {choices.slice(0, 3).map(([topic, Icon]) => <button disabled={disabled} key={topic}
      onClick={() => ask(t(`ai.q.${topic}`), topic)}>
      <Icon /><span>{t(`ai.q.${topic}`)}</span>
    </button>)}
  </div>;
}

export function ChatPanel({ state, readings, ask, retry }: { state: ChatState; readings: Readings | null; ask: Ask; retry: (id: number) => void }) {
  const { demo, analyses: { chat } } = useStore();
  const { t } = useI18n();
  const { messages, busy, choice, checking, setup } = state;
  const [choosing, setChoosing] = useState(false);
  const source = state.status?.sources.find(s => s.id === choice?.provider);
  const last = messages.at(-1);
  const feed = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [away, setAway] = useState(false);
  function bottom() {
    follow.current = true;
    setAway(false);
    const el = feed.current!;
    el.scrollTop = el.scrollHeight;
  }
  useLayoutEffect(() => {
    const el = feed.current!;
    if (!last) { follow.current = true; setAway(false); el.scrollTop = 0; }
    else if (follow.current) bottom();
    if (!last || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (follow.current) bottom(); });
    observer.observe(el);
    return () => observer.disconnect();
  }, [last?.id]);
  useLayoutEffect(() => { if (last && follow.current) bottom(); }, [last]);
  const disabled = busy || checking || !!setup || !readings;
  const finished = last && !busy && last.role === "assistant";
  return <><div className="ai-panel mv">
    <header>
      {last && <Orb phase={last.state} />}
      <Model state={state} open={() => setChoosing(true)} />
      {last && <button disabled={busy} onClick={() => chat.clear()} title={t("ai.new")}><MessageSquarePlus />{t("ai.new")}</button>}
    </header>
    <div className="ai-body">
      <div className="ai-feed" tabIndex={0} role="region" aria-label={t("ai.chat")} ref={feed} onScroll={e => {
        const el = e.currentTarget;
        if (!el.clientHeight || !last) return;
        follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 24;
        setAway(!follow.current);
      }}>
        {!last && <div className="ai-welcome">
          <Orb />
          <h1>{t("ai.hello")}</h1>
          <p>{t("ai.intro")}</p>
          {readings && <Questions readings={readings} ask={ask} disabled={disabled} />}
        </div>}
        <Recommendations readings={readings} ask={ask} disabled={disabled} />
        {messages.map(m => <Message key={m.id} message={m}
          retry={m.state === "error" && choice && !disabled ? () => retry(m.id) : undefined} />)}
        {last && !choice && readings && <Questions readings={readings} ask={ask} disabled={disabled} />}
      </div>
      {away && <button className="ai-bottom" onClick={bottom} aria-label={t("ai.bottom")} title={t("ai.bottom")}><ArrowDown /></button>}
    </div>
    <div className="ai-sr" aria-live="polite" aria-atomic="true">{finished && (last.state === "done" ? last.text : last.state === "error" ? aiError(last.error, t) : t(`ai.${last.state}`))}</div>
    <footer>
      {choice && !setup && !checking ? <Composer busy={busy} send={text => ask(text, null)} /> : <AiSetup state={state} open={() => setChoosing(true)} />}
      <small><LockKeyhole />{privacy(source, t)}</small>
      {demo && <small>{t("app.demo")}</small>}
    </footer>
  </div>
  {choosing && state.status && <ChooseAI status={state.status} choice={choice} close={() => setChoosing(false)} />}
  </>;
}
