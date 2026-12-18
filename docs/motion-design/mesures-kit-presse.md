# Mesures du kit presse CleanMyMac 5 (2026-12-18)

Sources : kit presse officiel MacPaw (`~/atelier/projet-nettoyeur/2026-12-18-recherche-videos/presse/kit/Screenshots/*.jpg`,
2744 × 1740 px, fenêtre Retina 2512 × 1508 px = **1256 × 754 pt**) et vidéo `macpaw/main-topper-en.mp4`
(2240 × 1440, 30 i/s). Mouvement : `~/atelier/projet-nettoyeur/2026-12-18-recherche-videos/SYNTHESE.md`.

Ce document rassemble les cotes relevées par l'agent de fidélité (session du 2026-12-18) et posées
dans le code, où chaque valeur cite sa source en commentaire. Unité de mise en page : `--pt`
(`src/app/shell.css`), soit 1 pt de la fenêtre de référence, borné à 0,72..2,2 px : les proportions
tiennent de 980 × 640 à 2560 × 1440.

## 1. Fenêtre et barre latérale (`src/app/shell.css`)

| Élément | Valeur | Source |
|---|---|---|
| Barre déployée (accueil d'un module) | 263 pt | `cmm.smartCare.intro.jpg` |
| Rail d'icônes (analyse, résultats) | 92 pt | `cmm.smartCare.results.withThreats.jpg` |
| Premier élément | centré à 96,5 pt du haut, pas de 62,75 pt | bandes de texte 222 / 347 / 473 px |
| Pied (Mes outils, Mon activité) | centrés à 110,5 pt et 47,5 pt du bas | bandes 1314 / 1439 px |
| Pastille de l'élément actif | 228 × 52,5 pt, à 18 pt du bord, rayon 14 pt ; liseré 1 pt lilas ≈ 35 %, fond lilas ≈ 24 % | x 152..608, y 179..284 px |
| Pastille en rail | carré 55 × 55 pt centré à 49 pt | x 159..269 px |
| Icône | 24 pt (PNG @2x 48 px du bundle), à 40 pt du bord ; en rail centrée à 49 pt | |
| Libellé | x = 82,5 pt, 15 pt Medium, blanc | 281 px |
| Contenu | 8 modules, pas de logo, pas de titres de groupe ; pied Mes outils + Mon activité | `cmm.smartCare.intro.jpg` |

## 2. Barre de titre (mode rail)

| Élément | Valeur |
|---|---|
| Hauteur | 55 pt |
| « Recommencer » | x = 125 pt (33 pt après le rail), y = 27,5 pt, 15 pt Semibold, chevron |
| Titre du module | centré sur la zone de contenu (x = 1459 px), 15 pt Medium, lilas ≈ 72 % |

Ajout Windows : raccourcis Quarantaine / Surveillance / Réglages à droite de la barre de titre (sans équivalent CMM 5).

## 3. Écran d'accueil d'un module (`src/cmm5/ModuleIntro.tsx`, `cmm5.css`)

| Élément | Valeur |
|---|---|
| Grille | colonnes 50,4 % / reste de la zone de contenu |
| Illustration | boîte carrée 380 pt, centrée à 25,1 % de la zone de contenu (x = 512 pt fenêtre) et à 48,7 % de la hauteur (367 pt sur 754) ; Smart Care : 743 px visibles pour 779 px utiles du HEIF 800 |
| Bloc texte | bord gauche à 50,4 % de la zone, centré à 354 pt (13 pt au-dessus du centre de l'image) |
| Titre | x = 763,5 pt ; capitale 64 px → SF ≈ 46 pt ; en Inter 44 pt (chasse plus large), calé sur la largeur mesurée (« Smart Care » = 231,5 pt) |
| Sous-titre | 19 pt, pas de ligne 25 pt, 1re ligne 63 pt sous le haut des capitales du titre, lilas translucide (≈ #d9c3f2 sur Smart Care) |
| Puces | pas de 54 pt, icône 32 pt (PNG @2x 64 px), texte 15,5 pt Semibold à x = 813 pt |
| « by MacPaw » (Smart Care seulement) | bord droit à 27 pt, centre à 35 pt du bas, 94 × 16 pt |

Police : SF Pro n'est pas redistribuable sous Windows → Inter variable (OFL, `src/assets/fonts/`).

## 4. Bouton universel (`src/cmm5/ScanButton.tsx`)

| Élément | Valeur |
|---|---|
| Disque | Ø 100 pt (bord 1411..1611 px), centré sur la zone de contenu |
| Position | CMM 5 : centre à 736,5 pt sur 754 (déborde sous la fenêtre). Windows rognerait : bas à 14 pt |
| Liseré | 2 pt clair (#eee0fc au sommet sur Smart Care) |
| Libellé | capitale 26 px → 18 pt |
| Halo | texture `CMM5UbiquitousButton.bundle/auroraColor<Module>`, floutée, rotation 20 s (binaire) |
| Arc Stop | progression réelle sur le liseré, sens horaire depuis le haut (vidéo 3,5 s) |

## 5. Smart Care — analyse et résultats (`src/smart-care/smart-care.css`)

| Disposition | Valeur | Source |
|---|---|---|
| Résultats | grille à 28 pt du rail et 32 pt du bord droit ; haut 173 pt, bas 84 pt ; deux rangées égales, écart 17 pt ; rangée haute en tiers, basse en moitiés ; rayon ≈ 16 pt | kit `cmm.smartCare.results.withThreats.jpg` (fenêtre 2202 px pour 1256 pt) |
| Analyse | haut 75 pt, bas 72 pt ; rangée haute 70 %, basse 30 % ; carte active 57 % de la largeur, voisines 21,5 % ; rangée basse alignée sur la carte active | vidéo 3 s et 7 s (fenêtre 971 px pour 1256 pt) |
| Titre des résultats | centré, ≈ 116 pt du haut | kit |

Écart assumé : la grille s'arrête à 126 pt du bas (au lieu de 72 / 84) et commence à 150 pt aux
résultats, parce que le bouton reste entier dans la fenêtre Windows au lieu de déborder.

## 6. Fonds de fenêtre (`src/cmm5/tokens.css`)

Grille 6 × 4 de médianes 24 × 24 px relevée dans chaque capture (outil `fond.py` de
`~/atelier/projet-nettoyeur/2026-12-18-fidelite-visuelle/outils/`), hors illustration et texte.
Modèle : dégradé vertical gauche + trois halos (milieu gauche, coin haut droit, coin bas droit).
Une paire de couleurs par module et par état (accueil, résultats) ; valeurs dans `tokens.css`.

## 7. Limites

- Captures fixes : rien sur le survol, le pointeur ni la cadence 60 i/s native.
- Les captures du kit sont des montages marketing (ombre de fenêtre, coins) : les cotes sont prises dans la fenêtre seule.
- Dimensions de texte en SF Pro, reproduites en Inter : la largeur des mots diffère de quelques pour cent.
