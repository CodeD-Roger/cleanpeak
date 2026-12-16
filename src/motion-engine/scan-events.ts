// Traduction des événements réels du moteur (ScanProgress) en grandeurs d'animation.

export interface ScanProgressEvent {
  rule_id: string;
  rule_index: number;
  rule_count: number;
  files_seen: number;
  candidates: number;
  bytes: number;
  current?: string | null;
}

/**
 * Fraction globale 0..1. Le nombre d'entrées d'une règle n'est pas connu d'avance : dans sa
 * tranche, on avance de façon asymptotique (jamais 100 % avant que la règle suivante démarre),
 * ce qui reste vrai sans rien inventer.
 */
export function scanFraction(p: ScanProgressEvent, softScale = 4000): number {
  if (p.rule_count <= 0) return 0;
  const within = 1 - Math.exp(-p.files_seen / softScale);
  return Math.min(1, (p.rule_index + 0.9 * within) / p.rule_count);
}

/**
 * Fraction stricte : seules les règles TERMINÉES comptent (aucune estimation dans une règle dont
 * le volume est inconnu). `null` si le total n'est pas fiable : l'interface reste indéterminée.
 */
export function strictScanFraction(p: ScanProgressEvent): number | null {
  if (!(p.rule_count > 0) || !(p.rule_index >= 0)) return null;
  return Math.min(1, p.rule_index / p.rule_count);
}

export interface ScanTrace {
  kind: "cleanpeak-scan-trace";
  note: string;
  files_generated: number;
  duration_ms: number;
  events: { t_ms: number; progress: ScanProgressEvent }[];
  report: { rules: unknown[]; candidates: number; bytes: number };
}

/**
 * Rejoue une trace réelle sur l'horloge : chaque événement est émis à son horodatage
 * d'origine multiplié par `stretch` (1 = temps réel). `onDone` à la fin de la trace.
 */
export class TraceReplayer {
  private t = 0;
  private i = 0;
  constructor(
    private trace: ScanTrace,
    private onEvent: (p: ScanProgressEvent) => void,
    private onDone: () => void,
    public stretch = 1,
  ) {}
  get elapsedMs() {
    return this.t;
  }
  get finished() {
    return this.i > this.trace.events.length;
  }
  step(dtMs: number) {
    if (this.finished) return;
    this.t += dtMs;
    const ev = this.trace.events;
    while (this.i < ev.length && ev[this.i].t_ms * this.stretch <= this.t) this.onEvent(ev[this.i++].progress);
    if (this.i === ev.length && this.trace.duration_ms * this.stretch <= this.t) {
      this.i++;
      this.onDone();
    }
  }
}
