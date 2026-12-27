# VFX décoratifs vivants — étape 4/4

Ambiance papier/encre supplémentaire, **hors attaques, impacts et
apparitions**. Aucune nouvelle arène, aucun 7e élément, aucune frame
data / hitbox / équilibrage touchés. Non déployé : validation visuelle
parent (Gemini) avant tout déploiement.

## Ce qui vit

- **Arène** (`drawArena`, derrière plateformes et combattants) :
  bandes de nuage en traits de pinceau lavis (parallaxe 0,1),
  oiseaux d'encre lointains (0,14), brume d'horizon ondulée
  interrompue, reflets d'eau courts sous l'horizon, poussière de
  papier en dérive teintée de la lumière dominante (0,32).
- **Menu** (`drawMenuDuel`, derrière socle et gardes, par-dessus le
  décor généré) : nuage lavis, oiseaux, poussière teintée de chaque
  élément de son côté, brume au sol.
- **Sélection** (`drawElementPreview`, derrière socle et silhouette) :
  crête lointaine en lavis, oiseaux, poussière teintée de l'élément.
- **Écrans DOM** (`styles.css`) : poussière d'encre diluée en dérive
  très lente derrière le contenu (`.screen::before`, non interactive).

## Règles de lisibilité

- Dessiné **avant** plateformes et combattants : jamais par-dessus le
  gameplay, aucune hitbox masquée.
- Aucune forme qui se lise zone dangereuse : ni cercle, ni anneau, ni
  glyphe élémentaire dans l'arène, ni trait long droit qui se lise
  plateforme (brume et reflets interrompus).
- Alpha décor plafonné à **0,18** sur papier : contraste mesuré
  décor/papier **1,46:1** contre encre/papier **15,1:1**.
- Dérive lente (≤ 18 px/s), déterministe (hash, zéro `Math.random`,
  zéro allocation par frame : chemins groupés).

## Budget performance mesuré

Constantes exportées `DECOR_VFX` (`src/render.js`), assertées dans
`tests/smoke.mjs` (section « Étape 4/4 ») :

| Écran | Éléments qualité 1 | Ops décor | Ops totales mesurées (1 / 0,6 / 0,3) |
|---|---|---:|---:|
| Arène | 32 poussières, 5 oiseaux, 4 nuages, 3 brumes, 18 reflets | 157/160 | 511 / 410 / 339 |
| Menu (duel) | 20 poussières, 3 oiseaux, 1 nuage, 1 brume | ≤ 70 | 433 / 420 / 409 |
| Carte sélection | 8 poussières, 2 oiseaux, crête | ≤ 36 | 262 / 248 / 241 (max air) |

Raster réel hors navigateur (`propositions/captures-vfx-decoratifs/bench.mjs`,
`@napi-rs/canvas` CPU, 240 frames, borne haute par rapport au GPU) :

- Arène décorée + 2 combattants idle 1280×720 : **0,854 ms** moy
  (p95 1,332) en qualité 1 ; 0,660 ms en 0,6 ; 0,605 ms en 0,3.
- Duel menu 742×674 : 0,430 ms (qualité 1), 0,372 ms (0,3).
- 6 aperçus sélection 176×104 : 1,985 ms (qualité 1), 1,219 ms (0,3),
  dessinés à 30/20/15 Hz selon la qualité, pas à chaque frame.

## Qualité adaptative

`perf.particleScale()` (1 / 0,6 / 0,3, seuils existants de
`src/perf.js`) pilote désormais aussi le décor : nombre d'éléments
proportionnel (`decorCountForQuality`, jamais zéro), fréquence des
aperçus de sélection et du duel menu (30/20/15 Hz). L'overlay
performance (F9) affiche « particules/décor ×… ».

## Mouvement réduit

Réglage **« Mouvement réduit (décor) »** dans Réglages (persisté),
combiné en OU avec la préférence système `prefers-reduced-motion`.
Effet : temps décoratif figé à 0 — image strictement statique
(asserté : séquence canvas identique entre t=0 et t=8 sur les trois
écrans), sélection dessinée une seule fois, poussière CSS coupée.
Simulation, attaques et impacts inchangés.

## Captures avant/après

`propositions/captures-vfx-decoratifs/` (`capture.mjs avant|apres`,
mêmes scènes et mêmes temps des deux côtés) :

- `avant/` et `apres/` : `arene.png`, `menu.png`, `selection.png`,
  `qualites.png` (haute / basse / mouvement réduit).
- `comparaison.png` : planche avant (gauche) / après (droite).

## Validation visuelle demandée (parent / Gemini)

1. Arène : le ciel et l'eau vivent-ils sans concurrencer plateformes
   et combattants ? Oiseaux/nuages lisibles comme décor lointain ?
2. Menu : l'ambiance reste-t-elle derrière l'enso et les gardes ?
3. Sélection : crête et poussière teintée aident-elles l'identité de
   chaque carte sans bruit ?
4. Qualité basse et mouvement réduit : dégradation propre, image
   figée nette ?
5. Aucun élément ne se lit-il comme plateforme, zone ou projectile ?
