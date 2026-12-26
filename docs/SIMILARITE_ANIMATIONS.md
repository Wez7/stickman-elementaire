# Similarité des animations — attaques normales (audit vague 2)

Périmètre : les 8 entrées normales des 6 éléments (neutre, avant, haut, bas
au sol ; aériennes avant, arrière, haut, bas), le neutre étant décomposé en
ses 3 coups (jab 1, jab 2, final), soit 10 types × 15 paires = 150 paires
comparées. Lecture seule : ni `src/render.js` ni `src/game.js` modifiés.
Outil reproductible : `tools/audit-similarite.mjs` (`node
tools/audit-similarite.mjs`, `--md` pour les matrices, `--json` pour les
données brutes, `--preroll=SECONDES` pour la sensibilité).

## Verdict chiffré

- **45 / 150 paires (30 %) sont des quasi-copies** au seuil ci-dessous,
  8 autres sont de la même famille gestuelle. Seules les attaques avant au
  sol n'ont aucune quasi-copie.
- Le neutre 1 est un gabarit unique : **15 / 15 paires quasi-copies**,
  RMS moyenne 4,8 px, pire paire air/glace 2,4 px.
- L'aérienne arrière est un gabarit unique à 5 éléments (eau, terre, air,
  foudre, glace : 10 / 10 paires quasi-copies, 2,5 à 5,3 px) ; seul le feu
  (talonnade, membre meneur = pied) s'en distingue (34 à 35 px contre tous).
- Paire d'éléments la plus confondue : **eau/terre, RMS moyenne 7,7 px sur
  les 10 types, 6 quasi-copies**. Suivent terre/glace (13,0 px, 6
  quasi-copies) et eau/glace (15,6 px, 4). La plus distincte : feu/eau
  (23,3 px, 1 quasi-copie).
- Deux doublons intra-élément quasi parfaits : le feu joue le **même poing
  générique** en neutre 1, neutre 2, neutre final et avant (RMS mutuelles
  0,9 à 2,3 px) ; l'air joue le **même coup de paume** en neutre 1/2/final
  (0,4 à 2,3 px), sans alternance ni finale à deux mains — voir cause n°1.
- Ce qui différencie aujourd'hui : le tempo (totaux moyens par élément :
  foudre 0,34 s, air 0,47 s, eau 0,50 s, feu 0,51 s, glace 0,53 s, terre
  0,64 s), la hauteur de hanche (terre -43 en moyenne, la plus basse ; air
  -48, la plus haute), la linéarité (foudre 0,71, la plus rectiligne) et
  les effets (swoosh, cristaux de glace, accessoires), hors périmètre de
  la mesure corporelle. La trajectoire du corps, elle, est largement
  partagée.

## Méthode et seuils

Chaque attaque est simulée frame par frame à 480 Hz via `drawStickman`
avec un faux contexte Canvas, après 0,40 s d'idle (sol) ou de chute (air),
position monde figée à l'origine, facing +1. La pose capturée
(`__animTest.lastPoseOf`) inclut donc blends d'entrée et de phase, IK de
`refinePoseV3`, ancrage de pied, respiration, ressort de tête et posture
signature d'élément ; elle est projetée par la transformation visible
(squash, lean, bob, roll). On mesure le geste dessiné, pas le lunge ni la
pose brute de `computePose`.

Timing normalisé : startup, active et recovery sont chacun
rééchantillonnés sur 21 points, chaque phase pèse 1/3 de la distance
quelle que soit sa durée réelle (rapportée à part comme écart de tempo).
Distance = RMS pondérée (px) des écarts de 11 points (tête, torse, bassin,
coudes, mains, genoux, pieds ; poids mains/pieds 1,0, tête/torse/bassin
0,8, coudes/genoux 0,6) sur 63 échantillons, combinée à 25 % avec la RMS
des angles de 9 segments (torse, bras, jambes ; 1 px équivalent = 2°).
Score affiché : S = 100·exp(-(RMS/16)²).

Seuils explicites (personnage ≈ 95 px de haut, membre ≈ 30 px) :

| RMS totale | Lecture |
|---|---|
| ≤ 8 px et RMS active ≤ 10 px | **quasi-copie** (score ≥ 78) |
| 8–12 px | même famille gestuelle |
| 12–20 px | variantes reconnaissables |
| ≥ 20 px | geste distinct |

Sensibilité : avec un pré-roll de 1,13 s au lieu de 0,40 s (phase de
respiration et d'orbite différentes), on obtient 44 quasi-copies au lieu
de 45 et des écarts de RMS < 1 px sur les matrices. Les conclusions ne
dépendent pas du pré-roll.

Limites : swoosh, cristaux de glace, aura, particules et accessoires
dorsaux sont exclus (ils différencient la silhouette sans changer le geste
corporel). La portée est volontairement alignée entre éléments (pic de
main du jab 1 : x = 76 à 87, y = -62 à -70 pour les six), donc une part de
la similarité est imposée par les hitboxes ; les recommandations ci-dessous
différencient par la forme du trajet, le membre secondaire, le torse et la
courbe de timing, à portée quasi constante.

## Matrices de similarité par type

RMS en px (score 0–100 entre parenthèses), timing normalisé par phase.

### Neutre 1 (jab 1) — RMS px (score)

| | feu | eau | terre | air | foudre | glace |
|---|---|---|---|---|---|---|
| **feu** | — | 5,0 (91) | 5,1 (90) | 4,5 (92) | 6,9 (83) | 5,1 (90) |
| **eau** | 5,0 (91) | — | 3,0 (96) | 2,6 (97) | 7,0 (83) | 2,7 (97) |
| **terre** | 5,1 (90) | 3,0 (96) | — | 4,2 (93) | 7,3 (81) | 4,1 (94) |
| **air** | 4,5 (92) | 2,6 (97) | 4,2 (93) | — | 6,2 (86) | 2,4 (98) |
| **foudre** | 6,9 (83) | 7,0 (83) | 7,3 (81) | 6,2 (86) | — | 6,0 (87) |
| **glace** | 5,1 (90) | 2,7 (97) | 4,1 (94) | 2,4 (98) | 6,0 (87) | — |

### Neutre 2 (jab 2) — RMS px (score)

| | feu | eau | terre | air | foudre | glace |
|---|---|---|---|---|---|---|
| **feu** | — | 19,3 (23) | 18,9 (25) | 4,6 (92) | 19,5 (23) | 18,4 (26) |
| **eau** | 19,3 (23) | — | 2,4 (98) | 17,8 (29) | 6,8 (84) | 2,8 (97) |
| **terre** | 18,9 (25) | 2,4 (98) | — | 17,5 (30) | 7,1 (82) | 3,7 (95) |
| **air** | 4,6 (92) | 17,8 (29) | 17,5 (30) | — | 18,2 (28) | 17,0 (33) |
| **foudre** | 19,5 (23) | 6,8 (84) | 7,1 (82) | 18,2 (28) | — | 5,7 (88) |
| **glace** | 18,4 (26) | 2,8 (97) | 3,7 (95) | 17,0 (33) | 5,7 (88) | — |

### Neutre final (jab 3) — RMS px (score)

| | feu | eau | terre | air | foudre | glace |
|---|---|---|---|---|---|---|
| **feu** | — | 13,7 (48) | 14,0 (46) | 4,4 (93) | 16,1 (36) | 13,9 (47) |
| **eau** | 13,7 (48) | — | 3,8 (95) | 12,8 (53) | 25,7 (8) | 3,1 (96) |
| **terre** | 14,0 (46) | 3,8 (95) | — | 13,3 (50) | 25,9 (7) | 5,1 (90) |
| **air** | 4,4 (93) | 12,8 (53) | 13,3 (50) | — | 15,9 (37) | 13,0 (52) |
| **foudre** | 16,1 (36) | 25,7 (8) | 25,9 (7) | 15,9 (37) | — | 25,6 (8) |
| **glace** | 13,9 (47) | 3,1 (96) | 5,1 (90) | 13,0 (52) | 25,6 (8) | — |

### Avant (sol) — RMS px (score)

| | feu | eau | terre | air | foudre | glace |
|---|---|---|---|---|---|---|
| **feu** | — | 17,2 (32) | 17,9 (29) | 18,5 (26) | 37,7 (0) | 9,4 (71) |
| **eau** | 17,2 (32) | — | 9,9 (68) | 31,2 (2) | 43,4 (0) | 19,1 (24) |
| **terre** | 17,9 (29) | 9,9 (68) | — | 29,7 (3) | 41,6 (0) | 18,9 (25) |
| **air** | 18,5 (26) | 31,2 (2) | 29,7 (3) | — | 43,2 (0) | 13,8 (47) |
| **foudre** | 37,7 (0) | 43,4 (0) | 41,6 (0) | 43,2 (0) | — | 40,5 (0) |
| **glace** | 9,4 (71) | 19,1 (24) | 18,9 (25) | 13,8 (47) | 40,5 (0) | — |

### Haut (sol) — RMS px (score)

| | feu | eau | terre | air | foudre | glace |
|---|---|---|---|---|---|---|
| **feu** | — | 35,0 (1) | 34,4 (1) | 37,0 (0) | 23,8 (11) | 33,2 (1) |
| **eau** | 35,0 (1) | — | 12,9 (52) | 11,8 (58) | 24,2 (10) | 13,1 (51) |
| **terre** | 34,4 (1) | 12,9 (52) | — | 17,5 (30) | 20,6 (19) | 6,0 (87) |
| **air** | 37,0 (0) | 11,8 (58) | 17,5 (30) | — | 26,9 (6) | 15,0 (41) |
| **foudre** | 23,8 (11) | 24,2 (10) | 20,6 (19) | 26,9 (6) | — | 19,7 (22) |
| **glace** | 33,2 (1) | 13,1 (51) | 6,0 (87) | 15,0 (41) | 19,7 (22) | — |

### Bas (sol) — RMS px (score)

| | feu | eau | terre | air | foudre | glace |
|---|---|---|---|---|---|---|
| **feu** | — | 22,4 (14) | 14,8 (42) | 21,3 (17) | 10,7 (64) | 11,5 (59) |
| **eau** | 22,4 (14) | — | 14,4 (45) | 32,0 (2) | 20,3 (20) | 20,9 (18) |
| **terre** | 14,8 (42) | 14,4 (45) | — | 25,8 (7) | 11,5 (60) | 11,6 (59) |
| **air** | 21,3 (17) | 32,0 (2) | 25,8 (7) | — | 25,0 (9) | 24,2 (10) |
| **foudre** | 10,7 (64) | 20,3 (20) | 11,5 (60) | 25,0 (9) | — | 2,7 (97) |
| **glace** | 11,5 (59) | 20,9 (18) | 11,6 (59) | 24,2 (10) | 2,7 (97) | — |

### Aérienne avant — RMS px (score)

| | feu | eau | terre | air | foudre | glace |
|---|---|---|---|---|---|---|
| **feu** | — | 28,9 (4) | 32,2 (2) | 18,4 (27) | 30,6 (3) | 32,5 (2) |
| **eau** | 28,9 (4) | — | 16,4 (35) | 24,8 (9) | 31,6 (2) | 16,1 (36) |
| **terre** | 32,2 (2) | 16,4 (35) | — | 26,0 (7) | 30,5 (3) | 2,7 (97) |
| **air** | 18,4 (27) | 24,8 (9) | 26,0 (7) | — | 17,5 (30) | 25,9 (7) |
| **foudre** | 30,6 (3) | 31,6 (2) | 30,5 (3) | 17,5 (30) | — | 30,0 (3) |
| **glace** | 32,5 (2) | 16,1 (36) | 2,7 (97) | 25,9 (7) | 30,0 (3) | — |

### Aérienne arrière — RMS px (score)

| | feu | eau | terre | air | foudre | glace |
|---|---|---|---|---|---|---|
| **feu** | — | 34,7 (1) | 35,2 (1) | 34,2 (1) | 34,2 (1) | 35,1 (1) |
| **eau** | 34,7 (1) | — | 3,4 (96) | 3,5 (95) | 4,3 (93) | 2,5 (98) |
| **terre** | 35,2 (1) | 3,4 (96) | — | 3,6 (95) | 5,3 (89) | 2,9 (97) |
| **air** | 34,2 (1) | 3,5 (95) | 3,6 (95) | — | 3,3 (96) | 2,7 (97) |
| **foudre** | 34,2 (1) | 4,3 (93) | 5,3 (89) | 3,3 (96) | — | 4,9 (91) |
| **glace** | 35,1 (1) | 2,5 (98) | 2,9 (97) | 2,7 (97) | 4,9 (91) | — |

### Aérienne haut — RMS px (score)

| | feu | eau | terre | air | foudre | glace |
|---|---|---|---|---|---|---|
| **feu** | — | 13,5 (49) | 13,5 (49) | 13,7 (48) | 13,6 (49) | 32,7 (2) |
| **eau** | 13,5 (49) | — | 8,0 (78) | 16,2 (36) | 3,8 (94) | 26,1 (7) |
| **terre** | 13,5 (49) | 8,0 (78) | — | 14,5 (44) | 9,2 (72) | 26,0 (7) |
| **air** | 13,7 (48) | 16,2 (36) | 14,5 (44) | — | 16,6 (34) | 32,8 (1) |
| **foudre** | 13,6 (49) | 3,8 (94) | 9,2 (72) | 16,6 (34) | — | 27,4 (5) |
| **glace** | 32,7 (2) | 26,1 (7) | 26,0 (7) | 32,8 (1) | 27,4 (5) | — |

### Aérienne bas — RMS px (score)

| | feu | eau | terre | air | foudre | glace |
|---|---|---|---|---|---|---|
| **feu** | — | 43,6 (0) | 43,1 (0) | 41,0 (0) | 7,3 (81) | 18,3 (27) |
| **eau** | 43,6 (0) | — | 3,1 (96) | 5,9 (87) | 47,8 (0) | 49,3 (0) |
| **terre** | 43,1 (0) | 3,1 (96) | — | 6,0 (87) | 47,2 (0) | 48,6 (0) |
| **air** | 41,0 (0) | 5,9 (87) | 6,0 (87) | — | 45,0 (0) | 46,0 (0) |
| **foudre** | 7,3 (81) | 47,8 (0) | 47,2 (0) | 45,0 (0) | — | 16,8 (33) |
| **glace** | 18,3 (27) | 49,3 (0) | 48,6 (0) | 46,0 (0) | 16,8 (33) | — |

## Pires paires et grappes

Les 15 paires les plus similaires (RMS totale ; S/A/R = RMS par phase
startup/active/recovery ; tempo = rapport des durées totales) :

| RMS | Type | Paire | S/A/R | Tempo |
|---|---|---|---|---|
| 2,4 | Neutre 1 | air/glace | 1,9/1,9/2,2 | ×1,07 |
| 2,4 | Neutre 2 | eau/terre | 2,4/2,4/2,4 | ×1,33 |
| 2,5 | Aérienne arrière | eau/glace | 2,8/2,8/2,5 | ×1,06 |
| 2,6 | Neutre 1 | eau/air | 2,8/2,8/3,0 | ×1,07 |
| 2,7 | Bas | foudre/glace | 3,3/2,5/2,7 | ×1,65 |
| 2,7 | Aérienne arrière | air/glace | 2,7/3,2/2,7 | ×1,15 |
| 2,7 | Aérienne avant | terre/glace | 3,0/2,2/3,0 | ×1,32 |
| 2,7 | Neutre 1 | eau/glace | 2,5/2,8/2,7 | ×1,00 |
| 2,8 | Neutre 2 | eau/glace | 2,5/2,8/2,7 | ×1,03 |
| 2,9 | Aérienne arrière | terre/glace | 2,4/2,5/2,1 | ×1,15 |
| 3,0 | Neutre 1 | eau/terre | 2,3/2,3/2,4 | ×1,17 |
| 3,1 | Aérienne bas | eau/terre | 3,3/3,8/3,1 | ×1,19 |
| 3,1 | Neutre final | eau/glace | 2,6/2,6/2,4 | ×1,10 |
| 3,3 | Aérienne arrière | air/foudre | 3,3/4,1/3,5 | ×1,31 |
| 3,4 | Aérienne arrière | eau/terre | 3,0/3,0/2,8 | ×1,22 |

Grappes par type (quasi-copies / 15, RMS moyenne des 15 paires) :

| Type | Quasi-copies | RMS moyenne | Lecture |
|---|---|---|---|
| Neutre 1 | 15 | 4,8 | gabarit unique, les 6 éléments |
| Neutre 2 | 7 | 12,0 | grappe eau/terre/glace/foudre (main arrière) ; feu/air à part (main avant, voir causes) |
| Neutre final | 4 | 13,8 | grappe eau/terre/glace (deux mains) ; feu/air une main (4,4 px entre eux) ; foudre distinct |
| Avant | 0 | 26,1 | le type le plus différencié ; familles feu/glace 9,4 et eau/terre 9,9 |
| Haut | 1 | 22,1 | terre/glace 6,0 ; famille eau/air 11,8 ; feu et foudre à un bras, distincts |
| Bas | 1 | 17,9 | foudre/glace 2,7 ; familles feu/foudre 10,7, feu/glace 11,5, terre/foudre 11,5, terre/glace 11,6 |
| Aérienne avant | 1 | 24,3 | terre/glace 2,7 ; le reste distinct |
| Aérienne arrière | 10 | 14,0 | gabarit unique à 5 éléments ; feu distinct (34–35 px) |
| Aérienne haut | 2 | 17,8 | eau/foudre 3,8, eau/terre 8,0 ; famille terre/foudre 9,2 ; glace distincte (couronne, bras bas) |
| Aérienne bas | 4 | 31,3 | grappe eau/terre/air (deux bras vers le bas, 3,1–6,0) ; feu/foudre 7,3 (jambe vers le bas, bras rejetés) ; glace distincte |

À l'autre extrémité, les paires les plus distinctes dépassent 43 px
(aérienne bas eau/glace 49,3, terre/glace 48,6, eau/foudre 47,8 ; avant
eau/foudre 43,4) : quand le membre meneur change (bras contre jambe, deux
bras contre bras rejetés), la différenciation est totale. Le problème
n'est donc pas le système de pose, c'est le nombre de types où le même
membre suit le même trajet avec les mêmes coefficients.

## Causes structurelles

1. **Bug de routage du neutre de l'air.** Dans `computePose`, la branche
   `kind.startsWith('paume')` (eau, ligne ~805) précède la branche
   `paumepression` (air, ligne ~1057) : `paumepression`,
   `paumepression2` et `paumepressionfinal` sont capturés par la formule
   de l'eau, où `alt`/`fin` ne reconnaissent que `paume2`/`paumefinal`.
   Résultat mesuré : l'air frappe toujours de la main avant, sans
   alternance ni finale à deux mains (neutre 1 ~ neutre 2 : 0,4 px), et
   son neutre est celui de l'eau (2,6 px au jab 1). La branche
   `paumepression` écrite pour l'air est du code mort.
2. **Le feu au sol n'a pas de branches dédiées.** `jab`, `jabFinal`,
   `punch`, `up`, `down` tombent dans les gabarits génériques de fin de
   chaîne : même poing pour neutre 1/2/final/avant (0,9–2,3 px entre eux),
   uppercut générique, balayage générique. Le feu est différencié en l'air
   (genou, talonnade, croissant, météore) mais générique au sol.
3. **Coefficients copiés-collés entre branches dédiées.** Exemples :
   bas foudre/glace (jambe `[18+s·20,-16] → [30/32+s·36,-3]`, main au sol
   quasi identique, 2,7 px) ; aérienne arrière eau/terre/air/foudre/glace
   (bras arrière `[-20/24-s·18/20, …] → [-34/42-s·24/26, …]`, torse
   projeté en avant, jambes identiques) ; neutre eau/terre/glace (même
   formule de paume/poing à ±2 px de coefficients) ; aérienne bas
   eau/terre/air (deux bras `[16,-52+s·18] → [18,-30+s·22]` et variantes).
   Les branches existent, mais leurs nombres convergent.
4. **Une seule courbe de frappe pour tout le roster.** `strikeCurve` est
   unique : wind-up à -0,52 sur 60 % du startup, snap, impact hold à
   1,07–1,08, recovery avec overshoot à -0,10. À timing normalisé, la
   forme temporelle du geste est donc identique pour les 60 attaques ;
   seuls les durées réelles et les oscillations en `sin(progress·k)`
   différencient le rythme. Aucun easing propre par élément.
5. **Oscillations non synchronisées ou uniformes.** `gravats` (terre,
   aérienne haut) utilise `time·11` absolu : la phase d'orbite au début
   de l'attaque est arbitraire, contrairement aux autres
   `sin(progress·k)`. À l'inverse, éventail/fourche/arc (eau/foudre/glace)
   partagent le même `sin(progress·3π)` d'amplitude 5–6 px.

## Langage gestuel cible par élément (mesuré contre cible)

Cibles issues de `docs/MOVESET_WEZ.md`. Agrégats mesurés : moyennes sur
les 10 attaques (linéarité = corde/trajet du membre meneur sur
startup+active, 1 = rectiligne ; symétrie mains = trajet de la main
secondaire / trajet de la main meneuse).

| Élément | Cible | Mesuré | Écart |
|---|---|---|---|
| Feu | direct, explosif, angulaire | total 0,51 s ; linéarité 0,56 ; trajet meneur 179 px (le plus grand) ; torse jusqu'à 31° en moyenne ; meneur pied 3/10 | amplitude et inclinaison conformes, mais sol générique : l'angulaire n'existe qu'en l'air |
| Eau | fluide, circulaire, continue | total 0,50 s ; linéarité 0,61 ; symétrie mains 0,70 (la plus haute) ; hanche -45 | pas assez circulaire : linéarité supérieure à feu/terre/air/glace ; la continuité (pas d'arrêt au pic) n'existe pas, `strikeCurve` impose un hold |
| Terre | ancrée, lourde, basse | total 0,64 s (le plus lent) ; hanche -43 (la plus basse) ; trajet tête 68 px | tempo et ancrage conformes ; trajectoires copiées sur eau/glace (7,7 et 13,0 px de RMS moyenne) |
| Air | circulaire, évasif | total 0,47 s ; hanche -48 (la plus haute) ; linéarité 0,58 ; rotor aérien haut : trajet de main 397–411 px, linéarité 0,23 | le rotor est le geste le plus circulaire du jeu, mais le neutre est celui de l'eau (cause n°1) et l'évasion (décalage du corps) est absente des poses |
| Foudre | rectiligne, instantanée | total 0,34 s (le plus rapide) ; linéarité 0,71 (la plus haute) ; jab 2 linéarité 0,84, aérienne avant 0,78 | le plus conforme des six ; reste copié là où le gabarit est commun (aérienne arrière, bas contre glace) |
| Glace | rigide, cristalline | total 0,53 s ; linéarité 0,64 ; inclinaison torse max 25° (la plus droite) ; symétrie mains 0,69 | torse droit conforme, mais trajectoires aussi courbes que les autres ; la rigidité ne vient que des cristaux dessinés, pas du geste |

Courbes de timing cibles (variantes de `strikeCurve` par élément, à
startup/active/recovery inchangés) :

- **Feu** : wind-up profond (-0,65), snap tardif (75 % du startup),
  hold court, overshoot de recovery marqué (-0,18) : explosion puis
  rechamber sec.
- **Eau** : wind-up faible (-0,25), **aucun hold** (s continue en
  sinusoïde), recovery qui ne repasse pas par le trajet aller (hystérésis :
  retour en boucle décalée de 8–12 px sous l'aller).
- **Terre** : wind-up lent et profond (-0,70, montée linéaire), snap très
  tardif (85 %), hold long à pleine extension, recovery sans overshoot,
  descente du membre sous gravité.
- **Air** : wind-up circulaire (décalage perpendiculaire au trajet de
  10–14 px), s sinusoïdale, recovery évasive qui remonte et décale le
  bassin en arrière de 4–6 px.
- **Foudre** : wind-up quasi absent (-0,12), snap en marche d'escalier à
  90 % du startup, hold figé bref, retour rectiligne par le même trajet.
- **Glace** : trajectoire par segments rectilignes avec paliers figés
  (quantification temporelle : s avance par crans), aucun overshoot,
  recovery linéaire à vitesse constante.

## Recommandations concrètes par coup copié

Contrainte commune : garder le pic du membre meneur à ±8 px du pic actuel
(portées et hitboxes inchangées), différencier par la forme du trajet, le
membre secondaire, le torse/bassin et la courbe de timing ci-dessus.
Objectif mesurable après correction : aucune paire ≤ 8 px hors neutre 1
(≤ 12 px toléré au jab 1, ancre d'équité du startup uniforme), RMS moyenne
par type ≥ 14 px.

### Neutre (15 + 7 + 4 quasi-copies)

D'abord corriger le routage : tester `paumepression` avant `paume` (ou
`kind === 'paume' || kind === 'paume2' || kind === 'paumefinal'`), et
donner au feu des branches dédiées (`jab` feu ≠ gabarit générique, jab 2
en alternance réelle). Ensuite, par élément :

- **Feu, enchaînement incandescent** : jab 1 crochet court ascendant
  (chamber bas à (8,-52), pic (84,-76), coude sous la main), jab 2 main
  arrière en direct angulaire, final deux poings décalés en hauteur
  (pics (86,-78) et (80,-58)) avec roll du torse +0,15. Le feu devient le
  seul neutre dont les pics montent.
- **Eau, paumes fluides** : arc concave continu, main qui part bas
  (18,-48), remonte en vague vers le pic (78,-64) sans s'arrêter,
  recovery en boucle sous le trajet aller ; jab 2 main arrière en boucle
  basse symétrique ; final deux paumes qui se rejoignent au centre
  (pics (76,-60) et (76,-72), mains à 12 px l'une de l'autre au pic).
- **Terre, poings de granit** : trajet horizontal bas, pic (74,-56),
  hanche à -40 dès le startup, appuis écartés (pieds à ±20), tête rentrée
  (head x ≤ chest x + 2) ; final écrasement descendant : les deux poings
  partent haut (30,-92) et finissent bas (72,-50), trajet diagonal
  descendant, unique au neutre.
- **Air, paume de pression** (une fois le routage corrigé) : paume
  ouverte en arc circulaire évasif, bassin reculé de 5 px et relevé
  (hanche -50), pic plus court (68,-72) compensé par le swoosh, recovery
  qui remonte en spirale ; final poussée à deux paumes avec bob -8.
- **Foudre, piqûre statique** : déjà la plus distincte (6,0–7,3 px au
  jab 1) ; accentuer : y de la main constant à ±1 px sur tout le trajet,
  aucun wind-up visible, final main ouverte figée 40 % de l'active
  (marque posée), bras arrière rejeté en arrière comme actuellement.
- **Glace, gants de givre** : trajet polygonal en deux segments
  rectilignes avec palier figé au coude, coude verrouillé (angle de
  segment constant ±3°), torse droit (inclinaison ≤ 14°), final gants
  croisés (main arrière au-dessus de la main avant au pic, écart vertical
  14 px, cristaux croisés).

### Avant au sol (0 quasi-copie, 2 familles)

- **Feu poing de fournaise / glace pointe de cristal (9,4 px)** : feu en
  direct explosif avec roll 0,2 et pic (88,-72) ; glace en estoc rigide
  bras verrouillé dès le startup, torse de profil figé, pic (86,-62),
  recovery par recul linéaire du bras sans replier le coude.
- **Eau fouet liquide / terre épaule de schiste (9,9 px)** : eau, main
  qui claque en S (décalage vertical sinusoïdal de ±10 px sur le trajet,
  pic (92,-66) au bout du ruban) ; terre, épaule meneuse assumée : mains
  basses en garde (trajet de main ≤ 60 px), plaque d'épaule avancée,
  hanche -40, tête derrière l'épaule.

### Haut au sol (terre/glace 6,0 ; famille eau/air 11,8)

- **Terre, éclats ascendants** : bras qui arrachent depuis le sol
  (mains à (16,-14) et (-14,-14) au startup) puis éventail large, hanche
  basse -42, pics écartés (±34,-126).
- **Glace, arc de stalactites** : bras en V rigide symétrique levés en un
  seul segment rectiligne, paliers figés, hanche haute -47, torse droit ;
  les cristaux en arc restent, le geste devient géométrique.
- **Eau, boucle ascendante** : bras déphasés de 30 % de phase (un bras en
  retard), boucle complète au-dessus de la tête, pas de symétrie.
- **Air, spirale ascendante** : vrille continue déjà présente
  (linéarité 0,42) ; ajouter roll sinusoïdal ±0,18 et bob -10 pour la
  séparer de la boucle de l'eau, jambes en ciseaux.
- Feu (uppercut, un bras, pic (46,-145)) et foudre (crochet Tesla, un
  bras, pic (42,-142)) sont distincts (23,8 px entre eux) : ne pas y
  toucher, sinon feu en arc de flamme large (main qui balaie de (20,-60)
  à (40,-148)) et foudre en crochet rectiligne par segments.

### Bas au sol (foudre/glace 2,7 ; familles feu et terre)

- **Foudre, balayage conducteur** : jambe ras du sol en ligne droite
  (pied y = -3 constant), main avant au sol qui conduit, snap sans
  wind-up, recovery par repli éclair.
- **Glace, balayage givrant** : jambe tendue verrouillée dès le startup
  (genou fixe), torse droit penché de 10° maximum (contre 33° mesurés),
  arrêt figé au pic, main arrière en garde haute ; les cristaux au sol
  portent la lecture, le corps reste rigide.
- **Feu, balayage de braises** (gabarit générique actuel) : arc large
  genou plié puis snap du tibia, torse penché 40°, main avant qui balaie
  en sens inverse au ras du sol.
- **Terre, faille sismique** : poing au sol déjà distinct en membre
  meneur, mais pose basse proche des balayages (11,5–11,6 px) : hanche à
  -30, deux appuis larges, tête rentrée, bras arrière en appui au sol
  derrière (trois points d'appui visibles).
- Eau (contre-courant, mains au sol) et air (talon dépressurisé) sont
  distincts (≥ 14,4 px contre tous) : inchangés.

### Aérienne avant (terre/glace 2,7)

- **Terre, marteau de roc** : deux bras joints en masse qui descendent en
  diagonale (pics (78,-48) et (74,-40), trajet descendant), hanche basse,
  jambes repliées sous la masse.
- **Glace, éclat frontal** : cristal tenu à bout de bras rigides écartés
  en V horizontal (pics (80,-58) et (76,-76)), corps en flèche droite,
  aucun balancement.
- Les autres sont distincts (≥ 16,1 px) : feu genou, eau lame courbe, air
  lame de vent, foudre lance (linéarité 0,78, torse 64°) inchangés.

### Aérienne arrière (gabarit à 5 éléments, 10 quasi-copies)

Le chantier prioritaire après le neutre. Même membre meneur (bras
arrière), même torse projeté en avant, mêmes jambes : il faut changer la
forme par élément, pas les coefficients.

- **Eau, reflux** : bras arrière en vague (trajet en S vertical ±9 px),
  torse qui avance en roulant (roll -0,12), jambe avant tendue en
  contrepoids.
- **Terre, coude de pierre** : le coude devient le point meneur visible :
  avant-bras replié contre le torse (main à (-18,-58) au pic, coude à
  (-46,-66)), rotation du torse marquée (inclinaison 38°), hanche basse.
- **Air, vent contraire** : pivot circulaire, bras arrière en arc large
  qui passe par le haut (pic (-40,-88) puis (-52,-64)), bassin décalé en
  avant de 6 px, jambes en ciseaux.
- **Foudre, retour d'arc** : snap rectiligne sans wind-up, bras arrière
  en ligne y = -66 constant, pic (-58,-66), retour par le même trajet,
  torse figé.
- **Glace, cape de givre** : bras arrière rigide déployé en éventail
  figé (palier à mi-trajet), torse droit, jambes jointes tendues, les
  cristaux en cape portent la silhouette.
- Feu (talonnade, pied meneur) inchangé : c'est la référence de
  différenciation du type (34–35 px contre tous).

### Aérienne haut (eau/foudre 3,8 ; eau/terre 8,0)

- **Eau, éventail de gouttes** : bras ondulants déphasés (sinusoïdes en
  opposition), pics asymétriques (46,-134) et (-30,-118).
- **Foudre, fourche électrique** : V rigide rectiligne, bras verrouillés,
  snap en crans, pics symétriques (±40,-136), aucun balancement
  sinusoïdal.
- **Terre, gravats orbitaux** : synchroniser l'orbite sur `progress`
  (remplacer `time·11`), bras en cercle bas autour de la tête (rayon
  34 px, centre (0,-96)), hanche basse -43, corps ramassé sous l'orbite.
- Feu (croissant, deux arcs séquentiels), air (rotor, trajet 411 px) et
  glace (couronne, bras bas) sont distincts : inchangés.

### Aérienne bas (grappe eau/terre/air ; feu/foudre 7,3)

- **Eau, marteau liquide** : deux bras en masse compacte joints au centre
  (mains à 8 px l'une de l'autre au pic (10,-12)), jambes écartées en
  splash (pieds à ±22), torse penché 45°.
- **Terre, chute de météorite** : bloc compact, genoux repliés haut
  (pieds à -34), poings joints vers le bas, hanche -50, aucun écart de
  jambes : la masse tombe, elle n'écrase pas avec les bras.
- **Air, plongeon sous vide** : bras plaqués le long du corps (mains à
  (16,-30) et (-12,-28) au pic), jambes jointes tendues, corps en flèche
  verticale, roll 0,34 conservé : le vide aspire, rien ne frappe vers le
  bas avec les bras.
- **Feu, plongeon météore** : genou avant meneur assumé (pied avant pic
  (26,-6), tibia replié), bras rejetés en arrière-haut, roll 0,4.
- **Foudre, plongeon électrique** : ligne droite tête en avant, bras
  rejetés vers le haut en V rigide, jambe avant tendue dans l'axe,
  aucun wind-up.
- Glace (chute de stalactite, jambes jointes, bras hauts) distincte :
  inchangée, mais surveiller la proximité future avec l'air si ses bras
  descendent.

## Priorités

1. Routage `paumepression` (cause n°1) et branches dédiées du feu au sol :
   supprime 2 doublons intra-élément et une partie des quasi-copies du
   neutre sans toucher aux autres éléments.
2. Aérienne arrière à 5 éléments et neutre eau/terre/glace : changer les
   formes de trajet (recommandations ci-dessus), pas les coefficients.
3. Variantes de `strikeCurve` par élément : différencie le rythme à
   timing normalisé, donc toutes les paires d'un coup, y compris celles
   déjà distinctes en pose.
4. Bas foudre/glace, aérienne avant terre/glace, haut terre/glace,
   aérienne bas eau/terre/air : corrections locales ciblées.
5. Re-mesurer avec `tools/audit-similarite.mjs` après chaque passe ;
   objectif : 0 quasi-copie hors neutre 1, RMS moyenne par type ≥ 14 px,
   eau/terre ≥ 14 px de RMS moyenne.

## Vague 3 — refonte des poses par élément (2026-12-26)

Implémentée dans `src/render.js` (+ label `jab2` dans `src/elements.js`,
frame data et hitboxes inchangées, aucun déploiement).

### MotionProfile par élément

`MOTION_PROFILES` multiplie chaque archétype de coup (avant/arrière/haut/
bas) : anticipation intégrée au startup existant (feu 2,5 f, eau 5,5 f,
terre 9 f plafonnée au startup, air 1,5 f, foudre 0,5 f, glace 3 f),
easing de snap propre (outExpo / inOutQuad / inQuart / outSine / marches /
linéaire quantifié), overshoot (feu 14°, terre et glace 0), lag distal
(feu/foudre 0,5 f, eau 3,5 f, air 3 f, glace 0), décalages de membres
(eau 2/1/1, air 2/2/1, foudre/glace 0), keyframe tracks
bassin/torse/tête/membre meneur/membre arrière/pieds aux clés
anticipation/contact/follow-through, chaîne bassin → torse → bras →
poignet avec retards, squash à volume constant, stretch d'extension,
ligne d'action (roll/lean), aspect de silhouette 0,8 (air) à 3,0
(foudre). `strikeCurve` est désormais propre à chaque élément ; la frame
de contact est inchangée (s = 0,88–0,96 à l'ouverture active) et aucune
latence n'est ajoutée. Root visuel séparé du root physique
(`pose.visualRoot`), les points dessinés seuls bougent.

Corrections de routage : la branche eau ne capture plus
`paumepression*` (air) ; branches dédiées du feu au sol
(jab/jab2/jabfinal/punch/up/down) ; aérienne arrière réécrite pour les
cinq éléments copiés ; `gravats` synchronisé sur la progression.

États différenciés par signature d'élément : idle, course (démarche et
balancement de bras propres), saut, chute, accroupi, hurt/éjection,
saisi, mort. Esquive, bouclier et grab réécrits par élément (roulade
explosive/glissade liquide/roulade rocheuse/vrille/dash électrique/
patinage ; dôme de flammes/bulle/mur de pierre/sphère de vent/champ
statique/dôme cristal ; main incandescente/lasso/main roc/aspiration/
arc saisissant/main givre), propriétés gameplay inchangées. Rendu :
membres effilés à épaisseur variable selon segment et vitesse,
articulations marquées, halo élémentaire subtil, traînées d'esquive,
silhouette renforcée à l'impact, bandeaux en ressort/Verlet par élément.

### Mesures avant / après (`tools/audit-similarite.mjs`)

| Type | Avant moy (quasi) | Après moy (min, quasi) |
|---|---|---|
| Neutre 1 | 4,8 (15/15) | 21,4 (13,4, 0) |
| Neutre 2 | 12,0 (7) | 21,1 (13,6, 0) |
| Neutre final | 13,8 (4) | 19,4 (12,5, 0) |
| Avant sol | 26,1 (0) | 31,2 (12,7, 0) |
| Haut sol | 22,1 (1) | 25,3 (15,6, 0) |
| Bas sol | 17,9 (1) | 26,5 (12,7, 0) |
| Aérienne avant | 24,3 (1) | 31,2 (18,2, 0) |
| Aérienne arrière | 14,0 (10) | 24,1 (12,8, 0) |
| Aérienne haut | 17,8 (2) | 24,0 (12,0, 0) |
| Aérienne bas | 31,3 (4) | 35,6 (14,2, 0) |
| **Total** | **45/150 quasi-copies** | **0/150, 1 paire même famille** |

Doublons intra-élément : feu neutre1/2/final/avant 0,9–2,3 px avant,
12,9–33,3 px après ; air neutre1~neutre2 0,4 px avant, 34,4 px après.
Agrégats après : linéarité foudre/glace 0,57 (max), torse glace 14°
(plus droit), hanche terre −36 (plus basse), hanche air −52 (plus haute).

### Silhouettes noir et blanc (`tools/audit-silhouettes.mjs`)

Poses projetées sans particules, RMS entre les 15 paires d'éléments.
Jab anticipation : moy 19,3 px, min 8,3 (feu/terre). Jab impact : moy
21,3 px, min 13,8 (feu/foudre). Jab follow-through : moy 22,5 px, min
11,3 (feu/eau). États : idle 14,6 (min 7,5), course 16,1 (7,8), saut
18,1 (10,4), chute 16,7 (9,0), accroupi 15,8 (6,7), hurt 18,9 (9,7),
esquive 40,0 (24,3), bouclier 34,7 (20,2), grab 26,9 (16,4).

### Validation

Smoke : 828 → 863 assertions (35 nouvelles vague 3), vert.
`node --check` vert sur render/elements/smoke/outils. Limites connues :
pieds air en lévitation ~6 px au jab sol (signature), pic de poing feu
~95 px pour une boîte à 62 px (dépassement visuel préexistant réduit,
pas supprimé), paire même famille restante eau/foudre en aérienne haut
(12,0 px). Validation au ressenti en jeu par Wez encore requise.
