# Game Dev Plan — Stickman élémentaire (titre de travail)

Version : 0.1 — 26 décembre 2026
Statut : à valider par Wez avant développement

## 1. Vision

Jeu de combat 2D type Smash Bros, jouable dans le navigateur sur un seul PC.
Deux stickmen s'affrontent en 1v1 sur une arène à plateformes. Chaque joueur
choisit un élément avant le combat. L'élément définit les statistiques, les
attaques spéciales et l'ultime du personnage.

Piliers de design :

1. **Prise en main immédiate** : deux boutons d'attaque, pas de combos à
   mémoriser. Un joueur qui découvre le jeu doit s'amuser en moins d'une minute.
2. **Éjection, pas barre de vie** : le pourcentage de dégâts augmente la
   distance d'éjection. Le retournement de situation reste possible jusqu'au bout.
3. **L'élément change vraiment le style** : vitesse, poids, portée, récupération
   et rôle tactique différents, pas un simple changement de couleur.
4. **Local d'abord** : deux joueurs sur le même écran, au clavier ou avec deux
   manettes. Mode IA repoussé en toute fin, hors V1 (décision de Wez, 26 décembre 2026 : long à faire, pas prioritaire).

## 2. Périmètre V1

Inclus :

- Menu principal, attribution des manettes/clavier, sélection d'élément,
  combat, pause, écran de victoire, revanche immédiate.
- 6 éléments : Feu, Eau, Terre, Air, Foudre, Glace.
- 1 arène à plateformes.
- Mode : Joueur contre Joueur local uniquement en V1. IA en phase finale, hors V1.
- Clavier partagé, 1 manette + clavier, 2 manettes (USB ou Bluetooth).
- Effets visuels (particules élémentaires, impact, tremblement d'écran),
  sons synthétisés, vibrations manette si disponibles.
- Réglages sauvegardés localement : volume, vibrations, dernier élément choisi.

Hors V1 :

- Multijoueur en ligne.
- Tactile mobile.
- Plusieurs arènes, objets à ramasser, classement, comptes joueurs.
- Personnalisation des stickmen.

## 3. Boucle de jeu

1. Menu : Jouer en 1v1 / Contrôles.
2. Attribution : chaque joueur appuie sur un bouton de sa manette ou confirme
   au clavier pour prendre la place Joueur 1 ou Joueur 2.
3. Sélection : chaque joueur choisit son élément, stats et attaques affichées.
   Les deux joueurs peuvent prendre le même élément (couleurs distinctes).
4. Combat : 3 vies chacun, chronomètre de 5 minutes.
5. Victoire : écran de résultat, statistiques du match (éjections, dégâts
   infligés, élément de chacun), boutons Revanche / Changer d'élément / Menu.

## 4. Combat — règles de base

- **Pourcentage** : chaque coup reçu augmente le %. Plus le % est haut, plus
  l'éjection est longue. Formule d'éjection proportionnelle au %, aux dégâts
  du coup et inversement proportionnelle au poids du personnage.
- **Vies** : 3 par joueur. Éjection hors des limites de l'arène = perte d'une
  vie, réapparition au centre avec 2 secondes d'invulnérabilité.
- **Fin au temps** : à 0:00, le joueur avec le plus de vies gagne ; à égalité,
  le % le plus bas gagne.
- **Mouvement** : course, saut, double saut, chute rapide (bas en l'air),
  traversée des plateformes fines (bas + saut).
- **Défense** : bouclier (bloque les dégâts, recule légèrement, se brise si
  maintenu trop longtemps) et esquive (brève invulnérabilité, recharge courte).
- **Récupération** : le spécial haut sert à revenir sur l'arène. Chaque élément
  récupère différemment : c'est un axe d'équilibrage majeur.
- **Jauge d'ultime** : se remplit en infligeant et en subissant des dégâts.
  Pleine = ultime disponible, une seule utilisation par remplissage.

### Attaques communes (tous éléments)

| Entrée | Au sol | En l'air |
|---|---|---|
| Attaque légère neutre | Enchaînement de 3 coups rapides | Coup aérien neutre |
| Attaque légère + avant | Coup puissant orienté | Coup aérien avant |
| Attaque légère + haut | Coup anti-aérien | Coup aérien haut |
| Attaque légère + bas | Balayage | Plongeon vers le bas |
| Spécial neutre | Attaque élémentaire à distance | Idem |
| Spécial + avant | Attaque élémentaire offensive | Idem |
| Spécial + haut | Récupération élémentaire | Idem |
| Spécial + bas | Attaque élémentaire de zone/contrôle | Idem |
| Ultime | Attaque majeure propre à l'élément | Idem |

## 5. Éléments

Statistiques sur 5 : Vitesse / Poids / Dégâts / Saut / Portée.

### Feu — 3 / 3 / 5 / 3 / 3
Agressif, éjections précoces, récupération moyenne.
- Neutre : boule de feu en ligne droite, brûle brièvement.
- Avant : charge enflammée qui traverse l'adversaire.
- Haut : explosion ascendante, dégâts autour.
- Bas : onde de flammes au sol des deux côtés.
- Ultime : pluie de météorites sur l'arène.

### Eau — 3 / 3 / 3 / 3 / 4
Équilibré, repousse fort, bon contrôle de l'espace.
- Neutre : jet d'eau continu qui repousse sans gros dégâts.
- Avant : vague qui avance et emporte l'adversaire.
- Haut : geyser vertical, bonne hauteur.
- Bas : tourbillon qui attire puis éjecte.
- Ultime : tsunami traversant l'arène.

### Terre — 2 / 5 / 4 / 2 / 2
Lent et lourd, difficile à éjecter, récupération faible : sa faiblesse assumée.
- Neutre : rocher lancé en cloche, gros dégâts.
- Avant : pilier de pierre qui surgit devant lui.
- Haut : tremplin de roche, hauteur limitée.
- Bas : séisme local, éjection verticale.
- Ultime : pluie de rochers massifs.

### Air — 4 / 2 / 2 / 5 / 3
Rapide, léger, meilleure récupération, éjecté tôt.
- Neutre : lame de vent rapide à faible dégâts.
- Avant : tornade horizontale qui déplace l'adversaire.
- Haut : courant ascendant, très grande hauteur, aucun dégât.
- Bas : bourrasque qui repousse vers le bas et les côtés.
- Ultime : cyclone central qui aspire puis éjecte.

### Foudre — 5 / 2 / 3 / 4 / 3
Le plus rapide, dash et téléportation, fragile.
- Neutre : éclair instantané à courte portée.
- Avant : dash électrique qui traverse l'adversaire.
- Haut : téléportation courte dans la direction visée.
- Bas : décharge de zone autour de lui.
- Ultime : orage d'éclairs ciblant l'adversaire.

### Glace — 3 / 4 / 3 / 3 / 4
Contrôle, ralentit et gèle brièvement, dégâts modérés.
- Neutre : pic de glace lancé, ralentit la cible.
- Avant : glissade gelée au sol.
- Haut : pilier de glace qui le propulse.
- Bas : sol gelé temporaire, glissant pour l'adversaire.
- Ultime : blizzard qui gèle l'adversaire quelques secondes.

Aucun avantage élémentaire type Pokémon : l'équilibre vient des statistiques
et des attaques, pas d'un tableau de faiblesses.

## 6. Arène et caméra

- Plateforme principale large, deux plateformes latérales, une plateforme haute.
- Plateformes fines traversables par le bas, sauf la plateforme principale.
- Limites d'éjection : gauche, droite, haut, bas, avec marge au-delà de l'écran.
- Caméra dynamique : suit les deux joueurs, dézoome quand ils s'éloignent,
  zoome quand ils sont proches. Indicateur visuel quand un joueur est hors champ.
- Fond sombre, arène lisible, couleurs élémentaires contrastées. Style mature,
  pas enfantin.

## 7. Contrôles

### Manettes (2 sur le même PC)
- Stick gauche ou croix directionnelle : bouger / viser.
- A / Croix : saut (double saut avec un second appui).
- X / Carré : attaque légère. B / Rond : spécial. Y / Triangle : ultime.
- Gâchettes : bouclier. Boutons supérieurs : esquive. Start : pause.
- Écran d'attribution et de test des boutons avant le combat.
- Déconnexion d'une manette pendant le match : pause automatique.

### Clavier
- Joueur 1 : Q/D bouger, Z saut, S bas, F attaque, G spécial, H bouclier, T ultime.
- Joueur 2 : flèches, pavé numérique 1/2/3/0.
- Limite connue : certains claviers ne lisent pas toutes les touches appuyées
  en même temps par deux joueurs. Les manettes sont la voie recommandée en 1v1.

## 8. IA — phase finale, hors V1

Repoussée en dernier à la demande de Wez le 26 décembre 2026. Le module
src/ai.js existe déjà et est testé, mais il ne sera branché au jeu qu'après
la V1 deux joueurs validée.

Machine à états : approcher, attaquer à portée, défendre, récupérer vers
l'arène, utiliser le spécial à distance, ultime quand la jauge est pleine.
Trois difficultés par temps de réaction, précision et fréquence d'erreurs :
Facile (lent, erreurs fréquentes), Normal, Difficile (réactions rapides,
récupération fiable). L'IA n'a aucun avantage de dégâts ou de vitesse.

## 9. Technique

- Page web unique, Canvas 2D, JavaScript. Aucun asset externe : stickmen
  dessinés et animés par code (squelette articulé), particules par code,
  sons synthétisés via WebAudio.
- Boucle de jeu à pas fixe 60 Hz, indépendante du taux de rafraîchissement.
- Entrées abstraites : clavier et manettes produisent les mêmes actions
  (gauche, droite, haut, bas, saut, attaque, spécial, bouclier, esquive, ultime).
- Éléments définis en données : statistiques et paramètres d'attaques dans une
  table unique, modifiable pour l'équilibrage sans toucher au moteur.
- Plein écran, redimensionnement propre, sauvegarde locale des réglages.

## 10. Phases de développement

Chaque phase se termine par un test jouable. Wez teste la phase 3 avant
l'ajout des éléments restants : le ressenti du combat se valide tôt.

1. **Squelette** : écrans, navigation, attribution clavier/manettes, sélection.
   Test : naviguer dans tous les écrans aux deux manettes et au clavier.
2. **Physique** : arène, mouvement, sauts, plateformes, caméra dynamique.
   Test : se déplacer à deux sans chute ni blocage, caméra toujours lisible.
3. **Combat prototype** : attaques communes, % , éjection, vies, réapparition,
   bouclier, esquive, 2 éléments prototypes (Feu et Eau).
   Test : match complet jouable à deux, éjections et victoire fonctionnelles.
4. **Éléments complets** : Terre, Air, Foudre, Glace, ultimes, jauge.
   Test : chaque spécial et ultime des 6 éléments fonctionne au sol et en l'air.
5. **Polish** : animations des stickmen, particules, impacts, sons, vibrations,
   écran de victoire avec statistiques, réglages.
   Test : partie complète dans les conditions réelles, plein écran.
6. **Équilibrage et correction** : ajustement des statistiques et des éjections,
   chasse aux bugs, performance.
   Test : 60 images/seconde stables, aucun bug bloquant sur la checklist.
7. **IA (hors V1, en dernier)** : brancher src/ai.js, 3 difficultés, récupération fiable.
   Test : l'IA termine un match sans rester bloquée ni se suicider en boucle.

## 11. Checklist de test finale

- Match complet : 2 manettes, 1 manette + clavier, 2 joueurs au clavier.
- Déconnexion/reconnexion d'une manette en plein match.
- Chaque élément : 4 spéciaux + ultime, au sol et en l'air, récupération testée.
- Éjection des 4 côtés, réapparition, fin au temps, revanche, retour menu.
- Redimensionnement et plein écran sans déformation.
- Pause et reprise sans saut de physique.

## 12. Risques connus

- **Ressenti du combat** : c'est le risque principal. Atténué par le prototype
  à 2 éléments validé par Wez avant de produire les 4 autres.
- **Volume des attaques** : 6 éléments × 5 attaques spéciales. Atténué par des
  gabarits réutilisables (projectile, dash, zone, récupération) paramétrés par élément.
- **Manettes génériques** : boutons parfois inversés. Atténué par l'écran de test.
- **Clavier partagé** : touches simultanées limitées selon le matériel.
  Atténué par les manettes, recommandées en 1v1.

## 13. Décisions par défaut (modifiables)

- Titre de travail : « Stickman élémentaire », à remplacer.
- 3 vies, 5 minutes, ultime activé.
- Musique : boucle synthétisée discrète, coupable dans les réglages.
- Après la V1, pistes possibles : arènes supplémentaires, objets, mode
  tournoi local, puis seulement ensuite la question de l'online.

## 14. Définition de « terminé » pour la V1

Deux joueurs peuvent brancher deux manettes, choisir chacun un élément,
jouer un match complet de 3 vies avec éjections, ultimes et écran de
victoire, enchaîner une revanche, sans bug bloquant et à 60 images/seconde.
Wez a validé le ressenti du combat. L'IA vient après, hors V1.

## 15. Latence (ajouté le 26 décembre 2026 à la demande de Wez)

Priorité explicite, à traiter après la V1 jouable. Déjà acquis par conception :
jeu 100 % local sur un seul PC, aucun serveur, aucune latence réseau ;
boucle à pas fixe 60 Hz ; entrées lues à chaque frame ; aucun asset chargé
pendant le combat. À mesurer ensuite : délai entrée → affichage, stabilité
du temps de frame, coût du rendu des particules. Si un mode en ligne est
envisagé un jour, il exigera une architecture dédiée (rollback netcode),
décision séparée.

## 16. Interactions élémentaires entre attaques (ajouté le 26 décembre 2026 à la demande de Wez)

À concevoir dès la V1 jouable, avant l'équilibrage fin. Principe : certaines
attaques réagissent entre elles ou avec les effets posés sur l'arène, sans
créer de tableau de faiblesses permanent entre personnages. Pistes à tester :
eau contre feu (extinction, vapeur qui masque brièvement), feu contre glace
(fonte du sol gelé et des piliers), glace contre eau (gel de la vague/du
tourbillon), foudre contre eau (conduction, zone électrifiée), terre contre
foudre (blocage de l'éclair par un pilier), air contre feu (attise les
flammes, dévie les projectiles légers), air contre glace (disperse le
blizzard). Chaque interaction doit être lisible visuellement, symétrique en
opportunités, et mesurée en playtest avant d'être gardée.
