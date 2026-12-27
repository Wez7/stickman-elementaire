# Couverture attaques — refonte vague 2

Généré par `node tools/gen-couverture-attaques.mjs`, vérifié contre
`src/elements.js` (définitions moteur, non modifiées) et
`ATTACK_VISUALS` dans `src/render.js`. Le générateur échoue si une
entrée manque, est en trop, porte un archétype hors des 9 ou une
forme vide.

**Couverture : 90/90** (84 attaques + 6 grabs, 15 entrées par élément).

Règles communes (docs/WIKI_ATTAQUES.md) : anticipation dans le startup
existant, forme principale = hitbox, bord dessiné = bord dangereux
pour zones/projectiles, projectile né à la main avec queue
d'historique, distinctivité au même input par forme/mouvement (pas
couleur seule), aucune image statique agrandie dominante (sprites
d'attaque DA1 supprimés du rendu et du bundle), aucun effet masquant
durablement les combattants, direction et portée lisibles à la frappe.
Validation ChatGPT des planches : vague 3, par le parent.

## Archétypes (9)

| Archétype | Entrées |
|---|---:|
| projectile | 3 |
| arc-melee | 29 |
| estoc-ligne | 9 |
| zone-sol | 11 |
| nova-aspiration | 6 |
| dash-voyageur | 14 |
| recuperation | 6 |
| ultime | 6 |
| grab | 6 |

Grammaires : Feu diagonale explosive, Eau courbe S et rubans, Terre
masses facettées montées du sol, Air chevrons de pression, Foudre
zigzag sec rectiligne, Glace facettes droites figées.

## feu

| Slot | Attaque | Archétype | Emprise moteur | Forme dessinée |
|---|---|---|---|---|
| jab | Jab (3 coups enchaînés) | arc-melee | boîte [8,-78,54,40] | boxe : jab droit, cross vrillé, crochet final + petite explosion au poing |
| forward | Crochet plongeant | arc-melee | boîte [8,-76,58,52] | crochet descendant en diagonale, torse plongé, explosion au contact |
| up | Uppercut du phénix | arc-melee | boîte [-24,-152,48,66] | uppercut vertical, éclats diagonaux au-dessus de la tête |
| down | Balayage à pivot | zone-sol | boîte [-52,-34,104,34] | balayage pivot ras du sol, traînée de braises mince |
| air | Genou comète | arc-melee | boîte [8,-80,56,46] | genou avant projeté, explosion courte devant le genou |
| airBack | Talon rétropropulsé | arc-melee | boîte [-64,-80,56,46] | talon arrière, explosion derrière, propulsion avant |
| airUp | Double coude ascendant | arc-melee | boîte [-28,-156,56,68] | deux coudes levés en V au-dessus, éclats vers le haut |
| airDown | Météore | dash-voyageur | boîte [-24,-40,54,52] | plongeon météore, queue diagonale, explosion au sol |
| grab | Saisie brûlante | grab | portée/rayon 54 | saisie au coude, petite explosion à la main |
| specialNeutral | Boule ardente | projectile | portée/rayon 15 | boule de feu née au poing de boxe, noyau = hitbox |
| specialCharged | Souffle du dragon (variante chargée) | nova-aspiration | entité moteur | souffle en cône, bord = portée, jamais sous le sol |
| specialForward | Bélier pyrotechnique | dash-voyageur | entité moteur | bélier épaule en avant, afterimages de braises, explosion finale bornée |
| specialUp | Réacteur inversé | recuperation | portée/rayon 84 | réacteur sous les pieds, souffle vers le bas |
| specialDown | Contre-ignition | nova-aspiration | entité moteur | contre en garde de boxe, avant-bras croisés, explosion de riposte |
| ult | Phénix | ultime | portée/rayon 56 | phénix comète horizontale, ailes de flamme, pas d orbe géante |

## eau

| Slot | Attaque | Archétype | Emprise moteur | Forme dessinée |
|---|---|---|---|---|
| jab | Paumes de redirection (2 coups enchaînés) | arc-melee | boîte [8,-78,62,40] | paumes alternées, rubans S courts aux mains |
| forward | Fouet d'amarre | estoc-ligne | boîte [8,-84,108,46] | fouet ruban S long, pointe recourbée qui attire |
| up | Boucle ascendante | arc-melee | boîte [-34,-152,68,68] | boucle S au-dessus de la tête qui soulève |
| down | Crochet de cheville | zone-sol | boîte [6,-30,68,30] | crochet de cheville bas, ruban au ras du sol qui tire |
| air | Ruban de marée | arc-melee | boîte [8,-88,76,58] | ruban S horizontal devant, traction |
| airBack | Reflux pivotant | arc-melee | boîte [-70,-84,62,52] | reflux : ruban S déchargé derrière |
| airUp | Éventail de jets | arc-melee | boîte [-54,-160,108,74] | éventail de jets courbes vers le haut |
| airDown | Marteau liquide | dash-voyageur | boîte [-26,-42,58,54] | marteau liquide qui tombe, éclaboussure latérale |
| grab | Saisie de courant | grab | portée/rayon 62 | saisie ruban S, pivot autour de la cible |
| specialNeutral | Lasso de courant | estoc-ligne | portée/rayon 520 | lasso ruban S lancé, boucle qui accroche et tire |
| specialCharged | Nœud de marée (variante chargée) | nova-aspiration | entité moteur | nœud de ruban qui se resserre, capture |
| specialForward | Surf | dash-voyageur | entité moteur | surf : vague S sous les pieds |
| specialUp | Bulle de flottaison | recuperation | entité moteur | bulle de flottaison sous les pieds, remontée |
| specialDown | Détournement de courant | zone-sol | entité moteur | nappe détournée au niveau des jambes, bord = emprise |
| ult | Raz-de-marée | ultime | entité moteur | raz-de-marée, crête S, bord avant = boîte voyageuse |

## terre

| Slot | Attaque | Archétype | Emprise moteur | Forme dessinée |
|---|---|---|---|---|
| jab | Coup de masse (coup unique) | arc-melee | boîte [8,-86,60,50] | un seul coup lourd d avant-bras facetté, appuis ancrés |
| forward | Épaule de carrière | arc-melee | boîte [8,-88,60,62] | épaule plaque facettée devant, tête derrière |
| up | Extraction oblique | arc-melee | boîte [0,-150,84,70] | bloc oblique soulevé au-dessus, facettes droites |
| down | Talon sismique | zone-sol | boîte [6,-36,62,36] | talon qui fissure le sol devant, blocs soulevés |
| air | Marteau de roc | arc-melee | boîte [8,-86,64,54] | marteau de roc : deux bras en masse facettée |
| airBack | Coude de rempart | arc-melee | boîte [-68,-86,60,54] | coude rempart dans le dos, plaque derrière |
| airUp | Dalle ascendante | arc-melee | boîte [-52,-164,104,64] | dalle portée au-dessus de la tête, bord = boîte |
| airDown | Chute d'enclume | dash-voyageur | boîte [-28,-44,60,56] | enclume compacte qui tombe, cratère à l impact |
| grab | Saisie de roc | grab | portée/rayon 64 | saisie basse qui soulève, plaque de sol sous la cible |
| specialNeutral | Garde de schiste | nova-aspiration | entité moteur | garde plaque facettée devant, ancrage au sol |
| specialCharged | Poing de faille (variante chargée) | zone-sol | entité moteur | poing dans la faille, blocs successifs au sol |
| specialForward | Rouleau de granit | dash-voyageur | entité moteur | rouleau boule facettée, poussière d historique |
| specialUp | Catapulte tectonique | recuperation | portée/rayon 62 | catapulte : plaque sous les pieds qui projette |
| specialDown | Rempart jaillissant | zone-sol | entité moteur | mur de plaques facettées dressé devant, bord = boîte |
| ult | Rupture tectonique | ultime | entité moteur | rupture : plaques soulevées en séquence au sol |

## air

| Slot | Attaque | Archétype | Emprise moteur | Forme dessinée |
|---|---|---|---|---|
| jab | Pas chassés (2 coups enchaînés) | arc-melee | boîte [8,-78,62,40] | pas chassés : coups de pied bas alternés, bras en contrepoids |
| forward | Fouetté glissé | estoc-ligne | boîte [8,-70,88,36] | fouetté glissé du pied, chevrons horizontaux bas |
| up | Flip-kick | arc-melee | boîte [-30,-158,60,72] | flip-kick inversé, pied au-dessus de la tête, chevrons |
| down | Feinte rasante | zone-sol | boîte [6,-30,74,30] | feinte rasante en glisse, jambe tendue au sol |
| air | Vol plané | arc-melee | boîte [8,-84,78,46] | vol plané horizontal, jambes en ciseaux, chevrons |
| airBack | Ciseaux arrière | arc-melee | boîte [-76,-88,68,56] | ciseaux de jambes derrière, chevrons arrière |
| airUp | Rotor de chevilles | arc-melee | boîte [-40,-160,80,84] | rotor de jambes au-dessus, chevrons circulaires |
| airDown | Poche de vide | dash-voyageur | boîte [-24,-40,56,52] | poche vide : pression convergente vers le bas |
| grab | Saisie de brise | grab | portée/rayon 58 | saisie en contournant, pas de côté, chevrons |
| specialNeutral | Pas fantôme | dash-voyageur | entité moteur | pas fantôme : silhouette laissée derrière, chevrons |
| specialCharged | Vortex de rappel (variante chargée) | nova-aspiration | entité moteur | vortex de chevrons aspirant, bord = zone |
| specialForward | Courant porteur | dash-voyageur | entité moteur | courant porteur horizontal, flux de chevrons |
| specialUp | Sphère rebondissante | recuperation | entité moteur | sphère rebond sous les pieds |
| specialDown | Décrochage sous le vent | dash-voyageur | entité moteur | décrochage en glisse diagonale, chevrons obliques |
| ult | Ouragan | ultime | portée/rayon 180 | ouragan cyclone mobile, colonne de chevrons, bord = zone |

## foudre

| Slot | Attaque | Archétype | Emprise moteur | Forme dessinée |
|---|---|---|---|---|
| jab | Piqûre statique (coup unique) | estoc-ligne | boîte [8,-80,50,42] | une piqûre des doigts, ligne brisée courte, marque immédiate |
| forward | Genou-ligne | estoc-ligne | boîte [8,-80,62,40] | genou en ligne brisée devant, afterimage |
| up | Uppercut flash | arc-melee | boîte [-22,-140,45,52] | uppercut flash vertical brisé au-dessus |
| down | Balayage de cheville | zone-sol | boîte [6,-30,64,30] | balayage de cheville bas, décharge au sol |
| air | Lance d'éclair | estoc-ligne | boîte [8,-78,58,36] | lance du bras, afterimages en ligne brisée |
| airBack | Talon d'afterimage | arc-melee | boîte [-62,-80,54,44] | talon arrière, afterimage derrière |
| airUp | Fourche du ciel | arc-melee | boîte [-42,-154,84,68] | fourche : branches brisées vers le haut |
| airDown | Plongeon électrique | dash-voyageur | boîte [-22,-40,52,50] | plongeon en point, ligne brisée derrière |
| grab | Saisie éclair | grab | portée/rayon 46 | saisie décharge, ligne brisée main-cible |
| specialNeutral | Verrouillage | estoc-ligne | portée/rayon 430 | verrouillage : décharge directe des doigts, pas de boule |
| specialCharged | Exécution en chaîne (variante chargée) | nova-aspiration | portée/rayon 680 | exécution : arcs brisés vers les marques |
| specialForward | Double impulsion | dash-voyageur | entité moteur | double impulsion, deux traînées brisées, afterimages |
| specialUp | Arc de retour | recuperation | entité moteur | arc retour : téléport en ligne brisée |
| specialDown | Court-circuit | zone-sol | entité moteur | balise plantée, ligne de court-circuit au sol |
| ult | Réseau d'orage | ultime | portée/rayon 780 | réseau d orage : lignes brisées entre balises |

## glace

| Slot | Attaque | Archétype | Emprise moteur | Forme dessinée |
|---|---|---|---|---|
| jab | Pique de givre (coup unique) | estoc-ligne | boîte [8,-84,64,46] | une pique courte prolongée par une pointe de cristal |
| forward | Lance cristalline | estoc-ligne | boîte [8,-74,100,24] | lance longue de cristal droit, bord = portée |
| up | Éclats en éventail | arc-melee | boîte [-40,-156,80,72] | éclats en éventail dressés du sol vers le haut |
| down | Crochet de givre | zone-sol | boîte [6,-32,68,32] | crochet du pied bas, trace gelée droite |
| air | Éclat frontal | arc-melee | boîte [8,-82,70,48] | éclat d épaule, cristal qui se brise au contact |
| airBack | Bouclier brisé | arc-melee | boîte [-78,-90,70,62] | bouclier plaque derrière, fracture au contact |
| airUp | Couronne d'icicles | arc-melee | boîte [-44,-164,88,80] | couronne d icicles droits au-dessus |
| airDown | Chute de stalactite | dash-voyageur | boîte [-24,-42,54,54] | stalactite pointe vers le bas sous les pieds |
| grab | Saisie de givre | grab | portée/rayon 58 | saisie menotte de cristal au poignet |
| specialNeutral | Aiguille de givre | projectile | portée/rayon 9 | aiguille projectile fine et droite, noyau = hitbox |
| specialCharged | Prison cristalline (variante chargée) | projectile | portée/rayon 17 | prison cage de cristaux droits |
| specialForward | Patin de banquise | dash-voyageur | entité moteur | patin : bande de glace sous les pieds |
| specialUp | Rebond de cristal | recuperation | portée/rayon 54 | rebond sur disque de cristal au talon |
| specialDown | Plaque gelée | zone-sol | entité moteur | plaque gelée rectangle exact au sol |
| ult | Glacier | ultime | entité moteur | glacier : vague au sol, cristaux droits surgissants |
