# Équilibrage et QA — Stickman élémentaire V1

Branche ÉQUILIBRAGE/QA. Valeurs de départ à injecter dans les données
(`src/elements.js`, constantes du moteur), à ajuster après les tests de
ressenti de Wez. Géométrie de référence (CONTRACT.md) : plateforme principale
x ∈ [-420, 420], surface y=0 ; plateformes fines à y=-150 et y=-300 ;
éjection si |x| > 760, y < -620 ou y > 460 ; combattant ≈ 34 × 92 px,
position aux pieds. Boucle fixe 60 Hz.

## 1. Physique de base (valeurs de départ)

| Paramètre | Valeur | Justification |
|---|---|---|
| Gravité de base | 1800 px/s² × `gravityScale` | Chute franche, pas flottante |
| Vitesse de chute max | 920 px/s (× gravityScale) | ≈ 10 hauteurs de personnage/s |
| Chute rapide (bas en l'air) | × 1,55, plafond 1400 px/s | Outil défensif/offensif réel |
| Accélération au sol | 4000 px/s² | Pleine vitesse en ≈ 0,1 s |
| Friction au sol | 3600 px/s² | Arrêt en ≈ 0,12 s, pas de patinage |
| Accélération aérienne | 2600 px/s² | Contrôle en l'air sans annuler l'éjection |
| Décélération horizontale en hitstun | 500 px/s² | Base du calcul des seuils (§3) |
| Influence directionnelle (DI) | ±12° sur l'angle d'éjection | Donne une défense active à la victime |
| Invulnérabilité de réapparition | 2,0 s, % remis à 0, jauge d'ultime conservée | Retour en jeu lisible, comeback possible |
| Aimantation de bord | ±18 px autour du bord de plateforme | Pas d'accrochage de corniche en V1 : la récupération doit rester généreuse |

### Par élément (dérivé des stats du plan)

Formules : `runSpeed = 300 + 40 × vitesse` ; `airSpeed = 0,85 × runSpeed` ;
`jumpVel = 700 + 45 × saut` ; `doubleJumpVel = 0,85 × jumpVel` ;
facteur de poids : stat 2 → 0,85 ; 3 → 1,00 ; 4 → 1,12 ; 5 → 1,25.

| Élément | Course | Air | Saut | Double saut | gravityScale | Poids | Hauteur de saut* |
|---|---|---|---|---|---|---|---|
| Feu | 420 | 357 | 835 | 710 | 1,00 | 1,00 | 194 px |
| Eau | 420 | 357 | 835 | 710 | 1,00 | 1,00 | 194 px |
| Terre | 380 | 323 | 790 | 672 | 1,08 | 1,25 | 160 px |
| Air | 460 | 391 | 925 | 786 | 0,90 | 0,85 | 264 px |
| Foudre | 500 | 425 | 880 | 748 | 0,96 | 0,85 | 224 px |
| Glace | 420 | 357 | 835 | 710 | 1,05 | 1,12 | 184 px |

\* Hauteur = jumpVel² / (2 × 1800 × gravityScale). Contrôle : Terre, le plus
faible sauteur, monte de 160 px > 150 px (hauteur des plateformes latérales) :
il peut les atteindre en un saut, de justesse. Air monte à 264 px et enchaîne
un double saut de ≈ 190 px : depuis le sol il approche y ≈ -450, sous la
limite haute (-620) avec marge. Traversée de la plateforme principale
(840 px) : 1,7 s pour Foudre, 2,2 s pour Terre.

## 2. Formule d'éjection

```
percentAfter = percent + damage
V = (base + growth × percentAfter) / weightFactor      // px/s, vitesse initiale
vx = V × cos(angle),  vy = -V × sin(angle)
```

- `base` et `growth` sont des paramètres **par attaque** (données), pas par élément.
- Pendant le hitstun : gravité normale, décélération horizontale 500 px/s²,
  pas de contrôle sauf DI (±12°).
- **Hitstun** : `frames = clamp(4 + V/30, 8, 50)` à 60 Hz.
  Exemples vérifiés : V=300 → 14 f (0,23 s) ; 550 → 22 f ; 800 → 31 f ;
  1100 → 41 f ; 1400 → 50 f (0,83 s, plafond).
- **Hitstop** (gel d'impact des deux combattants) : 3 frames (léger),
  5 frames (moyen), 7 frames (puissant/ultime). Lisibilité des gros coups.

### Classes d'attaques de référence

| Classe | Dégâts | base | growth | Angle typique | Exemples |
|---|---|---|---|---|---|
| Léger | 4–6 % | 220 | 2,8 | 35–50° | jab, aérien neutre, projectile faible |
| Moyen | 7–10 % | 260 | 5,4 | 40–45° | tilt avant, spécial neutre, dash |
| Puissant | 12–16 % | 330 | 7,0 | 40–45° (80° vertical) | smash avant, séisme, pilier |
| Ultime (coup final) | 18–24 % | 430 | 8,5 | 40–50° | dernier coup de l'ultime uniquement |

Vitesses de lancement résultantes (poids moyen, facteur 1,00) :
coup moyen à 0 % → 303 px/s ; 50 % → 573 ; 100 % → 843 ; 150 % → 1113.
Coup puissant à 0 % → 428 ; 50 % → 778 ; 100 % → 1128 ; 150 % → 1478.

Règle d'équilibrage : tout écart à ces classes doit être justifié dans les
données (ex. projectile de Glace = léger + ralentissement). La stat
« Dégâts » de l'élément module les dégâts de ±10 % par point d'écart à 3
(Feu 5 → +20 % de dégâts, Air 2 → -10 %), **sans** toucher à base/growth :
l'éjection reste prévisible, seul le % monte plus ou moins vite.

## 3. Seuils d'éjection visés (vérifiés par simulation)

Simulation discrète (script en annexe) : lancement depuis le centre de la
plateforme (0,0), angle 42°, gravité 1800, décélération horizontale
500 px/s², **sans DI ni récupération**. KO = franchissement d'une limite
d'éjection ou chute sous y=460 hors plateforme. Le % indiqué est le %
**avant** le coup.

| Coup | Léger (0,85 : Air, Foudre) | Moyen (1,00 : Feu, Eau) | Lourd (1,25 : Terre) |
|---|---|---|---|
| Léger 5 % | 223 % | 277 % | > 300 % |
| **Moyen 8 %** | **103 %** | **131 %** | **178 %** |
| **Puissant 14 %** | **62 %** | **83 %** | **119 %** |
| Ultime 20 % | 31 % | 49 % | 78 % |

Lecture design :

- Un coup moyen ne tue depuis le centre qu'après ≈ 100–180 % selon le poids :
  les vies durent, le % a le temps de monter, les retournements existent.
- Un coup puissant tue un poids moyen vers 83 % depuis le centre : c'est
  l'outil de finition, il doit être lent et punissable en contrepartie.
- L'ultime tue un poids moyen dès ≈ 49 % depuis le centre : acceptable
  uniquement parce qu'il est rare (§4), télégraphié et esquivable/bloquable
  partiellement. Seul son coup final utilise la classe Ultime.
- Près du bord (x=350), les seuils chutent fortement (coup moyen ≈ 21 % sur
  poids moyen, sans récupération). En partie réelle, double saut + spécial
  haut récupèrent une grande partie de ces situations : le seuil pratique
  près du bord est estimé à +40–60 points de % au-dessus du seuil simulé,
  selon la qualité de récupération de l'élément. C'est voulu : le bord est
  dangereux, la récupération est une compétence.
- Éjection verticale (angle 80°, coup puissant, poids moyen) : ≈ 157 %.
  La limite haute (-620) est loin : les KO verticaux restent des finitions
  tardives, pas la norme.

Tolérance d'acceptation : seuils mesurés en jeu à ±15 % des valeurs ci-dessus.

## 4. Défense et jauge d'ultime

### Bouclier
- 60 PV. Drain en maintien : 9 PV/s (6,7 s de maintien seul avant casse).
- Dégâts au bouclier : `damage × 1,15` (× 1,6 pour la classe Puissant :
  c'est le brise-bouclier, faute d'attrapage en V1).
  Vérifié : ≈ 6,5 coups moyens bloqués avant casse, hors drain.
- Régénération : 14 PV/s après 0,8 s sans bouclier.
- Shieldstun : `frames = 4 + damage × 0,9` ; recul du défenseur
  proportionnel à V × 0,35, friction au sol normale.
- Casse : étourdissement 2,2 s, bouclier restauré à 30 PV ensuite.
- Pas de dégâts à travers le bouclier, mais le recul peut éjecter près du bord.

### Esquive
- Au sol (direction + esquive) : roulade 0,32 s, invulnérable de la frame 4
  à 20, déplacement ≈ 150 px, recharge totale 0,55 s avant la suivante.
- Sur place (sans direction) : 0,28 s, même fenêtre d'invulnérabilité.
- En l'air : 0,35 s, conserve l'élan, **une seule par phase aérienne**
  (réinitialisée à l'atterrissage ou quand on se fait toucher).
- L'esquive ne traverse pas les plateformes fines vers le bas (bas + saut
  reste le seul moyen).

### Jauge d'ultime
- 0–100. Gain : dégâts infligés × 1,1 + dégâts subis × 0,7. Aucun gain passif.
- Vérifié : infliger 70 % et subir 35 % → 101,5 (jauge pleine) ;
  infliger 60 % et subir 50 % → 101. Soit environ **un ultime par vie**
  en match équilibré, 2–3 par match et par joueur au maximum.
- Jauge conservée après perte d'une vie (comeback), consommée à l'activation
  même si l'ultime ne touche pas.
- Activation : 0,25 s de télégraphe visuel/sonore avant l'effet, pendant
  laquelle l'utilisateur est vulnérable.

### Cooldowns des spéciaux (départ)
Neutre 0,45–0,9 s selon portée ; avant 1,2–2,0 s ; haut : une fois par phase
aérienne (réinitialisé à l'atterrissage) ; bas 1,5–3,0 s. Aucun spécial ne
doit pouvoir être enchaîné en boucle sans fenêtre de punition d'au moins
0,25 s après un échec.

## 5. Risques d'équilibrage par élément et contre-mesures

### Feu (dégâts 5)
- Risque : +20 % de dégâts + classe Puissant = KO trop précoces, boule de feu
  spamée à distance.
- Contre-mesures : brûlure plafonnée à 3 % sur 2 s, non cumulable ;
  cooldown boule de feu 0,8 s, projectile destructible par une attaque ;
  récupération moyenne assumée (hauteur du spécial haut ≤ 260 px).

### Eau (repoussée forte)
- Risque : jet continu = éjection sans dégâts près du bord, frustration,
  partie gagnée sans jamais monter le %.
- Contre-mesures : le jet repousse avec une force **décroissante** avec le %
  de la cible inversée (fort à bas %, faible à haut %) et ne peut pas pousser
  au-delà de x=±560 par lui-même ; durée max 1,2 s, cooldown 2,5 s ;
  la vague avant est lente à démarrer (0,3 s de télégraphe).

### Terre (poids 1,25, lent)
- Risque double : injouable si éjecté tôt (récupération faible = mort à
  60 % près du bord), ou mur injouable si ses dégâts compensent trop.
- Contre-mesures : garantir par test qu'il récupère depuis (x=620, y=250)
  avec double saut + spécial haut ; rocher en cloche lent (vitesse 520 px/s)
  et télégraphié ; pilier avant cooldown 2,0 s ; ses coups puissants sont
  les plus lents du jeu (démarrage ≥ 0,35 s).

### Air (léger, récupération maximale)
- Risque : quasi intuable par éjection (revient de partout), parties qui
  traînent, harcèlement aérien sans risque.
- Contre-mesures : dégâts -10 %, aucun coup de classe Puissant sauf le
  plongeon bas ; courant ascendant sans dégâts et vulnérable pendant
  0,4 s ; poids 0,85 = KO par coup puissant dès 62 % depuis le centre.

### Foudre (vitesse 5, téléportation)
- Risque : téléportation = récupération gratuite + approche impossible à
  punir ; dash qui traverse tout.
- Contre-mesures : téléportation ≤ 240 px, cooldown 1,8 s, 0,18 s de
  vulnérabilité à l'arrivée, pas d'invulnérabilité pendant le dash avant ;
  éclair neutre portée ≤ 200 px.

### Glace (contrôle)
- Risque : gel en chaîne = perte de contrôle totale, le pire ressenti possible.
- Contre-mesures strictes : gel max 0,9 s, **immunité au gel 3 s** après un
  gel, gel impossible sous 40 % (remplacé par ralentissement) ;
  ralentissement -30 % de vitesse, 1,2 s, non cumulable ; sol gelé 4 s max,
  un seul à la fois ; blizzard ultime : gel 1,5 s max, une fois.

### Risques transverses
- **Bouclier trop fort** (pas d'attrapage en V1) : compensé par le drain,
  le ×1,6 des coups puissants et le recul vers le bord. À surveiller en test :
  si les joueurs bloquent > 30 % du temps, augmenter le drain à 12 PV/s.
- **Spam d'un seul coup** : pas de dégradation (stale moves) en V1 ;
  compensé par les cooldowns et les fenêtres de punition. Si un spam domine
  les tests, ajouter -15 % de dégâts après 3 usages identiques consécutifs.
- **Matchups extrêmes** à tester en priorité : Foudre vs Terre (vitesse
  contre mur), Glace vs Terre (contrôle contre lent), Air vs Feu
  (récupération contre dégâts), Eau vs Air (repoussée contre léger).
- **Durée de match cible** : 2 à 4 minutes pour 3 vies. Si les matchs
  dépassent 4 min en test, monter growth de la classe Moyen de 5,4 à 6,0
  avant de toucher au reste.

## 6. Checklist de test manuelle

Cocher chaque ligne sur la build V1. Noter build, navigateur, manettes utilisées.

### A. Entrées — manettes
- [ ] A1. Deux manettes USB : attribution J1/J2 dans l'ordre d'appui, aucun échange en cours de match.
- [ ] A2. Deux manettes Bluetooth : idem, latence imperceptible au ressenti.
- [ ] A3. Une manette + clavier J1, puis une manette + clavier J2.
- [ ] A4. Écran de test : chaque bouton/stick/croix répond, manette générique incluse.
- [ ] A5. Déconnexion d'une manette en plein match : pause automatique, message clair.
- [ ] A6. Reconnexion de la même manette : reprise possible, attribution conservée.
- [ ] A7. Déconnexion dans les menus : pas de blocage, retour possible au clavier.
- [ ] A8. Vibrations sur gros impacts, désactivables dans les réglages.
- [ ] A9. Stick : zone morte correcte, pas de dérive, diagonales lues (haut+avant).
- [ ] A10. Boutons maintenus au lancement du match : aucun saut/attaque parasite.

### B. Entrées — clavier
- [ ] B1. J1 seul (ZQSD + F/G/H/R/T) : match complet contre IA.
- [ ] B2. J2 seul (flèches + pavé numérique) : match complet contre IA.
- [ ] B3. Deux joueurs au clavier : touches simultanées (les deux courent, sautent, attaquent) ; noter toute touche perdue (ghosting matériel).
- [ ] B4. Échap = pause/retour partout, Entrée = confirmer, aucun conflit J1/J2 sur Entrée.
- [ ] B5. Perte de focus de la fenêtre en plein match : pause, pas de touches coincées au retour.

### C. Écrans et boucle de jeu
- [ ] C1. Menu → attribution → sélection → combat → victoire → revanche : boucle complète sans rechargement.
- [ ] C2. Sélection : stats et attaques affichées pour les 6 éléments, même élément des deux côtés (couleurs distinctes).
- [ ] C3. Retour arrière à chaque écran (sélection → attribution → menu).
- [ ] C4. Pause en match : reprise sans saut de physique, abandon vers menu, redémarrage du match.
- [ ] C5. Écran de victoire : vainqueur, éjections, dégâts, éléments corrects.
- [ ] C6. Revanche immédiate : mêmes éléments, % et vies réinitialisés, jauges à 0.
- [ ] C7. Changer d'élément après un match : retour sélection, attribution conservée.
- [ ] C8. Réglages (volume, vibrations, musique) : appliqués et retrouvés après rechargement.
- [ ] C9. Plein écran et redimensionnement en plein match : pas de déformation, pas de perte d'entrées.
- [ ] C10. Rechargement de la page en plein match : retour propre au menu.

### D. Combat — règles
- [ ] D1. Éjection des 4 côtés (gauche, droite, haut, bas) : perte de vie, réapparition centrale, invulnérabilité 2 s.
- [ ] D2. Seuils mesurés : coup moyen et puissant depuis le centre sur léger/moyen/lourd, à ±15 % du tableau §3.
- [ ] D3. Fin au temps (5:00) : vainqueur aux vies, puis au % le plus bas à égalité de vies.
- [ ] D4. Double saut, chute rapide, traversée des plateformes fines (bas + saut), atterrissage sur chaque plateforme.
- [ ] D5. Bouclier : blocage sans dégâts, recul, drain, casse après maintien, étourdissement, régénération.
- [ ] D6. Esquives sol/place/air : invulnérabilité réelle, une seule esquive aérienne par phase.
- [ ] D7. Jauge d'ultime : remplissage ≈ 1 par vie, télégraphe 0,25 s, consommation même en cas d'échec, conservation après perte de vie.
- [ ] D8. DI : trajectoire modifiable visiblement, sans annuler un KO franc à haut %.
- [ ] D9. Deux combattants qui se croisent/se superposent : pas de blocage, pas de téléportation.
- [ ] D10. Projectile contre projectile, projectile contre bouclier, projectile qui sort de l'arène.

### E. Éléments (× 6)
- [ ] E1. Chaque spécial (neutre/avant/haut/bas) au sol et en l'air : effet, dégâts, cooldown conformes.
- [ ] E2. Récupération de chaque élément depuis (x=±620, y=250) et (x=±560, y=380) : retour possible, Terre inclus.
- [ ] E3. Ultime de chaque élément : télégraphe, effet, coup final, esquive possible.
- [ ] E4. Glace : gel impossible sous 40 %, immunité 3 s après gel, ralentissement non cumulable.
- [ ] E5. Eau : le jet seul ne pousse pas au-delà de x=±560.
- [ ] E6. Foudre : téléportation ≤ 240 px, vulnérable à l'arrivée.
- [ ] E7. Matchups prioritaires joués : Foudre/Terre, Glace/Terre, Air/Feu, Eau/Air (2 matchs chacun, noter durée et écart de vies).

### F. IA
- [ ] F1. Facile : battable par un débutant, erreurs visibles, récupère quand même.
- [ ] F2. Normal : match serré pour un joueur moyen, utilise spéciaux et ultime.
- [ ] F3. Difficile : réactions rapides, récupération fiable, sans avantage de stats (vérifier dégâts identiques).
- [ ] F4. IA éjectée loin/bas des deux côtés, aux 3 difficultés : pas de suicide en boucle (10 éjections par difficulté, ≥ 8 récupérations réussies en Difficile quand la récupération est physiquement possible).
- [ ] F5. IA contre chaque élément joueur ; IA avec chaque élément (6 × 1 match court).
- [ ] F6. IA jamais bloquée contre un bord, une plateforme ou en état d'attente > 2 s.

### G. Performance et robustesse
- [ ] G1. 60 images/seconde stables en match avec particules et ultimes (compteur ou ressenti + enregistrement).
- [ ] G2. Match complet de 5 minutes sans ralentissement progressif ni fuite mémoire visible.
- [ ] G3. Audio : aucun son manquant/plantage si le navigateur bloque l'audio avant interaction ; mute fonctionnel.
- [ ] G4. Aucune erreur console pendant une session complète menu → 3 matchs → menu.
- [ ] G5. Chrome et Edge testés ; Firefox en bonus (manettes incluses).

## 7. Critères d'acceptation V1

La V1 est acceptée si **toutes** ces conditions tiennent :

1. **Boucle complète** : deux manettes branchées, attribution, choix des
   éléments, match 3 vies, écran de victoire, revanche — sans bug bloquant,
   sans rechargement de page.
2. **Entrées** : 2 manettes, 1 manette + clavier, 2 joueurs au clavier et
   mode IA fonctionnent ; déconnexion d'une manette = pause propre et reprise.
3. **Seuils** : éjections mesurées à ±15 % du tableau §3 (coup moyen
   ≈ 103/131/178 %, coup puissant ≈ 62/83/119 % selon poids, depuis le centre).
4. **Éléments** : 6 éléments × (4 spéciaux + ultime) fonctionnels au sol et
   en l'air ; récupération de Terre validée depuis les points de test E2 ;
   aucun gel en chaîne possible (E4).
5. **IA** : 3 difficultés jouables, aucun blocage, récupération conforme à F4,
   aucun avantage de statistiques.
6. **Rythme** : match 3 vies entre 2 et 4 minutes en 1v1 équilibré ;
   ≈ 1 ultime par vie et par joueur.
7. **Performance** : 60 images/seconde stables, plein écran propre,
   aucune erreur console sur une session complète.
8. **Ressenti** : Wez a joué le prototype puis la V1 et validé le ressenti
   du combat (critère du plan, non négociable).

## Annexe — script de vérification des seuils

Reproduit le tableau du §3 (Python 3, aucune dépendance) :

```python
import math

def ko(v, angle=42, x0=0):
    # Lancement depuis (x0, 0), gravite 1800, decel. horizontale 500, sans DI/recuperation.
    x, y = float(x0), 0.0
    vx = v * math.cos(math.radians(angle))
    vy = -v * math.sin(math.radians(angle))
    dt = 1 / 240
    for _ in range(240 * 6):
        vy += 1800 * dt
        vx = max(0, vx - 500 * dt)
        x += vx * dt; y += vy * dt
        if x > 760 or y < -620 or y > 460:
            return True
        if vy > 0 and y >= 0 and abs(x) <= 420:
            return False
    return False

def seuil(base, growth, damage, weight):
    for p in range(0, 301):
        if ko((base + growth * (p + damage)) / weight):
            return p
    return ">300"

for nom, base, growth, dmg in [("leger",220,2.8,5), ("moyen",260,5.4,8),
                               ("puissant",330,7.0,14), ("ultime",430,8.5,20)]:
    print(nom, {w: seuil(base, growth, dmg, wf)
                for w, wf in [("leger .85",.85), ("moyen 1.00",1.0), ("lourd 1.25",1.25)]})
# Sortie : leger {'leger .85': 223, 'moyen 1.00': 277, 'lourd 1.25': '>300'}
#          moyen {'leger .85': 103, 'moyen 1.00': 131, 'lourd 1.25': 178}
#          puissant {'leger .85': 62, 'moyen 1.00': 83, 'lourd 1.25': 119}
#          ultime {'leger .85': 31, 'moyen 1.00': 49, 'lourd 1.25': 78}
```

## 8. Playtest frère — équilibrage 2026-12-27 (mesuré moteur)

Les sections 1-7 ci-dessus sont l'historique V1 ; les chiffres en
vigueur sont ceux-ci, revérifiés par `tests/smoke.mjs` et détaillés
dans `docs/ATTAQUES.md` (régénéré par `tools/gen-attaques.mjs`).

Retours traités : « à 290 % ça ne sort pas », kills au bord
récupérables, Crochet Tesla (Uppercut flash Foudre) trop fort,
ultimes trop faibles, fin au temps à refaire.

### Limites et éjection

- Limites vague 3 : **±1260 / -2000 / 860** (avant ±1180 / -1850 /
  780), élargies côtés/bas/haut et compensées par le scaling haut %.
- Formule : `V = (0,75·kb + min(0,016·kb, 8,5)·%) × 1,10 ×
  kbHighMul(%) / poids`, avec `kbHighMul = 1 + 1,6·((% - 70)/100)²`
  plafonné ×4 (×1 à 70 %, ×1,144 à 100 %, ×2,024 à 150 %, ×2,94 à
  180 %). Nul à bas % : pas de KO centre absurdement tôt.
- Rétrécir les limites (avis externe ±920 / -760 / 560, seuils
  centre 120-130 / bord 80-90 / haut 120-135) rejeté par la mesure :
  haut -760 sous l'apex de récupération de cinq éléments sur six
  (Air -1690), côtés ±920 coupent des récupérations mesurées
  jusqu'à x = 1170 sans double saut. Les seuils directs obtenus
  (centre 128,8, bord 117,7, haut 157,8) sont dans l'esprit visé
  sans auto-éjection.
- Seuils directs vs Feu (moy. avant -> après) : avant centre
  216,2 -> 128,8 ; avant bord 166,0 -> 117,7 ; haut centre
  383,3 -> 157,8 ; haut plateforme 353,0 -> 154,0 ; jab centre
  177 à >700 -> 155,0 (max 190). Réel avant centre 88,5 -> 82,1,
  bord x = 300 : 26,2 -> 27,0. Réel haut plateforme : 240-350 et
  Glace jamais -> 130-210. Aucun finisseur au-delà de 210 %.
- Récupération nouvelle zone x = ±1250, y = 400 (double saut tardif
  + spécial haut) : six éléments, retour scène/ledge des deux côtés.
  Apex maximal Air -1690, marge 310 px sous le haut -2000.

### Tesla (Uppercut flash, Foudre haut)

7 %/350, startup 0,06, recovery 0,20, boîte 60×64, stun 0,12,
bounce 380 -> **5 %/310, startup 0,085, recovery 0,26, boîte
45×52, stun 0,08, bounce 300**. Seuil haut centre 157 -> 164 % à
système égal ; 2e startup des hauts (Air 0,08), identité rapide
conservée.

### Ultimes (plafond 32 -> 40 % par activation et par cible)

| Ultime | Changement | Total immobile | KO immobile | KO recovery simple |
|---|---|---:|---:|---:|
| Phénix | 12/430 + 14/575 -> 14/470 + 16/640 | 29,8 -> 33,8 % | 20 % | 120 % |
| Raz-de-marée | 11/335 + 13/450 -> 13/365 + 15/520 | 24,0 -> 28,0 % | 10 % | 120 % |
| Rupture | 18/545 -> 24/650 | 18,0 -> 24,0 % | 110 % | 110 % |
| Ouragan | tics 1,8 -> 2,2, final 11/560 -> 14/640 | 25,4 -> 31,6 % | 0 % (carry) | 90 % |
| Réseau d'orage | 22/520, balise 27/575 -> 26/590, 32/650 | 22,0 -> 26,0 % | 40 % | 110 % |
| Glacier | 8/320 + 4/430 + 11/520 -> 10/350 + 5/470 + 14/600 | 34,7 -> 35,1 % | 10 % | 80 % |

Aucun ultime ne tue à 0 % au centre contre une recovery simple ;
l'Ouragan emporte une cible immobile dès 0 % (carry justifié,
fenêtre de KO avec recovery 90-160 %). Tics de maintien Ouragan
exemptés du scaling haut %.

### Fin du temps et mort subite

Vainqueur au **nombre d'éliminations** (`stats.kos`) ; vies, % et
dégâts infligés ne départagent plus. Égalité d'éliminations : mort
subite **1 vie, 500 % chacun, aucun timer**. Double KO simultané :
mort subite ; double KO en mort subite : relance à 500 %.
