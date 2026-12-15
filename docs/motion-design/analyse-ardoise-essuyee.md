# Animation n° 1 — « L'ardoise qu'on essuie » (analyse Smart Scan)

Statut : **en itération** (cycle référence → variantes → enregistrement → audit Codex → corrections).
Scène du Lab : `cleanpeak-slate-scan` (`src/lab/scenes/SlateScan.tsx`, `src/lab/scenes/slate/`).

## 1. Ce que la référence enseigne (principes, pas visuels)

Source mesurée : vidéo publique officielle `z2jrDaV1bWA`, 121–132 s, plan d'écran continu,
23,976 i/s (une image = 41,7 ms, toute durée à ±83 ms). Détail et storyboard : dépôt privé
`ardoise-motion-references` et `~/atelier/projet-nettoyeur/motion/2026-12-15-ref-smartcare/`.

| Moment | Mesure | Principe retenu |
|---|---|---|
| Sortie de l'écran d'accueil | ≈ 290 ms, accélérée | on dégage le contexte avant d'entrer |
| Entrée de la grille | ≈ 375 ms, objets flous → nets, éclairage qui monte | la profondeur de champ et la lumière font l'entrée, pas un grand déplacement |
| Activité | un seul foyer allumé à la fois, le reste atténué | une seule chose à regarder |
| Passage d'une étape à l'autre | ≈ 170–250 ms, in-out | le contenu bouge vite, le contexte lentement |
| Révélation finale | ≈ 210 ms puis **immobilité totale** | aucune boucle au repos |
| Changement de module (mesure antérieure) | fond linéaire ≈ 500 ms, surcroît de lumière +8 % qui retombe en ≈ 650 ms | la lumière dépasse puis se pose |

Ce qui **n'est pas** repris : grille de tuiles, objets 3D en plastique brillant, dégradés violets,
bouton rond, textes, mise en page. CleanPeak raconte autre chose avec un autre objet.

## 2. Le concept

Une ardoise d'écolier en schiste, posée dans le noir, couverte d'un voile de craie et de
traces d'anciens effacements. L'analyse **l'essuie** : un front de lumière rasante la traverse ;
derrière lui la pierre redevient noire, légèrement humide puis satinée ; la poussière soulevée
est la mesure de ce qui a été trouvé. À la fin, un reflet traverse la pierre propre, la lumière
dépasse brièvement et se pose, puis le résultat apparaît. Plus rien ne bouge.

Tout est vrai : front = progression réelle lissée (`feed.display`, jamais en avance) ; intensité
de la lumière rasante = débit réel de fichiers lus ; nombre de grains = hausse réelle du nombre
de candidats (45 grains / 1 000) ; fin = événement de fin du moteur.

## 3. Storyboard

| t | État | Image |
|---|---|---|
| repos | ardoise voilée, éclairage ambiant, ombre de contact serrée | rien ne bouge |
| 0 ms (début réel) | la lumière de travail monte, linéaire 520 ms | contexte d'abord |
| +90 ms | l'ardoise se soulève (ressort k=170, c=21, ζ≈0,8), l'ombre s'élargit et s'adoucit | objet ensuite |
| +180 ms | le front apparaît (in-out 320 ms) | |
| analyse | le front suit la progression réelle ; grains au front ; statut discret (%, dossier) | |
| fin réelle | le front s'éteint (out-quart 380 ms) ; reflet diagonal +140 ms / 900 ms ; surcroît de lumière +9 % à 380 ms, retombée ~700 ms | lumière d'abord |
| +520 ms | le résultat apparaît (260 ms, montée de 10 px) | objet ensuite |
| ~2,5 s | plus rien ne bouge ; l'horloge est libérée | stabilité |

Mouvement réduit : fondus de 150 ms, ni déplacement, ni reflet balayant, ni grains.
Niveaux : `balanced` sans éclats de mica, `low` sans détail fin et grains réduits à 15 %.

## 4. Spécification technique

- WebGL2 sans bibliothèque (choix argumenté dans `rendu-3d.md`). 4 passes : fond, ombre de
  contact, ardoise (maillage chanfreiné ~700 sommets), grains (`gl.POINTS`).
- Matière procédurale : bruit fBm (pierre, feuillets, strates du chant), relief par gradient de
  surface (dérivées écran, aucun échantillonnage en plus), GGX + Fresnel de Schlick, ciel
  d'atelier en reflet, éclats de mica, tonalité ACES, tramage ±1/255 contre les bandes.
- Coût : aucune texture, aucune allocation par image (grains en tableaux typés préalloués).
- Horloge commune (`ticker`) ; la scène se désabonne quand tout est immobile.

## 5. Variantes au Lab

`mode` : balayage (gauche → droite), onde (depuis le centre), diagonale. Largeur du front,
densité de grains, relief, mica, hauteur de caméra, teinte du front.

## 6. Journal des itérations

| Version | Écart principal constaté | Correction |
|---|---|---|
| v1 | cadrage trop serré (ardoise rognée), craie uniforme « béton », pierre propre grise, front néon | caméra reculée, craie en nuages + traînées, pierre plus sombre, front plus doux |
| v2 | état final propre plus terne que l'état sale : le moment-clé ne récompense pas | → audit Codex n° 1 |
| audit 1 (Codex `gpt-6.3-astra`) | **5,3/10**. Bloquant : pierre propre grise et uniforme. Majeurs : front qui traverse 2/3 en 400 ms, reflet final peu lisible, résultat trop petit et ambigu, front « masque », grains en bulles qui traînent, halos du fond trop présents, identifiant technique affiché | tout ci-dessous |
| v3 | front affiché à vitesse plafonnée (115 %/s, jamais en avance — vérifié par image) ; la fin visuelle attend le front ; noyau 0,5 % / pénombre 2,5 % / traîne humide 7 % ; grains 0,7–3 px, 450–1 000 ms ; résultat 42 px « 16 Mo à examiner », précision +70 ms ; statut en libellés utilisateur, catégorie ≤ 1 / 400 ms ; halos −35 % ; surcroît +14 % sur la pierre, fini en 680 ms ; reflet de studio oblique | nouveaux défauts vus : crénelage en blocs du relief, front en « fissure », pierre propre qui fait aluminium brossé |
| v4 | relief filtré selon l'empreinte du pixel (`fwidth`), frontière ondulée basse fréquence, satiné irrégulier (rugosité 0,46 ± 0,13), chant mat, feuillets basse fréquence, mica perceptible | → audit Codex n° 2 |
| audit 2 | **5,9/10** (+0,6). Bloquant inchangé : la pierre propre reste moins séduisante que la sale (gris moyen, ondulations molles → plastique/métal). Majeurs : rattrapage encore mécanique (tester 75–85 %/s, accélération ≤ 240 %/s²) ; front encore « ligne » (noyau −40 %, pénombre 4 %, traîne humide 10 %) ; position du front non recalée sur le % affiché aux extrémités (±2 points) ; reflet final trop bref et trop vif (550–700 ms, −25 %) ; vide typographique entre statut et résultat ; poussière invisible à taille réelle (65 % de 1–1,7 px, opacité 0,35–0,65) | **à faire en v5**, priorité : image fixe de l'état final d'abord |

**Question de fond soulevée à l'audit 2** : la métaphore montre une pierre *nettoyée* alors que
l'analyse n'a encore rien supprimé. Piste : pendant l'analyse, la lumière rasante **révèle** la
craie (elle devient visible, comptée) ; l'essuyage n'a lieu qu'au nettoyage confirmé. À trancher
par CodeD-Roger, avec le choix du concept après le renommage en CleanPeak.

Défaut antérieur corrigé en chemin : la surveillance des performances gardait l'horloge
éveillée en permanence (boucle d'images jamais arrêtée, dans le Lab **et l'application**) ;
elle est devenue un observateur passif (`ticker.observe`).
