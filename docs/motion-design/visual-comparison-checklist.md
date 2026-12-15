# Checklist de comparaison visuelle — CleanPeak vs CleanMyMac X 4.15.15

> À effectuer sur un Mac avec les deux apps lancées côte à côte.
> Résolutions testées : 2560×1600 Retina (MacBook Pro 14") et 1920×1200.
> Tester en mode clair **et** mode sombre.

## Setup

- [ ] Télécharger `cleanpeak-macos-arm64` depuis la CI (onglet Actions → dernier run → Artifacts)
- [ ] Ouvrir le `.app` téléchargé (`xattr -d com.apple.quarantine CleanPeak.app` si bloqué par Gatekeeper)
- [ ] Installer CleanMyMac X 4.15.15 (`~/atelier/projet-nettoyeur/decompilation-*/CleanMyMacX.dmg`)
- [ ] Lancer les deux apps côte à côte, même taille de fenêtre

---

## 1. Fenêtre principale

| Point | CMM | CleanPeak | OK ? |
|---|---|---|---|
| Largeur sidebar | 185 px | mesurer | |
| Fond sidebar (clair) | blanc/très clair | | |
| Fond sidebar (sombre) | gris foncé | | |
| Espacement items sidebar | ~8 px vertical | | |
| Icône module dans sidebar | 24 px, coins arrondis | | |
| Effet scale icône au hover | ×1.08, 160 ms | | |
| Séparateurs de groupes | ligne fine | | |
| Labels groupes (Protection/Speed/Files) | gris doux, uppercase | | |

---

## 2. Smart Scan — Intro

| Point | CMM | CleanPeak | OK ? |
|---|---|---|---|
| Titre | "Welcome to CleanMyMac X" | idem | |
| Sous-titre | "Start with a nice and thorough scan…" | idem | |
| Bouton largeur | 362 px | | |
| Bouton hauteur | 44 px | | |
| Bouton coins | ~10 px | | |
| Typographie | SF Pro Regular | SF Pro (système) | |
| Bouton label | "Let's Get Started!" | idem | |

---

## 3. Smart Scan — Scan en cours

| Point | CMM | CleanPeak | OK ? |
|---|---|---|---|
| Cercle largeur/hauteur | 280 × 280 px | | |
| Spinner vitesse | 20 s / tour | 20 s / tour | |
| Spinner régularité | parfaitement lisse | | |
| Arc de progression | lissé, jamais en avance | | |
| Halo proportionnel au débit | visible à haut débit | | |
| Texte "Looking at it…" | présent | idem | |
| Sous-texte | "Give me a moment…" | idem | |
| 4 cards à droite | Cleanup/Protection/Speed/LAOF | idem | |
| Entrée cards | spring, en cascade | | |
| Délai cascade | ~55 ms entre cards | | |

---

## 4. Smart Scan — Résultats

| Point | CMM | CleanPeak | OK ? |
|---|---|---|---|
| Titre résultats | "Alright, here's what I've found." | idem | |
| Sous-titre | "Run them all at once!" | idem | |
| Badges taille (si trouvé) | volume en Mo/Go | | |
| Badge OK (si rien) | "OK" vert | idem | |
| Bouton "Run" | présent | présent | |
| Bouton "Review Details" | présent | présent | |
| Animation spring entrée items | damping=16, 500 ms | | |

---

## 5. Transitions entre modules

| Point | CMM | CleanPeak | OK ? |
|---|---|---|---|
| Durée transition | ~490 ms | 490 ms | |
| Courbe | EaseInEaseOut | cubic-bezier(0.65,0,0.35,1) | |
| Fade + translateY | léger déplacement vers le haut | 6 px | |
| Pas de flash | aucun blanc entre modules | | |

---

## 6. Modules secondaires (vérifier 3 au choix)

Choisir System Junk, Mail Attachments et Maintenance.

| Point | CMM | CleanPeak | OK ? |
|---|---|---|---|
| Intro avec bouton Scan | présent | présent | |
| Icône module 128 px centré | présent | PNG extrait | |
| Scan avec arc + spinner | présent | présent | |
| Résultats avec items | présent | simulés (alpha) | |
| Couleur d'accent par module | cohérente | définie | |

---

## 7. Mode sombre

- [ ] Sidebar sombre cohérente
- [ ] Cards avec bon contraste
- [ ] Badges lisibles
- [ ] Arc et halo visibles
- [ ] Pas de texte blanc sur fond blanc

---

## 8. Performance (outils dev Tauri ou Activity Monitor)

- [ ] CPU < 2 % en repos
- [ ] CPU < 15 % pendant le scan
- [ ] GPU Usage stable (pas de pic au hover)
- [ ] Mémoire JS < 100 Mo
- [ ] Aucune image longue (> 33 ms) au scroll de la sidebar

---

## Remontées

Documenter les écarts dans `docs/motion-design/visual-delta.md` (à créer) avec :
- Capture d'écran CMM + capture CleanPeak
- Valeur mesurée vs valeur attendue
- Priorité (bloquant / majeur / mineur)
