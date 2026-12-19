// Son de fin d'une action : deux notes synthétisées, aucune ressource à charger. Le choix reste sur ce PC.

const KEY = "cleanpeak.sound.off";

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "1";
  } catch (e) {
    console.warn("préférence illisible", e);
    return true;
  }
}

export function setSound(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "1");
  } catch (e) {
    console.warn("préférence non enregistrée", e);
  }
}

/** Deux notes montantes si tout est fait, une seule, plus grave, sinon. */
export function chime(ok: boolean) {
  if (!soundOn() || typeof AudioContext === "undefined") return;
  const ctx = new AudioContext();
  const notes = ok ? [659.25, 987.77] : [392];
  notes.forEach((hz, i) => {
    const at = ctx.currentTime + i * 0.12;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = hz;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.09, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.7);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.75);
    if (i === notes.length - 1) osc.onended = () => void ctx.close().catch((e: unknown) => console.warn("son", e));
  });
}
