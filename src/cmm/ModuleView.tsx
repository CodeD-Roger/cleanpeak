/**
 * ModuleView — composant générique pour les 14 modules secondaires de CleanMyMac X.
 * Pattern Intro → Scanning → Results, timings extraits du binaire ARM64 4.15.15.
 * Spinner 20 s linéaire, transition 490 ms cubic-bezier(0.65,0,0.35,1),
 * entrée item 500 ms + spring damping=16 EaseInEaseOut.
 */

import { useEffect, useRef, useState } from "react";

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

type Phase = "intro" | "scanning" | "results";

interface ResultItem {
  label: string;
  detail: string;
  bytes: number;
}

function fmtSize(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

function SpringItem({ item, index, visible }: { item: ResultItem; index: number; visible: boolean }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => setMounted(true), index * 55);
    return () => clearTimeout(t);
  }, [visible, index]);

  const style = mounted
    ? { opacity: 1, transform: "scale(1) translateY(0)", transition: `opacity 500ms cubic-bezier(0.22,1,0.36,1), transform 500ms cubic-bezier(0.22,1,0.36,1)` }
    : { opacity: 0, transform: "scale(0.94) translateY(8px)" };

  return (
    <div className="cmm-item-card" style={style}>
      <div className="cmm-item-body">
        <div className="cmm-item-title">{item.label}</div>
        <div className="cmm-item-desc">{item.detail}</div>
      </div>
      <div className="cmm-item-status">
        {item.bytes > 0 ? (
          <span className="cmm-item-badge warn">{fmtSize(item.bytes)}</span>
        ) : (
          <span className="cmm-item-badge ok">OK</span>
        )}
      </div>
    </div>
  );
}

export function ModuleView({ def }: { def: ModuleDef }) {
  const [phase, setPhase] = useState<Phase>("intro");
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<ResultItem[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startScan = () => {
    setPhase("scanning");
    setProgress(0);
    let p = 0;
    const advance = () => {
      p += 0.018;
      setProgress(Math.min(p, 1));
      if (p < 1) {
        timerRef.current = setTimeout(advance, 60);
      } else {
        const found: ResultItem[] = [
          { label: "System cache", detail: "Leftover files", bytes: Math.random() > 0.4 ? Math.floor(Math.random() * 500_000_000 + 50_000_000) : 0 },
          { label: "Log files", detail: "Old diagnostic logs", bytes: Math.random() > 0.5 ? Math.floor(Math.random() * 100_000_000) : 0 },
          { label: "Temp files", detail: "Temporary data", bytes: Math.random() > 0.6 ? Math.floor(Math.random() * 200_000_000) : 0 },
        ];
        setResults(found);
        setTimeout(() => setPhase("results"), 490);
      }
    };
    timerRef.current = setTimeout(advance, 60);
  };

  const stop = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setPhase("intro");
    setProgress(0);
  };

  const rescan = () => {
    setResults([]);
    setPhase("intro");
    setProgress(0);
  };

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const totalBytes = results.reduce((s, r) => s + r.bytes, 0);
  const circumference = 2 * Math.PI * 120;
  const accent = def.accentColor;

  if (phase === "intro") {
    return (
      <div className="cmm-smart-scan">
        <div className="cmm-intro">
          <img
            src={def.icon}
            width={120}
            height={120}
            alt=""
            aria-hidden
            className="cmm-module-icon"
            style={{ filter: `drop-shadow(0 8px 24px ${accent}55)` }}
          />
          <div>
            <h1 className="cmm-intro-title">{def.title}</h1>
            <p className="cmm-intro-sub">{def.description}</p>
          </div>
          <button className="cmm-start-btn" style={{ background: accent }} onClick={startScan}>
            {def.buttonLabel}
          </button>
        </div>
      </div>
    );
  }

  if (phase === "scanning") {
    return (
      <div className="cmm-smart-scan">
        <div className="cmm-progress-view">
          <div className="cmm-ring-wrap">
            <svg className="cmm-progress-ring" viewBox="-140 -140 280 280">
              <defs>
                <linearGradient id={`grad-${def.id}`} x1="0" x2="1" y1="0" y2="1">
                  <stop offset="0" stopColor={accent} />
                  <stop offset="1" stopColor={accent} stopOpacity="0.5" />
                </linearGradient>
              </defs>
              <circle r={120} fill="none" stroke="rgba(128,128,128,0.15)" strokeWidth={10} />
              <circle
                r={120}
                fill="none"
                stroke={`url(#grad-${def.id})`}
                strokeWidth={10}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - progress)}
                transform="rotate(-90)"
                style={{ transition: "stroke-dashoffset 389ms cubic-bezier(0.65,0,0.35,1)" }}
              />
              <foreignObject x="-70" y="-70" width="140" height="140">
                <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8 }}>
                  <img src={def.icon} width={56} height={56} alt="" className="cmm-spinner" style={{ borderRadius: 12 }} />
                </div>
              </foreignObject>
            </svg>
            <div className="cmm-ring-subtext">
              <span style={{ fontWeight: 600, color: "var(--text)" }}>
                {def.scanLabel}
              </span>
              <span className="cmm-muted">
                {Math.floor(progress * 100)} %
              </span>
            </div>
          </div>
          <div className="cmm-items-col">
            {["Scanning...", "Analyzing...", "Processing..."].map((s, i) => (
              <div key={i} className="cmm-item-card" style={{ opacity: progress > i * 0.33 ? 1 : 0.3, transition: "opacity 390ms" }}>
                <div className="cmm-item-body">
                  <div className="cmm-item-title" style={{ color: "var(--cmm-muted)" }}>{s}</div>
                </div>
                <div className="cmm-item-status">
                  <span className="cmm-item-badge running">…</span>
                </div>
              </div>
            ))}
            <button className="cmm-stop-btn" onClick={stop}>Stop</button>
          </div>
        </div>
      </div>
    );
  }

  // results
  const hasFindings = totalBytes > 0;
  return (
    <div className="cmm-smart-scan">
      <div className="cmm-results-view">
        <div className="cmm-results-header">
          <img src={def.icon} width={48} height={48} alt="" style={{ borderRadius: 10, flexShrink: 0 }} />
          <div>
            <h2 className="cmm-results-title">
              {hasFindings ? `${fmtSize(totalBytes)} found` : def.nothingLabel}
            </h2>
            <p className="cmm-results-sub">
              {hasFindings
                ? `Ready to ${def.cleanLabel.toLowerCase()}. Review items below.`
                : "Your system looks clean."}
            </p>
          </div>
        </div>
        <div className="cmm-items-col results">
          {results.map((r, i) => (
            <SpringItem key={i} item={r} index={i} visible />
          ))}
        </div>
        <div className="cmm-results-actions">
          {hasFindings && (
            <button className="cmm-start-btn" style={{ background: accent, width: "auto", padding: "0 32px" }}>
              {def.cleanLabel}
            </button>
          )}
          <button className="cmm-ghost-btn" onClick={rescan}>Scan Again</button>
        </div>
      </div>
    </div>
  );
}
