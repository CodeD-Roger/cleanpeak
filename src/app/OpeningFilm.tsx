// Film d'ouverture du modèle (bundle `Features_IntroFlow`, 8,7 s, recompressé à 2,4 Mo) : joué une
// seule fois, au premier lancement. Il finit sur le fond violet vide où l'accueil arrive. Passer, Échap
// ou une lecture impossible mènent toujours à l'accueil ; jamais joué en mouvement réduit.

import { useCallback, useEffect, useRef } from "react";
import { useI18n } from "../i18n";
import film from "../assets/film/ouverture.mp4";

const KEY = "cleanpeak.film-vu";
export const FILM_EVENT = "cleanpeak:film";

export function filmDue(): boolean {
  if (typeof HTMLMediaElement === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches !== false) return false;
  try {
    return localStorage.getItem(KEY) === null;
  } catch (e) {
    console.error("film d'ouverture : mémoire locale illisible", e);
    return false;
  }
}

export function OpeningFilm({ onEnd }: { onEnd: () => void }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const finish = useCallback(() => {
    try {
      localStorage.setItem(KEY, "1");
    } catch (e) {
      console.error("film d'ouverture : mémoire locale refusée", e);
    }
    onEnd();
  }, [onEnd]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    let live = true;
    v.play().catch(() =>
      // Lecture sonore refusée sans geste de l'utilisateur : on joue le film en silence.
      {
        if (!live) return;
        v.muted = true;
        v.play().catch((e: unknown) => {
          if (!live) return;
          console.error("film d'ouverture", e);
          finish();
        });
      },
    );
    // Codec absent ou lecture bloquée sans erreur : l'accueil ne doit jamais attendre le film.
    const stuck = window.setTimeout(() => v.currentTime === 0 && finish(), 4000);
    const key = (e: KeyboardEvent) => e.key === "Escape" && finish();
    window.addEventListener("keydown", key);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onCalm = () => calm.matches && finish();
    calm.addEventListener("change", onCalm);
    return () => {
      live = false;
      window.clearTimeout(stuck);
      window.removeEventListener("keydown", key);
      calm.removeEventListener("change", onCalm);
    };
  }, [finish]);

  return (
    <div className="cm-film" role="dialog" aria-label={t("film.label")}>
      <video ref={video} src={film} playsInline onEnded={finish} onError={finish} onTimeUpdate={(e) => e.currentTarget.currentTime >= 8.65 && finish()} />
      <button type="button" onClick={finish}>
        {t("film.skip")}
      </button>
    </div>
  );
}
