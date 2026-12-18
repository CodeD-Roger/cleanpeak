// Nettoyage CMM 5 — vue principale : accueil, analyse, résultats, examen, nettoyage, fin.
//
// Fidélité (kit presse 2026-12-18, `cmm.cleanup.intro.jpg` / `cmm.cleanup.result.jpg`, vidéo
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
// Mouvement : jetons de src/cmm5/tokens.css (passent à 0 avec prefers-reduced-motion) — titre
// des résultats 300 ms (0.4,0,0.2,1), grille 200 ms ease-out, changement d'écran 490 ms,
// arc du bouton par paliers 400 ms ease-out.
//
// Règles projet : bouton actif = fonction réelle (sinon désactivé avec motif), aucun chiffre
// inventé (une catégorie sans fichier n'a pas de carte), aucune erreur avalée (erreur d'analyse,
// de nettoyage ou de lecture des Réglages affichée).

import { outcomeComplete, scanHealth } from "../../app/scanHealth";
import { ModuleIntro } from "../../cmm5/ModuleIntro";
import { ScanButton } from "../../cmm5/ScanButton";
import { useChrome, type ChromeSpec } from "../../cmm5/chrome";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { ScanFeed, curves, strictScanFraction, useFrame } from "../../motion-engine";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { formatBytes, formatDate, formatNumber } from "../../lib/format";
import type { CandidateView, DeletionMode } from "../../bridge/types";
import { api } from "../../bridge/api";
import { Dialog } from "../../components/ui";
import {
  filesByGroup,
  resultCards,
  groupState,
  selectionTotals,
  setMany,
  toggleOne,
  visibleSelection,
  type CategorySummary,
  type GroupFiles,
} from "./selection";
import {
  CLEANUP_CATEGORIES,
  CLEANUP_GROUPS,
  groupForRule,
  isGroupAvailable,
  type CleanupCategoryId,
  type CleanupGroup,
} from "./groups";
import { createCleanupController, type CleanupController, type CleanupPhase } from "./controller";
import { ScanHero, Swap } from "../../cmm5/Swap";
import { HeroImage } from "../../components/HeroImage";
import { labelFor } from "./labels";
import { RecycleBinPanel, binVisible, useRecycleBin } from "./RecycleBin";
import iconSystemJunk from "./assets/system-junk.png";
import iconMail from "./assets/mail-attachments.png";
import iconTrash from "./assets/trash-bins.png";
import iconSystemCache from "./assets/system-cache.png";
import iconUserCache from "./assets/user-cache.png";
import iconSystemLog from "./assets/system-log.png";
import iconUserLog from "./assets/user-log.png";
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

/** Pictogramme d'un groupe (bundle CMM 5, `JunkCleanupModule`) ; repli : celui de la catégorie. */
function groupIcon(g: CleanupGroup): string {
  switch (g.id) {
    case "system_junk_user_cache":
      return iconUserCache;
    case "system_junk_system_cache":
    case "system_junk_app_caches":
    case "system_junk_browser_caches":
      return iconSystemCache;
    case "system_junk_log_files":
      return iconSystemLog;
    case "system_junk_crash_reports":
      return iconUserLog;
    default:
      return CATEGORY_ICON[g.category];
  }
}

/** Sous-titre CMM 5 par catégorie en cours (spec §2.5). */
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

  const { startScan, cancelScan, clean: cleanApi, cleaning: storeCleaning, freshDeletionMode, route, info, demo, scan, go, setSelection, planExpired } = useStore();

  const feed = useMemo(() => {
    const f = new ScanFeed();
    f.fraction = (ev) => strictScanFraction(ev) ?? 0;
    f.follower.setTween({ durationMs: STROKE_END_MS, easing: curves.inOut });
    return f;
  }, []);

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

  // Analyse déjà terminée ailleurs (Smart Care) et encore valable : on affiche ses résultats
  // au lieu de demander une seconde analyse. Sauf si l'utilisateur vient de « Recommencer » sur
  // CE rapport : on ne le lui remet pas sous les yeux.
  const dismissed = useRef<string | null>(null);
  const adoptable =
    phase === "intro" &&
    scan.status === "done" &&
    !!scan.report &&
    scan.report.session_id !== dismissed.current &&
    !planExpired();
  useEffect(() => {
    if (!adoptable || !scan.report) return;
    controller.current?.adopt({ candidates: scan.report.candidates.length, bytes: scan.report.total_bytes });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adoptable]);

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
  const sent = useRef<CategorySummary[]>([]);
  if (phase === "results") sent.current = cards.filter((c) => c.selectedCount > 0);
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
    if (scan.report) dismissed.current = scan.report.session_id;
    c.reset();
  };
  const closeReview = useCallback(() => setReview(null), []);

  // Habillage de fenêtre : rail + barre de titre hors accueil (kit `cmm.cleanup.result.jpg`).
  const back: ChromeSpec["back"] =
    phase === "results" && review
      ? { label: tr("cc5.review.back"), onClick: closeReview, icon: "chevron" }
      : phase === "results" || phase === "done" || phase === "cancelled" || phase === "error"
        ? { label: tr("cm.startOver"), onClick: startOver, icon: "chevron" }
        : undefined;
  useChrome({
    rail: phase !== "intro",
    bg: phase === "intro" ? "intro" : "results",
    sheet: phase === "results" && !!review,
    title: phase !== "intro" ? tr("cc5.chrome.title") : undefined,
    back,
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

  const onPrimary = async () => {
    const c = controller.current;
    if (!c || engineDown) return;
    if (hasJunk) {
      if (!deletion.ready || storeCleaning) return;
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
      if (scan.report) dismissed.current = scan.report.session_id;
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

  // Accueil : gabarit CMM 5 commun (kit presse `cmm.cleanup.intro.jpg`), bouton réel. Moteur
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
    <section className={`cc5 cc5-${phase}${review ? " cc5-reviewing" : ""}`} aria-labelledby="cc5-heading" onKeyDown={onKeyDown}>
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
          tr={tr}
          locale={locale}
        />
      ) : hasJunk ? (
        <div className="cc5-results">
          <h1 id="cc5-heading" className="cc5-rtitle mv">
            {tr("cc5.results.title", { size: formatBytes(totalBytes, locale) })}
          </h1>
          <button type="button" className="cc5-glass-btn cc5-review-all mv" onClick={() => setReview(cards[0]?.firstGroup ?? null)}>
            {tr("cc5.results.reviewAll")}
          </button>
          <p className="cc5-info mv" aria-live="polite">
            <span className="cc5-info-sel">{selectedText}</span>
            {notice && (
              <span className="cc5-warn" role="alert">
                {notice}
              </span>
            )}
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
          done={phase === "done"}
          title={heading}
          text={text}
          rows={sent.current}
          tr={tr}
          locale={locale}
          extra={phase === "done" && showBin && <RecycleBinPanel card={false} state={bin} blocked={binBlocked} tr={tr} locale={locale} />}
          actions={
            phase === "done" && (
              <>
                <button type="button" className="cc5-glass-btn" onClick={() => go("recovery")}>
                  {t("cm.sc.viewLog")}
                </button>
                <button type="button" className="cc5-glass-btn cc5-white" onClick={startOver}>
                  {tr("cc5.done.close")}
                </button>
              </>
            )
          }
        />
      ) : (
        <div className="cc5-stage">
          <h1 id="cc5-heading" className="cc5-stitle mv">
            {heading}
          </h1>
          <p className="cc5-stext mv">{text}</p>
          <div className="cc5-hero">
            {phase === "scanning" ? (
              <ScanHero module="cleanup" className="cc5-hero-img" />
            ) : (
              <HeroImage module="cleanup" state="results" size={300} className="cc5-hero-img mv" />
            )}
          </div>
          {phase === "scanning" && (
            <p className="cc5-current mv" title={current}>
              <bdi>{current}</bdi>
            </p>
          )}
          {showBin && <RecycleBinPanel card={false} state={bin} blocked={binBlocked} tr={tr} locale={locale} />}
        </div>
      )}

      {phase === "scanning" ? (
        <ScanButton module="cleanup" label={t("cm.btn.stop")} onClick={cancelScan} progress={prog} />
      ) : exec ? null : hasJunk ? (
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

/** Carte d'exécution (démonstration, 5 min 10 s) : petite illustration à gauche, ce qui part à
 *  droite ; à la fin l'illustration grandit et déborde de la carte, le bilan remplace la liste.
 *  Le moteur ne rend compte qu'à la fin : les lignes tournent, sans pourcentage inventé. */
function ExecCard({
  done,
  title,
  text,
  rows,
  actions,
  extra,
  tr,
  locale,
}: {
  done: boolean;
  title: string;
  text: string;
  rows: CategorySummary[];
  actions: ReactNode;
  extra: ReactNode;
  tr: Tr;
  locale: "fr" | "en";
}) {
  const more = rows.length - 5;
  return (
    <div className={`cc5-exec mv${done ? " cc5-exec-done" : ""}`} data-exec>
      <div className="cc5-exec-glass" aria-hidden="true" />
      <div className="cc5-exec-art" aria-hidden="true">
        <HeroImage module="cleanup" state="intro" size={190} />
      </div>
      <div className="cc5-exec-body" key={done ? "done" : "run"}>
        <h1 id="cc5-heading">{title}</h1>
        <p>{text}</p>
        {done ? (
          extra
        ) : (
          <ul role="list">
            {rows.slice(0, 5).map((r) => {
              const g = CLEANUP_GROUPS.find((x) => x.id === r.id);
              return (
                <li key={r.id}>
                  <img src={g ? groupIcon(g) : CATEGORY_ICON[r.id as CleanupCategoryId]} alt="" draggable={false} />
                  <span>{g ? tr(g.labelKey) : tr(`cc5.card.${r.id}`, { size: "" })}</span>
                  <small>{formatBytes(r.selectedBytes, locale)}</small>
                  <i className="cc5-exec-pie" aria-hidden="true" />
                </li>
              );
            })}
            {more > 0 && <li className="cc5-exec-more">{tr("cc5.exec.more", { count: more })}</li>}
          </ul>
        )}
      </div>
      {actions && <div className="cc5-exec-foot">{actions}</div>}
    </div>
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

/** Examen détaillé : groupes à gauche, fichiers du groupe actif à droite (chacun cochable). */
function ReviewPanel({
  active,
  onActive,
  groupsFiles,
  selection,
  onSelection,
  selectedText,
  tr,
  locale,
}: {
  active: string;
  onActive: (id: string) => void;
  groupsFiles: Map<string, GroupFiles>;
  selection: Set<string>;
  onSelection: (s: Set<string>) => void;
  selectedText: string;
  tr: Tr;
  locale: "fr" | "en";
}) {
  const g = CLEANUP_GROUPS.find((x) => x.id === active) ?? null;
  const gf = g ? groupsFiles.get(g.id) : undefined;
  const hasData = !!gf && gf.files.length > 0;
  const state = gf ? groupState(gf.files, selection) : "none";
  const listId = `cc5-files-${active}`;
  return (
    <div className="cc5-review cm-sheet" data-sheet>
      <aside className="cc5-rv-side">
        <h1 id="cc5-heading" className="cc5-rv-title">
          {tr("cc5.review.title")}
        </h1>
        <p className="cc5-rv-total" aria-live="polite">
          {selectedText}
        </p>
        <div className="cc5-rv-groups">
          {CLEANUP_CATEGORIES.map((cat) => (
            <section key={cat.id} className="cc5-rv-cat" aria-label={tr(cat.titleKey)}>
              <h2 className="cc5-rv-cat-title">{tr(cat.titleKey)}</h2>
              <ul role="list">
                {CLEANUP_GROUPS.filter((x) => x.category === cat.id).map((x) => {
                  const xf = groupsFiles.get(x.id);
                  const avail = isGroupAvailable(x);
                  const data = avail && !!xf && xf.files.length > 0;
                  const label = tr(x.labelKey);
                  return (
                    <li
                      key={x.id}
                      className={`cc5-rv-row${x.id === active ? " cc5-rv-row-on" : ""}${data ? "" : " cc5-rv-row-empty"}${avail ? "" : " cc5-rv-row-na"}`}
                    >
                      <TriCheckbox
                        className="cc5-check"
                        label={label}
                        state={xf ? groupState(xf.files, selection) : "none"}
                        disabled={!data}
                        onChange={() => {
                          if (!xf) return;
                          onSelection(setMany(selection, xf.files, groupState(xf.files, selection) !== "all"));
                        }}
                      />
                      <button
                        type="button"
                        className="cc5-rv-pick"
                        aria-current={x.id === active ? "true" : undefined}
                        onClick={() => onActive(x.id)}
                      >
                        <img src={groupIcon(x)} alt="" aria-hidden="true" draggable={false} />
                        <span className="cc5-rv-label">{label}</span>
                        {/* Groupe sans analyse sous Windows : « — », motif en infobulle et à droite. */}
                        <span className="cc5-rv-size" title={avail ? undefined : tr(x.reasonKey ?? "cc5.unavailable.alpha")}>
                          {data ? formatBytes(xf!.bytes, locale) : avail ? "0" : "—"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </aside>
      <div className="cc5-rv-main">
        {g ? (
          <>
            <header className="cc5-rv-head">
              <img src={groupIcon(g)} alt="" aria-hidden="true" draggable={false} />
              <div>
                <h2 className="cc5-rv-gtitle">{tr(g.labelKey)}</h2>
                <p className="cc5-rv-gdesc">{tr(g.descriptionKey)}</p>
                <p className="cc5-rv-gmeta">
                  {hasData
                    ? tr("cc5.group.files", {
                        count: formatNumber(gf!.files.length, locale),
                        size: formatBytes(gf!.bytes, locale),
                      })
                    : isGroupAvailable(g)
                      ? tr("cc5.group.empty")
                      : tr(g.reasonKey ?? "cc5.unavailable.alpha")}
                </p>
              </div>
              {hasData && (
                <label className="cc5-rv-all">
                  <TriCheckbox
                    className="cc5-check"
                    label={tr("cc5.review.all")}
                    state={state}
                    disabled={false}
                    onChange={() => onSelection(setMany(selection, gf!.files, state !== "all"))}
                  />
                  <span aria-hidden="true">{tr("cc5.review.all")}</span>
                </label>
              )}
            </header>
            {hasData && (
              <FileList key={active} id={listId} files={gf!.files} selection={selection} onSelection={onSelection} tr={tr} locale={locale} />
            )}
          </>
        ) : (
          <p className="cc5-rv-gdesc">{tr("cc5.review.pick")}</p>
        )}
      </div>
    </div>
  );
}

/** Case à cocher à trois états (toutes / certaines / aucune) : `indeterminate` n'existe qu'en DOM. */
function TriCheckbox({
  className,
  label,
  state,
  disabled,
  onChange,
}: {
  className: string;
  label: string;
  state: "all" | "some" | "none";
  disabled: boolean;
  onChange: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === "some";
  }, [state]);
  return (
    <input
      ref={ref}
      type="checkbox"
      className={className}
      aria-label={label}
      aria-checked={state === "some" ? "mixed" : state === "all"}
      checked={state === "all"}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

/** Une page = 200 lignes : une analyse de 30 000 fichiers temporaires reste fluide. */
const PAGE = 200;

function FileList({
  id,
  files,
  selection,
  onSelection,
  tr,
  locale,
}: {
  id: string;
  files: readonly CandidateView[];
  selection: Set<string>;
  onSelection: (s: Set<string>) => void;
  tr: Tr;
  locale: "fr" | "en";
}) {
  const [shown, setShown] = useState(PAGE);
  const rest = files.length - shown;
  return (
    <div className="cc5-files" id={id}>
      <ul role="list">
        {files.slice(0, shown).map((f) => (
          <li key={f.id} className="cc5-file">
            <label>
              <input
                type="checkbox"
                className="cc5-check cc5-check-sm"
                checked={selection.has(f.id)}
                onChange={() => onSelection(toggleOne(selection, f.id))}
              />
              <span className="cc5-file-path" title={f.display_path}>
                <bdi>{f.display_path}</bdi>
              </span>
            </label>
            <span className="cc5-file-date">{formatDate(f.modified, locale)}</span>
            <span className="cc5-file-size">{formatBytes(f.size, locale)}</span>
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <button type="button" className="cc5-glass-btn cc5-more" onClick={() => setShown((n) => n + PAGE)}>
          {tr("cc5.results.more", { count: formatNumber(Math.min(PAGE, rest), locale), rest: formatNumber(rest, locale) })}
        </button>
      )}
    </div>
  );
}
