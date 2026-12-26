# Attaques des éléments — Stickman élémentaire

Liste complète des 84 attaques du moveset de Wez (`docs/MOVESET_WEZ.md`,
6 éléments × 14 coups), **générée depuis le code**
(`node tools/gen-attaques.mjs` : `src/elements.js` pour les coups,
constantes moteur extraites de `src/game.js`, noms vérifiés 84/84 contre
le moveset à chaque régénération). Ne pas éditer les chiffres à la main :
modifier le code puis régénérer. Les tableaux de mesures (seuils KO,
ultimes, immobilisations, récupérations) sont des mesures moteur du
2026-12-26, protocole indiqué à chaque tableau ; `tests/smoke.mjs`
revérifie les ultimes et les seuils avant au bord à chaque run.

## Comment lire les chiffres

- **Dégâts** : points de pourcentage ajoutés à la cible. Multi-hit :
  dégâts par coup × nombre de coups, seul le dernier éjecte fort.
- **Éjection (knockback)** : impulsion de base. Vitesse réelle
  V = (0,75 × knockback + min(0,016 × knockback ; 8,5) × % cible) × 1,10
  / poids cible. Limites d'éjection : x ±1020, haut -840, bas 680 ;
  plateforme principale x ∈ [-420, 420].
- **Angle** : 0° = horizontal avant, 90° = vertical haut, négatif = bas.
  DI de la cible : ±12°.
- **Temps** : démarrage / actif / récupération. Spéciaux : récupération
  0,25 s sauf mention, recharge **partagée** entre les 4 spéciaux
  (utiliser un spécial bloque aussi la récupération pendant la recharge).
- **Jab 1 et grab** : démarrage uniforme pour tous (0,06 s / 0,22 s),
  ancre d'équité des règles de priorité (voir `docs/PRIORITES.md`). Le
  grab est hors des 14 coups du moveset (structure moteur), listé après
  chaque tableau.
- **Armure** (Terre) : pendant démarrage/actif, un coup de dégâts ≤ seuil
  inflige ses dégâts sans interrompre, sans éjection ni statut. Le grab
  ignore l'armure ; un coup plus lourd la perce.
- **Jauge de gel** (Glace) : chaque coup non bloqué ajoute des points ;
  à 100, gel 0,75 s puis immunité 3,5 s sans accumulation. La jauge fond
  après 2 s sans gain. Cristaux visibles dès 60 points.
- **Push / pull** (Eau, Air) : impulsion horizontale ajoutée à
  l'éjection, ou attraction vers l'attaquant (Fouet liquide).
- **Marque** (Foudre) et **mouillé** (Eau) : statuts sans immobilisation,
  ils préparent Surcharge / Réseau d'orage et les interactions v1.
- **Ultime** : jauge 260 points (0,9/% infligé, 0,55/% subi).
  **Plafond 32 % de dégâts directs par activation et par cible**,
  quel que soit le nombre de tics/impacts ; éjection et statuts restent
  appliqués au-delà (la brûlure du Phénix s'ajoute après). Un coup pendant
  le démarrage annule l'ultime, jauge perdue.

## Attaques chargées (maintenir le bouton)

Le démarrage se paie d'abord, comme un tap : relâcher avant la fin du
démarrage donne l'attaque normale. Bouton encore tenu à la fin du
démarrage : l'attaque est gelée au point prêt (orbe croissante aux
mains), relâcher frappe immédiatement. Maintien maximal 1,2 s
depuis l'appui, puis auto-relâche à pleine charge. Un coup reçu pendant
la charge l'annule (armure de la définition chargée exceptée) ; bouclier
(0,10 s de vulnérabilité) et esquive annulent aussi.

### Spécial neutre chargé : une autre attaque

Maintien d'au moins 0,35 s puis relâche : le spécial
neutre devient la variante de l'élément, fonction différente cohérente
avec son identité — c'est le 10e coup du moveset de Wez.

| Élément | Neutre (tap) | Neutre chargé (maintien ≥ 0,35 s) | Fonction |
|---|---|---|---|
| **Feu** | Boule ardente | **Souffle du dragon** | Cône de flammes maintenu devant soi : portée et durée croissent avec la charge, quasi immobile, éjection au souffle final. |
| **Eau** | Goutte lourde | **Trombe spiralée** | Sphère de courant qui aspire les proches puis les expulse ; rayon, aspiration et durée croissent avec la charge. |
| **Terre** | Rocher lancé | **Fortification** | Enraciné, armure 10 dès la variante prête : encaisse sans recul, onde de choc au relâchement selon la charge. |
| **Air** | Bulle de pression | **Cyclone aspirant** | Tourbillon stationnaire qui attire au centre puis expulse dans la direction tenue à l'axe ; rayon, aspiration et durée croissent avec la charge. |
| **Foudre** | Étincelle traqueuse | **Surcharge** | Arc instantané vers l'adversaire marqué et/ou la balise ; dégâts selon la charge, marque consommée au contact. Sans cible : décharge frontale courte. |
| **Glace** | Éclat de grêle | **Prison cristalline** | Projectile lent qui enferme brièvement dans un cristal si assez chargé (0,35 à 0,75 s max, puis immunité) ; faible charge = slow et jauge seulement. Bouclier, esquive et destruction du cristal sont le contre-jeu. |

### Autres attaques : charge façon Smash plafonnée

Légères directionnelles et aériennes, spéciaux directionnels et jab 1 :
ratio linéaire entre la fin du démarrage (0) et 1,2 s (1) :
dégâts ×(1 + 0,6·ratio), éjection ×(1 + 0,45·ratio),
push ×(1 + 0,4·ratio), jauge de gel ×(1 + 0,5·ratio),
stun et attraction +30 % au maximum, **récupération +0,18 s à
pleine charge** : la charge n'est jamais gratuite. Jab 2/3, grab et
ultime exclus.

## Vue d'ensemble des 6 éléments

| Élément | Identité | Vit. | Poids | Puiss. | Saut | Portée | Course / air | Poids d'éjection | Gravité |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Feu** | Rushdown : course franche au sol, air en retrait, retombe vite ; propulsion par explosions, brûlure, éjections précoces, endlag punissable au whiff. | 4/5 | 3/5 | 5/5 | 3/5 | 5/5 | 375 / 325 px/s | ×1 | ×1,04 |
| **Eau** | Fluidité et déplacement de l'adversaire : fouet qui attire, courants qui entraînent, surf qui emporte, lasso pendulaire, flaque qui inverse les frictions. Dégâts moyens, angles de déplacement, mouillé partout. | 2/5 | 3/5 | 3/5 | 4/5 | 4/5 | 330 / 375 px/s | ×1,02 | ×0,92 |
| **Terre** | Résistance et contrôle du terrain : armure sur les coups clés, rochers, failles, piège, plaques. Lent, startup longs, gros dégâts, difficile à interrompre ; récupération géométrique par catapulte, direction verrouillée. | 1/5 | 5/5 | 4/5 | 2/5 | 2/5 | 295 / 255 px/s | ×1,22 | ×1,16 |
| **Air** | Mobilité et contrôle des vecteurs : rafales qui dévient, aspirations, courants porteurs annulables, rebond sur bulle, déviation de projectiles. Évite le frontal : dégâts faibles-moyens, angles hauts, multi-hits, juggle, kill tardif ; plus léger, éjecté le plus tôt. | 4/5 | 2/5 | 2/5 | 5/5 | 5/5 | 405 / 455 px/s | ×0,88 | ×0,86 |
| **Foudre** | Vitesse et précision : impulsions, marques électriques, arcs conducteurs et relais par balise. Dangereux quand ses trajectoires sont préparées ; fragile, portée courte, startups les plus courts, micro-stun plafonné, kill par setup. | 5/5 | 2/5 | 3/5 | 4/5 | 2/5 | 480 / 420 px/s | ×0,9 | ×1,1 |
| **Glace** | Piégeage et surfaces : cristaux, ralentissement, patinage, surfaces gelées et brisures. Prépare le terrain et réduit les déplacements adverses ; lente, lourde, jauge de gel qui fige à 100. | 2/5 | 4/5 | 3/5 | 2/5 | 4/5 | 335 / 305 px/s | ×1,1 | ×1,06 |

## Feu

Rushdown : course franche au sol, air en retrait, retombe vite ; propulsion par explosions, brûlure, éjections précoces, endlag punissable au whiff.

Course 375 px/s, air 325 px/s, saut 845 px/s, double saut 760 px/s, poids d'éjection ×1, gravité ×1,04.

| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée / vitesse | Effets |
|---|---|---:|---:|---:|---|---|---|
| Neutre (sol, 3 coups) | **Enchaînement incandescent** | 3 + 3 + 7 = 13 % | 180 / 200 / 380 | 30° / 32° / 38° | 0,06/0,07/0,16 · 0,05/0,07/0,17 · 0,09/0,09/0,38 s | 62 px | propulsion avant 230 px/s ; propulsion avant 255 px/s ; brûlure 1,5 %/s pendant 1,2 s ; propulsion avant 330 px/s |
| Avant (sol) | **Poing de fournaise** | 10 % | 390 | 34° | 0,11 / 0,1 / 0,36 s | 64 px | brûlure 1 %/s pendant 1 s ; propulsion avant 360 px/s |
| Haut (sol) | **Uppercut embrasé** | 9 % | 370 | 72° | 0,09 / 0,11 / 0,34 s | 146 px de haut | brûlure 1 %/s pendant 0,8 s |
| Bas (sol) | **Balayage de braises** | 8 % | 350 | 42° | 0,1 / 0,1 / 0,34 s | 60 px | brûlure 1 %/s pendant 0,8 s ; propulsion avant 170 px/s ; objet créé : 4 %, éjection 270 à 35°, durée 0,12 s, max 1, brûlure 1,5 %/s 1 s |
| Aérien avant | **Genou comète** | 7 % | 330 | 32° | 0,07 / 0,11 / 0,3 s | 64 px | brûlure 1 %/s pendant 0,8 s ; propulsion avant 330 px/s |
| Aérien arrière | **Talonnade rétropropulsée** | 9 % | 385 | 36° | 0,09 / 0,1 / 0,34 s | 64 px derrière | brûlure 1,5 %/s pendant 1 s ; recul propre au contact 390 px/s |
| Aérien haut | **Croissant de braises** | 4,5×2 = 9 % | 185 → 365 (dernier coup) | 74° → 76° | 0,08 / 0,22 / 0,32 s | 150 px de haut | brûlure 1 %/s pendant 0,8 s ; 2 coups (intervalle 0,09 s) |
| Aérien bas | **Plongeon météore** | 10 % | 410 | -58° | 0,11 / 0,14 / 0,4 s | 12 px sous les pieds | brûlure 1 %/s pendant 1 s ; plongeon 780 px/s ; rebond au contact 640 px/s ; à l'atterrissage : 5 %, éjection 315 à 48°, déclenchement 0,01 s, durée 0,35 s, max 1, brûlure 1,5 %/s 1 s |
| Spécial neutre | **Boule ardente** (Projectile) | 9 % | 285 | 28° | 0,12 / 0,1 / 0,25 s (recharge 0,8 s) | vitesse 740 px/s ; rayon 15 px ; vie 0,8 s | brûlure 2 %/s pendant 1,2 s |
| Spécial neutre chargé (≥ 0,35 s) | **Souffle du dragon** (Cône) | 1,8 % | 95 → 435 (dernier coup) | 22° → 40° | 0,08 / 0,45 / 0,42 s (recharge 1,6 s) | portée 165→315 px | brûlure 2 %/s pendant 1,4 s ; tic toutes les 0,12 s ; coup final 6 %, éjection 435 à 40° ; enraciné pendant l'attaque ; portée 165→315 px et durée 0,45→0,92 s selon la charge |
| Spécial avant | **Bélier pyrotechnique** (Dash) | 12 % | 430 | 32° | 0,1 / 0,34 / 0,38 s (recharge 1,5 s) | vitesse 920 px/s ; distance 305 px | brûlure 2 %/s pendant 1,2 s ; traverse la cible ; explosion finale 8 %, éjection 465 à 42°, rayon 90 px, recul propre 210 |
| Spécial haut (récupération) | **Réacteur inversé** (Récupération) | 9 % | 385 | 18° | 0,1 / 0,5 / 0,3 s (recharge 1,2 s) | rayon 84 px ; montée 860 px/s ; dérive max 530 px/s | brûlure 2 %/s pendant 1,2 s ; 1× par phase aérienne ; souffle brûlant en dessous |
| Spécial bas | **Mèche incendiaire** (Objet posé) | 13 % | 455 | 48° | 0,14 / 0,25 / 0,32 s (recharge 2,2 s) | posé à 48 px devant | brûlure 2 %/s pendant 1,5 s ; au sol uniquement ; objet posé : 13 %, éjection 455 à 48°, déclenchement 2,6 s, durée 3,4 s, 8 PV destructible, max 1, déclenché par une attaque de feu du propriétaire, brûlure 2 %/s 1,5 s |
| Ultime | **Phénix** | 12 % | 430 | 38° | 0,38 / 1,15 / — s | comète dirigée sur la position adverse au départ, trajet borné à 580 px à 1020 px/s, explosion finale 14 %, éjection 575 à 45°, rayon 134 px | brûlure 2 %/s pendant 1,8 s |

Grab (hors moveset) : **Saisie brûlante**, 6 %, éjection 440 à 42°, démarrage 0,22 s, récupération 0,48 s, portée +58 px ; brûlure 1,5 %/s pendant 1 s. Traverse le bouclier et l'armure.

## Eau

Fluidité et déplacement de l'adversaire : fouet qui attire, courants qui entraînent, surf qui emporte, lasso pendulaire, flaque qui inverse les frictions. Dégâts moyens, angles de déplacement, mouillé partout.

Course 330 px/s, air 375 px/s, saut 830 px/s, double saut 790 px/s, poids d'éjection ×1,02, gravité ×0,92.

| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée / vitesse | Effets |
|---|---|---:|---:|---:|---|---|---|
| Neutre (sol, 3 coups) | **Paumes fluides** | 2,5 + 3 + 5,5 = 11 % | 150 / 175 / 300 | 18° / 16° / 24° | 0,06/0,08/0,15 · 0,06/0,08/0,16 · 0,1/0,1/0,3 s | 70 px | push +30 px/s ; propulsion avant 200 px/s ; push +95 px/s ; propulsion avant 220 px/s ; push +195 px/s ; mouillé 2 s ; propulsion avant 270 px/s |
| Avant (sol) | **Fouet liquide** | 7 % | 355 | 27° | 0,14 / 0,12 / 0,32 s | 112 px | attire 360 px/s (décroissance 4,5) ; mouillé 2,2 s |
| Haut (sol) | **Boucle ascendante** | 7,5 % | 330 | 74° | 0,11 / 0,13 / 0,27 s | 152 px de haut | push +30 px/s ; mouillé 1,6 s |
| Bas (sol) | **Contre-courant** | 4 % | 220 | 14° | 0,13 / 0,11 / 0,3 s | 58 px | push +140 px/s ; mouillé 1,6 s ; propulsion avant 150 px/s ; objet créé : 2,2 %, éjection 175 à 10°, push +165, durée 0,46 s, max 1, mouillé 1,6 s |
| Aérien avant | **Lame de marée** | 7,5 % | 340 | 24° | 0,09 / 0,13 / 0,28 s | 84 px | push +155 px/s ; mouillé 1,8 s ; propulsion avant 240 px/s |
| Aérien arrière | **Reflux** | 7 % | 350 | 30° | 0,09 / 0,11 / 0,3 s | 70 px derrière | push +175 px/s ; mouillé 1,8 s ; recul propre au contact 300 px/s |
| Aérien haut | **Éventail de gouttes** | 2,4×3 = 7,2 % | 170 → 330 (dernier coup) | 76° → 78° | 0,09 / 0,26 / 0,26 s | 160 px de haut | push +20 px/s ; mouillé 1,4 s ; 3 coups (intervalle 0,07 s) |
| Aérien bas | **Marteau liquide** | 9 % | 400 | -52° | 0,12 / 0,14 / 0,38 s | 12 px sous les pieds | push +60 px/s ; mouillé 2 s ; plongeon 720 px/s ; à l'atterrissage : 4,5 %, éjection 335 à 38°, déclenchement 0,01 s, durée 0,35 s, max 1, mouillé 2 s |
| Spécial neutre | **Goutte lourde** (Projectile) | 8 % | 305 | 24° | 0,14 / 0,1 / 0,25 s (recharge 0,95 s) | vitesse 570 px/s ; rayon 20 px ; vie 1,15 s ; lancé à 15° ; gravité 640 px/s² | push +95 px/s ; mouillé 3 s |
| Spécial neutre chargé (≥ 0,35 s) | **Trombe spiralée** (Objet posé) | 10 % | 440 | 48° | 0,1 / 0,35 / 0,4 s (recharge 1,8 s) | posé à 92 px devant | mouillé 2,5 s ; échelle avec la charge : radius 64→104, triggerRadius 92→142, pullForce 2100→3200, fuse 0,55→1,05, damage 8→13, knockback 400→480 ; objet posé : 10 %, éjection 440 à 48°, aspiration 2600, déclenchement 0,85 s, durée 1,2 s, 14 PV destructible, max 1, mouillé 2,5 s |
| Spécial avant | **Surf** (Dash) | 8,5 % | 320 | 16° | 0,12 / 0,46 / 0,36 s (recharge 1,5 s) | vitesse 790 px/s ; distance 350 px | push +285 px/s ; mouillé 2 s ; emporte au contact (carryPush 950) ; traverse la cible |
| Spécial haut (récupération) | **Lasso de courant** (Grappin) | 0 % | 0 | 45° | 0,09 / 0,4 / 0,28 s (recharge 0,65 s) | +524 px | repli si rien à accrocher : impulsion 600/780 px/s ; portée d'accroche 520 px, treuil 300 px/s |
| Spécial bas | **Marelle liquide** (Surface) | 0 % | 0 | 30° | 0,16 / 0,3 / 0,34 s (recharge 2,4 s) | — | au sol uniquement ; surface posée : largeur 360 px ; durée 5,5 s ; adversaire (friction ×0,26, accél. ×0,58, plafond ×0,96) ; propriétaire (friction ×1,7, accél. ×1,9, plafond ×1,24) ; mouille l'adversaire |
| Ultime | **Raz-de-marée** | 11 % | 335 | 18° | 0,45 / 1,9 / — s | vague 170×300 px à 480 px/s, direction choisie au startup ; projection finale 13 %, éjection 450 à 50° | push +75 px/s ; mouillé 3 s ; coup final 13 %, éjection 450 à 50° ; emporte (pushForce 265) |

Grab (hors moveset) : **Saisie de courant**, 5 %, éjection 410 à 28°, démarrage 0,22 s, récupération 0,46 s, portée +66 px ; push +175 px/s ; mouillé 2 s. Traverse le bouclier et l'armure.

## Terre

Résistance et contrôle du terrain : armure sur les coups clés, rochers, failles, piège, plaques. Lent, startup longs, gros dégâts, difficile à interrompre ; récupération géométrique par catapulte, direction verrouillée.

Course 295 px/s, air 255 px/s, saut 835 px/s, double saut 785 px/s, poids d'éjection ×1,22, gravité ×1,16.

| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée / vitesse | Effets |
|---|---|---:|---:|---:|---|---|---|
| Neutre (sol, 3 coups) | **Poings de granit** | 4 + 4,5 + 8,5 = 17 % | 205 / 235 / 405 | 34° / 36° / 44° | 0,06/0,08/0,2 · 0,1/0,08/0,22 · 0,15/0,11/0,44 s | 66 px | propulsion avant 150 px/s ; **armure 3** ; propulsion avant 170 px/s ; **armure 4** ; propulsion avant 240 px/s |
| Avant (sol) | **Épaule de schiste** | 12 % | 395 | 40° | 0,19 / 0,12 / 0,4 s | 68 px | **armure 6** ; propulsion avant 330 px/s |
| Haut (sol) | **Éclats ascendants** | 5×2 = 10 % | 210 → 395 (dernier coup) | 76° → 80° | 0,15 / 0,24 / 0,38 s | 156 px de haut | **armure 4** ; 2 coups (intervalle 0,09 s) |
| Bas (sol) | **Faille sismique** | 5 % | 270 | 56° | 0,16 / 0,11 / 0,38 s | 68 px | **armure 6** ; propulsion avant 110 px/s ; objet créé : 8 %, éjection 375 à 58°, durée 0,52 s, max 1 |
| Aérien avant | **Marteau de roc** | 9,5 % | 400 | 32° | 0,16 / 0,12 / 0,38 s | 72 px | propulsion avant 170 px/s |
| Aérien arrière | **Coude de pierre** | 9 % | 390 | 38° | 0,14 / 0,11 / 0,36 s | 66 px derrière | **armure 4** |
| Aérien haut | **Gravats orbitaux** | 3×3 = 9 % | 160 → 385 (dernier coup) | 80° → 84° | 0,13 / 0,32 / 0,36 s | 158 px de haut | **armure 3** ; 3 coups (intervalle 0,07 s) |
| Aérien bas | **Chute de météorite** | 10 % | 425 | -58° | 0,16 / 0,14 / 0,46 s | 12 px sous les pieds | plongeon 880 px/s ; à l'atterrissage : 4,5 %, éjection 355 à 55°, déclenchement 0,01 s, durée 0,35 s, max 1 ; surface à l'impact : largeur 270 px ; durée 4,5 s ; adversaire (friction ×2, accél. ×0,5, plafond ×0,55) ; propriétaire (friction ×1,1, accél. ×0,9, plafond ×0,92) |
| Spécial neutre | **Rocher lancé** (Projectile) | 12 % | 395 | 38° | 0,22 / 0,1 / 0,36 s (recharge 1,15 s) | vitesse 600 px/s ; rayon 25 px ; vie 1,5 s ; lancé à 30° ; gravité 1450 px/s² | au sol sans toucher : durée 5 s, 16 PV destructible, plateforme temporaire, max 1 |
| Spécial neutre chargé (≥ 0,35 s) | **Fortification** (Objet posé) | 11 % | 470 | 52° | 0,12 / 0,38 / 0,46 s (recharge 1,9 s) | — | **armure 10** ; enraciné pendant l'attaque ; échelle avec la charge : triggerW 190→310, triggerH 100→130, damage 8,5→14, knockback 425→545 ; objet posé : 11 %, éjection 470 à 52°, déclenchement 0,02 s, durée 0,5 s, max 1 |
| Spécial avant | **Rouleau de granit** (Dash) | 13 % | 460 | 34° | 0,17 / 0,42 / 0,42 s (recharge 1,6 s) | vitesse 830 px/s ; distance 340 px | **armure 8** ; traverse la cible |
| Spécial haut (récupération) | **Catapulte tectonique** (Récupération) | 7 % | 360 | 62° | 0,18 / 0,4 / 0,4 s (recharge 1,35 s) | rayon 62 px ; montée 900 px/s ; dérive max 560 px/s | **armure 5** ; 1× par phase aérienne ; impulsion diagonale choisie à l'axe ; objet créé : durée 1,6 s, 14 PV destructible, plateforme temporaire, max 1 |
| Spécial bas | **Piège de faille** (Objet posé) | 11 % | 455 | 72° | 0,24 / 0,3 / 0,38 s (recharge 2,3 s) | posé à 86 px devant | au sol uniquement ; objet posé : 11 %, éjection 455 à 72°, durée 6 s, 10 PV destructible, max 2 |
| Ultime | **Rupture tectonique** | 18 % par plaque | 545 | 84° | 0,5 / 1,7 / — s | 5 plaques espacées de 140 px, 124×150 px, une toutes les 0,17 s, plateformes 0,55 s | — |

Grab (hors moveset) : **Saisie de roc**, 8 %, éjection 460 à 48°, démarrage 0,22 s, récupération 0,55 s, portée +68 px ; **armure 6**. Traverse le bouclier et l'armure.

## Air

Mobilité et contrôle des vecteurs : rafales qui dévient, aspirations, courants porteurs annulables, rebond sur bulle, déviation de projectiles. Évite le frontal : dégâts faibles-moyens, angles hauts, multi-hits, juggle, kill tardif ; plus léger, éjecté le plus tôt.

Course 405 px/s, air 455 px/s, saut 860 px/s, double saut 820 px/s, poids d'éjection ×0,88, gravité ×0,86.

| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée / vitesse | Effets |
|---|---|---:|---:|---:|---|---|---|
| Neutre (sol, 3 coups) | **Paume de pression** | 2 + 2 + 4 = 8 % | 150 / 175 / 305 | 38° / 40° / 46° | 0,06/0,08/0,13 · 0,05/0,08/0,14 · 0,08/0,09/0,26 s | 70 px | push +55 px/s ; propulsion avant 220 px/s ; push +95 px/s ; propulsion avant 240 px/s ; push +185 px/s ; propulsion avant 290 px/s |
| Avant (sol) | **Rafale concentrée** | 2,2×3 = 6,6 % | 145 → 336 (dernier coup) | 44° → 53° | 0,08 / 0,24 / 0,26 s | 104 px | push +40 px/s ; propulsion avant 300 px/s ; 3 coups (intervalle 0,06 s) |
| Haut (sol) | **Spirale ascendante** | 2×3 = 6 % | 135 → 340 (dernier coup) | 80° → 82° | 0,08 / 0,26 / 0,24 s | 152 px de haut | push +25 px/s ; 3 coups (intervalle 0,06 s) |
| Bas (sol) | **Talon dépressurisé** | 3 % | 185 | 52° | 0,09 / 0,1 / 0,27 s | 64 px | push +40 px/s ; propulsion avant 150 px/s ; objet créé : 3,5 %, éjection 305 à 58°, aspiration 2280, déclenchement 0,3 s, durée 0,62 s, 5 PV destructible, max 1 |
| Aérien avant | **Lame de vent** | 5,5 % | 320 | 44° | 0,07 / 0,11 / 0,25 s | 74 px | push +120 px/s ; propulsion avant 260 px/s ; objet créé : 3 %, éjection 285 à 46°, push +90, durée 0,24 s, max 1 |
| Aérien arrière | **Vent contraire** | 6 % | 335 | 42° | 0,08 / 0,11 / 0,27 s | 72 px derrière | push +140 px/s ; propulsion avant 195 px/s ; recul propre au contact 340 px/s |
| Aérien haut | **Rotor aérien** | 1,6×4 = 6,4 % | 125 → 330 (dernier coup) | 82° → 84° | 0,07 / 0,34 / 0,22 s | 160 px de haut | push +15 px/s ; 4 coups (intervalle 0,06 s) |
| Aérien bas | **Plongeon sous vide** | 7,5 % | 390 | -55° | 0,1 / 0,14 / 0,36 s | 12 px sous les pieds | push +55 px/s ; plongeon 820 px/s ; à l'atterrissage : 4 %, éjection 340 à 42°, déclenchement 0,01 s, durée 0,35 s, max 1 |
| Spécial neutre | **Bulle de pression** (Objet posé) | 7 % | 390 | 46° | 0,12 / 0,28 / 0,3 s (recharge 1 s) | posé à 86 px devant | objet posé : 7 %, éjection 390 à 46°, aspiration 1780, push +90, déclenchement 0,58 s, durée 0,78 s, 7 PV destructible, max 1 |
| Spécial neutre chargé (≥ 0,35 s) | **Cyclone aspirant** (Objet posé) | 10 % | 455 | 48° | 0,1 / 0,38 / 0,42 s (recharge 1,8 s) | posé à 98 px devant | échelle avec la charge : radius 58→92, triggerRadius 88→138, pullForce 2400→3500, fuse 0,55→1,05, damage 8→12, knockback 410→505 ; objet posé : 10 %, éjection 455 à 48°, aspiration 2950, déclenchement 0,85 s, durée 1,25 s, 14 PV destructible, max 1, expulsion selon l'axe tenu |
| Spécial avant | **Courant porteur** (Dash) | 7 % | 320 | 38° | 0,09 / 0,42 / 0,34 s (recharge 1,35 s) | vitesse 860 px/s ; distance 365 px | push +180 px/s ; emporte au contact (carryPush 520) ; traverse la cible ; annulable après 0,06 s (saut/attaque/esquive) |
| Spécial haut (récupération) | **Sphère rebondissante** (Récupération) | 0 % | 0 | 90° | 0,08 / 0,42 / 0,3 s (recharge 1,25 s) | montée 885 px/s ; dérive max 565 px/s | 1× par phase aérienne ; impulsion diagonale choisie à l'axe ; vertical si axe neutre ; objet créé : durée 0,55 s, 6 PV destructible, plateforme temporaire, max 1 |
| Spécial bas | **Déviation circulaire** (Déviation) | 3 % | 360 | 48° | 0,07 / 0,18 / 0,42 s (recharge 1,1 s) | — | déviation 0,18 s, renvoie les projectiles ×1,1, repousse au contact 3 % |
| Ultime | **Ouragan** | 1,8 % par tic | 95 | 52° | 0,42 / 2 / — s | cyclone rayon 180 px, hauteur 330 px, dérive 205 px/s orientable (±130), aspiration 1950, soulèvement 2080 ; projection finale 11 %, éjection 560 à 52° | tic toutes les 0,25 s ; coup final 11 %, éjection 560 à 52° |

Grab (hors moveset) : **Saisie de brise**, 4,5 %, éjection 400 à 62°, démarrage 0,22 s, récupération 0,44 s, portée +62 px ; push +80 px/s. Traverse le bouclier et l'armure.

## Foudre

Vitesse et précision : impulsions, marques électriques, arcs conducteurs et relais par balise. Dangereux quand ses trajectoires sont préparées ; fragile, portée courte, startups les plus courts, micro-stun plafonné, kill par setup.

Course 480 px/s, air 420 px/s, saut 875 px/s, double saut 800 px/s, poids d'éjection ×0,9, gravité ×1,1.

| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée / vitesse | Effets |
|---|---|---:|---:|---:|---|---|---|
| Neutre (sol, 3 coups) | **Piqûre statique** | 2,2 + 2,2 + 4,6 = 9 % | 150 / 170 / 320 | 28° / 30° / 36° | 0,06/0,06/0,1 · 0,04/0,06/0,11 · 0,06/0,08/0,22 s | 56 px | propulsion avant 280 px/s ; propulsion avant 300 px/s ; stun 0,14 s ; marque 3,5 s ; propulsion avant 370 px/s |
| Avant (sol) | **Frappe d'arc** | 7 % | 375 | 34° | 0,07 / 0,08 / 0,2 s | 76 px | stun 0,13 s ; propulsion avant 380 px/s |
| Haut (sol) | **Crochet Tesla** | 6,5 % | 350 | 76° | 0,06 / 0,1 / 0,18 s | 146 px de haut | stun 0,12 s |
| Bas (sol) | **Balayage conducteur** | 5,5 % | 300 | 48° | 0,07 / 0,09 / 0,18 s | 70 px | stun 0,12 s ; propulsion avant 200 px/s ; objet créé : 2,5 %, éjection 250 à 40°, durée 0,3 s, max 1, marque 2,5 s |
| Aérien avant | **Lance d'éclair** | 6 % | 330 | 36° | 0,05 / 0,09 / 0,16 s | 66 px | stun 0,12 s ; propulsion avant 430 px/s |
| Aérien arrière | **Retour d'arc** | 6,5 % | 350 | 40° | 0,06 / 0,09 / 0,2 s | 62 px derrière | stun 0,14 s ; propulsion avant 300 px/s |
| Aérien haut | **Fourche électrique** | 2×3 = 6 % | 150 → 345 (dernier coup) | 80° → 82° | 0,06 / 0,24 / 0,18 s | 154 px de haut | stun 0,08 s ; marque 2,5 s ; 3 coups (intervalle 0,06 s) |
| Aérien bas | **Plongeon électrique** | 7,5 % | 385 | -58° | 0,08 / 0,11 / 0,28 s | 10 px sous les pieds | stun 0,14 s ; plongeon 840 px/s ; objet créé : 2,5 %, éjection 240 à 45°, durée 0,45 s, max 1, marque 2,5 s |
| Spécial neutre | **Étincelle traqueuse** (Projectile) | 5,5 % | 240 | 35° | 0,09 / 0,08 / 0,26 s (recharge 0,95 s) | vitesse 640 px/s ; rayon 13 px ; vie 0,95 s | stun 0,14 s ; marque 4 s ; poursuite limitée (virage 1,7 rad/s, 0,6 s) |
| Spécial neutre chargé (≥ 0,35 s) | **Surcharge** (Décharge ciblée) | 9 % | 360 | 42° | 0,16 / 0,22 / 0,4 s (recharge 1,7 s) | +684 px | stun 0,22 s ; stun max 0,35 s à pleine charge ; à pleine charge : 16 %, éjection 470, portée 680 px (marqué/balise) |
| Spécial avant | **Double impulsion** (Double dash) | 6 % | 340 | 38° | 0,07 / 0,16 / 0,34 s (recharge 1,35 s) | vitesse 980 px/s ; distance 175 px ; 2e impulsion 175 px à 980 px/s | stun 0,14 s ; traverse la cible |
| Spécial haut (récupération) | **Arc de retour** (Téléportation) | 0 % | 0 | 90° | 0,09 / 0,14 / 0,4 s (recharge 1,55 s) | distance 550 px | 1× par phase aérienne ; direction choisie à l'axe, correction unique ; invulnérable 0,12 s |
| Spécial bas | **Paratonnerre** (Objet posé) | 0 % | 0 | 45° | 0,14 / 0,24 / 0,32 s (recharge 2 s) | posé à 40 px devant | au sol uniquement ; objet posé : durée 9 s, 10 PV destructible, max 1 |
| Ultime | **Réseau d'orage** | 22 % | 520 | 48° | 0,45 / 0,85 / — s | marque posée au spawn, télégraphie 0,38 s, portée 780 px, 27 % et éjection 575 si balise présente | stun 0,35 s ; marque 5 s |

Grab (hors moveset) : **Saisie éclair**, 5 %, éjection 410 à 42°, démarrage 0,22 s, récupération 0,4 s, portée +50 px ; stun 0,16 s ; marque 2,5 s. Traverse le bouclier et l'armure.

## Glace

Piégeage et surfaces : cristaux, ralentissement, patinage, surfaces gelées et brisures. Prépare le terrain et réduit les déplacements adverses ; lente, lourde, jauge de gel qui fige à 100.

Course 335 px/s, air 305 px/s, saut 800 px/s, double saut 750 px/s, poids d'éjection ×1,1, gravité ×1,06.

| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée / vitesse | Effets |
|---|---|---:|---:|---:|---|---|---|
| Neutre (sol, 3 coups) | **Gants de givre** | 3 + 3 + 6 = 12 % | 155 / 175 / 340 | 28° / 30° / 40° | 0,06/0,07/0,16 · 0,07/0,07/0,17 · 0,11/0,1/0,34 s | 68 px | slow ×0,72 pendant 0,6 s ; +7 jauge de gel ; propulsion avant 190 px/s ; slow ×0,72 pendant 0,6 s ; +7 jauge de gel ; propulsion avant 210 px/s ; slow ×0,6 pendant 1 s ; +14 jauge de gel ; propulsion avant 280 px/s |
| Avant (sol) | **Pointe de cristal** | 8,5 % | 365 | 36° | 0,15 / 0,1 / 0,34 s | 102 px | slow ×0,65 pendant 1 s ; +18 jauge de gel ; propulsion avant 170 px/s |
| Haut (sol) | **Arc de stalactites** | 2,3×3 = 6,9 % | 150 → 348 (dernier coup) | 78° → 80° | 0,13 / 0,28 / 0,3 s | 156 px de haut | slow ×0,7 pendant 0,8 s ; +6 jauge de gel ; 3 coups (intervalle 0,07 s) |
| Bas (sol) | **Balayage givrant** | 7 % | 330 | 52° | 0,13 / 0,11 / 0,32 s | 74 px | slow ×0,6 pendant 1,1 s ; +16 jauge de gel ; propulsion avant 150 px/s ; surface créée : largeur 160 px ; durée 1,7 s ; adversaire (friction ×0,18, accél. ×0,45, plafond ×0,85) ; propriétaire (friction ×0,6, accél. ×0,95, plafond ×1,05) |
| Aérien avant | **Éclat frontal** | 6,5 % | 315 | 36° | 0,1 / 0,12 / 0,28 s | 78 px | slow ×0,65 pendant 0,9 s ; +14 jauge de gel ; propulsion avant 240 px/s ; objet créé : 2,5 %, éjection 270 à 42°, durée 0,26 s, max 1, slow ×0,6 0,9 s, +8 jauge de gel |
| Aérien arrière | **Cape de givre** | 7,5 % | 352 | 40° | 0,11 / 0,12 / 0,3 s | 78 px derrière | slow ×0,65 pendant 0,9 s ; +14 jauge de gel ; propulsion avant 130 px/s |
| Aérien haut | **Couronne d'icicles** | 3×2 = 6 % | 160 → 342 (dernier coup) | 82° → 84° | 0,11 / 0,2 / 0,28 s | 164 px de haut | slow ×0,7 pendant 0,8 s ; +7 jauge de gel ; 2 coups (intervalle 0,08 s) |
| Aérien bas | **Chute de stalactite** | 9 % | 385 | -58° | 0,14 / 0,14 / 0,36 s | 12 px sous les pieds | slow ×0,6 pendant 1 s ; +16 jauge de gel ; plongeon 860 px/s ; à l'atterrissage : 4 %, éjection 320 à 58°, durée 0,55 s, 6 PV destructible, max 1, slow ×0,55 1,1 s, +14 jauge de gel ; surface à l'impact : largeur 150 px ; durée 1,5 s ; adversaire (friction ×0,18, accél. ×0,45, plafond ×0,85) ; propriétaire (friction ×0,6, accél. ×0,95, plafond ×1,05) |
| Spécial neutre | **Éclat de grêle** (Projectile) | 6,5 % | 265 | 34° | 0,14 / 0,08 / 0,32 s (recharge 0,85 s) | vitesse 640 px/s ; rayon 12 px ; vie 1,45 s ; lancé à 14° ; gravité 950 px/s² | slow ×0,55 pendant 1,5 s ; +24 jauge de gel ; rebondit 1× au sol ; fragments à l'impact : 2,5 %, éjection 240 à 48°, durée 0,55 s, max 2, slow ×0,5 1,2 s, +12 jauge de gel |
| Spécial neutre chargé (≥ 0,35 s) | **Prison cristalline** (Projectile) | 7 % | 210 | 42° | 0,16 / 0,1 / 0,4 s (recharge 2 s) | vitesse 400 px/s ; rayon 17 px ; vie 1,25 s ; lancé à 4° ; gravité 160 px/s² | slow ×0,5 pendant 1,6 s ; +30 jauge de gel ; prison si charge suffisante : gel 0,35-0,75 s (plafond moteur 0,75 s, immunité 3,5 s ensuite) ; échelle avec la charge : damage 6→9, radius 15→21, speed 430→360, knockback 190→240, freezeGauge 34→20 |
| Spécial avant | **Patin de banquise** (Dash) | 8,5 % | 338 | 30° | 0,11 / 0,4 / 0,34 s (recharge 1,5 s) | vitesse 790 px/s ; distance 305 px | slow ×0,6 pendant 1,2 s ; +20 jauge de gel ; annulable après 0,05 s par une attaque ; correction de trajectoire en glissade ; traînée de surface : largeur 180 px ; durée 2,4 s ; adversaire (friction ×0,16, accél. ×0,42, plafond ×0,85) ; propriétaire (friction ×0,5, accél. ×1, plafond ×1,08) |
| Spécial haut (récupération) | **Rebond de cristal** (Récupération) | 5 % | 305 | 55° | 0,12 / 0,42 / 0,34 s (recharge 1,4 s) | rayon 54 px ; montée 875 px/s ; dérive max 550 px/s | slow ×0,65 pendant 0,9 s ; +12 jauge de gel ; 1× par phase aérienne ; impulsion diagonale choisie à l'axe ; objet créé : durée 1,05 s, 8 PV destructible, plateforme temporaire, max 1 |
| Spécial bas | **Plaque gelée** (Surface) | 0 % | 0 | 30° | 0,18 / 0,3 / 0,38 s (recharge 2,6 s) | — | au sol uniquement ; surface posée : largeur 370 px ; durée 5,5 s ; adversaire (friction ×0,12, accél. ×0,38, plafond ×0,8) ; propriétaire (friction ×0,55, accél. ×1, plafond ×1,08) |
| Ultime | **Glacier** | 8 % | 320 | 28° | 0,48 / 1,7 / — s | vague 155×125 px à 335 px/s, direction choisie au startup ; cristaux surgissants 4 %, éjection 430 à 72°, toutes les 0,34 s, surfaces gelées derrière la vague ; projection finale 11 %, éjection 520 à 46° | slow ×0,45 pendant 2,2 s ; +24 jauge de gel ; push +60 px/s ; coup final 11 %, éjection 520 à 46° ; emporte (pushForce 240) |

Grab (hors moveset) : **Saisie de givre**, 6 %, éjection 410 à 45°, démarrage 0,22 s, récupération 0,5 s, portée +62 px ; slow ×0,6 pendant 1 s ; +20 jauge de gel. Traverse le bouclier et l'armure.

## Seuils KO mesurés (légère avant et haut, moteur)

Mesures du 2026-12-26, entrées réelles dans le moteur : attaquant à
55 px de la cible (30 px pour le haut), cible sans DI, sans recovery,
aucune entrée après le coup (la glissade au sol en hitstun compte).
Valeur = % de la cible **avant** le coup à partir duquel elle perd une
vie. En match réel, DI + recovery repoussent ces seuils ; ils servent à
comparer les éléments. À x ≥ 350 (près du bord), presque tous les
avants tuent dès 0 % sans recovery (la cible glisse hors plateforme) :
le « bord » ci-dessous est x = 300, à 120 px du bord, là où les
éléments se différencient.

### Avant au centre (cible à x = 0)

| Attaquant ↓ / Cible → | Feu | Eau | Terre | Air | Foudre | Glace | Moy. attaquant |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Feu** | 79 | 79 | 109 | 58 | 65 | 92 | 80,3 |
| **Eau** | 89 | 92 | 121 | 73 | 75 | 104 | 92,3 |
| **Terre** | 80 | 77 | 114 | 56 | 68 | 94 | 81,5 |
| **Air** | 109 | 105 | 146 | 81 | 93 | 125 | 109,8 |
| **Foudre** | 87 | 87 | 118 | 66 | 73 | 101 | 88,7 |
| **Glace** | 94 | 92 | 127 | 69 | 79 | 109 | 95,0 |
| **Moy. cible** | 89,7 | 88,7 | 122,5 | 67,2 | 75,5 | 104,2 | **91,3** |

Règle d'équilibrage : aucun élément ne tue plus de 15 % plus tôt que la
moyenne sans contrepartie. Au centre : Feu -12 % (portée 64 px, la plus
courte ; endlag 0,36 s), Terre -11 % (démarrage 0,19 s, le plus lent ;
course 295 px/s ; récupération faible), Air +20 % plus tard
(multi-hit qui accumule, mobilité et récupération maximales, poids
0,88). Aucune violation.

### Avant au bord (cible à x = 300)

| Attaquant ↓ / Cible → | Feu | Eau | Terre | Air | Foudre | Glace | Moy. attaquant |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Feu** | 14 | 15 | 30 | 4 | 7 | 21 | 15,2 |
| **Eau** | 46 | 47 | 57 | 39 | 41 | 51 | 46,8 |
| **Terre** | 14 | 13 | 32 | 2 | 7 | 21 | 14,8 |
| **Air** | 27 | 27 | 48 | 14 | 21 | 36 | 28,8 |
| **Foudre** | 20 | 22 | 37 | 11 | 13 | 28 | 21,8 |
| **Glace** | 23 | 25 | 42 | 13 | 16 | 32 | 25,2 |
| **Moy. cible** | 24,0 | 24,8 | 41,0 | 13,8 | 17,5 | 31,5 | **25,4** |

Au bord, Feu et Terre tuent le plus tôt en valeur absolue (14-15 %
contre 21,8-28,8 pour Foudre/Glace/Air) : c'est leur fonction
(rushdown à courte portée et endlag punissable ; tank lent à démarrage
0,19 s). Eau est l'exception assumée : le Fouet liquide **attire** au
lieu d'éjecter, son kill au bord passe par Surf, le grab (push 175) et
les aériennes à push. Les écarts relatifs sont amplifiés par les petits
seuils absolus ; aucune correction appliquée, contreparties ci-dessus.

### Haut au centre (cible à x = 0)

| Attaquant | vs Feu | vs Eau | vs Terre | vs Air | vs Foudre | vs Glace |
|---|---:|---:|---:|---:|---:|---:|
| **Feu** | 229 | 218 | 311 | 172 | 208 | 261 |
| **Eau** | 262 | 249 | 353 | 198 | 238 | 297 |
| **Terre** | 190-300 | 180-310 | 260-380 | 150-260 | 180-270 | 220-340 |
| **Air** | jamais | jamais | jamais | jamais | jamais | jamais |
| **Foudre** | 242 | 230 | 327 | 183 | 220 | 275 |
| **Glace** | 230-240 | 220-250 | 300-310 | 170-210 | 200-210 | 260-270 |

Les hauts multi-hit (Terre, Air, Glace) sont des outils de juggle, pas
des finitions verticales : à haut %, les premiers coups éjectent la
cible hors des suivants, le coup final ne connecte plus — d'où des
fenêtres de KO non monotones (Terre, Glace) ou aucun KO vertical (Air,
dont l'identité est l'accumulation et la mobilité ; ses finitions sont
le Plongeon sous vide, l'avant au bord et l'Ouragan). Les hauts
mono-coup (Feu, Eau, Foudre) tuent verticalement à 172-353 % selon le
poids. Rendre les multi-hit finisseurs exigerait un verrouillage de
cible dans le moteur, hors périmètre de cette vague.

## Ultimes mesurés

Mesures du 2026-12-26 : lanceur à x = -160, cible Feu à x = 0, 0 %.
« Fuite » = course à l'opposé dès l'activation (50 frames) puis
recovery simple si hors scène ; « esquive » = esquive dès le démarrage
(non optimale : l'esquive à la décharge du Réseau d'orage donne 0 %,
vérifié dans `tests/smoke.mjs`) ; « bouclier » = bouclier tenu pendant
l'ultime ; « KO centre » = % avant l'ultime à partir duquel la cible
immobile meurt malgré une recovery simple.

| Ultime | Immobile | Fuite | Esquive au lancement | Bouclier | KO centre dès |
|---|---:|---:|---:|---:|---:|
| **Phénix** (Feu) | 29,8 % | 0 % | 15,6 % | 0 % | ~150 % |
| **Raz-de-marée** (Eau) | 24 % | 24 % | 24 % | 0 % | ~100 % |
| **Rupture tectonique** (Terre) | 18 % | 0 % | 18 % | 0 % | ~130 % |
| **Ouragan** (Air) | 25,4 % | 12,8 % | 25,4 % | 0 % | >160 % |
| **Réseau d'orage** (Foudre) | 22 % (27 % avec balise) | 22 % | 22 % | 0 % | ~110 % |
| **Glacier** (Glace) | 27 % | 19 % | 27 % | 0 % | ~80 % |

Tous dans la fourchette cible 18-32 %, plafond 32 % respecté.
Ajustements du 2026-12-26 : **Rupture tectonique 8 → 18 % par plaque**
(une seule plaque touche en pratique, mesuré à toutes les distances ;
8 % était injustifié face à 22-29,8 % pour les autres) et **Glacier
cristaux 5 → 4 %, brisure 565 → 520** (29 % et KO dès ~75 % avec
slow/jauge/surfaces en plus ; ramené à 27 % et KO dès ~80 %, toujours
le plus fort en échange d'un démarrage de 0,48 s et d'une vague lente).
Phénix reste le plus gros total immobile mais la fuite donne 0 % et le
lanceur voyage avec la comète. L'Ouragan emporte hors scène : sans
recovery, une cible immobile au centre meurt dès 0 % ; avec recovery,
il ne tue pas avant 160 %.

## Immobilisations plafonnées (mesuré)

- **Prison cristalline** : gel seulement si maintien > ~0,73 s, durée
  0,41 s à 0,80 s de maintien jusqu'à **0,74 s à pleine charge**
  (plafond moteur 0,75 s), immunité 3,5 s ensuite (une seconde prison
  pendant l'immunité ne gèle pas). Bouclier : 0 % et aucun gel.
  Incapacité totale (hitstun + gel) : 0,80 s max ; chaîne généreuse
  prison → avant → jabs avec repositionnement : 0,82 s continue max,
  29,4 % au total, jauge bloquée par l'immunité.
- **Jauge de gel** : Éclat de grêle = +36 de jauge (24 + fragments) et
  9 % ; chaîne grêle → Patin → Pointe de cristal = jauge 72, 26 %,
  aucun gel, avec fenêtres de contre-jeu entre chaque coup (recharges
  partagées 0,85 s puis 1,5 s). Il faut un 4e coup pour geler.
- **Stuns Foudre** : plafond moteur 0,4 s ; maximum réel 0,35 s
  (Surcharge pleine charge et Réseau d'orage), légères ≤ 0,16 s.
  Chaîne Surcharge marqué+balise → avant → jabs repositionnée :
  incapacité continue max 0,45 s, 29 %.
- **Marques** : aucun immobilisation — une cible marquée court 225 px
  en 0,5 s. La marque prépare Surcharge/Réseau, elle ne contrôle pas.
- **Aspirations** (Trombe spiralée, Cyclone aspirant, Bulle de
  pression) : la fuite au sol dès la relâche donne 0 % pour les trois
  (la charge de 1,2 s est le télégraphe), le bouclier donne 0 %,
  l'esquive au lancement ne suffit pas (la zone dure plus que les
  i-frames), la destruction demande 2 coups (14 PV ; la Bulle, 7 PV,
  tombe en un avant). Cible immobile pleine charge : Trombe 12,9 %,
  Cyclone 11,9 %, Bulle 7 %.
- **Bouclier brisé** : stun 2,2 s, commun à tous — c'est le prix d'un
  bouclier tenu trop longtemps (drain 11 PV/s), pas un outil d'élément.

## Combos et setups surveillés (mesuré, aucun abus prouvé)

- **Souffle du dragon pleine charge** : 22,9 % cible immobile à
  120-220 px, 12,8 % à 320 px ; fuite ou saut par-dessus pendant la
  charge de 1,2 s = 0 % ; bouclier = 0 % mais ~25 PV de bouclier
  perdus ; esquive à la relâche insuffisante (21,2 %, le cône dure
  0,92 s). Enraciné, recharge 1,6 s.
- **Mèche incendiaire + Boule ardente** : 24,5 % si la cible reste près
  de la mèche jusqu'au déclenchement ; la recharge partagée impose
  ~1,9 s d'attente après la pose, la cible qui part ne prend que la
  Boule (11,4 %). Mèche seule au fuse : 16 % brûlure incluse.
- **Surcharge marqué + balise pleine charge** : 19,8 % (15,9 % sans
  balise), stun 0,35 s, après pose de balise (recharge partagée 2 s)
  et marque préalable.
- **Jauge de gel rapide** : voir ci-dessus, 3 coups = 72/100 sans gel.
- **Trombe aspiration forte** : voir ci-dessus, fuite et bouclier à 0 %.

## Récupérations mesurées

Depuis x = ±900, y = 400 (blast ±1020/680), diagonale vers la scène
tenue, symétrique des deux côtés. Tous reviennent **sans** double saut.

| Élément | Récupération | Sans double saut | Avec double saut | Marge |
|---|---|---|---|---|
| Feu | Réacteur inversé | retour 1,05 s, atterrit x ≈ 399 | 1,43 s, x ≈ 243 | bord de plateforme |
| Eau | Lasso de courant | retour 2,05 s (repli + 2e lasso), x ≈ 230 | idem | la plus lente, vulnérable |
| Terre | Catapulte tectonique | retour 1,17 s, x ≈ 348 | 1,53 s, x ≈ 230 | correcte malgré le poids |
| Air | Sphère rebondissante | retour 1,30 s, x ≈ 191 | 1,72 s, x ≈ -45 | la plus profonde |
| Foudre | Arc de retour | retour 0,23 s, x ≈ 395 | idem | téléportation, direction à ne pas rater |
| Glace | Rebond de cristal | retour 1,05 s, x ≈ 405 | 1,42 s, x ≈ 265 | bord de plateforme |

## Annexe défense (commune, sauf grab)

- **Bouclier** (au sol) : 60 PV, drain 11 PV/s tenu, régénération
  14 PV/s après 1 s. Coup bloqué : perte 1,4 × dégâts, shieldStun
  0,12 s + 0,008 s/dégât. Brisé : stun 2,2 s. Le grab traverse le
  bouclier.
- **Esquive** : 0,36 s, i-frames 0,067-0,25 s, recharge 0,75 s,
  impulsion 560 px/s, une esquive aérienne par phase aérienne.
- **Grab** : démarrage 0,22 s pour tous ; portée, projection et effet
  propres à chaque élément (voir tableaux). Perd contre une hitbox
  active adverse, ignore bouclier et armure.
- **DI** : ±12° sur la trajectoire d'éjection.
- **Mort subite** : égalité parfaite au timer ou double KO simultané :
  1 vie, 150 %, 30 s, 1 s d'invulnérabilité.

## Synthèse comparative

- **Feu** — rushdown : kill avant le plus précoce au centre et au bord,
  brûlure partout, propulsion ; portée la plus courte, endlag punissable,
  Souffle et Phénix esquivables par la fuite pendant le télégraphe.
- **Eau** — contrôle des trajectoires : Fouet qui attire, push, surf,
  grappin ; kill au bord par déplacement, pas par l'avant ; récupération
  la plus lente.
- **Terre** — tank/grappler : armure, dégâts bruts, terrain (rocher,
  piège, plaques) ; démarrage et course les plus lents, Rupture
  télégraphiée 0,5 s.
- **Air** — juggle multi-hit, mobilité et récupération maximales,
  aspirations et déviation ; éjection directe la plus faible, haut sans
  KO vertical, poids 0,88.
- **Foudre** — hit-and-run : démarrages les plus courts, marques,
  micro-stuns plafonnés, téléportation ; portée courte, poids 0,90.
- **Glace** — trapper : slow + jauge de gel sur presque tout, surfaces
  gelées, prison plafonnée 0,75 s avec immunité ; démarrage moyen-lent,
  recharges longues, Glacier fort mais télégraphié.
