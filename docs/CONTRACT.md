# Contrat d'interface — modules du jeu

Tous les modules sont des ES modules natifs, sans dépendance externe.
Coordonnées monde : pixels, origine au centre de l'arène, y vers le bas.
Plateforme principale : de x=-420 à x=420, surface y=0.
Plateformes fines : (-330,-150) largeur 200, (130,-150) largeur 200,
(-110,-300) largeur 220. Limites d'éjection : |x|>760, y<-620, y>460.
Un combattant fait environ 34 px de large et 92 px de haut, position (x,y)
au niveau des pieds.

## Forme d'une entrée joueur (input)

```js
{
  axisX: -1..1, axisY: -1..1,          // -1 haut/gauche, 1 bas/droite
  held:    { jump, attack, special, shield, dodge, ult, pause, confirm, back },
  pressed: { jump, attack, special, shield, dodge, ult, pause, confirm, back,
             left, right, up, down }  // vrai uniquement la frame d'appui
}
```

## src/elements.js
Exporte `ELEMENT_ORDER` (tableau de clés) et `ELEMENTS` (objet clé -> définition).
Chaque définition : `key, name, color, color2, glow, description, stats`
(stats : speed, weight, power, jump, range, chacun 1..5),
`physics` (runSpeed px/s, airSpeed, jumpVel, doubleJumpVel, gravityScale,
weightKg facteur d'éjection), `specials` (neutral, forward, up, down : chacun
`{ name, kind, damage, knockback, angle, cooldown, ...params }` où kind vaut
projectile|dash|zone|recovery|teleport|pillar|wave|trap),
`ult` (`{ name, kind, damage, knockback, duration, ... }`).
Éléments : feu, eau, terre, air, foudre, glace, selon GAME_DEV_PLAN.md.

## src/input.js
Exporte `class InputManager` :
- `constructor()` attache les écouteurs clavier et manette.
- `update()` à appeler une fois par frame fixe : met à jour `players[2]`
  (entrées au format ci-dessus), `gamepads` (état d'attribution),
  `anyConfirmPressed` (booléen).
- Attribution : `joinState = [{source:'keyboard1'|'keyboard2'|'gamepad'|null,
  gamepadIndex, label}]` ; méthode `resetJoin()`, `autoAssignKeyboard()`,
  `pollJoin()` qui attribue Joueur 1 puis Joueur 2 au premier appui
  confirm/attack d'une source libre, et renvoie true quand les deux places
  sont prises (mode 2 joueurs) ; en mode IA, `assignSolo()` attribue le
  Joueur 1 à la première source qui appuie.
- `rumble(playerIndex, durationMs, strong, weak)` si la manette le permet.
- `onDisconnect` : callback appelé si une manette attribuée se déconnecte.
Clavier J1 : Q/D/Z/S, F attaque, G spécial, H bouclier, R esquive, T ultime,
Entrée confirmer, Échap retour/pause.
Clavier J2 : flèches, pavé num 1 attaque, 2 spécial, 3 bouclier, 0 esquive,
Entrée pavé num ou . ultime — attention Entrée commune : confirmer J2 = pavé num Entrée.
Manette standard : stick gauche + croix, boutons 0 saut, 2 attaque, 1 spécial,
3 ultime, 6/7 bouclier, 4/5 esquive, 9 pause, 0 confirmer, 1 retour.

## src/ai.js
Exporte `createAI(difficulty)` ('facile'|'normal'|'difficile') renvoyant
`{ update(view, dt) -> input }` où view =
`{ self:{x,y,vx,vy,percent,stocks,onGround,jumpsLeft, facing, ultReady,
cooldowns}, foe:{x,y,vx,vy,percent,onGround}, stage:{main:{left,right,top},
platforms:[{x,y,w}], blast:{left,right,top,bottom}}, time }`.
L'IA doit récupérer vers l'arène quand elle est éjectée, attaquer à portée,
utiliser le spécial à distance, se défendre parfois, ultime quand prêt.
Temps de réaction et erreurs selon la difficulté. Aucun avantage de stats.

## src/render.js
Exporte :
- `class Particles` : `spawn(x,y,opts)`, `burst(x,y,color,n,speed)`,
  `update(dt)`, `draw(ctx)`.
- `drawArena(ctx, time)` : plateformes et fond, coordonnées monde.
- `drawStickman(ctx, f, time)` où f = combattant
  `{x,y,vx,vy,facing,state,stateTime,element,playerIndex,percent,shielding,
  shieldHp,invuln,attackAnim}` ; squelette articulé animé selon state
  (idle, run, jump, fall, attack, special, hurt, shield, dodge, dead, ult).
- `drawProjectile(ctx, p, time)`, `drawEffect(ctx, e, time)` pour zones/piliers/vagues.
Style sombre mature, couleurs élémentaires, lisibilité avant tout.

## src/audio.js
Exporte `class SoundEngine` : `unlock()` (à appeler sur geste utilisateur),
`play(name)` (jump, hit, heavy, shield, dodge, ko, select, confirm, ult,
projectile, explosion, freeze, zap, splash, rock, wind), `setVolume(0..1)`,
`startMusic()`, `stopMusic()`, `toggleMute()`. WebAudio, sons synthétisés,
aucun fichier externe, ne jamais planter si AudioContext absent.

## Règles communes
- Aucun module n'importe un autre module (sauf render/audio qui peuvent
  importer elements.js si besoin). Le moteur principal (src/game.js, écrit
  par l'intégrateur) assemble tout.
- Chaque auteur teste son module : `node --check` au minimum, et un petit
  test d'import quand c'est possible sans DOM.
- Interface en français.
