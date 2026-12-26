# Moveset de Wez (chat ChatGPT, reçu le 2026-12-26)

Base de conception fournie par Wez, à rechanger si besoin. Principe : un élément modifie la manière de se déplacer, de toucher l'adversaire et de contrôler l'arène, pas seulement la couleur des dégâts. Références : Rivals of Aether (terrain modifiable, pièges, flaques, courants, glace), Smash (double impulsion Pikachu, grappin, téléport), Avatar (grammaires gestuelles : feu direct explosif, eau fluide adaptable, terre lourde ancrée, air circulaire évasif), Genshin (réactions élémentaires).

Structure par élément (14 coups, 84 au total) : 4 légères au sol (neutre, avant, haut, bas), 4 aériennes (avant, arrière, haut, bas), 5 spéciaux (neutre, neutre chargé, avant, haut, bas), 1 ultime. Descriptions = comportement attendu, dégâts/durées à convertir en paramètres mesurables (startup, active, recovery, knockback, momentum, statut, interaction). Éviter les immobilisations trop longues qui suppriment le contre-jeu.

## Identités
- Feu : agressivité et propulsion. Combos rapides, explosions, accélérations brutales, brûlures, recul de ses propres explosions, pression constante.
- Eau : fluidité et déplacement de l'adversaire. Fouets, courants, projections, glissades, grappins liquides, contrôle des trajectoires.
- Terre : résistance et contrôle du terrain. Armure, rochers, failles, obstacles, tremblements, pièges. Lent, difficile à interrompre.
- Air : mobilité et contrôle des vecteurs. Rafales, déviations, changements de direction, courants porteurs, déplacements aériens. Évite les échanges frontaux.
- Foudre : vitesse et précision. Impulsions, marques électriques, arcs conducteurs, attaques instantanées, relais. Dangereux quand ses trajectoires sont préparées.
- Glace : piégeage et modification des surfaces. Cristaux, ralentissement, patinage, surfaces gelées, brisures. Prépare le terrain, réduit les déplacements adverses.

## Feu
- Neutre — Enchaînement incandescent : deux poings rapides puis petit impact explosif, démarre un combo.
- Avant — Poing de fournaise : poing direct + petite propulsion avant, repousse horizontalement.
- Haut — Uppercut embrasé : uppercut + arc de flamme, lance en l'air.
- Bas — Balayage de braises : balayage au sol, mince traînée de feu devant, touche au ras du sol.
- Aérien avant — Genou comète : genou avant + courte accélération, poursuite.
- Aérien arrière — Talonnade rétropropulsée : talon arrière, explosion repousse l'ennemi et propulse le personnage vers l'avant.
- Aérien haut — Croissant de braises : deux mouvements circulaires des bras, arc de feu au-dessus.
- Aérien bas — Plongeon météore : plonge ; rebondit une fois sur un adversaire touché, petite explosion au sol.
- Spécial neutre — Boule ardente : projectile rapide, explose au contact, courte brûlure.
- Spécial neutre chargé — Souffle du dragon : cône de flammes maintenu, portée croissante avec la charge, peu mobile pendant.
- Spécial avant — Bélier pyrotechnique : propulsion horizontale très rapide terminée par explosion, approche ou fin de combo.
- Spécial haut — Réacteur inversé : explosion vers le bas, propulsion haut ou diagonale choisie, souffle brûle en dessous.
- Spécial bas — Mèche incendiaire : braise fixée au sol ou mur, explose après délai ; une attaque de feu la déclenche immédiatement.
- Ultime — Phénix : comète de feu traversant une partie de l'arène, explosion en éventail finale.
- Récupération : propulsion par explosion dirigée vers le bas, offensive, rapide, difficile à corriger.

## Eau
- Neutre — Paumes fluides : deux paumes rapides, la seconde déplace légèrement.
- Avant — Fouet liquide : ruban d'eau devant, attire légèrement l'ennemi.
- Haut — Boucle ascendante : ruban en boucle au-dessus de la tête, soulève.
- Bas — Contre-courant : vague basse au sol, entraîne horizontalement.
- Aérien avant — Lame de marée : grande lame d'eau courbe devant, interception.
- Aérien arrière — Reflux : décharge derrière, repousse, recul de repositionnement.
- Aérien haut — Éventail de gouttes : plusieurs jets vers le haut, anti-approche aérienne.
- Aérien bas — Marteau liquide : masse d'eau compacte vers le bas, éclate latéralement à l'impact.
- Spécial neutre — Goutte lourde : projectile sphérique trajectoire légèrement courbe, cible mouillée brièvement.
- Spécial neutre chargé — Trombe spiralée : sphère de courant attirant les proches, expulsion au relâchement.
- Spécial avant — Surf : vague glissante horizontale, trajectoire ondulante, adversaire emporté brièvement.
- Spécial haut — Lasso de courant : fouet liquide ; accroche un bord de plateforme = balancement, touche un adversaire = projection vers lui.
- Spécial bas — Marelle liquide : flaque étendue modifiant les déplacements ; adversaires glissent, le personnage accélère/change de direction.
- Ultime — Raz-de-marée : énorme vague traversant l'arène, direction choisie avant, adversaires emportés puis projetés.
- Récupération : grappin liquide en balançoire, trajectoires courbes selon le point d'accroche.

## Terre
- Neutre — Poings de granit : deux coups lourds courts, avant-bras de pierre.
- Avant — Épaule de schiste : charge courte, plaque de pierre devant le corps, forte poussée horizontale.
- Haut — Éclats ascendants : fragments de roche en éventail vers le haut, pas de colonne.
- Bas — Faille sismique : frappe le sol, fissure progressant devant, interruption brève.
- Aérien avant — Marteau de roc : masse de roche vers l'avant, forte poussée, lent.
- Aérien arrière — Coude de pierre : rotation, coude renforcé, couvre l'arrière.
- Aérien haut — Gravats orbitaux : fragments tournant au-dessus de la tête.
- Aérien bas — Chute de météorite : plonge lourdement, petit cratère ralentissant les déplacements au sol.
- Spécial neutre — Rocher lancé : bloc arraché projeté ; au sol sans toucher, devient petite marche temporaire.
- Spécial neutre chargé — Fortification : enraciné, pierre compactée, résiste au recul pendant la charge, onde de choc courte au relâchement.
- Spécial avant — Rouleau de granit : boule roulante rapide, difficile à repousser, pas de changement brusque de direction.
- Spécial haut — Catapulte tectonique : plaque triangulaire sous les pieds, propulsion diagonale choisie, plaque reste brièvement.
- Spécial bas — Piège de faille : fissure discrète au sol ; un adversaire qui la traverse est projeté par deux blocs.
- Ultime — Rupture tectonique : sol fracturé, plaques soulevées projetant en hauteur, puis retombent.
- Récupération : rampe inclinée créée qui propulse, dépend de la géométrie et du point d'appui.

## Air
- Neutre — Paume de pression : paume rapide, pousse légèrement, peu de recul.
- Avant — Rafale concentrée : onde de pression horizontale étroite rapide.
- Haut — Spirale ascendante : rotation bras/épaule, petit tourbillon au-dessus.
- Bas — Talon dépressurisé : frappe vers le sol, poche de vide déstabilisante.
- Aérien avant — Lame de vent : arc de pression tranchant avançant légèrement.
- Aérien arrière — Vent contraire : pivot, rafale derrière, décalage propre vers l'avant.
- Aérien haut — Rotor aérien : mouvement circulaire au-dessus, plusieurs petites frappes.
- Aérien bas — Plongeon sous vide : descente rapide, air comprimé à l'impact repoussant alentour.
- Spécial neutre — Bulle de pression : sphère d'air comprimé flottant brièvement, éclate en aspirant légèrement les proches.
- Spécial neutre chargé — Cyclone aspirant : tourbillon stationnaire chargé, attire au centre puis expulse dans la direction choisie.
- Spécial avant — Courant porteur : courant horizontal d'accélération/glissade, interruption tôt possible pour changer de trajectoire.
- Spécial haut — Sphère rebondissante : bulle d'air sous les pieds, rebond diagonale choisie, bulle éclate ensuite.
- Spécial bas — Déviation circulaire : dévie les projectiles, repousse un attaquant au contact, fenêtre courte, timing précis.
- Ultime — Ouragan : cyclone mobile soulevant et transportant latéralement, orientable légèrement.
- Récupération : rebond sur bulle d'air, impulsion supplémentaire.

## Foudre
- Neutre — Piqûre statique : petites décharges très rapides, la dernière pose une marque électrique.
- Avant — Frappe d'arc : coup de pied rectiligne, décharge devant.
- Haut — Crochet Tesla : crochet ascendant, arc touchant légèrement les côtés.
- Bas — Balayage conducteur : frappe basse, courte décharge au sol.
- Aérien avant — Lance d'éclair : bras tendu, courte accélération rectiligne.
- Aérien arrière — Retour d'arc : rotation rapide, décharge arrière anti-poursuite.
- Aérien haut — Fourche électrique : éclair divisé en branches au-dessus.
- Aérien bas — Plongeon électrique : plonge, ligne électrique éphémère derrière.
- Spécial neutre — Étincelle traqueuse : sphère poursuivant légèrement, applique une marque.
- Spécial neutre chargé — Surcharge : décharge vers les adversaires marqués ou les balises présentes.
- Spécial avant — Double impulsion : dash rectiligne puis deuxième direction choisie dans une courte fenêtre, chaque impulsion touche une fois.
- Spécial haut — Arc de retour : disparition brève, réapparition au bout d'un trajet électrique choisi, correction légère une fois.
- Spécial bas — Paratonnerre : balise conductrice plantée ; les attaques électriques créent une ligne de décharge personnage-balise.
- Ultime — Réseau d'orage : marque l'adversaire, réseau d'arcs, télégraphie courte, décharge puissante suivant les balises.
- Récupération : déplacement instantané en arc, correction limitée, précision et vitesse.

## Glace
- Neutre — Gants de givre : deux frappes rapides glacées, léger ralentissement.
- Avant — Pointe de cristal : pointe de glace de l'avant-bras, ligne droite.
- Haut — Arc de stalactites : petits cristaux en arc au-dessus de la tête.
- Bas — Balayage givrant : balayage bas, très courte surface gelée au sol.
- Aérien avant — Éclat frontal : cristal en avant brisé au contact.
- Aérien arrière — Cape de givre : couche de glace derrière, frappe arrière circulaire.
- Aérien haut — Couronne d'icicles : pointes autour de la tête vers le haut.
- Aérien bas — Chute de stalactite : plonge, pointe verticale au point d'impact.
- Spécial neutre — Éclat de grêle : projectile rebondissant une fois au sol, fragments ralentissants à l'impact final.
- Spécial neutre chargé — Prison cristalline : projectile lent enfermant brièvement dans un cristal si assez chargé, immobilisation courte.
- Spécial avant — Patin de banquise : glissade rapide sur glace créée sous les pieds, correction légère, interruption par attaque.
- Spécial haut — Rebond de cristal : disque de glace sous les pieds brisé d'un talon, propulsion diagonale, disque brièvement plateforme.
- Spécial bas — Plaque gelée : zone rectangulaire gelée, adversaires perdent adhérence et accélération.
- Ultime — Glacier : vague de glace au sol, surfaces gelées, cristaux surgissant, ralentissement puis projection à la brisure.
- Récupération : disque de glace tremplin brisé, impulsion directionnelle, angle à bien choisir.

## Récupérations différenciées
Feu propulsion, Eau grappin, Terre catapulte, Air rebond, Foudre déplacement instantané, Glace tremplin brisé. Logiques distinctes : impulsion, attache, construction, rebond, téléportation, rupture.

## Interactions entre éléments (proposées)
- Eau + foudre : cible mouillée transmet une décharge sur courte distance.
- Eau + glace : flaque devient surface gelée.
- Feu + glace : glace fond, nuage de vapeur.
- Feu + eau : zone de vapeur masquant temporairement la visibilité.
- Air + feu : rafale étend brièvement une traînée de feu.
- Terre + eau : terre mouillée boueuse, friction modifiée.
Commencer par eau-foudre, eau-glace, feu-glace seulement.
