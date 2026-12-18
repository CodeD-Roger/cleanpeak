// Module CMM 5 branché sur le moteur : accueil (`ModuleIntro`) → analyse (illustration, bouton Stop)
// → résultats (cartes, `Board`) → examen détaillé (liste). Les données sont réelles ; une erreur du
// moteur est affichée, jamais remplacée par une liste vide. Fonction absente du système : bouton
// désactivé, avec le motif.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useStore } from "../../app/store";
import { useChrome, type ChromeSpec } from "../../cmm5/chrome";
import { ModuleIntro } from "../../cmm5/ModuleIntro";
import { ScanButton } from "../../cmm5/ScanButton";
import { INTROS, type Cmm5Module } from "../../cmm5/modules";
import { JobCard, type Job } from "../../cmm5/job";
import { ScanHero, Swap, minScan } from "../../cmm5/Swap";
import type { HeroModule } from "../../components/HeroImage";
import { ApiError } from "../../bridge/api";
import { useI18n } from "../../i18n";
import { useReducedMotion } from "../../motion-engine";
import { Treated, type TreatedStore } from "./Board";
import "./live.css";

/** `data` pendant l'analyse : cartes déjà lues, affichées sous le bouton Stop (vidéo, 10 min 40 s). */
type Phase<T> = { s: "intro" } | { s: "scanning"; data?: T } | { s: "results"; data: T } | { s: "error"; error: unknown };

export interface DetailControl {
  /** Lance une action : carte d'exécution, bilan, puis retour aux cartes. */
  run: (job: Job) => void;
  /** Change de groupe sans quitter la feuille. */
  show: (key: string) => void;
}

export interface LiveModuleProps<T> {
  module: Cmm5Module;
  hero: HeroModule;
  /** Le système sait fournir ces données (`Capabilities`, calculé côté Rust). */
  available: boolean;
  scanTitle: string;
  /** Sous la phrase de l'accueil (choix du dossier). */
  intro?: ReactNode;
  /** Analyse réelle. `progress` : texte sous le titre ; `show` : résultats déjà connus, pendant que le
   *  reste continue. `null` : rien à montrer (choix annulé). */
  load: (progress: (text: string) => void, show: (data: T) => void) => Promise<T | null>;
  /** Interrompt l'analyse côté moteur, quand il sait le faire. */
  stop?: () => Promise<void>;
  /** Résultat qui demande une action : pastille jaune du rail (blanche sinon, comme le kit). */
  alert?: (data: T) => boolean;
  results: (data: T, review: (key: string) => void, update: (f: (data: T) => T) => void, run: (key: string, job: Job) => void) => ReactNode;
  /** Fonds de fenêtre des résultats et de l'écran plein cadre. */
  resultsBg?: ChromeSpec["bg"];
  sceneBg?: (key: string) => ChromeSpec["bg"];
  /** « Retour » d'un écran vers un autre au lieu des résultats. */
  parent?: Record<string, string>;
  /** Écran plein cadre ouvert depuis les résultats (`null` : examen en feuille, `detail`). */
  scene?: (data: T, key: string, ctl: { back: () => void; show: (key: string) => void; update: (f: (data: T) => T) => void; setBusy: (on: boolean) => void; lock: (on: boolean) => void }) => ReactNode | null;
  /** Examen détaillé ouvert par « Examiner ». */
  detail?: (data: T, key: string, update: (f: (data: T) => T) => void, ctl: DetailControl) => ReactNode;
}

export function LiveModule<T>({ module, hero, available, scanTitle, intro, load, stop, alert, results, resultsBg = "results", sceneBg, parent, scene, detail }: LiveModuleProps<T>) {
  const { t } = useI18n();
  const { demo } = useStore();
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<Phase<T>>({ s: "intro" });
  const [progress, setProgress] = useState("");
  const [review, setReview] = useState<string | null>(null);
  /** Une opération longue tourne dans l'écran plein cadre (pastille de progression du rail). */
  const [inner, setInner] = useState(false);
  /** Action en cours dont il faut attendre le bilan : pas de retour. */
  const [locked, setLocked] = useState(false);
  const [job, setJob] = useState<{ job: Job; key: string; ended: boolean } | null>(null);
  /** Cartes traitées pendant cette analyse (« OK », vidéo 5 min 34 s). */
  const [treated, setTreated] = useState<ReadonlySet<string>>(new Set());
  const memo = useRef<TreatedStore["memo"]>(new Map());
  const treatedStore = useMemo<TreatedStore>(() => ({ done: treated, memo: memo.current }), [treated]);
  const run = useRef(0);
  const busy = useRef(false);
  const alive = useRef(true);
  const stopRef = useRef(stop);
  stopRef.current = stop;
  const spec = INTROS[module];

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // Vue quittée pendant l'analyse : on l'arrête côté moteur, sinon la suivante serait refusée
      // (« busy »). Différé : le double montage de StrictMode ne doit pas l'annuler.
      setTimeout(() => {
        if (!alive.current && busy.current) stopRef.current?.().catch((e: unknown) => console.error("arrêt", e));
      }, 0);
    };
  }, []);

  const start = async () => {
    const id = ++run.current;
    const shownFor = minScan(reduced);
    const t0 = performance.now();
    busy.current = true;
    setReview(null);
    setJob(null);
    setTreated(new Set());
    memo.current.clear();
    setProgress("");
    setPhase({ s: "scanning" });
    try {
      const data = await load(
        (text) => id === run.current && setProgress(text),
        (partial) => {
          // L'illustration garde sa durée minimale ; un résultat final arrivé entre-temps l'emporte.
          setTimeout(
            () => id === run.current && setPhase((p) => (p.s === "scanning" ? { s: "scanning", data: partial } : p)),
            Math.max(0, shownFor - (performance.now() - t0)),
          );
        },
      );
      const left = shownFor - (performance.now() - t0);
      if (data !== null && left > 0) await new Promise((r) => setTimeout(r, left));
      if (id === run.current) setPhase(data === null ? { s: "intro" } : { s: "results", data });
    } catch (error) {
      if (id === run.current) setPhase({ s: "error", error });
    } finally {
      if (id === run.current) busy.current = false;
    }
  };
  const onStop = () => {
    // Le moteur sait s'arrêter : il rend un résultat partiel, signalé comme tel. Sinon la lecture
    // (une seconde ou deux) se termine seule et son résultat est ignoré.
    if (!stop) return reset();
    const id = run.current;
    stop().catch((error: unknown) => {
      if (id !== run.current) return;
      run.current++;
      busy.current = false;
      setPhase({ s: "error", error });
    });
  };
  /** Une action de l'examen a changé les données : les cartes suivent. */
  const update = (f: (data: T) => T) => setPhase((p) => (p.s === "results" ? { ...p, data: f(p.data) } : p));
  const reset = () => {
    run.current++;
    busy.current = false;
    setReview(null);
    setJob(null);
    setPhase({ s: "intro" });
  };

  const { s } = phase;
  const partial = phase.s === "scanning" ? phase.data : undefined;
  const closeReview = () => {
    setReview((r) => (r && parent?.[r]) ?? null);
    setInner(false);
    setLocked(false);
  };
  const acting = s === "results" ? job : null;
  const full = s === "results" && review !== null && !acting ? (scene?.(phase.data, review, { back: closeReview, show: setReview, update, setBusy: setInner, lock: setLocked }) ?? null) : null;
  useChrome(
    s === "intro" || s === "error"
      ? { rail: false, bg: "intro" }
      : {
          rail: true,
          bg: s === "results" ? ((review !== null && !acting && sceneBg?.(review)) || resultsBg) : "results",
          sheet: s === "results" && review !== null && !full && !acting,
          title: spec ? t(spec.titleKey) : undefined,
          badge: s === "scanning" || inner || (acting && !acting.ended) ? "progress" : s === "results" && alert?.(phase.data) ? "attention" : "ready",
          back:
            s === "scanning" || acting
              ? undefined
              : review
                ? locked ? undefined : { label: t("cm.back"), onClick: closeReview, icon: "chevron" }
                : { label: t("cm.startOver"), onClick: reset, icon: "chevron" },
        },
  );

  if (s === "intro" || s === "error") {
    const e = s === "error" ? phase.error : null;
    const message = e instanceof ApiError && e.code === "unsupported" ? t("common.unsupportedOs") : e instanceof Error ? e.message : String(e);
    return (
      <Swap id={s} level={0}>
      <ModuleIntro
        module={module}
        demo={demo ? t("app.demo") : null}
        title={e ? t("cm.sc.errorTitle") : undefined}
        subtitle={e ? message : undefined}
        extra={intro}
        button={{
          label: t("cm.btn.scan"),
          onClick: () => void start(),
          disabled: !available,
          reason: available ? undefined : t("common.unsupportedOs"),
        }}
      />
      </Swap>
    );
  }
  const sheet = s === "results" && review !== null && !!detail && !full && !acting;
  return (
    <Treated.Provider value={treatedStore}>
    <Swap id={s === "scanning" ? (partial === undefined ? "scanning" : "results") : acting ? "exec" : sheet ? "review" : full ? `plein-${review}` : "results"} level={(s === "scanning" && partial === undefined) || acting ? 1 : sheet ? 3 : 2}>
    <div className="lv">
      {demo && (
        <p className="cm-demo" role="status">
          {t("app.demo")}
        </p>
      )}
      {partial !== undefined ? (
        <div className="lv-live" aria-busy="true">
          <div inert>{results(partial, setReview, update, () => {})}</div>
          <p role="status">{progress || scanTitle}</p>
          <ScanButton module={module} label={t("cm.btn.stop")} onClick={onStop} progress={null} />
        </div>
      ) : s === "scanning" ? (
        <section className="lv-stage" aria-busy="true">
          <h1 className="lb-title mv">{scanTitle}</h1>
          <p className="lv-progress mv">{progress}</p>
          <ScanHero module={hero} className="lv-hero mv-hero" />
          <ScanButton module={module} label={t("cm.btn.stop")} onClick={onStop} progress={null} />
        </section>
      ) : acting ? (
        <JobCard
          hero={hero}
          job={acting.job}
          onEnd={(ok) => {
            setJob((j) => j && { ...j, ended: true });
            if (ok) setTreated((d) => new Set(d).add(acting.key));
          }}
          onClose={(next) => {
            setJob(null);
            setReview(next ?? null);
          }}
        />
      ) : full ? (
        full
      ) : review !== null && detail ? (
        s === "results" && detail(phase.data, review, update, { show: setReview, run: (j) => setJob({ job: j, key: review, ended: false }) })
      ) : (
        s === "results" && results(phase.data, setReview, update, (key, j) => setJob({ job: j, key, ended: false }))
      )}
    </div>
    </Swap>
    </Treated.Provider>
  );
}
