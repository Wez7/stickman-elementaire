# Attaques des éléments — Stickman élémentaire

Liste complète des attaques des 6 éléments, extraite du code du jeu
(`src/elements.js` pour les spéciaux et ultimes, `src/game.js` pour les
attaques communes, le bouclier et l'esquive). Tous les chiffres ci-dessous
viennent de ces fichiers ; si le code change, ce document doit être régénéré.

## Comment lire les chiffres

- **Dégâts** : points de pourcentage ajoutés à la cible.
- **Éjection (knockback)** : impulsion de base en px/s à 0 %. Le moteur la
  transforme en vitesse d'éjection selon le pourcentage de la cible et son
  poids : plus la cible est déjà endommagée, plus elle part loin ; plus elle
  est lourde, moins elle part loin.
- **Angle** : 0° = horizontal vers l'avant, 90° = vertical vers le haut,
  négatif = vers le bas. La direction est miroir selon le côté du combattant.
  La cible peut incliner sa trajectoire de ±12° (DI) avec son axe horizontal.
- **Temps** : démarrage (startup) / durée active / récupération / recharge
  (cooldown). Pour les spéciaux, la récupération est de 0,25 s pour tous
  (valeur du moteur) et la recharge démarre dès le lancement de l'attaque.
- **Spécial haut** : une seule fois par phase aérienne, jusqu'à l'atterrissage.
- **Ultime** : jauge de 260 points, gagnée en infligeant des dégâts
  (0,9 point par % infligé) et en en recevant (0,55 point par % subi),
  sauf pendant son propre ultime. Le démarrage de l'ultime retarde
  réellement son apparition : un coup reçu pendant cette fenêtre annule
  l'ultime et la jauge, déjà consommée, est perdue.
- **Mort subite** : égalité parfaite à la fin du temps (mêmes vies, même
  pourcentage) ou double KO dans la même frame : les deux combattants
  repartent avec 1 vie à 150 %, 30 s au chronomètre et 1 s
  d'invulnérabilité.

## Vue d'ensemble des 6 éléments

| Élément | Rôle | Vitesse | Poids | Puissance | Saut | Portée | Course / air (px/s) | Saut / double saut | Poids d'éjection | Gravité |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Feu** | Agressif : gros dégâts et éjections précoces, brûlure sur la boule de feu. Récupération moyenne. | 3/5 | 3/5 | 5/5 | 3/5 | 5/5 | 360 / 340 | 820 / 760 px/s | ×1 | ×1 |
| **Eau** | Équilibré : repousse fort et contrôle l'espace, dégâts modérés. Bonne récupération en geyser. | 3/5 | 3/5 | 3/5 | 3/5 | 4/5 | 355 / 350 | 825 / 770 px/s | ×1 | ×0,98 |
| **Terre** | Tank lent et très lourd, difficile à éjecter, gros dégâts. Récupération faible : ne tombe pas. | 2/5 | 5/5 | 4/5 | 2/5 | 2/5 | 300 / 275 | 800 / 740 px/s | ×1,22 | ×1,12 |
| **Air** | Rapide et léger, meilleure récupération du jeu, déplace l'adversaire. Dégâts faibles, éjecté tôt. | 4/5 | 2/5 | 2/5 | 5/5 | 5/5 | 415 / 435 | 885 / 855 px/s | ×0,88 | ×0,9 |
| **Foudre** | Le plus rapide : dash traversant et téléportation. Fragile, portée courte, punit les erreurs. | 5/5 | 2/5 | 3/5 | 4/5 | 2/5 | 470 / 450 | 855 / 810 px/s | ×0,9 | ×1,02 |
| **Glace** | Contrôle : ralentit et rend le sol glissant, son blizzard peut geler. Dégâts modérés, plutôt lourde. | 3/5 | 4/5 | 3/5 | 3/5 | 4/5 | 345 / 330 | 810 / 750 px/s | ×1,12 | ×1,05 |

## Feu

Agressif : gros dégâts et éjections précoces, brûlure sur la boule de feu. Récupération moyenne.

Vitesse 3/5 · Poids 3/5 · Puissance 5/5 · Saut 3/5 · Portée 5/5 — course 360 px/s, air 340 px/s, saut 820 px/s, double saut 760 px/s, poids d'éjection ×1, gravité ×1.

### Spéciaux — Feu

| Direction | Attaque | Type | Dégâts | Éjection | Angle | Démarrage / durée / récup. / recharge | Portée et vitesse | Effets |
|---|---|---|---:|---:|---:|---|---|---|
| Neutre | **Boule de feu** | Projectile | 9 % | 260 | 25° | 0,14 s / 0,1 s / 0,25 s / 0,8 s | vitesse 620 px/s ; rayon 16 px ; vie 0,95 s ; portée théorique ≈ 589 px ; trajectoire droite | brûlure 2,5 %/s pendant 2 s (jusqu'à +5 %) |
| Avant | **Charge enflammée** | Dash | 12 % | 420 | 35° | 0,12 s / 0,32 s / 0,25 s / 1,4 s | vitesse 780 px/s ; distance ≈ 250 px (780 × 0,32 s) ; traverse la cible | brûlure 2,5 %/s pendant 1,5 s (jusqu'à +3,75 %) |
| Haut | **Explosion ascendante** | Récupération | 10 % | 380 | 70° | 0,1 s / 0,45 s / 0,25 s / 1,2 s | montée 780 px/s ; dérive horizontale max 260 px/s ; explosion rayon 62 px | une seule fois par phase aérienne |
| Bas | **Onde de flammes** | Zone | 11 % | 400 | 55° | 0,18 s / 0,35 s / 0,25 s / 1,8 s | rayon 120 px ; hauteur 46 px | touche des deux côtés |

### Ultime — Feu

**Pluie de météorites** — démarrage 0,4 s, durée 2,6 s, dégâts 12 %, éjection 520, angle 45°.
- Portée / forme : rayon 46 px ; 9 impacts ; dispersion ±320 px autour de la cible ; chute 760 px/s.
- Effets : brûlure 3 %/s pendant 2 s (jusqu'à +6 %).
- Déroulement moteur : 9 projectiles tombent un par un pendant 2,6 s, centrés autour de la position de l'adversaire ; chacun peut toucher une fois.

## Eau

Équilibré : repousse fort et contrôle l'espace, dégâts modérés. Bonne récupération en geyser.

Vitesse 3/5 · Poids 3/5 · Puissance 3/5 · Saut 3/5 · Portée 4/5 — course 355 px/s, air 350 px/s, saut 825 px/s, double saut 770 px/s, poids d'éjection ×1, gravité ×0,98.

### Spéciaux — Eau

| Direction | Attaque | Type | Dégâts | Éjection | Angle | Démarrage / durée / récup. / recharge | Portée et vitesse | Effets |
|---|---|---|---:|---:|---:|---|---|---|
| Neutre | **Jet d'eau** | Vague | 2 % | 90 | 15° | 0,12 s / 0,7 s / 0,25 s / 1,1 s | vitesse 520 px/s ; taille 190×40 px ; vie 0,7 s ; parcours théorique ≈ 364 px | force de poussée 460 ; tic toutes les 0,12 s |
| Avant | **Vague déferlante** | Vague | 9 % | 360 | 30° | 0,2 s / 0,8 s / 0,25 s / 1,5 s | vitesse 400 px/s ; taille 84×78 px ; vie 0,85 s ; parcours théorique ≈ 340 px | emporte/pousse la cible pendant le contact ; force de poussée 380 |
| Haut | **Geyser** | Récupération | 6 % | 300 | 80° | 0,08 s / 0,55 s / 0,25 s / 1,2 s | montée 860 px/s ; dérive horizontale max 300 px/s ; explosion rayon 44 px | une seule fois par phase aérienne |
| Bas | **Tourbillon** | Zone | 10 % | 430 | 65° | 0,22 s / 0,9 s / 0,25 s / 2 s | rayon 105 px ; hauteur 90 px | attraction 520 (durée indiquée 0,55 s) |

Précision moteur : le **Jet d'eau** touche par tics de 2 % toutes les 0,12 s ; pendant ces tics, l'éjection réelle est réduite à 60 à 12° avec poussée continue, l'objectif est de repousser, pas d'éjecter. La **Vague déferlante** touche une fois à pleine puissance puis pousse la cible pendant le contact.

### Ultime — Eau

**Tsunami** — démarrage 0,45 s, durée 1,6 s, dégâts 18 %, éjection 640, angle 35°.
- Portée / forme : vitesse 560 px/s ; taille 150×260 px ; vie 1,8 s ; parcours théorique ≈ 1008 px.
- Effets : emporte/pousse la cible pendant le contact ; force de poussée 700.
- Déroulement moteur : une vague géante touche une fois puis continue de pousser la cible pendant le contact.

## Terre

Tank lent et très lourd, difficile à éjecter, gros dégâts. Récupération faible : ne tombe pas.

Vitesse 2/5 · Poids 5/5 · Puissance 4/5 · Saut 2/5 · Portée 2/5 — course 300 px/s, air 275 px/s, saut 800 px/s, double saut 740 px/s, poids d'éjection ×1,22, gravité ×1,12.

### Spéciaux — Terre

| Direction | Attaque | Type | Dégâts | Éjection | Angle | Démarrage / durée / récup. / recharge | Portée et vitesse | Effets |
|---|---|---|---:|---:|---:|---|---|---|
| Neutre | **Rocher en cloche** | Projectile | 13 % | 440 | 40° | 0,24 s / 0,1 s / 0,25 s / 1,1 s | vitesse 560 px/s ; rayon 24 px ; vie 1,6 s ; portée théorique ≈ 896 px ; lancé à 38° ; gravité 1500 px/s² | — |
| Avant | **Pilier de pierre** | Pilier | 13 % | 470 | 60° | 0,26 s / 0,5 s / 0,25 s / 1,6 s | à 110 px devant ; pilier 56×150 px ; montée en 0,12 s | — |
| Haut | **Tremplin de roche** | Récupération | 8 % | 340 | 75° | 0,14 s / 0,4 s / 0,25 s / 1,3 s | montée 640 px/s ; dérive horizontale max 190 px/s ; explosion rayon 48 px | une seule fois par phase aérienne |
| Bas | **Séisme** | Zone | 12 % | 500 | 85° | 0,28 s / 0,4 s / 0,25 s / 2,2 s | zone de frappe 260×40 px (largeur 2 × rayon 130, hauteur déclarée 40) | au sol uniquement ; touche des deux côtés ; ne touche pas un adversaire en l'air au-dessus de 40 px |

### Ultime — Terre

**Avalanche de rochers** — démarrage 0,5 s, durée 2,4 s, dégâts 16 %, éjection 600, angle 50°.
- Portée / forme : rayon 58 px ; 6 impacts ; dispersion ±280 px autour de la cible ; chute 700 px/s.
- Effets : —.
- Déroulement moteur : 6 projectiles tombent un par un pendant 2,4 s, centrés autour de la position de l'adversaire ; chacun peut toucher une fois.

## Air

Rapide et léger, meilleure récupération du jeu, déplace l'adversaire. Dégâts faibles, éjecté tôt.

Vitesse 4/5 · Poids 2/5 · Puissance 2/5 · Saut 5/5 · Portée 5/5 — course 415 px/s, air 435 px/s, saut 885 px/s, double saut 855 px/s, poids d'éjection ×0,88, gravité ×0,9.

### Spéciaux — Air

| Direction | Attaque | Type | Dégâts | Éjection | Angle | Démarrage / durée / récup. / recharge | Portée et vitesse | Effets |
|---|---|---|---:|---:|---:|---|---|---|
| Neutre | **Lame de vent** | Projectile | 6 % | 210 | 20° | 0,09 s / 0,08 s / 0,25 s / 0,55 s | vitesse 840 px/s ; rayon 18 px ; vie 0,7 s ; portée théorique ≈ 588 px ; trajectoire droite | — |
| Avant | **Tornade horizontale** | Vague | 7 % | 300 | 40° | 0,16 s / 0,9 s / 0,25 s / 1,35 s | vitesse 340 px/s ; taille 70×110 px ; vie 0,95 s ; parcours théorique ≈ 323 px | emporte/pousse la cible pendant le contact ; force de poussée 340 |
| Haut | **Courant ascendant** | Récupération | 0 % | 0 | 90° | 0,05 s / 0,7 s / 0,25 s / 1,1 s | montée 920 px/s ; dérive horizontale max 380 px/s | une seule fois par phase aérienne |
| Bas | **Bourrasque** | Zone | 7 % | 330 | -35° | 0,14 s / 0,4 s / 0,25 s / 1,6 s | rayon 115 px ; hauteur 100 px | touche des deux côtés ; force de poussée 420 |

Précision moteur : le **Courant ascendant** ne fait aucun dégât et ne crée aucune explosion ni zone de frappe (dégâts 0, rayon 0) : c'est une récupération pure, la plus haute du jeu (montée 920 px/s).

### Ultime — Air

**Cyclone** — démarrage 0,4 s, durée 2,2 s, dégâts 4 %, éjection 620, angle 70°.
- Portée / forme : rayon 170 px ; hauteur 340 px.
- Effets : attraction 640 (durée indiquée 1,6 s) ; tic toutes les 0,25 s ; éjection finale de 6 % avec l'éjection de l'ultime si la cible est encore dans la zone.
- Déroulement moteur : zone qui attire vers son centre et inflige 4 % par tic toutes les 0,25 s avec une éjection réduite à 90 à 70° pendant les tics, puis éjection finale si la cible est encore proche.

## Foudre

Le plus rapide : dash traversant et téléportation. Fragile, portée courte, punit les erreurs.

Vitesse 5/5 · Poids 2/5 · Puissance 3/5 · Saut 4/5 · Portée 2/5 — course 470 px/s, air 450 px/s, saut 855 px/s, double saut 810 px/s, poids d'éjection ×0,9, gravité ×1,02.

### Spéciaux — Foudre

| Direction | Attaque | Type | Dégâts | Éjection | Angle | Démarrage / durée / récup. / recharge | Portée et vitesse | Effets |
|---|---|---|---:|---:|---:|---|---|---|
| Neutre | **Éclair instantané** | Projectile | 8 % | 280 | 30° | 0,06 s / 0,06 s / 0,25 s / 0,7 s | vitesse 1500 px/s ; rayon 14 px ; vie 0,13 s ; portée théorique ≈ 195 px ; trajectoire droite | étourdissement 0,30 s |
| Avant | **Dash électrique** | Dash | 10 % | 380 | 35° | 0,08 s / 0,22 s / 0,25 s / 1,2 s | vitesse 1050 px/s ; distance 231 px (1050 × 0,22 s) ; traverse la cible | étourdissement 0,36 s ; invulnérabilité 0,18 s |
| Haut | **Téléportation** | Téléportation | 0 % | 0 | 90° | 0,1 s / 0,16 s / 0,25 s / 1,4 s | distance 275 px ; direction orientable au stick/aux touches | invulnérabilité 0,16 s ; une seule fois par phase aérienne |
| Bas | **Décharge de zone** | Zone | 11 % | 410 | 55° | 0,2 s / 0,35 s / 0,25 s / 1,9 s | rayon 110 px ; hauteur 95 px | étourdissement 0,38 s ; touche des deux côtés |

Précision moteur : la **Téléportation** ne fait aucun dégât ; elle déplace de 275 px dans la direction visée avec 0,16 s d'invulnérabilité.

### Ultime — Foudre

**Orage ciblé** — démarrage 0,35 s, durée 1,8 s, dégâts 9 %, éjection 480, angle 60°.
- Portée / forme : rayon 62 px ; 6 impacts ; un impact toutes les 0,28 s.
- Effets : étourdissement 0,40 s par impact.
- Déroulement moteur : 6 colonnes de foudre ciblées autour de l'adversaire, une toutes les 0,28 s, chacune pouvant toucher une fois.

## Glace

Contrôle : ralentit et rend le sol glissant, son blizzard peut geler. Dégâts modérés, plutôt lourde.

Vitesse 3/5 · Poids 4/5 · Puissance 3/5 · Saut 3/5 · Portée 4/5 — course 345 px/s, air 330 px/s, saut 810 px/s, double saut 750 px/s, poids d'éjection ×1,12, gravité ×1,05.

### Spéciaux — Glace

| Direction | Attaque | Type | Dégâts | Éjection | Angle | Démarrage / durée / récup. / recharge | Portée et vitesse | Effets |
|---|---|---|---:|---:|---:|---|---|---|
| Neutre | **Pic de glace** | Projectile | 8 % | 240 | 25° | 0,13 s / 0,08 s / 0,25 s / 0,75 s | vitesse 700 px/s ; rayon 13 px ; vie 0,85 s ; portée théorique ≈ 595 px ; gravité 350 px/s² | ralentissement : vitesse ×0,55 pendant 1,6 s |
| Avant | **Glissade gelée** | Dash | 9 % | 340 | 30° | 0,12 s / 0,38 s / 0,25 s / 1,4 s | vitesse 720 px/s ; distance ≈ 274 px (720 × 0,38 s) ; s'arrête sur l'impact | ralentissement : vitesse ×0,6 pendant 1,2 s |
| Haut | **Pilier de glace** | Pilier | 9 % | 360 | 70° | 0,14 s / 0,55 s / 0,25 s / 1,3 s | montée 760 px/s ; dérive horizontale max 240 px/s ; pilier 52×170 px | une seule fois par phase aérienne |
| Bas | **Sol gelé** | Piège au sol | 4 % | 160 | 45° | 0,2 s / 0,3 s / 0,25 s / 2,4 s | largeur 260 px ; piège actif 4 s ; friction indiquée ×0,18 | ralentissement : vitesse ×0,75 pendant 0,8 s ; au sol uniquement |

Précision moteur : le **Sol gelé** inflige ses 4 % (éjection 160 à 45°, ralentissement ×0,75 pendant 0,8 s) une seule fois, au premier contact au sol avec le piège ; ensuite il ralentit (vitesse ×0,75, renouvelé tant qu'on reste dessus) et rend le sol glissant (friction ×0,18) pendant 4 s. La **Glissade gelée** laisse derrière elle, tant qu'elle glisse au sol, des segments de traînée gelée de 96 px posés toutes les 0,07 s, actifs 1,6 s : sol glissant (friction ×0,18) et ralentissement ×0,6 renouvelé au contact, sans dégâts directs.

### Ultime — Glace

**Blizzard** — démarrage 0,45 s, durée 2,4 s, dégâts 3 %, éjection 560, angle 55°.
- Portée / forme : rayon 300 px ; hauteur 320 px.
- Effets : ralentissement : vitesse ×0,45 pendant 2,4 s ; gel 1,6 s dans les données, plafonné à 0,9 s par le moteur, uniquement si la cible est à 40 % ou plus, avec 3 s d'immunité ensuite ; tic toutes les 0,3 s ; éjection finale de 6 % avec l'éjection de l'ultime si la cible est encore dans la zone.
- Déroulement moteur : zone centrée sur le lanceur, sans aspiration (`pullForce: 0` respecté : ni attraction horizontale ni verticale, contrairement au Cyclone de l'Air) ; elle inflige 3 % par tic toutes les 0,3 s avec une éjection réduite à 90 à 70° pendant les tics, puis éjection finale si la cible est encore proche.

## Attaques communes à tous les éléments

Même bouton d'attaque légère pour tout le monde, la direction choisit le coup.
Au sol sans direction : combo jab en 3 coups en rappuyant pendant la fenêtre
d'enchaînement (fenêtre prolongée de 0,24 s après chaque coup ; le 3e coup a
0,12 s de recharge supplémentaire). Chaque jab avance d'un pas pour rester au
contact. Un coup reçu, un spécial ou une esquive casse le combo. Les entrées
sont bufferisées 0,12 s : un appui légèrement en avance n'est pas perdu.

| Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récupération | Zone de frappe (largeur×hauteur) | Pas en avant |
|---|---:|---:|---:|---|---|---:|
| Jab 1 (combo, neutre au sol) | 3 % | 170 | 28° | 0,06 s / 0,08 s / 0,15 s | 54×40 px | 205 px/s |
| Jab 2 (combo, neutre au sol) | 3 % | 190 | 30° | 0,06 s / 0,08 s / 0,16 s | 56×42 px | 230 px/s |
| Jab 3 (combo, neutre au sol) | 6 % | 360 | 40° | 0,1 s / 0,1 s / 0,32 s | 64×48 px | 300 px/s |
| Attaque avant (sol) | 9 % | 370 | 38° | 0,14 s / 0,11 s / 0,3 s | 66×48 px | 340 px/s |
| Attaque haut (sol) | 8 % | 350 | 78° | 0,11 s / 0,12 s / 0,28 s | 60×66 px | — |
| Attaque bas / balayage (sol) | 7 % | 330 | 55° | 0,12 s / 0,11 s / 0,28 s | 62×34 px | 150 px/s |
| Attaque aérienne avant | 6 % | 300 | 35° | 0,09 s / 0,12 s / 0,24 s | 58×46 px | 270 px/s |
| Attaque aérienne haut | 7 % | 330 | 80° | 0,1 s / 0,12 s / 0,26 s | 56×62 px | — |
| Attaque aérienne bas (plongeon) | 9 % | 390 | -62° | 0,13 s / 0,12 s / 0,34 s | 56×52 px | — |

Le combo complet au contact inflige 3 + 3 + 6 = 12 %, le troisième coup
éjectant nettement plus (360 contre 170/190). L'attaque aérienne bas envoie
vers le bas à −62° : c'est le coup pour empêcher une récupération.

## Annexe défense (commune à tous)

- **Bouclier** (au sol uniquement) : 60 points de vie, drain de 11 points/s
  quand il est maintenu, régénération de 14 points/s après 1 s sans blocage.
  Un coup bloqué coûte dégâts × 1,15 + 2 points de bouclier, repousse le
  défenseur et le bloque brièvement (0,12 s + 0,008 s par point de dégât).
  Bouclier brisé : étourdissement de 2,2 s.
- **Esquive** : 0,36 s au total, invulnérable entre 0,067 s et 0,25 s,
  recharge 0,75 s, impulsion de 560 px/s dans la direction visée.
  Une esquive aérienne par phase aérienne.
- **DI** : pendant l'éjection, l'axe horizontal incline la trajectoire de ±12°.

## Synthèse comparative

| Élément | Dégâts des 4 spéciaux (somme) | Plus grosse éjection spéciale | Recharges des spéciaux | Ultime |
|---|---:|---:|---|---|
| **Feu** | 42 % | 420 | 0,8 / 1,4 / 1,2 / 1,8 s | Pluie de météorites (12 %, éjection 520) |
| **Eau** | 27 % | 430 | 1,1 / 1,5 / 1,2 / 2 s | Tsunami (18 %, éjection 640) |
| **Terre** | 46 % | 500 | 1,1 / 1,6 / 1,3 / 2,2 s | Avalanche de rochers (16 %, éjection 600) |
| **Air** | 20 % | 330 | 0,55 / 1,35 / 1,1 / 1,6 s | Cyclone (4 %, éjection 620) |
| **Foudre** | 29 % | 410 | 0,7 / 1,2 / 1,4 / 1,9 s | Orage ciblé (9 %, éjection 480) |
| **Glace** | 30 % | 360 | 0,75 / 1,4 / 1,3 / 2,4 s | Blizzard (3 %, éjection 560) |

- **Feu** — le plus agressif : puissance 5/5, brûlure sur trois attaques,
  éjections précoces. Poids moyen (×1,0) et récupération moyenne : il doit
  finir ses stocks avant de se faire sortir.
- **Eau** — contrôle de l'espace : repousse et emporte plutôt qu'elle
  n'éjecte, dégâts directs modestes, bonne récupération (geyser 860 px/s).
  Dangereuse près des bords, moins en centre d'arène.
- **Terre** — tank : la plus lourde (×1,22, la plus difficile à éjecter),
  spéciaux les plus puissants au coup par coup, mais la plus lente
  (300 px/s), démarrages les plus longs et récupération la plus faible
  (640 px/s) : une fois dehors, elle revient difficilement.
- **Air** — mobilité maximale : sauts les plus hauts, récupération la plus
  haute (920 px/s), mais la plus légère (×0,88, éjectée tôt) et dégâts
  spéciaux les plus faibles ; elle gagne par les éjections et les retours,
  pas par les échanges.
- **Foudre** — la plus rapide (470 px/s) : démarrages les plus courts,
  dash traversant invulnérable et téléportation orientable, étourdissements
  de 0,30 à 0,40 s qui ouvrent des enchaînements. Légère (×0,9) et portée
  courte (2/5) : elle punit les erreurs mais
  encaisse mal les siennes.
- **Glace** — contrôle par les statuts : ralentissements sur trois
  spéciaux, sol glissant, blizzard qui gèle à partir de 40 %. Plutôt lourde
  (×1,12), dégâts modérés, recharges longues sur le bas (2,4 s).
