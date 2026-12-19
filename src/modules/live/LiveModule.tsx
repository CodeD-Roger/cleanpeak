import { useAnalysis, type Analysis } from "../../app/analyses";
// Module modèle branché sur le moteur : accueil (`ModuleIntro`) → analyse (illustration, bouton Stop)
// → résultats (cartes, `Board`) → examen détaillé (liste). Les données sont réelles ; une erreur du
// moteur est affichée, jamais remplacée par une liste vide. Fonction absente du système : bouton
// désactivé, avec le motif.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useStore } from "../../app/store";
import { useChrome, type ChromeSpec } from "../../peak/chrome";
import { ModuleIntro } from "../../peak/ModuleIntro";
import { ScanButton } from "../../peak/ScanButton";
import { INTROS, type PeakModule } from "../../peak/modules";
import { JobCard, type Job } from "../../peak/job";
import { ScanStage, Swap, minScan } from "../../peak/Swap";
import type { HeroModule } from "../../components/HeroImage";
import { ApiError } from "../../bridge/api";
import { useI18n } from "../../i18n";
import { useReducedMotion } from "../../motion-engine";
import { Treated, type TreatedStore } from "./Board";
import "./live.css";

export interface DetailControl {
  /** Lance une action : carte d'exécution, bilan, puis retour aux cartes. */
  run: (job: Job) => void;
  /** Change de groupe sans quitter la feuille. */
  show: (key: string) => void;
}

export interface LiveModuleProps<T> {
  module: PeakModule;
  entry: Analysis<T>;
  restartBlocked?: boolean;
  request?: {id:string};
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

export function LiveModule<T>({ entry, request, restartBlocked, module, hero, available, scanTitle, intro, load, stop, alert, results, resultsBg = "results", sceneBg, parent, scene, detail }: LiveModuleProps<T>) {
  const { t } = useI18n();
  const { demo, analyses } = useStore();
  const reduced = useReducedMotion();
  const phase = useAnalysis(entry);
  const progress = phase.s === "scanning" ? phase.progress : "";
  const [configure, setConfigure] = useState(false);
  const [review, setReview] = useState<string | null>(() => (entry.snapshot().s === "results" ? entry.view : null));
  useEffect(() => {
    entry.view = review;
  }, [entry, review]);
  /** Une opération longue tourne dans l'écran plein cadre (pastille de progression du rail). */
  const [inner, setInner] = useState(false);
  /** Action en cours dont il faut attendre le bilan : pas de retour. */
  const [locked, setLocked] = useState(false);
  const [job, setJob] = useState<{ job: Job; key: string; ended: boolean } | null>(null);
  const handled = useRef<typeof request>(undefined);
  useEffect(() => {
    if (request && request !== handled.current && phase.s === "results" && !job && !locked) {
      handled.current = request;
      setReview("explorer:" + request.id);
    }
  }, [request, phase.s, job, locked]);
  /** Cartes traitées pendant cette analyse (« OK », vidéo 5 min 34 s). */
  const [treated, setTreated] = useState<ReadonlySet<string>>(new Set());
  const memo = useRef<TreatedStore["memo"]>(new Map());
  const treatedStore = useMemo<TreatedStore>(() => ({ done: treated, memo: memo.current }), [treated]);
  const spec = INTROS[module];
  useEffect(() => {
    if (phase.s === "results") return;
    setConfigure(false);
    setReview(null);
    setJob(null);
    setTreated(new Set());
    memo.current.clear();
  }, [phase.s]);

  /** Analyse lancée d'ici, et non par l'Entretien intelligent qui partage ces lectures. */
  const [own, setOwn] = useState(false);
  useEffect(() => {
    if (phase.s !== "scanning") setOwn(false);
  }, [phase.s]);
  const start = () => {
    entry.start(load, { restart: true, minimum: minScan(reduced), stop });
    setOwn(true);
  };
  const onStop = entry.stop;
  const update = (f: (data: T) => T) => entry.update(f);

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
    s === "intro" || s === "error" || configure
      ? { rail: false, bg: "intro", back: configure ? { label: t("cm.back"), onClick: () => setConfigure(false) } : undefined }
      : {
          rail: s !== "scanning" || partial !== undefined, // menu replié pendant l'analyse = image décalée
          bg: s === "results" ? ((review !== null && !acting && sceneBg?.(review)) || resultsBg) : "results",
          sheet: s === "results" && review !== null && !full && !acting,
          analysedAt: !acting && !review ? entry.at : undefined,
          title: spec ? t(spec.titleKey) : undefined,
          badge: s === "scanning" || inner || (acting && !acting.ended) ? "progress" : s === "results" && alert?.(phase.data) ? "attention" : "ready",
          quiet: s === "scanning" && !own,
          back:
            s === "scanning" || acting
              ? undefined
              : review
                ? locked || inner ? undefined : { label: t("cm.back"), onClick: closeReview, icon: "chevron" }
                : restartBlocked ? undefined : { label: t("cm.startOver"), onClick: start, icon: "restart" },
        },
  );

  if (s === "intro" || s === "error" || configure) {
    const e = s === "error" ? phase.error : null;
    const message = e instanceof ApiError && e.code === "unsupported" ? t("common.unsupportedOs") : e instanceof Error ? e.message : String(e);
    return (
      <Swap id={configure ? "configure" : s} level={0}>
      <ModuleIntro
        module={module}
        demo={demo ? t("app.demo") : null}
        title={e ? t("cm.sc.errorTitle") : undefined}
        subtitle={e ? message : undefined}
        extra={intro}
        button={{
          label: t("cm.btn.scan"),
          onClick: () => void start(),
          disabled: !available || restartBlocked,
          reason: restartBlocked ? t("ss.busy") : available ? undefined : t("common.unsupportedOs"),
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
      {s === "results" && !acting && !review && !restartBlocked && intro && (
        <button type="button" className="lv-config" onClick={() => setConfigure(true)}>
          {t(module === "protection" ? "pb.configure" : "cm.folder")}
        </button>
      )}
      {partial !== undefined ? (
        <div className="lv-live" aria-busy="true">
          <div inert>{results(partial, setReview, update, () => {})}</div>
          <p role="status">{progress || scanTitle}</p>
          <ScanButton module={module} label={t("cm.btn.stop")} onClick={onStop} progress={null} />
        </div>
      ) : s === "scanning" ? (
        <section className="cm-intro" aria-busy="true">
          <ScanStage module={hero} title={scanTitle} text={progress} />
          <ScanButton module={module} label={t("cm.btn.stop")} onClick={onStop} progress={null} />
        </section>
      ) : acting ? (
        <JobCard
          hero={hero}
          job={acting.job}
          onEnd={(ok) => {
            setJob((j) => j && { ...j, ended: true });
            if (module === "performance" && acting.key === "tasks") analyses.refreshHistory(true);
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
