// Smart Care — CleanMyMac 5 (kit presse 2026-12-18, vidéo macpaw/main-topper).
//
//   - Accueil : gabarit commun `ModuleIntro` (cmm.smartCare.intro.jpg), bouton Analyser réel.
//   - Analyse : barre latérale en rail, « Entretien intelligent » dans la barre de titre, grille de
//     5 cartes (Nettoyage, Protection, Performances, Applications, Mes fichiers inutiles). La carte du
//     module analysé s'agrandit (vidéo, 3 s : « Looking for junk… », fichier courant en bas).
//   - Résultats : grille 3 + 2 (cmm.smartCare.results.withThreats.jpg), titre « Vos tâches sont
//     prêtes… », coche + valeur + « Examiner » par carte, bouton Exécuter.
//   - Exécution (démonstration, 17 min 16 s) : la carte Nettoyage repasse au premier plan, une ligne par
//     groupe avec son état réel, Stop ; puis bilan, en vert seulement pour ce qui est vraiment bon.
//
// Après le nettoyage, la vedette passe de carte en carte (relais `tour`) au rythme des lectures.
// Les quatre autres cartes sont lues en parallèle (`extras.ts`, lecture seule) et montrent un fait
// réel ; « Examiner » mène à leur module. Exécuter ne concerne que le nettoyage : elles n'ont donc
// pas de coche.
//
// Mouvement (src/cmm5/tokens.css, mesures SYNTHESE.md) : redimensionnement des cartes 300 ms
// (0.4, 0, 0.2, 1), deux rangées synchrones ; entrée de la grille 200 ms ease-out ; passage au
// bilan 300 ms. Tout en CSS, à 0 ms en mouvement réduit.
//
// Exécuter = vrai nettoyage de la sélection du rapport, avec le mode choisi dans Réglages, lu à
// l'arrivée des résultats et affiché sous le bouton. Suppression définitive : confirmation sur un
// instantané des identifiants (même garde-fou que la vue Nettoyage, revue Codex E11).

import { CircleCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ScanFeed, curves, strictScanFraction, useFrame, useReducedMotion } from "../motion-engine";
import { api } from "../bridge/api";
import type { CleanupOutcome, DeletionMode } from "../bridge/types";
import { useStore, type Route } from "../app/store";
import { useI18n, type T } from "../i18n";
import { formatBytes, formatNumber } from "../lib/format";
import { outcomeComplete, scanHealth, type ScanHealth } from "../app/scanHealth";
import { extraGood, extraValue, useCareExtras, type ExtraId } from "./extras";
import { createCareController, type CareController, type CareState } from "./controller";
import { HeroImage, type HeroModule } from "../components/HeroImage";
import { Dialog } from "../components/ui";
import { ModuleIntro } from "../cmm5/ModuleIntro";
import { ScanButton } from "../cmm5/ScanButton";
import { ExecRows, type ExecRow } from "../cmm5/Exec";
import { cleanFraction, cleanPlan, groupIcon, planRows, type CleanPlan } from "../modules/cleanup-cmm5/execRows";
import { labelFor } from "../modules/cleanup-cmm5/labels";
import iconJunk from "../modules/cleanup-cmm5/assets/system-junk.png";
import { useCloseApps } from "../cmm5/CloseApps";
import { useChrome } from "../cmm5/chrome";
import { Swap } from "../cmm5/Swap";
import "./smart-care.css";

/** « Bienvenue » au premier lancement, « Heureux de vous revoir ! » dès qu'une analyse a été lancée une
 *  fois (vidéo, 2 min 22 s puis 16 min 04 s). Lu une seule fois : le titre ne change pas en route. */
const KNOWN = "cmm.deja-venu";
const known = (() => {
  try {
    return localStorage.getItem(KNOWN) !== null;
  } catch {
    return false; // Stockage refusé : on souhaite simplement la bienvenue à chaque fois.
  }
})();
const markKnown = () => {
  try {
    localStorage.setItem(KNOWN, "1");
  } catch (e) {
    console.warn("préférence d'accueil non enregistrée", e);
  }
};

/** Arc = `CABasicAnimation("strokeEnd")` de CMProgressIndicator, 0,389 s EaseInEaseOut. */
const STROKE_END_MS = 389;

export type CardId = "cleanup" | "protection" | "performance" | "applications" | "myclutter";
export const CARDS: CardId[] = ["cleanup", "protection", "performance", "applications", "myclutter"];
const ART: Record<CardId, HeroModule> = {
  cleanup: "cleanup",
  protection: "protection",
  performance: "performance",
  applications: "applications",
  myclutter: "storage",
};

const CARD_ROUTE: Record<Exclude<CardId, "cleanup">, Route> = {
  protection: "security",
  performance: "startup",
  applications: "apps",
  myclutter: "storage",
};

/** Relais entre les cartes après le nettoyage (démonstration CMM 5) : chacune passe au premier plan
 *  jusqu'à ce que SA lecture réelle soit finie, au moins le temps d'être vue. Une lecture trop
 *  longue (gros dossier personnel) n'attend pas : elle se termine sur les résultats. */
const DWELL_MS = 1100;
const HOLD_MS = 20_000;
/** Part de l'arc du bouton due au nettoyage ; le reste avance d'un palier par carte. */
const CLEANUP_SHARE = 0.6;
export const arcOf = (step: number, fraction: number) =>
  step === 0 ? fraction * CLEANUP_SHARE : CLEANUP_SHARE + ((step - 1) * (1 - CLEANUP_SHARE)) / 4;
const LIVE_TITLE: Record<CardId, string> = {
  cleanup: "cm.card.cleanup.scanning",
  protection: "cm.live.pr.scanning",
  performance: "cm.live.pf.scanning",
  applications: "cm.live.ap.scanning",
  myclutter: "cm.live.mc.scanning",
};

/** Exécution du nettoyage depuis Smart Care. */
type Run =
  | { status: "idle" }
  | { status: "cleaning"; plan: CleanPlan[] }
  | { status: "done"; outcome: CleanupOutcome }
  | { status: "failed"; message: string };

/** Pourquoi Exécuter est inactif ; `null` = actif. Fonction pure (testée). */
export function runBlocker(o: {
  demo: boolean;
  canClean: boolean;
  expired: boolean;
  included: boolean;
  selected: number;
  modeReady: boolean;
  /** Un nettoyage tourne déjà (lancé depuis une autre vue). */
  busy?: boolean;
}): "demo" | "cap" | "busy" | "expired" | "nothing" | "mode" | null {
  if (o.demo) return "demo";
  if (!o.canClean) return "cap";
  if (o.busy) return "busy";
  if (o.expired) return "expired";
  if (!o.included || o.selected === 0) return "nothing";
  if (!o.modeReady) return "mode";
  return null;
}

export interface SmartCareViewProps {
  className?: string;
}

export function SmartCareView(_props: SmartCareViewProps = {}) {
  const { t, locale } = useI18n();
  const { analyses, startScan, cancelScan, go, route, info, demo, scan, clean, cleaning: storeCleaning, cleanSteps, stopClean, freshDeletionMode, planExpired } = useStore();

  const feed = useMemo(() => {
    const f = new ScanFeed();
    f.fraction = (ev) => strictScanFraction(ev) ?? 0;
    f.follower.setTween({ durationMs: STROKE_END_MS, easing: curves.inOut });
    return f;
  }, []);

  const [state, setState] = useState<CareState>("intro");
  const [run, setRun] = useState<Run>({ status: "idle" });
  const [included, setIncluded] = useState(true);
  const controller = useRef<CareController | null>(null);
  const engineDown = info.engine_error;
  const { extras, start: startExtras, stop: stopExtras } = useCareExtras();
  const reduced = useReducedMotion();
  /** Carte au premier plan pendant le relais (1..4), `null` hors relais. */
  const [tour, setTour] = useState<number | null>(null);

  const reuse = useRef(false);
  useEffect(() => {
    const c = createCareController({
      feed,
      onState: (s) => {
        setState(s);
        setRun({ status: "idle" });
        setIncluded(true);
        setTour(s === "results" ? 1 : null);
        if (s === "scanning") startExtras();
        else if (s !== "results") stopExtras();
      },
      driver: (onEvent) => reuse.current ? Promise.resolve("done") : startScan(onEvent),
    });
    controller.current = c;
    return () => {
      c.dispose();
      controller.current = null;
    };
  }, [feed, startScan, startExtras, stopExtras]);

  // Le nettoyage peut être consommé ailleurs. Ne jamais associer une ancienne
  // confirmation ou un bilan à la sélection d’une nouvelle session.
  useEffect(() => {
    if (state === "results" && run.status === "idle" && !scan.report) {
      controller.current?.reset();
    }
  }, [state, run.status, scan.report]);

  // Mode de suppression : lu à l'arrivée des résultats (Réglages a pu changer entre-temps) ; c'est
  // CE mode, affiché sous le bouton, qui part avec Exécuter.
  const [deletion, setDeletion] = useState<{ mode: DeletionMode; error: string | null; ready: boolean }>({
    mode: "quarantine",
    error: null,
    ready: false,
  });
  useEffect(() => {
    if (state !== "results") return;
    let live = true;
    setDeletion((d) => ({ ...d, ready: false }));
    api
      .settingsGet()
      .then((s) => live && setDeletion({ mode: s.deletion_mode, error: null, ready: true }))
      // Réglages illisibles : repli sur la quarantaine (restaurable), et on le dit.
      .catch((e: unknown) =>
        live && setDeletion({ mode: "quarantine", error: e instanceof Error ? e.message : String(e), ready: true }),
      );
    return () => {
      live = false;
    };
    // Relu aussi à chaque retour sur la vue (Réglages a pu changer le mode, M12).
  }, [state, route === "home"]);

  const touring = state === "results" && tour !== null;
  const waiting = touring && extras[CARDS[tour] as ExtraId].s === "loading";
  const since = useRef(0);
  useEffect(() => {
    since.current = performance.now();
  }, [tour]);
  // Démonstration : les cinq cartes entrent à égalité, puis celle qui travaille s'agrandit.
  const [spread, setSpread] = useState(false);
  useEffect(() => {
    if (state !== "scanning") return setSpread(false);
    const id = window.setTimeout(() => setSpread(true), reduced ? 0 : 700);
    return () => window.clearTimeout(id);
  }, [state, reduced]);
  useEffect(() => {
    if (!touring) return;
    const left = (waiting ? HOLD_MS : reduced ? 0 : DWELL_MS) - (performance.now() - since.current);
    const timer = window.setTimeout(() => setTour((n) => (n === null || n >= CARDS.length - 1 ? null : n + 1)), Math.max(reduced ? 0 : 250, left));
    return () => window.clearTimeout(timer);
  }, [touring, tour, waiting, reduced]);

  // Progression lissée : une lecture par image, quantifiée pour la pastille du rail (2 %).
  const scanning = state === "scanning";
  const [badgeP, setBadgeP] = useState<number | null>(null);
  useFrame(() => {
    const reliable = !!feed.last && strictScanFraction(feed.last) !== null;
    const q = reliable ? Math.round(Math.min(0.99, feed.display) * 50) / 50 : null;
    if (q !== badgeP) setBadgeP(q);
  }, scanning);

  const report = scan.report;
  const selectedIds = useMemo(() => [...scan.selection], [scan.selection]);
  const selectedBytes = useMemo(() => {
    if (!report) return 0;
    const by = new Map(report.candidates.map((c) => [c.id, c.size]));
    return selectedIds.reduce((n, id) => n + (by.get(id) ?? 0), 0);
  }, [report, selectedIds]);

  const health = useMemo(() => (report ? scanHealth(report) : null), [report]);
  /** Mode affiché devenu périmé au moment du clic (Réglages changé entre-temps), ou relecture impossible. */
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useConfirm();
  const closeApps = useCloseApps();
  const cleaning = run.status === "cleaning";
  const finished = run.status === "done" || run.status === "failed";

  const reset = () => {
    setRun({ status: "idle" });
    controller.current?.reset();
    reuse.current = false;
    void controller.current?.run();
  };

  useChrome(
    state === "intro" || state === "cancelled" || state === "error"
      ? { rail: false, bg: "intro" }
      : {
          rail: true,
          bg: "results",
          title: t("cm.sc.title"),
          analysedAt: state === "results" && !touring && !finished && !cleaning && scan.receivedAt
            ? Math.min(scan.receivedAt, ...[analyses.applications, analyses.protection, analyses.performance, analyses.myclutter].map(x => x.at ?? Infinity)) : undefined,
          back: state === "results" && !storeCleaning && !cleaning && !touring ? { label: t("cm.startOver"), onClick: reset, icon: "chevron" } : undefined,
          badge: scanning || cleaning || touring ? "progress" : "done",
          badgeProgress: touring ? arcOf(tour, 0) : cleaning ? cleanFraction(cleanSteps) : scanning && badgeP !== null ? arcOf(0, badgeP) : null,
        },
  );

  // ---- Accueil, arrêt, erreur, moteur absent : gabarit commun ----------------------------
  if (engineDown) {
    return (
      <Swap id="down" level={0}>
      <ModuleIntro
        module="smart-care"
        title={t("ss.unavailable")}
        subtitle={t("ss.unavailableText", { message: engineDown })}
        button={{ label: t("cm.btn.scan"), disabled: true, reason: t("app.engineError", { message: engineDown }) }}
      />
      </Swap>
    );
  }
  if (state === "intro" || state === "cancelled" || state === "error") {
    const err =
      state === "error"
        ? controller.current?.busy
          ? t("ss.busy")
          : t("ss.errorText", { message: scan.error instanceof Error ? scan.error.message : String(scan.error ?? "") })
        : undefined;
    return (
      <Swap id={state} level={0}>
      <ModuleIntro
        module="smart-care"
        signature={state === "intro"}
        demo={demo ? t("app.demo") : null}
        title={state === "cancelled" ? t("cm.sc.cancelledTitle") : state === "error" ? t("cm.sc.errorTitle") : t(known ? "cm.sc.helloAgain" : "cm.sc.hello")}
        subtitle={state === "cancelled" ? t("ss.cancelledText") : (err ?? t("cm.sc.helloText"))}
        button={{
          label: t("cm.btn.scan"),
          onClick: () => {
            markKnown();
            reuse.current = !!scan.report && !planExpired();
            void controller.current?.run();
          },
        }}
      />
      </Swap>
    );
  }

  // ---- Analyse, résultats, exécution ----------------------------------------------------
  const blocker = runBlocker({
    demo,
    canClean: !!info.capabilities.cleanup,
    expired: planExpired(),
    included,
    selected: selectedIds.length,
    modeReady: deletion.ready,
    busy: storeCleaning,
  });

  const execute = async (ids: string[], mode: DeletionMode) => {
    setRun({ status: "cleaning", plan: cleanPlan(report?.candidates ?? [], ids) });
    try {
      const outcome = await clean(mode, ids);
      setRun({ status: "done", outcome });
    } catch (e) {
      setRun({ status: "failed", message: e instanceof Error ? e.message : String(e) });
    }
  };

  const onRun = async () => {
    if (blocker || !report) return;
    const ids = [...selectedIds];
    const session = report.session_id;
    try {
      if (!(await closeApps.ask(report.candidates.filter((c) => scan.selection.has(c.id)).map((c) => c.rule_id)))) return;
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
      return;
    }
    // M12 : le mode affiché peut être périmé (Réglages modifié pendant que la vue restait montée).
    // On le relit ; s'il a changé, on affiche le nouveau et on n'exécute RIEN : l'utilisateur
    // reclique en connaissance de cause.
    let current: DeletionMode;
    try {
      current = await freshDeletionMode();
    } catch (e) {
      setNotice(t("cm.run.modeUnreadable", { message: e instanceof Error ? e.message : String(e) }));
      return;
    }
    if (current !== deletion.mode) {
      setDeletion({ mode: current, error: null, ready: true });
      setNotice(t("cm.run.modeChanged"));
      return;
    }
    setNotice(null);
    if (current === "permanent") {
      setConfirming({ ids, bytes: selectedBytes, session });
      return;
    }
    void execute(ids, current);
  };

  // Disposition : « focus » = carte Nettoyage agrandie (analyse, exécution) ; « grid » = 3 + 2.
  const layout = (scanning && spread) || cleaning || touring ? "focus" : "grid";
  const front: CardId | null = (scanning && spread) || cleaning ? "cleanup" : touring ? CARDS[tour] : null;
  const rows: ExecRow[] =
    run.status !== "cleaning"
      ? []
      : planRows(run.plan, cleanSteps, false).map(({ plan, state, bytes }) => {
          const key = plan.group?.labelKey ?? "cc5.category.system_junk";
          const label = t(key);
          return {
            id: plan.group?.id ?? "other",
            label: label === key ? labelFor(key, locale) : label,
            icon: plan.group ? groupIcon(plan.group) : iconJunk,
            detail: formatBytes(state === "wait" ? plan.bytes : bytes, locale),
            state,
          };
        });
  let heading = "";
  if (touring) heading = "";
  else if (state === "results" && run.status === "idle") heading = t("cm.sc.resultsTitle");
  else if (run.status === "done")
    heading = outcomeComplete(run.outcome) ? t("cm.sc.doneTitle") : t("cm.sc.partialTitle");
  else if (run.status === "failed") heading = t("cm.sc.failedTitle");

  const reason =
    blocker === "demo"
      ? t("cm.sc.runDisabledDemo")
      : blocker === "cap"
        ? t("cm.sc.runDisabledCap")
        : blocker === "busy"
          ? t("cm.run.busy")
        : blocker === "expired"
          ? t("cm.sc.runDisabledExpired")
          : blocker === "nothing"
            ? t("cm.sc.runDisabledNothing")
            : undefined;

  return (
    <Swap id="care" level={2}>
    <section className={`scg scg-l-${layout}${heading ? " scg-titled" : ""}`} aria-labelledby="scg-heading">
      {demo && (
        <p className="cm-demo" role="status">
          {t("app.demo")}
        </p>
      )}
      <h1 id="scg-heading" className={`scg-heading${heading ? "" : " scg-sr"}`} key={heading || "none"}>
        {heading || t("cm.sc.title")}
      </h1>
      <p className="scg-sr" aria-live="polite">
        {scanning ? t("cm.card.cleanup.scanning") : touring ? t(LIVE_TITLE[CARDS[tour]]) : cleaning ? t("cm.card.cleanup.cleaning") : heading}
      </p>
      <div className={`scg-grid mv${front ? ` scg-f-${front}` : ""}`}>
        {CARDS.map((id, i) => (
          <Card
            key={id}
            id={id}
            t={t}
            active={id === front}
            rows={id === "cleanup" && cleaning ? rows : undefined}
            good={finished && id === "cleanup" ? run.status === "done" && outcomeComplete(run.outcome) : finished && id !== "cleanup" && extraGood(id, extras)}
            phase={scanning || (touring && i >= tour) ? "scan" : cleaning && id === "cleanup" ? "clean" : finished ? "done" : "results"}
            current={id === "cleanup" && scanning ? (feed.last?.current ?? "") : ""}
            value={id === "cleanup" ? cleanupValue(t, locale, { state, run, selectedBytes, health }) : extraValue(id, extras, t, locale)}
            checked={id === "cleanup" ? included && (!finished || (run.status === "done" && outcomeComplete(run.outcome))) : undefined}
            onCheck={id === "cleanup" && state === "results" && !touring && run.status === "idle" && selectedIds.length > 0 ? setIncluded : undefined}
            onReview={
              touring || cleaning
                ? undefined
                : id !== "cleanup"
                ? () => go(CARD_ROUTE[id])
                : state === "results" && run.status === "idle" && report
                  ? () => go("cleanup")
                  : undefined
            }
          />
        ))}
      </div>

      {scanning ? (
        <LiveButton feed={feed} label={t("cm.btn.stop")} onClick={cancelScan} />
      ) : touring ? (
        // Stop pendant le relais : les résultats tout de suite, la lecture du disque s'arrête.
        <ScanButton
          module="smart-care"
          label={t("cm.btn.stop")}
          progress={arcOf(tour, 0)}
          onClick={() => {
            stopExtras();
            setTour(null);
          }}
        />
      ) : cleaning ? (
        <StopClean label={t("cm.btn.stop")} progress={cleanFraction(cleanSteps)} onClick={stopClean} />
      ) : finished ? (
        // Bilan (CMM 5) : pas de bouton rond ; « Afficher l'historique » ouvre la Récupération
        // (journal réel des opérations), « Recommencer » est dans la barre de titre.
        <button type="button" className="scg-glass" onClick={() => go("recovery")}>
          {t("cm.sc.viewLog")}
        </button>
      ) : (
        <ScanButton module="smart-care" label={t("cm.btn.run")} onClick={() => void onRun()} disabled={!!blocker} reason={reason} live={!blocker} />
      )}

      {state === "results" && !touring && run.status === "idle" && !blocker && (
        <p className="scg-mode" role="note">
          {t("settings.deletion")} : {t(`settings.deletion.${deletion.mode}`)}
          {deletion.error ? ` — ${deletion.error}` : ""}{" "}
          <button type="button" className="cm-link" onClick={() => go("settings")}>
            {t("cm.settings")}
          </button>
        </p>
      )}
      {state === "results" && !touring && run.status === "idle" && health?.partial && (
        <p className="scg-mode scg-warn scg-note-left" role="status">
          {t("cm.scan.partial", { count: formatNumber(Math.max(1, health.incomplete.length), locale) })}
        </p>
      )}
      {notice && run.status === "idle" && (
        <p className="scg-mode scg-warn scg-note-top" role="alert">
          {notice}
        </p>
      )}
      {run.status === "done" && run.outcome.warning && (
        <p className="scg-mode scg-warn" role="status">
          {run.outcome.warning}
        </p>
      )}
      {run.status === "failed" && (
        <p className="scg-mode scg-error" role="alert">
          {run.message}
        </p>
      )}

      {closeApps.dialog}
      {confirming && (
        <Dialog
          title={t("cm.sc.confirm.title")}
          onClose={() => setConfirming(null)}
          actions={
            <>
              <button className="btn" autoFocus onClick={() => setConfirming(null)}>
                {t("common.cancel")}
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  const snap = confirming;
                  setConfirming(null);
                  // Même analyse, même mode, exactement les mêmes fichiers qu'à l'ouverture.
                  const same =
                    report?.session_id === snap.session &&
                    deletion.mode === "permanent" &&
                    snap.ids.length === selectedIds.length &&
                    snap.ids.every((id) => scan.selection.has(id));
                  if (same) void execute(snap.ids, "permanent");
                }}
              >
                {t("cm.sc.confirm.go")}
              </button>
            </>
          }
        >
          <p>
            {t("cm.sc.confirm.body", {
              count: formatNumber(confirming.ids.length, locale),
              size: formatBytes(confirming.bytes, locale),
            })}
          </p>
        </Dialog>
      )}
    </section>
    </Swap>
  );
}

/** État du dialogue de confirmation (hook séparé : appelé à chaque rendu, avant tout retour). */
function useConfirm() {
  return useState<{ ids: string[]; bytes: number; session: string } | null>(null);
}

/** Valeur affichée par la carte Nettoyage (seule carte qui a des données réelles). La taille est
 *  celle TROUVÉE ; la part sélectionnée est dite à part si elle diffère. « Rien » seulement pour une
 *  analyse complète sans aucun fichier (scanHealth). */
function cleanupValue(
  t: T,
  locale: "fr" | "en",
  o: { state: CareState; run: Run; selectedBytes: number; health: ScanHealth | null },
): { big: string; sub: string } | null {
  if (o.run.status === "done") {
    const out = o.run.outcome;
    return {
      big: t("cm.card.cleanup.value", { size: formatBytes(out.bytes_moved, locale) }),
      sub:
        out.moved < out.requested
          ? t(out.requested - out.moved === 1 ? "cm.card.cleanup.partial.one" : "cm.card.cleanup.partial", { count: formatNumber(out.requested - out.moved, locale) })
          : t("cm.card.cleanup.cleaned"),
    };
  }
  if (o.run.status === "failed") return { big: t("cm.card.cleanup.failed"), sub: "" };
  if (o.state !== "results" || !o.health) return null;
  const h = o.health;
  if (h.clean) return { big: t("cm.card.cleanup.none"), sub: t("cm.card.cleanup.noneSub") };
  if (h.foundCount === 0) return { big: t("cm.card.cleanup.none"), sub: t("cm.card.cleanup.partialScan") };
  return {
    big: t("cm.card.cleanup.value", { size: formatBytes(h.foundBytes, locale) }),
    sub:
      o.selectedBytes === h.foundBytes
        ? t("cm.card.cleanup.todo")
        : t("cm.card.cleanup.selectedOf", { size: formatBytes(o.selectedBytes, locale) }),
  };
}

function Card({
  id,
  t,
  active,
  phase,
  current,
  value,
  checked,
  onCheck,
  onReview,
  rows,
  good,
}: {
  id: CardId;
  t: T;
  active: boolean;
  phase: "scan" | "clean" | "results" | "done";
  current: string;
  value: { big: string; sub: string; off?: boolean } | null;
  checked?: boolean;
  onCheck?: (v: boolean) => void;
  onReview?: () => void;
  /** Nettoyage en cours : une ligne par groupe, état donné par le moteur. */
  rows?: ExecRow[];
  /** Constat réellement bon : affiché en vert, coché si l'on vient de le nettoyer. */
  good?: boolean;
}) {
  const real = id === "cleanup";
  const settled = phase === "results" || phase === "done";
  return (
    <article
      className={`scg-card scg-${id}${active ? " scg-active" : ""}${rows ? " scg-exec" : ""}${good ? " scg-good" : ""}${settled ? " scg-settled" : ""}${value?.off && settled ? " scg-off" : ""}`}
      aria-label={t(`cm.card.${id}`)}
    >
      <div className="scg-fill" aria-hidden="true" />
      <div className="scg-art" aria-hidden="true">
        <HeroImage module={ART[id]} state="intro" size={200} />
      </div>
      <header className="scg-head">
        {settled && real && onCheck ? (
          <label className="scg-check">
            <input type="checkbox" checked={!!checked} onChange={(e) => onCheck(e.target.checked)} />
            <span aria-hidden="true" />
            {t(`cm.card.${id}`)}
          </label>
        ) : (
          <span className={`scg-title${settled && real && checked ? " scg-ticked" : ""}`}>{t(`cm.card.${id}`)}</span>
        )}
      </header>
      {active && (
        <div className="scg-live">
          <p className="scg-live-title">{t(phase === "clean" ? "cm.card.cleanup.cleaning" : LIVE_TITLE[id])}</p>
          {rows ? (
            <ExecRows rows={rows} className="scg-rows" />
          ) : (
            <p className="scg-live-file" title={current}>
              {current}
            </p>
          )}
        </div>
      )}
      {settled && (
        <div className="scg-value">
          {value && (
            <>
              <strong className={value.off ? "scg-value-off" : undefined}>{value.big}</strong>
              {value.sub && (
                <span>
                  {good && real && <CircleCheck aria-hidden />}
                  {value.sub}
                </span>
              )}
            </>
          )}
        </div>
      )}
      {settled && onReview && (
        <button type="button" className="scg-review" onClick={onReview}>
          {t(value?.off ? "cm.card.open" : "cm.card.review")}
        </button>
      )}
    </article>
  );
}

/** Stop pendant l'exécution : le fichier en cours se termine, les suivants restent en place. Il prend la
 *  place d'Exécuter, donc même garde contre le double-clic que pendant l'analyse. */
function StopClean({ label, progress, onClick }: { label: string; progress: number | null; onClick: () => void }) {
  const born = useRef(performance.now());
  const [asked, setAsked] = useState(false);
  return (
    <ScanButton
      module="smart-care"
      label={label}
      progress={progress}
      disabled={asked}
      onClick={() => {
        if (performance.now() - born.current < 400) return;
        setAsked(true);
        onClick();
      }}
    />
  );
}

/** Bouton Stop : l'arc suit la progression réelle, une lecture par image (seul ce bouton se
 *  redessine, pas toute la vue). Indéterminé tant qu'aucune fraction fiable n'est connue. */
function LiveButton({ feed, label, onClick }: { feed: ScanFeed; label: string; onClick: () => void }) {
  const [p, setP] = useState<number | null>(null);
  // Le bouton Stop prend la place d'Analyser au même endroit : le second clic d'un double-clic
  // arrêterait l'analyse qu'on vient de lancer. On ignore les clics des 400 premières ms.
  const born = useRef(performance.now());
  useFrame(() => {
    const reliable = !!feed.last && strictScanFraction(feed.last) !== null;
    const v = reliable ? arcOf(0, Math.min(1, feed.display)) : null;
    if (v !== p) setP(v);
  });
  return (
    <ScanButton
      module="smart-care"
      label={label}
      onClick={() => {
        if (performance.now() - born.current >= 400) onClick();
      }}
      progress={p}
    />
  );
}

