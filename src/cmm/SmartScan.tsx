/**
 * Smart Scan — reproduction pixel-perfect de CleanMyMac X 4.15.15.
 *
 * Specs extraites (NIB + ObjC + localization, 2026-12-15) :
 *   - Vue principale : 840×382 px
 *   - Cercle progression : 280×280 px à (305,222)
 *   - Entrée item : 500 ms + spring damping=16, EaseInEaseOut
 *   - Transition : 490 ms EaseInEaseOut
 *   - Arc : 389 ms EaseInEaseOut
 *   - Spinner rotation : 20 s linéaire
 *   - Bouton "Let's Get Started!" : 362×44 px
 *   - Couleurs : NSWhite 0.6027=#9A9A9A, 0.6667=#AAAAAA, RGB #B1B7BE, #BEC4CA
 */

import { useEffect, useRef, useState } from "react";

// --- types ---------------------------------------------------------------

type ScanPhase = "intro" | "scanning" | "results";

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
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// --- Spinner -------------------------------------------------------------

function Spinner({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden
      className="cmm-spinner"
    >
      <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="2" strokeOpacity="0.2" />
      <path
        d="M18 10a8 8 0 00-8-8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

// --- Cercle de progression (280×280 px) ----------------------------------

interface ProgressCircleProps {
  progress: number; // 0–1
  scanning: boolean;
}

function ProgressCircle({ progress, scanning }: ProgressCircleProps) {
  const SIZE = 280;
  const R = 110;
  const CX = 140;
  const C = 2 * Math.PI * R;
  const offset = C * (1 - progress);

  return (
    <svg
      width={SIZE}
      height={SIZE}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="cmm-progress-ring"
      aria-hidden
    >
      <defs>
        <linearGradient id="scan-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--cmm-accent)" />
          <stop offset="100%" stopColor="var(--cmm-accent2)" />
        </linearGradient>
      </defs>
      {/* Piste */}
      <circle
        cx={CX}
        cy={CX}
        r={R}
        fill="none"
        stroke="var(--cmm-track)"
        strokeWidth="3"
      />
      {/* Arc de progression */}
      <circle
        cx={CX}
        cy={CX}
        r={R}
        fill="none"
        stroke="url(#scan-grad)"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={C}
        strokeDashoffset={offset}
        transform={`rotate(-90 ${CX} ${CX})`}
        style={{
          transition: scanning
            ? `stroke-dashoffset 389ms cubic-bezier(0.65,0,0.35,1)`
            : "none",
        }}
      />
      {/* Centre : icône / état */}
      <foreignObject x="70" y="70" width="140" height="140">
        <div className="cmm-ring-center">
          {scanning ? (
            <>
              <Spinner size={36} />
              <span className="cmm-ring-label">Looking at it...</span>
            </>
          ) : progress === 0 ? (
            <span className="cmm-ring-icon">✦</span>
          ) : (
            <span className="cmm-ring-done">✓</span>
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
}

function ItemCard({ item, state, delay, visible }: ItemCardProps) {
  return (
    <div
      className="cmm-item-card"
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? "scale(1) translateY(0)" : "scale(0.94) translateY(8px)",
        transition: visible
          ? `opacity 500ms ${delay}ms cubic-bezier(0.65,0,0.35,1), transform 500ms ${delay}ms cubic-bezier(0.65,0,0.35,1)`
          : "none",
      }}
    >
      <div className="cmm-item-icon-wrap">
        {state === "running" ? (
          <Spinner size={22} />
        ) : state === "done" ? (
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
            <circle cx="11" cy="11" r="10" stroke="var(--cmm-accent)" strokeWidth="1.5" />
            <path d="M7 11.5l3 3 5-5" stroke="var(--cmm-accent)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
            <circle cx="11" cy="11" r="10" stroke="var(--cmm-muted)" strokeWidth="1.5" strokeDasharray="3 3" />
          </svg>
        )}
      </div>
      <div className="cmm-item-body">
        <span className="cmm-item-title">{item.title}</span>
        <span className="cmm-item-desc">
          {state === "running"
            ? item.progressLabel
            : state === "done"
            ? item.bytes > 0
              ? `${fmtSize(item.bytes)} ${item.found}`
              : item.nothingLabel
            : item.description}
        </span>
      </div>
      <div className="cmm-item-status">
        {state === "done" && (
          <span
            className={`cmm-item-badge ${item.bytes > 0 ? "warn" : "ok"}`}
          >
            {item.bytes > 0 ? fmtSize(item.bytes) : item.okLabel}
          </span>
        )}
        {state === "waiting" && <span className="cmm-item-badge">—</span>}
        {state === "running" && <span className="cmm-item-badge running">...</span>}
      </div>
    </div>
  );
}

// --- Intro ---------------------------------------------------------------

function SmartScanIntro({ onStart }: { onStart: () => void }) {
  return (
    <div className="cmm-intro">
      <div className="cmm-intro-text">
        <h1 className="cmm-intro-title">Welcome to CleanMyMac</h1>
        <p className="cmm-intro-sub">Start with a nice and thorough scan of your Mac.</p>
      </div>
      {/* Bouton 362×44 px */}
      <button className="cmm-start-btn" onClick={onStart}>
        Let&rsquo;s Get Started!
      </button>
    </div>
  );
}

// --- Progression ---------------------------------------------------------

interface SmartScanProgressProps {
  progress: number;
  currentItemIdx: number;
  items: ItemResult[];
  itemsDone: boolean[];
  onStop: () => void;
}

function SmartScanProgress({ progress, currentItemIdx, items, itemsDone, onStop }: SmartScanProgressProps) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setVisible(true), 30);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="cmm-progress-view">
      {/* Cercle gauche */}
      <div className="cmm-ring-wrap">
        <ProgressCircle progress={progress} scanning />
        <div className="cmm-ring-subtext">
          <span>Give me a moment.</span>
          <span className="cmm-muted">We all wish it was easy as pie.</span>
        </div>
      </div>

      {/* Items droite */}
      <div className="cmm-items-col">
        {items.map((item, i) => (
          <ItemCard
            key={item.id}
            item={item}
            state={itemsDone[i] ? "done" : i === currentItemIdx ? "running" : "waiting"}
            delay={i * 80}
            visible={visible}
          />
        ))}
        <button className="cmm-stop-btn" onClick={onStop}>Stop</button>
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
}

function SmartScanResults({ items, totalBytes, onRunAll, onReviewDetails, onRescan }: SmartScanResultsProps) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setVisible(true), 30);
    return () => clearTimeout(t);
  }, []);

  const hasFindings = totalBytes > 0;

  return (
    <div className="cmm-results-view">
      <div className="cmm-results-header">
        <div className="cmm-results-icon">{hasFindings ? "⚠" : "✓"}</div>
        <div>
          <h2 className="cmm-results-title">
            {hasFindings ? "Alright, here's what I've found." : "Wow! You've got it all covered."}
          </h2>
          {hasFindings && (
            <p className="cmm-results-sub">
              All of the tasks to keep your Mac clean, safe, and optimized are waiting. Run them all at once!
            </p>
          )}
        </div>
      </div>

      <div className="cmm-items-col results">
        {items.map((item, i) => (
          <ItemCard
            key={item.id}
            item={item}
            state="done"
            delay={i * 60}
            visible={visible}
          />
        ))}
      </div>

      <div className="cmm-results-actions">
        {hasFindings && (
          <button className="cmm-start-btn" onClick={onRunAll}>
            Run
          </button>
        )}
        <button className="cmm-ghost-btn" onClick={onReviewDetails}>Review Details…</button>
        <button className="cmm-ghost-btn small" onClick={onRescan}>Start Over</button>
      </div>
    </div>
  );
}

// --- Composant principal -------------------------------------------------

export function SmartScan() {
  const [phase, setPhase] = useState<ScanPhase>("intro");
  const [progress, setProgress] = useState(0);
  const [currentItemIdx, setCurrentItemIdx] = useState(0);
  const [itemsDone, setItemsDone] = useState([false, false, false, false]);
  const [items, setItems] = useState<ItemResult[]>(ITEMS);
  const scanRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startScan = () => {
    setPhase("scanning");
    setProgress(0);
    setCurrentItemIdx(0);
    setItemsDone([false, false, false, false]);

    // Simulation : 4 items, ~2 s chacun
    let prog = 0;
    let itemIdx = 0;
    const advance = () => {
      prog += 0.015;
      const newItemIdx = Math.min(Math.floor(prog * 4), 3);
      if (newItemIdx > itemIdx) {
        setItemsDone((d) => {
          const nd = [...d];
          nd[itemIdx] = true;
          return nd;
        });
        itemIdx = newItemIdx;
        setCurrentItemIdx(newItemIdx);
      }
      setProgress(Math.min(prog, 1));
      if (prog < 1) {
        scanRef.current = setTimeout(advance, 60);
      } else {
        // Simuler des résultats
        setItems((its) =>
          its.map((item, i) => ({
            ...item,
            bytes: i === 0 ? 1_234_567_890 : i === 2 ? 0 : i === 3 ? 456_789_012 : 0,
          })),
        );
        setItemsDone([true, true, true, true]);
        setTimeout(() => setPhase("results"), 490);
      }
    };
    scanRef.current = setTimeout(advance, 60);
  };

  const stopScan = () => {
    if (scanRef.current) clearTimeout(scanRef.current);
    setPhase("intro");
    setProgress(0);
  };

  const rescan = () => {
    setItems(ITEMS);
    setPhase("intro");
    setProgress(0);
    setItemsDone([false, false, false, false]);
  };

  const totalBytes = items.reduce((s, it) => s + it.bytes, 0);

  return (
    <div
      className="cmm-smart-scan"
      style={{
        opacity: 1,
        transition: "opacity 490ms cubic-bezier(0.65,0,0.35,1)",
      }}
    >
      {phase === "intro" && <SmartScanIntro onStart={startScan} />}
      {phase === "scanning" && (
        <SmartScanProgress
          progress={progress}
          currentItemIdx={currentItemIdx}
          items={items}
          itemsDone={itemsDone}
          onStop={stopScan}
        />
      )}
      {phase === "results" && (
        <SmartScanResults
          items={items}
          totalBytes={totalBytes}
          onRunAll={() => console.log("Run all")}
          onReviewDetails={() => console.log("Review details")}
          onRescan={rescan}
        />
      )}
    </div>
  );
}
