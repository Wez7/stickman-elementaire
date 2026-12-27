# Récupération personnages du 26 décembre + plan refonte attaques

Étape 1 (documentation et inventaire, aucun déploiement), 2026-12-27.
Ordre de Wez : récupérer les personnages d'hier (forme et mouvements),
wiki GitHub de chaque attaque par input et par élément
(`docs/WIKI_ATTAQUES.md`, généré par `tools/gen-wiki.mjs`), refaire
chaque attaque, validation ChatGPT de la distinctivité et de la
correspondance au wiki.

## 1. Personnages du 26 décembre : ce qui est récupérable, exactement

Version visée : refonte animations/esthétique déployée nuit du 26 au
27 décembre, commits racine `75e8c41`, `src/` `f92896a`, tests
`fad99dd`, docs `499059e`, tools `1e6da0f`, Pages #47 en vert,
966 assertions. Corps sombre premium, membres effilés, halo, bandeaux
Verlet, MotionProfile par élément, apparition/esquive/bouclier/grab
par élément, menus sombre verre dépoli, arène parallaxe 6 couches.

### Sources locales vérifiées le 2026-12-27

- **Aucun dépôt git local** dans `workspace/jeu-stickman-elementaire/`
  (`git status` : not a git repository). La version du 26 au soir
  n'existe localement dans aucun fichier intact.
- `dist/stickman-elementaire.html` et `upload/index.html` : bundle du
  27 décembre 10:28, md5 identique, écrasé depuis. Pas la version du 26.
- Aucune capture locale de la version du 26 au soir : les dossiers
  `propositions/captures-*` commencent à la DA1 du 27 matin.
  `propositions/da1/da2/da3-*.html/png` sont les maquettes de nuit,
  pas le jeu déployé.
- **Seule copie intacte : le dépôt GitHub** `Wez7/stickman-elementaire`,
  commits `75e8c41` (racine, bundle un fichier) et `f92896a` (`src/`).
  Récupération = télécharger ces fichiers depuis GitHub via le Chrome
  de Wez (connecteur GitHub en lecture seule sur dépôt non sélectionné,
  refus 403 constatés le 26). Étape navigateur, parent.

### Ce qui du 26 vit encore dans le code actuel (vérifié par grep)

Les **mouvements** n'ont pas été perdus, seule la **forme** a changé :

| Élément du 26 | État actuel dans `src/render.js` |
|---|---|
| `MOTION_PROFILES` 6 éléments (timing, easing, overshoot, tracks, lag distal, gait, bandana) | présent, lignes 1419-1550, utilisé par `strikeCurve` et les poses |
| Keyframe tracks anticipation/contact/follow-through, chaîne bassin→torse→bras→poignet | présent (`sampleTrack`, `archetypeOf`) |
| Poses par état, `computePose`, IK `refinePoseV3`, pieds ancrés, `CROUCH_POSES` par élément | présents |
| Apparition/réapparition par élément (`SPAWN_PROFILES`, `spawnStateOf`, `drawSpawnFx`) | présente, effets re-teintés DA1 |
| Bouclier et grab par élément (`drawShieldShape`, `drawGrabFx`), esquive par élément | présents |
| Bandeaux Verlet, signatures d'état, démarche par élément | présents |
| Similarité 0/150 quasi-copie (audit) | `tools/audit-similarite.mjs` présent, à relancer après refonte |

### Écarts code actuel vs 26 au soir (la forme)

- Corps : sombre premium + halo + glow → noir plein `#131210` sur
  papier `#efe6d4`, membres arrière `#2e2c29`, œil crème, zéro texture,
  zéro reflet. Bras au profil effilé cinq points à liseré crème
  (passe du 27, défauts nommés par Wez : bras flottant, pieds et
  mains bizarres).
- Palette : néon élémentaire → encres pigmentaires DA1
  (`ELEMENT_COLORS`, `DA1_REMAP`).
- Effets d'attaque : swoosh signés code → sprites générés DA1
  postérisés (`src/assets-da1.js`, 828 Kio embarqués) agrandis aux
  sites d'appel. C'est le défaut central nommé par Wez le 27 :
  image statique agrandie, aucune direction, aucune traînée.
- Arène/menus : sombre verre dépoli parallaxe 6 couches → papier,
  lavis généré (`src/assets-decor.js`), menu affiche de duel,
  sélection validée par Wez (à conserver telle quelle).
- Limites blast : ±1180/-960/780 → ±1180/-1850/780 (haut élargi le 27,
  KO verticaux tardifs, décision Wez en attente).

### Récupération à faire (étape 2, après autorisation)

1. Télécharger depuis GitHub `src/render.js` au commit `f92896a` et le
   bundle racine `75e8c41`, les archiver localement
   (`propositions/recuperation-26/`) sans écraser le code actuel.
2. Extraire du render du 26 uniquement la forme du corps : silhouette,
   épaisseurs de membres, tête, bandeau, accessoires, halo éventuel.
   Garder les mouvements actuels (ils sont ceux du 26, inchangés).
3. Décision Wez requise avant fusion : fond sombre du 26 ou papier
   actuel avec corps du 26 adapté. Les deux ne se mélangent pas sans
   choix : halo et glow du 26 sont pensés pour fond sombre, illisibles
   sur papier (documenté `docs/SPRITES_ATTAQUE_METHODE.md`).
4. Écriture superflue supprimée dans la même passe (inventaire dans
   `docs/SPRITES_ATTAQUE_METHODE.md`) : surtitre tous écrans, HUD nom
   d'élément et ULTIME permanent, libellés J1/J2 au-dessus de la tête.

## 2. Refonte des attaques par archétypes (contre le wiki)

Principe (`docs/SPRITES_ATTAQUE_METHODE.md`, proposition 1, 0 €) :
archétypes procéduraux paramétriques croisés avec les six grammaires
du wiki. Suppression des images dominantes. Chaque attaque refaite
doit correspondre à sa ligne du wiki : mouvement, direction, portée,
timing, effet, distinction au même input.

| Archétype | Attaques concernées | Règle visuelle |
|---|---|---|
| Projectile | Boule ardente, Goutte lourde, Rocher lancé, Étincelle traqueuse, Éclat de grêle, Prison cristalline | né à la main, tête 0,25-0,45 H noyau = hitbox, queue d'historique effilée, particules abandonnées, burst d'impact |
| Arc mêlée | légères avant/haut/bas, aériennes, jabs | croissant d'historique du membre, rayon = portée réelle du wiki, directionnel asymétrique |
| Estoc / ligne | Pointe de cristal, Lance d'éclair, Frappe d'arc, Rafale concentrée | ligne droite ou brisée selon grammaire, pointe au contact |
| Zone / sol | Balayages, Faille, Contre-courant, Talon dépressurisé, objets posés, surfaces | bord dessiné = hitbox, progression = temps restant, marqueur exact |
| Nova / aspiration | Bulle de pression, Trombe, Cyclone, Souffle du dragon (cône) | télégraphe lisible, aspiration montrée par vecteurs, expulsion directionnelle |
| Dash voyageur | Bélier, Surf, Rouleau, Courant porteur, Double impulsion, Patin | corps + traînée d'historique, trajectoire entière lisible |
| Récupération | Réacteur, Lasso, Catapulte, Sphère, Arc de retour, Rebond de cristal | six logiques distinctes : impulsion, attache, construction, rebond, téléportation, rupture |
| Ultime | Phénix, Raz-de-marée, Rupture, Ouragan, Réseau d'orage, Glacier | gel/télégraphe, climax 6-12 frames, conséquence terrain, jamais effet normal agrandi |
| Grab | 6 saisies | main qui saisit, projection selon angle du wiki, effet élémentaire au contact |

Ordre des lots (chaque lot : code → planche contact → ChatGPT →
correction → intégration, frame data inchangée) :

1. **Lot référence** : projectile Feu, arc avant des 6 éléments
   (même input, distinctivité maximale à prouver), zone Terre,
   ultime Feu. Valide les archétypes avant déclinaison.
2. **Lot par élément** (6 lots de 14 attaques + grab) : un élément
   complet à la fois, planche par élément envoyée à ChatGPT avec les
   lignes wiki correspondantes.
3. **Lot distinctivité croisée** : planches par input (15 inputs ×
   6 éléments, tableaux du wiki section distinctivité), ChatGPT juge
   silhouette pure et niveaux de gris sans couleur.
4. **Intégration** : tests 1009 assertions maintenus + nouvelles,
   audit similarité relancé (cible 0/150), bundle syntaxe vérifiée,
   déploiement et test PC, point WhatsApp.

## 3. Validation ChatGPT : critères

Par lot, envoi à ChatGPT (Think activé vérifié, recherche web non
activée) : planche contact anticipation/frappe/impact/récupération,
version silhouette pure, version niveaux de gris, extrait wiki du lot.
Questions fermées, réponse chiffrée exigée :

1. Chaque attaque correspond-elle au mouvement décrit dans le wiki ?
   Oui/non par attaque, écart nommé.
2. Au même input, les six se distinguent-elles sans la couleur ?
   Note par paire confondue.
3. La direction et la portée se lisent-elles sur la frame de frappe ?
4. Paramètres concrets de correction, applicables en code.

Refus automatique : membre détaché ou flottant, forme sans direction,
bord dessiné ≠ hitbox, effet-image statique, écriture superflue,
attaque reconnaissable seulement par sa couleur. Limite connue :
envoi de fichier ChatGPT bloqué le 27 à 11:50 (contrôle d'ajout
inactionnable), Gemini en repli selon protocole ; réessayer ChatGPT
à chaque lot, nommer le blocage s'il persiste.

## Limites de cette étape

- Aucun fichier du 26 récupéré à cette étape : copie intacte sur
  GitHub uniquement, téléchargement navigateur à faire par le parent.
- Wiki généré depuis code + moveset : les descriptions de mouvement
  sont celles de Wez (26 décembre), les chiffres ceux du code actuel.
  Tout écart description/code découvert en refonte se corrige dans la
  source, puis régénération.
- Aucune attaque refaite, aucun déploiement à cette étape.
