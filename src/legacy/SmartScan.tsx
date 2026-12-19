/**
 * Smart Scan — reproduction pixel-perfect du modèle.
 *
 * Specs extraites (NIB + ObjC + localization, 2026-12-15) :
 *   - Vue principale : 840×382 px
 *   - Cercle progression : 280×280 px à (305,222)
 *   - Entrée item : 500 ms + spring damping=16
 *   - Transition phases : 490 ms cubic-bezier(0.65,0,0.35,1)
 *   - Arc : mis à jour chaque image (useFrame), via ScanFeed.display
 *   - Spinner : WAAPI 20 s linéaire, suit ticker.timeScale
 *   - Bouton "Let's Get Started!" : 362×44 px
 *   - Couleurs : NSWhite 0.6027=#9A9A9A, 0.6667=#AAAAAA, RGB #B1B7BE, #BEC4CA
 *
 * Phase 3 : toutes les animations sont pilotées par ScanFeed + ticker.
 * Le scan réel passe par l'IPC Tauri (api.scanStart / api.onScanProgress).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ScanFeed,
  ticker,
  useFrame,
  useFeed,
  useTier,
  springToCss,
} from "../motion-engine";
import { api } from "../bridge/api";
import type { CandidateView, CleanupOutcome } from "../bridge/types";

// --- spring CSS (calculé une seule fois au chargement du module) ----------

const { easing: SPRING_EASING, durationMs: SPRING_MS } = springToCss({
  stiffness: 256,
  damping: 16,
});

// --- types ---------------------------------------------------------------

interface ItemResult {
  id: "cleanup" | "protection" | "speed" | "laof";
  title: string;
  description: string;
  found: string;
  progressLabel: string;
  okLabel: string;
  nothingLabel: string;
  bytes: number;
}

// --- données statiques ---------------------------------------------------

const ITEMS: ItemResult[] = [
  {
    id: "cleanup",
    title: "Cleanup",
    description: "Removes unneeded junk",
    found: "junk to clean",
    progressLabel: "Looking for unneeded files...",
    okLabel: "Clean",
    nothingLabel: "No junk found",
    bytes: 0,
  },
  {
    id: "protection",
    title: "Protection",
    description: "Neutralizes potential threats",
    found: "threats found",
    progressLabel: "Determining potential threats...",
    okLabel: "Protected",
    nothingLabel: "No threats found",
    bytes: 0,
  },
  {
    id: "speed",
    title: "Speed",
    description: "Increases system performance",
    found: "tasks to run",
    progressLabel: "Defining suitable tasks...",
    okLabel: "Optimized",
    nothingLabel: "No tasks to run",
    bytes: 0,
  },
  {
    id: "laof",
    title: "Large & Old Files",
    description: "Helps you dump unneeded stuff",
    found: "junk to clean",
    progressLabel: "Looking for heavy old stuff...",
    okLabel: "Tidy",
    nothingLabel: "Nothing found",
    bytes: 0,
  },
];

// --- utilitaires ---------------------------------------------------------

function fmtSize(bytes: number): string {
  if (bytes === 0) return "OK";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// --- Cercle de progression (280×280 px) ----------------------------------
// Arc piloté par useFrame (ScanFeed.display), spinner par WAAPI.

interface ProgressCircleProps {
  feed: ScanFeed;
  reduced: boolean;
}

function ProgressCircle({ feed, reduced }: ProgressCircleProps) {
  const SIZE = 280;
  const R = 110;
  const CX = 140;
  const C = 2 * Math.PI * R;

  const arcRef = useRef<SVGCircleElement>(null);
  const spinnerRef = useRef<SVGSVGElement>(null);

  // Arc : mis à jour chaque image tant que le scan tourne.
  useFrame(() => {
    if (arcRef.current) {
      arcRef.current.style.strokeDashoffset = String(C * (1 - feed.display));
    }
  }, feed.phase === "scanning");

  // Spinner WAAPI 20 s linéaire, suit ticker.timeScale (pause/ralenti du Lab).
  useEffect(() => {
    if (reduced) return;
    const el = spinnerRef.current;
    if (!el) return;
    el.style.animation = "none"; // désactiver l'animation CSS globale
    const anim = el.animate(
      [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }],
      { duration: 20_000, iterations: Infinity, easing: "linear" },
    );
    ticker.track(anim);
    return () => {
      anim.cancel();
    };
  }, [reduced]);

  return (
    <svg
      width={SIZE}
      height={SIZE}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="peak-progress-ring"
      aria-hidden
    >
      <defs>
        <linearGradient id="scan-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--peak-accent)" />
          <stop offset="100%" stopColor="var(--peak-accent2)" />
        </linearGradient>
      </defs>
      {/* Piste */}
      <circle
        cx={CX}
        cy={CX}
        r={R}
        fill="none"
        stroke="var(--peak-track)"
        strokeWidth="3"
      />
      {/* Arc de progression — mis à jour par useFrame, pas de transition CSS */}
      <circle
        ref={arcRef}
        cx={CX}
        cy={CX}
        r={R}
        fill="none"
        stroke="url(#scan-grad)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={C}
        strokeDashoffset={C}
        transform={`rotate(-90 ${CX} ${CX})`}
      />
      {/* Centre */}
      <foreignObject x="70" y="70" width="140" height="140">
        <div className="peak-ring-center">
          {reduced ? (
            <span className="peak-ring-label">Scanning…</span>
          ) : (
            <>
              <svg
                ref={spinnerRef}
                width={36}
                height={36}
                viewBox="0 0 20 20"
                fill="none"
                style={{ transformOrigin: "center", color: "var(--peak-accent)", flexShrink: 0 }}
              >
                <circle
                  cx="10"
                  cy="10"
                  r="8"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeOpacity="0.2"
                />
                <path
                  d="M18 10a8 8 0 00-8-8"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              <span className="peak-ring-label">Looking at it...</span>
            </>
          )}
        </div>
      </foreignObject>
    </svg>
  );
}

// --- Item carte SmartScan ------------------------------------------------

interface ItemCardProps {
  item: ItemResult;
  state: "waiting" | "running" | "done";
  delay: number;
  visible: boolean;
  reduced: boolean;
}

function ItemCard({ item, state, delay, visible, reduced }: ItemCardProps) {
  const transition = reduced
    ? "opacity 150ms ease"
    : `opacity ${SPRING_MS}ms ${delay}ms ${SPRING_EASING}, transform ${SPRING_MS}ms ${delay}ms ${SPRING_EASING}`;

  return (
    <div
      className="peak-item-card"
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? "scale(1) translateY(0)" : "scale(0.94) translateY(8px)",
        transition: visible ? transition : "none",
      }}
    >
      <div className="peak-item-icon-wrap">
        {state === "running" ? (
          <svg
            width={22}
            height={22}
            viewBox="0 0 20 20"
            fill="none"
            className="peak-spinner"
            aria-hidden
          >
            <circle
              cx="10"
              cy="10"
              r="8"
              stroke="currentColor"
              strokeWidth="2"
              strokeOpacity="0.2"
            />
            <path
              d="M18 10a8 8 0 00-8-8"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        ) : state === "done" ? (
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
            <circle
              cx="11"
              cy="11"
              r="10"
              stroke="var(--peak-accent)"
              strokeWidth="1.5"
            />
            <path
              d="M7 11.5l3 3 5-5"
              stroke="var(--peak-accent)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
            <circle
              cx="11"
              cy="11"
              r="10"
              stroke="var(--peak-muted)"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
          </svg>
        )}
      </div>
      <div className="peak-item-body">
        <span className="peak-item-title">{item.title}</span>
        <span className="peak-item-desc">
          {state === "running"
            ? item.progressLabel
            : state === "done"
              ? item.bytes > 0
                ? `${fmtSize(item.bytes)} ${item.found}`
                : item.nothingLabel
              : item.description}
        </span>
      </div>
      <div className="peak-item-status">
        {state === "done" && (
          <span className={`peak-item-badge ${item.bytes > 0 ? "warn" : "ok"}`}>
            {item.bytes > 0 ? fmtSize(item.bytes) : item.okLabel}
          </span>
        )}
        {state === "waiting" && <span className="peak-item-badge">—</span>}
        {state === "running" && (
          <span className="peak-item-badge running">...</span>
        )}
      </div>
    </div>
  );
}

// --- Intro ---------------------------------------------------------------

function SmartScanIntro({ onStart }: { onStart: () => void }) {
  return (
    <div className="peak-intro">
      <div className="peak-intro-text">
        <h1 className="peak-intro-title">Welcome to CleanPeak</h1>
        <p className="peak-intro-sub">
          Start with a nice and thorough scan of your Mac.
        </p>
      </div>
      {/* Bouton 362×44 px extrait du NIB */}
      <button className="peak-start-btn" onClick={onStart}>
        Let&rsquo;s Get Started!
      </button>
    </div>
  );
}

// --- Progression ---------------------------------------------------------

interface SmartScanProgressProps {
  feed: ScanFeed;
  currentItemIdx: number;
  items: ItemResult[];
  itemsDone: boolean[];
  onStop: () => void;
  reduced: boolean;
}

function SmartScanProgress({
  feed,
  currentItemIdx,
  items,
  itemsDone,
  onStop,
  reduced,
}: SmartScanProgressProps) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    // délai de déclenchement cascade (pas une animation)
    const t = setTimeout(() => setVisible(true), 30);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="peak-progress-view">
      {/* Cercle gauche */}
      <div className="peak-ring-wrap">
        <ProgressCircle feed={feed} reduced={reduced} />
        <div className="peak-ring-subtext">
          <span>Give me a moment.</span>
          <span className="peak-muted">We all wish it was easy as pie.</span>
        </div>
      </div>

      {/* Items droite */}
      <div className="peak-items-col">
        {items.map((item, i) => (
          <ItemCard
            key={item.id}
            item={item}
            state={
              itemsDone[i] ? "done" : i === currentItemIdx ? "running" : "waiting"
            }
            delay={i * 80}
            visible={visible}
            reduced={reduced}
          />
        ))}
        <button className="peak-stop-btn" onClick={onStop}>
          Stop
        </button>
      </div>
    </div>
  );
}

// --- Résultats -----------------------------------------------------------

interface SmartScanResultsProps {
  items: ItemResult[];
  totalBytes: number;
  onRunAll: () => void;
  onReviewDetails: () => void;
  onRescan: () => void;
  cleaning: boolean;
  cleanResult: CleanupOutcome | null;
  reduced: boolean;
}

function SmartScanResults({
  items,
  totalBytes,
  onRunAll,
  onReviewDetails,
  onRescan,
  cleaning,
  cleanResult,
  reduced,
}: SmartScanResultsProps) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setVisible(true), 30);
    return () => clearTimeout(t);
  }, []);

  const hasFindings = totalBytes > 0;
  const cleaned = cleanResult != null;

  return (
    <div className="peak-results-view">
      <div className="peak-results-header">
        <div className="peak-results-icon">{cleaned ? "✓" : hasFindings ? "⚠" : "✓"}</div>
        <div>
          <h2 className="peak-results-title">
            {cleaned
              ? "Cleanup complete"
              : hasFindings
                ? "Alright, here's what I've found."
                : "Wow! You've got it all covered."}
          </h2>
          {!cleaned && hasFindings && (
            <p className="peak-results-sub">
              All of the tasks to keep your Mac clean, safe, and optimized are
              waiting. Run them all at once!
            </p>
          )}
          {cleaned && cleanResult && (
            <p className="peak-results-sub">
              {fmtSize(cleanResult.bytes_moved)} moved to quarantine.
            </p>
          )}
        </div>
      </div>

      <div className="peak-items-col results">
        {items.map((item, i) => (
          <ItemCard
            key={item.id}
            item={item}
            state="done"
            delay={i * 60}
            visible={visible}
            reduced={reduced}
          />
        ))}
      </div>

      <div className="peak-results-actions">
        {hasFindings && !cleaned && (
          <button
            className="peak-start-btn"
            onClick={onRunAll}
            disabled={cleaning}
          >
            {cleaning ? "Cleaning…" : "Run"}
          </button>
        )}
        {!cleaned && (
          <button className="peak-ghost-btn" onClick={onReviewDetails}>
            Review Details…
          </button>
        )}
        <button className="peak-ghost-btn small" onClick={onRescan}>
          Start Over
        </button>
      </div>
    </div>
  );
}

// --- Composant principal -------------------------------------------------

export function SmartScan() {
  const feed = useMemo(() => new ScanFeed(), []);
  useFeed(feed); // re-render sur changements discrets (phase, règle)
  const { caps } = useTier();
  const reduced = !caps.motion;

  const [hasStarted, setHasStarted] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [cleanResult, setCleanResult] = useState<CleanupOutcome | null>(null);

  // Stockés en ref pour éviter les re-renders et pour accéder dans les callbacks
  const sessionRef = useRef<string | null>(null);
  const candidatesRef = useRef<CandidateView[]>([]);

  const startScan = useCallback(async () => {
    setHasStarted(true);
    setCleanResult(null);
    feed.start();
    let unlisten: (() => void) | null = null;
    try {
      unlisten = await api.onScanProgress((ev) => {
        feed.push(ev, performance.now());
      });
      const report = await api.scanStart();
      sessionRef.current = report.session_id;
      candidatesRef.current = report.candidates;
      feed.finish({
        candidates: report.candidates.length,
        bytes: report.total_bytes,
      });
    } catch {
      feed.reset();
      setHasStarted(false);
    } finally {
      unlisten?.();
    }
  }, [feed]);

  const stopScan = useCallback(() => {
    feed.reset();
    setHasStarted(false);
  }, [feed]);

  const rescan = useCallback(() => {
    feed.reset();
    setHasStarted(false);
    setCleanResult(null);
    sessionRef.current = null;
    candidatesRef.current = [];
  }, [feed]);

  const runCleanup = useCallback(async () => {
    const sessionId = sessionRef.current;
    if (!sessionId) return;
    setCleaning(true);
    try {
      const ids = candidatesRef.current.map((c) => c.id);
      const result = await api.cleanupExecute(sessionId, ids, "quarantine");
      setCleanResult(result);
    } finally {
      setCleaning(false);
    }
  }, []);

  // Dériver l'état des 4 items depuis feed.last et feed.finishedRules
  const ruleCount = Math.max(feed.last?.rule_count ?? 1, 1);
  const finishedFrac = feed.finishedRules.length / ruleCount;
  const currentItemIdx = Math.min(
    Math.floor((feed.last?.rule_index ?? 0) * 4 / ruleCount),
    3,
  );
  const itemsDone = ([0, 1, 2, 3] as const).map(
    (i) => i < Math.floor(finishedFrac * 4),
  );

  // Mapper les candidats réels aux 4 items SmartScan
  const items = useMemo<ItemResult[]>(() => {
    if (feed.phase !== "done" || candidatesRef.current.length === 0)
      return ITEMS;
    const totalBytes = candidatesRef.current.reduce((s, c) => s + c.size, 0);
    return ITEMS.map((item, i) => ({
      ...item,
      bytes: i === 0 ? totalBytes : 0, // seul Cleanup a des données en alpha
    }));
    // candidatesRef est une ref : on recalcule à la transition "done"
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed.phase]);

  const totalBytes = items.reduce((s, it) => s + it.bytes, 0);

  return (
    <div
      className="peak-smart-scan"
      style={{
        opacity: 1,
        transition: reduced
          ? "opacity 150ms ease"
          : "opacity 490ms cubic-bezier(0.65,0,0.35,1)",
      }}
    >
      {!hasStarted && <SmartScanIntro onStart={startScan} />}
      {hasStarted && feed.phase === "scanning" && (
        <SmartScanProgress
          feed={feed}
          currentItemIdx={currentItemIdx}
          items={items}
          itemsDone={itemsDone}
          onStop={stopScan}
          reduced={reduced}
        />
      )}
      {hasStarted && feed.phase === "done" && (
        <SmartScanResults
          items={items}
          totalBytes={totalBytes}
          onRunAll={runCleanup}
          onReviewDetails={() => {
            /* TODO : navigation vers les résultats détaillés */
          }}
          onRescan={rescan}
          cleaning={cleaning}
          cleanResult={cleanResult}
          reduced={reduced}
        />
      )}
    </div>
  );
}
