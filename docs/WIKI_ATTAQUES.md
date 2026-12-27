# Wiki des attaques — Stickman élémentaire

Référence de validation : chaque attaque, par élément et par input, avec
le mouvement visuel attendu. **Généré** par `node tools/gen-wiki.mjs`
depuis `src/elements.js` (chiffres), `docs/MOVESET_WEZ.md`
(description du mouvement, vérifiée 84/84) et `src/input.js` (entrées).
Ne pas éditer à la main : modifier la source puis régénérer.

Usage : toute refonte d'animation se juge contre ce wiki. Pour chaque
attaque, planche contact anticipation / frappe / impact / récupération,
silhouette pure, niveaux de gris, 50 %, puis validation ChatGPT par lot
(distinctivité au même input + correspondance au mouvement décrit ici)
avant intégration. Une attaque qui ne se reconnaît pas sans sa couleur,
ou dont la forme ne dit pas la direction, est refusée.

Règles communes : anticipation dans le startup existant (aucune latence
ajoutée), forme principale = hitbox, bord dessiné = bord dangereux,
projectile né à la main avec traînée opposée au déplacement, aucun
effet-image statique agrandi, aucune écriture superflue en combat.
Frame data, hitboxes et équilibrage inchangés par la refonte visuelle.

## Entrées

| Action | Clavier J1 | Clavier J2 | Manette |
|---|---|---|---|
| Bouger / viser | Q / D, Z haut, S bas | Flèches | Stick / croix |
| Saut / double saut | Z | ↑ | A / Croix |
| Attaque légère | F | Pavé num. 1 | X / Carré |
| Spécial | G | Pavé num. 2 | B / Rond |
| Attrapage | E | Pavé num. 5 | LB / L1 |
| Bouclier | H | Pavé num. 3 | Gâchettes LT/RT, L2/R2 |
| Esquive | R | Pavé num. 0 | RB / R1 |
| Ultime | T | Pavé num. . | Y / Triangle |
| Pause | Échap | — | Start / Options |

Direction + attaque ou spécial = coup différent. Spécial neutre
maintenu ≥ 0,35 s puis relâché = autre attaque (10e coup). Autres
attaques maintenues = charge façon Smash plafonnée (voir
`docs/ATTAQUES.md`).

## Grammaires visuelles par élément

| Élément | Identité | Forme et mouvement (jamais couleur seule) |
|---|---|---|
| **Feu** | agressivité et propulsion, brûlure | diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées |
| **Eau** | fluidité, déplacement de l'adversaire, mouillé | courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte |
| **Terre** | résistance, armure, contrôle du terrain | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde |
| **Air** | mobilité, contrôle des vecteurs, push | X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse |
| **Foudre** | vitesse, précision, marque et micro-stun | ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe |
| **Glace** | piégeage, surfaces gelées, slow et jauge de gel | ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit |

## Feu

Rushdown : course franche au sol, air en retrait, retombe vite ; propulsion par explosions, brûlure, éjections précoces, endlag punissable au whiff.

Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées.

| Input | Attaque | Mouvement attendu | Direction | Portée | Timing démarrage/actif/récup. | Dégâts / éjection | Effet distinctif |
|---|---|---|---|---|---|---|---|
| Légère neutre (sol)<br>J1 `F` · J2 `Pavé num. 1` · Manette X / Carré | **Enchaînement incandescent** | deux poings rapides puis petit impact explosif, démarre un combo. Enchaînement : 3 % + 3 % + 7 %, timings 0,06/0,07/0,16 · 0,05/0,07/0,17 · 0,09/0,09/0,38 s. Archétype : enchaînement 3 coups alternés, le 3e éjecte ; bras meneur lisible, pas de projectile. | avant, hauteur torse | 62 px devant ; boîte 54×40 px | voir enchaînement dans le mouvement | 3 % / 180 à 30° | propulsion avant 230 px/s |
| Légère avant (sol)<br>J1 `D + F` · J2 `→ + Pavé num. 1` · Manette stick avant + X / Carré | **Poing de fournaise** | poing direct + petite propulsion avant, repousse horizontalement. Archétype : coup unique engagé vers l'avant, transfert de poids visible, forme = portée réelle. | avant horizontal | 64 px devant ; boîte 56×48 px | 0,11 / 0,1 / 0,36 s | 10 % / 390 à 34° | brûlure 1 %/s 1 s ; propulsion avant 360 px/s |
| Légère haut (sol)<br>J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré | **Uppercut embrasé** | uppercut + arc de flamme, lance en l'air. Archétype : arc ou colonne au-dessus de la tête, l'adversaire part en l'air. | vertical haut | 146 px de haut ; boîte 52×62 px | 0,09 / 0,11 / 0,34 s | 9 % / 370 à 72° | brûlure 1 %/s 0,8 s |
| Légère bas (sol)<br>J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré | **Balayage de braises** | balayage au sol, mince traînée de feu devant, touche au ras du sol. Archétype : frappe basse qui voyage ou balaie au sol, jamais à hauteur torse. | bas, ras du sol, vers l'avant | 60 px devant ; boîte 54×34 px | 0,1 / 0,1 / 0,34 s | 8 % / 350 à 42° | brûlure 1 %/s 0,8 s ; propulsion avant 170 px/s ; objet créé/posé |
| Aérienne avant<br>J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air | **Genou comète** | genou avant + courte accélération, poursuite. Archétype : membre meneur tendu devant, corps incliné dans le sens du coup. | avant en l'air | 64 px devant ; boîte 56×46 px | 0,07 / 0,11 / 0,3 s | 7 % / 330 à 32° | brûlure 1 %/s 0,8 s ; propulsion avant 330 px/s |
| Aérienne arrière<br>J1 `F en l'air, dos à la cible` · J2 `Pavé num. 1 en l'air, dos à la cible` · Manette X / Carré en l'air, dos à la cible | **Talonnade rétropropulsée** | talon arrière, explosion repousse l'ennemi et propulse le personnage vers l'avant. Archétype : coup porté derrière sans se retourner, couvre la poursuite. | derrière en l'air | 64 px derrière ; boîte 56×46 px | 0,09 / 0,1 / 0,34 s | 9 % / 385 à 36° | brûlure 1,5 %/s 1 s ; recul propre 390 px/s |
| Aérienne haut<br>J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air | **Croissant de braises** | deux mouvements circulaires des bras, arc de feu au-dessus. Archétype : multi-hit au-dessus de la tête, juggle, forme ouverte vers le haut. | vertical haut en l'air | 150 px de haut ; boîte 68×64 px | 0,08 / 0,22 / 0,32 s | 4,5×2 = 9 % / 185 à 74° | 2 coups ; brûlure 1 %/s 0,8 s |
| Aérienne bas<br>J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air | **Plongeon météore** | plonge ; rebondit une fois sur un adversaire touché, petite explosion au sol. Archétype : descente rapide corps pointé bas, impact au sol ou sur la cible, météorite. | plongeon vertical bas | 12 px sous les pieds ; boîte 54×52 px | 0,11 / 0,14 / 0,4 s | 10 % / 410 à -58° | brûlure 1 %/s 1 s ; plongeon 780 px/s ; rebond au contact 640 px/s ; objet créé/posé |
| Attrapage (hors moveset)<br>J1 `E` · J2 `Pavé num. 5` · Manette LB / L1 | **Saisie brûlante** | Saisie au contact puis projection ; hors des 14 coups du moveset. Archétype : main qui saisit puis projette, traverse bouclier et armure, whiff punissable. | avant, contact | portée 54 px | 0,22 / 0,1 / 0,48 s | 6 % / 440 à 42° | brûlure 1,5 %/s 1 s |
| Spécial neutre<br>J1 `G` · J2 `Pavé num. 2` · Manette B / Rond | **Boule ardente** | projectile rapide, explose au contact, courte brûlure. Archétype : projectile ou objet signature né à la main, direction portée par la forme, traînée = vitesse. | avant | vitesse 740 px/s ; rayon 15 px ; vie 0,8 s | 0,12 / 0,1 / 0,25 s, recharge partagée 0,8 s | 9 % / 285 à 28° | brûlure 2 %/s 1,2 s |
| Spécial neutre chargé<br>J1 `G maintenu` · J2 `Pavé num. 2 maintenu` · Manette B / Rond maintenu | **Souffle du dragon** | cône de flammes maintenu, portée croissante avec la charge, peu mobile pendant. Archétype : autre attaque, pas la même en plus gros : fonction différente, charge = télégraphe. | avant (maintien ≥ 0,35 s puis relâche) | portée 165→315 px selon charge | 0,08 / 0,45 / 0,42 s, recharge partagée 1,6 s | 1,8 % / 95 à 22° | brûlure 2 %/s 1,4 s ; enraciné |
| Spécial avant<br>J1 `D + G` · J2 `→ + Pavé num. 2` · Manette stick avant + B / Rond | **Bélier pyrotechnique** | propulsion horizontale très rapide terminée par explosion, approche ou fin de combo. Archétype : le corps voyage avec l'effet, trajectoire lisible de bout en bout. | avant, déplacement | vitesse 920 px/s ; distance 305 px | 0,1 / 0,34 / 0,38 s, recharge partagée 1,5 s | 12 % / 430 à 32° | brûlure 2 %/s 1,2 s ; explosion finale 8 % rayon 90 px |
| Spécial haut (récupération)<br>J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond | **Réacteur inversé** | explosion vers le bas, propulsion haut ou diagonale choisie, souffle brûle en dessous. Archétype : récupération différenciée : impulsion, attache, construction, rebond, téléportation ou rupture. | haut ou diagonale choisie à l'axe | rayon 84 px | 0,1 / 0,5 / 0,3 s, recharge partagée 1,2 s | 9 % / 385 à 18° | brûlure 2 %/s 1,2 s |
| Spécial bas<br>J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond | **Mèche incendiaire** | braise fixée au sol ou mur, explose après délai ; une attaque de feu la déclenche immédiatement. Archétype : objet, piège ou surface posée au sol, bord dessiné = zone réelle, durée lisible. | sol, posé ou zone | — | 0,14 / 0,25 / 0,32 s, recharge partagée 2,2 s | 13 % / 455 à 48° | brûlure 2 %/s 1,5 s ; au sol uniquement ; objet créé/posé |
| Ultime (jauge pleine)<br>J1 `T` · J2 `Pavé num. .` · Manette Y / Triangle | **Phénix** | comète de feu traversant une partie de l'arène, explosion en éventail finale. Archétype : mise en scène : gel ou télégraphe, climax court, conséquence sur le terrain ; pas un effet normal agrandi. | arène entière ou direction choisie | vitesse 1020 px/s ; rayon 56 px ; trajet borné 580 px | 0,38 / 1,15 / 0,25 s | 12 % / 430 à 38° | brûlure 2 %/s 1,8 s |

## Eau

Fluidité et déplacement de l'adversaire : fouet qui attire, courants qui entraînent, surf qui emporte, lasso pendulaire, flaque qui inverse les frictions. Dégâts moyens, angles de déplacement, mouillé partout.

Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte.

| Input | Attaque | Mouvement attendu | Direction | Portée | Timing démarrage/actif/récup. | Dégâts / éjection | Effet distinctif |
|---|---|---|---|---|---|---|---|
| Légère neutre (sol)<br>J1 `F` · J2 `Pavé num. 1` · Manette X / Carré | **Paumes fluides** | deux paumes rapides, la seconde déplace légèrement. Enchaînement : 2,5 % + 3 % + 5,5 %, timings 0,06/0,08/0,15 · 0,06/0,08/0,16 · 0,1/0,1/0,3 s. Archétype : enchaînement 3 coups alternés, le 3e éjecte ; bras meneur lisible, pas de projectile. | avant, hauteur torse | 70 px devant ; boîte 62×40 px | voir enchaînement dans le mouvement | 2,5 % / 150 à 18° | push +30 ; propulsion avant 200 px/s |
| Légère avant (sol)<br>J1 `D + F` · J2 `→ + Pavé num. 1` · Manette stick avant + X / Carré | **Fouet liquide** | ruban d'eau devant, attire légèrement l'ennemi. Archétype : coup unique engagé vers l'avant, transfert de poids visible, forme = portée réelle. | avant horizontal | 112 px devant ; boîte 104×46 px | 0,14 / 0,12 / 0,32 s | 7 % / 355 à 27° | attire 360 px/s ; mouillé 2,2 s |
| Légère haut (sol)<br>J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré | **Boucle ascendante** | ruban en boucle au-dessus de la tête, soulève. Archétype : arc ou colonne au-dessus de la tête, l'adversaire part en l'air. | vertical haut | 152 px de haut ; boîte 68×68 px | 0,11 / 0,13 / 0,27 s | 7,5 % / 330 à 74° | push +30 ; mouillé 1,6 s |
| Légère bas (sol)<br>J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré | **Contre-courant** | vague basse au sol, entraîne horizontalement. Archétype : frappe basse qui voyage ou balaie au sol, jamais à hauteur torse. | bas, ras du sol, vers l'avant | 58 px devant ; boîte 52×32 px | 0,13 / 0,11 / 0,3 s | 4 % / 220 à 14° | push +140 ; mouillé 1,6 s ; propulsion avant 150 px/s ; objet créé/posé |
| Aérienne avant<br>J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air | **Lame de marée** | grande lame d'eau courbe devant, interception. Archétype : membre meneur tendu devant, corps incliné dans le sens du coup. | avant en l'air | 84 px devant ; boîte 76×58 px | 0,09 / 0,13 / 0,28 s | 7,5 % / 340 à 24° | push +155 ; mouillé 1,8 s ; propulsion avant 240 px/s |
| Aérienne arrière<br>J1 `F en l'air, dos à la cible` · J2 `Pavé num. 1 en l'air, dos à la cible` · Manette X / Carré en l'air, dos à la cible | **Reflux** | décharge derrière, repousse, recul de repositionnement. Archétype : coup porté derrière sans se retourner, couvre la poursuite. | derrière en l'air | 70 px derrière ; boîte 62×52 px | 0,09 / 0,11 / 0,3 s | 7 % / 350 à 30° | push +175 ; mouillé 1,8 s ; recul propre 300 px/s |
| Aérienne haut<br>J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air | **Éventail de gouttes** | plusieurs jets vers le haut, anti-approche aérienne. Archétype : multi-hit au-dessus de la tête, juggle, forme ouverte vers le haut. | vertical haut en l'air | 160 px de haut ; boîte 108×74 px | 0,09 / 0,26 / 0,26 s | 2,4×3 = 7,2 % / 170 à 76° | 3 coups ; push +20 ; mouillé 1,4 s |
| Aérienne bas<br>J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air | **Marteau liquide** | masse d'eau compacte vers le bas, éclate latéralement à l'impact. Archétype : descente rapide corps pointé bas, impact au sol ou sur la cible, météorite. | plongeon vertical bas | 12 px sous les pieds ; boîte 58×54 px | 0,12 / 0,14 / 0,38 s | 9 % / 400 à -52° | push +60 ; mouillé 2 s ; plongeon 720 px/s ; objet créé/posé |
| Attrapage (hors moveset)<br>J1 `E` · J2 `Pavé num. 5` · Manette LB / L1 | **Saisie de courant** | Saisie au contact puis projection ; hors des 14 coups du moveset. Archétype : main qui saisit puis projette, traverse bouclier et armure, whiff punissable. | avant, contact | portée 62 px | 0,22 / 0,1 / 0,46 s | 5 % / 410 à 28° | push +175 ; mouillé 2 s |
| Spécial neutre<br>J1 `G` · J2 `Pavé num. 2` · Manette B / Rond | **Goutte lourde** | projectile sphérique trajectoire légèrement courbe, cible mouillée brièvement. Archétype : projectile ou objet signature né à la main, direction portée par la forme, traînée = vitesse. | avant | vitesse 570 px/s ; rayon 20 px ; vie 1,15 s | 0,14 / 0,1 / 0,25 s, recharge partagée 0,95 s | 8 % / 305 à 24° | push +95 ; mouillé 3 s |
| Spécial neutre chargé<br>J1 `G maintenu` · J2 `Pavé num. 2 maintenu` · Manette B / Rond maintenu | **Trombe spiralée** | sphère de courant attirant les proches, expulsion au relâchement. Archétype : autre attaque, pas la même en plus gros : fonction différente, charge = télégraphe. | avant (maintien ≥ 0,35 s puis relâche) | — | 0,1 / 0,35 / 0,4 s, recharge partagée 1,8 s | 10 % / 440 à 48° | mouillé 2,5 s ; objet créé/posé |
| Spécial avant<br>J1 `D + G` · J2 `→ + Pavé num. 2` · Manette stick avant + B / Rond | **Surf** | vague glissante horizontale, trajectoire ondulante, adversaire emporté brièvement. Archétype : le corps voyage avec l'effet, trajectoire lisible de bout en bout. | avant, déplacement | vitesse 790 px/s ; distance 350 px | 0,12 / 0,46 / 0,36 s, recharge partagée 1,5 s | 8,5 % / 320 à 16° | push +285 ; mouillé 2 s ; emporte au contact |
| Spécial haut (récupération)<br>J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond | **Lasso de courant** | fouet liquide ; accroche un bord de plateforme = balancement, touche un adversaire = projection vers lui. Archétype : récupération différenciée : impulsion, attache, construction, rebond, téléportation ou rupture. | haut ou diagonale choisie à l'axe | — | 0,09 / 0,4 / 0,28 s, recharge partagée 0,65 s | 0 % / 0 à 45° | — |
| Spécial bas<br>J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond | **Marelle liquide** | flaque étendue modifiant les déplacements ; adversaires glissent, le personnage accélère/change de direction. Archétype : objet, piège ou surface posée au sol, bord dessiné = zone réelle, durée lisible. | sol, posé ou zone | — | 0,16 / 0,3 / 0,34 s, recharge partagée 2,4 s | 0 % / 0 à 30° | au sol uniquement ; surface créée |
| Ultime (jauge pleine)<br>J1 `T` · J2 `Pavé num. .` · Manette Y / Triangle | **Raz-de-marée** | énorme vague traversant l'arène, direction choisie avant, adversaires emportés puis projetés. Archétype : mise en scène : gel ou télégraphe, climax court, conséquence sur le terrain ; pas un effet normal agrandi. | arène entière ou direction choisie | vitesse 480 px/s ; taille 170×300 px ; vie 1,9 s | 0,45 / 1,9 / 0,25 s | 11 % / 335 à 18° | push +75 ; mouillé 3 s ; projection finale |

## Terre

Résistance et contrôle du terrain : armure sur les coups clés, rochers, failles, piège, plaques. Lent, startup longs, gros dégâts, difficile à interrompre ; récupération géométrique par catapulte, direction verrouillée.

Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde.

| Input | Attaque | Mouvement attendu | Direction | Portée | Timing démarrage/actif/récup. | Dégâts / éjection | Effet distinctif |
|---|---|---|---|---|---|---|---|
| Légère neutre (sol)<br>J1 `F` · J2 `Pavé num. 1` · Manette X / Carré | **Poings de granit** | deux coups lourds courts, avant-bras de pierre. Enchaînement : 4 % + 4,5 % + 8,5 %, timings 0,06/0,08/0,2 · 0,1/0,08/0,22 · 0,15/0,11/0,44 s. Archétype : enchaînement 3 coups alternés, le 3e éjecte ; bras meneur lisible, pas de projectile. | avant, hauteur torse | 66 px devant ; boîte 58×42 px | voir enchaînement dans le mouvement | 4 % / 205 à 34° | propulsion avant 150 px/s |
| Légère avant (sol)<br>J1 `D + F` · J2 `→ + Pavé num. 1` · Manette stick avant + X / Carré | **Épaule de schiste** | charge courte, plaque de pierre devant le corps, forte poussée horizontale. Archétype : coup unique engagé vers l'avant, transfert de poids visible, forme = portée réelle. | avant horizontal | 68 px devant ; boîte 60×62 px | 0,19 / 0,12 / 0,4 s | 12 % / 395 à 40° | armure 6 ; propulsion avant 330 px/s |
| Légère haut (sol)<br>J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré | **Éclats ascendants** | fragments de roche en éventail vers le haut, pas de colonne. Archétype : arc ou colonne au-dessus de la tête, l'adversaire part en l'air. | vertical haut | 156 px de haut ; boîte 92×72 px | 0,15 / 0,24 / 0,38 s | 5×2 = 10 % / 210 à 76° | 2 coups ; armure 4 |
| Légère bas (sol)<br>J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré | **Faille sismique** | frappe le sol, fissure progressant devant, interruption brève. Archétype : frappe basse qui voyage ou balaie au sol, jamais à hauteur torse. | bas, ras du sol, vers l'avant | 68 px devant ; boîte 62×36 px | 0,16 / 0,11 / 0,38 s | 5 % / 270 à 56° | armure 6 ; propulsion avant 110 px/s ; objet créé/posé |
| Aérienne avant<br>J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air | **Marteau de roc** | masse de roche vers l'avant, forte poussée, lent. Archétype : membre meneur tendu devant, corps incliné dans le sens du coup. | avant en l'air | 72 px devant ; boîte 64×54 px | 0,16 / 0,12 / 0,38 s | 9,5 % / 400 à 32° | propulsion avant 170 px/s |
| Aérienne arrière<br>J1 `F en l'air, dos à la cible` · J2 `Pavé num. 1 en l'air, dos à la cible` · Manette X / Carré en l'air, dos à la cible | **Coude de pierre** | rotation, coude renforcé, couvre l'arrière. Archétype : coup porté derrière sans se retourner, couvre la poursuite. | derrière en l'air | 66 px derrière ; boîte 58×50 px | 0,14 / 0,11 / 0,36 s | 9 % / 390 à 38° | armure 4 |
| Aérienne haut<br>J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air | **Gravats orbitaux** | fragments tournant au-dessus de la tête. Archétype : multi-hit au-dessus de la tête, juggle, forme ouverte vers le haut. | vertical haut en l'air | 158 px de haut ; boîte 96×72 px | 0,13 / 0,32 / 0,36 s | 3×3 = 9 % / 160 à 80° | 3 coups ; armure 3 |
| Aérienne bas<br>J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air | **Chute de météorite** | plonge lourdement, petit cratère ralentissant les déplacements au sol. Archétype : descente rapide corps pointé bas, impact au sol ou sur la cible, météorite. | plongeon vertical bas | 12 px sous les pieds ; boîte 60×56 px | 0,16 / 0,14 / 0,46 s | 10 % / 425 à -58° | plongeon 880 px/s ; objet créé/posé ; surface créée |
| Attrapage (hors moveset)<br>J1 `E` · J2 `Pavé num. 5` · Manette LB / L1 | **Saisie de roc** | Saisie au contact puis projection ; hors des 14 coups du moveset. Archétype : main qui saisit puis projette, traverse bouclier et armure, whiff punissable. | avant, contact | portée 64 px | 0,22 / 0,1 / 0,55 s | 8 % / 460 à 48° | armure 6 |
| Spécial neutre<br>J1 `G` · J2 `Pavé num. 2` · Manette B / Rond | **Rocher lancé** | bloc arraché projeté ; au sol sans toucher, devient petite marche temporaire. Archétype : projectile ou objet signature né à la main, direction portée par la forme, traînée = vitesse. | avant | vitesse 600 px/s ; rayon 25 px ; vie 1,5 s | 0,22 / 0,1 / 0,36 s, recharge partagée 1,15 s | 12 % / 395 à 38° | objet créé/posé |
| Spécial neutre chargé<br>J1 `G maintenu` · J2 `Pavé num. 2 maintenu` · Manette B / Rond maintenu | **Fortification** | enraciné, pierre compactée, résiste au recul pendant la charge, onde de choc courte au relâchement. Archétype : autre attaque, pas la même en plus gros : fonction différente, charge = télégraphe. | avant (maintien ≥ 0,35 s puis relâche) | — | 0,12 / 0,38 / 0,46 s, recharge partagée 1,9 s | 11 % / 470 à 52° | armure 10 ; enraciné ; objet créé/posé |
| Spécial avant<br>J1 `D + G` · J2 `→ + Pavé num. 2` · Manette stick avant + B / Rond | **Rouleau de granit** | boule roulante rapide, difficile à repousser, pas de changement brusque de direction. Archétype : le corps voyage avec l'effet, trajectoire lisible de bout en bout. | avant, déplacement | vitesse 830 px/s ; distance 340 px | 0,17 / 0,42 / 0,42 s, recharge partagée 1,6 s | 13 % / 460 à 34° | armure 8 |
| Spécial haut (récupération)<br>J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond | **Catapulte tectonique** | plaque triangulaire sous les pieds, propulsion diagonale choisie, plaque reste brièvement. Archétype : récupération différenciée : impulsion, attache, construction, rebond, téléportation ou rupture. | haut ou diagonale choisie à l'axe | rayon 62 px | 0,18 / 0,4 / 0,4 s, recharge partagée 1,35 s | 7 % / 360 à 62° | armure 5 ; diagonale choisie à l'axe ; objet créé/posé |
| Spécial bas<br>J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond | **Piège de faille** | fissure discrète au sol ; un adversaire qui la traverse est projeté par deux blocs. Archétype : objet, piège ou surface posée au sol, bord dessiné = zone réelle, durée lisible. | sol, posé ou zone | — | 0,24 / 0,3 / 0,38 s, recharge partagée 2,3 s | 11 % / 455 à 72° | au sol uniquement ; objet créé/posé |
| Ultime (jauge pleine)<br>J1 `T` · J2 `Pavé num. .` · Manette Y / Triangle | **Rupture tectonique** | sol fracturé, plaques soulevées projetant en hauteur, puis retombent. Archétype : mise en scène : gel ou télégraphe, climax court, conséquence sur le terrain ; pas un effet normal agrandi. | arène entière ou direction choisie | 5 plaques espacées de 140 px | 0,5 / 1,7 / 0,25 s | 18 % / 545 à 84° | — |

## Air

Mobilité et contrôle des vecteurs : rafales qui dévient, aspirations, courants porteurs annulables, rebond sur bulle, déviation de projectiles. Évite le frontal : dégâts faibles-moyens, angles hauts, multi-hits, juggle, kill tardif ; plus léger, éjecté le plus tôt.

Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse.

| Input | Attaque | Mouvement attendu | Direction | Portée | Timing démarrage/actif/récup. | Dégâts / éjection | Effet distinctif |
|---|---|---|---|---|---|---|---|
| Légère neutre (sol)<br>J1 `F` · J2 `Pavé num. 1` · Manette X / Carré | **Paume de pression** | paume rapide, pousse légèrement, peu de recul. Enchaînement : 2 % + 2 % + 4 %, timings 0,06/0,08/0,13 · 0,05/0,08/0,14 · 0,08/0,09/0,26 s. Archétype : enchaînement 3 coups alternés, le 3e éjecte ; bras meneur lisible, pas de projectile. | avant, hauteur torse | 70 px devant ; boîte 62×40 px | voir enchaînement dans le mouvement | 2 % / 150 à 38° | push +55 ; propulsion avant 220 px/s |
| Légère avant (sol)<br>J1 `D + F` · J2 `→ + Pavé num. 1` · Manette stick avant + X / Carré | **Rafale concentrée** | onde de pression horizontale étroite rapide. Archétype : coup unique engagé vers l'avant, transfert de poids visible, forme = portée réelle. | avant horizontal | 104 px devant ; boîte 96×24 px | 0,08 / 0,24 / 0,26 s | 2,2×3 = 6,6 % / 145 à 44° | 3 coups ; push +40 ; propulsion avant 300 px/s |
| Légère haut (sol)<br>J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré | **Spirale ascendante** | rotation bras/épaule, petit tourbillon au-dessus. Archétype : arc ou colonne au-dessus de la tête, l'adversaire part en l'air. | vertical haut | 152 px de haut ; boîte 64×68 px | 0,08 / 0,26 / 0,24 s | 2×3 = 6 % / 135 à 80° | 3 coups ; push +25 |
| Légère bas (sol)<br>J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré | **Talon dépressurisé** | frappe vers le sol, poche de vide déstabilisante. Archétype : frappe basse qui voyage ou balaie au sol, jamais à hauteur torse. | bas, ras du sol, vers l'avant | 64 px devant ; boîte 58×34 px | 0,09 / 0,1 / 0,27 s | 3 % / 185 à 52° | push +40 ; propulsion avant 150 px/s ; objet créé/posé |
| Aérienne avant<br>J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air | **Lame de vent** | arc de pression tranchant avançant légèrement. Archétype : membre meneur tendu devant, corps incliné dans le sens du coup. | avant en l'air | 74 px devant ; boîte 66×50 px | 0,07 / 0,11 / 0,25 s | 5,5 % / 320 à 44° | push +120 ; propulsion avant 260 px/s ; objet créé/posé |
| Aérienne arrière<br>J1 `F en l'air, dos à la cible` · J2 `Pavé num. 1 en l'air, dos à la cible` · Manette X / Carré en l'air, dos à la cible | **Vent contraire** | pivot, rafale derrière, décalage propre vers l'avant. Archétype : coup porté derrière sans se retourner, couvre la poursuite. | derrière en l'air | 72 px derrière ; boîte 64×52 px | 0,08 / 0,11 / 0,27 s | 6 % / 335 à 42° | push +140 ; propulsion avant 195 px/s ; recul propre 340 px/s |
| Aérienne haut<br>J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air | **Rotor aérien** | mouvement circulaire au-dessus, plusieurs petites frappes. Archétype : multi-hit au-dessus de la tête, juggle, forme ouverte vers le haut. | vertical haut en l'air | 160 px de haut ; boîte 80×84 px | 0,07 / 0,34 / 0,22 s | 1,6×4 = 6,4 % / 125 à 82° | 4 coups ; push +15 |
| Aérienne bas<br>J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air | **Plongeon sous vide** | descente rapide, air comprimé à l'impact repoussant alentour. Archétype : descente rapide corps pointé bas, impact au sol ou sur la cible, météorite. | plongeon vertical bas | 12 px sous les pieds ; boîte 56×52 px | 0,1 / 0,14 / 0,36 s | 7,5 % / 390 à -55° | push +55 ; plongeon 820 px/s ; objet créé/posé |
| Attrapage (hors moveset)<br>J1 `E` · J2 `Pavé num. 5` · Manette LB / L1 | **Saisie de brise** | Saisie au contact puis projection ; hors des 14 coups du moveset. Archétype : main qui saisit puis projette, traverse bouclier et armure, whiff punissable. | avant, contact | portée 58 px | 0,22 / 0,1 / 0,44 s | 4,5 % / 400 à 62° | push +80 |
| Spécial neutre<br>J1 `G` · J2 `Pavé num. 2` · Manette B / Rond | **Bulle de pression** | sphère d'air comprimé flottant brièvement, éclate en aspirant légèrement les proches. Archétype : projectile ou objet signature né à la main, direction portée par la forme, traînée = vitesse. | avant | — | 0,12 / 0,28 / 0,3 s, recharge partagée 1 s | 7 % / 390 à 46° | objet créé/posé |
| Spécial neutre chargé<br>J1 `G maintenu` · J2 `Pavé num. 2 maintenu` · Manette B / Rond maintenu | **Cyclone aspirant** | tourbillon stationnaire chargé, attire au centre puis expulse dans la direction choisie. Archétype : autre attaque, pas la même en plus gros : fonction différente, charge = télégraphe. | avant (maintien ≥ 0,35 s puis relâche) | — | 0,1 / 0,38 / 0,42 s, recharge partagée 1,8 s | 10 % / 455 à 48° | objet créé/posé |
| Spécial avant<br>J1 `D + G` · J2 `→ + Pavé num. 2` · Manette stick avant + B / Rond | **Courant porteur** | courant horizontal d'accélération/glissade, interruption tôt possible pour changer de trajectoire. Archétype : le corps voyage avec l'effet, trajectoire lisible de bout en bout. | avant, déplacement | vitesse 860 px/s ; distance 365 px | 0,09 / 0,42 / 0,34 s, recharge partagée 1,35 s | 7 % / 320 à 38° | push +180 ; emporte au contact ; annulable en cours |
| Spécial haut (récupération)<br>J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond | **Sphère rebondissante** | bulle d'air sous les pieds, rebond diagonale choisie, bulle éclate ensuite. Archétype : récupération différenciée : impulsion, attache, construction, rebond, téléportation ou rupture. | haut ou diagonale choisie à l'axe | — | 0,08 / 0,42 / 0,3 s, recharge partagée 1,25 s | 0 % / 0 à 90° | diagonale choisie à l'axe ; objet créé/posé |
| Spécial bas<br>J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond | **Déviation circulaire** | dévie les projectiles, repousse un attaquant au contact, fenêtre courte, timing précis. Archétype : objet, piège ou surface posée au sol, bord dessiné = zone réelle, durée lisible. | sol, posé ou zone | — | 0,07 / 0,18 / 0,42 s, recharge partagée 1,1 s | 3 % / 360 à 48° | dévie les projectiles |
| Ultime (jauge pleine)<br>J1 `T` · J2 `Pavé num. .` · Manette Y / Triangle | **Ouragan** | cyclone mobile soulevant et transportant latéralement, orientable légèrement. Archétype : mise en scène : gel ou télégraphe, climax court, conséquence sur le terrain ; pas un effet normal agrandi. | arène entière ou direction choisie | vitesse 205 px/s ; rayon 180 px | 0,42 / 2 / 0,25 s | 1,8 % / 95 à 52° | projection finale |

## Foudre

Vitesse et précision : impulsions, marques électriques, arcs conducteurs et relais par balise. Dangereux quand ses trajectoires sont préparées ; fragile, portée courte, startups les plus courts, micro-stun plafonné, kill par setup.

Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe.

| Input | Attaque | Mouvement attendu | Direction | Portée | Timing démarrage/actif/récup. | Dégâts / éjection | Effet distinctif |
|---|---|---|---|---|---|---|---|
| Légère neutre (sol)<br>J1 `F` · J2 `Pavé num. 1` · Manette X / Carré | **Piqûre statique** | petites décharges très rapides, la dernière pose une marque électrique. Enchaînement : 2,2 % + 2,2 % + 4,6 %, timings 0,06/0,06/0,1 · 0,04/0,06/0,11 · 0,06/0,08/0,22 s. Archétype : enchaînement 3 coups alternés, le 3e éjecte ; bras meneur lisible, pas de projectile. | avant, hauteur torse | 56 px devant ; boîte 48×38 px | voir enchaînement dans le mouvement | 2,2 % / 150 à 28° | propulsion avant 280 px/s |
| Légère avant (sol)<br>J1 `D + F` · J2 `→ + Pavé num. 1` · Manette stick avant + X / Carré | **Frappe d'arc** | coup de pied rectiligne, décharge devant. Archétype : coup unique engagé vers l'avant, transfert de poids visible, forme = portée réelle. | avant horizontal | 76 px devant ; boîte 68×30 px | 0,07 / 0,08 / 0,2 s | 7 % / 375 à 34° | stun 0,13 s ; propulsion avant 380 px/s |
| Légère haut (sol)<br>J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré | **Crochet Tesla** | crochet ascendant, arc touchant légèrement les côtés. Archétype : arc ou colonne au-dessus de la tête, l'adversaire part en l'air. | vertical haut | 146 px de haut ; boîte 68×62 px | 0,06 / 0,1 / 0,18 s | 6,5 % / 350 à 76° | stun 0,12 s |
| Légère bas (sol)<br>J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré | **Balayage conducteur** | frappe basse, courte décharge au sol. Archétype : frappe basse qui voyage ou balaie au sol, jamais à hauteur torse. | bas, ras du sol, vers l'avant | 70 px devant ; boîte 64×30 px | 0,07 / 0,09 / 0,18 s | 5,5 % / 300 à 48° | stun 0,12 s ; propulsion avant 200 px/s ; objet créé/posé |
| Aérienne avant<br>J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air | **Lance d'éclair** | bras tendu, courte accélération rectiligne. Archétype : membre meneur tendu devant, corps incliné dans le sens du coup. | avant en l'air | 66 px devant ; boîte 58×36 px | 0,05 / 0,09 / 0,16 s | 6 % / 330 à 36° | stun 0,12 s ; propulsion avant 430 px/s |
| Aérienne arrière<br>J1 `F en l'air, dos à la cible` · J2 `Pavé num. 1 en l'air, dos à la cible` · Manette X / Carré en l'air, dos à la cible | **Retour d'arc** | rotation rapide, décharge arrière anti-poursuite. Archétype : coup porté derrière sans se retourner, couvre la poursuite. | derrière en l'air | 62 px derrière ; boîte 54×44 px | 0,06 / 0,09 / 0,2 s | 6,5 % / 350 à 40° | stun 0,14 s ; propulsion avant 300 px/s |
| Aérienne haut<br>J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air | **Fourche électrique** | éclair divisé en branches au-dessus. Archétype : multi-hit au-dessus de la tête, juggle, forme ouverte vers le haut. | vertical haut en l'air | 154 px de haut ; boîte 84×68 px | 0,06 / 0,24 / 0,18 s | 2×3 = 6 % / 150 à 80° | 3 coups ; stun 0,08 s ; marque 2,5 s |
| Aérienne bas<br>J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air | **Plongeon électrique** | plonge, ligne électrique éphémère derrière. Archétype : descente rapide corps pointé bas, impact au sol ou sur la cible, météorite. | plongeon vertical bas | 10 px sous les pieds ; boîte 52×50 px | 0,08 / 0,11 / 0,28 s | 7,5 % / 385 à -58° | stun 0,14 s ; plongeon 840 px/s ; objet créé/posé |
| Attrapage (hors moveset)<br>J1 `E` · J2 `Pavé num. 5` · Manette LB / L1 | **Saisie éclair** | Saisie au contact puis projection ; hors des 14 coups du moveset. Archétype : main qui saisit puis projette, traverse bouclier et armure, whiff punissable. | avant, contact | portée 46 px | 0,22 / 0,1 / 0,4 s | 5 % / 410 à 42° | stun 0,16 s ; marque 2,5 s |
| Spécial neutre<br>J1 `G` · J2 `Pavé num. 2` · Manette B / Rond | **Étincelle traqueuse** | sphère poursuivant légèrement, applique une marque. Archétype : projectile ou objet signature né à la main, direction portée par la forme, traînée = vitesse. | avant | vitesse 640 px/s ; rayon 13 px ; vie 0,95 s | 0,09 / 0,08 / 0,26 s, recharge partagée 0,95 s | 5,5 % / 240 à 35° | stun 0,14 s ; marque 4 s ; poursuite limitée |
| Spécial neutre chargé<br>J1 `G maintenu` · J2 `Pavé num. 2 maintenu` · Manette B / Rond maintenu | **Surcharge** | décharge vers les adversaires marqués ou les balises présentes. Archétype : autre attaque, pas la même en plus gros : fonction différente, charge = télégraphe. | avant (maintien ≥ 0,35 s puis relâche) | — | 0,16 / 0,22 / 0,4 s, recharge partagée 1,7 s | 9 % / 360 à 42° | stun 0,22 s ; stun max 0,35 s |
| Spécial avant<br>J1 `D + G` · J2 `→ + Pavé num. 2` · Manette stick avant + B / Rond | **Double impulsion** | dash rectiligne puis deuxième direction choisie dans une courte fenêtre, chaque impulsion touche une fois. Archétype : le corps voyage avec l'effet, trajectoire lisible de bout en bout. | avant, déplacement | vitesse 980 px/s ; distance 175 px ; 2e impulsion 175 px | 0,07 / 0,16 / 0,34 s, recharge partagée 1,35 s | 6 % / 340 à 38° | stun 0,14 s |
| Spécial haut (récupération)<br>J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond | **Arc de retour** | disparition brève, réapparition au bout d'un trajet électrique choisi, correction légère une fois. Archétype : récupération différenciée : impulsion, attache, construction, rebond, téléportation ou rupture. | haut ou diagonale choisie à l'axe | distance 550 px | 0,09 / 0,14 / 0,4 s, recharge partagée 1,55 s | 0 % / 0 à 90° | direction choisie, correction unique |
| Spécial bas<br>J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond | **Paratonnerre** | balise conductrice plantée ; les attaques électriques créent une ligne de décharge personnage-balise. Archétype : objet, piège ou surface posée au sol, bord dessiné = zone réelle, durée lisible. | sol, posé ou zone | — | 0,14 / 0,24 / 0,32 s, recharge partagée 2 s | 0 % / 0 à 45° | au sol uniquement ; objet créé/posé |
| Ultime (jauge pleine)<br>J1 `T` · J2 `Pavé num. .` · Manette Y / Triangle | **Réseau d'orage** | marque l'adversaire, réseau d'arcs, télégraphie courte, décharge puissante suivant les balises. Archétype : mise en scène : gel ou télégraphe, climax court, conséquence sur le terrain ; pas un effet normal agrandi. | arène entière ou direction choisie | — | 0,45 / 0,85 / 0,25 s | 22 % / 520 à 48° | stun 0,35 s ; marque 5 s |

## Glace

Piégeage et surfaces : cristaux, ralentissement, patinage, surfaces gelées et brisures. Prépare le terrain et réduit les déplacements adverses ; lente, lourde, jauge de gel qui fige à 100.

Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit.

| Input | Attaque | Mouvement attendu | Direction | Portée | Timing démarrage/actif/récup. | Dégâts / éjection | Effet distinctif |
|---|---|---|---|---|---|---|---|
| Légère neutre (sol)<br>J1 `F` · J2 `Pavé num. 1` · Manette X / Carré | **Gants de givre** | deux frappes rapides glacées, léger ralentissement. Enchaînement : 3 % + 3 % + 6 %, timings 0,06/0,07/0,16 · 0,07/0,07/0,17 · 0,11/0,1/0,34 s. Archétype : enchaînement 3 coups alternés, le 3e éjecte ; bras meneur lisible, pas de projectile. | avant, hauteur torse | 68 px devant ; boîte 60×38 px | voir enchaînement dans le mouvement | 3 % / 155 à 28° | slow ×0,72 0,6 s ; +7 jauge de gel ; propulsion avant 190 px/s |
| Légère avant (sol)<br>J1 `D + F` · J2 `→ + Pavé num. 1` · Manette stick avant + X / Carré | **Pointe de cristal** | pointe de glace de l'avant-bras, ligne droite. Archétype : coup unique engagé vers l'avant, transfert de poids visible, forme = portée réelle. | avant horizontal | 102 px devant ; boîte 94×26 px | 0,15 / 0,1 / 0,34 s | 8,5 % / 365 à 36° | slow ×0,65 1 s ; +18 jauge de gel ; propulsion avant 170 px/s |
| Légère haut (sol)<br>J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré | **Arc de stalactites** | petits cristaux en arc au-dessus de la tête. Archétype : arc ou colonne au-dessus de la tête, l'adversaire part en l'air. | vertical haut | 156 px de haut ; boîte 80×72 px | 0,13 / 0,28 / 0,3 s | 2,3×3 = 6,9 % / 150 à 78° | 3 coups ; slow ×0,7 0,8 s ; +6 jauge de gel |
| Légère bas (sol)<br>J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré | **Balayage givrant** | balayage bas, très courte surface gelée au sol. Archétype : frappe basse qui voyage ou balaie au sol, jamais à hauteur torse. | bas, ras du sol, vers l'avant | 74 px devant ; boîte 68×32 px | 0,13 / 0,11 / 0,32 s | 7 % / 330 à 52° | slow ×0,6 1,1 s ; +16 jauge de gel ; propulsion avant 150 px/s ; surface créée |
| Aérienne avant<br>J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air | **Éclat frontal** | cristal en avant brisé au contact. Archétype : membre meneur tendu devant, corps incliné dans le sens du coup. | avant en l'air | 78 px devant ; boîte 70×48 px | 0,1 / 0,12 / 0,28 s | 6,5 % / 315 à 36° | slow ×0,65 0,9 s ; +14 jauge de gel ; propulsion avant 240 px/s ; objet créé/posé |
| Aérienne arrière<br>J1 `F en l'air, dos à la cible` · J2 `Pavé num. 1 en l'air, dos à la cible` · Manette X / Carré en l'air, dos à la cible | **Cape de givre** | couche de glace derrière, frappe arrière circulaire. Archétype : coup porté derrière sans se retourner, couvre la poursuite. | derrière en l'air | 78 px derrière ; boîte 70×62 px | 0,11 / 0,12 / 0,3 s | 7,5 % / 352 à 40° | slow ×0,65 0,9 s ; +14 jauge de gel ; propulsion avant 130 px/s |
| Aérienne haut<br>J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air | **Couronne d'icicles** | pointes autour de la tête vers le haut. Archétype : multi-hit au-dessus de la tête, juggle, forme ouverte vers le haut. | vertical haut en l'air | 164 px de haut ; boîte 88×80 px | 0,11 / 0,2 / 0,28 s | 3×2 = 6 % / 160 à 82° | 2 coups ; slow ×0,7 0,8 s ; +7 jauge de gel |
| Aérienne bas<br>J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air | **Chute de stalactite** | plonge, pointe verticale au point d'impact. Archétype : descente rapide corps pointé bas, impact au sol ou sur la cible, météorite. | plongeon vertical bas | 12 px sous les pieds ; boîte 54×54 px | 0,14 / 0,14 / 0,36 s | 9 % / 385 à -58° | slow ×0,6 1 s ; +16 jauge de gel ; plongeon 860 px/s ; objet créé/posé ; surface créée |
| Attrapage (hors moveset)<br>J1 `E` · J2 `Pavé num. 5` · Manette LB / L1 | **Saisie de givre** | Saisie au contact puis projection ; hors des 14 coups du moveset. Archétype : main qui saisit puis projette, traverse bouclier et armure, whiff punissable. | avant, contact | portée 58 px | 0,22 / 0,1 / 0,5 s | 6 % / 410 à 45° | slow ×0,6 1 s ; +20 jauge de gel |
| Spécial neutre<br>J1 `G` · J2 `Pavé num. 2` · Manette B / Rond | **Éclat de grêle** | projectile rebondissant une fois au sol, fragments ralentissants à l'impact final. Archétype : projectile ou objet signature né à la main, direction portée par la forme, traînée = vitesse. | avant | vitesse 640 px/s ; rayon 12 px ; vie 1,45 s | 0,14 / 0,08 / 0,32 s, recharge partagée 0,85 s | 6,5 % / 265 à 34° | slow ×0,55 1,5 s ; +24 jauge de gel ; rebondit 1× au sol |
| Spécial neutre chargé<br>J1 `G maintenu` · J2 `Pavé num. 2 maintenu` · Manette B / Rond maintenu | **Prison cristalline** | projectile lent enfermant brièvement dans un cristal si assez chargé, immobilisation courte. Archétype : autre attaque, pas la même en plus gros : fonction différente, charge = télégraphe. | avant (maintien ≥ 0,35 s puis relâche) | vitesse 400 px/s ; rayon 17 px ; vie 1,25 s | 0,16 / 0,1 / 0,4 s, recharge partagée 2 s | 7 % / 210 à 42° | slow ×0,5 1,6 s ; +30 jauge de gel ; prison 0,35-0,75 s si charge suffisante |
| Spécial avant<br>J1 `D + G` · J2 `→ + Pavé num. 2` · Manette stick avant + B / Rond | **Patin de banquise** | glissade rapide sur glace créée sous les pieds, correction légère, interruption par attaque. Archétype : le corps voyage avec l'effet, trajectoire lisible de bout en bout. | avant, déplacement | vitesse 790 px/s ; distance 305 px | 0,11 / 0,4 / 0,34 s, recharge partagée 1,5 s | 8,5 % / 338 à 30° | slow ×0,6 1,2 s ; +20 jauge de gel ; annulable en cours ; surface créée |
| Spécial haut (récupération)<br>J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond | **Rebond de cristal** | disque de glace sous les pieds brisé d'un talon, propulsion diagonale, disque brièvement plateforme. Archétype : récupération différenciée : impulsion, attache, construction, rebond, téléportation ou rupture. | haut ou diagonale choisie à l'axe | rayon 54 px | 0,12 / 0,42 / 0,34 s, recharge partagée 1,4 s | 5 % / 305 à 55° | slow ×0,65 0,9 s ; +12 jauge de gel ; diagonale choisie à l'axe ; objet créé/posé |
| Spécial bas<br>J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond | **Plaque gelée** | zone rectangulaire gelée, adversaires perdent adhérence et accélération. Archétype : objet, piège ou surface posée au sol, bord dessiné = zone réelle, durée lisible. | sol, posé ou zone | — | 0,18 / 0,3 / 0,38 s, recharge partagée 2,6 s | 0 % / 0 à 30° | au sol uniquement ; surface créée |
| Ultime (jauge pleine)<br>J1 `T` · J2 `Pavé num. .` · Manette Y / Triangle | **Glacier** | vague de glace au sol, surfaces gelées, cristaux surgissant, ralentissement puis projection à la brisure. Archétype : mise en scène : gel ou télégraphe, climax court, conséquence sur le terrain ; pas un effet normal agrandi. | arène entière ou direction choisie | vitesse 335 px/s ; taille 155×125 px ; vie 1,7 s | 0,48 / 1,7 / 0,25 s | 8 % / 320 à 28° | slow ×0,45 2,2 s ; +24 jauge de gel ; push +60 ; projection finale |

## Distinctivité au même input (contrôle ChatGPT)

Pour chaque input, les six formes doivent se distinguer en silhouette
pure et en niveaux de gris, sans la couleur. C'est ce tableau, avec la
planche contact du lot, qui est envoyé à ChatGPT pour validation.

### Légère neutre (sol) — J1 `F` · J2 `Pavé num. 1` · Manette X / Carré

Archétype commun : enchaînement 3 coups alternés, le 3e éjecte ; bras meneur lisible, pas de projectile. Direction : avant, hauteur torse.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Enchaînement incandescent** | deux poings rapides puis petit impact explosif, démarre un combo. Effet : propulsion avant 230 px/s. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Paumes fluides** | deux paumes rapides, la seconde déplace légèrement. Effet : push +30 ; propulsion avant 200 px/s. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Poings de granit** | deux coups lourds courts, avant-bras de pierre. Effet : propulsion avant 150 px/s. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Paume de pression** | paume rapide, pousse légèrement, peu de recul. Effet : push +55 ; propulsion avant 220 px/s. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Piqûre statique** | petites décharges très rapides, la dernière pose une marque électrique. Effet : propulsion avant 280 px/s. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Gants de givre** | deux frappes rapides glacées, léger ralentissement. Effet : slow ×0,72 0,6 s ; +7 jauge de gel ; propulsion avant 190 px/s. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Légère avant (sol) — J1 `D + F` · J2 `→ + Pavé num. 1` · Manette stick avant + X / Carré

Archétype commun : coup unique engagé vers l'avant, transfert de poids visible, forme = portée réelle. Direction : avant horizontal.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Poing de fournaise** | poing direct + petite propulsion avant, repousse horizontalement. Effet : brûlure 1 %/s 1 s ; propulsion avant 360 px/s. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Fouet liquide** | ruban d'eau devant, attire légèrement l'ennemi. Effet : attire 360 px/s ; mouillé 2,2 s. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Épaule de schiste** | charge courte, plaque de pierre devant le corps, forte poussée horizontale. Effet : armure 6 ; propulsion avant 330 px/s. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Rafale concentrée** | onde de pression horizontale étroite rapide. Effet : 3 coups ; push +40 ; propulsion avant 300 px/s. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Frappe d'arc** | coup de pied rectiligne, décharge devant. Effet : stun 0,13 s ; propulsion avant 380 px/s. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Pointe de cristal** | pointe de glace de l'avant-bras, ligne droite. Effet : slow ×0,65 1 s ; +18 jauge de gel ; propulsion avant 170 px/s. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Légère haut (sol) — J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré

Archétype commun : arc ou colonne au-dessus de la tête, l'adversaire part en l'air. Direction : vertical haut.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Uppercut embrasé** | uppercut + arc de flamme, lance en l'air. Effet : brûlure 1 %/s 0,8 s. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Boucle ascendante** | ruban en boucle au-dessus de la tête, soulève. Effet : push +30 ; mouillé 1,6 s. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Éclats ascendants** | fragments de roche en éventail vers le haut, pas de colonne. Effet : 2 coups ; armure 4. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Spirale ascendante** | rotation bras/épaule, petit tourbillon au-dessus. Effet : 3 coups ; push +25. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Crochet Tesla** | crochet ascendant, arc touchant légèrement les côtés. Effet : stun 0,12 s. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Arc de stalactites** | petits cristaux en arc au-dessus de la tête. Effet : 3 coups ; slow ×0,7 0,8 s ; +6 jauge de gel. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Légère bas (sol) — J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré

Archétype commun : frappe basse qui voyage ou balaie au sol, jamais à hauteur torse. Direction : bas, ras du sol, vers l'avant.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Balayage de braises** | balayage au sol, mince traînée de feu devant, touche au ras du sol. Effet : brûlure 1 %/s 0,8 s ; propulsion avant 170 px/s ; objet créé/posé. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Contre-courant** | vague basse au sol, entraîne horizontalement. Effet : push +140 ; mouillé 1,6 s ; propulsion avant 150 px/s ; objet créé/posé. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Faille sismique** | frappe le sol, fissure progressant devant, interruption brève. Effet : armure 6 ; propulsion avant 110 px/s ; objet créé/posé. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Talon dépressurisé** | frappe vers le sol, poche de vide déstabilisante. Effet : push +40 ; propulsion avant 150 px/s ; objet créé/posé. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Balayage conducteur** | frappe basse, courte décharge au sol. Effet : stun 0,12 s ; propulsion avant 200 px/s ; objet créé/posé. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Balayage givrant** | balayage bas, très courte surface gelée au sol. Effet : slow ×0,6 1,1 s ; +16 jauge de gel ; propulsion avant 150 px/s ; surface créée. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Aérienne avant — J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air

Archétype commun : membre meneur tendu devant, corps incliné dans le sens du coup. Direction : avant en l'air.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Genou comète** | genou avant + courte accélération, poursuite. Effet : brûlure 1 %/s 0,8 s ; propulsion avant 330 px/s. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Lame de marée** | grande lame d'eau courbe devant, interception. Effet : push +155 ; mouillé 1,8 s ; propulsion avant 240 px/s. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Marteau de roc** | masse de roche vers l'avant, forte poussée, lent. Effet : propulsion avant 170 px/s. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Lame de vent** | arc de pression tranchant avançant légèrement. Effet : push +120 ; propulsion avant 260 px/s ; objet créé/posé. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Lance d'éclair** | bras tendu, courte accélération rectiligne. Effet : stun 0,12 s ; propulsion avant 430 px/s. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Éclat frontal** | cristal en avant brisé au contact. Effet : slow ×0,65 0,9 s ; +14 jauge de gel ; propulsion avant 240 px/s ; objet créé/posé. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Aérienne arrière — J1 `F en l'air, dos à la cible` · J2 `Pavé num. 1 en l'air, dos à la cible` · Manette X / Carré en l'air, dos à la cible

Archétype commun : coup porté derrière sans se retourner, couvre la poursuite. Direction : derrière en l'air.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Talonnade rétropropulsée** | talon arrière, explosion repousse l'ennemi et propulse le personnage vers l'avant. Effet : brûlure 1,5 %/s 1 s ; recul propre 390 px/s. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Reflux** | décharge derrière, repousse, recul de repositionnement. Effet : push +175 ; mouillé 1,8 s ; recul propre 300 px/s. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Coude de pierre** | rotation, coude renforcé, couvre l'arrière. Effet : armure 4. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Vent contraire** | pivot, rafale derrière, décalage propre vers l'avant. Effet : push +140 ; propulsion avant 195 px/s ; recul propre 340 px/s. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Retour d'arc** | rotation rapide, décharge arrière anti-poursuite. Effet : stun 0,14 s ; propulsion avant 300 px/s. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Cape de givre** | couche de glace derrière, frappe arrière circulaire. Effet : slow ×0,65 0,9 s ; +14 jauge de gel ; propulsion avant 130 px/s. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Aérienne haut — J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air

Archétype commun : multi-hit au-dessus de la tête, juggle, forme ouverte vers le haut. Direction : vertical haut en l'air.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Croissant de braises** | deux mouvements circulaires des bras, arc de feu au-dessus. Effet : 2 coups ; brûlure 1 %/s 0,8 s. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Éventail de gouttes** | plusieurs jets vers le haut, anti-approche aérienne. Effet : 3 coups ; push +20 ; mouillé 1,4 s. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Gravats orbitaux** | fragments tournant au-dessus de la tête. Effet : 3 coups ; armure 3. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Rotor aérien** | mouvement circulaire au-dessus, plusieurs petites frappes. Effet : 4 coups ; push +15. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Fourche électrique** | éclair divisé en branches au-dessus. Effet : 3 coups ; stun 0,08 s ; marque 2,5 s. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Couronne d'icicles** | pointes autour de la tête vers le haut. Effet : 2 coups ; slow ×0,7 0,8 s ; +7 jauge de gel. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Aérienne bas — J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air

Archétype commun : descente rapide corps pointé bas, impact au sol ou sur la cible, météorite. Direction : plongeon vertical bas.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Plongeon météore** | plonge ; rebondit une fois sur un adversaire touché, petite explosion au sol. Effet : brûlure 1 %/s 1 s ; plongeon 780 px/s ; rebond au contact 640 px/s ; objet créé/posé. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Marteau liquide** | masse d'eau compacte vers le bas, éclate latéralement à l'impact. Effet : push +60 ; mouillé 2 s ; plongeon 720 px/s ; objet créé/posé. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Chute de météorite** | plonge lourdement, petit cratère ralentissant les déplacements au sol. Effet : plongeon 880 px/s ; objet créé/posé ; surface créée. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Plongeon sous vide** | descente rapide, air comprimé à l'impact repoussant alentour. Effet : push +55 ; plongeon 820 px/s ; objet créé/posé. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Plongeon électrique** | plonge, ligne électrique éphémère derrière. Effet : stun 0,14 s ; plongeon 840 px/s ; objet créé/posé. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Chute de stalactite** | plonge, pointe verticale au point d'impact. Effet : slow ×0,6 1 s ; +16 jauge de gel ; plongeon 860 px/s ; objet créé/posé ; surface créée. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Attrapage (hors moveset) — J1 `E` · J2 `Pavé num. 5` · Manette LB / L1

Archétype commun : main qui saisit puis projette, traverse bouclier et armure, whiff punissable. Direction : avant, contact.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Saisie brûlante** | saisie puis projection Effet : brûlure 1,5 %/s 1 s. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Saisie de courant** | saisie puis projection Effet : push +175 ; mouillé 2 s. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Saisie de roc** | saisie puis projection Effet : armure 6. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Saisie de brise** | saisie puis projection Effet : push +80. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Saisie éclair** | saisie puis projection Effet : stun 0,16 s ; marque 2,5 s. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Saisie de givre** | saisie puis projection Effet : slow ×0,6 1 s ; +20 jauge de gel. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Spécial neutre — J1 `G` · J2 `Pavé num. 2` · Manette B / Rond

Archétype commun : projectile ou objet signature né à la main, direction portée par la forme, traînée = vitesse. Direction : avant.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Boule ardente** | projectile rapide, explose au contact, courte brûlure. Effet : brûlure 2 %/s 1,2 s. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Goutte lourde** | projectile sphérique trajectoire légèrement courbe, cible mouillée brièvement. Effet : push +95 ; mouillé 3 s. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Rocher lancé** | bloc arraché projeté ; au sol sans toucher, devient petite marche temporaire. Effet : objet créé/posé. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Bulle de pression** | sphère d'air comprimé flottant brièvement, éclate en aspirant légèrement les proches. Effet : objet créé/posé. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Étincelle traqueuse** | sphère poursuivant légèrement, applique une marque. Effet : stun 0,14 s ; marque 4 s ; poursuite limitée. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Éclat de grêle** | projectile rebondissant une fois au sol, fragments ralentissants à l'impact final. Effet : slow ×0,55 1,5 s ; +24 jauge de gel ; rebondit 1× au sol. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Spécial neutre chargé — J1 `G maintenu` · J2 `Pavé num. 2 maintenu` · Manette B / Rond maintenu

Archétype commun : autre attaque, pas la même en plus gros : fonction différente, charge = télégraphe. Direction : avant (maintien ≥ 0,35 s puis relâche).

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Souffle du dragon** | cône de flammes maintenu, portée croissante avec la charge, peu mobile pendant. Effet : brûlure 2 %/s 1,4 s ; enraciné. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Trombe spiralée** | sphère de courant attirant les proches, expulsion au relâchement. Effet : mouillé 2,5 s ; objet créé/posé. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Fortification** | enraciné, pierre compactée, résiste au recul pendant la charge, onde de choc courte au relâchement. Effet : armure 10 ; enraciné ; objet créé/posé. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Cyclone aspirant** | tourbillon stationnaire chargé, attire au centre puis expulse dans la direction choisie. Effet : objet créé/posé. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Surcharge** | décharge vers les adversaires marqués ou les balises présentes. Effet : stun 0,22 s ; stun max 0,35 s. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Prison cristalline** | projectile lent enfermant brièvement dans un cristal si assez chargé, immobilisation courte. Effet : slow ×0,5 1,6 s ; +30 jauge de gel ; prison 0,35-0,75 s si charge suffisante. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Spécial avant — J1 `D + G` · J2 `→ + Pavé num. 2` · Manette stick avant + B / Rond

Archétype commun : le corps voyage avec l'effet, trajectoire lisible de bout en bout. Direction : avant, déplacement.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Bélier pyrotechnique** | propulsion horizontale très rapide terminée par explosion, approche ou fin de combo. Effet : brûlure 2 %/s 1,2 s ; explosion finale 8 % rayon 90 px. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Surf** | vague glissante horizontale, trajectoire ondulante, adversaire emporté brièvement. Effet : push +285 ; mouillé 2 s ; emporte au contact. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Rouleau de granit** | boule roulante rapide, difficile à repousser, pas de changement brusque de direction. Effet : armure 8. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Courant porteur** | courant horizontal d'accélération/glissade, interruption tôt possible pour changer de trajectoire. Effet : push +180 ; emporte au contact ; annulable en cours. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Double impulsion** | dash rectiligne puis deuxième direction choisie dans une courte fenêtre, chaque impulsion touche une fois. Effet : stun 0,14 s. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Patin de banquise** | glissade rapide sur glace créée sous les pieds, correction légère, interruption par attaque. Effet : slow ×0,6 1,2 s ; +20 jauge de gel ; annulable en cours ; surface créée. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Spécial haut (récupération) — J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond

Archétype commun : récupération différenciée : impulsion, attache, construction, rebond, téléportation ou rupture. Direction : haut ou diagonale choisie à l'axe.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Réacteur inversé** | explosion vers le bas, propulsion haut ou diagonale choisie, souffle brûle en dessous. Effet : brûlure 2 %/s 1,2 s. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Lasso de courant** | fouet liquide ; accroche un bord de plateforme = balancement, touche un adversaire = projection vers lui. Effet : —. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Catapulte tectonique** | plaque triangulaire sous les pieds, propulsion diagonale choisie, plaque reste brièvement. Effet : armure 5 ; diagonale choisie à l'axe ; objet créé/posé. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Sphère rebondissante** | bulle d'air sous les pieds, rebond diagonale choisie, bulle éclate ensuite. Effet : diagonale choisie à l'axe ; objet créé/posé. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Arc de retour** | disparition brève, réapparition au bout d'un trajet électrique choisi, correction légère une fois. Effet : direction choisie, correction unique. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Rebond de cristal** | disque de glace sous les pieds brisé d'un talon, propulsion diagonale, disque brièvement plateforme. Effet : slow ×0,65 0,9 s ; +12 jauge de gel ; diagonale choisie à l'axe ; objet créé/posé. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Spécial bas — J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond

Archétype commun : objet, piège ou surface posée au sol, bord dessiné = zone réelle, durée lisible. Direction : sol, posé ou zone.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Mèche incendiaire** | braise fixée au sol ou mur, explose après délai ; une attaque de feu la déclenche immédiatement. Effet : brûlure 2 %/s 1,5 s ; au sol uniquement ; objet créé/posé. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Marelle liquide** | flaque étendue modifiant les déplacements ; adversaires glissent, le personnage accélère/change de direction. Effet : au sol uniquement ; surface créée. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Piège de faille** | fissure discrète au sol ; un adversaire qui la traverse est projeté par deux blocs. Effet : au sol uniquement ; objet créé/posé. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Déviation circulaire** | dévie les projectiles, repousse un attaquant au contact, fenêtre courte, timing précis. Effet : dévie les projectiles. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Paratonnerre** | balise conductrice plantée ; les attaques électriques créent une ligne de décharge personnage-balise. Effet : au sol uniquement ; objet créé/posé. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Plaque gelée** | zone rectangulaire gelée, adversaires perdent adhérence et accélération. Effet : au sol uniquement ; surface créée. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

### Ultime (jauge pleine) — J1 `T` · J2 `Pavé num. .` · Manette Y / Triangle

Archétype commun : mise en scène : gel ou télégraphe, climax court, conséquence sur le terrain ; pas un effet normal agrandi. Direction : arène entière ou direction choisie.

| Élément | Attaque | Ce qui doit la distinguer des 5 autres |
|---|---|---|
| **Feu** | **Phénix** | comète de feu traversant une partie de l'arène, explosion en éventail finale. Effet : brûlure 2 %/s 1,8 s. Grammaire : diagonale explosive, anticipation courte, snap outExpo, overshoot 12-16°, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Raz-de-marée** | énorme vague traversant l'arène, direction choisie avant, adversaires emportés puis projetés. Effet : push +75 ; mouillé 3 s ; projection finale. Grammaire : courbe en S continue, lag distal 3-4 frames, rubans et gouttes qui suivent le membre, aucun angle sec, la forme attire ou emporte. |
| **Terre** | **Rupture tectonique** | sol fracturé, plaques soulevées projetant en hauteur, puis retombent. Effet : —. Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol, poussière lourde. |
| **Air** | **Ouragan** | cyclone mobile soulevant et transportant latéralement, orientable légèrement. Effet : projection finale. Grammaire : X ouvert étroit et haut, arc circulaire, hang, chevrons et rubans de pression, la forme pousse ou aspire sans masse. |
| **Foudre** | **Réseau d'orage** | marque l'adversaire, réseau d'arcs, télégraphie courte, décharge puissante suivant les balises. Effet : stun 0,35 s ; marque 5 s. Grammaire : ligne brisée rectiligne, snap en marches, lag 0, zigzag sec cerclé, afterimages, jamais de courbe. |
| **Glace** | **Glacier** | vague de glace au sol, surfaces gelées, cristaux surgissant, ralentissement puis projection à la brisure. Effet : slow ×0,45 2,2 s ; +24 jauge de gel ; push +60 ; projection finale. Grammaire : ligne droite pure, paliers figés 2 frames, aucun overshoot, facettes triangulaires nettes, la forme gèle et ralentit. |

