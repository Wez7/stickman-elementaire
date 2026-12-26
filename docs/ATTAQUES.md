# Attaques des éléments — Stickman élémentaire

Liste complète des attaques des 6 éléments, **générée depuis le code**
(`node tools/gen-attaques.mjs` : `src/elements.js` pour les légères,
spéciaux et ultimes, constantes moteur extraites de `src/game.js`).
Ne pas éditer les chiffres à la main : modifier le code puis régénérer.

## Comment lire les chiffres

- **Dégâts** : points de pourcentage ajoutés à la cible. Multi-hit (Air) :
  dégâts par coup × nombre de coups, seul le dernier éjecte fort.
- **Éjection (knockback)** : impulsion de base. Vitesse réelle
  V = (0,75 × knockback + min(0,016 × knockback ; 8,5) × % cible) / poids cible.
- **Angle** : 0° = horizontal avant, 90° = vertical haut, négatif = bas.
  DI de la cible : ±12°.
- **Temps** : démarrage / actif / récupération. Spéciaux : récupération
  0,25 s pour tous, recharge partagée entre les 4 spéciaux.
- **Jab 1 et grab** : startup uniforme pour tous (0,06 s / 0,22 s), ancre
  d'équité des règles de priorité (trade et bouclier à frame d'actif
  identiques, voir `docs/PRIORITES.md`). La différenciation porte sur
  jab 2/3, avant/haut/bas, aériennes, portée et projection du grab.
- **Armure** (Terre) : pendant startup/actif, un coup de dégâts ≤ seuil
  inflige ses dégâts sans interrompre, sans éjection ni statut. Le grab
  ignore l'armure ; un coup plus lourd la perce.
- **Jauge de gel** (Glace) : chaque coup non bloqué ajoute des points ;
  à 100, gel 0,75 s puis immunité 3,5 s sans
  accumulation. La jauge fond (8 pts/s) après 2 s sans gain. Cristaux
  visibles dès 60 points.
- **Push** (Eau) : impulsion horizontale ajoutée à l'éjection —
  déplacement sans kill au centre, kill près du bord.
- **Attaques chargées** (maintenir le bouton) : voir la section dédiée
  ci-dessous — spécial neutre maintenu = autre attaque, autres attaques
  maintenues = charge façon Smash plafonnée.
- **Ultime** : jauge 260 points (0,9/% infligé, 0,55/% subi).
  **Plafond 32 % de dégâts directs par activation et par cible**,
  quel que soit le nombre de tics/impacts ; éjection et statuts restent
  appliqués au-delà. Un coup pendant le startup annule l'ultime, jauge perdue.

## Attaques chargées (maintenir le bouton)

Le startup se paie d'abord, comme un tap : relâcher avant la fin du
startup donne l'attaque normale, timing et chiffres strictement intacts.
Bouton encore tenu à la fin du startup : l'attaque est gelée au point
prêt (aucune hitbox, aucun projectile, déplacement coupé, orbe croissante
aux mains à la couleur de l'élément, tremblement à l'approche du
maximum), relâcher frappe immédiatement. Maintien maximal
1,2 s depuis l'appui, puis auto-relâche à pleine charge.
Un coup reçu pendant la charge l'annule sans frappe (armure de la
définition chargée exceptée) ; bouclier (au sol, 0,10 s de
vulnérabilité avant de se lever) et esquive (immédiate) annulent aussi.
Charge uniquement sur front montant : maintenir le bouton après une autre
action ne charge rien sans nouvel appui. Clavier et manette identiques
(même signal « bouton tenu »), buffer d'entrée conservé (le maintien se
mesure depuis l'appui bufferisé).

### Spécial neutre chargé : une autre attaque

Maintien d'au moins 0,35 s puis relâche : le spécial
neutre devient la variante de l'élément ci-dessous, fonction différente
cohérente avec son identité — pas un multiplicateur. L'orbe se distingue
dès le seuil (plus grosse, anneau et pointes doublés, cœur blanc) : la
variante en préparation se lit de loin. Son démarrage court après la
relâche (la charge est le télégraphe), sa recharge, plus longue, remplace
celle du neutre de base. Relâche avant 0,35 s : neutre de
base, sans délai ajouté. Auto-relâche à 1,2 s : variante à
pleine charge, +1 catégorie de clash (plafond 3, voir
`docs/PRIORITES.md`).

| Élément | Neutre (tap) | Neutre chargé (maintien ≥ 0,35 s) | Fonction |
|---|---|---|---|
| **Feu** | Boule de feu | **Explosion de braise** | Explosion de proximité devant soi : finisher de combo, tue près du bord, whiff punissable. |
| **Eau** | Jet d'eau | **Mur d'eau** | Mur d'eau lent et haut qui emporte : ferme l'espace, tue par carry près du bord. |
| **Terre** | Rocher en cloche | **Mur de roc** | Pilier de pierre massif devant soi, armure 8 dès la variante prête : tient la position. |
| **Air** | Lame de vent | **Colonne ascendante** | Colonne de vent qui aspire et soulève à 85° : départ de juggle et anti-air. |
| **Foudre** | Éclair instantané | **Ruée foudroyante** | Ruée traversante invulnérable avec stun : entre, frappe, ressort de l'autre côté. |
| **Glace** | Pic de glace | **Prison de givre** | Zone de givre des deux côtés : slow fort et +45 jauge de gel, contrôle d'espace. |

Les chiffres complets de chaque variante sont dans le tableau des
spéciaux de son élément (ligne « Neutre chargé »).

### Autres attaques : charge façon Smash plafonnée

Légères directionnelles et aériennes, spéciaux directionnels et jab 1 :
maintenir charge, relâcher frappe, avec un ratio linéaire entre la fin
du startup (ratio 0) et 1,2 s de maintien (ratio 1) :

- dégâts ×(1 + 0,6·ratio), plafond **×1,6** ;
- éjection ×(1 + 0,45·ratio), plafond ×1,45 ;
- push/poussée ×(1 + 0,4·ratio), jauge de gel
  ×(1 + 0,5·ratio), stun et attraction +30 % au maximum,
  taille des zones/vagues +10 à 15 % au maximum ;
- récupérations et téléportation : montée/distance +25 % au maximum,
  dash : distance +15 %, vitesse +10 % au maximum ;
- **recovery +0,18 s à pleine charge**, proportionnelle au
  ratio : la charge n'est jamais gratuite, whiff chargé = punition ;
- la recharge d'un spécial chargé repart à la relâche ;
- pleine charge : +1 catégorie de clash, plafond 3 (ultime).

**Jab** : seul le jab 1 se charge (opener renforcé, fenêtre de combo
relancée à la relâche). Jab 2/3 exclus : charger au milieu du combo
casserait son rythme, ses liens en hitstun et la file d'appuis qui
l'enchaîne. **Grab et ultime exclus** de la charge : le grab reste la
réponse immédiate au bouclier, l'ultime garde son startup annulable.

## Vue d'ensemble des 6 éléments

| Élément | Identité | Vit. | Poids | Puiss. | Saut | Portée | Course / air | Poids d'éjection |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| **Feu** | Rushdown : court, rapide, brûlure et éjections précoces ; endlag punissable au whiff. | 3/5 | 3/5 | 5/5 | 3/5 | 5/5 | 360 / 340 px/s | ×1 |
| **Eau** | Zoner : contrôle et poussée anti-projectile, kill près des bords. Bonne récupération en geyser. | 3/5 | 3/5 | 3/5 | 3/5 | 4/5 | 355 / 350 px/s | ×1 |
| **Terre** | Tank/grappler : armure, dégâts bruts, saisie longue ; lent, récupération faible : ne tombe pas. | 2/5 | 5/5 | 4/5 | 2/5 | 2/5 | 300 / 275 px/s | ×1,22 |
| **Air** | Juggle multi-hit et mobilité, meilleure récupération ; éjection faible, éjecté tôt. | 4/5 | 2/5 | 2/5 | 5/5 | 5/5 | 415 / 435 px/s | ×0,88 |
| **Foudre** | Hit-and-run glass cannon : téléportation, stun, le plus rapide ; fragile, portée courte. | 5/5 | 2/5 | 3/5 | 4/5 | 2/5 | 470 / 450 px/s | ×0,9 |
| **Glace** | Trapper : zones, slow et jauge de gel qui fige à 100. Plutôt lourde, dégâts modérés. | 3/5 | 4/5 | 3/5 | 3/5 | 4/5 | 345 / 330 px/s | ×1,12 |

## Feu

Rushdown : court, rapide, brûlure et éjections précoces ; endlag punissable au whiff.

Course 360 px/s, air 340 px/s, saut 820 px/s, double saut 760 px/s, poids d'éjection ×1, gravité ×1.

### Attaques légères — Feu

| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée | Effets |
|---|---|---:|---:|---:|---|---:|---|
| Jab 1 | **Jab de braise** | 3 % | 180 | 30° | 0,06 / 0,07 / 0,16 s | 62 px | — |
| Jab 2 | **Jab de braise** | 3 % | 200 | 32° | 0,05 / 0,07 / 0,17 s | 62 px | — |
| Jab 3 | **Jab de braise** | 7 % | 380 | 38° | 0,09 / 0,09 / 0,38 s | 64 px | brûlure 1 %/s pendant 1 s |
| Avant (sol) | **Poing de braise** | 10 % | 390 | 34° | 0,11 / 0,1 / 0,36 s | 64 px | brûlure 1 %/s pendant 1 s |
| Haut (sol) | **Uppercut de flamme** | 9 % | 370 | 72° | 0,09 / 0,11 / 0,34 s | 146 px de haut | — |
| Bas (sol) | **Balayage ardent** | 8 % | 350 | 48° | 0,1 / 0,1 / 0,34 s | 60 px | brûlure 1 %/s pendant 0,8 s |
| Aérienne avant | **Coup de pied ardent** | 7 % | 330 | 32° | 0,07 / 0,11 / 0,3 s | 64 px | — |
| Aérienne haut | **Montée de flamme** | 8 % | 350 | 76° | 0,08 / 0,11 / 0,32 s | 146 px de haut | — |
| Aérienne bas | **Plongeon ardent** | 10 % | 410 | -58° | 0,11 / 0,11 / 0,4 s | 12 px sous les pieds | brûlure 1 %/s pendant 1 s |
| Grab → projection | **Saisie brûlante** | 6 % | 440 | 42° | 0,22 / 0,1 / 0,48 s | +58 px | brûlure 1,5 %/s pendant 1 s |

### Spéciaux — Feu

| Direction | Attaque | Type | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée et vitesse | Effets |
|---|---|---|---:|---:|---:|---|---|---|
| Neutre | **Boule de feu** | Projectile | 9 % | 260 | 25° | 0,14 / 0,1 / 0,25 s (recharge 0,8 s) | vitesse 620 px/s ; rayon 16 px ; vie 0,95 s | brûlure 2,5 %/s pendant 2 s |
| Neutre chargé (≥ 0,35 s) | **Explosion de braise** | Zone | 14 % | 460 | 40° | 0,1 / 0,22 / 0,42 s (recharge 1,5 s) | rayon 95 px ; hauteur 110 px | brûlure 2,5 %/s pendant 2 s ; devant uniquement |
| Avant | **Charge enflammée** | Dash | 12 % | 420 | 35° | 0,12 / 0,32 / 0,25 s (recharge 1,4 s) | vitesse 780 px/s ; distance 250 px | brûlure 2,5 %/s pendant 1,5 s ; traverse la cible |
| Haut | **Explosion ascendante** | Récupération | 10 % | 380 | 70° | 0,1 / 0,45 / 0,25 s (recharge 1,2 s) | rayon 62 px ; montée 780 px/s ; dérive max 260 px/s | 1× par phase aérienne |
| Bas | **Onde de flammes** | Zone | 11 % | 400 | 55° | 0,18 / 0,35 / 0,25 s (recharge 1,8 s) | rayon 120 px ; hauteur 46 px | brûlure 2 %/s pendant 1,5 s ; touche des deux côtés |

### Ultime — Feu

**Pluie de météorites** — démarrage 0,4 s, durée 2,6 s, dégâts 9 % par impact, éjection 500, angle 45°.
- Forme : 9 impacts ; rayon 46 px ; dispersion ±320 px autour de la cible ; chute 760 px/s.
- Effets : brûlure 1,5 %/s pendant 2 s.

## Eau

Zoner : contrôle et poussée anti-projectile, kill près des bords. Bonne récupération en geyser.

Course 355 px/s, air 350 px/s, saut 825 px/s, double saut 770 px/s, poids d'éjection ×1, gravité ×0,98.

### Attaques légères — Eau

| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée | Effets |
|---|---|---:|---:|---:|---|---:|---|
| Jab 1 | **Jab de marée** | 2,5 % | 150 | 18° | 0,06 / 0,08 / 0,15 s | 74 px | push +60 px/s |
| Jab 2 | **Jab de marée** | 2,5 % | 170 | 20° | 0,06 / 0,08 / 0,16 s | 74 px | push +70 px/s |
| Jab 3 | **Jab de marée** | 5 % | 300 | 26° | 0,1 / 0,1 / 0,3 s | 76 px | push +120 px/s |
| Avant (sol) | **Paume de marée** | 8 % | 350 | 30° | 0,13 / 0,12 / 0,28 s | 78 px | push +90 px/s |
| Haut (sol) | **Vague montante** | 7 % | 330 | 68° | 0,11 / 0,12 / 0,26 s | 150 px de haut | push +80 px/s |
| Bas (sol) | **Balayage de courant** | 6 % | 300 | 30° | 0,11 / 0,11 / 0,26 s | 74 px | push +150 px/s |
| Aérienne avant | **Paume de courant** | 5 % | 280 | 22° | 0,09 / 0,12 / 0,24 s | 78 px | push +140 px/s |
| Aérienne haut | **Remontée de marée** | 6 % | 310 | 72° | 0,1 / 0,12 / 0,24 s | 148 px de haut | push +60 px/s |
| Aérienne bas | **Plongeon de cascade** | 7 % | 340 | -45° | 0,12 / 0,12 / 0,32 s | 12 px sous les pieds | push +100 px/s |
| Grab → projection | **Saisie de courant** | 5 % | 400 | 30° | 0,22 / 0,1 / 0,46 s | +64 px | push +140 px/s |

### Spéciaux — Eau

| Direction | Attaque | Type | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée et vitesse | Effets |
|---|---|---|---:|---:|---:|---|---|---|
| Neutre | **Jet d'eau** | Vague | 2 % | 90 | 15° | 0,12 / 0,7 / 0,25 s (recharge 1,1 s) | vitesse 520 px/s ; taille 190×40 px ; vie 0,7 s ; tic toutes les 0,12 s | poussée 460 ; jet continu en tics |
| Neutre chargé (≥ 0,35 s) | **Mur d'eau** | Vague | 12 % | 430 | 30° | 0,16 / 1,05 / 0,4 s (recharge 1,7 s) | vitesse 300 px/s ; taille 110×150 px ; vie 1,05 s | emporte (pushForce 520) |
| Avant | **Vague déferlante** | Vague | 9 % | 360 | 22° | 0,2 / 0,8 / 0,25 s (recharge 1,5 s) | vitesse 400 px/s ; taille 84×78 px ; vie 0,85 s | emporte (pushForce 430) |
| Haut | **Geyser** | Récupération | 6 % | 300 | 80° | 0,08 / 0,55 / 0,25 s (recharge 1,2 s) | rayon 44 px ; montée 860 px/s ; dérive max 300 px/s | 1× par phase aérienne |
| Bas | **Tourbillon** | Zone | 10 % | 430 | 65° | 0,22 / 0,9 / 0,25 s (recharge 2 s) | rayon 105 px ; hauteur 90 px | attraction 520 |

### Ultime — Eau

**Tsunami** — démarrage 0,45 s, durée 1,6 s, dégâts 22 %, éjection 560, angle 42°.
- Forme : vitesse 560 px/s ; taille 150×260 px.
- Effets : emporte (pushForce 180).

## Terre

Tank/grappler : armure, dégâts bruts, saisie longue ; lent, récupération faible : ne tombe pas.

Course 300 px/s, air 275 px/s, saut 800 px/s, double saut 740 px/s, poids d'éjection ×1,22, gravité ×1,12.

### Attaques légères — Terre

| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée | Effets |
|---|---|---:|---:|---:|---|---:|---|
| Jab 1 | **Jab de roc** | 4 % | 200 | 35° | 0,06 / 0,08 / 0,2 s | 68 px | — |
| Jab 2 | **Jab de roc** | 4 % | 220 | 38° | 0,09 / 0,08 / 0,21 s | 68 px | — |
| Jab 3 | **Jab de roc** | 8 % | 400 | 45° | 0,14 / 0,11 / 0,42 s | 70 px | **armure 4** |
| Avant (sol) | **Poing de roc** | 12 % | 405 | 42° | 0,19 / 0,12 / 0,4 s | 70 px | **armure 6** |
| Haut (sol) | **Uppercut de roc** | 10 % | 390 | 80° | 0,15 / 0,12 / 0,36 s | 150 px de haut | **armure 5** |
| Bas (sol) | **Balayage sismique** | 9 % | 380 | 60° | 0,16 / 0,12 / 0,38 s | 70 px | **armure 6** |
| Aérienne avant | **Coup de roc aérien** | 8 % | 350 | 40° | 0,12 / 0,12 / 0,34 s | 70 px | — |
| Aérienne haut | **Montée de roc** | 9 % | 370 | 82° | 0,13 / 0,12 / 0,36 s | 148 px de haut | — |
| Aérienne bas | **Plongeon de roc** | 11 % | 430 | -65° | 0,16 / 0,12 / 0,44 s | 12 px sous les pieds | — |
| Grab → projection | **Saisie de roc** | 8 % | 460 | 48° | 0,22 / 0,1 / 0,55 s | +68 px | **armure 6** |

### Spéciaux — Terre

| Direction | Attaque | Type | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée et vitesse | Effets |
|---|---|---|---:|---:|---:|---|---|---|
| Neutre | **Rocher en cloche** | Projectile | 13 % | 400 | 40° | 0,24 / 0,1 / 0,25 s (recharge 1,1 s) | vitesse 560 px/s ; rayon 24 px ; vie 1,6 s ; lancé à 38° ; gravité 1500 px/s² | — |
| Neutre chargé (≥ 0,35 s) | **Mur de roc** | Pilier | 15 % | 500 | 55° | 0,2 / 0,6 / 0,45 s (recharge 1,9 s) | taille 84×210 px ; à 76 px devant | **armure 8** |
| Avant | **Pilier de pierre** | Pilier | 13 % | 470 | 60° | 0,26 / 0,5 / 0,25 s (recharge 1,6 s) | taille 56×150 px ; à 110 px devant | — |
| Haut | **Tremplin de roche** | Récupération | 8 % | 340 | 75° | 0,14 / 0,4 / 0,25 s (recharge 1,3 s) | rayon 48 px ; montée 640 px/s ; dérive max 190 px/s | **armure 5** ; 1× par phase aérienne |
| Bas | **Séisme** | Zone | 12 % | 500 | 85° | 0,28 / 0,4 / 0,25 s (recharge 2,2 s) | rayon 130 px ; hauteur 40 px | **armure 6** ; touche des deux côtés ; au sol uniquement |

### Ultime — Terre

**Avalanche de rochers** — démarrage 0,5 s, durée 2,4 s, dégâts 12 % par impact, éjection 580, angle 50°.
- Forme : 6 impacts ; rayon 58 px ; dispersion ±280 px autour de la cible ; chute 700 px/s.
- Effets : —.

## Air

Juggle multi-hit et mobilité, meilleure récupération ; éjection faible, éjecté tôt.

Course 415 px/s, air 435 px/s, saut 885 px/s, double saut 855 px/s, poids d'éjection ×0,88, gravité ×0,9.

### Attaques légères — Air

| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée | Effets |
|---|---|---:|---:|---:|---|---:|---|
| Jab 1 | **Jab de brise** | 1,5×2 = 3 % | 120 → 170 (dernier coup) | 50° | 0,06 / 0,18 / 0,12 s | 70 px | 2 coups |
| Jab 2 | **Jab de brise** | 1,5×2 = 3 % | 120 → 190 (dernier coup) | 52° | 0,05 / 0,18 / 0,13 s | 70 px | 2 coups |
| Jab 3 | **Jab de brise** | 2×3 = 6 % | 130 → 350 (dernier coup) | 55° | 0,08 / 0,24 / 0,28 s | 72 px | 3 coups |
| Avant (sol) | **Rafale de coups** | 2,5×3 = 7,5 % | 130 → 360 (dernier coup) | 50° → 52° | 0,1 / 0,24 / 0,24 s | 72 px | 3 coups |
| Haut (sol) | **Tourbillon montant** | 2×3 = 6 % | 120 → 360 (dernier coup) | 82° | 0,09 / 0,24 / 0,22 s | 150 px de haut | 3 coups |
| Bas (sol) | **Balayage ascendant** | 3×2 = 6 % | 160 → 330 (dernier coup) | 65° | 0,1 / 0,18 / 0,24 s | 70 px | 2 coups |
| Aérienne avant | **Rafale aérienne** | 2×3 = 6 % | 120 → 320 (dernier coup) | 48° | 0,07 / 0,24 / 0,2 s | 72 px | 3 coups |
| Aérienne haut | **Spirale montante** | 2×3 = 6 % | 120 → 350 (dernier coup) | 84° | 0,08 / 0,24 / 0,2 s | 148 px de haut | 3 coups |
| Aérienne bas | **Plongeon de bourrasque** | 8 % | 380 | -55° | 0,11 / 0,12 / 0,32 s | 12 px sous les pieds | — |
| Grab → projection | **Saisie de brise** | 5 % | 410 | 68° | 0,22 / 0,1 / 0,44 s | +60 px | — |

### Spéciaux — Air

| Direction | Attaque | Type | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée et vitesse | Effets |
|---|---|---|---:|---:|---:|---|---|---|
| Neutre | **Lame de vent** | Projectile | 6 % | 210 | 20° | 0,09 / 0,08 / 0,25 s (recharge 0,55 s) | vitesse 840 px/s ; rayon 18 px ; vie 0,7 s | — |
| Neutre chargé (≥ 0,35 s) | **Colonne ascendante** | Zone | 8 % | 380 | 85° | 0,12 / 0,45 / 0,35 s (recharge 1,3 s) | rayon 100 px ; hauteur 220 px | attraction 520 ; touche des deux côtés |
| Avant | **Tornade horizontale** | Vague | 7 % | 270 | 68° | 0,16 / 0,9 / 0,25 s (recharge 1,35 s) | vitesse 340 px/s ; taille 70×110 px ; vie 0,95 s | emporte (pushForce 260) |
| Haut | **Courant ascendant** | Récupération | 0 % | 0 | 90° | 0,05 / 0,7 / 0,25 s (recharge 1,1 s) | montée 920 px/s ; dérive max 380 px/s | 1× par phase aérienne |
| Bas | **Bourrasque** | Zone | 7 % | 330 | -35° | 0,14 / 0,4 / 0,25 s (recharge 1,6 s) | rayon 115 px ; hauteur 100 px | poussée 420 ; touche des deux côtés |

### Ultime — Air

**Cyclone** — démarrage 0,4 s, durée 2,2 s, dégâts 2 % par tic, éjection 620, angle 70°.
- Forme : rayon 170 px ; hauteur 340 px ; tic toutes les 0,25 s.
- Effets : attraction 640 ; éjection finale 6 %.

## Foudre

Hit-and-run glass cannon : téléportation, stun, le plus rapide ; fragile, portée courte.

Course 470 px/s, air 450 px/s, saut 855 px/s, double saut 810 px/s, poids d'éjection ×0,9, gravité ×1,02.

### Attaques légères — Foudre

| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée | Effets |
|---|---|---:|---:|---:|---|---:|---|
| Jab 1 | **Jab éclair** | 2,5 % | 160 | 28° | 0,06 / 0,07 / 0,11 s | 58 px | — |
| Jab 2 | **Jab éclair** | 2,5 % | 180 | 30° | 0,04 / 0,07 / 0,12 s | 58 px | — |
| Jab 3 | **Jab éclair** | 5 % | 330 | 36° | 0,07 / 0,09 / 0,24 s | 60 px | stun 0,12 s |
| Avant (sol) | **Frappe éclair** | 7 % | 380 | 36° | 0,08 / 0,09 / 0,22 s | 58 px | stun 0,15 s |
| Haut (sol) | **Uppercut éclair** | 7 % | 340 | 78° | 0,07 / 0,11 / 0,2 s | 144 px de haut | — |
| Bas (sol) | **Balayage éclair** | 6 % | 310 | 50° | 0,08 / 0,1 / 0,2 s | 58 px | stun 0,1 s |
| Aérienne avant | **Frappe aérienne éclair** | 5 % | 300 | 34° | 0,06 / 0,11 / 0,18 s | 60 px | stun 0,08 s |
| Aérienne haut | **Montée éclair** | 6 % | 320 | 80° | 0,07 / 0,11 / 0,2 s | 146 px de haut | — |
| Aérienne bas | **Plongeon éclair** | 8 % | 380 | -60° | 0,1 / 0,11 / 0,3 s | 10 px sous les pieds | stun 0,12 s |
| Grab → projection | **Saisie éclair** | 6 % | 420 | 40° | 0,22 / 0,1 / 0,42 s | +52 px | stun 0,15 s |

### Spéciaux — Foudre

| Direction | Attaque | Type | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée et vitesse | Effets |
|---|---|---|---:|---:|---:|---|---|---|
| Neutre | **Éclair instantané** | Projectile | 8 % | 280 | 30° | 0,06 / 0,06 / 0,25 s (recharge 0,7 s) | vitesse 1500 px/s ; rayon 14 px ; vie 0,13 s | stun 0,25 s |
| Neutre chargé (≥ 0,35 s) | **Ruée foudroyante** | Dash | 11 % | 420 | 40° | 0,08 / 0,26 / 0,38 s (recharge 1,6 s) | vitesse 1150 px/s ; distance 300 px | stun 0,35 s ; traverse la cible ; invulnérable 0,22 s |
| Avant | **Dash électrique** | Dash | 10 % | 380 | 35° | 0,08 / 0,22 / 0,25 s (recharge 1,2 s) | vitesse 1050 px/s ; distance 231 px | stun 0,3 s ; traverse la cible ; invulnérable 0,18 s |
| Haut | **Téléportation** | Téléportation | 0 % | 0 | 90° | 0,1 / 0,16 / 0,25 s (recharge 1,4 s) | distance 275 px | invulnérable 0,16 s ; 1× par phase aérienne |
| Bas | **Décharge de zone** | Zone | 11 % | 410 | 55° | 0,2 / 0,35 / 0,25 s (recharge 1,9 s) | rayon 110 px ; hauteur 95 px | stun 0,32 s ; touche des deux côtés |

### Ultime — Foudre

**Orage ciblé** — démarrage 0,35 s, durée 1,8 s, dégâts 5 % par impact, éjection 400, angle 60°.
- Forme : 5 impacts ; rayon 62 px ; un impact toutes les 0,28 s ; ciblé sur l'adversaire.
- Effets : stun 0,25 s.

## Glace

Trapper : zones, slow et jauge de gel qui fige à 100. Plutôt lourde, dégâts modérés.

Course 345 px/s, air 330 px/s, saut 810 px/s, double saut 750 px/s, poids d'éjection ×1,12, gravité ×1,05.

### Attaques légères — Glace

| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée | Effets |
|---|---|---:|---:|---:|---|---:|---|
| Jab 1 | **Jab de givre** | 3 % | 160 | 30° | 0,06 / 0,08 / 0,17 s | 70 px | slow ×0,7 pendant 0,7 s ; +8 jauge de gel |
| Jab 2 | **Jab de givre** | 3 % | 180 | 32° | 0,07 / 0,08 / 0,18 s | 70 px | slow ×0,7 pendant 0,7 s ; +8 jauge de gel |
| Jab 3 | **Jab de givre** | 6 % | 340 | 42° | 0,11 / 0,1 / 0,34 s | 72 px | slow ×0,6 pendant 1 s ; +14 jauge de gel |
| Avant (sol) | **Poing de givre** | 8 % | 365 | 40° | 0,15 / 0,11 / 0,32 s | 74 px | slow ×0,65 pendant 1 s ; +18 jauge de gel |
| Haut (sol) | **Uppercut de givre** | 8 % | 350 | 78° | 0,12 / 0,12 / 0,3 s | 150 px de haut | slow ×0,7 pendant 0,8 s ; +14 jauge de gel |
| Bas (sol) | **Balayage gelé** | 7 % | 330 | 55° | 0,13 / 0,11 / 0,32 s | 72 px | slow ×0,6 pendant 1,1 s ; +16 jauge de gel |
| Aérienne avant | **Coup de givre aérien** | 6 % | 300 | 38° | 0,1 / 0,12 / 0,26 s | 74 px | slow ×0,7 pendant 0,8 s ; +12 jauge de gel |
| Aérienne haut | **Montée de givre** | 7 % | 330 | 80° | 0,11 / 0,12 / 0,28 s | 148 px de haut | slow ×0,7 pendant 0,8 s ; +12 jauge de gel |
| Aérienne bas | **Plongeon de givre** | 9 % | 390 | -60° | 0,14 / 0,12 / 0,36 s | 12 px sous les pieds | slow ×0,65 pendant 0,9 s ; +16 jauge de gel |
| Grab → projection | **Saisie de givre** | 6 % | 410 | 45° | 0,22 / 0,1 / 0,5 s | +62 px | slow ×0,6 pendant 1 s ; +20 jauge de gel |

### Spéciaux — Glace

| Direction | Attaque | Type | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée et vitesse | Effets |
|---|---|---|---:|---:|---:|---|---|---|
| Neutre | **Pic de glace** | Projectile | 8 % | 240 | 25° | 0,13 / 0,08 / 0,25 s (recharge 0,75 s) | vitesse 700 px/s ; rayon 13 px ; vie 0,85 s ; gravité 350 px/s² | slow ×0,55 pendant 1,6 s ; +28 jauge de gel |
| Neutre chargé (≥ 0,35 s) | **Prison de givre** | Zone | 10 % | 360 | 60° | 0,18 / 0,5 / 0,42 s (recharge 1,8 s) | rayon 130 px ; hauteur 140 px | slow ×0,55 pendant 1,4 s ; +45 jauge de gel ; touche des deux côtés |
| Avant | **Glissade gelée** | Dash | 9 % | 340 | 30° | 0,12 / 0,38 / 0,25 s (recharge 1,4 s) | vitesse 720 px/s ; distance 274 px | slow ×0,6 pendant 1,2 s ; +22 jauge de gel ; s'arrête sur l'impact ; traînée gelée 1,6 s |
| Haut | **Pilier de glace** | Pilier | 9 % | 360 | 70° | 0,14 / 0,55 / true s (recharge 1,3 s) | taille 52×170 px ; montée 760 px/s ; dérive max 240 px/s | +22 jauge de gel ; 1× par phase aérienne |
| Bas | **Sol gelé** | Piège au sol | 4 % | 160 | 45° | 0,2 / 0,3 / 0,25 s (recharge 2,4 s) | largeur 260 px ; piège actif 4 s, friction ×0,18 | slow ×0,75 pendant 0,8 s ; +18 jauge de gel ; au sol uniquement |

### Ultime — Glace

**Blizzard** — démarrage 0,45 s, durée 2,4 s, dégâts 2,5 % par tic, éjection 560, angle 55°.
- Forme : rayon 300 px ; hauteur 320 px ; tic toutes les 0,3 s.
- Effets : slow ×0,45 pendant 2,4 s ; +20 jauge de gel ; gel 1,6 s (plafonné 0,9 s, cible ≥ 40 %) ; éjection finale 6 %.

## Seuils KO mesurés (forward, moteur)

Mesure du 2026-12-26, simulation moteur : forward au centre de la
plateforme principale, cible sans DI, sans recovery, sans entrée après le
coup (la glissade au sol en hitstun compte). Valeur = % de la cible avant
le coup à partir duquel elle perd une vie. En match réel, DI + recovery
repoussent ces seuils ; ils servent à comparer les éléments entre eux.
`tests/smoke.mjs` revérifie la colonne « vs Feu » à chaque run.

| Attaquant ↓ / Cible → | Feu | Eau | Terre | Air | Foudre | Glace |
|---|---:|---:|---:|---:|---:|---:|
| **Feu** | 91 | 91 | 123 | 69 | 76 | 108 |
| **Eau** | 92 | 92 | 124 | 75 | 78 | 110 |
| **Terre** | 85 | 83 | 124 | 63 | 71 | 105 |
| **Air** | 113 | 112 | 143 | 88 | 96 | 127 |
| **Foudre** | 99 | 99 | 133 | 76 | 84 | 118 |
| **Glace** | 105 | 103 | 146 | 80 | 89 | 127 |

Vs Feu (poids 1,0, référence moyenne) : moyenne 98 %, Terre 85 %
(−13 %, contrepartie : startup 0,19 s, course 300 px/s, récupération
faible), Feu 91 % (contrepartie : portée 64 px, endlag 0,36 s), Eau 92 %
mais kill le plus tôt près du bord (cible à x = 300 : Eau 14 %, Terre
21 %, Feu 22 %, Foudre 28 %, Glace 32 %, Air 39 % — le push), Air 113 %
(+15 %, contrepartie : mobilité, multi-hit qui accumule, meilleure
récupération). Aucun élément ne kill plus de 15 % plus tôt que la moyenne.

## Ultimes : avant / après rééquilibrage

Audit de départ : Eau 18 % en un coup unique contre Foudre 54 % quasi
garanti (6 impacts ciblés de 9 % enchaînés par le stun). Après :
plafond 32 % par activation + chiffres resserrés. « Mesuré » =
dégâts totaux sur cible immobile au centre à 0 %, sans recovery
(moyenne de 8 runs pour les ultimes aléatoires, 2026-12-26).

| Élément | Avant (théorique max) | Après | Mesuré cible immobile |
|---|---|---|---:|
| Feu | 9 × 12 % + brûlure 3 %/s | 9 × 9 %, brûlure 1,5 %/s, plafond 32 % | ~18 % (0–31, aléatoire) |
| Eau | 18 % unique, carry 700 | 22 %, carry 180, angle 42° | 22 %, pas de KO à 0 % |
| Terre | 6 × 16 % | 6 × 12 %, plafond 32 % | ~18 % (0–32, aléatoire) |
| Air | tics 4 % + éjection finale | tics 2 % + éjection finale | 24 % |
| Foudre | 6 × 9 % = 54 %, stun 0,40 s | 5 × 5 % = 25 %, stun 0,25 s | 25 % |
| Glace | tics 3 % + gel | tics 2,5 % + jauge de gel + gel final | 26 % |

## Annexe défense (commune, sauf grab)

- **Bouclier** (au sol) : 60 PV, drain 11 PV/s tenu, régénération
  14 PV/s après 1 s. Coup bloqué : perte 1,4 × dégâts, shieldStun
  0,12 s + 0,008 s/dégât, blocage persistant si la touche est maintenue.
  Brisé : stun 2,2 s. Le grab traverse le bouclier.
- **Esquive** : 0,36 s, i-frames absolues 0,067–0,25 s, recharge 0,75 s,
  impulsion 560 px/s, une esquive aérienne par phase aérienne.
- **Grab** : startup 0,22 s pour tous ; portée, projection et effet
  propres à chaque élément (voir tableaux). Perd contre une hitbox
  active adverse, égalité en grab contre grab simultané, ignore
  bouclier et armure.
- **DI** : ±12° sur la trajectoire d'éjection.
- **Mort subite** : égalité parfaite au timer ou double KO simultané :
  1 vie, 150 %, 30 s, 1 s d'invulnérabilité.

## Synthèse comparative

| Élément | Forward léger (dégâts / startup / portée) | Somme dégâts spéciaux | Ultime |
|---|---|---:|---|
| **Feu** | 10 % / 0,11 s / 64 px | 42 % | Pluie de météorites |
| **Eau** | 8 % / 0,13 s / 78 px | 27 % | Tsunami |
| **Terre** | 12 % / 0,19 s / 70 px | 46 % | Avalanche de rochers |
| **Air** | 2,5×3 = 7,5 % / 0,1 s / 72 px | 20 % | Cyclone |
| **Foudre** | 7 % / 0,08 s / 58 px | 29 % | Orage ciblé |
| **Glace** | 8 % / 0,15 s / 74 px | 30 % | Blizzard |

- **Feu** — rushdown : le plus court, brûlure partout, kill précoce ;
  whiff = punition (endlag le plus long).
- **Eau** — zoner : jet anti-projectile (détruit les projectiles de
  clash power ≤ 2), push sur toutes les légères, kill au bord.
- **Terre** — tank/grappler : armure 6 sur forward/bas/saisie/séisme,
  projection 8 %, dégâts bruts ; lent, pilier interruptible, recovery faible.
- **Air** — juggle multi-hit, angles hauts, mobilité maximale ;
  éjection finale la plus faible, léger.
- **Foudre** — hit-and-run : startup le plus court, micro-stun,
  téléportation ; portée la plus courte, fragile.
- **Glace** — trapper : slow + jauge de gel sur presque tout, sol gelé,
  blizzard qui fige ; startup moyen-lent, recharges longues.
