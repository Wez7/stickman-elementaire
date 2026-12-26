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

## Contrôles

| Action | Manette | Clavier J1 | Clavier J2 |
|---|---|---|---|
| Bouger / viser | Stick ou croix | Q / D / Z / S | Flèches |
| Saut / double saut | A / Croix | Z | Flèche haut |
| Attaque légère | X / Carré | F | Pavé num. 1 |
| Spécial élémentaire | B / Rond | G | Pavé num. 2 |
| Ultime | Y / Triangle | T | Pavé num. . |
| Bouclier | Gâchettes | H | Pavé num. 3 |
| Esquive | Boutons supérieurs | R | Pavé num. 0 |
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
- `src/ai.js` — IA (hors V1, branchement en phase finale)
- `docs/` — game dev plan, contrat d'interface, équilibrage/QA, revue externe

## Tests

```bash
node tests/smoke.mjs   # moteur complet avec DOM simulé : combat, dégâts, KO, ultime
for f in src/*.js; do node --check "$f"; done
```

## Feuille de route

1. V1 deux joueurs validée en playtest (ressenti, équilibrage).
2. Interactions élémentaires entre attaques (eau/feu, feu/glace, foudre/eau…).
3. Latence : mesure entrée → affichage, stabilité du temps de frame.
4. IA solo en dernier.
