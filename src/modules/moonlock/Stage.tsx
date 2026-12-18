// Écrans plein cadre « Protection du système » (olive, parapluie) et « Coach sécurité » (indigo, feuilles),
// d'après la démonstration de 10 min : accueil, vérification, puis « N réglages ont besoin de votre
// attention ». La vérification est une lecture réelle de Windows ; rien n'est modifié.

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { api } from "../../bridge/api";
import type { HardeningSetting } from "../../bridge/types";
import { ScanButton } from "../../cmm5/ScanButton";
import { Swap, minScan } from "../../cmm5/Swap";
import { useI18n } from "../../i18n";
import { useReducedMotion } from "../../motion-engine";
import { LeavesHero, UmbrellaHero } from "./art";
import { reviewable } from "./Guide";

const late = { "--mv-i": 1 } as CSSProperties;

export function SystemStage({ list, onChecked, review, setBusy }: { list: HardeningSetting[] | null; onChecked: (l: HardeningSetting[]) => void; review: () => void; setBusy: (on: boolean) => void }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const [state, setState] = useState<"idle" | "checking" | "done">(list ? "done" : "idle");
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const start = async () => {
    setError(null);
    setState("checking");
    setBusy(true);
    try {
      const [l] = await Promise.all([api.hardeningCheck(), new Promise((r) => setTimeout(r, minScan(reduced)))]);
      onChecked(l);
      if (alive.current) setState("done");
    } catch (e) {
      if (alive.current) {
        setError(e instanceof Error ? e.message : String(e));
        setState("idle");
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  if (state === "checking")
    return (
      <Swap id="checking" level={1}>
        <section className="ml-scan ml-olive" aria-busy="true">
          <div className="ml-hero" data-morph>
            <div className="sw-rock">
              <UmbrellaHero />
            </div>
          </div>
          <h1 className="mv">{t("ms.checking")}</h1>
          <p className="mv" style={late}>
            {t("ms.checkingText")}
          </p>
        </section>
      </Swap>
    );
  if (state === "done" && list) {
    const l = reviewable(list);
    const bad = l.filter((s) => s.state === "attention").length;
    const unknown = l.filter((s) => s.state === "unknown").length;
    return (
      <Swap id="done" level={2}>
        <section className="ml-scan ml-olive">
          <div className="ml-hero ml-hero-sm mv">
            <UmbrellaHero />
          </div>
          <h1 className="mv ml-strong">{bad ? t(bad === 1 ? "ms.need.one" : "ms.need", { count: bad }) : t(unknown ? "ms.partial" : "ms.allGood")}</h1>
          <p className="mv" style={late}>
            {t(bad ? "ms.needText" : unknown ? "ms.partialText" : "ms.allGoodText", { count: unknown })}
          </p>
          <div className="ml-after mv" style={late}>
            <button type="button" className="lb-btn lb-btn-primary" onClick={review}>
              {t("cm.card.review")}
            </button>
            <button type="button" className="lb-btn" onClick={() => void start()}>
              {t("ms.again")}
            </button>
          </div>
        </section>
      </Swap>
    );
  }
  return (
    <Swap id="idle" level={0}>
      <section className="ml-scan ml-olive">
        <div className="ml-hero mv" data-morph>
          <UmbrellaHero />
        </div>
        <h1 className="mv">{t("ms.title")}</h1>
        <p className="mv" style={late}>
          {error ?? t("ms.text")}
        </p>
        <ScanButton module="cleanup" label={t("ms.run")} onClick={() => void start()} className="ml-btn-olive" />
      </section>
    </Swap>
  );
}

export function CoachStage({ open }: { open: () => void }) {
  const { t } = useI18n();
  return (
    <section className="ml-scan ml-indigo">
      <div className="ml-hero mv">
        <LeavesHero />
      </div>
      <h1 className="mv">{t("mh.title")}</h1>
      <p className="mv" style={late}>
        {t("mh.text")}
      </p>
      <ScanButton module="spacelens" label={t("mh.show")} onClick={open} className="ml-btn-indigo" />
    </section>
  );
}
