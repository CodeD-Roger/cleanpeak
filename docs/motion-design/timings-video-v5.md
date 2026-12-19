# Chorégraphie de CleanMyMac 5 et Moonlock, relevée sur vidéo

Sources : démonstration CleanMyMac 5 (20 min, utile dès 1 min 58) et présentation Moonlock, 1080p à 30 i/s.
Précision : ±33 ms. Les positions suivent notre gabarit du kit presse (image à gauche, texte à droite) ;
c'est le mouvement qui vient de la vidéo.

| Moment | Mesure | Code |
|---|---|---|
| Premier lancement | film 8,7 s, se termine sur le fond violet vide | `src/app/OpeningFilm.tsx` |
| Arrivée de l'accueil | moniteur posé à 0,5 s ; barre, titre, signature à 0,9 s ; bouton à 1,3 s | `.cm-arriving` (`motion.css`) |
| Essuie-glace | départ 1,45 s ; vers la gauche 0,75 s ; arrêt 0,15 s ; retour 0,7 s ; poussière aux deux bords | `src/peak/wiperMotion.ts`, `Wiper.tsx` |
| Changement de module | fond fondu ~400 ms ; sortie vers le haut 200 à 270 ms ; vide ~100 ms ; entrée par le bas 270 ms, floue puis nette | `motion.css`, `shell.css` |
| Bouton rond | reste en place, change de couleur en 130 à 200 ms | `cmm5.css` |
| Lancement d'une analyse | rail 300 à 400 ms ; l'illustration grandit de ~10 % puis bascule en 3D (période 2 à 3 s) | `ScanHero` (`Swap.tsx`) |
| Analyse vers résultats | illustration d'abord, texte 60 ms après | `Swap.tsx` |
| Examiner | la feuille blanche s'ouvre depuis la carte cliquée, 130 à 170 ms ; le retour l'y referme | `Swap.tsx`, `[data-sheet]` |
| Exécution | carte de verre 75 % × 75 %, petite illustration à gauche, lignes avec camembert | `ExecCard` (`CleanupView.tsx`) |
| Fin | illustration ×1,45 débordant à gauche, 200 à 270 ms | `cleanup.css` |
| Entretien intelligent | cinq cartes égales, puis la carte active s'agrandit ; relais de carte en carte 300 à 400 ms | `SmartCareView.tsx` |
| Lumière de fond pendant l'analyse | tourne dans le sens antihoraire, ~18 s par tour ; fixe au repos | `.cm-drift` |

## Moonlock (visuel seulement)

Tableau de bord indigo (grande carte ~69 %, halo vert et portable, recommandations, colonne de faits) et
« Malware Scanner » prune (octogone aux lunettes, choix du type d'analyse, verdict). Illustrations redessinées en
vectoriel dans `src/modules/moonlock/art.tsx`. Non repris faute de fonction réelle : VPN, inspecteur
réseau, planificateur.

Mouvement réduit : pas de film, pas d'essuie-glace, changements immédiats.
