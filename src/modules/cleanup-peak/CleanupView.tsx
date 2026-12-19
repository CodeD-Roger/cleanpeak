// Nettoyage modèle — vue principale : accueil, analyse, résultats, examen, nettoyage, fin.
//
// Fidélité (kit presse 2026-12-18, `cleanup.intro.jpg` / `cleanup.result.jpg`, vidéo
// main-topper, SYNTHESE.md) :
//   - Accueil : gabarit commun `ModuleIntro` (barre latérale déployée).
//   - Hors accueil : barre latérale en rail, barre de titre « < Recommencer » + « Nettoyage » centré,
//     fond de fenêtre « résultats » du module, pastille d'état sur l'icône du rail.
//   - Analyse : titre centré en haut, illustration du module, nom du fichier en cours, bouton
//     universel « Stop » dont le liseré porte la VRAIE progression (indéterminée tant qu'aucun
//     événement fiable n'est arrivé).
//   - Résultats : « Il y a X de fichiers inutiles sur votre PC. », bouton « Examiner tous les
//     fichiers inutiles », cartes vitrées par catégorie RÉELLEMENT trouvée (grande carte à gauche,
//     cartes empilées à droite quand il y en a trois) ; « Examiner » ouvre l'examen détaillé.
//   - Examen : groupes à gauche (case à trois états), fichiers du groupe à droite, chacun
//     cochable / décochable ; « < Retour » dans la barre de titre ou Échap pour revenir.
//   - Nettoyage puis fin : même scène que l'analyse, bouton occupé puis « Analyser ».
//
// Mouvement : jetons de src/peak/tokens.css (passent à 0 avec prefers-reduced-motion) — titre
// des résultats 300 ms (0.4,0,0.2,1), grille 200 ms ease-out, changement d'écran 490 ms,
// arc du bouton par paliers 400 ms ease-out.
//
// Règles projet : bouton actif = fonction réelle (sinon désactivé avec motif), aucun chiffre
// inventé (une catégorie sans fichier n'a pas de carte), aucune erreur avalée (erreur d'analyse,
// de nettoyage ou de lecture des Réglages affichée).

import { outcomeComplete, scanHealth } from "../../app/scanHealth";
import { chime } from "../../lib/chime";
import { ExecCard } from "../../peak/Exec";
import { Manager, byFolder, type ManagerProps } from "../../peak/Manager";
import { ModuleIntro } from "../../peak/ModuleIntro";
import { ScanButton } from "../../peak/ScanButton";
import { useChrome, type ChromeSpec } from "../../peak/chrome";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { ScanFeed, curves, strictScanFraction, useFrame } from "../../motion-engine";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { formatBytes, formatNumber } from "../../lib/format";
import type { CandidateView, DeletionMode } from "../../bridge/types";
import { api } from "../../bridge/api";
import { Dialog } from "../../components/ui";
import {
  filesByGroup,
  resultCards,
  selectionTotals,
  visibleSelection,
  type CategorySummary,
  type GroupFiles,
} from "./selection";
import {
  CLEANUP_GROUPS,
  groupForRule,
  type CleanupCategoryId,
} from "./groups";
import { createCleanupController, type CleanupController, type CleanupPhase } from "./controller";
import { cleanPlan, groupIcon, planRows, type CleanPlan } from "./execRows";
import { useCloseApps } from "../../peak/CloseApps";
import { ScanStage, Swap } from "../../peak/Swap";
import { HeroImage } from "../../components/HeroImage";
import { labelFor } from "./labels";
import { CleanupTools } from "./CleanupTools";
import { RecycleBinPanel, binVisible, useRecycleBin } from "./RecycleBin";
import iconSystemCache from "./assets/system-cache.png";
import iconSystemLog from "./assets/system-log.png";
import iconUserCache from "./assets/user-cache.png";
import iconSystemJunk from "./assets/system-junk.png";
import iconMail from "./assets/mail-attachments.png";
import iconTrash from "./assets/trash-bins.png";
import "./cleanup.css";

/** Arc = `CABasicAnimation("strokeEnd")` de CMProgressIndicator, 0,389 s EaseInEaseOut. */
const STROKE_END_MS = 389;

type Tr = (k: string, v?: Record<string, string | number>) => string;

export interface CleanupViewProps {
  className?: string;
}

const CATEGORY_ICON: Record<CleanupCategoryId, string> = {
  system_junk: iconSystemJunk,
  mail: iconMail,
  trash: iconTrash,
};

/** Sous-titre modèle par catégorie en cours (spec §2.5). */
function subtitleForRule(ruleId: string | undefined, locale: "fr" | "en"): string {
  if (!ruleId) return "";
  const g = groupForRule(ruleId);
  const cat = g?.category ?? "system_junk";
  if (cat === "mail") return labelFor("cc5.scan.subtitle_mail", locale);
  if (cat === "trash") return labelFor("cc5.scan.subtitle_trash", locale);
  return labelFor("cc5.scan.subtitle_system", locale);
}

export function CleanupView(_props: CleanupViewProps = {}) {
  const { t, locale } = useI18n();
  // `t()` du dictionnaire officiel prime ; sinon on retombe sur labels.ts.
  const tr: Tr = (key, vars) => {
    const viaDict = t(key, vars);
    return viaDict === key ? labelFor(key, locale, vars) : viaDict;
  };

  const { startScan, cancelScan, ignore, clean: cleanApi, cleaning: storeCleaning, cleanSteps, stopClean, freshDeletionMode, route, info, demo, scan, go, setSelection, planExpired } = useStore();

  const feed = useMemo(() => {
    const f = new ScanFeed();
    f.fraction = (ev) => strictScanFraction(ev) ?? 0;
    f.follower.setTween({ durationMs: STROKE_END_MS, easing: curves.inOut });
    return f;
  }, []);

  const [tools, setTools] = useState(false);
  const [toolBusy, setToolBusy] = useState(false);
  const [phase, setPhase] = useState<CleanupPhase>("intro");
  /** Progression réelle affichée sur le bouton (null = indéterminée). */
  const [prog, setProg] = useState<number | null>(null);
  const [current, setCurrent] = useState("");
  /** Examen détaillé ouvert : identifiant du groupe affiché à droite. */
  const [review, setReview] = useState<string | null>(null);
  const controller = useRef<CleanupController | null>(null);
  const engineDown = info.engine_error;
  const canClean = info.capabilities.cleanup && !demo && !engineDown;

  // Mode de suppression lu dans les Réglages à l'ouverture de la vue ; c'est CE mode, affiché,
  // qui est transmis au moteur (jamais relu au moment de l'exécution).
  // `ready` : tant que les Réglages ne sont pas lus, Nettoyer reste inactif (revue Codex M12).
  const [deletion, setDeletion] = useState<{
    mode: DeletionMode;
    autoDays: number | null;
    error: string | null;
    ready: boolean;
  }>({ mode: "quarantine", autoDays: null, error: null, ready: false });
  useEffect(() => {
    let live = true;
    api
      .settingsGet()
      .then((s) => live && setDeletion({ mode: s.deletion_mode, autoDays: s.auto_purge_days, error: null, ready: true }))
      // Réglages illisibles : repli sur la quarantaine (restaurable), affiché sur les résultats.
      .catch((e: unknown) =>
        live &&
        setDeletion({
          mode: "quarantine",
          autoDays: null,
          error: e instanceof Error ? e.message : String(e),
          ready: true,
        }),
      );
    return () => {
      live = false;
    };
    // Relu à chaque retour sur la vue (Réglages a pu changer le mode ; la vue reste montée pendant
    // le fondu, audit Codex 2026-12-18 M12). La relecture au clic (onPrimary) reste le garde-fou.
  }, [route === "cleanup"]);
  // Suppression définitive : dialogue modal (la sélection ne peut plus changer pendant qu'il est
  // ouvert) avec l'instantané de ce qui part ; Annuler a le focus (revue Codex E11).
  const [confirming, setConfirming] = useState<{ count: number; bytes: number; ids: string[]; session: string } | null>(null);
  const confirmed = useRef<string[] | null>(null);

  const drivers = useRef({ startScan, cleanApi, mode: deletion.mode });
  drivers.current = { startScan, cleanApi, mode: deletion.mode };
  // Sélection figée tant que la confirmation est ouverte (clavier compris, revue Codex 3 E11).
  const onSelection = (s: Set<string>) => {
    if (!confirming) setSelection(s);
  };

  useEffect(() => {
    const c = createCleanupController({
      feed,
      scanDriver: (onEvent) => drivers.current.startScan(onEvent),
      cleanDriver: () => {
        // Suppression définitive : SEULS les ids confirmés partent, jamais la sélection du moment.
        const ids = confirmed.current ?? undefined;
        confirmed.current = null;
        return drivers.current.cleanApi(drivers.current.mode, ids);
      },
      onPhase: (p) => {
        setPhase(p);
        setProg(null);
        setCurrent("");
        setReview(null);
        setConfirming(null);
      },
    });
    controller.current = c;
    return () => {
      c.dispose();
      controller.current = null;
    };
  }, [feed]);

  // Reprise si une analyse d'un autre module tourne déjà au montage.
  const resuming = scan.status === "running" && phase === "intro";
  useEffect(() => {
    if (resuming) void controller.current?.scan();
  }, [resuming]);

  // Un autre écran peut remplacer ou consommer le plan pendant l’examen.
  const session = scan.report?.session_id;
  useEffect(() => {
    const c = controller.current;
    if (!c || c.phase === "cleaning" || c.phase === "scanning") return;
    if (c.phase === "results" && !scan.report) c.reset();
    if (scan.report && scan.status === "done" && c.phase !== "results") {
      c.reset();
      c.adopt({ candidates: scan.report.candidates.length, bytes: scan.report.total_bytes });
    }
  }, [session, scan.status, scan.report]);

  // Progression réelle et fichier en cours, lus à chaque image pendant l'analyse (React ignore
  // les mises à jour identiques).
  useFrame(() => {
    const reliable = !!feed.last && strictScanFraction(feed.last) !== null;
    const next = reliable ? Math.min(0.99, feed.display) : null;
    setProg((p) => (p === null || next === null ? next : Math.abs(p - next) > 0.004 ? next : p));
    setCurrent(feed.last?.current ?? "");
  }, phase === "scanning");

  // Résultats = fichiers réels de l'analyse, rangés par groupe. La sélection (identifiants de
  // fichiers) vit dans le store : c'est EXACTEMENT ce que `cleanup_execute` recevra.
  const report = phase === "results" ? scan.report : null;
  const groupsFiles = useMemo(() => filesByGroup(report), [report]);
  const selection = useMemo(() => visibleSelection(scan.selection, groupsFiles), [scan.selection, groupsFiles]);
  const totals = useMemo(() => selectionTotals(selection, groupsFiles), [selection, groupsFiles]);
  const bin = useRecycleBin((phase === "results" || phase === "done") && (info.capabilities.cleanup || demo));
  const showBin = binVisible(bin);
  const cards = useMemo(() => resultCards(groupsFiles, selection, showBin), [groupsFiles, selection, showBin]);
  const cardCount = cards.length + (showBin ? 1 : 0);
  // Ce qui part au nettoyage, figé à l'instant des résultats (lignes de la carte d'exécution).
  const sent = useRef<CleanPlan[]>([]);
  if (phase === "results" && report) sent.current = cleanPlan(report.candidates, selection);
  const totalBytes = useMemo(() => {
    let n = 0;
    for (const g of groupsFiles.values()) n += g.bytes;
    return n;
  }, [groupsFiles]);
  // Le store ne doit contenir que des fichiers affichés (une règle sans groupe ne part jamais).
  useEffect(() => {
    if (report && selection.size !== scan.selection.size) setSelection(selection);
  }, [report, selection, scan.selection, setSelection]);

  // Fichiers trouvés, même de 0 octet (un rapport de fichiers vides n'est pas « impeccable »).
  const totalFiles = useMemo(() => {
    let n = 0;
    for (const g of groupsFiles.values()) n += g.files.length;
    return n;
  }, [groupsFiles]);
  const health = useMemo(() => (report ? scanHealth(report) : null), [report]);
  const hasJunk = phase === "results" && totalFiles > 0;
  /** Mode affiché périmé au clic, ou relecture impossible. */
  const [notice, setNotice] = useState<string | null>(null);

  const startOver = () => {
    const c = controller.current;
    if (!c) return;
    c.reset();
    void c.scan();
  };
  const closeReview = useCallback(() => setReview(null), []);

  // Habillage de fenêtre : rail + barre de titre hors accueil (kit `cleanup.result.jpg`).
  const back: ChromeSpec["back"] =
    phase === "results" && review
      ? { label: tr("cc5.review.back"), onClick: closeReview, icon: "chevron" }
      : phase === "results" || phase === "done" || phase === "cancelled" || phase === "error"
        ? { label: tr("cm.startOver"), onClick: startOver, icon: "chevron" }
        : undefined;
  useChrome({
    rail: tools || phase !== "intro" && phase !== "scanning", // menu replié pendant l'analyse = image décalée
    bg: !tools && phase === "intro" ? "intro" : "results",
    sheet: tools || phase === "results" && !!review,
    title: tools ? t("tools.title") : phase !== "intro" ? tr("cc5.chrome.title") : undefined,
    back: toolBusy ? undefined : tools ? { label: tr("cc5.review.back"), onClick: () => setTools(false), icon: "chevron" } : storeCleaning ? undefined : back,
    analysedAt: report && !review ? scan.receivedAt ?? undefined : undefined,
    badge:
      phase === "scanning" || phase === "cleaning"
        ? "progress"
        : phase === "done" || (phase === "results" && !hasJunk)
          ? "done"
          : hasJunk
            ? "attention"
            : null,
    badgeProgress: phase === "scanning" && prog !== null ? Math.round(prog * 20) / 20 : null,
  });

  // Son de fin : seulement au passage nettoyage → terminé, jamais au retour sur un bilan déjà vu.
  const before = useRef(phase);
  useEffect(() => {
    if (before.current === "cleaning" && phase === "done") {
      const o = controller.current?.outcome;
      chime(!o || outcomeComplete(o));
    }
    before.current = phase;
  }, [phase]);

  const closeApps = useCloseApps();
  const onPrimary = async () => {
    const c = controller.current;
    if (!c || engineDown) return;
    if (hasJunk) {
      if (!deletion.ready || storeCleaning) return;
      const going = report?.candidates.filter((x) => selection.has(x.id)).map((x) => x.rule_id) ?? [];
      try {
        if (!(await closeApps.ask(going))) return;
      } catch (e) {
        setNotice(e instanceof Error ? e.message : String(e));
        return;
      }
      // M12 : relecture du mode au moment du clic. S'il a changé, on affiche le nouveau et on
      // n'exécute rien : l'utilisateur reclique en connaissance de cause.
      let current: DeletionMode;
      try {
        current = await freshDeletionMode();
      } catch (e) {
        setNotice(t("cm.run.modeUnreadable", { message: e instanceof Error ? e.message : String(e) }));
        return;
      }
      if (current !== deletion.mode) {
        setDeletion((d) => ({ ...d, mode: current, error: null, ready: true }));
        setNotice(t("cm.run.modeChanged"));
        return;
      }
      setNotice(null);
      if (current === "permanent") {
        if (!report) return;
        setConfirming({
          count: totals.count,
          bytes: totals.bytes,
          ids: [...selection],
          session: report.session_id,
        });
        return;
      }
      void c.clean();
    } else if (phase === "results" || phase === "done") {
      c.reset();
      void c.scan();
    } else void c.scan();
  };

  const primaryDisabled =
    !!engineDown || (hasJunk && (totals.count === 0 || !canClean || storeCleaning || planExpired() || !deletion.ready));

  const disabledReason = !hasJunk
    ? ""
    : !canClean
      ? demo
        ? tr("cc5.unavailable.demo")
        : tr("cc5.unavailable.cleanup")
      : storeCleaning
        ? t("cm.run.busy")
      : planExpired()
        ? tr("cc5.results.expired")
        : totals.count === 0
          ? tr("cc5.results.noneSelected")
          : "";

  const binBlocked = demo ? tr("cc5.unavailable.demo") : engineDown ? engineDown : storeCleaning ? t("cm.run.busy") : null;

  if (tools) return <Swap id="tools" level={3}><CleanupTools enabled={canClean} demo={demo} working={setToolBusy} /></Swap>;
  const more = (canClean || demo) && <button className="cc5-glass-btn cc5-tools" type="button" onClick={() => setTools(true)}>{t("tools.title")}</button>;

  // Accueil : gabarit modèle commun (kit presse `cleanup.intro.jpg`), bouton réel. Moteur
  // absent : même gabarit, message d'erreur à la place du texte, sans bouton.
  if (phase === "intro") {
    return (
      <Swap id="intro" level={0}>
      {engineDown ? (
      <ModuleIntro
        module="cleanup"
        demo={demo ? t("app.demo") : null}
        title={tr("cc5.error.title")}
        subtitle={tr("cc5.unavailable.engine", { message: engineDown })}
      />
    ) : (
      <ModuleIntro
        module="cleanup"
        demo={demo ? t("app.demo") : null}
        extra={more}
        button={{ label: t("cm.btn.scan"), onClick: () => void onPrimary(), disabled: primaryDisabled }}
      />
      )}
      </Swap>
    );
  }

  // Scène centrée (analyse, nettoyage, fin, arrêt, erreur, rien trouvé).
  let heading = "";
  let text = "";
  if (phase === "scanning") {
    heading = tr("cc5.scan.title");
    text = subtitleForRule(feed.last?.rule_id, locale);
  } else if (phase === "results") {
    // « Impeccable » seulement pour une analyse COMPLÈTE sans fichier (scanHealth).
    if (health?.partial) {
      heading = t("cm.card.cleanup.partialScan");
      text = t("cm.scan.partial", { count: formatNumber(Math.max(1, health.incomplete.length), locale) });
    } else {
      heading = tr("cc5.results.nothing");
      text = tr("cc5.results.nothing.desc");
    }
  } else if (phase === "cleaning") {
    heading = tr("cc5.cleaning.title");
    text = tr(deletion.mode === "quarantine" ? "cc5.cleaning.subtitle" : `cc5.cleaning.subtitle.${deletion.mode}`);
  } else if (phase === "done") {
    const o = controller.current?.outcome;
    heading = !o || outcomeComplete(o) ? tr("cc5.done.title") : o.moved === 0 ? tr("cc5.done.none") : tr("cc5.done.partial");
    text = o
      ? [
          tr(o.mode === "quarantine" ? "cc5.done.moved" : `cc5.done.moved.${o.mode}`, {
            count: formatNumber(o.moved, locale),
            size: formatBytes(o.bytes_moved, locale),
          }),
          o.mode === "permanent" ? tr("cc5.done.freed", { size: formatBytes(o.bytes_freed, locale) }) : "",
          o.moved < o.requested
            ? tr("cc5.done.skipped", {
                count: formatNumber(o.requested - o.moved, locale),
                reasons: o.skipped.map((k) => `${formatNumber(k.count, locale)} ${t(`skip.${k.reason}`)}`).join(", "),
              })
            : "",
          o.warning ? tr("cc5.done.warning", { message: o.warning }) : "",
        ]
          .filter(Boolean)
          .join(" ")
      : "";
  } else if (phase === "cancelled") {
    heading = tr("cc5.cancelled.title");
    text = tr("cc5.cancelled.subtitle");
  } else if (phase === "error") {
    heading = tr("cc5.error.title");
    const err = controller.current?.lastError ?? scan.error;
    text = err instanceof Error ? err.message : err ? String(err) : "";
  }

  const modeText = deletion.error
    ? tr("cc5.mode.unknown", { message: deletion.error })
    : deletion.mode === "quarantine" && deletion.autoDays
      ? tr("cc5.mode.quarantine.auto", { days: deletion.autoDays })
      : tr(`cc5.mode.${deletion.mode}`);
  const selectedText =
    totals.count > 0
      ? tr("cc5.results.selected", { count: formatNumber(totals.count, locale), size: formatBytes(totals.bytes, locale) })
      : tr("cc5.results.noneSelected");

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && review && !confirming) {
      e.stopPropagation();
      setReview(null);
    }
  };

  const exec = phase === "cleaning" || phase === "done";
  const scene = exec ? "exec" : hasJunk ? (review ? "review" : "results") : phase;
  return (
    <Swap id={scene} level={exec || phase === "scanning" ? 1 : scene === "review" ? 3 : 2}>
    <section className={`cc5 cc5-${phase}${review ? " cc5-reviewing" : ""}`} aria-labelledby={review ? undefined : "cc5-heading"} aria-label={review ? tr("cc5.review.title") : undefined} onKeyDown={onKeyDown}>
      {demo && (
        <p className="cc5-demo" role="status">
          {t("app.demo")}
        </p>
      )}
      <p className="cc5-sr" aria-live="polite">
        {phase === "scanning" ? tr("cc5.sr.scanning") : hasJunk ? tr("cc5.results.title", { size: formatBytes(totalBytes, locale) }) : heading}
      </p>

      {hasJunk && review ? (
        <ReviewPanel
          active={review}
          onActive={setReview}
          groupsFiles={groupsFiles}
          selection={selection}
          onSelection={onSelection}
          selectedText={canClean ? `${selectedText} · ${modeText}` : selectedText}
          notice={notice}
          action={{ label: deletion.mode === "permanent" ? tr("cc5.btn.delete") : tr("cc5.btn.clean"), onClick: () => void onPrimary(), disabled: primaryDisabled, reason: disabledReason || undefined }}
          onIgnore={
            demo || storeCleaning
              ? undefined
              : (l) =>
                  void ignore(l.map((x) => x.id)).then(
                    () => setNotice(tr(l.length === 1 ? "mg.ignored.one" : "mg.ignored", { count: formatNumber(l.length, locale) })),
                    (e: unknown) => setNotice(e instanceof Error ? e.message : String(e)),
                  )
          }
          tr={tr}
          locale={locale}
        />
      ) : hasJunk ? (
        <div className="cc5-results">
          <h1 id="cc5-heading" className="cc5-rtitle mv">
            {tr("cc5.results.title", { size: formatBytes(totalBytes, locale) })}
          </h1>
          <div className="cc5-review-all mv">
          <button type="button" className="cc5-glass-btn" onClick={() => setReview(cards[0]?.firstGroup ?? null)}>
            {tr("cc5.results.reviewAll")}
          </button>
          {more}</div>
          <p className="cc5-info mv" aria-live="polite">
            <span className="cc5-info-sel">{selectedText}</span>
            {notice && (
              <span className="cc5-warn" role="alert">
                {notice}
              </span>
            )}
            {planExpired() && <span className="cc5-warn">{tr("cc5.results.expired")}</span>}
            {health?.partial && (
              <span className="cc5-warn">
                {t("cm.scan.partial", { count: formatNumber(Math.max(1, health.incomplete.length), locale) })}
              </span>
            )}
            {canClean && (
              <span className={`cc5-mode cc5-mode-${deletion.mode}`}>
                {modeText}{" "}
                <button type="button" className="cc5-link" onClick={() => go("settings")}>
                  {tr("cc5.mode.change")}
                </button>
              </span>
            )}
          </p>
          <ul className={`cc5-cards mv cc5-cards-n${Math.min(cardCount, 6)}`} style={{ "--mv-i": 1 } as CSSProperties} role="list">
            {cards.map((k, i) => (
              <ResultCard
                key={k.id}
                summary={k}
                big={cardCount < 3 || i === 0}
                onReview={() => setReview(k.firstGroup)}
                tr={tr}
                locale={locale}
              />
            ))}
            {showBin && <RecycleBinPanel card state={bin} blocked={binBlocked} tr={tr} locale={locale} />}
          </ul>
        </div>
      ) : exec ? (
        <ExecCard
          hero="cleanup"
          headingId="cc5-heading"
          done={phase === "done"}
          title={heading}
          text={text}
          historyTitle={t("exec.history", { module: tr("cc5.chrome.title") })}
          rows={planRows(sent.current, cleanSteps, phase === "done").map(({ plan, state, bytes }) => ({
            id: plan.group?.id ?? "other",
            label: tr(plan.group?.labelKey ?? "cc5.category.system_junk"),
            icon: plan.group ? groupIcon(plan.group) : iconSystemJunk,
            detail: formatBytes(state === "wait" ? plan.bytes : bytes, locale),
            state,
          }))}
          extra={phase === "done" && showBin && <RecycleBinPanel card={false} state={bin} blocked={binBlocked} tr={tr} locale={locale} />}
          actions={
            phase === "cleaning" ? (
              <button type="button" className="cc5-glass-btn" onClick={stopClean}>
                {t("cm.btn.stop")}
              </button>
            ) : (
              <>
                <button type="button" className="cc5-glass-btn" onClick={() => go("recovery")}>
                  {t("menu.quarantine")}
                </button>
                <button type="button" className="cc5-glass-btn cc5-white" onClick={startOver}>
                  {tr("cc5.done.close")}
                </button>
              </>
            )
          }
        />
      ) : phase === "scanning" ? (
        <section className="cm-intro" aria-busy="true">
          <ScanStage module="cleanup" titleId="cc5-heading" title={heading} text={<bdi title={current}>{current || text}</bdi>} />
        </section>
      ) : (
        <div className="cc5-stage">
          <h1 id="cc5-heading" className="cc5-stitle mv">
            {heading}
          </h1>
          <p className="cc5-stext mv">{text}</p>
          {phase === "results" && more}
          <div className="cc5-hero">
            <HeroImage module="cleanup" state="results" size={300} className="cc5-hero-img mv" />
          </div>
          {showBin && <RecycleBinPanel card={false} state={bin} blocked={binBlocked} tr={tr} locale={locale} />}
        </div>
      )}

      {phase === "scanning" ? (
        <ScanButton module="cleanup" label={t("cm.btn.stop")} onClick={cancelScan} progress={prog} />
      ) : exec || (hasJunk && review) ? null : hasJunk ? (
        <ScanButton
          module="cleanup"
          label={deletion.mode === "permanent" ? tr("cc5.btn.delete") : tr("cc5.btn.clean")}
          onClick={() => void onPrimary()}
          disabled={primaryDisabled}
          reason={disabledReason || undefined}
          className="cc5-run"
        />
      ) : (
        <ScanButton module="cleanup" label={t("cm.btn.scan")} onClick={() => void onPrimary()} disabled={!!engineDown} live={false} />
      )}

      {closeApps.dialog}
      {confirming && (
        <Dialog
          title={tr("cc5.confirm.title")}
          onClose={() => setConfirming(null)}
          actions={
            <>
              <button className="btn" onClick={() => setConfirming(null)}>
                {tr("cc5.confirm.cancel")}
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  const snap = confirming;
                  setConfirming(null);
                  // Garde-fous : même analyse, même mode, et exactement les mêmes fichiers.
                  const same =
                    report?.session_id === snap.session &&
                    deletion.mode === "permanent" &&
                    snap.ids.length === selection.size &&
                    snap.ids.every((id) => selection.has(id));
                  if (!same) return;
                  confirmed.current = snap.ids;
                  void controller.current?.clean();
                }}
              >
                {tr("cc5.confirm.go")}
              </button>
            </>
          }
        >
          <p>
            {tr("cc5.confirm.body", {
              count: formatNumber(confirming.count, locale),
              size: formatBytes(confirming.bytes, locale),
            })}
          </p>
        </Dialog>
      )}
    </section>
    </Swap>
  );
}

/** Carte vitrée d'une catégorie trouvée (kit : grande carte « Fichiers système », cartes empilées). */
function ResultCard({
  summary,
  big,
  onReview,
  tr,
  locale,
}: {
  summary: CategorySummary;
  big: boolean;
  onReview: () => void;
  tr: Tr;
  locale: "fr" | "en";
}) {
  const id = `cc5-card-${summary.id}`;
  const partial = summary.selectedCount !== summary.files.length;
  const group = CLEANUP_GROUPS.find((g) => g.id === summary.id);
  const icon = group ? groupIcon(group) : CATEGORY_ICON[summary.id as CleanupCategoryId];
  return (
    <li className={`cc5-card cc5-card-${summary.id}${big ? " cc5-card-big" : ""}`} aria-labelledby={id}>
      <h2 id={id} className="cc5-card-title">
        {tr(`cc5.card.${summary.id}`, { size: formatBytes(summary.bytes, locale) })}
      </h2>
      <p className="cc5-card-desc">{tr(`cc5.card.${summary.id}.desc`)}</p>
      {big && summary.id === "system_junk" ? (
        <div className="cc5-card-art" aria-hidden="true">
          <img src={iconSystemCache} alt="" draggable={false} />
          <img src={iconUserCache} alt="" draggable={false} />
          <img src={iconSystemLog} alt="" draggable={false} />
        </div>
      ) : big ? (
        <div className="cc5-card-art cc5-card-art-one" aria-hidden="true">
          <img src={icon} alt="" draggable={false} />
        </div>
      ) : (
        <img className="cc5-card-icon" src={icon} alt="" aria-hidden="true" draggable={false} />
      )}
      <div className="cc5-card-foot">
        <span className={`cc5-card-sel${partial ? " cc5-card-sel-partial" : ""}`}>
          {summary.selectedCount > 0
            ? tr("cc5.card.selected", {
                count: formatNumber(summary.selectedCount, locale),
                size: formatBytes(summary.selectedBytes, locale),
              })
            : tr("cc5.card.noneSelected")}
        </span>
        <button type="button" className="cc5-glass-btn" onClick={onReview}>
          {tr("cc5.results.review")}
        </button>
      </div>
    </li>
  );
}

/** Gestionnaire de nettoyage (démonstration, 4 min 16 s et 5 min 10 s) : groupes trouvés à gauche,
 *  fichiers rangés par dossier à droite. La case d'un dossier vaut pour tout son contenu. */
function ReviewPanel({
  active,
  onActive,
  groupsFiles,
  selection,
  onSelection,
  selectedText,
  action,
  notice,
  onIgnore,
  tr,
  locale,
}: {
  active: string;
  onActive: (id: string) => void;
  groupsFiles: Map<string, GroupFiles>;
  selection: Set<string>;
  onSelection: (s: Set<string>) => void;
  selectedText: string;
  action: ManagerProps["action"];
  notice: string | null;
  onIgnore: ManagerProps["onIgnore"];
  tr: Tr;
  locale: "fr" | "en";
}) {
  const g = CLEANUP_GROUPS.find((x) => x.id === active);
  const files = groupsFiles.get(active)?.files;
  const items = useMemo(
    () =>
      byFolder(files ?? [], (f: CandidateView) => f.display_path, (f, name) => ({
        id: f.id,
        name,
        size: f.size,
        date: f.modified,
        label: f.display_path,
      })),
    [files],
  );
  return (
    <Manager
      title={g ? tr(g.labelKey) : ""}
      text={g && tr(g.descriptionKey)}
      groups={{
        title: tr("cc5.review.title"),
        text: tr("cc5.review.pick"),
        active,
        onActive,
        list: CLEANUP_GROUPS.flatMap((x) => {
          const xf = groupsFiles.get(x.id);
          return xf?.files.length ? [{ id: x.id, name: tr(x.labelKey), icon: groupIcon(x), badge: formatBytes(xf.bytes, locale) }] : [];
        }),
      }}
      items={items}
      sorts={["size", "name", "date"]}
      selected={selection}
      onSelected={onSelection}
      empty={tr("cc5.group.empty")}
      summary={selectedText}
      head={
        notice && (
          <p className="mg-text" role="alert">
            {notice}
          </p>
        )
      }
      action={action}
      onIgnore={onIgnore}
    />
  );
}
