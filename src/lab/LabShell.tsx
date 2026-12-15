// Animation Lab : prévisualiser, comparer (A/B), régler et mesurer chaque animation isolément.
// Les scènes sont pilotées par une trace RÉELLE du moteur Rust, rejouée sur l'horloge commune.

import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { governor, ScanFeed, ticker, TraceReplayer, useTier, type ScanTrace, type Tier } from "../motion-engine";
import type { ParamDef, ParamValues, SceneDef } from "./types";
import "./lab.css";

type Source = "trace" | "manual";

const KEY = (id: string, v: string) => `cleanpeak-lab:${id}:${v}`;

function load(scene: SceneDef, v: string): ParamValues {
  // `?p.<nom>=<valeur>` : réglage imposé par l'URL (mesures automatisées), prioritaire.
  const q = new URLSearchParams(location.search);
  const fromUrl: ParamValues = {};
  for (const [name, def] of Object.entries(scene.schema)) {
    const raw = q.get(`p.${name}`);
    if (raw === null) continue;
    fromUrl[name] = def.kind === "number" ? Number(raw) : def.kind === "bool" ? raw === "1" : raw;
  }
  if (Object.keys(fromUrl).length) return { ...scene.defaults, ...fromUrl };
  try {
    const raw = localStorage.getItem(KEY(scene.id, v));
    if (raw) return { ...scene.defaults, ...(JSON.parse(raw) as ParamValues) };
  } catch (e) {
    console.warn("Lab : réglages illisibles, valeurs par défaut", e);
  }
  return { ...scene.defaults };
}

function ParamControl({ name, def, value, onChange }: { name: string; def: ParamDef; value: ParamValues[string]; onChange: (v: ParamValues[string]) => void }) {
  if (def.kind === "number")
    return (
      <label className="lab-param">
        <span>
          {def.label}
          <b>
            {Number(value).toFixed(def.step < 1 ? (def.step < 0.1 ? 2 : 1) : 0)}
            {def.unit ?? ""}
          </b>
        </span>
        <input type="range" min={def.min} max={def.max} step={def.step} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} aria-label={name} />
      </label>
    );
  if (def.kind === "choice")
    return (
      <label className="lab-param">
        <span>{def.label}</span>
        <select value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {def.options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
    );
  return (
    <label className="lab-param lab-check">
      <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
      <span>{def.label}</span>
    </label>
  );
}

// Mesures lisibles par l'outil de capture (protocole DevTools).
(window as unknown as { __labStats: () => object }).__labStats = () => ({ fps: +ticker.stats.fps.toFixed(1), p95: +ticker.stats.p95.toFixed(1), long: ticker.stats.long, running: ticker.running });

function Hud() {
  const [s, setS] = useState({ fps: 0, p95: 0, long: 0, running: false, heap: 0 });
  useEffect(() => {
    const id = setInterval(() => {
      const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
      setS({ fps: ticker.stats.fps, p95: ticker.stats.p95, long: ticker.stats.long, running: ticker.running, heap: mem ? mem.usedJSHeapSize / 1048576 : 0 });
    }, 500);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="lab-hud" aria-live="off">
      <span className={s.fps >= 55 || !s.running ? "ok" : s.fps >= 40 ? "mid" : "bad"}>{s.running ? `${s.fps.toFixed(0)} i/s` : "horloge à l'arrêt"}</span>
      <span>p95 {s.p95.toFixed(1)} ms</span>
      <span>images longues {s.long}</span>
      {s.heap > 0 && <span>tas JS {s.heap.toFixed(0)} Mo</span>}
      <button className="lab-mini" onClick={() => ticker.stats.reset()}>remettre à zéro</button>
    </div>
  );
}

export function LabShell({ scenes, traces, title }: { scenes: SceneDef[]; traces: Record<string, ScanTrace>; title: string }) {
  const query = useMemo(() => new URLSearchParams(location.search), []);
  const [sceneId, setSceneId] = useState(() => query.get("scene") ?? localStorage.getItem("cleanpeak-lab:scene") ?? scenes[0].id);
  const scene = scenes.find((s) => s.id === sceneId) ?? scenes[0];
  const [ab, setAb] = useState(false);
  const [params, setParams] = useState<Record<string, ParamValues>>({});
  const pA = params.A ?? load(scene, "A");
  const pB = params.B ?? load(scene, "B");
  const feed = useMemo(() => new ScanFeed(), []);
  const [source, setSource] = useState<Source>("trace");
  const traceNames = Object.keys(traces);
  const [traceName, setTraceName] = useState(traceNames[0]);
  const [stretch, setStretch] = useState(() => Number(query.get("stretch") ?? 8) || 8);
  const [manual, setManual] = useState(0);
  const [speed, setSpeed] = useState(() => Number(query.get("speed") ?? 1) || 1);
  const [paused, setPaused] = useState(false);
  const { tier } = useTier();
  const replay = useRef<{ off: () => void } | null>(null);

  useEffect(() => localStorage.setItem("cleanpeak-lab:scene", scene.id), [scene.id]);
  // `?tier=full|balanced|low|reduced` : niveau imposé (mesures automatisées).
  useEffect(() => {
    const t = query.get("tier") as Tier | null;
    if (t && ["full", "balanced", "low", "reduced"].includes(t)) governor.force(t);
  }, [query]);
  useEffect(() => {
    setParams({});
    feed.reset();
  }, [scene.id, feed]);
  useEffect(() => {
    ticker.timeScale = paused ? 0 : speed;
  }, [paused, speed]);

  const stop = () => {
    replay.current?.off();
    replay.current = null;
  };
  const run = () => {
    stop();
    const tr = traces[traceName];
    feed.start();
    let t = 0;
    const r = new TraceReplayer(
      tr,
      (p) => feed.push(p, t),
      () => {
        feed.finish({ candidates: tr.report.candidates, bytes: tr.report.bytes });
        stop();
      },
      stretch,
    );
    const off = ticker.add((dt) => {
      t += dt;
      r.step(dt);
    });
    replay.current = { off };
  };
  useEffect(() => stop, []);
  // `?autoplay=1` : lance la trace au chargement ; `?autoplay=<ms>` : après <ms> d'horloge
  // (temps virtuel en enregistrement), pour filmer aussi l'état de repos qui précède.
  useEffect(() => {
    const ap = Number(query.get("autoplay") ?? 0);
    if (ap === 1) run();
    else if (ap > 1) {
      let t = 0;
      const off = ticker.add((dt) => {
        t += dt;
        if (t >= ap) {
          off();
          run();
        }
      });
      return off;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Source manuelle : événements construits à la main, clairement étiquetés comme tels.
  useEffect(() => {
    if (source !== "manual") return;
    stop();
    if (feed.phase !== "scanning") feed.start();
    const count = 6;
    const idx = Math.min(count - 1, Math.floor(manual * count));
    feed.push({ rule_id: `manuel-${idx}`, rule_index: idx, rule_count: count, files_seen: Math.round((manual * count - idx) * 8000), candidates: 0, bytes: 0, current: "réglage manuel" }, performance.now());
    if (manual >= 1) feed.finish({ candidates: 0, bytes: 0 });
  }, [source, manual, feed]);

  const step = () => {
    setPaused(true);
    ticker.timeScale = 1;
    const off = ticker.add(() => {
      off();
      ticker.timeScale = 0;
    });
  };

  const setParam = (v: "A" | "B", name: string, value: ParamValues[string]) => {
    const next = { ...(v === "A" ? pA : pB), [name]: value };
    localStorage.setItem(KEY(scene.id, v), JSON.stringify(next));
    setParams((p) => ({ ...p, A: v === "A" ? next : pA, B: v === "B" ? next : pB }));
  };
  const resetParams = (v: "A" | "B") => {
    localStorage.removeItem(KEY(scene.id, v));
    setParams((p) => ({ ...p, [v]: { ...scene.defaults } }));
  };

  const groups = [...new Set(scenes.map((s) => s.group))];
  const C = scene.Component;
  const variants: ["A" | "B", ParamValues][] = ab ? [["A", pA], ["B", pB]] : [["A", pA]];

  return (
    <div className="lab">
      <aside className="lab-nav">
        <h1>{title}</h1>
        {groups.map((g) => (
          <section key={g}>
            <h2>{g}</h2>
            {scenes
              .filter((s) => s.group === g)
              .map((s) => (
                <button key={s.id} className={s.id === scene.id ? "on" : ""} onClick={() => setSceneId(s.id)}>
                  {s.title}
                </button>
              ))}
          </section>
        ))}
      </aside>
      <main className="lab-main">
        <header className="lab-bar">
          <div className="lab-group">
            <button className="lab-btn primary" onClick={run} disabled={source !== "trace"}>
              Lancer l'analyse
            </button>
            <button className="lab-btn" onClick={() => (stop(), feed.reset())}>
              Réinitialiser
            </button>
          </div>
          <div className="lab-group">
            <select value={source} onChange={(e) => setSource(e.target.value as Source)} aria-label="Source des événements">
              <option value="trace">Trace réelle du moteur</option>
              <option value="manual">Réglage manuel (simulé)</option>
            </select>
            {source === "trace" ? (
              <>
                <select value={traceName} onChange={(e) => setTraceName(e.target.value)} aria-label="Trace">
                  {traceNames.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                <label className="lab-inline">
                  ralentie ×{stretch}
                  <input type="range" min={1} max={40} value={stretch} onChange={(e) => setStretch(Number(e.target.value))} />
                </label>
              </>
            ) : (
              <label className="lab-inline">
                progression {Math.round(manual * 100)} %
                <input type="range" min={0} max={1} step={0.005} value={manual} onChange={(e) => setManual(Number(e.target.value))} />
              </label>
            )}
          </div>
          <div className="lab-group">
            <label className="lab-inline">
              vitesse ×{speed}
              <input type="range" min={0.05} max={1} step={0.05} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
            </label>
            <button className="lab-btn" onClick={() => setPaused((p) => !p)}>
              {paused ? "Reprendre" : "Pause"}
            </button>
            <button className="lab-btn" onClick={step} title="Avance d'une image">
              +1 image
            </button>
          </div>
          <div className="lab-group">
            <select value={tier} onChange={(e) => governor.force(e.target.value as Tier)} aria-label="Niveau de qualité">
              <option value="full">qualité maximale</option>
              <option value="balanced">équilibrée</option>
              <option value="low">machine modeste</option>
              <option value="reduced">mouvement réduit</option>
            </select>
            <label className="lab-inline">
              <input type="checkbox" checked={ab} onChange={(e) => setAb(e.target.checked)} /> A/B
            </label>
          </div>
        </header>
        <p className="lab-note">
          {scene.note}
          {source === "trace" && ` — Trace : ${traces[traceName].note} (${traces[traceName].events.length} événements, ${traces[traceName].duration_ms.toFixed(0)} ms, rejouée ×${stretch}).`}
        </p>
        <div className={`lab-stages n${variants.length}`}>
          {variants.map(([v, p]) => (
            <div key={v} className="lab-stage-wrap">
              {ab && <span className="lab-tag">{v}</span>}
              <div className="lab-stage">
                <SceneBoundary resetKey={scene.id}>
                  <SceneHost C={C} params={p} feed={feed} />
                </SceneBoundary>
              </div>
              <div className="lab-params">
                {Object.entries(scene.schema).map(([name, def]) => (
                  <ParamControl key={name} name={name} def={def} value={p[name]} onChange={(val) => setParam(v, name, val)} />
                ))}
                <div className="lab-group">
                  <button className="lab-mini" onClick={() => navigator.clipboard?.writeText(JSON.stringify(p, null, 2))}>
                    copier le JSON
                  </button>
                  <button className="lab-mini" onClick={() => resetParams(v)}>
                    valeurs par défaut
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
        <Hud />
      </main>
    </div>
  );
}

/** Une scène en erreur n'emporte pas le Lab : l'erreur s'affiche dans sa propre zone. */
class SceneBoundary extends Component<{ children: ReactNode; resetKey: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    if (this.state.error) return <pre className="lab-error">Erreur de la scène : {String(this.state.error.stack ?? this.state.error)}</pre>;
    return this.props.children;
  }
}

function SceneHost({ C, params, feed }: { C: SceneDef["Component"]; params: ParamValues; feed: ScanFeed }) {
  const { tier, caps } = useTier();
  return <C params={params} feed={feed} tier={tier} caps={caps} />;
}
