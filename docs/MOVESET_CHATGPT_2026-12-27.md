# Moveset ChatGPT — refonte du 2026-12-27

Source de conception fournie par Wez le 2026-12-27. Elle remplace, pour
la refonte des attaques, la lecture « un archétype commun par input »
de l'ancien moveset : **chaque attaque est une action distincte**,
définie par l'identité de son élément. L'input dit quelle commande le
joueur presse, il n'impose ni la forme, ni la fonction, ni le rythme
du coup.

**Limite de transcription, à lire avant tout usage.** Le texte exact
de la refonte ChatGPT n'était pas joint à la tâche de transcription
et n'existe dans aucun fichier du dépôt au 2026-12-27. Sont repris
fidèlement de ce qui a été fourni : les six identités, les 14 inputs
(+ grab), les 84 noms d'attaques et les 6 noms de grabs, et les
règles énoncées ci-dessous. Les descriptions de comportement par
attaque sont des **reformulations fidèles aux noms et aux identités**,
pas des citations du texte ChatGPT. Si le texte exact est fourni,
c'est lui qui fait foi : corriger cette source, puis régénérer le wiki
(`node tools/gen-wiki.mjs`), jamais l'inverse.

Structure par élément : 14 attaques (légère neutre / avant / haut /
bas, aérienne avant / arrière / haut / bas, spécial neutre, spécial
neutre chargé, spécial avant / haut / bas, ultime) + 1 grab, soit
84 attaques + 6 grabs. Aucun chiffre d'équilibrage n'est fixé ici
(voir « Limite d'équilibrage »).

## Identités

- **Feu — boxeur rushdown.** Boxe rapprochée, pression continue,
  propulsion par explosions, brûlure. Entre vite, reste au contact,
  éjecte tôt ; whiff punissable.
- **Eau — lutteur redirigeur.** Saisies, fouets et courants qui
  attrapent, déplacent et reposent l'adversaire là où Eau le veut.
  Dégâts moyens, contrôle des trajectoires, mouillé.
- **Terre — colosse constructeur.** Masse, armure et constructions :
  dalles, remparts, catapulte. Lent, difficile à interrompre,
  contrôle le terrain en le bâtissant.
- **Air — acrobate whiff punish.** Feintes, pas chassés, déplacements
  trompeurs : fait rater l'adversaire puis punit. Évite le frontal,
  dégâts faibles, mobilité maximale.
- **Foudre — duelliste assassin à marques.** Pose des marques,
  puis les consomme pour exécuter. Précis, fragile, portée courte,
  dangereux quand la marque est posée.
- **Glace — trappeur de zone.** Prépare le terrain, gèle les
  surfaces, ralentit, enferme. Réduit les déplacements adverses
  avant de frapper.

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

## Grammaires visuelles

- **Feu** : diagonales explosives, garde de boxe, anticipation
  courte, snap, overshoot, formes anguleuses qui éclatent vers
  l'avant, braises abandonnées. Le corps boxe, l'élément propulse.
- **Eau** : courbes en S continues, lag distal, rubans qui enroulent
  et tirent, aucun angle sec. La forme attire, emporte ou repose.
- **Terre** : triangle bas ancré, anticipation longue hanche basse,
  aucun overshoot, masses facettées qui montent du sol ou se
  construisent, poussière lourde.
- **Air** : X ouvert étroit et haut, arcs circulaires, hang,
  chevrons de pression, feintes de trajectoire. La forme pousse,
  aspire ou trompe, sans masse.
- **Foudre** : ligne brisée rectiligne, snap en marches, lag zéro,
  zigzag sec, afterimages, marque visible sur la cible. Jamais de
  courbe.
- **Glace** : ligne droite pure, paliers figés, aucun overshoot,
  facettes triangulaires nettes, surfaces gelées au bord dessiné
  exact. La forme gèle, ralentit, enferme.

## Feu

Identité : boxeur rushdown.
Grammaire : diagonales explosives, garde de boxe, anticipation courte, snap, overshoot, formes anguleuses qui éclatent vers l'avant, braises abandonnées.

- `jab` — **Jab – Cross – Crochet** : enchaînement de boxe en trois coups, jab rapide, cross direct, crochet qui éjecte ; Feu avance à chaque coup et reste au contact. C'est le seul vrai combo de légère neutre du roster.
- `forward` — **Crochet plongeant** : pas engagé vers l'avant et crochet descendant en diagonale, pression horizontale ; le poids part devant, le whiff laisse Feu exposé à bout portant.
- `up` — **Uppercut du phénix** : uppercut vertical corps ramassé puis détendu, courte colonne de flamme au-dessus du poing, anti-air qui lance l'adversaire en l'air pour la poursuite.
- `down` — **Balayage à pivot** : pivot bas sur un pied, jambe qui balaie au ras du sol et replace Feu face à l'adversaire ; frappe basse de pression, pas un projectile au sol.
- `air` — **Genou comète** : genou avant en l'air avec courte accélération, poursuite et fin de combo aérien.
- `airBack` — **Talon rétropropulsé** : talon porté derrière, l'explosion repousse le poursuivant et propulse Feu vers l'avant.
- `airUp` — **Double coude ascendant** : deux coudes alternés vers le haut en l'air, juggle court au-dessus de la tête, rythme de boxe plutôt qu'arc élémentaire.
- `airDown` — **Météore** : chute diagonale avant-bas corps pointé, rebond au contact d'un adversaire, petite explosion à l'atterrissage ; trajectoire engagée, pas verticale.
- `spNeutral` — **Boule ardente** : projectile rapide né à la main, explose au contact, courte brûlure ; l'outil d'approche à distance du rushdown.
- `spCharged` — **Souffle du dragon** : cône de flammes maintenu devant Feu, portée croissante avec la charge, peu mobile pendant ; autre fonction que la boule, pas la même en plus gros.
- `spForward` — **Bélier pyrotechnique** : propulsion horizontale très rapide terminée par une explosion, entrée en pression ou fin de combo.
- `spUp` — **Réacteur inversé** : explosion vers le bas qui propulse Feu en haut ou en diagonale choisie à l'axe, souffle brûlant en dessous ; récupération offensive, difficile à corriger.
- `spDown` — **Contre-ignition** : garde brève au sol ; si un coup ou un projectile touche pendant la fenêtre, Feu explose en riposte vers l'avant. Rien ne touche : whiff long et punissable. Aucun piège posé.
- `ult` — **Phénix** : comète de feu qui traverse une partie de l'arène puis explose en éventail ; mise en scène courte, conséquence immédiate.
- `grab` — **Saisie brûlante** : agrippe au contact, coup rapproché et projection avant avec brûlure.

## Eau

Identité : lutteur redirigeur.
Grammaire : courbes en S continues, lag distal, rubans qui enroulent et tirent, aucun angle sec ; la forme attire, emporte ou repose.

- `jab` — **Paumes de redirection** : deux paumes, la première dévie, la seconde déplace l'adversaire et le repose devant Eau ; faible éjection, le gain est la position, pas les dégâts.
- `forward` — **Fouet d'amarre** : ruban d'eau lancé devant qui s'enroule et tire l'adversaire vers Eau, comme une amarre ; portée longue, dégâts faibles.
- `up` — **Boucle ascendante** : ruban en boucle au-dessus de la tête qui soulève l'adversaire et le dépose en l'air, prêt à être redirigé.
- `down` — **Crochet de cheville** : ruban bas qui attrape la cheville et tire les pieds, l'adversaire glisse vers Eau au ras du sol.
- `air` — **Ruban de marée** : large ruban courbe devant en l'air, interception qui pousse l'adversaire en arc plutôt qu'elle ne l'éjecte droit.
- `airBack` — **Reflux pivotant** : pivot en l'air, vague portée derrière qui repousse le poursuivant pendant qu'Eau se repositionne.
- `airUp` — **Éventail de jets** : plusieurs jets vers le haut en éventail, maintient l'adversaire en juggle et couvre l'approche aérienne.
- `airDown` — **Marteau liquide** : masse d'eau compacte vers le bas qui éclate latéralement à l'impact et déplace ce qu'elle touche.
- `spNeutral` — **Lasso de courant** : lasso liquide lancé devant ; accroche un bord de plateforme : balancement ; touche un adversaire : il est tiré et projeté. Pas un projectile de dégâts, un outil de saisie à distance.
- `spCharged` — **Nœud de marée** : charge un nœud de courant qui attire les proches puis les expulse dans la direction choisie au relâchement ; fonction inverse du lasso, pas le même coup en plus gros.
- `spForward` — **Surf** : vague glissante horizontale, trajectoire ondulante, adversaire emporté brièvement dans le courant.
- `spUp` — **Bulle de flottaison** : bulle sous les pieds qui monte lentement et se pilote, puis éclate ; récupération flottante, lisible et vulnérable, aucune impulsion.
- `spDown` — **Détournement de courant** : courant posé au sol qui dévie les trajectoires : les adversaires y sont poussés dans le sens du courant, Eau y glisse et change de direction. Surface de déplacement, pas de friction.
- `ult` — **Raz-de-marée** : énorme vague qui traverse l'arène dans la direction choisie, adversaires emportés puis projetés.
- `grab` — **Saisie de courant** : bras enroulé de courant, l'adversaire est projeté en arc et reposé là où Eau veut le reprendre.

## Terre

Identité : colosse constructeur.
Grammaire : triangle bas ancré, anticipation longue hanche basse, aucun overshoot, masses facettées qui montent du sol ou se construisent, poussière lourde.

- `jab` — **Coup de masse** : un seul coup lourd descendant devant, armure courte, forte poussée ; aucun enchaînement, le rythme est celui du colosse.
- `forward` — **Épaule de carrière** : charge courte épaule en avant, plaque de roche devant le corps, gagne du terrain sans reculer.
- `up` — **Extraction oblique** : arrache un bloc du sol en diagonale haut-avant, anti-air de constructeur ; la masse monte en biais, pas en colonne.
- `down` — **Talon sismique** : talon planté au sol, onde courte au ras du sol qui soulève légèrement ; frappe de zone basse, pas de fissure voyageuse.
- `air` — **Marteau de roc** : masse de roche portée vers l'avant en l'air, forte poussée, lent et engagé.
- `airBack` — **Coude de rempart** : coude renforcé d'une plaque porté derrière, armure, couvre la retraite sans déplacer Terre.
- `airUp` — **Dalle ascendante** : dalle soulevée au-dessus de la tête qui frappe en montant et reste un instant comme appui ; construction autant qu'attaque.
- `airDown` — **Chute d'enclume** : corps-bloc en chute verticale, cratère à l'impact ; très punissable au whiff, aucune diagonale.
- `spNeutral` — **Garde de schiste** : garde armurée frontale brève, absorbe le coup reçu sans reculer, petite poussée en sortie ; vulnérable au grab et dans le dos. Aucun projectile.
- `spCharged` — **Poing de faille** : charge puis poing planté au sol, fissure qui progresse devant et soulève des plaques ; autre fonction que la garde, pas la même en plus gros.
- `spForward` — **Rouleau de granit** : boule roulante rapide et armurée, difficile à repousser, pas de changement brusque de direction.
- `spUp` — **Catapulte tectonique** : plaque triangulaire construite sous les pieds, propulsion diagonale choisie à l'axe, plaque brièvement présente ensuite.
- `spDown` — **Rempart jaillissant** : rempart de roche qui jaillit du sol devant Terre, obstacle temporaire qui bloque passage et projectiles bas ; se contourne ou se détruit, il ne piège pas tout seul.
- `ult` — **Rupture tectonique** : sol fracturé, plaques soulevées qui projettent en hauteur puis retombent ; le terrain garde la trace du climax.
- `grab` — **Saisie de roc** : soulève l'adversaire à bout de bras et le projette haut, lent et puissant, armure pendant la prise.

## Air

Identité : acrobate whiff punish.
Grammaire : X ouvert étroit et haut, arcs circulaires, hang, chevrons de pression, feintes de trajectoire ; la forme pousse, aspire ou trompe, sans masse.

- `jab` — **Pas chassés** : deux coups de pied rapides alternés avec petits changements d'appui latéraux ; le personnage glisse pendant l'enchaînement, sans frapper des poings.
- `forward` — **Fouetté glissé** : glissade basse vers l'avant terminée par un fouetté de jambe, passe sous les coups hauts et punit leur whiff.
- `up` — **Flip-kick** : salto arrière, coup de pied ascendant, le corps monte avec le coup ; anti-air acrobatique qui change la position d'Air.
- `down` — **Feinte rasante** : feinte basse en recul puis balayage rasant en retour ; appât de whiff, la frappe ne vient qu'après la tromperie.
- `air` — **Vol plané** : corps horizontal en vol plané, coup porté devant pendant que la trajectoire se prolonge ; faible éjection, gain de position.
- `airBack` — **Ciseaux arrière** : jambes en ciseaux portées derrière en l'air, deux touches brèves, couvre la poursuite en se repositionnant.
- `airUp` — **Rotor de chevilles** : jambes qui tournent au-dessus de la tête, plusieurs petites frappes en juggle.
- `airDown` — **Poche de vide** : poche de vide créée sous Air, chute rapide puis implosion à l'impact qui repousse alentour ; descente trompeuse, pas un météorite.
- `spNeutral` — **Pas fantôme** : feinte de déplacement, dash court sans dégâts dans la direction de l'axe, annulable en légère pour punir le whiff provoqué ; vulnérable en fin de course. Aucun projectile.
- `spCharged` — **Vortex de rappel** : charge un vortex qui aspire les adversaires vers le point où Air se tenait, puis les expulse vers le haut au relâchement ; autre fonction que la feinte, pas la même en plus gros.
- `spForward` — **Courant porteur** : courant horizontal d'accélération et de glissade, interruption tôt possible pour changer de trajectoire.
- `spUp` — **Sphère rebondissante** : sphère d'air sous les pieds, rebond en diagonale choisie à l'axe, sphère éclatée ensuite.
- `spDown` — **Décrochage sous le vent** : fenêtre courte de déviation : un projectile ou un coup au contact est dévié et Air décroche en arrière-haut ; repositionnement, aucune zone posée au sol.
- `ult` — **Ouragan** : cyclone mobile qui soulève et transporte latéralement, orientable légèrement ; la conséquence est le déplacement forcé.
- `grab` — **Saisie de brise** : attrape au contact, salto et projection haute ; faible dégâts, position gagnée.

## Foudre

Identité : duelliste assassin à marques.
Grammaire : ligne brisée rectiligne, snap en marches, lag zéro, zigzag sec, afterimages, marque visible sur la cible ; jamais de courbe.

- `jab` — **Piqûre statique** : une piqûre très rapide à courte portée qui pose une marque ; pas d'enchaînement, le coup vaut par ce qu'il prépare.
- `forward` — **Genou-ligne** : genou rectiligne en dash court, micro-stun, consomme l'avantage d'une marque proche pour rester au contact.
- `up` — **Uppercut flash** : uppercut instantané en ligne brisée, anti-air précis à faible arc ; frappe et disparaît.
- `down` — **Balayage de cheville** : balayage sec au ras du sol qui marque la cheville et fait trébucher ; prépare l'exécution par le bas.
- `air` — **Lance d'éclair** : bras tendu en lance, courte accélération rectiligne en l'air, précision plutôt que masse.
- `airBack` — **Talon d'afterimage** : talon porté derrière, afterimage laissée sur place pendant que Foudre avance ; couvre la poursuite en trompant l'œil.
- `airUp` — **Fourche du ciel** : éclair fourchu au-dessus de la tête, branches brèves qui marquent ce qu'elles touchent.
- `airDown` — **Plongeon électrique** : plongeon rectiligne, ligne électrique éphémère derrière la trajectoire, micro-stun à l'impact.
- `spNeutral` — **Verrouillage** : marquage direct à portée moyenne, ligne instantanée sans projectile voyageant ; touche : marque posée ; rate : télégraphe punissable. Dégâts faibles, fonction pure.
- `spCharged` — **Exécution en chaîne** : charge puis décharge qui saute entre les cibles marquées et consomme les marques ; sans marque, presque rien. Autre fonction que le verrouillage, pas le même en plus gros.
- `spForward` — **Double impulsion** : dash rectiligne puis deuxième direction choisie dans une courte fenêtre, chaque impulsion touche une fois.
- `spUp` — **Arc de retour** : disparition brève, réapparition au bout d'un trajet électrique choisi à l'axe, correction légère une fois.
- `spDown` — **Court-circuit** : décharge courte au sol devant Foudre ; sur un adversaire marqué, micro-stun et marque consommée ; sans marque, simple étincelle. Aucune balise posée.
- `ult` — **Réseau d'orage** : marque l'adversaire, réseau d'arcs télégraphié, décharge puissante qui suit les marques ; le climax paie la préparation.
- `grab` — **Saisie éclair** : saisie rapide au contact, marque posée et projection immédiate.

## Glace

Identité : trappeur de zone.
Grammaire : ligne droite pure, paliers figés, aucun overshoot, facettes triangulaires nettes, surfaces gelées au bord dessiné exact ; la forme gèle, ralentit, enferme.

- `jab` — **Pique de givre** : une pique unique vers l'avant, slow et jauge de gel ; pas d'enchaînement, le coup installe le piège.
- `forward` — **Lance cristalline** : lance de glace longue en ligne droite, portée maximale, récupération lente ; tient la zone à distance.
- `up` — **Éclats en éventail** : éclats projetés en éventail vers le haut, couvre l'approche aérienne en zone plutôt qu'en colonne.
- `down` — **Crochet de givre** : crochet bas qui attrape la cheville et tire l'adversaire vers la zone gelée, slow à l'appui.
- `air` — **Éclat frontal** : cristal porté devant en l'air, brisé au contact en éclats ralentissants.
- `airBack` — **Bouclier brisé** : plaque de glace portée derrière qui se brise en éclats sur le poursuivant ; couvre la retraite, Glace recule.
- `airUp` — **Couronne d'icicles** : pointes en couronne autour de la tête vers le haut, multi-hit bref, jauge de gel.
- `airDown` — **Chute de stalactite** : plongeon pointe verticale au point d'impact, courte surface gelée créée au sol.
- `spNeutral` — **Aiguille de givre** : projectile fin et rapide en ligne droite, faibles dégâts, fort slow et jauge de gel ; l'outil de zone à distance.
- `spCharged` — **Prison cristalline** : projectile lent qui enferme brièvement dans un cristal si la charge suffit, immobilisation courte ; autre fonction que l'aiguille, pas la même en plus gros.
- `spForward` — **Patin de banquise** : glissade rapide sur glace créée sous les pieds, correction légère, interruption par attaque ; la surface reste derrière.
- `spUp` — **Rebond de cristal** : disque de glace sous les pieds brisé d'un talon, propulsion diagonale choisie, disque brièvement plateforme.
- `spDown` — **Plaque gelée** : zone rectangulaire gelée posée au sol, les adversaires y perdent adhérence et accélération ; bord dessiné exact, durée lisible.
- `ult` — **Glacier** : vague de glace au sol, surfaces gelées et cristaux surgissant, ralentissement puis projection à la brisure ; le terrain reste piégé après le climax.
- `grab` — **Saisie de givre** : prise gelée au contact, projection et forte jauge de gel.

## Grille de distinctivité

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
