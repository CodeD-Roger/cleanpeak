# Identité visuelle CleanPeak — « ardoise »

> Fondation posée pour l'exercice 2 de la Phase 6 (sous-tâche 2.1).
> Direction arbitrée par CodeD-Roger le 2026-12-16 : **« ardoise qu'on essuie »**.
> Ce document fixe le langage ; les tokens sont dans `src/styles/identity.css` ;
> un aperçu cliquable est dans `~/atelier/projet-nettoyeur/2026-12-16-identite-cleanpeak/moodboard.html`.
> **Rien de ce qui suit n'est branché dans l'app** — l'exercice 2.2 → 2.7 le fera.

---

## 1. Manifeste

CleanPeak n'est pas un détergent lumineux ni un robot aseptisé. C'est une **pierre qu'on
essuie** : quelque chose de dense, de mat, de patiné, qui s'éclaire par en-dessous quand on
y travaille. L'outil doit donner la sensation d'un atelier minéral — un établi en schiste
sous une lampe basse, pas un showroom. L'utilisateur qui lance un nettoyage doit sentir
qu'il **révèle** une surface, pas qu'il clique un bouton néon. La couleur dominante est
celle d'une ardoise d'école ; l'accent est un cuivre oxydé qui vieillit bien. Rien ne
scintille. Tout a une épaisseur.

Trois règles qui cadrent chaque décision :

1. **La matière passe avant l'effet.** Si un gradient, une animation ou un glow ne
   raconte pas la densité de la pierre ou la patine du métal, il dégage.
2. **Le mouvement est rare et justifié.** La scène d'ardoise est une récompense ;
   le reste de l'interface se tient tranquille.
3. **Le mode sombre est l'état naturel, le mode clair est un éclairage de jour.**
   Les deux doivent lire comme la même matière sous deux lumières, pas comme deux
   thèmes différents.

---

## 2. Palette

Toutes les valeurs sont en sRGB 8-bit. Les contrastes WCAG sont donnés contre le fond
principal du thème concerné (dark : `--cp-ardoise-900` #14181F ; light : `--cp-papier-50`
#F4EFE4). Les paires marquées **AA** passent 4.5:1 pour texte normal ; **AA-UI** passe
3:1 (acceptable pour composants d'interface non-textuels : bordure de bouton, icône de
24 px, chevron).

### 2.1 Ardoise (fond, profondeur) — dark-first

| Nom | Hex | Usage | Contraste sur `--cp-craie-50` |
|---|---|---|---|
| `--cp-ardoise-990` | `#0A0D12` | fond le plus bas (scène, modale backdrop) | 17.4 ✓ |
| `--cp-ardoise-950` | `#10141B` | fond d'application | 15.6 ✓ |
| `--cp-ardoise-900` | `#14181F` | **fond principal**, sidebar | 13.8 ✓ |
| `--cp-ardoise-800` | `#1B2029` | surface carte, panel | 11.4 ✓ |
| `--cp-ardoise-700` | `#232A35` | surface hover, input | 9.3 ✓ |
| `--cp-ardoise-600` | `#2E3745` | bordure forte, divider accentué | 6.9 ✓ |
| `--cp-ardoise-500` | `#3B4556` | bordure, chevron désactivé | 5.0 ✓ |
| `--cp-ardoise-400` | `#52607A` | texte faible (dark), icône inactive | 3.4 AA-UI |

### 2.2 Craie (texte, lumière)

| Nom | Hex | Usage | Contraste sur ardoise-900 |
|---|---|---|---|
| `--cp-craie-50` | `#ECE6DA` | **texte principal** (dark), highlight | 13.8 ✓ |
| `--cp-craie-100` | `#D5CFC3` | texte secondaire, label de carte | 10.7 ✓ |
| `--cp-craie-200` | `#B9B2A4` | texte atténué, placeholder | 7.3 ✓ |
| `--cp-craie-300` | `#948D7F` | texte faible, timestamp | 4.6 ✓ (limite) |
| `--cp-craie-400` | `#6F6A5E` | divider sur fond sombre, meta désactivée | 2.9 — non-texte |

La craie n'est **pas** blanc pur. Un blanc #FFFFFF sur ardoise ressemble à du plastique ;
la craie a un ton chaud légèrement crémeux qui raconte l'usure.

### 2.3 Cuivre (accent, action)

Le cuivre est **patiné**, pas orange néon. Il doit évoquer un métal oxydé sous une
lumière chaude, pas un bouton de signalisation. Deux teintes nécessaires : une pour le
remplissage (bouton, barre, anneau de progression) et une plus claire pour le texte-lien
(contraste suffisant sur dark).

| Nom | Hex | Usage | Contraste sur ardoise-900 |
|---|---|---|---|
| `--cp-cuivre-800` | `#6E4428` | pressed, texte lien sur craie (light) | sur ardoise : 1.9 — non-texte |
| `--cp-cuivre-700` | `#8E5635` | cuivre profond (ombre de bouton, bord bas) | 2.6 AA-UI limite |
| `--cp-cuivre-600` | `#A66841` | hover sur light, bordure d'anneau | 3.4 AA-UI ✓ |
| `--cp-cuivre-500` | `#B8744A` | **accent principal** (fill bouton, anneau) | 4.1 AA-UI ✓ |
| `--cp-cuivre-400` | `#CA8A64` | hover dark | 5.1 AA ✓ |
| `--cp-cuivre-300` | `#DBA383` | **texte lien / accent lisible** sur dark | 6.6 AA ✓ |
| `--cp-cuivre-200` | `#E6B697` | halo discret, ombre portée accentuée | 8.0 ✓ |
| `--cp-cuivre-100` | `#F0D1BA` | fond d'alerte douce sur light | 10.1 ✓ |

Règle : **un bouton rempli utilise `--cp-cuivre-500` avec texte `--cp-craie-50`**
(contraste 3.3 — acceptable pour un libellé bouton 15–16 px semi-bold, borderline pour
texte fin). Si le libellé doit descendre à 13 px ou regular, utiliser `--cp-cuivre-700`
comme fond avec texte craie (contraste 5.2). Le cuivre n'est **jamais** un fond de page.

### 2.4 Verre & brume (surfaces en avant)

| Nom | Hex / rgba | Usage |
|---|---|---|
| `--cp-brume-dark` | `rgba(20, 24, 31, 0.72)` | backdrop dialog sur dark |
| `--cp-brume-light` | `rgba(244, 239, 228, 0.76)` | backdrop dialog sur light |
| `--cp-surface-glass` | `rgba(35, 42, 53, 0.66)` | carte vitrée (option, à utiliser avec parcimonie — jamais avec backdrop-filter sur toute l'app) |

### 2.5 États (sémantiques — terre, pas néon)

Volontairement désaturés, cohérents avec l'ardoise.

| Rôle | Nom | Hex dark | Hex light | Contraste dark |
|---|---|---|---|---|
| succès | `--cp-malachite-500` | `#5A9A77` | `#3F7B5C` | 5.8 ✓ |
| info | `--cp-lagon-500` | `#5A8FA8` | `#3D6F85` | 5.1 ✓ |
| avertissement | `--cp-soufre-500` | `#C9A24A` | `#8C6F28` | 7.7 ✓ |
| erreur | `--cp-rouille-500` | `#B85138` | `#8E3A23` | 4.6 ✓ |
| neutre inactif | `--cp-craie-300` | `#948D7F` | `--cp-ardoise-500` `#3B4556` | 4.6 / 5.0 |

### 2.6 Mode clair (papier de craie)

Le mode clair n'est pas « dark inversé ». C'est l'ardoise sous une **lumière naturelle
d'atelier**, légèrement ocrée.

| Nom | Hex | Usage |
|---|---|---|
| `--cp-papier-50` | `#F4EFE4` | fond principal (teinte craie délavée, pas blanc pur) |
| `--cp-papier-100` | `#EBE4D2` | fond secondaire, sidebar |
| `--cp-papier-200` | `#DDD4BE` | surface hover |
| `--cp-papier-300` | `#C7BEA5` | divider |
| `--cp-encre-900` | `#14181F` | texte principal (identique à `--cp-ardoise-900`) |
| `--cp-encre-700` | `#3B4556` | texte secondaire |
| `--cp-encre-500` | `#6F6A5E` | texte atténué |

Le cuivre reste strictement le même en light et en dark (c'est la couleur du métal, pas
de la peinture). Le contraste du cuivre-700 (#8E5635) sur papier-50 : 5.1 ✓.

---

## 3. Typographie

### 3.1 Familles

Pile système, zéro Google Font, zéro téléchargement. L'app est desktop ; la police par
défaut du système d'exploitation est déjà la meilleure pour le corps du texte (hinting
natif, poids variables disponibles). Deux rôles seulement.

```
--cp-font-display: "SF Pro Display", "Segoe UI Variable Display", "Inter", "Roboto",
                   system-ui, -apple-system, "Helvetica Neue", sans-serif;
--cp-font-body:    "SF Pro Text", "Segoe UI Variable Text", "Inter", "Roboto",
                   system-ui, -apple-system, "Helvetica Neue", sans-serif;
--cp-font-mono:    "SF Mono", "Cascadia Mono", "JetBrains Mono", "Consolas",
                   ui-monospace, monospace;
```

**Pourquoi pas une Google Font** : parce que l'app est Tauri/WebView2 ; charger Inter
depuis un CDN introduit une dépendance réseau au premier rendu, un décalage de police,
et casse le dark-mode natif au démarrage. Le fallback système rend immédiatement.

**Pourquoi pas de police serif** : la métaphore ardoise suggère une écriture à la craie,
mais une vraie fonte d'écriture ferait kitsch. Le sans-serif système sobre laisse la
scène d'ardoise porter seule la métaphore.

### 3.2 Échelle

| Rôle | Jeton | Taille | Interligne | Graisse | Usage |
|---|---|---|---|---|---|
| Hero | `--cp-fs-hero` | `clamp(2.25rem, 4vw, 3.5rem)` | 1.05 | 600 | titre de scène SmartScan |
| Display | `--cp-fs-display` | 2rem (32 px) | 1.15 | 600 | titre de vue |
| Titre 1 | `--cp-fs-h1` | 1.5rem (24 px) | 1.2 | 600 | en-tête de panneau |
| Titre 2 | `--cp-fs-h2` | 1.1875rem (19 px) | 1.3 | 600 | section |
| Titre 3 | `--cp-fs-h3` | 1rem (16 px) | 1.35 | 600 | sous-section, carte |
| Corps | `--cp-fs-body` | 0.9375rem (15 px) | 1.5 | 400 | paragraphe |
| Petit | `--cp-fs-small` | 0.8125rem (13 px) | 1.4 | 400 | meta, label |
| Micro | `--cp-fs-micro` | 0.75rem (12 px) | 1.35 | 500 | badge, caption |
| Bouton | `--cp-fs-button` | 0.875rem (14 px) | 1 | 500 | libellé bouton |
| Mono | `--cp-fs-mono` | 0.8125rem (13 px) | 1.45 | 400 | chemin, taille |

Kerning : laisser par défaut. `font-feature-settings: "ss01", "cv11"` **désactivé** —
pas de particularisme typographique, on vise la lisibilité OS native.

Lettrage display et hero : `letter-spacing: -0.015em`. Corps : `0`. Micro bouton :
`+0.02em` (capitales légères).

### 3.3 Chiffres

Tabular numbers partout où un chiffre peut varier (progression, taille de fichier,
compteur) : `font-variant-numeric: tabular-nums`. Un pourcentage qui saute de 48 à 50
ne doit pas faire bouger la mise en page.

---

## 4. Grille, espaces, rayons, ombres

### 4.1 Unité

Base **4 px**. Toute hauteur, marge, padding est un multiple de 4. Exceptions tolérées :
la largeur de sidebar (185 px — reprise de CMM pour l'exercice 1, à réévaluer en 2.7),
les cercles et arcs de la scène SmartScan (280 px de diamètre).

```
--cp-space-1: 4px;   --cp-space-2: 8px;   --cp-space-3: 12px;
--cp-space-4: 16px;  --cp-space-5: 20px;  --cp-space-6: 24px;
--cp-space-7: 32px;  --cp-space-8: 40px;  --cp-space-9: 56px;
--cp-space-10: 80px;
```

### 4.2 Rayons

Trois seulement — pas plus.

| Nom | Valeur | Usage |
|---|---|---|
| `--cp-radius-sharp` | 2 px | arête de carte lourde (ardoise massive) |
| `--cp-radius-soft` | 8 px | bouton, input, carte standard |
| `--cp-radius-round` | 14 px | modale, panneau principal |
| `--cp-radius-pill` | 999px | badge, chip, barre de progression |

Pas de rayon à 18 px, pas de rayon dégressif par taille. Si le composant est plus gros,
il garde `--cp-radius-round` et on fait confiance à la masse.

### 4.3 Ombres

L'ardoise est **lourde**. Les ombres sont basses, sourdes, jamais colorées en cuivre.

```
--cp-elev-0: none;
--cp-elev-1: 0 1px 0 rgba(255,255,255,0.03) inset, 0 1px 2px rgba(0,0,0,0.35);
--cp-elev-2: 0 1px 0 rgba(255,255,255,0.03) inset, 0 6px 14px rgba(0,0,0,0.42);
--cp-elev-3: 0 1px 0 rgba(255,255,255,0.04) inset, 0 20px 40px rgba(0,0,0,0.48);
--cp-elev-contact: 0 2px 10px rgba(0,0,0,0.55); /* ombre de contact courte, pour la scène */
```

Mode clair : opacité des ombres réduite à ~0.08 / 0.12 / 0.16.

### 4.4 Transitions

Réutilisent `caEaseInOut` posé par la tâche 5 (cubic-bezier 0.42, 0, 0.58, 1).

| Nom | Durée | Courbe | Usage |
|---|---|---|---|
| `--cp-dur-tap` | 120 ms | `ease-out` | retour tactile bouton |
| `--cp-dur-micro` | 180 ms | `--cp-ease-std` | hover carte, chevron |
| `--cp-dur-std` | 260 ms | `--cp-ease-std` | ouverture menu, toast |
| `--cp-dur-view` | 490 ms | `--cp-ease-std` | changement de vue (ré-utilise T5) |
| `--cp-dur-scan` | 2500 ms | `--cp-ease-std` | retombée fin de scène |

Courbes : `--cp-ease-std: cubic-bezier(0.42, 0, 0.58, 1)` (= caEaseInOut, identique au
jeton existant `--ease-in-out` de `src/styles/tokens.css`). Pour les sorties rapides
d'overlay : `--cp-ease-out: cubic-bezier(0.22, 1, 0.36, 1)`.

**`prefers-reduced-motion`** : toutes les durées ≥ 260 ms tombent à 150 ms ; les durées
< 260 ms tombent à 0 ms. La scène SmartScan passe à un fondu de 150 ms sans mouvement
(règle déjà posée dans `analyse-ardoise-essuyee.md`).

---

## 5. Langage visuel

### 5.1 Matière

L'ardoise est **grainée, pas lisse**. Les surfaces de carte portent un bruit très faible
(`background-image` d'un dégradé + un bruit SVG inline 2 % d'opacité). Jamais de
gradient saturé qui fait « bokeh ». Le seul dégradé autorisé en masse est un dégradé
ardoise → ardoise plus foncée (fond de page) ou ardoise → cuivre très sourd (halo de
scène SmartScan).

### 5.2 Lumière

L'éclairage est **rasant et bas**. Les cartes ont une fine ligne claire en haut
(`inset 0 1px 0 rgba(255,255,255,0.04)`) et une ombre basse. Jamais d'éclairage vertical
uniforme — ça fait web plat.

### 5.3 À éviter

- Gradients néon (rose/violet, cyan électrique, orange CTA).
- Icônes outline fines ultra-épurées à la Heroicons (trop clinique, ne parle pas à la
  pierre).
- Glassmorphism généralisé (seulement pour les modales et les toasts).
- Emoji dans l'UI.
- Border-radius > 14 px sur un composant d'interface.
- Animation en boucle au repos (viole la règle 2).

### 5.4 À faire

- Micro-grain de 2–4 % sur les surfaces de carte.
- Fine ligne cuivre en soulignement des sections actives (1 px, pas 3).
- Ombres de contact courtes et sombres sous les objets « posés » (scène SmartScan).
- Texte craie légèrement chaud (jamais #FFFFFF).

---

## 6. Icônes

### 6.1 Principe

**Duotone sobre, cuivre + craie, grille 24 px.** On choisit duotone pour trois raisons :

1. Les icônes outline (CMM, Heroicons) ne tiennent pas à côté d'une scène 3D de pierre —
   elles font cadeau de céréales à côté d'un couteau forgé.
2. Les icônes filled solides (SF Symbols « bold ») font jouet.
3. Le duotone laisse jouer les deux couleurs d'identité (ardoise + cuivre) sans
   pastillage.

Chaque icône est faite de deux calques :
- **forme pleine** en `currentColor` (≈ `--cp-craie-200` sur dark, `--cp-encre-700` sur
  light),
- **accent** en `var(--cp-cuivre-500)` sur 20–30 % de la surface (l'indicateur d'action,
  le point d'alerte, le contour d'anneau).

### 6.2 Grille et trait

- Boîte 24×24, zone sûre 20×20 (marge 2 px de chaque côté).
- Épaisseur minimale 2 px (traits structurels), 1.5 px autorisé pour détails secondaires.
- Angles : rayon 2 px au minimum, jamais d'angle droit sur une arête extérieure (cohérence
  avec `--cp-radius-sharp`).
- Alignement sur grille demi-pixel autorisé pour les détails intérieurs seulement.

### 6.3 Variantes

- **24 px** : usage courant sidebar, bouton.
- **16 px** : inline avec du texte (version simplifiée, un seul calque).
- **48 px** : vides de vue (empty state).

### 6.4 Exemples

Trois icônes de référence sont dessinées dans le moodboard (inline SVG, duotone) :
`analyser` (loupe + éclat cuivre), `nettoyer` (balai + poussière cuivre qui s'envole),
`protéger` (bouclier + verrou cuivre).

---

## 7. Logo provisoire

### 7.1 Marque-mot

**CleanPeak** écrit en display 600, lettrage -0.02em, les deux C capitaux, le P capital :
`CleanPeak`. Le mot est posé sans sous-titre, sans tagline. Taille minimale à l'écran :
20 px hauteur de x.

### 7.2 Idéogramme

Une **ardoise** vue en coupe de 3/4 : un losange allongé qui suggère à la fois un pic
rocheux (le « Peak ») et une tuile d'ardoise de toit. Deux plans :
- plan sombre (ardoise-900) en profondeur,
- plan éclairé par en-dessous (cuivre-500) sur la tranche inférieure.

L'idéogramme seul fait un favicon lisible à 16 px. Avec le marque-mot : idéogramme à
gauche, marque-mot à droite, séparés de 1.5× la hauteur du x.

```svg
<!-- Version 24×24, affichée dans le moodboard -->
<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
  <!-- face ardoise -->
  <path d="M4 7 L12 3 L20 7 L12 21 Z" fill="#14181F" stroke="#3B4556" stroke-width="0.8"/>
  <!-- chant éclairé cuivre -->
  <path d="M4 7 L12 21 L12 3 Z" fill="#B8744A" opacity="0.92"/>
  <!-- reflet craie -->
  <path d="M12 3 L20 7 L14 9 Z" fill="#ECE6DA" opacity="0.08"/>
</svg>
```

### 7.3 Dégagements

Autour du logo (idéogramme ou lockup), zone vide = hauteur du x de « P ». Le logo ne se
pose jamais sur une image photo ; toujours sur ardoise unie, cuivre très sourd, ou papier
unie.

---

## 8. Rapport à CMM reproduit (ce qu'on garde / repeint / remplace)

L'exercice 1 a livré un clone fidèle au pixel (sidebar 185 px, cercle 280 px, 15 modules
groupés Protection/Speed/Files, animations caEaseInOut 0.389/0.49/0.5 s). L'exercice 2
ne jette pas tout : il **garde la grammaire**, **repeint la peau**, **remplace les
éléments qui trahissent l'ADN CleanPeak**.

| Élément CMM reproduit | Décision CleanPeak | Détail |
|---|---|---|
| Sidebar 185 px, structure liste + groupes | **Gardé** | Les mesures d'ergonomie sont justes ; les groupes (Protection/Speed/Files) seront renommés en 2.2. |
| Cercle de progression 280×280 px, strokeEnd 0.389 s | **Gardé** | Cadre de référence pour la scène SmartScan ardoise (qui dessinera *dans* ce cercle). |
| Transition 490 ms entre vues (caEaseInOut, fade + scale 0.97↔1) | **Gardé** | Validé par T5, déjà implémenté. |
| Ressort entrée items 500 ms damping 16 | **Gardé** | Même timing, matière différente (surface ardoise au lieu de carte blanche). |
| Palette CMM (verts menthe #A2F6F2, lime #C7FF6B, orange ocre) | **Remplacée** | Entièrement ardoise + cuivre + craie. Aucun vert menthe, aucun lime. |
| Police `.AppleSystemUIFont` (SF Pro) | **Repeinte** | Toujours SF Pro en priorité, mais pile cross-OS avec Segoe UI Variable en second — pas de dépendance à Apple-only. |
| 15 icônes extraites de `src/cmm/icons/` (PNG 512 depuis CAR) | **Remplacées** | Suppression obligatoire (voir 2.2). Nouvelles icônes SVG duotone ardoise/cuivre, dessinées sur grille 24 px. |
| Fond de sidebar #131A26 (bleu-ardoise CMM) | **Repeint** | Devient `--cp-ardoise-900` #14181F (plus neutre, moins bleuté, plus minéral). |
| Accents verts/jaunes CMM pour états (succès / warn) | **Remplacés** | Malachite #5A9A77, soufre #C9A24A, rouille #B85138 — sémantique terre. |
| Ombres et élévations CMM (douces, bleutées) | **Repeintes** | Ombres plus sourdes et plus sombres (ardoise est lourde). |
| Scène SmartScan (arc + spinner + anneau orbit) | **Remplacée** | Scène `cleanpeak-slate-scan` (ardoise WebGL2) remplace le cercle 2D (sous-tâche 2.3). L'anneau 280 px reste comme cadre. |
| Nom et logo CleanMyMac | **Remplacés** | CleanPeak + idéogramme ardoise (section 7). |

**Trois choses qu'on ne touche pas pour l'instant** (hors scope 2.1) :
- la structure IPC `src/smart-scan/` et `crates/core` — moteur logique, indépendant du
  visuel ;
- la sidebar responsive < 1040 px livrée par T8 ;
- les modules 3D de la Phase 5 (Pièces jointes, Corbeilles…) — repeints en 2.4, pas
  ici.

---

## 9. Vérifications attendues

Avant d'approuver cette direction, CodeD-Roger doit valider trois points sur le
moodboard (chemin donné en tête) :

1. **Contraste du cuivre-500 sur ardoise-900 en lumière de jour** (fenêtre ouverte, pas
   d'écran fermé). Si le cuivre « disparaît » sur un écran bas de gamme, descendre à
   `--cp-cuivre-600` pour les boutons.
2. **Lecture de la craie à 13 px (`--cp-fs-small`)** sur ardoise-800. Si trop fin,
   remonter la pile à `--cp-craie-50` pour tous les labels secondaires.
3. **Perception du mode clair** : est-ce qu'il raconte la même matière que le mode
   sombre, ou est-ce qu'il ressemble à une app de bureau générique ? Si générique,
   charger le papier de craie (passer `--cp-papier-50` à #F0E9D8 au lieu de #F4EFE4).

---

## 10. Changelog

- **2026-12-16 — v0.1** : fondation posée (manifeste, palette, typo, grille, icônes,
  logo provisoire, rapport CMM). Tokens non branchés. Prochain pas = sous-tâche 2.2
  (nouvelles icônes SVG, remplacement de `src/cmm/icons/`).
