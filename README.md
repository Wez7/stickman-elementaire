# Stickman élémentaire

Jeu de combat 2D type Smash Bros, dans le navigateur : deux stickmen,
choix d'un élément parmi six (feu, eau, terre, air, foudre, glace),
1v1 local sur le même PC, au clavier partagé ou avec **deux manettes**.

## Jouer

Ouvrir `index.html` via un serveur statique ou GitHub Pages.
Version un seul fichier : `dist/stickman-elementaire.html`
(générée par `python3 tools/bundle.py`).

- Menu → Jouer en 1v1 → chaque joueur appuie sur un bouton de sa manette
  (ou bouton « Deux joueurs au clavier ») → choix des éléments → combat.
- 3 vies, 5 minutes, pourcentage d'éjection, double saut, bouclier,
  esquive, jauge d'ultime. Spécial + haut = récupération.
- Menu : entraînement (mannequin réglable, hitboxes), tournoi local
  4–8 joueurs, statistiques d'équilibrage (journal de match, matrice 6×6),
  manettes (remappage, zones mortes, calibration), réglages de match
  (vies, temps, ultimes, interactions élémentaires).
- Interactions élémentaires v1 entre attaques : vapeur, fonte, gel de
  vague, paratonnerre, conduction, attise. Overlay performance : F9.

## Contrôles

| Action | Manette | Clavier J1 | Clavier J2 |
|---|---|---|---|
| Bouger / viser | Stick ou croix | Q / D / Z / S | Flèches |
| Saut / double saut | A / Croix | Z | Flèche haut |
| Attaque légère | X / Carré | F | Pavé num. 1 |
| Spécial élémentaire | B / Rond | G | Pavé num. 2 |
| Ultime | Y / Triangle | T | Pavé num. . |
| Bouclier | Gâchettes | H | Pavé num. 3 |
| Esquive | RB / R1 | R | Pavé num. 0 |
| Attrapage anti-bouclier | LB / L1 | E | Pavé num. 5 |
| Pause | Start | Échap | — |

Attaque ou spécial + direction = coup différent.

## Architecture

Page statique, Canvas 2D, simulation 60 Hz à pas fixe, aucun asset externe
(stickmen, particules et sons générés par code).

- `src/elements.js` — les 6 éléments en données (stats, physique, spéciaux, ultimes)
- `src/input.js` — clavier AZERTY + Gamepad API, attribution des joueurs, vibrations
- `src/render.js` — arène, stickmen articulés animés, projectiles, effets, particules
- `src/audio.js` — sons et musique synthétisés WebAudio
- `src/game.js` — moteur : écrans, physique, combat, caméra, HUD
- `src/interactions.js` — interactions élémentaires v1 (6 paires)
- `src/journal.js` — journal de match et statistiques d'équilibrage
- `src/perf.js` — mesure FPS/frame/latence, qualité adaptative
- `src/ai.js` — IA (hors V1, branchement en phase finale)
- `docs/` — game dev plan, liste des attaques (`ATTAQUES.md`), backlog
  d'améliorations (`AMELIORATIONS.md`), équilibrage/QA, revue externe

## Tests

```bash
node tests/smoke.mjs   # moteur complet avec DOM simulé : combat, dégâts, KO, ultime
for f in src/*.js; do node --check "$f"; done
```

## Feuille de route

1. Playtest deux joueurs manettes réelles (ressenti, équilibrage sur journal).
2. Interactions élémentaires v2 (9 paires restantes du backlog).
3. Arènes supplémentaires, audio dynamique.
4. IA solo en dernier.
