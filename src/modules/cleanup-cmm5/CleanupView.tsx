// Junk Cleanup CMM 5 — vue principale (3 phases + cleaning + done). Vague 3 fidélité CMM 5.
//
// Fidèle à CMM 5 (ui-specs-cmm5-complet.md §2) :
//   - Intro :   titre « Suppression des fichiers inutiles », sous-titre, CTA « Analyser »,
//               bloc de catégories (System Junk / Mail / Trash) en aperçu.
//   - Scan :    anneau 280 × 280, arc 389 ms EaseInEaseOut par événement (CMProgressIndicator,
//               `CABasicAnimation(strokeEnd)`, confirmé statique + dynamique §1.8/§2.2).
//               Sous-titre dynamique selon la catégorie courante (`scan.subtitle_system/mail/trash`).
//   - Results : 3 catégories CMM 5 → 17 groupes (12 System Junk + 3 Mail + 2 Trash) ; chaque
//               groupe = ligne icône • libellé • taille • case à cocher • bouton « Examiner ».
//               Pied : total sélectionné + bouton « Nettoyer · {size} ».
//   - Cleaning : vue intermédiaire (déplacement vers la quarantaine).
//   - Done :    résumé « {count} fichiers déplacés en quarantaine ({size}). Espace libéré : {size}. ».
//
// Règles projet appliquées :
//   - Aucune donnée simulée : les groupes sans `backendRuleIds` sont AFFICHÉS (pour la fidélité
//     visuelle CMM 5) mais désactivés, taille « — », motif visible (« Non disponible en alpha »
//     / « macOS uniquement »). Seuls les 3 groupes avec backend Windows (user_cache, app_caches,
//     crash_reports) peuvent être cochés et nettoyés.
//   - Bouton « Nettoyer » actif UNIQUEMENT si (a) au moins un item sélectionné, (b) backend
//     capable (`info.capabilities.cleanup`), (c) hors mode démo et sans erreur moteur.
//   - `prefers-reduced-motion` : transitions 150 ms, pas d'animation de ressort sur les items.
//
// Animations CMM (timings-dynamiques-cmm5.md + timing-analysis.md §3) :
//   - transition inter-phase : 490 ms EaseInEaseOut (fade + scale 0.97 ↔ 1).
//   - arc progression : 389 ms EaseInEaseOut par palier (`feed.follower.setTween`).
//   - entrée item résultats : ressort 500 ms damping 16 (CASpringAnimation, caItemIn),
//     stagger 60 ms par ligne (mesure vidéo §1 seg 5-7 → paliers entrée successifs).

import { ModuleIntro } from "../../cmm5/ModuleIntro";
import { useChrome } from "../../cmm5/chrome";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  ScanFeed,
  curves,
  strictScanFraction,
  useFrame,
  useReducedMotion,
} from "../../motion-engine";
import { useStore } from "../../app/store";
import { useI18n } from "../../i18n";
import { formatBytes, formatDate, formatNumber } from "../../lib/format";
import type { CandidateView, DeletionMode } from "../../bridge/types";
import { api } from "../../bridge/api";
import { Dialog } from "../../components/ui";
import {
  filesByGroup,
  groupState,
  selectionTotals,
  setMany,
  toggleOne,
  visibleSelection,
  type GroupFiles,
} from "./selection";
import {
  CLEANUP_CATEGORIES,
  CLEANUP_GROUPS,
  groupForRule,
  isGroupAvailable,
  type CleanupCategoryId,
} from "./groups";
import {
  createCleanupController,
  type CleanupController,
  type CleanupPhase,
} from "./controller";
import { HERO_DIAMETER, paintHero } from "../../smart-care/hero";
import { HeroImage, type HeroState } from "../../components/HeroImage";
import { CtaGlow } from "../../components/CtaGlow";
import { labelFor } from "./labels";
import "./cleanup.css";

/** Arc = `CABasicAnimation("strokeEnd")` de CMProgressIndicator, 0,389 s EaseInEaseOut. */
const STROKE_END_MS = 389;

export interface CleanupViewProps {
  className?: string;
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

/** Ramène les 7 phases Cleanup à l'un des 3 états visuels du hero CMM 5. */
function toHeroState(p: CleanupPhase): HeroState {
  if (p === "scanning" || p === "cleaning") return "scanning";
  if (p === "results" || p === "done") return "results";
  // intro / cancelled / error : illustration d'intro (état calme).
  return "intro";
}

export function CleanupView(_props: CleanupViewProps = {}) {
  const { t, locale } = useI18n();
  // `t()` du dictionnaire officiel prime ; sinon on retombe sur labels.ts (clés `cc5.*`).
  const tr = (key: string, vars?: Record<string, string | number>): string => {
    const viaDict = t(key, vars);
    return viaDict === key ? labelFor(key, locale, vars) : viaDict;
  };

  const { startScan, cancelScan, clean: cleanApi, info, demo, scan, go, setSelection, planExpired } = useStore();
  const reduced = useReducedMotion();

  const feed = useMemo(() => {
    const f = new ScanFeed();
    f.fraction = (ev) => strictScanFraction(ev) ?? 0;
    f.follower.setTween({ durationMs: STROKE_END_MS, easing: curves.inOut });
    return f;
  }, []);

  const [phase, setPhase] = useState<CleanupPhase>("intro");
  const [known, setKnown] = useState(false);
  const controller = useRef<CleanupController | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engineDown = info.engine_error;
  const canClean = info.capabilities.cleanup && !demo && !engineDown;
  useChrome({ rail: false, bg: phase === "intro" ? "intro" : "results" });

  // Les pilotes changent d'identité à chaque nouveau rapport ou sélection : on les lit par
  // référence pour que le contrôleur (et sa phase) survive à ces changements.
  // Mode de suppression lu dans les Réglages à l'ouverture de la vue ; c'est CE mode, affiché
  // sous le bouton, qui est transmis au moteur (jamais relu au moment de l'exécution).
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
      // Réglages illisibles : repli sur la quarantaine (restaurable), affiché sous le bouton.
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
  }, []);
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
        setKnown(false);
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
  // au lieu de demander une seconde analyse.
  const adoptable = phase === "intro" && scan.status === "done" && !!scan.report && !planExpired();
  useEffect(() => {
    if (!adoptable || !scan.report) return;
    controller.current?.adopt({ candidates: scan.report.candidates.length, bytes: scan.report.total_bytes });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adoptable]);

  // Peinture de l'anneau (uniquement en phase scanning).
  useFrame(
    (_dt, now) => {
      const c = canvas.current;
      if (!c) return;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      const reliable = !!feed.last && strictScanFraction(feed.last) !== null;
      if (reliable && !known) setKnown(true);
      const styles = getComputedStyle(c.parentElement ?? c);
      paintHero(
        ctx,
        {
          progress: feed.display,
          tMs: now,
          indeterminate: !reliable,
          reduced,
          accent: styles.getPropertyValue("--accent").trim() || "#2dd4bf",
          accentSoft: styles.getPropertyValue("--accent-soft").trim() || "rgba(45,212,191,0.12)",
          text: styles.getPropertyValue("--text").trim() || "#e8edf5",
          textMuted: styles.getPropertyValue("--text-muted").trim() || "#9aa6ba",
        },
        HERO_DIAMETER,
      );
    },
    phase === "scanning",
  );

  // Peinture hors-scan : image statique une fois.
  useEffect(() => {
    if (phase === "scanning") return;
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const styles = getComputedStyle(c.parentElement ?? c);
    paintHero(
      ctx,
      {
        progress: phase === "results" || phase === "done" ? 1 : 0,
        tMs: 0,
        indeterminate: false,
        reduced: true,
        accent: styles.getPropertyValue("--accent").trim() || "#2dd4bf",
        accentSoft: styles.getPropertyValue("--accent-soft").trim() || "rgba(45,212,191,0.12)",
        text: styles.getPropertyValue("--text").trim() || "#e8edf5",
        textMuted: styles.getPropertyValue("--text-muted").trim() || "#9aa6ba",
      },
      HERO_DIAMETER,
    );
  }, [phase]);

  // Résultats = fichiers réels de l'analyse, rangés par groupe. La sélection (identifiants de
  // fichiers) vit dans le store : c'est EXACTEMENT ce que `cleanup_execute` recevra.
  const report = phase === "results" ? scan.report : null;
  const groupsFiles = useMemo(() => filesByGroup(report), [report]);
  const selection = useMemo(() => visibleSelection(scan.selection, groupsFiles), [scan.selection, groupsFiles]);
  const totals = useMemo(() => selectionTotals(selection, groupsFiles), [selection, groupsFiles]);
  const totalBytes = useMemo(() => {
    let n = 0;
    for (const g of groupsFiles.values()) n += g.bytes;
    return n;
  }, [groupsFiles]);
  const selectedBytes = totals.bytes;
  // Le store ne doit contenir que des fichiers affichés (une règle sans groupe ne part jamais).
  useEffect(() => {
    if (report && selection.size !== scan.selection.size) setSelection(selection);
  }, [report, selection, scan.selection, setSelection]);

  const onPrimary = () => {
    const c = controller.current;
    if (!c || engineDown) return;
    if (phase === "results" && totalBytes > 0) {
      if (!deletion.ready) return;
      if (deletion.mode === "permanent") {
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
    }
    else if (phase === "results") {
      c.reset();
      void c.scan();
    }
    else if (phase === "done" || phase === "cancelled" || phase === "error") c.reset();
    else void c.scan();
  };

  // En-tête (titre + sous-titre + mini-CTA).
  let heading = tr("cc5.intro.title");
  let text = tr("cc5.intro.subtitle");
  let cta = tr("cc5.intro.cta");
  if (engineDown) {
    heading = tr("cc5.error.title");
    text = tr("cc5.unavailable.engine", { message: engineDown });
    cta = "";
  } else if (phase === "scanning") {
    heading = tr("cc5.scan.title");
    text = subtitleForRule(feed.last?.rule_id, locale);
    cta = "";
  } else if (phase === "results") {
    heading =
      totalBytes > 0
        ? tr("cc5.results.header", { size: formatBytes(totalBytes, locale) })
        : tr("cc5.results.nothing");
    text = totalBytes > 0 ? "" : tr("cc5.results.nothing.desc");
    cta =
      totalBytes > 0 && totals.count > 0
        ? deletion.mode === "permanent"
          ? tr("cc5.confirm.permanent", { size: formatBytes(selectedBytes, locale) })
          : tr("cc5.results.cleanWithSize", { size: formatBytes(selectedBytes, locale) })
        : tr("cc5.results.restart");
  } else if (phase === "cleaning") {
    heading = tr("cc5.cleaning.title");
    text = tr(deletion.mode === "quarantine" ? "cc5.cleaning.subtitle" : `cc5.cleaning.subtitle.${deletion.mode}`);
    cta = "";
  } else if (phase === "done") {
    const o = controller.current?.outcome;
    heading = !o || o.moved === o.requested ? tr("cc5.done.title") : o.moved === 0 ? tr("cc5.done.none") : tr("cc5.done.partial");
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
    cta = tr("cc5.done.restart");
  } else if (phase === "cancelled") {
    heading = tr("cc5.cancelled.title");
    text = tr("cc5.cancelled.subtitle");
    cta = tr("cc5.intro.cta");
  } else if (phase === "error") {
    heading = tr("cc5.error.title");
    const err = controller.current?.lastError ?? scan.error;
    text = err instanceof Error ? err.message : err ? String(err) : "";
    cta = tr("cc5.intro.cta");
  }

  const percent =
    phase === "scanning"
      ? known
        ? `${Math.floor(Math.min(0.99, feed.display) * 100)} %`
        : "—"
      : phase === "results" || phase === "done"
        ? "100 %"
        : "";

  const subLabel =
    phase === "scanning" ? (feed.last?.current ?? feed.last?.rule_id ?? "") : "";

  const primaryDisabled =
    !!engineDown ||
    (phase === "results" && totalBytes > 0 && (totals.count === 0 || !canClean || planExpired() || !deletion.ready));

  const cleanDisabledReason =
    phase === "results" && totalBytes > 0 && !canClean
      ? demo
        ? tr("cc5.unavailable.demo")
        : tr("cc5.unavailable.cleanup")
      : "";

  // Accueil : gabarit CMM 5 commun (kit presse `cmm.cleanup.intro.jpg`), bouton réel.
  if (phase === "intro" && !engineDown) {
    return (
      <ModuleIntro
        module="cleanup"
        demo={demo ? t("app.demo") : null}
        button={{ label: t("cm.btn.scan"), onClick: onPrimary, disabled: primaryDisabled }}
      />
    );
  }

  return (
    <section className={`cc5 cc5-${phase}`} aria-labelledby="cc5-heading">
      <div className="cc5-bg" aria-hidden="true" />
      {demo && (
        <div className="cc5-demo" title={t("app.demo")}>
          {t("app.demo")}
        </div>
      )}
      <div className="cc5-stage">
        <div className="cc5-caption" key={phase}>
          <h1 id="cc5-heading">{heading}</h1>
          {text && <p>{text}</p>}
        </div>
        <p className="cc5-sr" aria-live="polite">
          {phase === "scanning" ? tr("cc5.sr.scanning") : phase === "intro" ? "" : heading}
        </p>

        {(phase === "intro" ||
          phase === "scanning" ||
          phase === "cleaning" ||
          phase === "cancelled" ||
          phase === "error" ||
          phase === "done") && (
          <div className="cc5-ring">
            <HeroImage module="cleanup" state={toHeroState(phase)} size={HERO_DIAMETER} />
            <canvas ref={canvas} className="cc5-canvas" aria-hidden="true" />
            <div className="cc5-center">
              {percent && <span className="cc5-percent">{percent}</span>}
              {subLabel && <span className="cc5-sublabel">{subLabel}</span>}
            </div>
          </div>
        )}

        <div className="cc5-actions">
          {phase === "scanning" ? (
            <button
              type="button"
              className="cc5-cta cc5-cta-secondary"
              onClick={cancelScan}
            >
              {tr("cc5.scan.stop")}
            </button>
          ) : phase === "cleaning" ? null : (
            cta && (
              <CtaGlow active={phase === "intro"}>
                <button
                  type="button"
                  className="cc5-cta"
                  onClick={onPrimary}
                  disabled={primaryDisabled}
                >
                  {cta}
                </button>
              </CtaGlow>
            )
          )}
          {phase === "done" && (
            <button
              type="button"
              className="cc5-cta cc5-cta-secondary"
              onClick={() => go("recovery")}
            >
              {t("nav.recovery")}
            </button>
          )}
        </div>

        {cleanDisabledReason && (
          <p className="cc5-disabled-note" role="note">
            {cleanDisabledReason}
          </p>
        )}

        {phase === "results" && totalBytes > 0 && !cleanDisabledReason && (
          <p className={`cc5-mode cc5-mode-${deletion.mode}`} role="note">
            {deletion.error
              ? tr("cc5.mode.unknown", { message: deletion.error })
              : deletion.mode === "quarantine" && deletion.autoDays
                ? tr("cc5.mode.quarantine.auto", { days: deletion.autoDays })
                : tr(`cc5.mode.${deletion.mode}`)}{" "}
            <button type="button" className="cc5-link" onClick={() => go("settings")}>
              {tr("cc5.mode.change")}
            </button>
          </p>
        )}

        {phase === "results" && totalBytes > 0 && (
          <p className="cc5-selected" aria-live="polite">
            {totals.count > 0
              ? tr("cc5.results.selected", {
                  count: formatNumber(totals.count, locale),
                  size: formatBytes(totals.bytes, locale),
                })
              : tr("cc5.results.noneSelected")}
          </p>
        )}

        {phase === "results" && (
          <div className="cc5-categories">
            {CLEANUP_CATEGORIES.map((cat) => (
              <CategoryBlock
                key={cat.id}
                catId={cat.id}
                catTitle={tr(cat.titleKey)}
                groupsFiles={groupsFiles}
                selection={selection}
                onSelection={onSelection}
                tr={tr}
                locale={locale}
              />
            ))}
          </div>
        )}
      </div>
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
  );
}

function CategoryBlock({
  catId,
  catTitle,
  groupsFiles,
  selection,
  onSelection,
  tr,
  locale,
}: {
  catId: CleanupCategoryId;
  catTitle: string;
  groupsFiles: Map<string, GroupFiles>;
  selection: Set<string>;
  onSelection: (s: Set<string>) => void;
  tr: (k: string, v?: Record<string, string | number>) => string;
  locale: "fr" | "en";
}) {
  const groups = CLEANUP_GROUPS.filter((g) => g.category === catId);
  const availableCount = groups.filter((g) => isGroupAvailable(g)).length;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="cc5-cat" aria-label={catTitle}>
      <header className="cc5-cat-head">
        <h2 className="cc5-cat-title">{catTitle}</h2>
        <span className="cc5-cat-count">
          {availableCount}/{groups.length}
        </span>
      </header>
      <ul className="cc5-groups" role="list">
        {groups.map((g, i) => {
          const gf = groupsFiles.get(g.id);
          const avail = isGroupAvailable(g);
          const hasData = avail && !!gf && gf.files.length > 0;
          const state = gf ? groupState(gf.files, selection) : "none";
          const label = tr(g.labelKey);
          const desc = tr(g.descriptionKey);
          const expanded = hasData && open === g.id;
          const sizeText = hasData ? formatBytes(gf!.bytes, locale) : avail ? "0" : "—";
          const metaText = hasData
            ? tr("cc5.group.files", {
                count: formatNumber(gf!.files.length, locale),
                size: formatBytes(gf!.bytes, locale),
              })
            : avail
              ? tr("cc5.group.empty")
              : tr(g.reasonKey ?? "cc5.unavailable.alpha");
          const listId = `cc5-files-${g.id}`;
          return (
            <li
              key={g.id}
              className={`cc5-group${hasData ? "" : " cc5-group-empty"}${avail ? "" : " cc5-group-unavailable"}${expanded ? " cc5-group-open" : ""}`}
              style={{ "--cc5-i": String(i) } as CSSProperties}
            >
              <TriCheckbox
                className="cc5-check"
                label={label}
                state={state}
                disabled={!hasData}
                onChange={() => onSelection(setMany(selection, gf!.files, state !== "all"))}
              />
              <div className="cc5-group-body">
                <div className="cc5-group-title-row">
                  <span className="cc5-group-title">{label}</span>
                  {!avail && (
                    <span className="cc5-pill" title={metaText}>
                      {tr(g.reasonKey ?? "cc5.unavailable.alpha")}
                    </span>
                  )}
                </div>
                <span className="cc5-group-desc">{desc}</span>
                <span className="cc5-group-meta">{metaText}</span>
              </div>
              <div className="cc5-group-side">
                <span className="cc5-group-size" aria-hidden="true">
                  {sizeText}
                </span>
                {hasData && (
                  <button
                    type="button"
                    className="cc5-review"
                    aria-expanded={expanded}
                    aria-controls={listId}
                    onClick={() => setOpen(expanded ? null : g.id)}
                  >
                    {tr(expanded ? "cc5.results.hide" : "cc5.results.review")}
                  </button>
                )}
              </div>
              {expanded && (
                <FileList
                  id={listId}
                  files={gf!.files}
                  selection={selection}
                  onSelection={onSelection}
                  tr={tr}
                  locale={locale}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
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
  tr: (k: string, v?: Record<string, string | number>) => string;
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
        <button type="button" className="cc5-more" onClick={() => setShown((n) => n + PAGE)}>
          {tr("cc5.results.more", { count: formatNumber(Math.min(PAGE, rest), locale), rest: formatNumber(rest, locale) })}
        </button>
      )}
    </div>
  );
}
