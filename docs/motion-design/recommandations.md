# Recommandations techniques et directions artistiques (Codex `gpt-6.3-astra`, 2026-12-15)

> Rapport de recherche, relu par Claude. Les directions artistiques sont des pistes **originales** pour la phase de création ; rien n'est encore choisi.

## C.1 — Pile graphique

Tauri utilise WebView2 sous Windows, WKWebView sous macOS et WebKitGTK sous Linux. Les capacités dépendent donc du moteur installé. [Documentation Tauri](https://v2.tauri.app/reference/webview-versions/)

Les coûts suivants sont des estimations architecturales, sans benchmark local.

| Solution | Poids supplémentaire indicatif | CPU/GPU | Windows / macOS / Linux |
|---|---:|---|---|
| CSS + Web Animations API | 0 bibliothèque | Faible avec transform et opacity | Excellent sur moteurs récents |
| Canvas 2D | 0 bibliothèque | CPU variable, rasterisation GPU possible | Très bon |
| WebGL2 + GLSL | Code maison uniquement | CPU faible, GPU potentiellement élevé | Bon, vérifier contexte et pilotes |
| Motion React, MIT | 3,3 Ko mini, environ 33 Ko complet initial gzip | Faible à modéré | Très bon |
| Lottie-web, MIT | Environ 60–75 Ko gzip + animation | Variable, SVG complexe coûteux | Bon, SVG ou Canvas |
| Rive, runtime MIT | WASM 222–648 Ko Brotli + JS et animation | Modéré, GPU avec WebGL2 | Bon si WASM autorisé |
| View Transitions | 0 bibliothèque | Captures temporaires, mémoire GPU | Conditionnel selon moteur |

Sources : [Motion](https://motion.dev/docs/react-reduce-bundle-size) · [Licence Motion](https://github.com/motiondivision/motion/blob/main/LICENSE.md) · [Lottie](https://github.com/airbnb/lottie-web) · [Estimation de taille Lottie](https://github.com/cometkim/ulottie/blob/main/EXPLAINER.md) · [Rive](https://rive.app/docs/runtimes/runtime-sizes) · [Licence Rive](https://github.com/rive-app/rive-wasm) · [WebGL](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices).

**Choix recommandé pour l'alpha**

- CSS/WAAPI pour boutons, survols, listes et transitions ordinaires.
- Canvas 2D pour la scène principale procédurale.
- Motion avec chargement différé si les transitions React deviennent complexes.
- WebGL2 facultatif pour la lumière, les textures et les champs de particules originaux.
- View Transitions en amélioration progressive, avec fondu classique de secours. [Chromium 111+](https://developer.chrome.com/docs/web-platform/view-transitions) · [Safari 18+](https://webkit.org/blog/16458/announcing-interop-2025/)

Rive mérite une expérimentation ultérieure. La CSP actuelle de CleanPeak limite les scripts à `self`. Le WASM nécessiterait une revue spécifique et un hébergement intégralement local, puisque le runtime peut charger son WASM depuis un CDN. [Rive hors ligne](https://rive.app/docs/runtimes/web/preloading-wasm) · [MDN CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src)

## C.2 — Moteur connecté au travail réel

L'inspection du dépôt confirme trois contraintes importantes.

- `crates/core/src/scan.rs` réinitialise les compteurs par règle.
- `src-tauri/src/lib.rs` limite actuellement `scan-progress` à environ 10 événements/s.
- `cleanup_execute` retourne un bilan terminal. La quarantaine déplace les fichiers et libère **0 octet** en alpha.

### Architecture proposée

```text
Rust — opérations réelles
       ↓ événements agrégés
Adaptateur TypeScript
       ↓
Machine à états + compteurs réels
       ↓
Lissage temporel indépendant de React
       ↓ requestAnimationFrame
Canvas / WebGL + animations DOM
```

**États** — repos → démarrage → analyse → résultats → confirmation → quarantaine → bilan. Prévoir annulation, erreur et réussite partielle.

**Débit** — calculer les différences de compteurs dans une même règle. Idéalement, Rust émet aussi des cumuls globaux, un identifiant d'opération et un numéro de séquence.

**Lissage indépendant du nombre d'images**

```ts
const alpha = 1 - Math.exp(-dt / 0.18)
speed += (measuredSpeed - speed) * alpha
```

`dt` est exprimé en secondes. Une constante de 180 ms constitue un premier réglage expérimental.

**Prédiction** — extrapoler uniquement la vitesse décorative pendant 150 à 250 ms, puis ralentir progressivement si aucun événement n'arrive. Les compteurs affichés restent bornés aux valeurs confirmées. Sans dénominateur fiable, afficher une activité indéterminée.

**Nettoyage** — ajouter ultérieurement un événement sortant de progression par lots avec éléments traités, déplacés et ignorés. Aucun chemin entrant depuis l'interface. En attendant, conserver une animation indéterminée.

**État terminal** — seul le résultat Rust déclenche la conclusion. Afficher séparément volume détecté, volume mis en quarantaine, espace réellement libéré et incidents.

### Grammaire temporelle proposée

Ces valeurs sont originales et destinées aux essais de CleanPeak.

| Interaction | Durée cible | Mouvement |
|---|---:|---|
| Survol | 120–160 ms | Décélération |
| Pression | 70–100 ms | Compression légère |
| Navigation | 220–300 ms | Translation courte et fondu |
| Démarrage | 320–450 ms | Accélération progressive |
| Résultats | 350–500 ms | Ressort amorti, décalage de 35 ms |
| Conclusion | 450–650 ms | Stabilisation et extinction lumineuse |

Objectif de 60 images/s, soit 16,67 ms par image. Plafonner le ratio de pixels, précalculer les textures, éviter les flous plein écran, suspendre le rendu en fenêtre masquée et prévoir un mode économique à 30 images/s. Respecter `prefers-reduced-motion`.

[Optimisation Canvas](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas) · [Performances CSS](https://web.dev/articles/animations-guide)

## C.3 — Trois directions artistiques originales

### 1. Strates minérales — recommandée

Une coupe géologique abstraite composée de fines couches d'ardoise, graphite, cuivre et turquoise.

- **Analyse** — un front lumineux parcourt les strates et révèle leurs structures.
- **Progression** — la vitesse du front dépend du débit réel.
- **Quarantaine** — les fragments sélectionnés coulissent vers un compartiment latéral sécurisé.
- **Fin** — les couches se réalignent et la lumière devient fixe.

Canvas 2D, bruit procédural discret, ombres précalculées. Identité particulièrement cohérente avec le nom CleanPeak.

### 2. Métier à tisser numérique

Des fils verticaux et horizontaux composent une trame textile technique, ivoire et indigo.

- **Analyse** — une navette parcourt les fils et signale les anomalies par des points ambre.
- **Quarantaine** — les fils concernés sont regroupés dans une bande séparée.
- **Fin** — la tension se stabilise et une nouvelle trame lisible apparaît.

Canvas 2D et ressorts amortis. Excellent potentiel sur machines modestes.

### 3. Atelier de gravure

Une plaque sombre reçoit progressivement des lignes topographiques, comme une gravure de précision.

- **Analyse** — un faisceau dessine les contours des catégories détectées.
- **Quarantaine** — les zones sélectionnées se détachent et rejoignent un registre visuel.
- **Fin** — un éclairage rasant révèle le relief et les résultats chiffrés.

WebGL2 facultatif avec shader original de relief et éclairage directionnel. Version Canvas de secours.

---

**Décision proposée** — Commencer par *Strates minérales*, Canvas 2D et WAAPI, avec un moteur de progression indépendant du rendu. Cette combinaison offre une identité propre, un coût maîtrisable et une compatibilité favorable avec les trois WebViews, sans installer les outils de rétro-ingénierie étudiés.
