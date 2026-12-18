// Tableau de bord Protection, d'après « Home » de Moonlock : grande carte d'état (halo, portable,
// recommandations) et colonne de faits. Chaque ligne vient d'une lecture réelle de ce PC ; pas de VPN,
// d'inspecteur réseau ni de planificateur : rien ne les fournit ici.

import { useState, type CSSProperties, type ReactNode } from "react";
import { BrickWall, Database, History, Zap } from "lucide-react";
import { api } from "../../bridge/api";
import type { ClamStatus, SystemPanel } from "../../bridge/types";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { formatDay } from "../../lib/format";
import { activeAntivirus, defenderPaused } from "../live/facts";
import { LaptopArt } from "./art";
import { adviceFor, protectionLevel, scanChoices, type ProtectionData } from "./facts";
import { readPledges, reviewable } from "./Guide";
import { HABITS } from "./guides";
import { useClam } from "./useClam";

export function Dashboard({
  data,
  review,
  onClam,
}: {
  data: ProtectionData;
  review: (key: string) => void;
  onClam: (s: ClamStatus) => void;
}) {
  const { t, locale } = useI18n();
  const { info, demo, go } = useStore();
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const clam = useClam(data.clam, onClam);
  const s = data.security;
  const level = protectionLevel(data);
  const panels = info.capabilities.panels && !demo;
  const open = (p: SystemPanel) => {
    setError(null);
    api.openPanel(p).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };
  const days = (n: number | null | undefined) => (n == null ? t("common.unknown") : n === 0 ? t("ml.today") : t("common.daysAgo", { count: n }));
  const advice = adviceFor(data).filter((a) => !closed.has(a.id));
  const realtime = !s ? null : defenderPaused(s) ? false : activeAntivirus(s).length > 0 ? true : s.antivirus.length ? false : (s.defender?.realtime_enabled ?? null);
  const fwOn = s?.firewall.filter((f) => f.enabled === true).length ?? 0;

  // « Protection du système » puis « Coach sécurité », comme l'accueil de Moonlock.
  const bad = data.hardening ? reviewable(data.hardening.list).filter((x) => x.state === "attention").length : 0;
  const kept = readPledges().length;
  const tips = [
    ...(s && (!data.hardening || bad > 0)
      ? [
          bad > 0
            ? { id: "system", title: t(bad === 1 ? "ms.tip.need.one" : "ms.tip.need", { count: bad }), text: t("ms.tip.needText"), button: t("cm.card.review"), to: "systemList" }
            : { id: "system", title: t("ms.tip"), text: t("ms.tip.text"), button: t("ms.tip.open"), to: "system" },
        ]
      : []),
    ...(kept < HABITS.fr.length ? [{ id: "coach", title: t("mh.tip"), text: t("mh.tip.text"), button: t("mh.tip.open"), to: "coach" }] : []),
  ].filter((x) => !closed.has(x.id));

  const act = (id: string): { label: string; run: () => void; off?: boolean } | null => {
    switch (id) {
      case "scan":
        return { label: t("cm.btn.scan"), run: () => review("scanner") };
      case "clamInstall":
        return { label: t("ml.clam.install"), run: () => void clam.run("install"), off: demo || !!clam.busy };
      case "clamBase":
        return { label: t("ml.clam.update"), run: () => void clam.run("update"), off: demo || !!clam.busy };
      case "clamCommand":
        return null;
      default:
        return { label: t("cm.card.review"), run: () => open("windows_security"), off: !panels };
    }
  };

  return (
    <section className={`ml-dash ml-l-${level}`} aria-labelledby="ml-title">
      <div className="ml-main mv">
        <LaptopArt />
        <header>
          <h1 id="ml-title">{t(`ml.level.${level}`)}</h1>
          <p>{t(`ml.level.${level}.text`)}</p>
          <button type="button" className="lb-btn lb-btn-primary" onClick={() => review("scanner")}>
            {t("ml.scan.title")}
          </button>
        </header>
        <h2>{t("ml.advice")}</h2>
        <ul role="list" className="ml-advice">
          {advice.map((a) => {
            const b = act(a.id);
            const mine = a.id === "clamInstall" || a.id === "clamBase";
            return (
              <li key={a.id} className="ml-tip" data-zoom>
                <b>{t(`ml.a.${a.id}`, a.id === "sig" ? { days: a.days } : undefined)}</b>
                <p>
                  {t(`ml.a.${a.id}.text`)}
                  {a.id === "clamCommand" && <code>{data.clam?.install_command}</code>}
                </p>
                {mine && clam.busy && (
                  <p className="ml-work" role="status">
                    <i aria-hidden="true" />
                    {t(clam.busy === "update" ? "ml.clam.updating" : `ml.clam.${clam.progress?.current === "verify" || clam.progress?.current === "extract" ? clam.progress.current : "download"}`)}
                  </p>
                )}
                {mine && clam.error && (
                  <p className="ml-warn" role="alert">
                    {clam.error}
                  </p>
                )}
                <footer>
                  {mine && clam.busy ? (
                    <button type="button" className="ml-flat" onClick={clam.stop}>
                      {t("cm.btn.stop")}
                    </button>
                  ) : (
                    <button type="button" className="ml-flat" onClick={() => setClosed((c) => new Set(c).add(a.id))}>
                      {t("ml.close")}
                    </button>
                  )}
                  {b && (
                    <button type="button" className="lb-btn" disabled={b.off} onClick={b.run}>
                      {b.label}
                    </button>
                  )}
                </footer>
              </li>
            );
          })}
          {tips.map((x) => (
            <li key={x.id} className="ml-tip" data-zoom>
              <b>{x.title}</b>
              <p>{x.text}</p>
              <footer>
                <button type="button" className="ml-flat" onClick={() => setClosed((c) => new Set(c).add(x.id))}>
                  {t("ml.close")}
                </button>
                <button type="button" className="lb-btn" onClick={() => review(x.to)}>
                  {x.button}
                </button>
              </footer>
            </li>
          ))}
          {advice.length + tips.length === 0 && <li className="ml-tip ml-none">{t("ml.noAdvice")}</li>}
        </ul>
        {!advice.some((a) => a.id === "clamInstall" || a.id === "clamBase") && (clam.busy || clam.error) && (
          <p className={`ml-note ${clam.error ? "ml-warn" : "ml-work"}`} role={clam.error ? "alert" : "status"}>
            {clam.error ?? (
              <>
                <i aria-hidden="true" />
                {t("ml.clam.updating")}
                <button type="button" className="ml-flat" onClick={clam.stop}>
                  {t("cm.btn.stop")}
                </button>
              </>
            )}
          </p>
        )}
        {(error || data.clamError || (s && s.errors.length > 0)) && (
          <p className="ml-warn ml-note" role="alert">
            {error ?? (data.clamError ? `ClamAV : ${data.clamError}` : t("cm.live.pr.partial", { count: s!.errors.length }))}
          </p>
        )}
      </div>
      <div className="ml-side mv" style={{ "--mv-i": 1 } as CSSProperties}>
        <Fact icon={<Zap aria-hidden />} title={t("ml.rt")} text={t("ml.rt.text")}
          state={{ label: realtime === true ? t("ml.on") : realtime === false ? t("ml.off") : t("common.unknown"), tone: realtime === true ? "ok" : realtime === false ? "bad" : "" }}
          action={{ label: t("ml.options"), run: () => open("windows_security"), off: !panels }} />
        <Fact icon={<Database aria-hidden />} title={t("ml.base")}
          rows={[
            ...(s?.defender ? [["Microsoft Defender", days(s.defender.signature_age_days)] as [string, string]] : []),
            ["ClamAV", !data.clam?.installed ? t("ml.notInstalled") : data.clam.database_at ? formatDay(data.clam.database_at, locale) : t("ml.noBase")],
          ]}
          text={t("ml.base.text")}
          action={data.clam?.installed ? { label: clam.busy ? t("ml.clam.updating") : t("ml.check"), run: () => void clam.run("update"), off: demo || !!clam.busy } : { label: t("cm.live.open"), run: () => open("windows_security"), off: !panels }} />
        <Fact icon={<History aria-hidden />} title={t("ml.history")}
          rows={s?.defender ? [[t("ml.lastQuick"), days(s.defender.quick_scan_age_days)]] : []}
          text={scanChoices(data).length ? undefined : t("ml.scan.none")}
          action={{ label: t("menu.quarantine"), run: () => go("recovery") }} />
        {s && (
          <Fact icon={<BrickWall aria-hidden />} title={t("ml.fw")}
            rows={s.firewall.map((f) => [t(`security.profile.${f.name}`) === `security.profile.${f.name}` ? f.name : t(`security.profile.${f.name}`), f.enabled === true ? t("ml.onM") : f.enabled === false ? t("ml.offM") : t("common.unknown")])}
            state={s.firewall.length ? undefined : { label: t("common.unknown"), tone: fwOn ? "ok" : "" }}
            action={{ label: t("cm.card.review"), run: () => review("all") }} />
        )}
      </div>
    </section>
  );
}

function Fact({ icon, title, text, rows, state, action }: {
  icon: ReactNode;
  title: string;
  text?: string;
  rows?: [string, string][];
  state?: { label: string; tone: string };
  action: { label: string; run: () => void; off?: boolean };
}) {
  return (
    <article className="ml-card">
      <h3>
        {icon}
        {title}
      </h3>
      {rows && rows.length > 0 && (
        <dl>
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {text && <p>{text}</p>}
      <footer>
        <span className={`ml-state ${state?.tone ?? ""}`}>{state?.label}</span>
        <button type="button" className="ml-link" disabled={action.off} onClick={action.run} aria-label={`${action.label} : ${title}`}>
          {action.label}
        </button>
      </footer>
    </article>
  );
}
