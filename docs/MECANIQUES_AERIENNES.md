# Mécaniques aériennes — Stickman élémentaire

Étape 2/4 (2026-12-27). Règles universelles : les six éléments partagent
le même système aérien, aucune faiblesse de sélection. Les identités
restent dans la physique (plafonds d'air, gravité, poids, sauts) et la
frame data des aériennes/spéciaux (`src/elements.js`). Constantes :
objet `AIR` dans `src/game.js`.

## Ressources de phase aérienne

Quatre ressources, une chacune par phase aérienne, rechargées au sol, à
l'accrochage au bord et à la réapparition. Quatre pips sous les pieds en
l'air les affichent (formes distinctes, plein = disponible, creux =
dépensé) :

| Pip | Ressource | Recharge sur coup reçu |
|---|---|---|
| Cercle | Double saut | Non |
| Losange | Esquive aérienne directionnelle | Non |
| Triangle | Récupération (spécial haut) | Oui |
| Chevron | Mouvement aérien (voir ci-dessous) | Oui |

### Mouvement aérien (anti-stall)

La première flottaison d'aérienne (Vol plané d'Air), le premier
dash/double-dash/décrochage spécial **en l'air** consomme la ressource
et garde son effet vertical : flottaison, chute plafonnée au départ du
dash, impulsion ascendante de la Double impulsion, invulnérabilité du
Pas fantôme/Décrochage, ondulation du Surf.

Répétition dans la même phase : déplacement horizontal et dégâts
conservés, effet vertical perdu (gravité normale, chute conservée,
diagonale ascendante convertie en horizontale). Usage au sol : gratuit.
La récupération, le double saut et l'esquive aérienne sont des
ressources séparées, toujours garanties : la récupération au bord
n'est pas cassée.

Défauts mesurés avant (moteur réel) : Vol plané en chaîne = 9 usages,
2 181 px horizontaux pour 366 px de chute en 10 s ; Double impulsion
ascendante en chaîne = 15 usages, y 250 → −1 363 en 20 s. Après :
le Vol plané en chaîne retombe sous la scène, la Double impulsion
répétée ne monte plus et finit en KO latéral (tests `air anti-stall`
dans `tests/smoke.mjs`).

## Trajectoire

- **DI bidimensionnelle** : rotation totale plafonnée à ±12° (inchangé,
  seuils KO à DI optimale inchangés). L'axe horizontal domine sur les
  lancements verticaux, l'axe vertical relève (haut) ou abaisse (bas)
  la trajectoire sur les lancements horizontaux. Flèche de DI affichée
  pendant le hitstun.
- **Dérive de hitstun** : l'axe horizontal pousse à 420 px/s² pendant
  le hitstun, jamais au-delà du plafond d'air dans le sens tenu.
  Anti-juggle ; sans entrée, trajectoires strictement inchangées.
- **Double saut visé** : axe horizontal tenu = vitesse mélangée vers le
  plafond d'air (un momentum supérieur dans le même sens n'est jamais
  freiné). **Double saut bas** : bas tenu au double saut = hauteur
  ×0,72, feinte d'atterrissage ; le plein reste le défaut.
- **Esquive aérienne** : directionnelle, plancher de momentum,
  une par phase, atterrissage pendant l'esquive = lag 0,16 s.
- **Chute rapide** : bas en l'air dès le sommet, traînées verticales
  affichées ; engagée pendant une aérienne, elle majore le lag
  d'atterrissage (ci-dessous).

## Atterrissage d'aérienne légère

L'attaque se termine au contact du sol (plus de hitbox qui continue au
sol). Lag de base par slot (avant 0,10 s, arrière/haut 0,12 s, bas
0,20 s), modulé :

| Situation | Lag | Annulation 2e moitié (esquive/bouclier) |
|---|---|---|
| Contact net | ×0,6 | Oui |
| Autocancel (35 % finaux de recovery, hors bouclier) | 0,05 s | Oui |
| Whiff | ×1,15 | Non |
| Bouclier | ×1,4 | Non |
| Startup (avant la hitbox) | ≥0,14 s | Non |
| Chute rapide engagée (hors contact net) | ×1,25 supplémentaire | Selon contact |

Dérive réduite à 55 % pendant la recovery d'aérienne : l'angle
d'approche s'engage, le whiff se punit, le contact net enchaîne.

## Tech d'atterrissage

Esquive pressée en hitstun aérien dans les 0,18 s avant un impact
≥180 px/s (cooldown d'esquive prêt) : hitstun effacé, roulade
directionnelle (profil et i-frames de l'esquive au sol) si l'axe est
tenu, sinon tech neutre (lag 0,14 s, invulnérabilité 0,12 s).
Impact dur >620 px/s sans tech : lag de chute 0,16 s non annulable.
Presser trop tôt consomme l'appui, sans esquive aérienne différée :
le timing se lit et se punit.

## Bord (ledge)

Inchangé : accrochage automatique à la plateforme principale seule,
ressources rechargées à l'accrochage, invulnérabilité décroissante par
accrochage sans sol, trump, options remontée/saut/attaque/roulade/
lâcher, timeout 3 s. Une aérienne en cours empêche l'accrochage
(seul le spécial haut accroche) : choisir entre couvrir le bord et
s'accrocher fait partie de la décision.
