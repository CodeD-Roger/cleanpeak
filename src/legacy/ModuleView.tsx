/**
 * ModuleView — composant générique pour les 14 modules secondaires du modèle.
 * Pattern Intro → Scanning → Results, timings extraits du binaire ARM64 4.15.15.
 *
 * Phase 3 : simulation de scan via ticker.add() (dt-based, suit timeScale du Lab).
 * L'arc est mis à jour par useFrame ; le spinner tourne via WAAPI + ticker.track().
 * Pas d'IPC Tauri : ces modules n'ont pas encore de backend Rust (P1).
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

// --- spring CSS (calculé une seule fois) ---------------------------------

const { easing: SPRING_EASING, durationMs: SPRING_MS } = springToCss({
  stiffness: 256,
  damping: 16,
});

// --- types ---------------------------------------------------------------

export interface ModuleDef {
  id: string;
  title: string;
  description: string;
  scanLabel: string;
  buttonLabel: string;
  cleanLabel: string;
  nothingLabel: string;
  icon: string;        // URL de l'icône PNG
  accentColor: string;
}

interface ResultItem {
  label: string;
  detail: string;
  bytes: number;
}

// --- utilitaires ---------------------------------------------------------

function fmtSize(bytes: number): string {
  if (bytes === 0) return "0 B";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// --- Cercle de progression -----------------------------------------------
// Même logique que SmartScan.tsx : arc via useFrame, spinner via WAAPI.

interface ProgressCircleProps {
  feed: ScanFeed;
  accentColor: string;
  icon: string;
  scanLabel: string;
  reduced: boolean;
}

function ProgressCircle({
  feed,
  accentColor,
  icon,
  scanLabel,
  reduced,
}: ProgressCircleProps) {
  const SIZE = 280;
  const R = 110;
  const CX = 140;
  const C = 2 * Math.PI * R;
  const gradId = `grad-${accentColor.replace("#", "")}`;

  const arcRef = useRef<SVGCircleElement>(null);
  const spinnerRef = useRef<HTMLImageElement>(null);

  useFrame(() => {
    if (arcRef.current) {
      arcRef.current.style.strokeDashoffset = String(C * (1 - feed.display));
    }
  }, feed.phase === "scanning");

  useEffect(() => {
    if (reduced) return;
    const el = spinnerRef.current;
    if (!el) return;
    el.style.animation = "none";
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
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={accentColor} />
          <stop offset="100%" stopColor={accentColor} stopOpacity="0.5" />
        </linearGradient>
      </defs>
      <circle
        cx={CX}
        cy={CX}
        r={R}
        fill="none"
        stroke="var(--peak-track)"
        strokeWidth="3"
      />
      <circle
        ref={arcRef}
        cx={CX}
        cy={CX}
        r={R}
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={C}
        strokeDashoffset={C}
        transform={`rotate(-90 ${CX} ${CX})`}
      />
      <foreignObject x="70" y="70" width="140" height="140">
        <div className="peak-ring-center">
          <img
            ref={spinnerRef}
            src={icon}
            width={48}
            height={48}
            alt=""
            aria-hidden
            style={{
              borderRadius: 12,
              transformOrigin: "center",
              flexShrink: 0,
              filter: `drop-shadow(0 4px 12px ${accentColor}55)`,
            }}
          />
          <span className="peak-ring-label">{scanLabel}</span>
        </div>
      </foreignObject>
    </svg>
  );
}

// --- Item de résultat ----------------------------------------------------

interface SpringItemProps {
  item: ResultItem;
  index: number;
  visible: boolean;
  reduced: boolean;
}

function SpringItem({ item, index, visible, reduced }: SpringItemProps) {
  const delay = index * 55;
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
      <div className="peak-item-body">
        <div className="peak-item-title">{item.label}</div>
        <div className="peak-item-desc">{item.detail}</div>
      </div>
      <div className="peak-item-status">
        {item.bytes > 0 ? (
          <span className="peak-item-badge warn">{fmtSize(item.bytes)}</span>
        ) : (
          <span className="peak-item-badge ok">OK</span>
        )}
      </div>
    </div>
  );
}

// --- Composant principal -------------------------------------------------

const SIM_DURATION_MS = 3_000; // durée de simulation (en ms réels, ralentis par timeScale)

export function ModuleView({ def }: { def: ModuleDef }) {
  const feed = useMemo(() => new ScanFeed(), []);
  useFeed(feed);
  const { caps } = useTier();
  const reduced = !caps.motion;

  const [hasStarted, setHasStarted] = useState(false);
  const [results, setResults] = useState<ResultItem[]>([]);
  const [resultsVisible, setResultsVisible] = useState(false);

  // ticker.add() retourne un unlisten ; on le stocke pour l'annuler (Stop)
  const unlistenRef = useRef<(() => void) | null>(null);
  // Accumulateur de temps pour la simulation (en ms moteur, suit timeScale)
  const elapsedRef = useRef(0);

  const startScan = useCallback(() => {
    setHasStarted(true);
    setResults([]);
    setResultsVisible(false);
    elapsedRef.current = 0;
    feed.start();

    unlistenRef.current = ticker.add((dt: number) => {
      elapsedRef.current += dt;
      const frac = Math.min(elapsedRef.current / SIM_DURATION_MS, 1);

      feed.push(
        {
          rule_id: def.id,
          rule_index: 0,
          rule_count: 1,
          files_seen: Math.round(frac * 8_000),
          candidates: frac > 0.75 ? Math.round((frac - 0.75) * 20) : 0,
          bytes: frac > 0.75 ? Math.round((frac - 0.75) * 400_000_000) : 0,
          current: null,
        },
        performance.now(),
      );

      if (frac >= 1) {
        unlistenRef.current?.();
        unlistenRef.current = null;

        // Générer des résultats déterministes (les vrais viendront de l'IPC en P1)
        const found: ResultItem[] = [
          {
            label: "System cache",
            detail: "Leftover application data",
            bytes: 324_892_123,
          },
          {
            label: "Log files",
            detail: "Old diagnostic logs",
            bytes: 48_234_567,
          },
          {
            label: "Temp files",
            detail: "Temporary data",
            bytes: 0,
          },
        ];
        setResults(found);
        const totalBytes = found.reduce((s, r) => s + r.bytes, 0);
        feed.finish({ candidates: found.filter((r) => r.bytes > 0).length, bytes: totalBytes });
      }
    });
  }, [feed, def.id]);

  // Afficher les résultats avec délai une fois la phase "done" atteinte
  useEffect(() => {
    if (feed.phase === "done") {
      const t = setTimeout(() => setResultsVisible(true), 30);
      return () => clearTimeout(t);
    }
  }, [feed.phase]);

  const stop = useCallback(() => {
    unlistenRef.current?.();
    unlistenRef.current = null;
    feed.reset();
    setHasStarted(false);
  }, [feed]);

  const rescan = useCallback(() => {
    unlistenRef.current?.();
    unlistenRef.current = null;
    feed.reset();
    setHasStarted(false);
    setResults([]);
    setResultsVisible(false);
  }, [feed]);

  useEffect(() => () => {
    unlistenRef.current?.();
  }, []);

  const totalBytes = results.reduce((s, r) => s + r.bytes, 0);
  const hasFindings = totalBytes > 0;

  // --- Intro ---
  if (!hasStarted) {
    return (
      <div className="peak-smart-scan">
        <div className="peak-intro">
          <img
            src={def.icon}
            width={120}
            height={120}
            alt=""
            aria-hidden
            className="peak-module-icon"
            style={{ filter: `drop-shadow(0 8px 24px ${def.accentColor}55)` }}
          />
          <div>
            <h1 className="peak-intro-title">{def.title}</h1>
            <p className="peak-intro-sub">{def.description}</p>
          </div>
          <button
            className="peak-start-btn"
            style={{ background: def.accentColor }}
            onClick={startScan}
          >
            {def.buttonLabel}
          </button>
        </div>
      </div>
    );
  }

  // --- Scanning ---
  if (feed.phase === "scanning") {
    return (
      <div className="peak-smart-scan">
        <div className="peak-progress-view">
          <div className="peak-ring-wrap">
            <ProgressCircle
              feed={feed}
              accentColor={def.accentColor}
              icon={def.icon}
              scanLabel={def.scanLabel}
              reduced={reduced}
            />
            <div className="peak-ring-subtext">
              <span style={{ fontWeight: 600 }}>{def.scanLabel}</span>
              <span className="peak-muted">
                {Math.floor(feed.display * 100)}%
              </span>
            </div>
          </div>
          <div className="peak-items-col">
            {["Scanning...", "Analyzing...", "Processing..."].map((s, i) => (
              <div
                key={i}
                className="peak-item-card"
                style={{
                  opacity: feed.display > i * 0.33 ? 1 : 0.3,
                  transition: reduced ? "opacity 150ms ease" : "opacity 390ms cubic-bezier(0.65,0,0.35,1)",
                }}
              >
                <div className="peak-item-body">
                  <div className="peak-item-title" style={{ color: "var(--peak-muted)" }}>
                    {s}
                  </div>
                </div>
                <div className="peak-item-status">
                  <span className="peak-item-badge running">…</span>
                </div>
              </div>
            ))}
            <button className="peak-stop-btn" onClick={stop}>
              Stop
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Results ---
  return (
    <div className="peak-smart-scan">
      <div className="peak-results-view">
        <div className="peak-results-header">
          <img
            src={def.icon}
            width={48}
            height={48}
            alt=""
            style={{ borderRadius: 10, flexShrink: 0 }}
          />
          <div>
            <h2 className="peak-results-title">
              {hasFindings ? `${fmtSize(totalBytes)} found` : def.nothingLabel}
            </h2>
            <p className="peak-results-sub">
              {hasFindings
                ? `Ready to ${def.cleanLabel.toLowerCase()}. Review items below.`
                : "Your system looks clean."}
            </p>
          </div>
        </div>
        <div className="peak-items-col results">
          {results.map((r, i) => (
            <SpringItem
              key={i}
              item={r}
              index={i}
              visible={resultsVisible}
              reduced={reduced}
            />
          ))}
        </div>
        <div className="peak-results-actions">
          {hasFindings && (
            <button
              className="peak-start-btn"
              style={{ background: def.accentColor, width: "auto", padding: "0 32px" }}
            >
              {def.cleanLabel}
            </button>
          )}
          <button className="peak-ghost-btn" onClick={rescan}>
            Scan Again
          </button>
        </div>
      </div>
    </div>
  );
}
