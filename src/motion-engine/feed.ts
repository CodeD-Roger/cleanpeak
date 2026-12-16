// Flux d'analyse partagé : alimenté par les VRAIS événements (Tauri en production, trace
// réelle rejouée dans le Lab). Les changements d'état discrets notifient React ; les valeurs
// continues (progression lissée, débit) se lisent à chaque image.

import { ticker, type Ticker } from "./clock";
import { ProgressFollower, RateMeter } from "./progress";
import { scanFraction, type ScanProgressEvent } from "./scan-events";

export type ScanPhase = "idle" | "scanning" | "done";

export interface ScanSummary {
  candidates: number;
  bytes: number;
}

export class ScanFeed {
  phase: ScanPhase = "idle";
  last: ScanProgressEvent | null = null;
  /** Identifiants des règles déjà terminées, dans l'ordre. */
  finishedRules: string[] = [];
  summary: ScanSummary | null = null;
  /** Derniers compteurs réels connus par règle (candidats, octets, entrées vues). */
  results: Record<string, { candidates: number; bytes: number; files: number }> = {};
  readonly follower = new ProgressFollower();
  readonly rate = new RateMeter();
  /** Progression affichée (lissée), avancée une seule fois par image quel que soit le nombre de vues. */
  display = 0;
  /** Événement → fraction 0..1 (défaut : `scanFraction`). Smart Scan impose la version stricte. */
  fraction: (ev: ScanProgressEvent) => number = (ev) => scanFraction(ev);
  private clockMs = 0;
  private off: (() => void) | null = null;
  constructor(private clock: Ticker = ticker) {}

  private run() {
    if (this.off) return;
    this.off = this.clock.add((dt) => {
      this.display = this.follower.step(dt);
      if (this.phase !== "scanning" && (this.follower.finished || this.phase === "idle")) {
        this.off?.();
        this.off = null;
      }
    });
  }
  private version = 0;
  private listeners = new Set<() => void>();

  start() {
    this.phase = "scanning";
    this.last = null;
    this.finishedRules = [];
    this.summary = null;
    this.results = {};
    this.follower.reset();
    this.rate.rate = 0;
    this.display = 0;
    this.run();
    this.bump();
  }
  /** `tMs` : horodatage de réception (horloge de l'appelant). */
  push(ev: ScanProgressEvent, tMs: number) {
    const ruleChanged = !this.last || this.last.rule_id !== ev.rule_id;
    if (ruleChanged && this.last) this.finishedRules = [...this.finishedRules, this.last.rule_id];
    this.last = ev;
    this.results[ev.rule_id] = { candidates: ev.candidates, bytes: ev.bytes, files: ev.files_seen };
    this.clockMs = tMs;
    this.follower.set(this.fraction(ev));
    this.rate.sample(ev.files_seen, tMs);
    if (ruleChanged) this.bump();
  }
  finish(summary: ScanSummary) {
    if (this.last) this.finishedRules = [...this.finishedRules, this.last.rule_id];
    this.phase = "done";
    this.summary = summary;
    this.follower.complete();
    this.run();
    this.bump();
  }
  reset() {
    this.phase = "idle";
    this.last = null;
    this.finishedRules = [];
    this.summary = null;
    this.results = {};
    this.follower.reset();
    this.display = 0;
    this.off?.();
    this.off = null;
    this.bump();
  }
  get lastEventMs() {
    return this.clockMs;
  }
  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };
  getVersion = () => this.version;
  private bump() {
    this.version++;
    for (const l of this.listeners) l();
  }
}
