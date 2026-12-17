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
import { formatBytes, formatNumber } from "../../lib/format";
import {
  CLEANUP_CATEGORIES,
  CLEANUP_GROUPS,
  groupForRule,
  isGroupAvailable,
  type CleanupCategoryId,
  type CleanupGroup,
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

/** Agrège les compteurs backend (`feed.results`) par groupe CMM 5. */
function aggregate(
  feed: ScanFeed,
): Map<string, { bytes: number; candidates: number; files: number }> {
  const out = new Map<string, { bytes: number; candidates: number; files: number }>();
  for (const [ruleId, r] of Object.entries(feed.results)) {
    const g = groupForRule(ruleId);
    if (!g) continue;
    const cur = out.get(g.id) ?? { bytes: 0, candidates: 0, files: 0 };
    cur.bytes += r.bytes;
    cur.candidates += r.candidates;
    cur.files += r.files;
    out.set(g.id, cur);
  }
  return out;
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

  const { startScan, cancelScan, clean: cleanApi, info, demo, scan, go } = useStore();
  const reduced = useReducedMotion();

  const feed = useMemo(() => {
    const f = new ScanFeed();
    f.fraction = (ev) => strictScanFraction(ev) ?? 0;
    f.follower.setTween({ durationMs: STROKE_END_MS, easing: curves.inOut });
    return f;
  }, []);

  const [phase, setPhase] = useState<CleanupPhase>("intro");
  const [known, setKnown] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const controller = useRef<CleanupController | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engineDown = info.engine_error;
  const canClean = info.capabilities.cleanup && !demo && !engineDown;

  useEffect(() => {
    const c = createCleanupController({
      feed,
      scanDriver: (onEvent) => startScan(onEvent),
      cleanDriver: () => cleanApi(),
      onPhase: (p) => {
        setPhase(p);
        setKnown(false);
        // Au début d'une analyse ou d'un reset, la sélection repart à zéro.
        if (p === "intro" || p === "scanning") setSelected(new Set());
      },
    });
    controller.current = c;
    return () => {
      c.dispose();
      controller.current = null;
    };
  }, [feed, startScan, cleanApi]);

  // Reprise si une analyse d'un autre module tourne déjà au montage.
  const resuming = scan.status === "running" && phase === "intro";
  useEffect(() => {
    if (resuming) void controller.current?.scan();
  }, [resuming]);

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

  const aggregated = useMemo(() => aggregate(feed), [feed, scan.progress, phase]);

  const totalBytes = useMemo(() => {
    let n = 0;
    for (const v of aggregated.values()) n += v.bytes;
    return n;
  }, [aggregated]);

  const selectedBytes = useMemo(() => {
    let n = 0;
    for (const id of selected) n += aggregated.get(id)?.bytes ?? 0;
    return n;
  }, [selected, aggregated]);

  // Sélection par défaut au passage en `results` : tous les groupes disponibles ET non vides.
  useEffect(() => {
    if (phase !== "results") return;
    const next = new Set<string>();
    for (const g of CLEANUP_GROUPS) {
      if (!isGroupAvailable(g)) continue;
      const a = aggregated.get(g.id);
      if (a && a.candidates > 0) next.add(g.id);
    }
    setSelected(next);
    // On ne veut PAS écraser la sélection utilisateur à chaque changement de aggregated,
    // seulement au passage en results.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const toggleGroup = (g: CleanupGroup) => {
    if (!isGroupAvailable(g)) return;
    const a = aggregated.get(g.id);
    if (!a || a.candidates === 0) return;
    setSelected((cur) => {
      const n = new Set(cur);
      if (n.has(g.id)) n.delete(g.id);
      else n.add(g.id);
      return n;
    });
  };

  const onPrimary = () => {
    const c = controller.current;
    if (!c || engineDown) return;
    if (phase === "results") void c.clean();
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
      totalBytes > 0 && selected.size > 0
        ? tr("cc5.results.cleanWithSize", { size: formatBytes(selectedBytes, locale) })
        : tr("cc5.results.restart");
  } else if (phase === "cleaning") {
    heading = tr("cc5.cleaning.title");
    text = tr("cc5.cleaning.subtitle");
    cta = "";
  } else if (phase === "done") {
    heading = tr("cc5.done.title");
    const o = controller.current?.outcome;
    text = o
      ? `${tr("cc5.done.moved", { count: formatNumber(o.moved, locale), size: formatBytes(o.bytes_moved, locale) })} ${tr("cc5.done.freed", { size: formatBytes(o.bytes_freed, locale) })}`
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
    (phase === "results" && totalBytes > 0 && (selected.size === 0 || !canClean));

  const cleanDisabledReason =
    phase === "results" && totalBytes > 0 && !canClean
      ? demo
        ? tr("cc5.unavailable.demo")
        : tr("cc5.unavailable.cleanup")
      : "";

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

        {phase === "results" && (
          <div className="cc5-categories">
            {CLEANUP_CATEGORIES.map((cat) => (
              <CategoryBlock
                key={cat.id}
                catId={cat.id}
                catTitle={tr(cat.titleKey)}
                aggregated={aggregated}
                selected={selected}
                onToggle={toggleGroup}
                tr={tr}
                locale={locale}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function CategoryBlock({
  catId,
  catTitle,
  aggregated,
  selected,
  onToggle,
  tr,
  locale,
}: {
  catId: CleanupCategoryId;
  catTitle: string;
  aggregated: Map<string, { bytes: number; candidates: number; files: number }>;
  selected: Set<string>;
  onToggle: (g: CleanupGroup) => void;
  tr: (k: string, v?: Record<string, string | number>) => string;
  locale: "fr" | "en";
}) {
  const groups = CLEANUP_GROUPS.filter((g) => g.category === catId);
  const availableCount = groups.filter((g) => isGroupAvailable(g)).length;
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
          const a = aggregated.get(g.id);
          const avail = isGroupAvailable(g);
          const hasData = avail && a && a.candidates > 0;
          const checked = selected.has(g.id);
          const label = tr(g.labelKey);
          const desc = tr(g.descriptionKey);
          const sizeText = hasData
            ? formatBytes(a!.bytes, locale)
            : avail
              ? "0"
              : "—";
          const metaText = hasData
            ? tr("cc5.group.files", {
                count: formatNumber(a!.candidates, locale),
                size: formatBytes(a!.bytes, locale),
              })
            : avail
              ? tr("cc5.group.empty")
              : tr(g.reasonKey ?? "cc5.unavailable.alpha");
          return (
            <li
              key={g.id}
              className={`cc5-group${hasData ? "" : " cc5-group-empty"}${avail ? "" : " cc5-group-unavailable"}`}
              style={{ "--cc5-i": String(i) } as CSSProperties}
            >
              <input
                type="checkbox"
                className="cc5-check"
                aria-label={label}
                checked={checked}
                disabled={!hasData}
                onChange={() => onToggle(g)}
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
              <div className="cc5-group-size" aria-hidden="true">
                {sizeText}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
