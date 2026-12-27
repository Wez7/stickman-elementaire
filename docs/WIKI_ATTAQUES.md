# Wiki des attaques — Stickman élémentaire

Référence de validation de la refonte du 2026-12-27 : chaque attaque,
par élément et par input, avec le comportement attendu, sa distinction
face aux cinq autres au même input, et les chiffres actuels du code à
titre provisoire.

**Généré** par `node tools/gen-wiki.mjs` depuis
`docs/MOVESET_CHATGPT_2026-12-27.md` (source de conception : noms,
identités, comportements, règles — limite de transcription
documentée dans la source), `src/input.js` (entrées parsées, pas
recopiées) et `src/elements.js` (chiffres). **Ne jamais éditer ce
fichier à la main** : corriger la source ou le code, puis régénérer.

Chiffres : la source ne fixe aucun équilibrage. Une cellule
« hérité de l'ancien kit » donne les chiffres actuels du même input
sous l'ancien nom ; elle ne valide pas la nouvelle attaque. Une
cellule « non migré » signifie que l'input n'existe pas encore dans
le code (ou que `src/elements.js` ne s'importait pas à la
génération) : aucun chiffre n'est inventé pour la remplir.

## Règles de la refonte

1. **Aucun archétype commun imposé par input.** Deux attaques au même
   input peuvent différer par la fonction, la forme, le rythme et le
   risque. Ce qui les relie, c'est la commande, rien d'autre.
2. **Le spécial neutre n'est pas un projectile pour tout le monde.**
   Feu et Glace tirent ; Terre garde (Garde de schiste), Air feinte
   (Pas fantôme), Foudre marque en direct (Verrouillage), Eau attrape
   au lasso (Lasso de courant).
3. **La légère neutre n'est pas un combo pour tout le monde.** Feu
   enchaîne trois coups de boxe ; Terre frappe un seul coup de
   masse, Foudre pique une fois pour marquer, Glace pique une fois
   pour ralentir, Air se déplace avant de toucher, Eau redirige.
4. **L'identité décide du comportement.** Un coup qui pourrait
   appartenir à un autre élément en changeant seulement sa couleur
   est refusé.
5. **Direction et portée lisibles sur la frame de frappe.** La forme
   principale est la hitbox ; le bord dessiné est le bord dangereux.
6. **Anticipation dans le startup existant**, aucune latence ajoutée
   pour l'animation. Le télégraphe dit la vérité sur le timing.
7. **Le whiff se paie selon le gain.** Plus l'attaque rapporte
   (dégâts, marque, construction, déplacement), plus son raté expose.
8. **Le statut sert l'identité**, il ne la décore pas : brûlure pour
   la pression, mouillé pour le déplacement, marque pour
   l'exécution, gel et slow pour le piège.
9. **Récupérations différenciées** : impulsion (Feu), flottaison
   (Eau), construction (Terre), rebond (Air, Glace), téléportation
   (Foudre). Aucune ne doit en imiter une autre.
10. **L'ultime a une conséquence**, pas seulement une taille :
    traversée, emportement, terrain fracturé ou gelé, réseau de
    marques déchargé.
11. **Le grab traverse bouclier et armure**, au contact, et son whiff
    est punissable. Il fait partie de l'identité (lutteur, colosse,
    assassin), pas d'un modèle unique.

## Entrées (parsées depuis `src/input.js`)

« Avant » et « arrière » sont relatifs au regard du personnage.

| Action | Clavier J1 | Clavier J2 | Manette |
|---|---|---|---|
| Bouger / viser | Q / D, Z haut, S bas | ← / →, ↑ haut, ↓ bas | Stick / croix |
| Saut / double saut | Z | ↑ | A / Croix |
| Attaque légère | F | Pavé num. 1 / Fin | X / Carré |
| Spécial | G | Pavé num. 2 | B / Rond |
| Grab | E | Pavé num. 5 | LB / L1 |
| Bouclier | H | Pavé num. 3 / Page ↓ | LT / L2 / RT / R2 |
| Esquive | R | Pavé num. 0 / Inser | RB / R1 |
| Ultime | T | Entrée pavé num. / Pavé num. . / . / Suppr | Y / Triangle |
| Pause | Échap | — | Start / Options |

Direction + légère ou spécial = attaque différente, sans archétype
commun imposé. Spécial neutre maintenu ≥ 0,35 s puis relâché = autre
attaque (fonction différente, pas la même en plus gros).

## Identités et grammaires visuelles

| Élément | Identité | Grammaire (jamais couleur seule) |
|---|---|---|
| **Feu** | boxeur rushdown | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | lutteur redirigeur | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | colosse constructeur | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | acrobate whiff punish | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | duelliste assassin à marques | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | trappeur de zone | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

## Feu — boxeur rushdown

Grammaire : diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées.

| Input | Attaque | Comportement attendu | Distinction (grille) | Chiffres code actuels (provisoires) |
|---|---|---|---|---|
| Légère neutre (sol)<br>J1 `F` · J2 `Pavé num. 1` · Manette X / Carré | **Jab – Cross – Crochet** | enchaînement de boxe en trois coups, jab rapide, cross direct, crochet qui éjecte ; Feu avance à chaque coup et reste au contact. C'est le seul vrai combo de légère neutre du roster. | combo de boxe 3 coups | nom aligné au code : 0,06 / 0,07 / 0,16 s ; 3 % ; éjection 180 à 30° ; 62 px devant ; boîte 54×40 px ; propulsion avant 230 px/s ‖ 0,05 / 0,07 / 0,17 s ; 3 % ; éjection 200 à 32° ; 66 px devant ; boîte 58×42 px ; propulsion avant 275 px/s ‖ 0,09 / 0,09 / 0,38 s ; 7 % ; éjection 380 à 38° ; 64 px devant ; boîte 56×48 px ; brûlure 1,5 %/s 1,2 s ; propulsion avant 330 px/s |
| Légère avant (sol)<br>J1 `avant + F` · J2 `avant + Pavé num. 1` · Manette stick avant + X / Carré | **Crochet plongeant** | pas engagé vers l'avant et crochet descendant en diagonale, pression horizontale ; le poids part devant, le whiff laisse Feu exposé à bout portant. | crochet plongeant engagé | nom aligné au code : 0,12 / 0,1 / 0,38 s ; 10 % ; éjection 390 à 34° ; 66 px devant ; boîte 58×52 px ; brûlure 1 %/s 1 s ; propulsion avant 380 px/s |
| Légère haut (sol)<br>J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré | **Uppercut du phénix** | uppercut vertical corps ramassé puis détendu, courte colonne de flamme au-dessus du poing, anti-air qui lance l'adversaire en l'air pour la poursuite. | uppercut colonne de flamme | nom aligné au code : 0,09 / 0,11 / 0,34 s ; 9,5 % ; éjection 375 à 76° ; 152 px de haut ; boîte 48×66 px ; brûlure 1 %/s 0,8 s |
| Légère bas (sol)<br>J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré | **Balayage à pivot** | pivot bas sur un pied, jambe qui balaie au ras du sol et replace Feu face à l'adversaire ; frappe basse de pression, pas un projectile au sol. | balayage à pivot | nom aligné au code : 0,1 / 0,1 / 0,36 s ; 7,5 % ; éjection 350 à 42° ; 52 px devant ; boîte 104×34 px ; brûlure 1 %/s 0,8 s ; propulsion avant 120 px/s ; objet créé/posé |
| Aérienne avant<br>J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air | **Genou comète** | genou avant en l'air avec courte accélération, poursuite et fin de combo aérien. | genou comète | nom aligné au code : 0,07 / 0,11 / 0,3 s ; 7 % ; éjection 330 à 32° ; 64 px devant ; boîte 56×46 px ; brûlure 1 %/s 0,8 s ; propulsion avant 330 px/s |
| Aérienne arrière<br>J1 `arrière + F en l'air` · J2 `arrière + Pavé num. 1 en l'air` · Manette stick arrière + X / Carré en l'air | **Talon rétropropulsé** | talon porté derrière, l'explosion repousse le poursuivant et propulse Feu vers l'avant. | talon qui propulse en avant | nom aligné au code : 0,09 / 0,1 / 0,34 s ; 9 % ; éjection 385 à 36° ; 64 px derrière ; boîte 56×46 px ; brûlure 1,5 %/s 1 s ; recul propre 390 px/s |
| Aérienne haut<br>J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air | **Double coude ascendant** | deux coudes alternés vers le haut en l'air, juggle court au-dessus de la tête, rythme de boxe plutôt qu'arc élémentaire. | double coude de boxe | nom aligné au code : 0,08 / 0,22 / 0,32 s ; 4,5×2 = 9 % ; éjection 185 à 74° ; 156 px de haut ; boîte 56×68 px ; 2 coups ; brûlure 1 %/s 0,8 s |
| Aérienne bas<br>J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air | **Météore** | chute diagonale avant-bas corps pointé, rebond au contact d'un adversaire, petite explosion à l'atterrissage ; trajectoire engagée, pas verticale. | météore diagonal rebondissant | nom aligné au code : 0,11 / 0,14 / 0,4 s ; 10 % ; éjection 410 à -58° ; 12 px sous les pieds ; boîte 54×52 px ; brûlure 1 %/s 1 s ; plongeon 780 px/s ; rebond au contact 640 px/s ; objet créé/posé |
| Spécial neutre<br>J1 `G` · J2 `Pavé num. 2` · Manette B / Rond | **Boule ardente** | projectile rapide né à la main, explose au contact, courte brûlure ; l'outil d'approche à distance du rushdown. | projectile explosif | nom aligné au code : 0,12 / 0,1 / 0,25 s, recharge 0,8 s ; 9 % ; éjection 285 à 28° ; vitesse 740 px/s ; rayon 15 px ; vie 0,8 s ; brûlure 2 %/s 1,2 s |
| Spécial neutre chargé<br>J1 `G maintenu ≥ 0,35 s puis relâché` · J2 `Pavé num. 2 maintenu ≥ 0,35 s puis relâché` · Manette B / Rond maintenu ≥ 0,35 s puis relâché | **Souffle du dragon** | cône de flammes maintenu devant Feu, portée croissante avec la charge, peu mobile pendant ; autre fonction que la boule, pas la même en plus gros. | cône maintenu | nom aligné au code : 0,08 / 0,45 / 0,42 s, recharge 1,6 s ; 1,8 % ; éjection 95 à 22° ; portée 165→315 px selon charge ; brûlure 2 %/s 1,4 s ; enraciné |
| Spécial avant<br>J1 `avant + G` · J2 `avant + Pavé num. 2` · Manette stick avant + B / Rond | **Bélier pyrotechnique** | propulsion horizontale très rapide terminée par une explosion, entrée en pression ou fin de combo. | bélier explosif | nom aligné au code : 0,1 / 0,34 / 0,38 s, recharge 1,5 s ; 12 % ; éjection 430 à 32° ; vitesse 920 px/s ; distance 305 px ; brûlure 2 %/s 1,2 s ; explosion finale 8 % rayon 90 px |
| Spécial haut (récupération)<br>J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond | **Réacteur inversé** | explosion vers le bas qui propulse Feu en haut ou en diagonale choisie à l'axe, souffle brûlant en dessous ; récupération offensive, difficile à corriger. | réacteur offensif | nom aligné au code : 0,1 / 0,5 / 0,3 s, recharge 1,2 s ; 9 % ; éjection 385 à 18° ; rayon 84 px ; brûlure 2 %/s 1,2 s |
| Spécial bas<br>J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond | **Contre-ignition** | garde brève au sol ; si un coup ou un projectile touche pendant la fenêtre, Feu explose en riposte vers l'avant. Rien ne touche : whiff long et punissable. Aucun piège posé. | contre-ignition | nom aligné au code : 0,08 / 0,28 / 0,42 s, recharge 1,6 s ; 13 % ; éjection 470 à 42° ; brûlure 2 %/s 1,5 s |
| Ultime (jauge pleine)<br>J1 `T` · J2 `Entrée pavé num. / Pavé num. . / . / Suppr` · Manette Y / Triangle | **Phénix** | comète de feu qui traverse une partie de l'arène puis explose en éventail ; mise en scène courte, conséquence immédiate. | comète traversante | nom aligné au code : 0,38 / 1,15 / 0,25 s ; 14 % ; éjection 470 à 38° ; vitesse 1020 px/s ; rayon 56 px ; trajet borné 580 px ; brûlure 2 %/s 1,8 s |
| Grab<br>J1 `E` · J2 `Pavé num. 5` · Manette LB / L1 | **Saisie brûlante** | agrippe au contact, coup rapproché et projection avant avec brûlure. | saisie + projection brûlante | nom aligné au code : 0,22 / 0,1 / 0,48 s ; 6 % ; éjection 440 à 42° ; portée 54 px ; brûlure 1,5 %/s 1 s |

## Eau — lutteur redirigeur

Grammaire : courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose.

| Input | Attaque | Comportement attendu | Distinction (grille) | Chiffres code actuels (provisoires) |
|---|---|---|---|---|
| Légère neutre (sol)<br>J1 `F` · J2 `Pavé num. 1` · Manette X / Carré | **Paumes de redirection** | deux paumes, la première dévie, la seconde déplace l'adversaire et le repose devant Eau ; faible éjection, le gain est la position, pas les dégâts. | redirection en 2 paumes | nom aligné au code : 0,06 / 0,08 / 0,15 s ; 2,5 % ; éjection 150 à 18° ; 70 px devant ; boîte 62×40 px ; push +30 ; propulsion avant 200 px/s ‖ 0,09 / 0,1 / 0,28 s ; 4,5 % ; éjection 275 à 22° ; 74 px devant ; boîte 66×48 px ; push +190 ; mouillé 2 s ; propulsion avant 260 px/s |
| Légère avant (sol)<br>J1 `avant + F` · J2 `avant + Pavé num. 1` · Manette stick avant + X / Carré | **Fouet d'amarre** | ruban d'eau lancé devant qui s'enroule et tire l'adversaire vers Eau, comme une amarre ; portée longue, dégâts faibles. | fouet qui tire vers soi | nom aligné au code : 0,14 / 0,12 / 0,32 s ; 6,5 % ; éjection 355 à 27° ; 116 px devant ; boîte 108×46 px ; attire 420 px/s ; mouillé 2,2 s |
| Légère haut (sol)<br>J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré | **Boucle ascendante** | ruban en boucle au-dessus de la tête qui soulève l'adversaire et le dépose en l'air, prêt à être redirigé. | boucle qui soulève et dépose | nom aligné au code : 0,11 / 0,13 / 0,27 s ; 7,5 % ; éjection 330 à 74° ; 152 px de haut ; boîte 68×68 px ; push +30 ; mouillé 1,6 s |
| Légère bas (sol)<br>J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré | **Crochet de cheville** | ruban bas qui attrape la cheville et tire les pieds, l'adversaire glisse vers Eau au ras du sol. | crochet de cheville qui tire | nom aligné au code : 0,11 / 0,11 / 0,28 s ; 5 % ; éjection 240 à 18° ; 74 px devant ; boîte 68×30 px ; attire 380 px/s ; mouillé 1,8 s ; propulsion avant 170 px/s |
| Aérienne avant<br>J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air | **Ruban de marée** | large ruban courbe devant en l'air, interception qui pousse l'adversaire en arc plutôt qu'elle ne l'éjecte droit. | ruban qui pousse en arc | nom aligné au code : 0,09 / 0,13 / 0,28 s ; 7,5 % ; éjection 340 à 24° ; 84 px devant ; boîte 76×58 px ; push +155 ; mouillé 1,8 s ; propulsion avant 240 px/s |
| Aérienne arrière<br>J1 `arrière + F en l'air` · J2 `arrière + Pavé num. 1 en l'air` · Manette stick arrière + X / Carré en l'air | **Reflux pivotant** | pivot en l'air, vague portée derrière qui repousse le poursuivant pendant qu'Eau se repositionne. | reflux pivotant | nom aligné au code : 0,09 / 0,11 / 0,3 s ; 7 % ; éjection 350 à 30° ; 70 px derrière ; boîte 62×52 px ; push +175 ; mouillé 1,8 s ; recul propre 300 px/s |
| Aérienne haut<br>J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air | **Éventail de jets** | plusieurs jets vers le haut en éventail, maintient l'adversaire en juggle et couvre l'approche aérienne. | éventail de jets | nom aligné au code : 0,09 / 0,26 / 0,26 s ; 2,4×3 = 7,2 % ; éjection 170 à 76° ; 160 px de haut ; boîte 108×74 px ; 3 coups ; push +20 ; mouillé 1,4 s |
| Aérienne bas<br>J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air | **Marteau liquide** | masse d'eau compacte vers le bas qui éclate latéralement à l'impact et déplace ce qu'elle touche. | masse qui éclate latéral | nom aligné au code : 0,12 / 0,14 / 0,38 s ; 9 % ; éjection 400 à -52° ; 12 px sous les pieds ; boîte 58×54 px ; push +60 ; mouillé 2 s ; plongeon 720 px/s ; objet créé/posé |
| Spécial neutre<br>J1 `G` · J2 `Pavé num. 2` · Manette B / Rond | **Lasso de courant** | lasso liquide lancé devant ; accroche un bord de plateforme : balancement ; touche un adversaire : il est tiré et projeté. Pas un projectile de dégâts, un outil de saisie à distance. | lasso de saisie | nom aligné au code : 0,09 / 0,4 / 0,3 s, recharge 1,1 s ; 5 % ; éjection 210 à 20° ; portée 520 px |
| Spécial neutre chargé<br>J1 `G maintenu ≥ 0,35 s puis relâché` · J2 `Pavé num. 2 maintenu ≥ 0,35 s puis relâché` · Manette B / Rond maintenu ≥ 0,35 s puis relâché | **Nœud de marée** | charge un nœud de courant qui attire les proches puis les expulse dans la direction choisie au relâchement ; fonction inverse du lasso, pas le même coup en plus gros. | nœud qui attire puis expulse | nom aligné au code : 0,1 / 0,35 / 0,4 s, recharge 1,8 s ; 10 % ; éjection 440 à 48° ; mouillé 2,5 s ; objet créé/posé |
| Spécial avant<br>J1 `avant + G` · J2 `avant + Pavé num. 2` · Manette stick avant + B / Rond | **Surf** | vague glissante horizontale, trajectoire ondulante, adversaire emporté brièvement dans le courant. | surf emportant | nom aligné au code : 0,12 / 0,46 / 0,36 s, recharge 1,5 s ; 8,5 % ; éjection 320 à 16° ; vitesse 790 px/s ; distance 350 px ; push +285 ; mouillé 2 s ; emporte au contact |
| Spécial haut (récupération)<br>J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond | **Bulle de flottaison** | bulle sous les pieds qui monte lentement et se pilote, puis éclate ; récupération flottante, lisible et vulnérable, aucune impulsion. | bulle flottante pilotée | nom aligné au code : 0,1 / 1,35 / 0,3 s, recharge 1,3 s ; 0 % ; éjection 0 à 90° ; diagonale choisie à l'axe ; objet créé/posé |
| Spécial bas<br>J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond | **Détournement de courant** | courant posé au sol qui dévie les trajectoires : les adversaires y sont poussés dans le sens du courant, Eau y glisse et change de direction. Surface de déplacement, pas de friction. | courant déviant posé | nom aligné au code : 0,1 / 0,3 / 0,36 s, recharge 1,8 s ; 4 % ; éjection 300 à 24° ; push +160 ; mouillé 2 s ; au sol uniquement ; dévie les projectiles ; surface créée |
| Ultime (jauge pleine)<br>J1 `T` · J2 `Entrée pavé num. / Pavé num. . / . / Suppr` · Manette Y / Triangle | **Raz-de-marée** | énorme vague qui traverse l'arène dans la direction choisie, adversaires emportés puis projetés. | vague emportante | nom aligné au code : 0,45 / 1,9 / 0,25 s ; 13 % ; éjection 365 à 18° ; vitesse 480 px/s ; taille 170×300 px ; vie 1,9 s ; push +75 ; mouillé 3 s ; projection finale |
| Grab<br>J1 `E` · J2 `Pavé num. 5` · Manette LB / L1 | **Saisie de courant** | bras enroulé de courant, l'adversaire est projeté en arc et reposé là où Eau veut le reprendre. | projection en arc reposée | nom aligné au code : 0,22 / 0,1 / 0,46 s ; 5 % ; éjection 410 à 28° ; portée 62 px ; push +175 ; mouillé 2 s |

## Terre — colosse constructeur

Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde.

| Input | Attaque | Comportement attendu | Distinction (grille) | Chiffres code actuels (provisoires) |
|---|---|---|---|---|
| Légère neutre (sol)<br>J1 `F` · J2 `Pavé num. 1` · Manette X / Carré | **Coup de masse** | un seul coup lourd descendant devant, armure courte, forte poussée ; aucun enchaînement, le rythme est celui du colosse. | coup de masse unique | nom aligné au code : 0,14 / 0,11 / 0,42 s ; 11 % ; éjection 430 à 44° ; 68 px devant ; boîte 60×50 px ; armure 6 ; propulsion avant 230 px/s |
| Légère avant (sol)<br>J1 `avant + F` · J2 `avant + Pavé num. 1` · Manette stick avant + X / Carré | **Épaule de carrière** | charge courte épaule en avant, plaque de roche devant le corps, gagne du terrain sans reculer. | épaule armurée qui avance | nom aligné au code : 0,19 / 0,12 / 0,4 s ; 12 % ; éjection 395 à 40° ; 68 px devant ; boîte 60×62 px ; armure 7 ; propulsion avant 330 px/s |
| Légère haut (sol)<br>J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré | **Extraction oblique** | arrache un bloc du sol en diagonale haut-avant, anti-air de constructeur ; la masse monte en biais, pas en colonne. | bloc extrait en diagonale | nom aligné au code : 0,16 / 0,12 / 0,4 s ; 9 % ; éjection 335 à 68° ; 150 px de haut ; boîte 84×70 px ; armure 5 ; objet créé/posé |
| Légère bas (sol)<br>J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré | **Talon sismique** | talon planté au sol, onde courte au ras du sol qui soulève légèrement ; frappe de zone basse, pas de fissure voyageuse. | talon onde au sol | nom aligné au code : 0,16 / 0,11 / 0,38 s ; 5 % ; éjection 270 à 56° ; 68 px devant ; boîte 62×36 px ; armure 6 ; propulsion avant 110 px/s ; objet créé/posé |
| Aérienne avant<br>J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air | **Marteau de roc** | masse de roche portée vers l'avant en l'air, forte poussée, lent et engagé. | marteau de roc lent | nom aligné au code : 0,16 / 0,12 / 0,38 s ; 9,5 % ; éjection 400 à 32° ; 72 px devant ; boîte 64×54 px ; propulsion avant 170 px/s |
| Aérienne arrière<br>J1 `arrière + F en l'air` · J2 `arrière + Pavé num. 1 en l'air` · Manette stick arrière + X / Carré en l'air | **Coude de rempart** | coude renforcé d'une plaque porté derrière, armure, couvre la retraite sans déplacer Terre. | coude-plaque armuré | nom aligné au code : 0,14 / 0,11 / 0,36 s ; 9,5 % ; éjection 390 à 38° ; 68 px derrière ; boîte 60×54 px ; armure 6 |
| Aérienne haut<br>J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air | **Dalle ascendante** | dalle soulevée au-dessus de la tête qui frappe en montant et reste un instant comme appui ; construction autant qu'attaque. | dalle-appui ascendante | nom aligné au code : 0,14 / 0,12 / 0,36 s ; 8 % ; éjection 385 à 84° ; 164 px de haut ; boîte 104×64 px ; armure 4 |
| Aérienne bas<br>J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air | **Chute d'enclume** | corps-bloc en chute verticale, cratère à l'impact ; très punissable au whiff, aucune diagonale. | enclume verticale cratère | nom aligné au code : 0,16 / 0,14 / 0,46 s ; 10 % ; éjection 425 à -58° ; 12 px sous les pieds ; boîte 60×56 px ; plongeon 920 px/s ; objet créé/posé ; surface créée |
| Spécial neutre<br>J1 `G` · J2 `Pavé num. 2` · Manette B / Rond | **Garde de schiste** | garde armurée frontale brève, absorbe le coup reçu sans reculer, petite poussée en sortie ; vulnérable au grab et dans le dos. Aucun projectile. | garde armurée | nom aligné au code : 0,12 / 0,45 / 0,4 s, recharge 1,7 s ; 11 % ; éjection 470 à 52° ; armure 12 ; enraciné |
| Spécial neutre chargé<br>J1 `G maintenu ≥ 0,35 s puis relâché` · J2 `Pavé num. 2 maintenu ≥ 0,35 s puis relâché` · Manette B / Rond maintenu ≥ 0,35 s puis relâché | **Poing de faille** | charge puis poing planté au sol, fissure qui progresse devant et soulève des plaques ; autre fonction que la garde, pas la même en plus gros. | fissure de plaques | nom aligné au code : 0,12 / 0,38 / 0,46 s, recharge 1,9 s ; 11 % ; éjection 470 à 52° ; armure 10 ; enraciné ; objet créé/posé |
| Spécial avant<br>J1 `avant + G` · J2 `avant + Pavé num. 2` · Manette stick avant + B / Rond | **Rouleau de granit** | boule roulante rapide et armurée, difficile à repousser, pas de changement brusque de direction. | rouleau armuré | nom aligné au code : 0,17 / 0,42 / 0,42 s, recharge 1,6 s ; 13 % ; éjection 460 à 34° ; vitesse 830 px/s ; distance 340 px ; armure 8 |
| Spécial haut (récupération)<br>J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond | **Catapulte tectonique** | plaque triangulaire construite sous les pieds, propulsion diagonale choisie à l'axe, plaque brièvement présente ensuite. | catapulte construite | nom aligné au code : 0,18 / 0,4 / 0,4 s, recharge 1,35 s ; 7 % ; éjection 360 à 62° ; rayon 62 px ; armure 5 ; diagonale choisie à l'axe ; objet créé/posé |
| Spécial bas<br>J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond | **Rempart jaillissant** | rempart de roche qui jaillit du sol devant Terre, obstacle temporaire qui bloque passage et projectiles bas ; se contourne ou se détruit, il ne piège pas tout seul. | rempart obstacle | nom aligné au code : 0,22 / 0,3 / 0,4 s, recharge 2,6 s ; 8 % ; éjection 380 à 65° ; au sol uniquement ; objet créé/posé |
| Ultime (jauge pleine)<br>J1 `T` · J2 `Entrée pavé num. / Pavé num. . / . / Suppr` · Manette Y / Triangle | **Rupture tectonique** | sol fracturé, plaques soulevées qui projettent en hauteur puis retombent ; le terrain garde la trace du climax. | terrain fracturé | nom aligné au code : 0,5 / 1,7 / 0,25 s ; 24 % ; éjection 650 à 84° ; 5 plaques espacées de 140 px |
| Grab<br>J1 `E` · J2 `Pavé num. 5` · Manette LB / L1 | **Saisie de roc** | soulève l'adversaire à bout de bras et le projette haut, lent et puissant, armure pendant la prise. | soulève et projette haut | nom aligné au code : 0,22 / 0,1 / 0,55 s ; 8 % ; éjection 460 à 48° ; portée 64 px ; armure 6 |

## Air — acrobate whiff punish

Grammaire : X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse.

| Input | Attaque | Comportement attendu | Distinction (grille) | Chiffres code actuels (provisoires) |
|---|---|---|---|---|
| Légère neutre (sol)<br>J1 `F` · J2 `Pavé num. 1` · Manette X / Carré | **Pas chassés** | deux coups de pied rapides alternés avec petits changements d'appui latéraux ; le personnage glisse pendant l'enchaînement, sans frapper des poings. | deux coups de pied mobiles | nom aligné au code : 0,06 / 0,08 / 0,11 s ; 2,2 % ; éjection 155 à 38° ; 70 px devant ; boîte 62×40 px ; push +60 ; propulsion avant 270 px/s ‖ 0,08 / 0,09 / 0,22 s ; 4,2 % ; éjection 315 à 46° ; 72 px devant ; boîte 64×46 px ; push +180 ; propulsion avant 340 px/s |
| Légère avant (sol)<br>J1 `avant + F` · J2 `avant + Pavé num. 1` · Manette stick avant + X / Carré | **Fouetté glissé** | glissade basse vers l'avant terminée par un fouetté de jambe, passe sous les coups hauts et punit leur whiff. | glissade basse sous les coups | nom aligné au code : 0,09 / 0,11 / 0,24 s ; 7,2 % ; éjection 342 à 48° ; 96 px devant ; boîte 88×36 px ; push +60 ; propulsion avant 430 px/s |
| Légère haut (sol)<br>J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré | **Flip-kick** | salto arrière, coup de pied ascendant, le corps monte avec le coup ; anti-air acrobatique qui change la position d'Air. | salto coup de pied | nom aligné au code : 0,08 / 0,11 / 0,24 s ; 7,5 % ; éjection 345 à 78° ; 158 px de haut ; boîte 60×72 px ; push +25 ; rebond au contact 420 px/s |
| Légère bas (sol)<br>J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré | **Feinte rasante** | feinte basse en recul puis balayage rasant en retour ; appât de whiff, la frappe ne vient qu'après la tromperie. | feinte puis balayage | nom aligné au code : 0,08 / 0,1 / 0,18 s ; 3,5 % ; éjection 230 à 34° ; 80 px devant ; boîte 74×30 px ; push +120 ; propulsion avant 400 px/s |
| Aérienne avant<br>J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air | **Vol plané** | corps horizontal en vol plané, coup porté devant pendant que la trajectoire se prolonge ; faible éjection, gain de position. | vol plané prolongé | nom aligné au code : 0,07 / 0,16 / 0,25 s ; 5,5 % ; éjection 320 à 40° ; 86 px devant ; boîte 78×46 px ; push +140 ; propulsion avant 320 px/s |
| Aérienne arrière<br>J1 `arrière + F en l'air` · J2 `arrière + Pavé num. 1 en l'air` · Manette stick arrière + X / Carré en l'air | **Ciseaux arrière** | jambes en ciseaux portées derrière en l'air, deux touches brèves, couvre la poursuite en se repositionnant. | ciseaux de jambes | nom aligné au code : 0,08 / 0,2 / 0,27 s ; 3×2 = 6 % ; éjection 180 à 42° ; 76 px derrière ; boîte 68×56 px ; 2 coups ; push +120 ; propulsion avant 170 px/s ; recul propre 320 px/s |
| Aérienne haut<br>J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air | **Rotor de chevilles** | jambes qui tournent au-dessus de la tête, plusieurs petites frappes en juggle. | rotor de jambes | nom aligné au code : 0,07 / 0,34 / 0,22 s ; 1,6×4 = 6,4 % ; éjection 125 à 82° ; 160 px de haut ; boîte 80×84 px ; 4 coups ; push +15 |
| Aérienne bas<br>J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air | **Poche de vide** | poche de vide créée sous Air, chute rapide puis implosion à l'impact qui repousse alentour ; descente trompeuse, pas un météorite. | poche de vide implosive | nom aligné au code : 0,1 / 0,14 / 0,34 s ; 6,5 % ; éjection 370 à -52° ; 12 px sous les pieds ; boîte 56×52 px ; push +40 ; plongeon 780 px/s ; objet créé/posé |
| Spécial neutre<br>J1 `G` · J2 `Pavé num. 2` · Manette B / Rond | **Pas fantôme** | feinte de déplacement, dash court sans dégâts dans la direction de l'axe, annulable en légère pour punir le whiff provoqué ; vulnérable en fin de course. Aucun projectile. | feinte de déplacement | nom aligné au code : 0,05 / 0,21 / 0,26 s, recharge 1,1 s ; 0 % ; éjection 0 à 0° ; vitesse 905 px/s ; distance 190 px ; annulable en cours |
| Spécial neutre chargé<br>J1 `G maintenu ≥ 0,35 s puis relâché` · J2 `Pavé num. 2 maintenu ≥ 0,35 s puis relâché` · Manette B / Rond maintenu ≥ 0,35 s puis relâché | **Vortex de rappel** | charge un vortex qui aspire les adversaires vers le point où Air se tenait, puis les expulse vers le haut au relâchement ; autre fonction que la feinte, pas la même en plus gros. | vortex de rappel | nom aligné au code : 0,1 / 0,38 / 0,42 s, recharge 1,8 s ; 10 % ; éjection 455 à 48° ; objet créé/posé |
| Spécial avant<br>J1 `avant + G` · J2 `avant + Pavé num. 2` · Manette stick avant + B / Rond | **Courant porteur** | courant horizontal d'accélération et de glissade, interruption tôt possible pour changer de trajectoire. | courant annulable | nom aligné au code : 0,09 / 0,42 / 0,34 s, recharge 1,35 s ; 7 % ; éjection 320 à 38° ; vitesse 860 px/s ; distance 365 px ; push +180 ; emporte au contact ; annulable en cours |
| Spécial haut (récupération)<br>J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond | **Sphère rebondissante** | sphère d'air sous les pieds, rebond en diagonale choisie à l'axe, sphère éclatée ensuite. | sphère rebondissante | nom aligné au code : 0,08 / 0,42 / 0,3 s, recharge 1,25 s ; 0 % ; éjection 0 à 90° ; diagonale choisie à l'axe ; objet créé/posé |
| Spécial bas<br>J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond | **Décrochage sous le vent** | fenêtre courte de déviation : un projectile ou un coup au contact est dévié et Air décroche en arrière-haut ; repositionnement, aucune zone posée au sol. | déviation + décrochage | nom aligné au code : 0,06 / 0,22 / 0,34 s, recharge 1,3 s ; 3,5 % ; éjection 305 à 56° ; objet créé/posé |
| Ultime (jauge pleine)<br>J1 `T` · J2 `Entrée pavé num. / Pavé num. . / . / Suppr` · Manette Y / Triangle | **Ouragan** | cyclone mobile qui soulève et transporte latéralement, orientable légèrement ; la conséquence est le déplacement forcé. | cyclone transporteur | nom aligné au code : 0,42 / 2 / 0,25 s ; 2,2 % ; éjection 95 à 52° ; vitesse 205 px/s ; rayon 180 px ; projection finale |
| Grab<br>J1 `E` · J2 `Pavé num. 5` · Manette LB / L1 | **Saisie de brise** | attrape au contact, salto et projection haute ; faible dégâts, position gagnée. | salto projection haute | nom aligné au code : 0,22 / 0,1 / 0,44 s ; 4,5 % ; éjection 400 à 62° ; portée 58 px ; push +80 |

## Foudre — duelliste assassin à marques

Grammaire : ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe.

| Input | Attaque | Comportement attendu | Distinction (grille) | Chiffres code actuels (provisoires) |
|---|---|---|---|---|
| Légère neutre (sol)<br>J1 `F` · J2 `Pavé num. 1` · Manette X / Carré | **Piqûre statique** | une piqûre très rapide à courte portée qui pose une marque ; pas d'enchaînement, le coup vaut par ce qu'il prépare. | piqûre qui marque | nom aligné au code : 0,06 / 0,07 / 0,2 s ; 4,5 % ; éjection 300 à 34° ; 58 px devant ; boîte 50×42 px ; stun 0,12 s ; marque 3,5 s ; propulsion avant 340 px/s |
| Légère avant (sol)<br>J1 `avant + F` · J2 `avant + Pavé num. 1` · Manette stick avant + X / Carré | **Genou-ligne** | genou rectiligne en dash court, micro-stun, consomme l'avantage d'une marque proche pour rester au contact. | genou-dash rectiligne | nom aligné au code : 0,07 / 0,08 / 0,22 s ; 7,2 % ; éjection 368 à 34° ; 70 px devant ; boîte 62×40 px ; stun 0,13 s ; marque 1,8 s ; propulsion avant 460 px/s |
| Légère haut (sol)<br>J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré | **Uppercut flash** | uppercut instantané en ligne brisée, anti-air précis à faible arc ; frappe et disparaît. | uppercut instantané | nom aligné au code : 0,085 / 0,1 / 0,26 s ; 5 % ; éjection 310 à 80° ; 140 px de haut ; boîte 45×52 px ; stun 0,08 s ; rebond au contact 300 px/s |
| Légère bas (sol)<br>J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré | **Balayage de cheville** | balayage sec au ras du sol qui marque la cheville et fait trébucher ; prépare l'exécution par le bas. | balayage qui marque | nom aligné au code : 0,07 / 0,09 / 0,18 s ; 5,5 % ; éjection 300 à 48° ; 70 px devant ; boîte 64×30 px ; stun 0,12 s ; propulsion avant 200 px/s ; objet créé/posé |
| Aérienne avant<br>J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air | **Lance d'éclair** | bras tendu en lance, courte accélération rectiligne en l'air, précision plutôt que masse. | lance rectiligne | nom aligné au code : 0,05 / 0,09 / 0,16 s ; 6 % ; éjection 330 à 36° ; 66 px devant ; boîte 58×36 px ; stun 0,12 s ; marque 2 s ; propulsion avant 430 px/s |
| Aérienne arrière<br>J1 `arrière + F en l'air` · J2 `arrière + Pavé num. 1 en l'air` · Manette stick arrière + X / Carré en l'air | **Talon d'afterimage** | talon porté derrière, afterimage laissée sur place pendant que Foudre avance ; couvre la poursuite en trompant l'œil. | talon + afterimage | nom aligné au code : 0,06 / 0,09 / 0,2 s ; 6,5 % ; éjection 350 à 40° ; 62 px derrière ; boîte 54×44 px ; stun 0,14 s ; propulsion avant 260 px/s ; recul propre 460 px/s |
| Aérienne haut<br>J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air | **Fourche du ciel** | éclair fourchu au-dessus de la tête, branches brèves qui marquent ce qu'elles touchent. | fourche qui marque | nom aligné au code : 0,06 / 0,24 / 0,18 s ; 2×3 = 6 % ; éjection 150 à 80° ; 154 px de haut ; boîte 84×68 px ; 3 coups ; stun 0,08 s ; marque 2,5 s |
| Aérienne bas<br>J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air | **Plongeon électrique** | plongeon rectiligne, ligne électrique éphémère derrière la trajectoire, micro-stun à l'impact. | plongeon rectiligne | nom aligné au code : 0,08 / 0,11 / 0,28 s ; 7,5 % ; éjection 385 à -58° ; 10 px sous les pieds ; boîte 52×50 px ; stun 0,14 s ; plongeon 840 px/s ; objet créé/posé |
| Spécial neutre<br>J1 `G` · J2 `Pavé num. 2` · Manette B / Rond | **Verrouillage** | marquage direct à portée moyenne, ligne instantanée sans projectile voyageant ; touche : marque posée ; rate : télégraphe punissable. Dégâts faibles, fonction pure. | marquage direct | nom aligné au code : 0,14 / 0,08 / 0,34 s, recharge 0,95 s ; 4,5 % ; éjection 240 à 35° ; portée 430 px ; stun 0,14 s ; marque 4,5 s |
| Spécial neutre chargé<br>J1 `G maintenu ≥ 0,35 s puis relâché` · J2 `Pavé num. 2 maintenu ≥ 0,35 s puis relâché` · Manette B / Rond maintenu ≥ 0,35 s puis relâché | **Exécution en chaîne** | charge puis décharge qui saute entre les cibles marquées et consomme les marques ; sans marque, presque rien. Autre fonction que le verrouillage, pas le même en plus gros. | exécution sur marques | nom aligné au code : 0,16 / 0,22 / 0,4 s, recharge 1,7 s ; 9 % ; éjection 360 à 42° ; portée 680 px ; stun 0,22 s ; stun max 0,35 s |
| Spécial avant<br>J1 `avant + G` · J2 `avant + Pavé num. 2` · Manette stick avant + B / Rond | **Double impulsion** | dash rectiligne puis deuxième direction choisie dans une courte fenêtre, chaque impulsion touche une fois. | double dash dirigé | nom aligné au code : 0,07 / 0,16 / 0,34 s, recharge 1,35 s ; 6 % ; éjection 340 à 38° ; vitesse 980 px/s ; distance 175 px ; 2e impulsion 175 px ; stun 0,14 s ; marque 1,5 s |
| Spécial haut (récupération)<br>J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond | **Arc de retour** | disparition brève, réapparition au bout d'un trajet électrique choisi à l'axe, correction légère une fois. | téléportation | nom aligné au code : 0,09 / 0,14 / 0,4 s, recharge 1,55 s ; 0 % ; éjection 0 à 90° ; distance 550 px ; direction choisie, correction unique |
| Spécial bas<br>J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond | **Court-circuit** | décharge courte au sol devant Foudre ; sur un adversaire marqué, micro-stun et marque consommée ; sans marque, simple étincelle. Aucune balise posée. | court-circuit sur marque | nom aligné au code : 0,14 / 0,24 / 0,32 s, recharge 2 s ; 4 % ; éjection 300 à 50° ; au sol uniquement ; objet créé/posé |
| Ultime (jauge pleine)<br>J1 `T` · J2 `Entrée pavé num. / Pavé num. . / . / Suppr` · Manette Y / Triangle | **Réseau d'orage** | marque l'adversaire, réseau d'arcs télégraphié, décharge puissante qui suit les marques ; le climax paie la préparation. | réseau de marques | nom aligné au code : 0,45 / 0,85 / 0,25 s ; 26 % ; éjection 590 à 48° ; portée 780 px ; stun 0,35 s ; marque 5 s |
| Grab<br>J1 `E` · J2 `Pavé num. 5` · Manette LB / L1 | **Saisie éclair** | saisie rapide au contact, marque posée et projection immédiate. | marque + projection | nom aligné au code : 0,22 / 0,1 / 0,4 s ; 5 % ; éjection 410 à 42° ; portée 46 px ; stun 0,16 s ; marque 2,5 s |

## Glace — trappeur de zone

Grammaire : ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme.

| Input | Attaque | Comportement attendu | Distinction (grille) | Chiffres code actuels (provisoires) |
|---|---|---|---|---|
| Légère neutre (sol)<br>J1 `F` · J2 `Pavé num. 1` · Manette X / Carré | **Pique de givre** | une pique unique vers l'avant, slow et jauge de gel ; pas d'enchaînement, le coup installe le piège. | pique qui ralentit | nom aligné au code : 0,1 / 0,09 / 0,32 s ; 6 % ; éjection 335 à 40° ; 72 px devant ; boîte 64×46 px ; slow ×0,6 1 s ; +15 jauge de gel ; propulsion avant 270 px/s |
| Légère avant (sol)<br>J1 `avant + F` · J2 `avant + Pavé num. 1` · Manette stick avant + X / Carré | **Lance cristalline** | lance de glace longue en ligne droite, portée maximale, récupération lente ; tient la zone à distance. | lance longue qui tient la zone | nom aligné au code : 0,15 / 0,1 / 0,34 s ; 8 % ; éjection 360 à 36° ; 108 px devant ; boîte 100×24 px ; slow ×0,65 1 s ; +18 jauge de gel ; propulsion avant 170 px/s |
| Légère haut (sol)<br>J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré | **Éclats en éventail** | éclats projetés en éventail vers le haut, couvre l'approche aérienne en zone plutôt qu'en colonne. | éclats en éventail | nom aligné au code : 0,13 / 0,28 / 0,3 s ; 2,3×3 = 6,9 % ; éjection 150 à 78° ; 156 px de haut ; boîte 80×72 px ; 3 coups ; slow ×0,7 0,8 s ; +6 jauge de gel |
| Légère bas (sol)<br>J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré | **Crochet de givre** | crochet bas qui attrape la cheville et tire l'adversaire vers la zone gelée, slow à l'appui. | crochet qui tire vers la zone | nom aligné au code : 0,13 / 0,11 / 0,32 s ; 6 % ; éjection 305 à 46° ; 74 px devant ; boîte 68×32 px ; slow ×0,6 1,1 s ; +16 jauge de gel ; attire 200 px/s ; propulsion avant 150 px/s ; surface créée |
| Aérienne avant<br>J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air | **Éclat frontal** | cristal porté devant en l'air, brisé au contact en éclats ralentissants. | cristal brisé au contact | nom aligné au code : 0,1 / 0,12 / 0,28 s ; 6,5 % ; éjection 315 à 36° ; 78 px devant ; boîte 70×48 px ; slow ×0,65 0,9 s ; +14 jauge de gel ; propulsion avant 240 px/s ; objet créé/posé |
| Aérienne arrière<br>J1 `arrière + F en l'air` · J2 `arrière + Pavé num. 1 en l'air` · Manette stick arrière + X / Carré en l'air | **Bouclier brisé** | plaque de glace portée derrière qui se brise en éclats sur le poursuivant ; couvre la retraite, Glace recule. | plaque brisée en éclats | nom aligné au code : 0,11 / 0,12 / 0,3 s ; 7,5 % ; éjection 352 à 40° ; 78 px derrière ; boîte 70×62 px ; slow ×0,65 0,9 s ; +14 jauge de gel ; armure 5 ; propulsion avant 130 px/s ; objet créé/posé |
| Aérienne haut<br>J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air | **Couronne d'icicles** | pointes en couronne autour de la tête vers le haut, multi-hit bref, jauge de gel. | couronne de pointes | nom aligné au code : 0,11 / 0,2 / 0,28 s ; 3×2 = 6 % ; éjection 160 à 82° ; 164 px de haut ; boîte 88×80 px ; 2 coups ; slow ×0,7 0,8 s ; +7 jauge de gel |
| Aérienne bas<br>J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air | **Chute de stalactite** | plongeon pointe verticale au point d'impact, courte surface gelée créée au sol. | stalactite + surface gelée | nom aligné au code : 0,14 / 0,14 / 0,36 s ; 9 % ; éjection 385 à -58° ; 12 px sous les pieds ; boîte 54×54 px ; slow ×0,6 1 s ; +16 jauge de gel ; plongeon 860 px/s ; objet créé/posé ; surface créée |
| Spécial neutre<br>J1 `G` · J2 `Pavé num. 2` · Manette B / Rond | **Aiguille de givre** | projectile fin et rapide en ligne droite, faibles dégâts, fort slow et jauge de gel ; l'outil de zone à distance. | aiguille de zone | nom aligné au code : 0,12 / 0,08 / 0,3 s, recharge 0,85 s ; 5,5 % ; éjection 265 à 34° ; vitesse 820 px/s ; rayon 9 px ; vie 1,1 s ; slow ×0,55 1,5 s ; +26 jauge de gel ; objet créé/posé |
| Spécial neutre chargé<br>J1 `G maintenu ≥ 0,35 s puis relâché` · J2 `Pavé num. 2 maintenu ≥ 0,35 s puis relâché` · Manette B / Rond maintenu ≥ 0,35 s puis relâché | **Prison cristalline** | projectile lent qui enferme brièvement dans un cristal si la charge suffit, immobilisation courte ; autre fonction que l'aiguille, pas la même en plus gros. | prison cristalline | nom aligné au code : 0,16 / 0,1 / 0,4 s, recharge 2 s ; 7 % ; éjection 210 à 42° ; vitesse 400 px/s ; rayon 17 px ; vie 1,25 s ; slow ×0,5 1,6 s ; +30 jauge de gel ; prison 0,35-0,75 s si charge suffisante |
| Spécial avant<br>J1 `avant + G` · J2 `avant + Pavé num. 2` · Manette stick avant + B / Rond | **Patin de banquise** | glissade rapide sur glace créée sous les pieds, correction légère, interruption par attaque ; la surface reste derrière. | patin sur glace créée | nom aligné au code : 0,11 / 0,4 / 0,34 s, recharge 1,5 s ; 8,5 % ; éjection 338 à 30° ; vitesse 790 px/s ; distance 305 px ; slow ×0,6 1,2 s ; +20 jauge de gel ; annulable en cours ; surface créée |
| Spécial haut (récupération)<br>J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond | **Rebond de cristal** | disque de glace sous les pieds brisé d'un talon, propulsion diagonale choisie, disque brièvement plateforme. | disque-plateforme brisé | nom aligné au code : 0,12 / 0,42 / 0,34 s, recharge 1,4 s ; 5 % ; éjection 305 à 55° ; rayon 54 px ; slow ×0,65 0,9 s ; +12 jauge de gel ; diagonale choisie à l'axe ; objet créé/posé |
| Spécial bas<br>J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond | **Plaque gelée** | zone rectangulaire gelée posée au sol, les adversaires y perdent adhérence et accélération ; bord dessiné exact, durée lisible. | plaque gelée | nom aligné au code : 0,18 / 0,3 / 0,38 s, recharge 2,6 s ; 0 % ; éjection 0 à 30° ; au sol uniquement ; surface créée |
| Ultime (jauge pleine)<br>J1 `T` · J2 `Entrée pavé num. / Pavé num. . / . / Suppr` · Manette Y / Triangle | **Glacier** | vague de glace au sol, surfaces gelées et cristaux surgissant, ralentissement puis projection à la brisure ; le terrain reste piégé après le climax. | glacier piégeant | nom aligné au code : 0,48 / 1,7 / 0,25 s ; 10 % ; éjection 350 à 28° ; vitesse 335 px/s ; taille 155×125 px ; vie 1,7 s ; slow ×0,45 2,2 s ; +24 jauge de gel ; push +60 ; projection finale |
| Grab<br>J1 `E` · J2 `Pavé num. 5` · Manette LB / L1 | **Saisie de givre** | prise gelée au contact, projection et forte jauge de gel. | prise gelée + jauge | nom aligné au code : 0,22 / 0,1 / 0,5 s ; 6 % ; éjection 410 à 45° ; portée 58 px ; slow ×0,6 1 s ; +22 jauge de gel |

## Grille de distinctivité (source)

Lecture par ligne : au même input, les six actions doivent se
distinguer par la fonction et la silhouette, sans la couleur. Un mot
ou une courte locution par case, le détail est dans les sections
par élément.

| Input | Feu | Eau | Terre | Air | Foudre | Glace |
|---|---|---|---|---|---|---|
| Légère neutre | combo de boxe 3 coups | redirection en 2 paumes | coup de masse unique | deux coups de pied mobiles | piqûre qui marque | pique qui ralentit |
| Légère avant | crochet plongeant engagé | fouet qui tire vers soi | épaule armurée qui avance | glissade basse sous les coups | genou-dash rectiligne | lance longue qui tient la zone |
| Légère haut | uppercut colonne de flamme | boucle qui soulève et dépose | bloc extrait en diagonale | salto coup de pied | uppercut instantané | éclats en éventail |
| Légère bas | balayage à pivot | crochet de cheville qui tire | talon onde au sol | feinte puis balayage | balayage qui marque | crochet qui tire vers la zone |
| Aérienne avant | genou comète | ruban qui pousse en arc | marteau de roc lent | vol plané prolongé | lance rectiligne | cristal brisé au contact |
| Aérienne arrière | talon qui propulse en avant | reflux pivotant | coude-plaque armuré | ciseaux de jambes | talon + afterimage | plaque brisée en éclats |
| Aérienne haut | double coude de boxe | éventail de jets | dalle-appui ascendante | rotor de jambes | fourche qui marque | couronne de pointes |
| Aérienne bas | météore diagonal rebondissant | masse qui éclate latéral | enclume verticale cratère | poche de vide implosive | plongeon rectiligne | stalactite + surface gelée |
| Spécial neutre | projectile explosif | lasso de saisie | garde armurée | feinte de déplacement | marquage direct | aiguille de zone |
| Spécial neutre chargé | cône maintenu | nœud qui attire puis expulse | fissure de plaques | vortex de rappel | exécution sur marques | prison cristalline |
| Spécial avant | bélier explosif | surf emportant | rouleau armuré | courant annulable | double dash dirigé | patin sur glace créée |
| Spécial haut | réacteur offensif | bulle flottante pilotée | catapulte construite | sphère rebondissante | téléportation | disque-plateforme brisé |
| Spécial bas | contre-ignition | courant déviant posé | rempart obstacle | déviation + décrochage | court-circuit sur marque | plaque gelée |
| Ultime | comète traversante | vague emportante | terrain fracturé | cyclone transporteur | réseau de marques | glacier piégeant |
| Grab | saisie + projection brûlante | projection en arc reposée | soulève et projette haut | salto projection haute | marque + projection | prise gelée + jauge |

## Distinctivité au même input (contrôle par lot)

Pour chaque input, les six actions doivent se distinguer par la
fonction et la silhouette, en silhouette pure et en niveaux de gris,
sans la couleur. C'est ce tableau, avec la planche contact du lot
(anticipation / frappe / impact / récupération), qui sert de
contrôle avant intégration.

### Légère neutre (sol) — J1 `F` · J2 `Pavé num. 1` · Manette X / Carré

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Jab – Cross – Crochet** | combo de boxe 3 coups | enchaînement de boxe en trois coups, jab rapide, cross direct, crochet qui éjecte ; Feu avance à chaque coup et reste au contact. C'est le seul vrai combo de légère neutre du roster. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Paumes de redirection** | redirection en 2 paumes | deux paumes, la première dévie, la seconde déplace l'adversaire et le repose devant Eau ; faible éjection, le gain est la position, pas les dégâts. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Coup de masse** | coup de masse unique | un seul coup lourd descendant devant, armure courte, forte poussée ; aucun enchaînement, le rythme est celui du colosse. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Pas chassés** | deux coups de pied mobiles | deux coups de pied rapides alternés avec petits changements d'appui latéraux ; le personnage glisse pendant l'enchaînement, sans frapper des poings. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Piqûre statique** | piqûre qui marque | une piqûre très rapide à courte portée qui pose une marque ; pas d'enchaînement, le coup vaut par ce qu'il prépare. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Pique de givre** | pique qui ralentit | une pique unique vers l'avant, slow et jauge de gel ; pas d'enchaînement, le coup installe le piège. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Légère avant (sol) — J1 `avant + F` · J2 `avant + Pavé num. 1` · Manette stick avant + X / Carré

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Crochet plongeant** | crochet plongeant engagé | pas engagé vers l'avant et crochet descendant en diagonale, pression horizontale ; le poids part devant, le whiff laisse Feu exposé à bout portant. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Fouet d'amarre** | fouet qui tire vers soi | ruban d'eau lancé devant qui s'enroule et tire l'adversaire vers Eau, comme une amarre ; portée longue, dégâts faibles. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Épaule de carrière** | épaule armurée qui avance | charge courte épaule en avant, plaque de roche devant le corps, gagne du terrain sans reculer. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Fouetté glissé** | glissade basse sous les coups | glissade basse vers l'avant terminée par un fouetté de jambe, passe sous les coups hauts et punit leur whiff. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Genou-ligne** | genou-dash rectiligne | genou rectiligne en dash court, micro-stun, consomme l'avantage d'une marque proche pour rester au contact. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Lance cristalline** | lance longue qui tient la zone | lance de glace longue en ligne droite, portée maximale, récupération lente ; tient la zone à distance. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Légère haut (sol) — J1 `Z + F` · J2 `↑ + Pavé num. 1` · Manette stick haut + X / Carré

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Uppercut du phénix** | uppercut colonne de flamme | uppercut vertical corps ramassé puis détendu, courte colonne de flamme au-dessus du poing, anti-air qui lance l'adversaire en l'air pour la poursuite. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Boucle ascendante** | boucle qui soulève et dépose | ruban en boucle au-dessus de la tête qui soulève l'adversaire et le dépose en l'air, prêt à être redirigé. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Extraction oblique** | bloc extrait en diagonale | arrache un bloc du sol en diagonale haut-avant, anti-air de constructeur ; la masse monte en biais, pas en colonne. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Flip-kick** | salto coup de pied | salto arrière, coup de pied ascendant, le corps monte avec le coup ; anti-air acrobatique qui change la position d'Air. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Uppercut flash** | uppercut instantané | uppercut instantané en ligne brisée, anti-air précis à faible arc ; frappe et disparaît. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Éclats en éventail** | éclats en éventail | éclats projetés en éventail vers le haut, couvre l'approche aérienne en zone plutôt qu'en colonne. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Légère bas (sol) — J1 `S + F` · J2 `↓ + Pavé num. 1` · Manette stick bas + X / Carré

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Balayage à pivot** | balayage à pivot | pivot bas sur un pied, jambe qui balaie au ras du sol et replace Feu face à l'adversaire ; frappe basse de pression, pas un projectile au sol. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Crochet de cheville** | crochet de cheville qui tire | ruban bas qui attrape la cheville et tire les pieds, l'adversaire glisse vers Eau au ras du sol. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Talon sismique** | talon onde au sol | talon planté au sol, onde courte au ras du sol qui soulève légèrement ; frappe de zone basse, pas de fissure voyageuse. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Feinte rasante** | feinte puis balayage | feinte basse en recul puis balayage rasant en retour ; appât de whiff, la frappe ne vient qu'après la tromperie. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Balayage de cheville** | balayage qui marque | balayage sec au ras du sol qui marque la cheville et fait trébucher ; prépare l'exécution par le bas. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Crochet de givre** | crochet qui tire vers la zone | crochet bas qui attrape la cheville et tire l'adversaire vers la zone gelée, slow à l'appui. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Aérienne avant — J1 `F en l'air` · J2 `Pavé num. 1 en l'air` · Manette X / Carré en l'air

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Genou comète** | genou comète | genou avant en l'air avec courte accélération, poursuite et fin de combo aérien. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Ruban de marée** | ruban qui pousse en arc | large ruban courbe devant en l'air, interception qui pousse l'adversaire en arc plutôt qu'elle ne l'éjecte droit. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Marteau de roc** | marteau de roc lent | masse de roche portée vers l'avant en l'air, forte poussée, lent et engagé. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Vol plané** | vol plané prolongé | corps horizontal en vol plané, coup porté devant pendant que la trajectoire se prolonge ; faible éjection, gain de position. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Lance d'éclair** | lance rectiligne | bras tendu en lance, courte accélération rectiligne en l'air, précision plutôt que masse. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Éclat frontal** | cristal brisé au contact | cristal porté devant en l'air, brisé au contact en éclats ralentissants. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Aérienne arrière — J1 `arrière + F en l'air` · J2 `arrière + Pavé num. 1 en l'air` · Manette stick arrière + X / Carré en l'air

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Talon rétropropulsé** | talon qui propulse en avant | talon porté derrière, l'explosion repousse le poursuivant et propulse Feu vers l'avant. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Reflux pivotant** | reflux pivotant | pivot en l'air, vague portée derrière qui repousse le poursuivant pendant qu'Eau se repositionne. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Coude de rempart** | coude-plaque armuré | coude renforcé d'une plaque porté derrière, armure, couvre la retraite sans déplacer Terre. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Ciseaux arrière** | ciseaux de jambes | jambes en ciseaux portées derrière en l'air, deux touches brèves, couvre la poursuite en se repositionnant. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Talon d'afterimage** | talon + afterimage | talon porté derrière, afterimage laissée sur place pendant que Foudre avance ; couvre la poursuite en trompant l'œil. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Bouclier brisé** | plaque brisée en éclats | plaque de glace portée derrière qui se brise en éclats sur le poursuivant ; couvre la retraite, Glace recule. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Aérienne haut — J1 `Z + F en l'air` · J2 `↑ + Pavé num. 1 en l'air` · Manette stick haut + X / Carré en l'air

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Double coude ascendant** | double coude de boxe | deux coudes alternés vers le haut en l'air, juggle court au-dessus de la tête, rythme de boxe plutôt qu'arc élémentaire. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Éventail de jets** | éventail de jets | plusieurs jets vers le haut en éventail, maintient l'adversaire en juggle et couvre l'approche aérienne. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Dalle ascendante** | dalle-appui ascendante | dalle soulevée au-dessus de la tête qui frappe en montant et reste un instant comme appui ; construction autant qu'attaque. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Rotor de chevilles** | rotor de jambes | jambes qui tournent au-dessus de la tête, plusieurs petites frappes en juggle. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Fourche du ciel** | fourche qui marque | éclair fourchu au-dessus de la tête, branches brèves qui marquent ce qu'elles touchent. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Couronne d'icicles** | couronne de pointes | pointes en couronne autour de la tête vers le haut, multi-hit bref, jauge de gel. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Aérienne bas — J1 `S + F en l'air` · J2 `↓ + Pavé num. 1 en l'air` · Manette stick bas + X / Carré en l'air

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Météore** | météore diagonal rebondissant | chute diagonale avant-bas corps pointé, rebond au contact d'un adversaire, petite explosion à l'atterrissage ; trajectoire engagée, pas verticale. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Marteau liquide** | masse qui éclate latéral | masse d'eau compacte vers le bas qui éclate latéralement à l'impact et déplace ce qu'elle touche. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Chute d'enclume** | enclume verticale cratère | corps-bloc en chute verticale, cratère à l'impact ; très punissable au whiff, aucune diagonale. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Poche de vide** | poche de vide implosive | poche de vide créée sous Air, chute rapide puis implosion à l'impact qui repousse alentour ; descente trompeuse, pas un météorite. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Plongeon électrique** | plongeon rectiligne | plongeon rectiligne, ligne électrique éphémère derrière la trajectoire, micro-stun à l'impact. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Chute de stalactite** | stalactite + surface gelée | plongeon pointe verticale au point d'impact, courte surface gelée créée au sol. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Spécial neutre — J1 `G` · J2 `Pavé num. 2` · Manette B / Rond

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Boule ardente** | projectile explosif | projectile rapide né à la main, explose au contact, courte brûlure ; l'outil d'approche à distance du rushdown. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Lasso de courant** | lasso de saisie | lasso liquide lancé devant ; accroche un bord de plateforme : balancement ; touche un adversaire : il est tiré et projeté. Pas un projectile de dégâts, un outil de saisie à distance. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Garde de schiste** | garde armurée | garde armurée frontale brève, absorbe le coup reçu sans reculer, petite poussée en sortie ; vulnérable au grab et dans le dos. Aucun projectile. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Pas fantôme** | feinte de déplacement | feinte de déplacement, dash court sans dégâts dans la direction de l'axe, annulable en légère pour punir le whiff provoqué ; vulnérable en fin de course. Aucun projectile. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Verrouillage** | marquage direct | marquage direct à portée moyenne, ligne instantanée sans projectile voyageant ; touche : marque posée ; rate : télégraphe punissable. Dégâts faibles, fonction pure. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Aiguille de givre** | aiguille de zone | projectile fin et rapide en ligne droite, faibles dégâts, fort slow et jauge de gel ; l'outil de zone à distance. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Spécial neutre chargé — J1 `G maintenu ≥ 0,35 s puis relâché` · J2 `Pavé num. 2 maintenu ≥ 0,35 s puis relâché` · Manette B / Rond maintenu ≥ 0,35 s puis relâché

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Souffle du dragon** | cône maintenu | cône de flammes maintenu devant Feu, portée croissante avec la charge, peu mobile pendant ; autre fonction que la boule, pas la même en plus gros. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Nœud de marée** | nœud qui attire puis expulse | charge un nœud de courant qui attire les proches puis les expulse dans la direction choisie au relâchement ; fonction inverse du lasso, pas le même coup en plus gros. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Poing de faille** | fissure de plaques | charge puis poing planté au sol, fissure qui progresse devant et soulève des plaques ; autre fonction que la garde, pas la même en plus gros. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Vortex de rappel** | vortex de rappel | charge un vortex qui aspire les adversaires vers le point où Air se tenait, puis les expulse vers le haut au relâchement ; autre fonction que la feinte, pas la même en plus gros. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Exécution en chaîne** | exécution sur marques | charge puis décharge qui saute entre les cibles marquées et consomme les marques ; sans marque, presque rien. Autre fonction que le verrouillage, pas le même en plus gros. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Prison cristalline** | prison cristalline | projectile lent qui enferme brièvement dans un cristal si la charge suffit, immobilisation courte ; autre fonction que l'aiguille, pas la même en plus gros. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Spécial avant — J1 `avant + G` · J2 `avant + Pavé num. 2` · Manette stick avant + B / Rond

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Bélier pyrotechnique** | bélier explosif | propulsion horizontale très rapide terminée par une explosion, entrée en pression ou fin de combo. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Surf** | surf emportant | vague glissante horizontale, trajectoire ondulante, adversaire emporté brièvement dans le courant. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Rouleau de granit** | rouleau armuré | boule roulante rapide et armurée, difficile à repousser, pas de changement brusque de direction. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Courant porteur** | courant annulable | courant horizontal d'accélération et de glissade, interruption tôt possible pour changer de trajectoire. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Double impulsion** | double dash dirigé | dash rectiligne puis deuxième direction choisie dans une courte fenêtre, chaque impulsion touche une fois. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Patin de banquise** | patin sur glace créée | glissade rapide sur glace créée sous les pieds, correction légère, interruption par attaque ; la surface reste derrière. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Spécial haut (récupération) — J1 `Z + G` · J2 `↑ + Pavé num. 2` · Manette stick haut + B / Rond

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Réacteur inversé** | réacteur offensif | explosion vers le bas qui propulse Feu en haut ou en diagonale choisie à l'axe, souffle brûlant en dessous ; récupération offensive, difficile à corriger. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Bulle de flottaison** | bulle flottante pilotée | bulle sous les pieds qui monte lentement et se pilote, puis éclate ; récupération flottante, lisible et vulnérable, aucune impulsion. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Catapulte tectonique** | catapulte construite | plaque triangulaire construite sous les pieds, propulsion diagonale choisie à l'axe, plaque brièvement présente ensuite. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Sphère rebondissante** | sphère rebondissante | sphère d'air sous les pieds, rebond en diagonale choisie à l'axe, sphère éclatée ensuite. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Arc de retour** | téléportation | disparition brève, réapparition au bout d'un trajet électrique choisi à l'axe, correction légère une fois. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Rebond de cristal** | disque-plateforme brisé | disque de glace sous les pieds brisé d'un talon, propulsion diagonale choisie, disque brièvement plateforme. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Spécial bas — J1 `S + G` · J2 `↓ + Pavé num. 2` · Manette stick bas + B / Rond

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Contre-ignition** | contre-ignition | garde brève au sol ; si un coup ou un projectile touche pendant la fenêtre, Feu explose en riposte vers l'avant. Rien ne touche : whiff long et punissable. Aucun piège posé. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Détournement de courant** | courant déviant posé | courant posé au sol qui dévie les trajectoires : les adversaires y sont poussés dans le sens du courant, Eau y glisse et change de direction. Surface de déplacement, pas de friction. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Rempart jaillissant** | rempart obstacle | rempart de roche qui jaillit du sol devant Terre, obstacle temporaire qui bloque passage et projectiles bas ; se contourne ou se détruit, il ne piège pas tout seul. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Décrochage sous le vent** | déviation + décrochage | fenêtre courte de déviation : un projectile ou un coup au contact est dévié et Air décroche en arrière-haut ; repositionnement, aucune zone posée au sol. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Court-circuit** | court-circuit sur marque | décharge courte au sol devant Foudre ; sur un adversaire marqué, micro-stun et marque consommée ; sans marque, simple étincelle. Aucune balise posée. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Plaque gelée** | plaque gelée | zone rectangulaire gelée posée au sol, les adversaires y perdent adhérence et accélération ; bord dessiné exact, durée lisible. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Ultime (jauge pleine) — J1 `T` · J2 `Entrée pavé num. / Pavé num. . / . / Suppr` · Manette Y / Triangle

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Phénix** | comète traversante | comète de feu qui traverse une partie de l'arène puis explose en éventail ; mise en scène courte, conséquence immédiate. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Raz-de-marée** | vague emportante | énorme vague qui traverse l'arène dans la direction choisie, adversaires emportés puis projetés. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Rupture tectonique** | terrain fracturé | sol fracturé, plaques soulevées qui projettent en hauteur puis retombent ; le terrain garde la trace du climax. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Ouragan** | cyclone transporteur | cyclone mobile qui soulève et transporte latéralement, orientable légèrement ; la conséquence est le déplacement forcé. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Réseau d'orage** | réseau de marques | marque l'adversaire, réseau d'arcs télégraphié, décharge puissante qui suit les marques ; le climax paie la préparation. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Glacier** | glacier piégeant | vague de glace au sol, surfaces gelées et cristaux surgissant, ralentissement puis projection à la brisure ; le terrain reste piégé après le climax. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

### Grab — J1 `E` · J2 `Pavé num. 5` · Manette LB / L1

| Élément | Attaque | Distinction | Comportement attendu | Grammaire |
|---|---|---|---|---|
| **Feu** | **Saisie brûlante** | saisie + projection brûlante | agrippe au contact, coup rapproché et projection avant avec brûlure. | diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées. |
| **Eau** | **Saisie de courant** | projection en arc reposée | bras enroulé de courant, l'adversaire est projeté en arc et reposé là où Eau veut le reprendre. | courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose. |
| **Terre** | **Saisie de roc** | soulève et projette haut | soulève l'adversaire à bout de bras et le projette haut, lent et puissant, armure pendant la prise. | triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde. |
| **Air** | **Saisie de brise** | salto projection haute | attrape au contact, salto et projection haute ; faible dégâts, position gagnée. | X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse. |
| **Foudre** | **Saisie éclair** | marque + projection | saisie rapide au contact, marque posée et projection immédiate. | ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe. |
| **Glace** | **Saisie de givre** | prise gelée + jauge | prise gelée au contact, projection et forte jauge de gel. | ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme. |

## Dix conditions de validation

Une attaque n'est intégrée que si les dix conditions tiennent,
vérifiées sur planche contact anticipation / frappe / impact /
récupération, en silhouette pure, en niveaux de gris et à 50 %.

1. **Correspondance** : le mouvement montré est celui décrit dans
   cette source, nom et identité compris ; écart nommé, pas toléré.
2. **Distinctivité au même input** : les six actions de la ligne se
   distinguent en silhouette pure et en niveaux de gris, sans la
   couleur (grille ci-dessus).
3. **Direction lisible** : sur la frame de frappe, on voit où le coup
   va et ce qu'il couvre, sans connaître le jeu.
4. **Forme = hitbox** : la forme principale épouse la zone
   dangereuse réelle ; bord dessiné = bord dangereux, portée
   incluse.
5. **Anticipation honnête** : le télégraphe tient dans le startup,
   annonce la bonne direction et ne promet ni plus ni moins de
   temps qu'il n'y en a.
6. **Corps attaché** : aucun membre détaché, flottant ou traversant
   le corps ; la chaîne bassin → torse → membre se lit à chaque
   phase.
7. **Pas d'image statique** : aucun effet-image agrandi, aucune
   forme figée translatée ; la traînée, quand il y en a une, est
   opposée au déplacement et née au membre ou à la main.
8. **Fonction visible** : on distingue à l'œil un projectile, une
   garde, une feinte, un marquage, une construction et un piège ;
   la fonction décrite est celle qu'on voit.
9. **Whiff et récupération lisibles** : la phase de raté et la
   récupération montrent l'exposition réelle ; un coup punissable
   a l'air punissable.
10. **Aucune écriture superflue** : pas de libellé, d'icône ou de
    texte en combat pour expliquer ce que la forme doit dire seule.

## Limite d'équilibrage

Cette source fixe les identités, les noms et les comportements.
Elle ne fixe **aucun chiffre** : dégâts, startup, actif,
récupération, éjection, portées et durées de statut restent à
définir à l'implémentation, puis à mesurer en jeu (seuils
d'éjection, punition de whiff, taux de marque convertie, temps de
contrôle de zone) avant tout ajustement.

Les chiffres présents dans `src/elements.js` au moment de la
transcription sont ceux des anciens kits, hérités input par input.
Tant qu'un nom du code ne correspond pas au nom de cette source, ses
chiffres sont un point de départ provisoire pour le même input, pas
la validation de la nouvelle attaque. On ne modifie jamais une
description pour justifier un chiffre hérité : on implémente le
comportement, on mesure, puis on équilibre.

---

État de migration des chiffres à la génération : 90/90 noms alignés au code, 0/90 hérités de l'ancien kit (même input), 0/90 non migrés.
