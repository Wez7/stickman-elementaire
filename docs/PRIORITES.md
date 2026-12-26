# Priorités, hitboxes et clash — système de résolution

État après l'audit branche C (défauts D1–D12) et les attaques chargées
branche G. Ce document fait foi pour
toute modification du combat : un changement qui contredit une règle ici
doit d'abord mettre ce fichier à jour.

## Résolution simultanée (D4)

Un pas de simulation se déroule en phases :

1. Mise à jour des deux combattants (timers, entrées, démarrage d'actions,
   déplacement, physique). Aucun coup n'est appliqué pendant cette phase :
   les touches de mêlée et les saisies sont **collectées**.
2. Séparation corporelle, puis mise à jour des entités (projectiles en
   collision balayée sur le segment parcouru, effets, interactions
   élémentaires, clash générique). Leurs touches sont collectées aussi.
3. **Résolution** de toutes les touches collectées sur l'état commun :
   détection de mêlée refaite sur les positions finales (une cible qui
   vient d'entrer dans une hitbox active est touchée, quel que soit le
   joueur), règles grab, clash mêlée/projectile, puis application
   (grab d'abord, ensuite dégâts décroissants — jamais l'ordre J1/J2).

Conséquences garanties, testées dans les deux sens (joueurs et éléments
inversés) :

- deux coups actifs la même frame = **trade**, les deux touchent ;
- bouclier pressé la frame d'actif = blocage, quel que soit l'attaquant ;
- esquive démarrée la même frame des deux côtés = même résultat ;
- aucun avantage structurel de J1.

## Interruption et armure (D1, D5)

- Un coup reçu non bloqué **annule l'attaque en cours**, startup non
  spawnée comprise (jab dans le startup du Pilier : pas de pilier ; stun
  ou gel pendant un startup : l'attaque ne part pas). Une entité déjà
  spawnée persiste : si le spawn et le coup tombent la même frame, c'est
  un trade.
- **Armure** : uniquement si la définition du coup déclare
  `armor: <seuil de dégâts>`. Pendant startup/active, un coup de dégâts
  inférieurs ou égaux au seuil inflige ses dégâts sans interrompre, sans
  éjection et sans statut. Au-dessus du seuil : coup normal. Le grab
  ignore l'armure (saisie et projection). Attribuée à Terre (branche D) :
  forward/bas/saisie légers et Séisme seuil 6, Tremplin de roche seuil 5 ;
  le Pilier de pierre reste interruptible (contre-jeu).
- Le lanceur d'ultime est verrouillé pendant tout le startup (état
  d'attaque dédié : ni course, ni attaque, ni bouclier, ni saut) ; un
  coup reçu pendant cette fenêtre annule l'ultime, jauge perdue.

## Attaques chargées (branche G)

- Le startup se paie d'abord : relâcher avant sa fin = attaque normale,
  timing et chiffres intacts. Bouton encore tenu à la fin du startup :
  l'attaque est **gelée au point prêt** — aucune hitbox, aucun spawn,
  déplacement coupé (enraciné au sol, momentum conservé en l'air),
  relâcher frappe immédiatement. Maintien maximal 1,2 s depuis l'appui
  (buffer compris), auto-relâche à pleine charge ensuite.
- **Spécial neutre** maintenu ≥ 0,35 s puis relâché = variante distincte
  par élément (`specials.neutral.charged`, voir `docs/ATTAQUES.md`) ;
  son startup court après la relâche, sa recharge remplace celle du
  neutre de base. Avant le seuil : neutre de base, sans délai ajouté.
- **Autres attaques chargeables** (légères directionnelles et
  aériennes, spéciaux directionnels, jab 1) : ratio linéaire entre fin
  du startup et 1,2 s ; dégâts ×(1 + 0,6·ratio) plafond ×1,6, éjection
  ×(1 + 0,45·ratio), recovery +0,18 s à pleine charge proportionnelle.
  Jab 2/3 exclus (rythme et liens du combo), grab et ultime exclus.
- **Annulations** : un coup reçu non bloqué pendant la charge l'annule
  sans frappe (règle D1, aucune entité spawnée à persister). Bouclier
  pressé au sol annule, bouclier levé seulement après 0,10 s de
  vulnérabilité ; esquive pressée annule et part immédiatement. La
  recharge d'un spécial annulé reste consommée.
- **Armure pendant la charge** : celle de la définition chargée, règle
  D1 inchangée — `def.armor` pour une attaque directionnelle armurée
  (Terre forward/bas/Séisme), armure de la variante neutre dès le seuil
  atteint (Mur de roc, seuil 8 ; avant le seuil, interruptible). Le grab
  ignore toujours l'armure et annule la charge en saisissant.
- Charge uniquement sur **front montant** : maintenir le bouton après
  une autre action, une annulation ou une auto-relâche ne démarre ni ne
  charge rien sans nouvel appui. Buffer d'entrée conservé, le maintien
  se mesure depuis l'appui bufferisé ; clavier et manette identiques.

## Bouclier (D2, D12)

- Le blocage **persiste pendant le shieldStun** si la touche est
  maintenue : un multi-hit (jet d'eau) reste entièrement bloqué.
- Perte de PV du bouclier : `1,4 × dégâts`, strictement proportionnelle,
  aucun plat. Le drain de maintien (11 PV/s) s'ajoute.
- Le grab bat le bouclier. Un bouclier brisé étourdit 2,2 s.

## Grab

- Traverse le bouclier, ignore l'armure, **perd contre une hitbox active**
  adverse qui couvre le grabbeur la même frame.
- **Grab contre grab la même frame : égalité** — les deux whiffent, recul
  des deux côtés, aucune saisie, indépendamment de l'ordre des joueurs.
- Pas de clash power pour le grab.
- Boîte +4..+60 devant le grabbeur : aucun trou à bout portant, mains
  visuelles à +54..+62 dès l'ouverture de la fenêtre active.

## Esquive et invulnérabilité (D11)

- Les i-frames d'esquive (0,067–0,25 s) sont **absolues** : aucun coup,
  aucune force, aucun statut, même d'ultime.
- Une activation qui rencontre des i-frames est **consommée pour cette
  cible** (registre par activation) : zone persistante, projectile,
  mêlée, dash et grab ne touchent pas à la sortie d'invulnérabilité.
  Les ticks (jet, zones d'ultime) consomment leur tick.
- Une activation ne touche qu'une fois la même cible.

## Clash (D9)

Clash power : **léger 1** (jab, attaque aérienne neutre, projectile
spécial de dégâts ≤ 6 type Lame de vent), **spécial-lourd 2** (autres
coups communs, spéciaux, dash, zones, vagues, piliers), **ultime 3**
(projectiles et zones d'ultime). **Pleine charge** (maintien 1,2 s,
auto-relâche, branche G) : **+1 catégorie, plafond 3** — jab/aérienne
neutre pleine charge = 2, forward/spécial/variante pleine charge = 3,
entité spawnée comprise. Une charge partielle ne change pas la
catégorie (un projectile léger chargé au-delà de 6 % de dégâts passe
toutefois à 2 par la règle de dégâts ci-dessus). Les 6 interactions élémentaires
(`src/interactions.js`) gardent **priorité** sur le clash générique :
une entité ayant interagi est exemptée du clash générique.

- **Projectile contre projectile** : le supérieur détruit l'inférieur et
  perd autant de durabilité que le power détruit ; égalité =
  annulation mutuelle.
- **Projectile contre effet** (zone, vague, pilier…) : l'effet détruit
  le projectile si son power est supérieur ou égal ; sinon le
  projectile traverse avec une durabilité réduite du power de l'effet.
  Les pièges au sol ne clashent pas (le projectile passe au-dessus).
- **Mêlée contre projectile** : power de mêlée supérieur ou égal =
  projectile détruit, l'activation de mêlée continue. Power inférieur =
  durabilité du projectile réduite d'autant (transcendance : il poursuit
  et peut toucher), activation de mêlée dépensée si elle ne touche pas
  aussi l'adversaire. Jamais contre des i-frames d'esquive.

## Forces et statuts (D10)

Aspiration (tourbillon, cyclone), poussée (bourrasque, vague, jet),
carry de vague, slow du sol gelé et décharge de conduction utilisent les
**mêmes gardes que les coups** : rien sur un combattant mort,
invulnérable, en i-frames d'esquive ou bouclier levé. Une décharge
bloquée ou esquivée n'est pas consommée (nouvelle tentative après
0,3 s). La friction du sol gelé reste une propriété du sol.

## Hitboxes alignées sur le visuel (D6, D7, D12)

- La courbe d'animation est pilotée par les **bornes réelles** de phase
  du moteur (`attackTiming` startup/active/total), pas par un pourcentage
  supposé. Le membre part en fin de startup : à l'ouverture de la fenêtre
  active, le visuel est à ~90 % de l'extension et la hitbox ne le dépasse
  pas de plus de ~10 % (jab : poing +70, boîte +72 ; forward : pied ~+78,
  boîte +72 ; haut : main ~-141, boîte -150 ; grab : mains +57, boîte +60).
- Aucun trou à bout portant : boîtes de mêlée démarrant à +6..+10,
  pilier de pierre rapproché (boîte 40..104, visuel identique).
- Vagues : boîte = étendue visuelle exacte (-0,55w..+0,5w autour du
  centre), spawn reculé pour couvrir le bout portant sans toucher
  derrière. Jet d'eau centré au torse (y=-52), boîte = rectangle dessiné.
- Zones et explosions : **ellipse croissante** comme le visuel, coins
  exclus. Bourrasque, cyclone et blizzard : rayon visuel exact, aucun
  bonus fantôme. Pilier : hauteur de boîte = hauteur dessinée pendant la
  montée.
- Dash : boîte décalée vers l'avant (-6..+54), rien derrière ; vitesse
  maintenue pendant la phase active indépendamment de l'axe ; la
  distance déclarée borne le déplacement.
- Overlay d'entraînement : hurtbox réelle 34×92, hitboxes moteur,
  boîtes des projectiles et effets (ellipses pour les zones).

## Divers (D3, D12)

- Les projectiles d'ultime descendants (météorites, rochers) traversent
  les plateformes fines et ne meurent que sur la plateforme principale.
- Le mur de glace est solide horizontalement (course, vague adverse,
  projectile adverse) et reste une plateforme par le dessus.
- La téléportation est clampée dans la blast zone : diagonale hors
  limites = arrivée au bord, pas de mort.
- Collision continue conservée partout : segment balayé pour les
  projectiles, sous-pas anti-tunneling pour les combattants.
