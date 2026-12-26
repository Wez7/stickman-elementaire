# Améliorations — backlog priorisé

État de départ : V1 en ligne, 1v1 local clavier/2 manettes, 6 éléments,
éjection en %, 3 vies, 5 minutes. Demandes déjà actées par Wez et intégrées
au classement : interactions élémentaires entre attaques, latence à mesurer,
IA en tout dernier. Une passe animations/attaques est en cours en parallèle :
ce backlog vise ce qui vient après et autour.

Lecture : **Impact** joueur de 1 (détail) à 5 (change le jeu).
**Effort** : S = moins d'une demi-journée, M = 1 à 3 jours, L = chantier
de plus de 3 jours ou refonte. **Risque** = risque d'équilibrage ou de
régression (Faible / Moyen / Élevé). Les chiffres cités reprennent
`BALANCE_QA.md` : seuils KO coup moyen 103/131/178 % et coup puissant
62/83/119 % (léger/moyen/lourd, depuis le centre), match cible 2 à 4 minutes,
≈ 1 ultime par vie.

Principe directeur, inchangé : prise en main en moins d'une minute, deux
boutons d'attaque, aucun tableau de faiblesses permanent entre personnages.
Toute idée qui casse un de ces trois points part en bas de liste ou dans
« ne pas faire ».

## 1. Ressenti du combat

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| Buffer d'entrée 6–8 frames (attaque, spécial, saut, esquive) + coyote time 6 frames : les appuis légèrement en avance ne sont plus perdus | 5 | S | Faible | Aucune |
| Indicateur de DI : flèche brève dans la direction d'éjection pendant le hitstun, pour apprendre à survivre (±12° actuels invisibles) | 4 | S | Faible | Aucune |
| Traînée de lancement proportionnelle à V (visible dès V > 700 px/s), flash + zoom léger au KO | 4 | S | Faible | Rendu |
| Landing lag différencié : 4 frames après un aérien léger, 10–14 après un plongeon, annulable par esquive — rend les aériens punissables | 4 | S | Moyen | Données d'attaques |
| Attrapage (grab) anti-bouclier : portée 46 px, démarrage 0,22 s, projection 6 % angle 45°, whiff punissable 0,5 s. Répond au risque « bouclier > 30 % du temps » de BALANCE_QA sans gonfler le drain | 5 | M | Moyen | Animation d'attrapage, état « saisi » |
| Tech / récupération au sol : appui bouclier dans les 8 frames avant l'impact au sol après éjection = roulade sans rebond | 3 | M | Moyen | États de chute |
| Annulation de recovery par esquive sur les spéciaux au sol (fenêtre après la phase active), jamais sur les ultimes | 3 | S | Moyen | Fenêtres par attaque |
| Mort subite à égalité parfaite au temps : 1 vie, 150 % chacun, 30 s | 2 | S | Faible | Règles de fin |

## 2. Animations et visuel

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| Silhouettes distinctes par élément (posture, bandeau, traînée) au-delà de la couleur : lisible en miroir et pour daltoniens | 4 | M | Faible | Rendu |
| Télégraphes uniformes : tout coup de classe Puissant a ≥ 0,3 s de préparation visible (charge, flash, son montant) | 5 | S | Faible | Données d'attaques |
| Effets de statut sur le corps : brûlure (flammes), mouillé (gouttes), gelé (bloc fissuré), ralenti (traînée bleue), étourdi (étoiles) | 4 | S | Faible | Statuts existants |
| Caméra : zoom anticipé sur les KO imminents (cible > 120 % près d'une limite), jamais de tremblement > 14 px | 3 | S | Faible | Caméra |
| Fond d'arène vivant mais sobre : parallaxe lente, réaction discrète aux ultimes (teinte élémentaire 1 s) | 2 | M | Faible | Rendu |
| Écran de victoire animé : vainqueur en pose, statistiques qui défilent, % final et KO décisif rejoué en miniature | 3 | M | Faible | Statistiques de match |
| Aperçu animé des éléments à la sélection : le stickman joue son spécial neutre en boucle dans la carte | 3 | M | Faible | Rendu, sélection |

## 3. Attaques et profondeur

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| Frame data affichée en entraînement : démarrage / actif / recovery / dégâts / classe d'éjection de chaque coup | 4 | S | Faible | Données d'attaques |
| Smash chargé : maintenir attaque + avant charge 0,2–0,9 s, dégâts ×1 à ×1,6, growth +0 à +2,2, vulnérable pendant la charge | 4 | M | Moyen | Animation de charge |
| Attaque en course dédiée (dash attack) par élément, classe Moyen, recovery longue si ratée | 3 | M | Moyen | Animations |
| Dégradation anti-spam : même coup touché 3 fois de suite = -15 % de dégâts jusqu'à toucher avec un autre coup (déjà envisagé dans BALANCE_QA) | 3 | S | Faible | Historique de coups |
| Projectiles destructibles par une attaque légère (déjà prévu pour la boule de feu) généralisé, sauf rocher de Terre (2 coups) | 3 | S | Moyen | Collisions projectile/attaque |
| Rebonds de projectiles sur les piliers (angle réfléchi, dégâts -30 %) | 2 | M | Moyen | Collisions |
| Ultime défensif partiel : bloquer un ultime coûte 40 PV de bouclier au lieu d'être impossible ou gratuit | 3 | S | Moyen | Bouclier, ultimes |

## 4. Interactions élémentaires entre attaques

Règles communes, non négociables pour rester lisible :

1. L'interaction se joue **entre attaques et effets** (projectile contre
   projectile, projectile contre zone/piège/pilier, statut contre statut),
   jamais entre personnages : aucun élément n'est « fort contre » un autre
   en permanence.
2. Une attaque ne déclenche qu'**une** interaction, puis elle est consommée
   ou poursuit sa trajectoire affaiblie de 30 %.
3. Chaque interaction a un effet visuel et sonore unique, reconnaissable en
   moins de 0,3 s, et un nom affiché brièvement en entraînement.
4. Aucune interaction ne crée de dégâts gratuits supérieurs à 6 % ni de
   perte de contrôle supérieure à 0,5 s.
5. Les interactions sont désactivables dans les réglages de match
   (mode « pur » pour comparer).

Matrice des 15 paires (règle lisible par paire) :

| Paire | Règle | Effet chiffré |
|---|---|---|
| Feu × Eau | **Vapeur** : les projectiles se détruisent mutuellement, nuage de vapeur 1,2 s qui masque sans bloquer ; le jet éteint la brûlure | 0 dégât, vision réduite localement |
| Feu × Terre | **Magma** : la boule de feu qui touche un rocher/pilier l'enflamme ; le rocher en vol devient magma | +brûlure 2 %/2 s, vitesse du rocher -15 % ; pilier enflammé blesse au contact 3 % |
| Feu × Air | **Attise** : lame de vent ou tornade traversant une flamme l'amplifie ; la tornade devient tornade de feu | Projectile feu +30 % de taille, +2 % de dégâts ; tornade +brûlure |
| Feu × Foudre | **Plasma** : collision = explosion neutre qui repousse les deux camps | 5 % et éjection classe Léger dans un rayon de 90 px, sans propriétaire |
| Feu × Glace | **Fonte** : le feu fond sol gelé et pilier de glace, la glace éteint la brûlure | Piège supprimé en 0,4 s avec flaque glissante 1 s ; pilier -50 % de durée |
| Eau × Terre | **Boue / érosion** : rocher trempé devient boue lourde ; le jet érode le pilier | Rocher +40 % de gravité, +ralentissement à l'impact ; pilier -50 % de durée |
| Eau × Air | **Trombe** : tornade + eau = trombe qui aspire plus fort ; la lame de vent repousse la vague | Aspiration +25 % ; vague déviée de 20° |
| Eau × Foudre | **Conduction** : éclair dans une zone d'eau (vague, tourbillon, flaque) électrifie la zone 1 s | 4 % + étourdissement 0,25 s à qui y entre, y compris l'émetteur de l'eau s'il y reste |
| Eau × Glace | **Gel de vague** : le pic de glace fige la vague en mur de glace temporaire | Mur 120 × 90 px, 2,5 s, destructible en 2 coups, sert de plateforme |
| Terre × Air | **Poussière** : la bourrasque sur un séisme lève un nuage de poussière ; le rocher, trop lourd, n'est pas dévié | Nuage 1,5 s masquant le sol ; immunité du rocher affichée par un « clang » |
| Terre × Foudre | **Paratonnerre** : le pilier de pierre absorbe l'éclair et le décharge au sol | Éclair annulé, petite onde au sol 3 % rayon 70 px |
| Terre × Glace | **Éclats** : le rocher brise pilier/sol de glace en éclats ; le sol gelé fissure sous le séisme | 4 éclats à 2 % en éventail ; piège de glace détruit |
| Air × Foudre | **Orage** : tornade + éclair = tornade électrique ; la lame de vent accélère l'éclair | Tornade +étourdissement 0,2 s au contact ; éclair +30 % de vitesse |
| Air × Glace | **Tempête de neige / dispersion** : la bourrasque disperse le blizzard mais projette ses éclats | Blizzard -40 % de durée, éclats latéraux 2 % |
| Foudre × Glace | **Bris de gel** : l'éclair sur une cible gelée brise le gel avec dégâts bonus ; le pilier de glace conduit l'éclair vers le sol | +5 % et fin du gel immédiate ; pas de chaîne infinie |
| Même élément | **Choc** : deux projectiles identiques se détruisent ; deux zones identiques fusionnent brièvement | Fusion +20 % de rayon, 0,5 s, dégâts inchangés |

Ordre d'implémentation conseillé : d'abord les 6 paires à projectiles et
pièges (Feu×Eau, Feu×Glace, Eau×Glace, Terre×Foudre, Eau×Foudre,
Feu×Air), playtest, puis le reste seulement si la lisibilité tient.

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| Interactions v1 : 6 paires ci-dessus + règle « une interaction par attaque » | 5 | M | Moyen | Collisions projectile/effet, statuts |
| Interactions v2 : les 9 paires restantes + même élément | 4 | M | Élevé | v1 validée en playtest |
| Journal d'interactions en entraînement (nom + effet quand ça déclenche) | 3 | S | Faible | Entraînement |

## 5. Modes de jeu

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| Réglages de match : vies 1–5, temps 1–10 min ou infini, ultimes on/off, interactions on/off | 4 | S | Faible | Écrans |
| Tournoi local 4–8 joueurs, un seul PC : tableau, vainqueur reste ou élimination directe, manettes réattribuées entre matchs | 4 | M | Faible | Attribution, écrans |
| Rotation « roi de la colline » à 3–4 joueurs sur le même écran, premier à 5 KO | 3 | L | Moyen | 4 combattants simultanés |
| Mode objets optionnel : 1 objet toutes les 20–30 s (soin -30 %, bombe, chaussures de vitesse), désactivé par défaut | 3 | M | Élevé | Objets, équilibrage séparé |
| Défis courts solo sans IA : cibles à éjecter en temps limité, parcours de récupération chronométré | 3 | M | Faible | Cibles, chronomètres |
| 2 contre 2 (4 manettes) | 4 | L | Élevé | Caméra, HUD, collisions d'équipe — après tout le reste |

## 6. Arènes

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| 2 variantes géométriques pures (mêmes règles) : « Large » plateforme 1000 px, plateformes basses ; « Verticale » 3 étages, limite haute rapprochée | 4 | M | Moyen | Données d'arène, seuils à re-simuler |
| Thèmes visuels par élément sur la même géométrie (fond, teinte, particules ambiantes), choix aléatoire ou au vote des 2 joueurs | 3 | M | Faible | Rendu |
| Arène à plateforme mobile lente (période 12 s, amplitude 120 px), désactivable | 3 | M | Moyen | Physique des plateformes |
| Danger d'arène optionnel et télégraphié : geyser central toutes les 25 s, annoncé 2 s avant, éjection classe Moyen | 2 | M | Élevé | Réglages de match |
| Éditeur d'arène minimal : placer 3–5 plateformes, exporter/importer par code texte | 3 | L | Moyen | Données d'arène, partage |

## 7. Entraînement et accessibilité

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| Mode entraînement : mannequin réglable (immobile / marche / saute / bouclier / % réglable 0–300), remise à zéro instantanée | 5 | M | Faible | Aucune IA requise |
| Affichage des hitboxes/hurtboxes et des vecteurs d'éjection (touche bascule) | 4 | S | Faible | Rendu de débogage |
| Ralenti 0,25× / 0,5× et avance image par image en entraînement | 3 | S | Faible | Boucle fixe |
| Tutoriel intégré 90 secondes : bouger, sauter, frapper, éjecter, récupérer, ultime — une consigne à la fois, skippable | 4 | M | Faible | Écrans, mannequin |
| Accessibilité visuelle : mode daltonien (formes + motifs par élément), réduction des flashs, tremblement d'écran réglable 0–100 %, taille du HUD | 4 | M | Faible | Réglages |
| Accessibilité motrice : maintien au lieu d'appuis répétés pour le combo, saut au stick on/off, sensibilité des zones mortes | 3 | S | Faible | Entrées |
| Sous-titres d'événements sonores (« KO », « bouclier brisé », charge d'ultime) | 2 | S | Faible | Audio, HUD |

## 8. Manettes et contrôles

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| Remappage complet par joueur, profils sauvegardés (localStorage), profils nommés | 4 | M | Faible | Entrées, réglages |
| Calibration : zone morte du stick réglable 0,08–0,35 avec visualisation en direct, seuil de gâchette | 3 | S | Faible | Écran de test existant |
| Différencier tilt et smash au stick : inclinaison douce = coup orienté, inclinaison franche + attaque = coup puissant (si smash chargé retenu) | 4 | M | Moyen | Entrées analogiques, attaques |
| Avertissement Bluetooth : badge « latence possible » si la manette n'est pas en USB, recommandation filaire pour les matchs sérieux | 2 | S | Faible | Détection Gamepad |
| Intensité de vibration réglable 0–100 % par joueur | 2 | S | Faible | Réglages |
| Attribution persistante : retrouver automatiquement J1/J2 au rebranchement des mêmes manettes | 3 | S | Faible | Identifiants Gamepad |

## 9. Audio

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| Panoramique stéréo selon la position x de l'événement (-1 à +1), volume selon la distance à la caméra | 3 | S | Faible | WebAudio |
| Musique dynamique : intensité (percussions, arpège) qui monte quand un joueur dépasse 100 % ou en dernière vie | 4 | M | Faible | Moteur musical existant |
| Motifs sonores par élément sur les spéciaux (timbre reconnaissable sans regarder) | 3 | S | Faible | Synthèse |
| Annonceur synthétisé sobre : compte à rebours, KO, « dernière vie », vainqueur | 3 | M | Faible | Synthèse vocale ou formants |
| Mixage : limiteur anti-saturation quand 10+ sons se superposent, priorités (KO > ultime > impact > pas) | 3 | S | Faible | Audio |

## 10. Équilibrage et métriques de playtest

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| Journal de match local exportable (JSON) : éléments, durée, KO par côté, % au KO, ultimes utilisés/touchés, temps de bouclier, coups par type | 5 | M | Faible | Instrumentation |
| Tableau de bord d'équilibrage : matrice de victoires 6×6, durée moyenne, % moyen au KO, alerte si un matchup sort de 35–65 % sur ≥ 20 matchs | 4 | M | Faible | Journal de match |
| Protocole de playtest écrit : 20 matchs par matchup prioritaire (Foudre/Terre, Glace/Terre, Air/Feu, Eau/Air), mêmes joueurs, alternance des côtés | 4 | S | Faible | Journal de match |
| Simulateur de seuils intégré aux données : recalcul automatique des seuils KO quand une valeur change, écart affiché vs cibles BALANCE_QA (±15 %) | 4 | M | Faible | Script d'annexe existant |
| Leviers d'ajustement documentés par symptôme (match trop long → growth Moyen 5,4→6,0 ; bouclier dominant → drain 9→12 PV/s ; etc.) | 3 | S | Faible | BALANCE_QA |
| Mode « laboratoire » : modifier dégâts/cooldowns/poids en direct en entraînement, exporter le diff en JSON | 3 | L | Moyen | Données, entraînement |

## 11. Performance et latence

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| Mesure du temps de frame : HUD développeur (moyenne, p95, pire frame), objectif p95 < 16,7 ms, aucune frame > 33 ms en match | 4 | S | Faible | Boucle |
| Estimation de latence d'entrée : horodatage événement → premier rendu, affichée en entraînement ; cible < 2 frames (33 ms) en USB | 4 | M | Faible | Entrées, rendu |
| Particules adaptatives : plafond dynamique 700 → 250 si le temps de frame dépasse 14 ms en moyenne, sans toucher à la simulation | 3 | S | Faible | Rendu |
| Rendu interpolé sur écrans 120/144 Hz : simulation fixe 60 Hz inchangée, positions interpolées entre deux pas | 4 | M | Moyen | Boucle, rendu |
| Zéro allocation par frame dans la boucle chaude (pools de particules/projectiles, objets réutilisés) | 3 | M | Moyen | Moteur |
| Plafond de résolution interne (DPR ≤ 1,5) avec option qualité, pour tenir 60 fps sur GPU intégré | 3 | S | Faible | Rendu |

## 12. Technique et qualité

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| Tests unitaires de physique/combat en Node (seuils KO, récupération Terre depuis (620,250), gel plafonné, jet d'eau borné x=±560) | 4 | M | Faible | Smoke test existant |
| Rejeu déterministe : graine + journal des entrées par frame, relecture exacte d'un match | 4 | L | Moyen | Simulation déterministe (bannir Math.random du gameplay) |
| CI GitHub Actions : node --check + smoke test à chaque push | 3 | S | Faible | Dépôt GitHub |
| Sauvegarde versionnée des réglages/profils avec migration, bouton réinitialiser | 2 | S | Faible | localStorage |
| PWA hors-ligne : installable, jouable sans réseau après première visite | 3 | M | Faible | Service worker |
| Écran d'erreur propre : si une exception survient en match, retour menu avec rapport copiable au lieu d'un gel | 3 | S | Faible | Moteur |

## 13. Partage et communauté

| Idée | Impact | Effort | Risque | Dépendances |
|---|---|---|---|---|
| Code de défi partageable : éléments, arène, réglages encodés dans l'URL (?a=feu&b=glace&vies=3) | 3 | S | Faible | Réglages de match |
| Capture du KO : bouton ou touche pour télécharger une image PNG de l'instant du KO décisif | 3 | S | Faible | Canvas |
| Export/import de rejeu par fichier ou code texte (dépend du rejeu déterministe) | 4 | M | Moyen | Rejeu déterministe |
| Page itch.io miroir du lien GitHub Pages, avec captures et contrôles | 2 | S | Faible | Aucune |
| Journal des changements en jeu (version, nouveautés) à chaque déploiement | 2 | S | Faible | Aucune |
| Classement local des soirées : victoires cumulées par joueur/élément sur la machine, remise à zéro manuelle | 2 | S | Faible | localStorage |

## Top 10 ordonné des prochaines itérations

1. **Buffer d'entrée + coyote time + indicateur de DI** — le ressenti d'abord,
   effort S, aucun risque d'équilibrage.
2. **Mode entraînement avec mannequin réglable + hitboxes affichables** —
   condition pour tester tout le reste, y compris les interactions.
3. **Interactions élémentaires v1 (6 paires)** — demande explicite de Wez,
   seulement après l'entraînement pour les vérifier une par une.
4. **Journal de match + tableau de bord d'équilibrage** — décider sur des
   chiffres (matrice 6×6, % au KO, durées) plutôt qu'au ressenti seul.
5. **Attrapage anti-bouclier** — corrige le risque structurel n°1 de la V1
   (pas de réponse au bouclier) sans gonfler les dégâts.
6. **Remappage manettes + calibration des zones mortes** — le jeu se joue à
   deux manettes, leur confort est le produit.
7. **Réglages de match + tournoi local** — rejouabilité immédiate en soirée,
   effort faible.
8. **Mesure de latence et de temps de frame + particules adaptatives** —
   demande explicite de Wez, chiffrée avant d'optimiser.
9. **2 arènes géométriques supplémentaires** — variété sans nouvelles règles,
   seuils re-simulés avant livraison.
10. **Audio dynamique + panoramique** — immersion à faible risque, après le
    gameplay.

Hors top 10 mais acté : **IA solo en tout dernier**, comme décidé — le
module existe, son branchement attend que les points 1 à 6 soient stables,
sinon chaque changement de combat casse ses réglages.

## À ne pas faire (scope creep)

- **Multijoueur en ligne** : rollback netcode = un second jeu à maintenir.
  Décision séparée, pas une « amélioration ».
- **IA avant la stabilisation du combat** : elle doit apprendre le jeu final,
  pas ses brouillons.
- **7e élément ou nouveaux personnages** avant que la matrice 6×6 soit
  équilibrée sur données réelles.
- **Tableau de faiblesses type Pokémon** : casse le pilier « l'élément change
  le style, pas le résultat d'avance » et rend les interactions illisibles.
- **Combos à mémoriser / entrées quart de cercle** : casse la prise en main
  en une minute.
- **Objets aléatoires en mode par défaut** : le hasard ne doit pas décider
  des matchs ; option seulement, désactivée par défaut.
- **Comptes, classement en ligne, monétisation, skins payants** : aucun
  rapport avec un jeu local entre amis.
- **Tactile mobile** : deux joueurs sur un téléphone n'a pas de sens pour ce
  format ; le lien reste jouable au clavier/manette sur PC.
- **Dangers d'arène incontrôlables ou aléatoires** : tout danger doit être
  télégraphié, daté et désactivable.
- **Refonte graphique 3D ou assets externes** : le stickman dessiné par code
  est l'identité et la garantie de performance.
