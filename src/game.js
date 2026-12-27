// Stickman élémentaire — moteur principal.
// Assemble elements.js, input.js, render.js, audio.js. Simulation 60 Hz à pas fixe.
import { ELEMENTS, ELEMENT_ORDER } from './elements.js';
import { InputManager } from './input.js';
import { Particles, ImpactLayer, drawArena, drawStickman, drawProjectile, drawEffect, drawObject, drawSurface, drawTrainingOverlay, drawElementPreview, SPAWN_PROFILES } from './render.js';
import * as renderModule from './render.js';
import { DECOR_MENU } from './assets-decor.js';
import { SoundEngine } from './audio.js';
import { MatchJournal } from './journal.js';
import { INTERACTIONS, INTERACTION_LIMITS, pairKey, resolveEntityInteraction, resolveStatusInteraction } from './interactions.js';
import { PerfMonitor } from './perf.js';

const W = 1280, H = 720, STEP = 1 / 60;
const GRAVITY = 1750, MAX_FALL = 920;
// Limites d'éjection élargies deux fois (playtest 2026-12-26 :
// ±860/-700/560 coupaient des récupérations encore possibles, puis
// ±1020/-840/680). Vague 1 limites : ±1180/-960/780, soit +160 px par
// côté (marge au-delà du bord de la principale, ±420 : 600 -> 760 px,
// +27 %), +120 en haut, +100 en bas. KNOCKBACK_MUL inchangé cette
// vague : les seuils KO reculent d'autant, mesurés avant/après dans
// tests/smoke.mjs (section blast/knockback + seuils réels D/équilibrage).
// Vague 2 limites (playtest 2026-12-27 : saut + spécial haut Air sortait
// par le haut, auto-éjection). Apex mesurés moteur réel, entrées
// clavier, depuis la plateforme haute (y=-300), combo maximal fini
// (spécial haut au sol, qui ne consomme pas la récupération, + double
// saut à l'apex + spécial haut aérien à l'apex) : Air -1690, Terre
// -1410, Feu -1315, Glace -1306 ; Eau (saut + double saut + lasso,
// repli) -869 ; Foudre (saut + double saut + téléport) -1236 sans
// clamp. Saut + double saut + spécial haut seuls : Air -1339, Foudre
// -1236, Feu -1155, Terre -1075, Glace -1053, Eau -869 — cinq éléments
// sur six franchissaient l'ancien haut -960. Nouveau haut : -1850,
// soit 160 px de marge au-delà de l'apex maximal (Air -1690) et
// >= 440 px pour les cinq autres. Côtés/bas inchangés, mesurés :
// spécial avant sortant depuis le bord (x=420) + freinage = extent
// max 923 (Terre), marge 257 px ; aucun combo de récupération ne
// descend sous la scène. Exception connue, hors limites : le repli du
// lasso Eau rend la récupération à chaque whiff, la chaîne monte de
// ~98 px par cycle sans borne — aucun haut fini ne la contient, le
// correctif relève de la mécanique du lasso, pas des limites.
// Seuils KO haut mesurés avant/après dans tests/smoke.mjs.
// Vague 3 limites (playtest frère 2026-12-27 : à 290 % ça ne sort
// toujours pas, et les kills au bord se récupèrent). Les limites
// s'élargissent encore — côtés ±1260 (+80), haut -2000 (+150, marge
// 310 px au-delà de l'apex maximal de récupération Air -1690), bas
// 860 (+80) — mais l'éjection compense et dépasse : scaling haut %
// quadratique dans applyHit (KB_HIGH_* ci-dessous). Résultat mesuré
// moteur (tests/smoke.mjs, section playtest frère) : seuils directs
// avant centre ~216 -> ~125 %, haut centre ~383 -> ~155 %, aucun
// seuil de finisseur au-delà de ~200 %, réel avant centre inchangé
// en pratique (scaling nul sous 70 %). Rétrécir les limites (avis
// externe ±920/-760/560) est rejeté par la mesure : haut -760 est
// sous l'apex de récupération de cinq éléments sur six
// (auto-éjection), côtés ±920 coupent des récupérations mesurées
// jusqu'à x=1170 sans double saut. La récupération depuis les
// nouvelles zones (x=±1200, y=400 et x=550, y=720, double saut +
// spécial haut) est vérifiée par élément dans tests/smoke.mjs.
const BLAST = { left: -1260, right: 1260, top: -2000, bottom: 860 };
// Éjection globale +10 % (playtest : frappes plus franches), appliquée
// dans applyHit à toute éjection (légères, spéciaux, projectiles,
// entités, projection de grab, ultimes) et au push d'Eau. Le hitstun,
// dérivé de la vitesse, suit. Aucun élément ne tue plus de 15 % plus
// tôt que la moyenne des six sur les légères avant/haut/bas (mesuré :
// écart maximal 13 %, Terre haut depuis la plateforme haute, payé par
// le startup/endlag les plus longs du roster).
const KNOCKBACK_MUL = 1.10;
// Scaling haut % (playtest frère 2026-12-27) : au-delà de 70 %, la
// vitesse d'éjection est multipliée par
// 1 + 1,6 × ((% - 70) / 100)², plafonné à ×4 (atteint vers 207 %).
// Nul à bas % (les seuils réels centre/bord, qui se jouent sous
// 70 %, ne bougent pas : pas de KO centre absurdement tôt), ×1,14
// à 100 %, ×2,02 à 150 %, ×2,94 à 180 % : les finisseurs faibles
// (jab kb 300) tuent au centre bien avant 290 %, les kills au bord
// à haut % ne se récupèrent plus (hitstun dérivé de V, plafond
// 50 frames, distance parcourue pendant le hitstun >> portée de
// récupération). À 500 % (mort subite) le plafond ×4 suffit : tout
// coup franc éjecte.
const KB_HIGH_START = 70;
const KB_HIGH_COEF = 1.6;
const KB_HIGH_CAP = 4;
const kbHighMul = (percent) => 1 + Math.min(KB_HIGH_CAP - 1,
  KB_HIGH_COEF * (Math.max(0, percent - KB_HIGH_START) / 100) ** 2);
const PLATFORMS = [
  { x: -420, y: 0, w: 840, main: true },
  { x: -330, y: -150, w: 200 },
  { x: 130, y: -150, w: 200 },
  { x: -110, y: -300, w: 220 },
];
const ULT_MAX = 260;
const ULT_DAMAGE_CAP = 40; // plafond de dégâts par activation d'ultime et par cible (32 -> 40, playtest frère : ultimes plus forts)
// Ressenti de déplacement (platform fighter) : démarrage vif, arrêt avec
// courte glissade contrôlée, retournement avec skid, dérive aérienne
// progressive. Les vitesses maximales par élément ne changent pas
// (plafond historique runSpeed/airSpeed × 1,15) : seul le chemin pour y
// arriver et en sortir est retravaillé, l'équilibre des seuils est préservé.
const MOVE = {
  topMul: 1.15,          // plafond historique, inchangé
  groundAccel: 3600,     // avant 3200 : départ plus vif (~0,12 s au plafond feu)
  groundTurnAccel: 5400, // retournement au sol : skid bref puis repart
  groundFriction: 1900,  // avant 2600 : arrêt ~0,19 s, glissade ~34 px à pleine vitesse
  skidSpeed: 180,        // au-delà, un retournement déclenche le skid
  skidTime: 0.12,
  dashTime: 0.13,        // dash initial depuis quasi-arrêt, appui franc
  dashMul: 1.32,         // pointe initiale, retombe vers le plafond
  dashFromSpeed: 150,    // pas de dash si déjà lancé (sinon skid/course)
  airAccel: 2150,        // avant 1900 : dérive plus réactive
  airTurnAccel: 2700,    // inversion en l'air plus franche que la dérive
  airDrag: 150,          // sans direction : momentum conservé, érosion lente
  overspeedDecayGround: 1500, // momentum d'éjection/dash, inchangé
  overspeedDecayAir: 320,     // idem
  jumpCutMul: 0.52,      // relâché tôt : vy coupée, short hop ~45 % de hauteur
  jumpCutMinTime: 0.045, // avant ça, un tap d'une frame vaut quand même un saut
  jumpHoldWindow: 0.18,  // tenu jusque-là : full hop, plus de coupure ensuite
  fastFallAxis: 0.55,    // avant 0,65 : chute rapide plus réactive
  fastFallKick: 240,     // vy minimale immédiate au déclenchement
  fastFallGravityMul: 1.75, // avant 1,55
  fastFallCapMul: 1.45,     // avant 1,35
  landingLagSoft: 0.05,  // chute douce : 3 frames
  landingLagHard: 0.10,  // chute > 520 px/s : 6 frames
  landingLagFast: 0.14,  // chute rapide > 900 px/s : ~8 frames
  // Course manette (audit branche E) : la cible proportionnelle brute
  // exigeait un stick quasi au butoir pour la vraie course (raw 0,9 ->
  // axe 0,878 -> 364 px/s feu, plafond 414 seulement à raw 1,0) et une
  // diagonale pleine retombait à 293. Saturation à 0,82 : stick franc
  // (raw ~0,85, ou diagonale ~35°) = plafond plein, stick partiel =
  // marche proportionnelle, transition linéaire sans à-coup.
  runSaturation: 0.82,
  // Seuil de déplacement : 0,12 créait une bande morte effective raw
  // ~0,28 malgré la zone morte 0,18. 0,07 = raw ~0,24, creep lent.
  moveThreshold: 0.07,
  dashAxis: 0.7, // front montant sur ce seuil (pas pressed 0,5 + 0,7 même frame)
};
// Facteur de cible horizontale : linéaire jusqu'à saturation, puis plein.
// Clavier (axe ±1) inchangé, plafond historique inchangé.
function moveFactor(axisX) {
  return Math.sign(axisX) * Math.min(1, Math.abs(axisX) / MOVE.runSaturation);
}
// Tap jump façon Smash : pousser le stick vers le haut saute, diagonales
// incluses (axe Y -0,707 à 45°). Hystérésis : réarmement seulement après
// retour au-dessus de -0,35, donc viser haut en continu ne re-déclenche
// pas, et haut+attaque/spécial consomme le front sans saut parasite.
const TAP_JUMP = {
  axis: 0.65,  // seuil de déclenchement (angle >= ~41° à pleine magnitude)
  rearm: 0.35, // seuil bas de réarmement
};
// Descente de plateforme fine façon Smash (playtest 2026-12-26, 22:36) :
// tilt bas progressif/maintenu = accroupi SANS traverser, seul un flick
// bas franc rapide traverse. Stick : au franchissement de l'axe 0,6, la
// vitesse d'axe mesurée sur les 0,06 s précédentes doit dépasser
// 4,5 axe/s (course complète 0->1 en ~0,2 s ou moins ; un tilt 0->1 en
// 0,25 s ou plus, soit <= 4 axe/s, accroupit). Clavier/croix (digital) :
// la décision est différée — relâcher dans la fenêtre de 0,14 s =
// traversée à la relâche (tap bref), tenir au-delà = accroupi, aucune
// traversée tardive. Bas+attaque pendant la fenêtre = attaque bas
// (annule la traversée en attente), bas+saut = traversée immédiate
// (accord historique). Bas déjà tenu à l'atterrissage sur une fine =
// accroupi après le landing lag, jamais de descente en chaîne.
// L'immunité de re-collision ne vise que la plateforme traversée.
const DROP = {
  axis: 0.6,          // seuil de franchissement du flick (axe Y)
  flickSpeed: 4.5,    // axe/s minimal au franchissement pour traverser
  flickWindow: 0.06,  // s de recul pour mesurer la vitesse d'axe
  tapWindow: 0.14,    // s : relâche digital avant = traversée, après = accroupi
  immunity: 0.25,     // s sans re-collision avec la plateforme traversée
  jumpGrace: 0.11,    // s : un saut pressé dans l'accord bas+saut est absorbé
};
// Accroupissement : bas maintenu au sol, plateforme principale ET fines
// (tilt/maintien, voir DROP). Jamais en l'air, en hitstun/stun/gel, en
// attaque, en esquive ni en bouclier. Hurtbox : 92 -> 54 px de haut
// (-41 %, le haut léger adverse passe au-dessus), 34 -> 36 px de large.
// Déplacement : ramper à 55 px/s max (pas de dash), facing libre.
// Bas+attaque depuis l'accroupi = attaque bas existante. Relâcher bas
// = relevé en 0,05 s, aucun lag. Éjection reçue accroupi : -15 %
// (knockbackMul ci-dessous, appliqué dans applyHit à la vitesse
// d'éjection V et au hitstun qui en dérive ; dégâts inchangés,
// push/pull d'Eau inchangés). Signaux rendu : f.crouching (bool),
// f.crouchAmount (0..1, fondu d'entrée 0,08 s / sortie 0,05 s),
// f.state = 'crouch', hurtbox interpolée par crouchAmount.
const CROUCH = {
  axis: 0.55,        // entrée : axe Y au-delà (clavier/croix = 1)
  releaseAxis: 0.35, // sortie : hystérésis, relevé dès repassage sous
  height: 54,        // hurtbox accroupie (debout : 92)
  width: 36,         // hurtbox accroupie (debout : 34)
  crawlSpeed: 55,    // px/s max en rampant
  enterTime: 0.08,   // s pour crouchAmount 0 -> 1
  exitTime: 0.05,    // s pour crouchAmount 1 -> 0 (relevé rapide)
  knockbackMul: 0.85, // éjection reçue accroupi : -15 %, dégâts intacts
};
// Poussée corporelle (jostle façon Smash, playtest 2026-12-26) : avant,
// la séparation positionnelle moitié-moitié déplaçait une cible immobile
// à 50 % de la vitesse du pousseur (mesuré : Feu pleine course 431 px/s
// -> cible 216 px/s quel que soit son poids, éjectée du bord en ~0,1 s).
// Maintenant la cible ne recule qu'à min(16 % de la vitesse du pousseur
// vers elle, 80 / son poids) px/s : Feu -> Foudre 69 px/s, Feu -> Terre
// 66, Foudre -> Terre 66, Terre -> Foudre 54 (mesures tests/smoke.mjs).
// Le pousseur absorbe le reste du chevauchement (il ralentit au contact,
// sa vx vers la cible est aussi plafonnée). Près du bord de la
// plateforme de la cible (< 56 px), la poussée tombe jusqu'à 20 % :
// on ne pousse plus quelqu'un hors scène en courant dessus.
const JOSTLE = {
  speedFraction: 0.16, // fraction max de la vitesse du pousseur transmise
  baseSpeed: 80,       // px/s, divisé par le poids (weightKg) de la cible
  edgeRange: 56,       // px du bord où la résistance de bord s'applique
  edgeMinMul: 0.2,     // facteur de poussée au bord même
  separation: 34,      // écart centre-centre maintenu (historique)
};
// Attaques chargées (branche G). Le startup se paie d'abord, comme un tap :
// relâcher avant la fin du startup = attaque normale, timing et chiffres
// intacts. Bouton encore tenu à la fin du startup = charge : l'attaque est
// gelée au point prêt (aucune hitbox, aucun spawn, déplacement coupé),
// relâcher frappe immédiatement, maintien maximal auto-relâché à maxHold
// (mesuré depuis l'appui, buffer compris). Spécial neutre : maintien
// >= neutralThreshold puis relâche = variante distincte par élément
// (specials.neutral.charged), pas un simple multiplicateur. Autres
// attaques chargeables (légères directionnelles et aériennes, jab 1,
// spéciaux directionnels) : dégâts/éjection scalés linéairement avec le
// ratio de charge, recovery allongée d'autant — jamais gratuit. Jab 2/3
// exclus (rythme du combo et liens en hitstun), grab et ultime exclus.
// Charge uniquement sur front montant : maintenir le bouton après une
// autre action ne démarre ni ne charge rien sans nouvel appui.
const CHARGE = {
  neutralThreshold: 0.35, // s de maintien : variante du spécial neutre
  maxHold: 1.2,           // s de maintien maximal, auto-relâche ensuite
  damageMul: 0.6,         // dégâts ×(1 + 0,6·ratio), plafond ×1,6
  knockbackMul: 0.45,     // éjection ×(1 + 0,45·ratio), plafond ×1,45
  pushMul: 0.4,           // push/pushForce ×(1 + 0,4·ratio)
  freezeMul: 0.5,         // jauge de gel ×(1 + 0,5·ratio)
  recoveryExtra: 0.18,    // recovery +0,18 s à pleine charge, proportionnel
  cancelLag: 0.10,        // s de vulnérabilité après annulation bouclier
};
// Esquives (branche B, ordre Wez 2026-12-27 : « roulades/esquives
// doivent se déplacer plus »). Avant : impulsion unique vx=560 puis
// friction sol 2200 — mesuré en simulation discrète 60 Hz du code :
// roulade sol 66,7 px, arrêt dès ~0,25 s puis 0,11 s figé sur place
// (durée 0,36 s), air 205,3 px horizontaux non directionnels.
// Après : profil de vitesse explicite décroissant, piloté chaque pas
// (la friction ne mange plus la roulade). Sol : 800 -> 240 px/s sur
// 0,40 s, distance du profil 186,9 px (simulation), 190,3 px
// mesurés moteur réel à la frame de fin, 200,4 px après glissade
// résiduelle à axe neutre, soit ×3,0 au total. À titre de
// repère, courir 0,40 s à pleine vitesse couvre 136 px (Terre) à
// 221 px (Foudre) : la roulade dépasse la course des lourds, reste
// sous celle de Foudre, et son pic (800) dépasse tous les plafonds.
// I-frames inchangées : 0,067-0,25 s (dodgeIframe), donc tête
// vulnérable 0,067 s et queue vulnérable 0,15 s au sol (0,11 s en
// l'air) — la distance se paie en engagement. Cooldown 0,75 -> 0,85 s
// depuis le départ : cycle minimal 0,85 s, i-frames 0,183 s soit
// 21,5 % d'invulnérabilité maximale en spam, et 0,45 s sans re-
// roulade après la fin au sol. Air distincte : directionnelle (axe
// libre, haut amorti ×0,55, bas ×0,8, neutre = facing comme avant),
// 700 -> 260 px/s sur 0,36 s = 162,4 px de profil, 167,3 px mesurés
// moteur réel à la frame de fin (moins que les
// 205 px d'avant : pas un outil de récupération gratuit), gravité
// suspendue pendant le profil puis vy plafonnée à -60 à la sortie
// (aucune hauteur stockée), une seule par phase aérienne
// (airDodgeLeft, inchangé), atterrissage pendant l'esquive aérienne
// = landing lag 0,16 s (pas de wavedash gratuit). État rendu :
// f.dodgeTime (s écoulées, 0 = inactive), f.dodgeKind
// 'ground'|'air', f.dodgeDirX/f.dodgeDirY (vecteur unitaire),
// f.dodgeTotal (durée totale), f.state='dodge'.
//
// Plancher de momentum (étape 1/4, ordre Wez 2026-12-27 : « roulades
// conserver vitesse déplacement avant déclenchement »). Avant : le
// profil écrasait l'entrée — mesuré moteur réel, roulade sol 190,3 px
// et sortie 212 px/s quelle que soit l'entrée (lente 150, course feu
// 431, course foudre 552, dash foudre 634) : rouler en pleine course
// freinait plus que courir. Après : la composante de la vitesse
// d'entrée projetée sur la direction choisie devient un plancher
// directionnel — la vitesse du profil ne descend jamais dessous, la
// sortie vaut max(fin de profil, entrée projetée), aucune friction
// pendant (profil piloté chaque pas, inchangé). Direction opposée à
// l'élan : projection négative, plancher 0, profil historique (on
// choisit de casser son élan). Composante perpendiculaire en l'air :
// abandonnée, direction figée comme avant. Plafonds anti-abus du
// plancher (900 sol / 850 air) : au-delà du dash maximal (634) seule
// une éjection peut fournir plus ; sans plafond, rouler en sortant
// de hitstun à 1 200 px/s deviendrait un outil de fuite/récupération
// gratuit. I-frames, durées, cooldown, une esquive aérienne par phase
// et landing lag inchangés : la distance gagnée se paie toujours en
// engagement (queue vulnérable) et en sortie rapide à contrôler
// (friction 1 900 à axe neutre, overspeed decay 1 500 axe tenu).
const DODGE = {
  groundDuration: 0.40, airDuration: 0.36, cooldown: 0.85,
  groundPeak: 800, groundEnd: 240, groundPow: 1.6,
  airPeak: 700, airEnd: 260, airPow: 1.5,
  airUpScale: 0.55, airDownScale: 0.8, airExitVyCap: -60,
  airLandLag: 0.16,
  floorCapGround: 900, floorCapAir: 850,
};
const dodgeTotalOf = (kind) => kind === 'air' ? DODGE.airDuration : DODGE.groundDuration;
function dodgeSpeedAt(kind, t, floor = 0) {
  const total = dodgeTotalOf(kind);
  const u = Math.max(0, Math.min(1, t / total));
  const peak = kind === 'air' ? DODGE.airPeak : DODGE.groundPeak;
  const end = kind === 'air' ? DODGE.airEnd : DODGE.groundEnd;
  const pow = kind === 'air' ? DODGE.airPow : DODGE.groundPow;
  return Math.max(end + (peak - end) * Math.pow(1 - u, pow), floor);
}
// Accrochage au bord (ledge grab, branche B, ordre Wez : « attraper
// bord arène principale remonter comme Smash »). Bords de la seule
// plateforme principale (PLATFORMS[0], x -420..420, y 0) : jamais les
// plateformes fines ni les plateformes créées/murs. État rendu :
// f.ledge = null ou { side (-1 gauche, +1 droite), x, y (point du
// bord, y=0), hangX, hangY (position suspendue des pieds), time (s
// depuis l'accroche), invuln (invulnérabilité accordée à l'accroche),
// invulnLeft (restante, plafonnée à invuln) }, f.state='ledge',
// f.facing vers l'arène. Règles exactes dans tryLedgeGrab/updateLedge.
const LEDGE = {
  hangOut: 24,       // px hors du bord, position suspendue
  hangY: 52,         // pieds sous le dessus (hurtbox -40..+52)
  grabOutMin: -10,   // zone d'accroche, mesurée vers l'extérieur
  grabOutMax: 62,    //   depuis le bord (négatif = légèrement dedans)
  grabTop: 6,        // pieds au plus haut (sous le dessus : pas
                     //   d'accroche en courant hors scène)
  grabTopRecovery: -36, // spécial haut en cours : accroche plus haute
  grabBottom: 96,    // pieds au plus bas (tête à +4, mains au bord)
  lock: 0.14,        // s sans option après l'accroche (grab lag)
  maxHang: 3.0,      // s avant lâcher forcé (anti-stall)
  regrabLock: 0.38,  // s sans ré-accroche après lâcher volontaire
  trumpLock: 0.35,   // idem après ledge trump subi
  hitLock: 0.30,     // idem après décrochage par coup
  trumpMinTime: 0.10, // occupant inexpugnable les 0,10 premières s
  // Invulnérabilité d'accroche selon le nombre d'accroches sans
  // toucher le sol entre-temps (anti regrab-stall façon Smash) :
  // 1re 0,45 s, puis décroissance, 5e et suivantes : aucune.
  invulnTable: [0.45, 0.25, 0.13, 0.06, 0],
  getupLag: 0.30, getupInvuln: 0.18,   // remontée normale
  jumpInvuln: 0.16,                    // saut depuis le bord
  attackInvuln: 0.22,                  // attaque de remontée
  rollInvuln: 0.10,                    // roulade de remontée (couvre
                                       //   la tête vulnérable 0,067)
  axis: 0.55,        // seuil d'axe des options (haut/bas/avant/arrière)
};

// Phase aérienne approfondie (étape 2/4, 2026-12-27). Audit avant :
// double saut à hauteur fixe sans visée, DI horizontale seule (±12°),
// aucun contrôle pendant le hitstun, atterrissage d'aérienne à lag fixe
// par slot avec l'attaque qui continuait au sol et annulation du lag en
// seconde moitié même au whiff/sur bouclier, et trois vecteurs de stall
// mesurés moteur réel : Vol plané (Air) en chaîne = 9 usages, 2 181 px
// horizontaux pour 366 px de chute en 10 s ; Double impulsion (Foudre)
// deuxième impulsion vers le haut en chaîne = 15 usages, y 250 -> -1 363
// en 20 s (montée sans borne) ; dashs spéciaux aériens répétés
// réinitialisaient vy à <= 40 à chaque recharge. Réponse universelle,
// aucune faiblesse de sélection (mêmes règles pour les six, les
// identités restent dans physics/frame data) :
// - Ressource « mouvement aérien » (f.airMoveLeft, 1 par phase
//   aérienne, rechargée au sol, au bord, à la réapparition et quand on
//   reçoit un coup net — comme la récupération) : la première
//   flottaison d'aérienne (Vol plané), le premier dash/double-dash/
//   décrochage spécial EN L' AIR consomme la ressource et garde son
//   effet vertical (flottaison, vy plafonnée, impulsion ascendante,
//   invulnérabilité du décrochage). Les répétitions dans la même phase
//   gardent déplacement horizontal et dégâts mais perdent l'effet
//   vertical : pas de stall, pas de montée en chaîne, la récupération
//   (spécial haut), le double saut et l'esquive aérienne restent des
//   ressources séparées et garanties. Usage au sol : gratuit.
// - DI bidimensionnelle : rotation totale toujours plafonnée à ±12°
//   (0,21 rad, seuils KO à DI optimale inchangés), mais l'axe vertical
//   compte aussi (haut = trajectoire relevée sur un lancement
//   horizontal, bas = trajectoire abaissée contre le KO par le haut),
//   pondéré par |cos(angle)| pour ne pas voler la DI horizontale sur
//   les lancements verticaux. Dérive de hitstun : l'axe horizontal
//   pousse à 420 px/s² pendant le hitstun (jamais au-delà du plafond
//   d'air dans le sens tenu) — anti-juggle sans casser les liens :
//   sans entrée, trajectoires strictement inchangées.
// - Double saut visé : l'axe horizontal tenu mélange vx vers le
//   plafond d'air (jamais de freinage d'un momentum supérieur dans le
//   même sens) ; bas tenu au double saut = double saut bas (×0,72),
//   feinte d'atterrissage / bait, le plein reste le défaut.
// - Atterrissage d'aérienne légère : l'attaque se termine au contact
//   du sol (plus de hitbox qui continue au sol). Lag par slot
//   inchangé, modulé par le contact : touché ×0,6, whiff ×1,15,
//   bouclier ×1,4, chute rapide engagée ×1,25 (sauf contact net),
//   atterrissage en startup >= 0,14 s. Whiff/bouclier/startup :
//   lag NON annulable en seconde moitié (la punition existe) ;
//   contact net et autocancel (atterrir dans les 35 % finaux de la
//   recovery, hors bouclier : lag 0,05 s) gardent l'annulation.
//   Dérive réduite à 55 % pendant la recovery d'aérienne : l'angle
//   d'approche s'engage, le whiff se punit.
// - Tech d'atterrissage : esquive pressée en hitstun aérien dans les
//   0,18 s avant un impact >= 180 px/s (cooldown d'esquive prêt) =
//   roulade directionnelle (profil/i-frames d'esquive sol) ou tech
//   neutre (0,14 s, invulnérabilité 0,12 s), hitstun effacé. Impact
//   dur > 620 px/s sans tech = lag de chute 0,16 s non annulable.
//   Presser trop tôt consomme l'appui (pas d'esquive aérienne
//   différée) : le timing se lit et se punit.
// - Télégraphes rendu : 4 pips sous les pieds en l'air (double saut,
//   esquive aérienne, récupération, mouvement aérien ; formes
//   distinctes, plein = disponible, creux = dépensé), traînées de
//   chute rapide, flèche de DI existante. État exposé : f.airMoveLeft,
//   f._techWindow, f._landingNoCancel, at._contact, at.airMoveBoost.
const AIR = {
  diMax: 0.21,            // rad, plafond historique ±12°
  hitstunDrift: 420,      // px/s² d'influence horizontale en hitstun
  djLowMul: 0.72,         // double saut bas (bas tenu)
  djDriftBlend: 0.45,     // mélange vx vers le plafond d'air au double saut
  recoveryDriftMul: 0.55, // dérive pendant la recovery d'aérienne
  landHitMul: 0.6, landWhiffMul: 1.15, landShieldMul: 1.4,
  landFastFallMul: 1.25, landStartupLag: 0.14,
  autocancelFrom: 0.65,   // fraction de recovery écoulée
  autocancelLag: 0.05,
  techWindow: 0.18, techMinFall: 180, techNeutralLag: 0.14,
  techNeutralInvuln: 0.12, missedTechFall: 620, missedTechLag: 0.16,
};
// Recharge des ressources de phase aérienne (sol, bord, réapparition).
function resetAirResources(f) {
  f.jumpsLeft = 1; f.airDodgeLeft = 1; f.recoveryLeft = 1; f.airMoveLeft = 1;
}
// Consomme la ressource de mouvement aérien pour un effet vertical
// (flottaison/dash/décrochage). Au sol : gratuit et toujours actif.
// En l'air : actif une fois par phase, ensuite at.airMoveBoost=false.
function consumeAirMove(f, at) {
  if (!at) return true;
  if (at.airMoveBoost !== undefined) return at.airMoveBoost;
  if (f.onGround) { at.airMoveBoost = true; return true; }
  if ((f.airMoveLeft ?? 1) > 0) {
    f.airMoveLeft--; at.airMoveBoost = true;
    particles.burst(f.x, f.y - 6, f.color, 8, 170);
    return true;
  }
  at.airMoveBoost = false;
  return false;
}

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
// Canvas net : backing store = taille CSS × DPR (plafonné à 2 et ~2560 px
// de large), coordonnées logiques 1280×720 conservées par la transform de
// base appliquée à chaque dessin. Recalcul uniquement au resize.
let renderScaleX = 1, renderScaleY = 1;
function resizeCanvas() {
  const cssW = canvas.clientWidth || W, cssH = canvas.clientHeight || H;
  const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
  const scale = Math.min(dpr, 2560 / cssW);
  const bw = Math.max(1, Math.round(cssW * scale));
  const bh = Math.max(1, Math.round(cssH * scale));
  if (canvas.width !== bw) canvas.width = bw;
  if (canvas.height !== bh) canvas.height = bh;
  renderScaleX = bw / W; renderScaleY = bh / H;
}
resizeCanvas();
addEventListener('resize', resizeCanvas);
function baseTransform() { ctx.setTransform(renderScaleX, 0, 0, renderScaleY, 0, 0); }
const $ = (id) => document.getElementById(id);
const screens = {
  menu: $('screen-menu'), controls: $('screen-controls'), join: $('screen-join'),
  select: $('screen-select'), pause: $('screen-pause'), result: $('screen-result'),
  training: $('screen-training'), stats: $('screen-stats'), gamepads: $('screen-gamepads'),
  settings: $('screen-settings'), tournament: $('screen-tournament'),
};
const input = new InputManager();
const sound = new SoundEngine();
const particles = new Particles(700);
const juice = new ImpactLayer(); // vague 6 : impact frames + pops dégâts
const journal = new MatchJournal();
const perf = new PerfMonitor();

// ---------- Réglages de match persistés ----------
const SETTINGS_KEY = 'stickman-elementaire:settings:v1';
const TIME_OPTIONS = [60, 120, 180, 300, 420, 600, 0]; // 0 = temps infini
const settings = { stocks: 3, time: 300, ults: true, interactions: true, perfOverlay: false, tapJump: true, reducedMotion: false };
function loadSettings() {
  try {
    const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (Number.isInteger(data.stocks)) settings.stocks = Math.min(5, Math.max(1, data.stocks));
    if (TIME_OPTIONS.includes(data.time)) settings.time = data.time;
    for (const k of ['ults', 'interactions', 'perfOverlay', 'tapJump', 'reducedMotion']) {
      if (typeof data[k] === 'boolean') settings[k] = data[k];
    }
  } catch { /* stockage inaccessible : valeurs par défaut */ }
}
function saveSettings() {
  try { globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* session seulement */ }
}
loadSettings();

// Mouvement réduit du décor (étape 4/4) : réglage du jeu OU préférence
// système prefers-reduced-motion. Fige le décor vivant (arène, menu,
// sélection, fond CSS), jamais la simulation ni les attaques.
const reducedMotionQuery = typeof matchMedia === 'function'
  ? matchMedia('(prefers-reduced-motion: reduce)') : null;
function reducedMotionEffective() {
  return settings.reducedMotion || !!reducedMotionQuery?.matches;
}
function syncReducedMotionClass() {
  document.body?.classList?.toggle('reduced-motion', reducedMotionEffective());
}
function applyReducedMotionSetting(value) {
  settings.reducedMotion = !!value;
  saveSettings();
  syncReducedMotionClass();
  return reducedMotionEffective();
}
reducedMotionQuery?.addEventListener?.('change', syncReducedMotionClass);
syncReducedMotionClass();

const game = {
  screen: 'menu', time: 0, shake: 0, trauma: 0, hitstop: 0, slowmo: 0,
  cursors: [0, 3], locked: [false, false], choices: ['feu', 'glace'],
  fighters: [], projectiles: [], effects: [], objects: [], surfaces: [], timer: 300, countdown: 0,
  winner: null, stats: null,
  cam: { x: 0, y: -90, scale: 0.92, vx: 0, vy: 0, vLog: 0, weights: [1, 1],
    shakeX: 0, shakeY: 0, shakeT: 0, tx: 0, ty: -90, tScale: 0.92 },
  suddenDeath: false, matchOver: false,
  mode: 'match', // 'match' | 'training' | 'tournament'
  matchElapsed: 0, initialStocks: 3, // vies au départ du match (intensité musicale)
  training: { playerElement: 'feu', dummyElement: 'glace', dummyMode: 'idle', percent: 0, showHitboxes: true,
    // Catégories de l'overlay hitboxes (réglables à l'écran entraînement
    // et dans la pause) : hurtboxes, hitboxes de mêlée, entités
    // (projectiles/zones/objets/surfaces), étiquettes nom/phase/dégâts.
    boxCats: { hurt: true, hit: true, entities: true, labels: true } },
  tournament: null,
  names: ['Joueur 1', 'Joueur 2'],
};

// ---------- Hooks audio (branche audio) ----------
// Intensité musicale, calculée chaque frame (updateMusicIntensity, appelée
// en tête de frameInner) et poussée vers sound.setMusicIntensity quand elle
// bouge d'au moins 0,0005 (évite 60 événements d'automatisation WebAudio/s
// pour un changement inaudible ; l'audio lisse en fondu tau ~0,35 s).
// Formule en combat, bornée 0..1 :
//   intensité = 0,22                                  (base de combat)
//             + 0,48 × clamp(% max vivant / 150)      (danger d'éjection)
//             + 0,30 × (vies perdues / vies initiales totales)
// Exemples (3 vies) : départ 0,22 ; 75 % -> 0,46 ; 150 % -> 0,70 ;
// 150 % et 2 vies perdues au total -> 0,80 ; dernière vie des deux côtés
// à 150 % -> 0,90. Mort subite = 1. Entraînement : vies ignorées (aucune
// perte), seul le % du mannequin compte. Hors combat (menus, résultat,
// compte à rebours) : retour au calme 0,15. Pause : valeur conservée
// (musique arrêtée), la reprise repart sans creux.
const AUDIO_HOOKS = {
  calm: 0.15, base: 0.22, percentWeight: 0.48, percentFull: 150,
  stocksWeight: 0.30, panMax: 0.85, // jamais de panoramique dur ±1
};
const clamp01 = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
function musicIntensityFor(fighters) {
  if (!fighters || fighters.length < 2) return AUDIO_HOOKS.calm;
  if (game.suddenDeath) return 1;
  const maxPercent = Math.max(0, ...fighters.filter(f => !f.dead)
    .map(f => f.percent || 0));
  let lostRatio = 0;
  if (game.mode !== 'training') {
    const initial = Math.max(1, game.initialStocks || settings.stocks || 3);
    const lost = fighters.reduce((sum, f) => sum + Math.max(0, initial - (f.stocks ?? initial)), 0);
    lostRatio = clamp01(lost / (initial * fighters.length));
  }
  return clamp01(AUDIO_HOOKS.base
    + AUDIO_HOOKS.percentWeight * clamp01(maxPercent / AUDIO_HOOKS.percentFull)
    + AUDIO_HOOKS.stocksWeight * lostRatio);
}
let lastMusicIntensity = null; // dernière valeur poussée vers l'audio
function updateMusicIntensity() {
  if (game.screen === 'pause') return; // conservée, reprise sans creux
  const target = (game.screen === 'fight' && game.countdown <= 0)
    ? musicIntensityFor(game.fighters) : AUDIO_HOOKS.calm;
  if (lastMusicIntensity === null || Math.abs(target - lastMusicIntensity) >= 0.0005) {
    lastMusicIntensity = target;
    sound.setMusicIntensity(target);
  }
}
// Panoramique stéréo depuis la position horizontale écran (même projection
// que drawFight, sans le shake) : centre = 0, bords = ±0,85, hors champ
// clampé. La source est le combattant (ou le point d'impact) qui émet.
function panForX(worldX) {
  const screenX = (worldX - game.cam.x) * game.cam.scale + W / 2;
  return Math.min(1, Math.max(-1, (screenX / W) * 2 - 1)) * AUDIO_HOOKS.panMax;
}
const panForFighter = (f) => panForX(f.x);
// Joue un effet localisé : source = combattant, ou abscisse monde (impact,
// clash) quand aucun combattant unique n'émet.
function playAt(name, source) {
  const pan = typeof source === 'number' ? panForX(source) : panForFighter(source);
  return sound.play(name, { pan });
}

// ---------- Juice combat (vague 6) ----------
// Hitstop proportionnel aux dégâts, table INCHANGÉE (frame data
// ressentie et latence identiques : mêmes durées en secondes réelles,
// buffer d'entrées actif pendant le gel). Trauma caméra : amplitude
// en trauma² bornée — un jab secoue à peine, un KO secoue fort, et
// l'accumulation sature à 1 au lieu d'empiler les amplitudes.
const JUICE = Object.freeze({
  traumaMax: 1, traumaDecay: 1.5,       // /s, retour au calme ~0,4 s sur gros coup
  shakeMaxPx: 12,                       // décalage caméra max (trauma = 1)
  flashFramesHeavy: 2, flashFramesLight: 1,
});
function hitstopFramesFor(damage) {
  return damage >= 16 ? 7 : damage >= 12 ? 6 : damage >= 9 ? 4
    : damage >= 6 ? 3 : 2;
}
function traumaForDamage(damage) {
  return Math.min(0.72, 0.16 + Math.max(0, damage) * 0.032);
}
function addTrauma(amount) {
  game.trauma = Math.min(JUICE.traumaMax, Math.max(0, game.trauma + amount));
  game.shake = game.trauma * game.trauma * JUICE.shakeMaxPx * 2;
  return game.trauma;
}
// Point de contact : bord de la hurtbox côté attaquant, mi-hauteur.
// Les particules/impact partent de là, pas du centre de la victime.
function contactPoint(attacker, target, dir) {
  const hb = hurtbox(target);
  return {
    x: target.x - (dir || attacker.facing || 1) * (hb.w / 2),
    y: target.y - hb.h * 0.58,
  };
}

// Fondu canvas bref aux transitions d'écran (masque le saut backdrop <->
// combat) ; jamais sur pause/reprise, où l'image doit rester figée puis
// repartir sans voile. Les panneaux DOM, eux, basculent d'un bloc.
const FADE_TIME = 0.14;
let fadeT = 0;
function show(name) {
  const prev = game.screen;
  const changed = name !== prev;
  if (changed && name !== 'pause' && !(name === 'fight' && prev === 'pause')) fadeT = FADE_TIME;
  game.screen = name;
  // Aurore de fond atténuée en combat (lisibilité), pleine dans les menus.
  document.body?.classList?.toggle('in-fight', name === 'fight' || name === 'pause');
  for (const [k, el] of Object.entries(screens)) el.classList.toggle('hidden', k !== name);
  $('hud').classList.toggle('hidden', !(name === 'fight' || name === 'pause'));
  if (name !== 'fight') $('announce').classList.add('hidden');
  navOnShow(name, changed); // focus manette : reset si écran nouveau, conservé si rebuild
  // Retour au menu depuis un sous-écran : le focus revient sur l'entrée
  // d'où l'on vient (Entraînement, Réglages…), pas sur Jouer. Depuis la
  // pause ou le résultat, focus initial Jouer inchangé.
  if (changed && name === 'menu' && navReturnEl
    && ['training', 'settings', 'gamepads', 'stats', 'controls',
      'tournament', 'join'].includes(prev)) {
    const items = navItems();
    const i = items.indexOf(navReturnEl);
    if (i >= 0) {
      navIndex = i; navEl = items[i];
      items.forEach((el, j) => domClassToggle(el, 'pad-focus', j === i));
    }
  }
}
function announce(text, ms = 700) {
  const el = $('announce');
  el.textContent = text;
  el.classList.remove('hidden');
  el.classList.remove('announce-pop');
  void el.offsetWidth; // relance l'animation d'apparition (vague 5)
  el.classList.add('announce-pop');
  clearTimeout(announce._t);
  announce._t = setTimeout(() => el.classList.add('hidden'), ms);
}
// Interactions élémentaires : le phénomène neutre porte son nom et sa
// forme dans l'arène (rendu, anneau exact) ; en entraînement le nom
// est aussi annoncé brièvement (journal de lecture, backlog §4).
// Point d'appel unique, journalise la dernière interaction.
function showInteractionMsg(fx, x, y) {
  if (!fx) return;
  game.lastInteraction = { type: fx.type, name: fx.name, pair: [...fx.pair],
    x, y, t: game.time, triggerKind: fx.triggerKind || 'entity' };
  if (game.mode === 'training') announce(fx.name.toUpperCase(), 700);
}
// Petits helpers DOM pour les écrans injectés (classes de styles.css).
function mkEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}
function mkButton(label, onClick, className) {
  const b = mkEl('button', className || '', label);
  // _navActivate : même action que le clic, déclenchée par A/Croix dans les
  // menus. blur() évite qu'Entrée réactive ensuite un bouton focalisé au
  // clavier ou à la souris (pas de double activation).
  b._navActivate = () => { unlockAudio(); b.blur?.(); onClick(); };
  b.addEventListener('click', b._navActivate);
  return b;
}
function panelHeader(screenEl, title, subtitle) {
  screenEl.innerHTML = '';
  screenEl.appendChild(mkEl('h2', 'panel-title', title));
  if (subtitle) screenEl.appendChild(mkEl('p', 'panel-subtitle', subtitle));
}
function unlockAudio() { sound.unlock(); }
addEventListener('pointerdown', unlockAudio);
addEventListener('keydown', unlockAudio);

// ---------- Navigation manette des menus ----------
// Tous les écrans hors combat se pilotent à la manette, attribuée ou non
// (input.menuPads) : stick gauche et croix déplacent un focus partagé
// (classe .pad-focus, visible quand l'écran porte .pad-nav-active, donc
// seulement après un premier geste manette ; un clic souris masque le
// focus manette). A/Croix confirme, B/Rond fait retour. Répétition au
// maintien : délai initial 0,35 s puis toutes les 0,12 s, par manette.
// Gauche/droite ajuste les curseurs (steppers, sélecteurs) au lieu de
// déplacer le focus. Le focus DOM n'est jamais touché : souris, Tab et
// Entrée gardent leur comportement, aucune double activation.
// Écrans spéciaux : attribution (tout appui rejoint, B = retour, focus sur
// « Retour ») et sélection des éléments (curseur par joueur, B déverrouille
// puis retourne à l'attribution) sont gérés dans leurs branches de frame.
const NAV_SCREENS = new Set(['menu', 'controls', 'join', 'pause', 'result',
  'training', 'stats', 'gamepads', 'settings', 'tournament']);
const NAV_REPEAT_DELAY = 350;    // ms avant la première répétition
const NAV_REPEAT_INTERVAL = 120; // ms entre répétitions
let navIndex = -1;      // -1 = focus initial à résoudre
let navEl = null;
let navNow = 0;         // horloge de la boucle (ms), mise à jour chaque frame
let navEnteredAt = 0;   // entrée sur l'écran courant (grâce du résultat)
let padNavUsed = false; // le focus manette ne s'affiche qu'après un geste manette
const navTrackers = new Map(); // index manette -> { dir, next }
const menuExtraButtons = [];   // boutons injectés du menu principal
let trainingPause = null;      // contrôles du mannequin dans la pause
let bracketBtn = null;         // bouton tableau de l'écran de résultat
let remapListening = null;     // capture de bouton en cours (écran manettes)
let navReturnEl = null;        // entrée du menu d'où l'on vient (focus au retour)
let lastMenuPadIndex = null;   // dernière manette ayant navigué les menus

addEventListener('pointerdown', () => {
  padNavUsed = false;
  for (const el of Object.values(screens)) el.classList.remove('pad-nav-active');
});

// Bouton statique de index.html : clic souris et A/Croix, même action.
function onButton(id, fn) {
  const el = $(id);
  el._navActivate = () => { unlockAudio(); el.blur?.(); fn(); };
  el.addEventListener('click', el._navActivate);
  return el;
}

const navUsable = (el) => !!el && !el.disabled && !el.classList.contains('hidden');
// Collecte les éléments navigables d'un écran injecté, dans l'ordre du DOM.
// Un élément ajustable (stepper) est un item unique : on ne descend pas
// dans ses boutons −/+. Les champs texte (noms du tournoi) sont sautés :
// pas de saisie au pad, les noms par défaut restent valides.
function navWalk(root, out = []) {
  for (const child of [...(root.children || [])]) {
    if (child.classList?.contains('hidden')) continue;
    const tag = (child.tagName || child.tag || '').toUpperCase();
    if (child._navAdjust || tag === 'BUTTON' || tag === 'SELECT') {
      if (!child.disabled) out.push(child);
      continue;
    }
    navWalk(child, out);
  }
  return out;
}
function navItems() {
  switch (game.screen) {
    case 'menu':
      return [$('btn-play'), $('btn-controls'), $('btn-fullscreen'),
        ...menuExtraButtons].filter(navUsable);
    case 'controls': return [$('btn-controls-back')].filter(navUsable);
    case 'join': return [$('btn-join-keyboard'), $('btn-join-back')].filter(navUsable);
    case 'pause': return [
      ...[$('btn-resume'), $('btn-restart'), $('btn-pause-menu')].filter(navUsable),
      ...(trainingPause && !trainingPause.classList.contains('hidden')
        ? navWalk(trainingPause) : []),
    ];
    case 'result':
      return [$('btn-rematch'), $('btn-change'), $('btn-result-menu'),
        bracketBtn].filter(navUsable);
    default:
      return NAV_SCREENS.has(game.screen) ? navWalk(screens[game.screen]) : [];
  }
}
// Focus initial logique : l'action principale de l'écran, sauf réglages et
// manettes où l'on vient ajuster (premier curseur), et attribution où B
// retourne (focus sur « Retour », tout autre appui rejoint).
function navInitialIndex(items) {
  if (game.screen === 'join') {
    const i = items.indexOf($('btn-join-back'));
    if (i >= 0) return i;
  }
  if (game.screen !== 'settings' && game.screen !== 'gamepads') {
    const i = items.findIndex((el) => el.classList.contains('primary'));
    if (i >= 0) return i;
  }
  return 0;
}
// Réapplique la classe de focus. Les écrans injectés se reconstruisent à
// chaque ajustement (openSettings, openGamepads…) : l'élément focalisé est
// détruit, on restaure le focus au même index dans la nouvelle liste.
function navRefresh() {
  const items = navItems();
  if (!items.length) {
    if (navEl) navEl.classList.remove('pad-focus');
    navEl = null; navIndex = -1;
    return items;
  }
  const cur = items.indexOf(navEl);
  if (cur >= 0) navIndex = cur;
  else if (navIndex < 0) navIndex = navInitialIndex(items);
  else navIndex = Math.min(navIndex, items.length - 1);
  items.forEach((el, i) => domClassToggle(el, 'pad-focus', i === navIndex));
  navEl = items[navIndex];
  return items;
}
function navPadDir(pad) {
  const d = pad.dirs || {};
  const v = d.up ? 'up' : (d.down ? 'down' : null);
  const h = d.left ? 'left' : (d.right ? 'right' : null);
  if (v && h) return Math.abs(pad.axisY) >= Math.abs(pad.axisX) ? v : h;
  return v || h;
}
const navDirFromAxis = (x, y) => {
  if (Math.max(Math.abs(x), Math.abs(y)) < 0.5) return null;
  if (Math.abs(y) >= Math.abs(x)) return y < 0 ? 'up' : 'down';
  return x < 0 ? 'left' : 'right';
};
// Appelé par show(). Écran nouveau : focus initial, et les directions déjà
// tenues à l'entrée sont amorcées sans déclencher (stick tenu pendant le
// combat ou en confirmant = pas de déplacement parasite, la répétition
// prend le relais après le délai). Même écran reconstruit : index conservé.
// Sous-écrans partageant une section (préparation / tableau du tournoi) :
// show() voit le même nom, il faut forcer le focus initial.
function navResetFocus() {
  if (navEl) navEl.classList.remove('pad-focus');
  navEl = null; navIndex = -1; navEnteredAt = navNow;
}
function navOnShow(name, changed) {
  if (!changed) { navRefresh(); return; }
  if (navEl) navEl.classList.remove('pad-focus');
  navEl = null; navIndex = -1; navEnteredAt = navNow;
  navTrackers.clear();
  for (const pad of input.menuPads || []) {
    navTrackers.set(pad.index, { dir: navPadDir(pad), next: navNow + NAV_REPEAT_DELAY });
  }
  if (name === 'pause' && trainingPause) {
    trainingPause.classList.toggle('hidden', game.mode !== 'training');
  }
  if (padNavUsed && screens[name]) screens[name].classList.add('pad-nav-active');
  navRefresh();
}
function navMove(dir) {
  const items = navRefresh();
  if (!items.length) return;
  const cur = items[navIndex];
  // Curseur ajustable : gauche/droite règle la valeur, focus immobile.
  if ((dir === 'left' || dir === 'right') && cur._navAdjust) {
    cur._navAdjust(dir === 'left' ? -1 : 1);
    sound.play('select');
    navRefresh(); // l'ajustement a pu reconstruire l'écran
    navEl?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    return;
  }
  if (items.length < 2) return;
  let next = null;
  const rects = items.map((el) => el.getBoundingClientRect?.());
  if (rects.every((r) => r && r.width > 0 && r.height > 0)) {
    // Navigation spatiale : plus proche voisin dans la direction, pénalité
    // sur l'écart perpendiculaire. Vertical : bouclage en bout de liste.
    // Horizontal sans voisin : on reste (pas de saut à l'autre bord).
    const c = rects.map((r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 }));
    const from = c[navIndex];
    let bestScore = Infinity;
    items.forEach((el, i) => {
      if (i === navIndex) return;
      const dx = c[i].x - from.x, dy = c[i].y - from.y;
      // Pénalité perpendiculaire forte (×3) : sinon un bouton pleine
      // largeur au-dessus (centre décalé) capte un déplacement horizontal
      // destiné au voisin de même rangée.
      let score = null;
      if (dir === 'down' && dy > 4) score = dy + Math.abs(dx) * 3;
      else if (dir === 'up' && dy < -4) score = -dy + Math.abs(dx) * 3;
      else if (dir === 'right' && dx > 4) score = dx + Math.abs(dy) * 3;
      else if (dir === 'left' && dx < -4) score = -dx + Math.abs(dy) * 3;
      if (score !== null && score < bestScore) { bestScore = score; next = i; }
    });
    if (next === null && (dir === 'down' || dir === 'up')) {
      items.forEach((el, i) => {
        if (i === navIndex) return;
        const score = (dir === 'down' ? c[i].y : -c[i].y)
          + Math.abs(c[i].x - from.x) * 1.5;
        if (score < bestScore) { bestScore = score; next = i; }
      });
    }
  } else {
    // Sans géométrie (DOM simulé des tests) : ordre de la liste, bouclage.
    const d = (dir === 'down' || dir === 'right') ? 1 : -1;
    next = (navIndex + d + items.length) % items.length;
  }
  if (next === null || next === navIndex) return;
  navIndex = next;
  navEl = items[next];
  items.forEach((el, i) => domClassToggle(el, 'pad-focus', i === navIndex));
  sound.play('select');
  navEl.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}
function navActivate() {
  const items = navRefresh();
  const el = items[navIndex];
  if (!el) return;
  if (game.screen === 'menu') navReturnEl = el; // focus restauré au retour
  unlockAudio();
  if (el._navActivate) el._navActivate();
  else if (el._navAdjust) { el._navAdjust(1); sound.play('select'); }
  navRefresh();
}
function navBack() {
  switch (game.screen) {
    case 'controls': $('btn-controls-back')._navActivate?.(); break;
    case 'join': $('btn-join-back')._navActivate?.(); break;
    case 'pause': $('btn-resume')._navActivate?.(); break; // retour = reprendre
    case 'result': $('btn-result-menu')._navActivate?.(); break;
    case 'gamepads': remapListening = null; show('menu'); break;
    case 'tournament':
      if (game.tournament) {
        game.tournament = null; game.mode = 'match';
        game.names = ['Joueur 1', 'Joueur 2'];
      }
      show('menu');
      break;
    case 'training': case 'stats': case 'settings': show('menu'); break;
    default: return false; // menu principal : racine, B ne fait rien
  }
  sound.play('select');
  navRefresh();
  return true;
}
// Une frame de navigation sur l'écran courant (hors attribution, sélection
// et combat, gérés dans leurs branches). Pendant une capture de remappage,
// l'appelant ne poll pas : les boutons servent à la capture, pas aux menus.
function navPoll(now) {
  navNow = now;
  if (!NAV_SCREENS.has(game.screen)) return;
  if (game.screen === 'gamepads' && remapListening) return;
  navRefresh();
  const pads = input.menuPads || [];
  // La manette qui navigue est celle qui jouera l'entraînement : mémorisée
  // avant l'activation, pour que le A qui lance l'entraînement l'attribue.
  for (const p of pads) {
    if (p.confirmPressed || p.backPressed || navPadDir(p)) lastMenuPadIndex = p.index;
  }
  if (pads.some((p) => p.confirmPressed || p.backPressed || navPadDir(p))) {
    unlockAudio();
    padNavUsed = true;
    screens[game.screen]?.classList.add('pad-nav-active');
  }
  // Grâce sur le résultat : un A/B martelé en fin de combat ne relance pas
  // une revanche ni ne quitte l'écran dans les 350 premières ms.
  const grace = game.screen === 'result' && now - navEnteredAt < 350;
  if (!grace) {
    if (pads.some((p) => p.backPressed) && navBack()) return;
    if (pads.some((p) => p.confirmPressed)) { navActivate(); return; }
  }
  const seen = new Set();
  for (const pad of pads) {
    seen.add(pad.index);
    const dir = navPadDir(pad);
    const tr = navTrackers.get(pad.index);
    if (!tr || tr.dir !== dir) {
      if (dir) navMove(dir);
      navTrackers.set(pad.index, { dir, next: now + NAV_REPEAT_DELAY });
    } else if (dir && now >= tr.next) {
      navMove(dir);
      tr.next = now + NAV_REPEAT_INTERVAL;
    }
  }
  for (const idx of [...navTrackers.keys()]) {
    if (!seen.has(idx)) navTrackers.delete(idx);
  }
}

// ---------- Sélection des éléments ----------
// Noir plein, soustraction : plus de description longue ni d'orbe colorée.
// Chaque carte dit l'identité en un archétype de deux mots et trois tags
// (résumés des descriptions de elements.js, inchangées), puis quatre
// barres alignées à hauteur fixe, identique sur les six cartes.
const SELECT_IDENTITY = {
  feu: { archetype: 'Rushdown explosif', tags: ['Brûlure', 'Éjections précoces', 'Pression au sol'] },
  eau: { archetype: 'Contrôle fluide', tags: ['Attire', 'Emporte', 'Mouillé'] },
  terre: { archetype: 'Tank armuré', tags: ['Armure', 'Terrain', 'Gros dégâts'] },
  air: { archetype: 'Mobilité aérienne', tags: ['Juggle', 'Déviation', 'Multi-hits'] },
  foudre: { archetype: 'Précision électrique', tags: ['Marques', 'Balise', 'Micro-stun'] },
  glace: { archetype: 'Piégeage gelé', tags: ['Ralentissement', 'Surfaces', 'Gel à 100'] },
};
const SELECT_STATS = [['Vitesse', 'speed'], ['Poids', 'weight'],
  ['Dégâts', 'power'], ['Saut', 'jump']];
const cardsEl = $('select-cards');
const cardEls = ELEMENT_ORDER.map((key, i) => {
  const e = ELEMENTS[key];
  const id = SELECT_IDENTITY[key];
  const card = document.createElement('div');
  card.className = 'card';
  if (card.dataset) card.dataset.element = key;
  card.innerHTML = `
    <div class="lock"></div>
    <canvas class="card-preview" width="176" height="104" aria-hidden="true"></canvas>
    <h3>${e.name}</h3>
    <p class="card-archetype">${id.archetype}</p>
    <ul class="card-tags">${id.tags.map((t) => `<li>${t}</li>`).join('')}</ul>
    <div class="stats">${SELECT_STATS.map(([label, stat]) => `
      <div class="stat-row"><span class="stat-label">${label}</span><span class="stat-bar"><span class="stat-fill" style="width:${e.stats[stat] * 20}%"></span></span></div>`).join('')}
    </div>`;
  card.addEventListener('click', () => {
    unlockAudio();
    const p = !game.locked[0] ? 0 : (!game.locked[1] ? 1 : -1);
    if (p >= 0) { game.cursors[p] = i; lockChoice(p); }
  });
  cardsEl.appendChild(card);
  return card;
});
// Silhouettes animées des cartes (vague 5) : un canvas par élément,
// dessinées par drawElementPreview (même rendu stickman que le combat),
// seulement sur l'écran de sélection. Fréquence adaptative (étape 4/4) :
// 30 Hz en qualité haute, 20 Hz en moyenne, 15 Hz en basse ; mouvement
// réduit : un seul dessin statique par entrée sur l'écran (et par
// changement de qualité). Le contexte est résolu une fois ; en DOM
// simulé, getContext rend un proxy inerte.
const cardPreviews = cardEls.map((card, i) => {
  const cv = card.querySelector('.card-preview');
  if (cv) { cv.width = 176; cv.height = 104; }
  return { key: ELEMENT_ORDER[i], ctx: cv?.getContext?.('2d') || null };
});
const previewStats = { draws: 0, lastAt: -1, quality: 1, reduced: false, reducedDrawnQuality: null };
function drawSelectPreviews() {
  const quality = perf.particleScale();
  const reduced = reducedMotionEffective();
  previewStats.quality = quality;
  previewStats.reduced = reduced;
  if (reduced && previewStats.reducedDrawnQuality === quality) return;
  const interval = quality >= 1 ? 1 / 30 : quality >= 0.6 ? 1 / 20 : 1 / 15;
  if (!reduced && game.time - previewStats.lastAt < interval) return;
  previewStats.lastAt = game.time;
  for (const pv of cardPreviews) {
    if (!pv.ctx) continue;
    drawElementPreview(pv.ctx, pv.key, game.time,
      { w: 176, h: 104, quality, reducedMotion: reduced });
    previewStats.draws++;
  }
  if (reduced) previewStats.reducedDrawnQuality = quality;
}
function refreshSelect() {
  cardEls.forEach((card, i) => {
    domClassToggle(card, 'cursor-p1', game.cursors[0] === i);
    domClassToggle(card, 'cursor-p2', game.cursors[1] === i);
    domClassToggle(card, 'locked-p1', game.locked[0] && game.cursors[0] === i);
    domClassToggle(card, 'locked-p2', game.locked[1] && game.cursors[1] === i);
    const locks = [];
    if (game.locked[0] && game.cursors[0] === i) locks.push('<span class="hud-tag tag-p1">J1</span>');
    if (game.locked[1] && game.cursors[1] === i) locks.push('<span class="hud-tag tag-p2">J2</span>');
    domHTML(card.querySelector('.lock'), locks.join(''));
  });
  for (let p = 0; p < 2; p++) {
    const e = ELEMENTS[ELEMENT_ORDER[game.cursors[p]]];
    domText($(p === 0 ? 'select-p1' : 'select-p2').querySelector('.select-choice'),
      e.name + (game.locked[p] ? ' — prêt' : ''));
  }
}
let lockTimer = null;
function cancelLockTimer() {
  if (lockTimer !== null) { clearTimeout(lockTimer); lockTimer = null; }
}
function lockChoice(p) {
  if (game.locked[p]) return;
  game.locked[p] = true;
  game.choices[p] = ELEMENT_ORDER[game.cursors[p]];
  sound.play('confirm');
  refreshSelect();
  if (game.locked[0] && game.locked[1]) {
    cancelLockTimer();
    // Revérifié à l'échéance : un déverrouillage (B/Échap) ou un
    // départ d'écran pendant les 450 ms annule le lancement, même si
    // l'annulation du timer a été manquée.
    lockTimer = setTimeout(() => {
      lockTimer = null;
      if (game.screen === 'select' && game.locked[0] && game.locked[1]) {
        startMatch();
      }
    }, 450);
  }
}
// Répétition du curseur de sélection, par joueur manette (même rythme que
// les menus). Amorcée à l'entrée : le stick tenu pour rejoindre ne déplace
// pas le curseur immédiatement.
const selectTrackers = [{ dir: null, next: 0 }, { dir: null, next: 0 }];
function openSelect() {
  cancelLockTimer();
  previewStats.reducedDrawnQuality = null; // redessin statique à l'entrée
  game.locked = [false, false];
  for (let p = 0; p < 2; p++) {
    selectTrackers[p] = {
      dir: navDirFromAxis(input.players[p].axisX, input.players[p].axisY),
      next: navNow + NAV_REPEAT_DELAY,
    };
  }
  refreshSelect();
  show('select');
}

// ---------- Combattants ----------
function makeFighter(playerIndex, elementKey) {
  const e = ELEMENTS[elementKey];
  return {
    playerIndex, element: elementKey, color: e.color, color2: e.color2, glow: e.glow,
    x: playerIndex === 0 ? -190 : 190, y: -2, vx: 0, vy: 0,
    facing: playerIndex === 0 ? 1 : -1,
    percent: 0, stocks: settings.stocks, onGround: true, jumpsLeft: 1, airDodgeLeft: 1, recoveryLeft: 1, airMoveLeft: 1,
    _techWindow: 0, _landingNoCancel: false, _diAxis: 0, _diAxisY: 0,
    state: 'idle', stateTime: 0, attackAnim: null,
    diAngle: 0, diTime: 0, grabbedBy: null, hitbox: null, hitFlash: 0,
    hitstun: 0, stun: 0, frozen: 0, freezeImmune: 0, freezeGauge: 0, freezeGaugeDelay: 0, slow: 0, slowFactor: 1,
    _ultCapId: null, _ultCapTotal: 0,
    burn: 0, burnDps: 0, invuln: 0, shieldHp: 60, shielding: false, shieldStun: 0, shieldRegenDelay: 0,
    // Statuts vague 1 (voir section primitives) : durées restantes en
    // secondes, lues par le rendu (wet/marked > 0), source pour les
    // interactions (nettoyage réciproque, conduction neutre). Aucune immobilisation propre.
    wet: 0, wetBy: null, wetTotal: 0, marked: 0, markedBy: null, markedTotal: 0,
    _statusEvent: null, grapple: null, _axisX: 0, _axisY: 0, _landObjectPending: null,
    dodgeTime: 0, dodgeCooldown: 0, dodgeKind: 'ground', dodgeDirX: 1, dodgeDirY: 0,
    dodgeTotal: DODGE.groundDuration, dodgeFloor: 0,
    ledge: null, _ledgeGrabs: 0, _ledgeLock: 0,
    attack: null, cooldowns: { attack: 0, special: 0 },
    // Ressenti : buffer d'entrées, combo jab, signaux pour le rendu.
    inputBuffer: {}, bufferSeq: 0, nextComboStep: 0, comboWindow: 0, comboQueued: false,
    attackProgress: 0, attackPhase: null, charge: 0, chargeState: null, attackTiming: null, landing: 0, landingTime: 0, landingStrength: 0,
    landingLag: 0, landingLagTotal: 0, skidTime: 0, dashTime: 0, dashDir: 0,
    crouching: false, crouchAmount: 0, hurtW: 34, hurtH: 92,
    jumpHold: false, jumpHeldTime: 0, fastFalling: false,
    // Apparition vague 4 (visuel seul) : secondes depuis le déclenchement,
    // null hors animation. Posé par startSpawn, avancé par advanceSpawn.
    spawnT: null, spawnKind: null,
    ultGauge: 0, ulting: 0, coyote: 0, jumpBuffer: 0, jumpAxisY: 0, jumpAxisX: 0, dropThrough: 0, dead: false, respawn: 0,
    // Descente de plateforme : axe Y précédent (front montant), plateforme
    // traversée en immunité, verrou chute rapide, grâce d'accord bas+saut.
    _prevAxisY: 0, _dropPlatform: null, _dropFastFallLatch: false, _dropLatchRelease: 0, _dropJumpGrace: 0,
    // Tilt/flick : historique d'axe Y analogique (vitesse de flick),
    // traversée digital en attente de décision tap/maintien.
    _axisYHist: [], _prevStickY: 0, _dropPending: null,
    // Tap jump : verrou d'hystérésis armé, saut bufferisé issu du stick,
    // maintien du stick valant bouton tenu (full/short hop). _prevAxisX
    // sert au front de seuil du dash initial.
    _tapArmed: true, _jumpTap: false, _tapJumpHold: false, _prevAxisX: 0,
    stats: { dealt: 0, taken: 0, kos: 0 },
  };
}
// Apparition / réapparition : déclenche l'animation élémentaire
// (src/render.js SPAWN_PROFILES) et son émission de particules. Les
// profils du rendu durent 8 à 24 frames (0,13–0,40 s, illisibles) : le
// moteur les étire ×3, soit 0,40 s (foudre) à 1,20 s (terre), à
// l'identique au début du match (pendant le compte à rebours de 3,2 s,
// terminée avant le GO) et à chaque réapparition. Aucune latence de
// combat : contrôle immédiat dès la première frame, et attaquer
// matérialise instantanément (materializeSpawn) au lieu d'attendre la
// fin de l'animation. Invulnérabilité cohérente : à la réapparition
// elle couvre l'animation plus la chute (spawnInvuln), jamais moins ;
// au début du match le compte à rebours couvre l'animation, donc
// aucune invulnérabilité ne déborde sur le GO. Les particules passent
// par Particles.spawn (qualité adaptative, budget 700), vie allongée
// pour accompagner la matérialisation. Nettoyage : KO, fin de match,
// reset entraînement, attaque, coup reçu, ou expiration naturelle.
const SPAWN_TIME_SCALE = 3;
const spawnDuration = (f) =>
  ((SPAWN_PROFILES[f.element]?.frames ?? 0) / 60) * SPAWN_TIME_SCALE;
// Réapparition en l'air (0,-340) : animation + marge de chute/atterrissage.
const spawnInvuln = (f) => Math.max(1, spawnDuration(f) + 0.55);
function startSpawn(f, kind) {
  f.spawnT = 0;
  f.spawnKind = kind;
  const spec = SPAWN_PROFILES[f.element]?.particles;
  if (spec) {
    particles.spawn(f.x, f.y + (spec.dy || 0), {
      count: spec.count, color: f.color, color2: f.color2, shape: spec.shape,
      speed: spec.speed, life: spec.life * 1.8, size: spec.size,
      gravity: spec.gravity, drag: spec.drag, angle: spec.angle, spread: spec.spread,
    });
  }
}
function clearSpawn(f) { f.spawnT = null; f.spawnKind = null; }
// Attaquer pendant l'apparition : corps plein et vulnérable tout de
// suite, l'attaque part à son timing normal (aucun retard, aucun coup
// porté depuis un corps à moitié matérialisé et invulnérable). Seule
// l'invulnérabilité d'apparition tombe : une invulnérabilité de coup
// (def.invuln) déjà supérieure à la durée restante est conservée.
function materializeSpawn(f) {
  if (f.spawnT === null || f.spawnT === undefined) return;
  const remaining = Math.max(0, spawnDuration(f) - f.spawnT * SPAWN_TIME_SCALE);
  clearSpawn(f);
  if (f.invuln <= remaining + 0.56) f.invuln = 0;
}
function advanceSpawn(f, dt) {
  if (f.spawnT === null || f.spawnT === undefined) return;
  f.spawnT += dt / SPAWN_TIME_SCALE;
  const frames = SPAWN_PROFILES[f.element]?.frames ?? 0;
  if (f.spawnT >= frames / 60) clearSpawn(f);
}
function startMatch() {
  clearPendingPressed();
  game.fighters = [makeFighter(0, game.choices[0]), makeFighter(1, game.choices[1])];
  game.projectiles = []; game.effects = []; game.objects = []; game.surfaces = []; particles.clear();
  game._interactionCooldowns = {}; game.lastInteraction = null;
  // Apparition de début de match, pendant le compte à rebours existant
  // (3,2 s) : terminée bien avant le GO, aucun retard ajouté. En
  // entraînement (compte à rebours annulé), elle joue contrôle en main.
  for (const f of game.fighters) startSpawn(f, 'match');
  game.timer = settings.time; game.winner = null; game.countdown = 3.2; game.hitstop = 0; game.shake = 0; game.trauma = 0; juice.clear();
  game.slowmo = 0; game.suddenDeath = false; game.matchOver = false;
  game.matchElapsed = 0; game.initialStocks = settings.stocks;
  resetCamera(game.fighters); // cadre de départ exact : aucune dérive pendant le compte à rebours
  clearTimeout(announce._t); $('announce').classList.add('hidden');
  // Journal : l'entraînement ne compte pas dans les statistiques.
  journal.cancelMatch();
  if (game.mode !== 'training') {
    journal.startMatch({
      elements: [...game.choices],
      settings: { stocks: settings.stocks, time: settings.time, ults: settings.ults,
        interactions: settings.interactions, mode: game.mode },
    });
  }
  show('fight');
  sound.startMusic();
  updateHud();
}
// Un ultime est journalisé une seule fois, à sa fin ou à la fin du match,
// avec hit=true s'il a touché au moins une fois.
function flushUltJournal(f) {
  if (f._ultJournal) {
    journal.recordUlt({ player: f.playerIndex, hit: f._ultJournal.hit });
    f._ultJournal = null;
  }
}
function endMatch(winnerIndex, reason) {
  game.objects = []; game.surfaces = []; // fin de match : rien ne survit
  for (const f of game.fighters) { f.grapple = null; clearSpawn(f); }
  game.winner = winnerIndex;
  sound.stopMusic();
  const [a, b] = game.fighters;
  const w = game.fighters[winnerIndex];
  for (const f of game.fighters) flushUltJournal(f);
  if (game.mode !== 'training') {
    journal.endMatch({ winner: winnerIndex, duration: game.matchElapsed });
  }
  $('result-title').textContent = `${game.names[winnerIndex]} gagne`;
  $('result-title').style.color = ELEMENTS[w.element].color;
  // Noms saisis par les joueurs : textContent + <br> construit, jamais
  // d'interpolation dans innerHTML (un nom « <img onerror> » reste du texte).
  const detail = $('result-detail');
  detail.textContent = '';
  detail.appendChild(document.createTextNode(
    `${game.names[0]} contre ${game.names[1]} — ${reason}`));
  detail.appendChild(document.createElement('br'));
  detail.appendChild(document.createTextNode(
    `Éjections ${a.stats.kos}–${b.stats.kos} · `
    + `% infligés ${Math.round(a.stats.dealt)}–${Math.round(b.stats.dealt)}`));
  // En tournoi, pas de revanche : on passe au tableau.
  $('btn-rematch').classList.toggle('hidden', game.mode === 'tournament');
  $('btn-change').classList.toggle('hidden', game.mode === 'tournament');
  bracketBtn.classList.toggle('hidden', game.mode !== 'tournament');
  show('result');
}

// ---------- Combat ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
// Hurtbox interpolée par l'accroupissement : debout 34×92 (sommet à
// f.y-92), accroupi plein 36×54 (sommet à f.y-54). crouchAmount est
// intégré une fois par pas dans updateFighter ; les objets fabriqués
// hors moteur (tests, démo) sans le champ valent debout.
const hurtbox = (f) => {
  const a = clamp(f.crouchAmount || 0, 0, 1);
  const w = 34 + (CROUCH.width - 34) * a;
  const h = 92 + (CROUCH.height - 92) * a;
  return { x: f.x - w / 2, y: f.y - h, w, h };
};
const dodgeIframe = (f) => f.dodgeTime > 0.067 && f.dodgeTime < 0.25;
const shieldUp = (f) => f.shielding && f.shieldHp > 0 && f.onGround;
// Garde commune des forces/statuts (D10) : mêmes immunités que applyHit.
const canAffect = (f) => !f.dead && f.invuln <= 0 && !dodgeIframe(f) && !shieldUp(f);
// =====================================================================
// PRIMITIVES VAGUE 1 (moteur générique pour les kits élémentaires)
// ---------------------------------------------------------------------
// Conventions déclaratives pour src/elements.js (vague 2), aucun kit
// n'a besoin de code moteur propre :
//
// 1. Aérienne arrière : lights.airBack { name, damage, knockback, angle,
//    startup, active, recovery, box, anim, ... }. La box suit la
//    convention des autres légères (relative au facing, miroir auto) :
//    pour frapper DERRIÈRE, bx négatif, ex. box: [-64, -80, 56, 46]
//    couvre -64..-8 derrière. Input : en l'air, axe horizontal opposé
//    au facing (|axe| > 0,4) + attaque, hors haut/bas. Facing inchangé,
//    éjection vers l'arrière (dir = -facing), chargeable comme les
//    autres aériennes, clash power 1 comme l'aérienne avant.
//    REPLI documenté : sans lights.airBack, l'input donne l'aérienne
//    avant actuelle (lights.air), comportement historique inchangé.
//    def.lunge propulse vers l'AVANT (talonnade rétropropulsée feu).
//
// 2. Statuts : champ de coup wet: { duration } / mark: { duration }
//    (ou nombre = durée) sur n'importe quelle définition (légère,
//    spécial, projectile, zone, objet, projection de grab). Appliqués
//    seulement sur coup non bloqué/non armuré (bouclier/esquive/
//    i-frames : rien, règles D10/D11). Rafraîchissement = max(restant,
//    durée). État public pour le rendu : f.wet, f.marked (secondes
//    restantes), f.wetBy / f.markedBy (index source), f.wetTotal /
//    f.markedTotal (durée d'application, ratio d'affichage),
//    f._statusEvent = { type, t } au moment de l'application.
//    Expiration auto, nettoyage KO/respawn. Aucune immobilisation.
//
// 3. Rebond : def.bounceOnHit = vitesse verticale de rebond (px/s,
//    positive) sur un plongeon ; sur coup touché (pas bouclier/armure),
//    l'attaquant repart à vy = -bounceOnHit, un seul rebond par
//    activation même en multi-hit.
//
// 4. Objets persistants : game.objects, spawnObject(owner, spec) ou
//    déclaratif : spécial kind: 'object' + def.object = spec, ou champ
//    def.spawnObject = spec sur n'importe quel spécial/légère (spawn à
//    l'ouverture de la fenêtre active pour une légère), ou
//    def.onLandObject (à l'atterrissage d'une aérienne), ou
//    def.onGroundObject sur un projectile (au contact d'une plateforme,
//    rocher-marche), ou spec.onTriggerSurface / expireSurface.
//    spec : {
//      type: 'meche'|'piege'|'balise'|'bulle'|'rocher'|...,  // libre
//      x, y,                 // CENTRE de la boîte (monde)
//      offsetX, offsetY,     // alternative déclarative : x = f.x +
//                            // facing*offsetX, y = f.y + offsetY
//      w, h,                 // boîte ; ou radius (w = h = 2*radius)
//      duration,             // s avant expiration (défaut 4)
//      armDelay,             // s avant armement du contact (défaut 0)
//      fuse,                 // s avant déclenchement auto (mèche)
//      triggers: ['contact','fuse','ownerAttack'], // défaut : contact
//                            // si damage sans fuse ; fuse = délai seul ;
//      ownerAttackTrigger: true, // raccourci d'ajout ownerAttack
//      triggerRadius,        // zone de déclenchement élargie (défaut :
//      triggerW, triggerH,   // la boîte) ; blast au déclenchement
//      damage, knockback, angle, dir, // dir fixe, sinon depuis le centre
//      burn, slow, stun, push, freezeGauge, wet, mark,
//      hitOwner,             // peut aussi toucher le propriétaire
//      hp,                   // PV : détruit par coups adverses (mêlée
//                            // une fois par activation, projectile
//                            // consommé) ; absent = indestructible
//      explodeOnDestroy,     // destruction par PV = déclenchement
//      persistAfterTrigger, retriggerCooldown, // piège réutilisable :
//                            // hitDone par cible jusqu'au réarmement
//      platform: true,       // plateforme temporaire solide par le
//                            // dessus (voir point 7), w = largeur,
//                            // dessus = y - h/2
//      vx, vy, gravity,      // objet mobile (bulle qui flotte/dérive)
//      pullForce, pushForce, // force de zone continue sur l'adversaire
//                            // dans la zone (bulle/trombe), gardes D10 ;
//                            // au sol, viser > 1900 pour vaincre la friction
//      maxPerType,           // plafond par joueur ET par type (défaut 3)
//      maxPerOwner,          // plafond par joueur tous types (défaut 6)
//      capMode: 'replace'|'refuse', // défaut 'replace' : le plus
//                            // ancien du même type (puis du joueur)
//                            // disparaît ; 'refuse' : spawn annulé,
//                            // spawnObject renvoie null
//      element, color, color2, glow, clashPower, name,
//    }
//    Déclencheurs : contact adversaire (bouclier = déclenche et bloque,
//    esquive i-frames = déclenche et consomme, invuln respawn = rien),
//    fuse écoulée, attaque du propriétaire touchant l'objet (mêlée ou
//    projectile du propriétaire ; mèche feu), triggerObject(obj)
//    manuel. hitDone par activation et par cible. Nettoyage : KO du
//    propriétaire, fin de match, mort subite, reset entraînement.
//    Sert : mèche feu (fuse + ownerAttack), piège de faille terre
//    (contact, triggerW large au sol), balise foudre (aucun damage,
//    type 'balise', lue par le kit via game.objects), bulle d'air
//    (radius, vx/vy, contact), rocher/plaque/disque (platform).
//
// 5. Surfaces de friction : game.surfaces, spawnSurface(owner, spec)
//    ou spécial kind: 'surface' + def.surface, ou def.spawnSurface
//    (spécial/légère), def.onLandSurface (aérienne, cratère boue).
//    spec : { type: 'eau'|'glace'|'boue'|libre, x (centre), y (surface
//    du sol), offsetX, w, duration (défaut 4), ownerEffect, foeEffect,
//    maxPerType (défaut 2), maxPerOwner (défaut 4), capMode,
//    applyWet, applyWetTo: 'foe'|'owner'|'both' }.
//    Effet : { frictionMul, accelMul, capMul } appliqués au sol dans
//    la zone (|x - centre| <= w/2, pieds à moins de 8 px de y) :
//    friction d'arrêt, accélération/retournement, plafond de course.
//    Préréglages : eau = propriétaire accéléré (cap ×1,18, accel ×1,6,
//    friction ×1,4 pour changer de direction), adversaire glisse
//    (friction ×0,35) ; glace = adversaire sans adhérence (friction
//    ×0,18, accel ×0,45, cap ×0,85), propriétaire patine léger ;
//    boue = adversaire englué (cap ×0,55, accel ×0,5, friction ×2),
//    propriétaire peu gêné. ownerEffect/foeEffect remplacent le
//    préréglage champ par champ. La surface la plus récente gagne.
//    Dégâts de zone : l'adversaire au sol sur la surface prend des
//    tics (grâce 0,35 s, puis toutes les 0,5 s, plafond par surface
//    et par cible, voir SURFACE_TICKS) plus le statut de l'élément
//    (glace : jauge de gel + slow ; eau : mouillé ; boue/terre : slow ;
//    feu : brûlure ; foudre : marque). Propriétaire toujours immunisé
//    contre sa propre surface, une seule surface tic à la fois (la
//    plus récente sous les pieds, segments de traînée compris : pas
//    d'empilement), invulnérabilité/esquive i-frames = tics en pause,
//    bouclier levé = tics absorbés en PV de bouclier. Aucun knockback
//    ni hitstun : sortir de la zone ou sauter suffit. Surcharge
//    déclarative : spec.tick = { damage, interval, grace, cap, ... }
//    ou spec.tick = false pour une surface purement friction.
//    Nettoyage comme les objets.
//
// 6. Grappin : spécial kind: 'grapple', def : { range (défaut 340),
//    anchorTolerance (46), maxTime (1,6 s), foeMode: 'attach'|
//    'pullSelf', pullSpeed (720), pumpAccel (900), releaseBoost }.
//    Vise selon l'axe d'input (sinon diagonale avant-haut) : bord de
//    plateforme le plus proche dans le cône = ancre fixe, adversaire
//    dans le trajet = ancre mobile sur lui (attach) ou impulsion vers
//    lui (pullSelf, lasso eau). Pendule : corde de longueur = distance
//    initiale (bornée 90..range), contrainte projetée chaque pas,
//    vitesse radiale retirée, tangentielle conservée, gravité normale,
//    axe horizontal = pompage. Relâche : saut pressé (momentum conservé
//    + releaseBoost vertical optionnel), esquive, atterrissage,
//    timeout, coup reçu non bloqué, KO. État public : f.grapple =
//    { x, y, length, t, maxTime, targetFoe } ou null.
//    API directe : startGrapple(f, x, y, opts), releaseGrapple(f).
//
// 7. Plateformes temporaires : objet platform: true (point 4).
//    Solides par le dessus comme les plateformes fines : atterrissage,
//    traversée bas (descente), pas de collision latérale/dessous.
//    Durée = duration, destruction = hp, plafond = maxPerType.
//    Spawn sur un combattant : éjection douce vers le haut (pieds
//    posés sur le dessus), jamais piégé dedans. Expiration sous les
//    pieds : chute normale avec coyote.
//
// 8. Double impulsion : spécial kind: 'doubleDash' (ou kind: 'dash'
//    + def.doubleDash = true / { window }). def : { speed, distance,
//    duration (actif par impulsion), window (défaut 0,28 s),
//    secondSpeed, secondDuration, secondDistance, damage, ... }.
//    Première impulsion dans le facing (def.omni : direction d'axe),
//    puis fenêtre : deuxième direction lue sur l'axe (stick/clavier,
//    8 directions) — direction différente, appui directionnel frais,
//    ou repassage par le neutre puis poussée. Chaque impulsion a son
//    hitDone (peut toucher deux fois), recharge spéciale unique
//    partagée (cooldown du spécial), chargeable comme un dash.
//    Fenêtre expirée sans direction : recovery directe.
//
// 10. Extensions kit Eau (vague 2) : pull/pullDecay sur un coup =
//    attraction vers l'attaquant décroissante avec le % cible
//    (pullEff = max(0, pull - pullDecay·%) : attire à bas %, éjecte
//    normalement à haut %, là où un push négatif constant empêcherait
//    tout KO) ; spec.vxByFacing/dirByFacing (objet voyageur orienté) ;
//    dash def.carryPush (poussée soutenue sur cible touchée proche) +
//    def.waveAmp/waveFreq (trajectoire ondulante en l'air) ; grappin
//    def.reelSpeed/minLength (treuil : corde raccourcie) +
//    def.fallbackImpulse {vx,vy} (aucun accrochage en l'air =
//    impulsion liquide, récupération rendue, recharge conservée) ;
//    objet def.chargeScaleObject {champ:[min,max]} sur la variante
//    neutre chargée (échelle selon le maintien au-delà du seuil) ;
//    vague def.finalEject/finalAfter/finalDamage/finalKnockback/
//    finalAngle (carry puis projection finale), ult tsunami :
//    direction = axe horizontal tenu pendant le startup, sinon facing.
//
// 11. Extensions kit Terre (vague 2) : recovery def.diagonalImpulse
//    (catapulte : diagonale choisie à l'axe horizontal, sinon facing,
//    impulsion soutenue def.thrustTime à vx = ±driftSpeed, vy =
//    -riseVel, direction verrouillée ; plaque = def.spawnObject
//    platform posé au point de départ), ult pattern 'rupture'
//    (plaques piliers en séquence qui projettent en hauteur et
//    restent brièvement des plateformes temporaires, plafond 32 %).
//
// 9. Déviation : def.deflect = { window, mode: 'reflect'|'destroy',
//    speedMul, radius, pushDamage, pushKnockback, pushAngle } sur un
//    spécial kind: 'deflect' ou n'importe quel coup. Fenêtre courte
//    dès la fin du startup (window, défaut = actif du coup). Renvoie
//    (propriétaire et élément deviennent ceux du déviant, direction
//    vers l'adversaire) ou détruit les projectiles adverses entrants
//    dans hurtbox + radius ; repousse un attaquant au contact si
//    pushKnockback/pushDamage définis (une fois par activation).
//    Jamais contre un projectile d'ultime/transcendant (clash power
//    3), jamais si le déviant ou le tireur est en i-frames/invuln,
//    la poussée respecte bouclier/esquive via applyHit.
//
// 12. Extensions kit Air (vague 2) : objet spec.axisEject (expulsion
//    selon l'axe du propriétaire AU DÉCLENCHEMENT : horizontal =
//    sens, haut/bas = angle 68°/28°, neutre = facing) ; objet
//    spec.expireBurst (éclatement visuel à l'expiration, bulle de
//    rebond) ; dash def.dashCancel { after, until } (secondes depuis
//    l'ouverture de l'actif : saut/attaque/esquive pressés coupent
//    le dash et partent aussitôt avec le momentum, recharge du
//    spécial conservée) ; recovery def.verticalIfNeutral (diagonale
//    choisie à l'axe, axe neutre = rebond vertical renforcé) ; ult
//    pattern 'ouragan' (cyclone mobile : def.speed/steer, orientation
//    légère à l'axe du lanceur pendant sa vie, def.liftForce soulève
//    et transporte latéralement, projection finale def.finalDamage/
//    finalKnockback/finalAngle, plafond 32 %).
// 13. Extensions kit Foudre (vague 2) : projectile def.homing
//    { turnRate (rad/s), duration } = poursuite limitée (vitesse
//    constante, virage total borné, aucun retournement) ; spécial
//    kind 'surcharge' (arc instantané vers adversaire marqué par le
//    lanceur et/ou balise type 'balise' de game.objects, dégâts
//    selon la charge def.damage->maxDamage, marque consommée au
//    contact, sinon décharge frontale courte) ; balise-relais : les
//    attaques électriques du propriétaire (légères à l'ouverture de
//    l'actif, spéciaux au spawn, 2e impulsion) créent une ligne de
//    décharge personnage-balise (dégâts si l'adversaire est sur le
//    segment, recharge 0,55 s, plafond 14 % par balise, marque
//    rafraîchie) ; téléport def.correctable (une correction de
//    direction pendant le startup) + def.arrivalSpeed, clamp blast
//    avec vitesse sortante annulée ; ult pattern 'reseauOrage'
//    (marque, télégraphie def.telegraph, décharge suivant la
//    balise, plafond 32 %) ; stun Foudre plafonné à 0,4 s dans
//    applyHit. Aucune conduction inter-éléments nouvelle :
//    interactions symétriques (étape 3) : mouillé/marque sont des statuts nettoyables.
// 15. Refonte identités 2026-12-27 (84 attaques + 6 grabs renommés,
//     voir src/elements.js) : extensions génériques déclaratives —
//     a) Contre/garde : spécial kind 'counter' + def.counter
//        { radius, lunge } (Contre-ignition Feu) : pendant la fenêtre
//        active (startup..startup+duration, hors charge), un coup
//        adverse non-ultime, non-grab, de dégâts > 0, dont l'attaquant
//        est à <= radius px, est annulé (code 'countered', activation
//        adverse consommée) et riposté immédiatement (def.damage/
//        knockback/angle + statuts de la définition, dir vers
//        l'attaquant, facing retourné vers lui, lunge propre). Un
//        projectile tiré de loin (> radius) traverse la garde et
//        touche normalement ; grab et ultime battent le contre.
//        Mode garde (Garde de schiste Terre) : def.counter.mode =
//        'armor' + def.armor : le coup <= seuil est encaissé selon la
//        règle d'armure D1 (dégâts pris, pas d'éjection) puis la
//        posture se referme en onde de riposte si l'attaquant est à
//        portée ; un coup > seuil ou un grab casse la garde sans
//        riposte. Une seule riposte par activation, jamais en chaîne
//        infinie (chaque posture est consommée avant sa riposte, et
//        une riposte ne peut pas être contrée, seulement armurée).
//     b) Grappin capture : def.foeMode 'pullFoe' + def.foeHit
//        { damage, knockback, angle, pull, pullDecay, push, wet, ... }
//        (Lasso de courant Eau, spécial neutre) : l'adversaire dans
//        le trajet est frappé avec un pull dominant (attiré vers le
//        lanceur à bas %, éjecté normalement à haut %) au lieu de
//        propulser le lanceur ; bouclier/esquive/invuln = pas de
//        capture (applyHit tranche, aucun accrochage). Sans
//        adversaire, l'ancre plateforme pendulaire historique reste.
//     c) Flottaison : def.floatGravityMul / floatTime / floatFallCap
//        sur un spécial ou une légère (Bulle de flottaison Eau, Vol
//        plané Air) : pendant startup..startup+floatTime, gravité
//        multipliée et chute plafonnée une fois vy > -100 ; la dérive
//        horizontale reste celle de l'élément. Aucun effet en hitstun
//        (l'attaque est annulée par le coup reçu, D1).
//     d) Mur construit : objet spec.solidWall + platform (Rempart
//        jaillissant Terre) : plateforme temporaire par le dessus ET
//        collision latérale (on ne le traverse pas en courant, comme
//        le mur de glace d'interaction), destructible par PV (mêlée
//        et projectiles, règle objets), contact adverse optionnel
//        persistAfterTrigger (une touche par adversaire et par mur).
//     e) Dash sans hitbox : def.noHit sur kind 'dash' (Pas fantôme
//        Air) : traversée invulnérable courte (def.invuln),
//        annulable par dashCancel, aucune boîte de mêlée.
//     f) Décrochage : kind 'stall' + def.retreatSpeed / dropVel /
//        invuln (Décrochage sous le vent Air) : recul horizontal
//        immédiat et chute franche en l'air (au sol : recul seul),
//        objet/surface déclaratif transverse inchangé.
//     g) Déviation enrichie : cfg.push/pull/pullDecay/wet/mark/
//        slow/stun/freezeGauge propagés au coup de repousse
//        (Détournement de courant Eau) ; un spécial 'deflect' peut
//        aussi poser def.spawnSurface (surface déclarative).
//     h) Champs de coup flipFacingOnHit (Reflux pivotant Eau : le
//        lanceur se retourne au contact) et invulnOnHit (Talon
//        d'afterimage Foudre), appliqués seulement sur coup touché
//        (jamais bouclier/armure/esquive, comme recoilOnHit).
//     i) Exécution en chaîne (Foudre, ex-Surcharge) : marqué + balise
//        = trajet par la balise, dégâts +25 % (historique) et marque
//        rafraîchie à 1,5 s au lieu d'être consommée ; sans balise,
//        marque consommée comme avant.
// 14. Extensions kit Glace (vague 2) : projectile def.groundBounce
//    {count, vyMul, vxMul, minVy} = rebonds au sol bornés (Éclat de
//    grêle : 1 rebond, puis brisure) ; def.shardBurst = objet
//    fragments posé à l'impact final (sol après le dernier rebond,
//    ou contact adversaire), armé en différé ; variante neutre
//    def.chargeScaleProjectile {champ:[min,max]} (échelle selon le
//    maintien au-delà du seuil, comme chargeScaleObject) +
//    def.prison {threshold, minDuration, maxDuration} = hit
//    prisonFreeze, immobilisation PLAFONNÉE à 0,75 s dans applyHit
//    (même plafond que la jauge de gel, immunité 3,5 s ensuite,
//    bouclier/esquive/armure annulent, faible charge = slow/jauge
//    seulement) ; dash def.dashSteer {accel, minMul, maxMul} =
//    correction légère de vitesse à l'axe pendant l'actif (frein/
//    poussée bornés, jamais de retournement) ; def.dashCancel
//    attackOnly = annulation par attaque seulement ; dash
//    def.trailSurface = segments de surface posés sous les pieds
//    pendant la glissade ; ult pattern 'glacier' (vague au sol,
//    def.surfaceTrail surfaces gelées, cristaux surgissants
//    def.crystalInterval/crystalDamage, slow + jauge au contact,
//    projection de brisure finale, plafond 32 %). Interactions
//    interactions symétriques (étape 3) : surfaces/objets glace participent à la matrice.
// =====================================================================
let _objectSeq = 0;
const statusDuration = (v) => v == null ? 0 : (typeof v === 'number' ? v : (v.duration || 0));
// Champs de statut/rebond propagés de toute définition vers le hit.
const hitStatusFields = (def) => def ? {
  wet: def.wet, mark: def.mark, bounceOnHit: def.bounceOnHit,
} : {};
const isWet = (f) => (f?.wet || 0) > 0;
const isMarked = (f) => (f?.marked || 0) > 0;
const objectBox = (o) => ({ x: o.x - o.w / 2, y: o.y - o.h / 2, w: o.w, h: o.h });
function objectTriggerBox(o) {
  const w = o.triggerW ?? (o.triggerRadius ? o.triggerRadius * 2 : o.w);
  const h = o.triggerH ?? (o.triggerRadius ? o.triggerRadius * 2 : o.h);
  return { x: o.x - w / 2, y: o.y - h / 2, w, h };
}
const surfaceFamily = (type) => String(type || '').split('-')[0];
function enforceCap(list, owner, type, maxPerType, maxPerOwner, capMode) {
  const mine = list.filter(e => e.owner === owner);
  const sameType = mine.filter(e => e.type === type);
  if (capMode === 'refuse') {
    return sameType.length < maxPerType && mine.length < maxPerOwner;
  }
  // replace : plus ancien du même type d'abord, puis du joueur.
  while (sameType.length >= maxPerType && sameType.length) {
    const old = sameType.shift();
    list.splice(list.indexOf(old), 1);
    mine.splice(mine.indexOf(old), 1);
  }
  while (mine.length >= maxPerOwner && mine.length) {
    const old = mine.shift();
    list.splice(list.indexOf(old), 1);
  }
  return true;
}
function resolveOffsets(f, spec) {
  const out = { ...spec };
  if (out.vxByFacing != null) out.vx = f.facing * out.vxByFacing;
  if (out.dirByFacing) out.dir = f.facing;
  if (out.x == null) out.x = f.x + f.facing * (out.offsetX || 0);
  if (out.y == null) out.y = f.y + (out.offsetY ?? (out.platform ? -(out.h || 36) / 2 : -30));
  return out;
}
function spawnObject(owner, spec = {}) {
  const f = typeof owner === 'number' ? game.fighters[owner] : owner;
  if (!f) return null;
  const type = spec.type || 'objet';
  const capMode = spec.capMode || 'replace';
  if (!enforceCap(game.objects, f.playerIndex, type,
      spec.maxPerType ?? 3, spec.maxPerOwner ?? 6, capMode)) return null;
  const w = spec.w ?? (spec.radius ? spec.radius * 2 : 48);
  const h = spec.h ?? (spec.radius ? spec.radius * 2 : 48);
  // Défaut : fuse défini = délai seul (mèche, pas de contact) ;
  // sinon contact si l'objet peut toucher. ownerAttackTrigger: true
  // ajoute le déclenchement par l'attaque du propriétaire.
  const triggers = spec.triggers
    || [...(spec.fuse != null ? ['fuse']
          : (spec.damage != null || spec.wet || spec.mark ? ['contact'] : [])),
        ...(spec.ownerAttackTrigger ? ['ownerAttack'] : [])];
  const obj = {
    id: ++_objectSeq, type, owner: f.playerIndex,
    element: spec.element || f.element,
    color: spec.color || f.color, color2: spec.color2 || f.color2,
    glow: spec.glow || f.glow, name: spec.name || type, spec,
    x: spec.x ?? f.x, y: spec.y ?? (f.y - h / 2), w, h,
    radius: spec.radius || Math.max(w, h) / 2,
    vx: spec.vx || 0, vy: spec.vy || 0, gravity: spec.gravity || 0,
    age: 0, life: spec.duration ?? 4, duration: spec.duration ?? 4,
    armDelay: spec.armDelay || 0, fuse: spec.fuse ?? null,
    triggers, triggerRadius: spec.triggerRadius,
    triggerW: spec.triggerW, triggerH: spec.triggerH,
    damage: spec.damage, knockback: spec.knockback ?? 300,
    angle: spec.angle ?? 45, dir: spec.dir,
    burn: spec.burn, slow: spec.slow, stun: spec.stun, push: spec.push,
    pull: spec.pull, pullDecay: spec.pullDecay,
    freezeGauge: spec.freezeGauge, wet: spec.wet, mark: spec.mark,
    bounceOnHit: spec.bounceOnHit,
    hitOwner: !!spec.hitOwner, hp: spec.hp ?? null, maxHp: spec.hp ?? null,
    pullForce: spec.pullForce || 0, pushForce: spec.pushForce || 0,
    explodeOnDestroy: !!spec.explodeOnDestroy,
    persistAfterTrigger: !!spec.persistAfterTrigger,
    retriggerCooldown: spec.retriggerCooldown ?? 0.8, _retriggerT: 0,
    platform: !!(spec.platform || spec.solidTop),
    clashPower: spec.clashPower,
    triggered: false, hitDone: false, _hitTargets: new Set(),
    _damagedBy: new Set(),
  };
  game.objects.push(obj);
  // Plateforme créée sur un combattant : éjection douce vers le haut,
  // pieds sur le dessus, jamais piégé dans la boîte.
  if (obj.platform) {
    const top = obj.y - obj.h / 2;
    for (const g of game.fighters) {
      if (g.dead) continue;
      // Propriétaire seul soulevé sur le dessus (disque/plaque posés
      // sous ses pieds). L'adversaire au sol n'est jamais hissé par
      // un spawn adverse : il reste sur son sol, le mur construit le
      // pousse latéralement, la plateforme fine se traverse/atterrit
      // normalement par le dessus.
      if (g.playerIndex !== obj.owner) continue;
      if (overlap(hurtbox(g), objectBox(obj)) && g.y > top + 1) {
        g.y = top; if (g.vy > 0) g.vy = 0; g.onGround = true;
      }
    }
  }
  particles.burst(obj.x, obj.y, obj.color, 10, 200);
  return obj;
}
function triggerObject(obj, reason = 'manual') {
  if (!obj || obj.life <= 0) return false;
  if (obj.triggered && !obj.persistAfterTrigger) return false;
  if (obj._retriggerT > 0) return false;
  obj.triggered = true; obj._retriggerT = obj.retriggerCooldown;
  const owner = game.fighters[obj.owner];
  const zone = objectTriggerBox(obj);
  // Vortex de rappel / Nœud de marée : direction d'expulsion lue sur l'axe du
  // propriétaire au moment de l'éclatement (pas au spawn).
  let axisDir = null, axisAngle = null;
  if (obj.spec.axisEject && owner) {
    axisDir = Math.abs(owner._axisX || 0) > 0.4
      ? Math.sign(owner._axisX) : owner.facing;
    axisAngle = (owner._axisY || 0) < -0.5 ? 68
      : (owner._axisY || 0) > 0.5 ? 28 : obj.angle;
  }
  if (owner && (obj.damage != null || obj.wet || obj.mark || obj.stun)) {
    for (const target of game.fighters) {
      if (!target || target.dead) continue;
      if (target.playerIndex === obj.owner && !obj.hitOwner) continue;
      if (obj._hitTargets.has(target.playerIndex)) continue;
      if (!overlap(zone, hurtbox(target))) continue;
      obj._hitTargets.add(target.playerIndex); obj.hitDone = true;
      queueHit(owner, target, {
        damage: obj.damage ?? 0, knockback: obj.knockback,
        angle: axisAngle ?? obj.angle,
        dir: axisDir ?? obj.dir ?? (target.x >= obj.x ? 1 : -1),
        burn: obj.burn, slow: obj.slow, stun: obj.stun, push: obj.push,
        pull: obj.pull, pullDecay: obj.pullDecay,
        freezeGauge: obj.freezeGauge, wet: obj.wet, mark: obj.mark,
        move: obj.name, elemental: true, moveKind: 'object',
      }, { source: obj });
    }
  }
  if (obj.spec.onTriggerSurface && owner) {
    spawnSurface(owner, resolveOffsets(owner,
      { x: obj.x, y: obj.y + obj.h / 2, ...obj.spec.onTriggerSurface }));
  }
  particles.burst(obj.x, obj.y, obj.color, 22, 340);
  playAt('explosion', obj.x);
  if (!obj.persistAfterTrigger) obj.life = 0;
  else if (obj.retriggerCooldown > 0) {
    // Réarmement différé : hitDone par cible jusqu'à la fin du délai.
    obj._resetHitsAt = obj.age + obj.retriggerCooldown;
  }
  void reason;
  return true;
}
function damageObject(obj, amount, source) {
  if (obj.hp == null || obj.life <= 0) return false;
  obj.hp -= amount;
  particles.burst(obj.x, obj.y, obj.color2, 10, 260);
  playAt('hit', obj.x);
  if (obj.hp <= 0) {
    if (obj.explodeOnDestroy) triggerObject(obj, 'destroyed');
    obj.life = 0;
    return true;
  }
  void source;
  return false;
}
// --- Kit Foudre : arcs, balise-relais, surcharge ---
// Distance segment-rectangle (0 si intersection) pour tester si un
// adversaire est SUR une ligne de décharge, épaisseur comprise.
function segSegDist(ax, ay, bx, by, cx, cy, dx, dy) {
  const ptSeg = (px, py, x1, y1, x2, y2) => {
    const vx = x2 - x1, vy = y2 - y1;
    const len2 = vx * vx + vy * vy || 1;
    const t = clamp(((px - x1) * vx + (py - y1) * vy) / len2, 0, 1);
    return Math.hypot(px - (x1 + vx * t), py - (y1 + vy * t));
  };
  const orient = (px, py, qx, qy, rx, ry) =>
    Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  const o1 = orient(ax, ay, bx, by, cx, cy), o2 = orient(ax, ay, bx, by, dx, dy);
  const o3 = orient(cx, cy, dx, dy, ax, ay), o4 = orient(cx, cy, dx, dy, bx, by);
  if (o1 !== o2 && o3 !== o4) return 0; // segments croisés
  return Math.min(ptSeg(ax, ay, cx, cy, dx, dy), ptSeg(bx, by, cx, cy, dx, dy),
    ptSeg(cx, cy, ax, ay, bx, by), ptSeg(dx, dy, ax, ay, bx, by));
}
function segmentHitsFighter(x1, y1, x2, y2, foe, thickness = 28, tRange = [0, 1]) {
  if (!foe || foe.dead) return false;
  const hb = hurtbox(foe);
  const edges = [
    [hb.x, hb.y, hb.x + hb.w, hb.y], [hb.x + hb.w, hb.y, hb.x + hb.w, hb.y + hb.h],
    [hb.x + hb.w, hb.y + hb.h, hb.x, hb.y + hb.h], [hb.x, hb.y + hb.h, hb.x, hb.y],
  ];
  const inside = (px, py) => px >= hb.x && px <= hb.x + hb.w && py >= hb.y && py <= hb.y + hb.h;
  const dist = (inside(x1, y1) || inside(x2, y2)) ? 0
    : Math.min(...edges.map(([a, b, c, d]) => segSegDist(x1, y1, x2, y2, a, b, c, d)));
  if (dist > thickness) return false;
  // Paramètre du point du segment le plus proche du centre cible :
  // exclut les extrémités pour la ligne de balise (être collé au
  // lanceur ou à la balise ne suffit pas, il faut être ENTRE les deux).
  const vx = x2 - x1, vy = y2 - y1, len2 = vx * vx + vy * vy || 1;
  const t = clamp(((foe.x - x1) * vx + ((foe.y - 46) - y1) * vy) / len2, 0, 1);
  return t >= tRange[0] && t <= tRange[1];
}
const baliseOf = (f) => (game.objects || []).find(o =>
  o.owner === f.playerIndex && o.type === 'balise' && o.life > 0) || null;
const baliseTip = (o) => [o.x, o.y - o.h / 2 + 6];
// Arc visuel inerte (aucune hitbox propre : les dégâts sont collectés
// par queueHit au moment de la décharge, règles D4/D10/D11 via applyHit).
function spawnArc(f, points, opts = {}) {
  const e = { owner: f.playerIndex, element: f.element, color: f.color,
    color2: f.color2, glow: f.glow, def: {}, type: 'arc', inert: true,
    x: points[0][0], y: points[0][1], radius: 44, w: 88, h: 88,
    points, telegraph: !!opts.telegraph, width: opts.width || 3.5,
    life: opts.life || 0.22, age: 0, hitDone: true, damageMul: 1, damageBonus: 0 };
  game.effects.push(e);
  return e;
}
// Ligne de décharge personnage-balise déclenchée par une attaque
// électrique du propriétaire. Plafonds : recharge 0,55 s entre deux
// lignes et 14 % de dégâts de relais par balise sur toute sa vie ;
// longueur utile 70..760 px. Dégâts seulement si l'adversaire est
// sur le segment (épaisseur 30, extrémités exclues).
function relayLine(f, sourceKind) {
  if (!f || f.element !== 'foudre' || f.dead) return false;
  const balise = baliseOf(f);
  if (!balise || game.time < (balise._relayReadyAt || 0)) return false;
  const x1 = f.x, y1 = f.y - 52;
  const [x2, y2] = baliseTip(balise);
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 70 || len > 760) return false;
  balise._relayReadyAt = game.time + 0.55;
  spawnArc(f, [[x1, y1], [x2, y2]], { width: 3, life: 0.18 });
  playAt('zap', f);
  const foe = game.fighters[1 - f.playerIndex];
  const capLeft = Math.max(0, 14 - (balise._relayTotal || 0));
  const damage = Math.min(sourceKind === 'special' ? 4.2 : 3.2, capLeft);
  if (damage > 0 && segmentHitsFighter(x1, y1, x2, y2, foe, 30, [0.10, 0.90])) {
    queueHit(f, foe, { damage, knockback: 250, angle: 46,
      dir: foe.x >= (x1 + x2) / 2 ? 1 : -1, stun: 0.12,
      mark: { duration: 2.5 }, move: 'Court-circuit',
      elemental: true, moveKind: 'object' },
      { onResult: (result) => {
        if (result === 'hit' || result === 'armor') {
          balise._relayTotal = (balise._relayTotal || 0) + damage;
        }
      } });
  }
  return true;
}
// Exécution en chaîne (spécial neutre chargé Foudre, ex-Surcharge) : arc instantané vers
// l'adversaire marqué par le lanceur (portée def.range) et/ou la
// balise ; marqué + balise = trajet personnage-balise-adversaire et
// dégâts +25 %. Marque consommée seulement si la décharge touche
// (bouclier/esquive la conservent). Sans cible : décharge frontale
// courte de 150 px à dégâts réduits, documentée dans elements.js.
function spawnSurcharge(f, def) {
  const foe = game.fighters[1 - f.playerIndex];
  const balise = baliseOf(f);
  const hold = f.attack?.holdT ?? CHARGE.neutralThreshold;
  const r = clamp((hold - CHARGE.neutralThreshold)
    / (CHARGE.maxHold - CHARGE.neutralThreshold), 0, 1);
  let damage = (def.damage ?? 9) + ((def.maxDamage ?? 16) - (def.damage ?? 9)) * r;
  let knockback = (def.knockback ?? 360)
    + ((def.maxKnockback ?? 470) - (def.knockback ?? 360)) * r;
  const stun = Math.min(0.4, (def.stun ?? 0.22)
    + ((def.maxStun ?? 0.35) - (def.stun ?? 0.22)) * r);
  const origin = [f.x, f.y - 54];
  const foeCenter = [foe.x, foe.y - 46];
  const marked = !foe.dead && isMarked(foe) && foe.markedBy === f.playerIndex
    && Math.hypot(foeCenter[0] - origin[0], foeCenter[1] - origin[1]) <= (def.range ?? 680);
  playAt('zap', f);
  addTrauma(0.375);
  if (marked) {
    const points = balise ? [origin, baliseTip(balise), foeCenter] : [origin, foeCenter];
    if (balise) { damage = Math.min(20, damage * 1.25); knockback *= 1.08; }
    spawnArc(f, points, { width: 5, life: 0.26 });
    queueHit(f, foe, { damage, knockback, angle: def.angle ?? 42,
      dir: foe.x >= f.x ? 1 : -1, stun, move: def.name || 'Surcharge',
      elemental: true, moveKind: 'zone' },
      { onResult: (result) => {
        if (result === 'hit' || result === 'armor') {
          // Exécution en chaîne : via la balise, la marque survit
          // 1,5 s (la chaîne peut continuer) ; sans balise, consommée.
          if (balise) { foe.marked = Math.max(foe.marked || 0, 1.5); foe.markedTotal = 1.5; }
          else { foe.marked = 0; foe.markedBy = null; }
        }
      } });
    return 'marked';
  }
  if (balise) {
    const tip = baliseTip(balise);
    spawnArc(f, [origin, tip], { width: 5, life: 0.26 });
    if (segmentHitsFighter(origin[0], origin[1], tip[0], tip[1], foe, 32, [0.08, 0.95])) {
      queueHit(f, foe, { damage, knockback, angle: def.angle ?? 42,
        dir: foe.x >= f.x ? 1 : -1, stun, move: def.name || 'Surcharge',
        elemental: true, moveKind: 'zone' });
    }
    return 'balise';
  }
  const end = [f.x + f.facing * 150, f.y - 52];
  spawnArc(f, [origin, end], { width: 4, life: 0.22 });
  if (segmentHitsFighter(origin[0], origin[1], end[0], end[1], foe, 30)) {
    queueHit(f, foe, { damage: damage * 0.6, knockback: knockback * 0.85,
      angle: def.angle ?? 42, dir: f.facing, stun,
      move: def.name || 'Surcharge', elemental: true, moveKind: 'zone' });
  }
  return 'frontal';
}
const reseauPoints = (f, foe, balise) => balise
  ? [[f.x, f.y - 54], baliseTip(balise), [foe.x, foe.y - 46]]
  : [[f.x, f.y - 54], [foe.x, foe.y - 46]];

function updateObjects(dt) {
  for (const obj of game.objects) {
    obj.age += dt; obj.life -= dt;
    if (obj._retriggerT > 0) obj._retriggerT -= dt;
    if (obj._resetHitsAt != null && obj.age >= obj._resetHitsAt) {
      obj._hitTargets.clear(); obj.hitDone = false; obj.triggered = false;
      obj._resetHitsAt = null;
    }
    if (obj.vx || obj.vy || obj.gravity) {
      obj.vy += obj.gravity * dt;
      obj.x += obj.vx * dt; obj.y += obj.vy * dt;
    }
    if (obj.life <= 0) {
      const owner = game.fighters[obj.owner];
      if (obj.spec.expireBurst && !obj._expired) {
        obj._expired = true; // bulle qui éclate à l'expiration (visuel)
        particles.burst(obj.x, obj.y, obj.color, 20, 300);
        playAt('shield', obj.x);
      }
      if (obj.spec.expireSurface && owner && !obj._expired) {
        obj._expired = true;
        spawnSurface(owner, { x: obj.x, y: obj.y + obj.h / 2, ...obj.spec.expireSurface });
      }
      continue;
    }
    const box = objectBox(obj);
    // Force de zone continue (bulle aspirante, plaque répulsive) :
    // mêmes gardes que les coups (D10), adversaire seul sauf hitOwner.
    if (obj.pullForce || obj.pushForce) {
      const zone = objectTriggerBox(obj);
      for (const target of game.fighters) {
        if (!target || target.dead || !canAffect(target)) continue;
        if (target.playerIndex === obj.owner && !obj.hitOwner) continue;
        if (!overlap(zone, hurtbox(target))) continue;
        const dir = target.x >= obj.x ? 1 : -1;
        if (obj.pullForce) {
          target.vx += -dir * obj.pullForce * dt;
          target.vy -= obj.pullForce * 0.35 * dt;
        }
        if (obj.pushForce) target.vx += dir * obj.pushForce * dt;
      }
    }
    // Attaque du propriétaire (mèche) : mêlée active ou projectile à lui
    // touchant l'objet le déclenche, avant toute destruction adverse.
    if (obj.triggers.includes('ownerAttack')) {
      const owner = game.fighters[obj.owner];
      const melee = owner && !owner.dead ? meleeBoxOf(owner) : null;
      const proj = game.projectiles.find(p => p.owner === obj.owner
        && p.life > 0 && overlap(entityBox(p, true), box));
      if ((melee && overlap(melee, box)) || proj) {
        triggerObject(obj, 'ownerAttack');
        continue;
      }
    }
    // Destruction par coups reçus (PV) : mêlée adverse une fois par
    // activation, projectile adverse consommé. Le propriétaire ne
    // détruit pas son objet sauf ownerCanDestroy.
    if (obj.hp != null) {
      for (const g of game.fighters) {
        if (g.dead || !g.attack || obj._damagedBy.has(g.attack)) continue;
        if (g.playerIndex === obj.owner && !obj.spec.ownerCanDestroy) continue;
        const melee = meleeBoxOf(g);
        if (melee && overlap(melee, box)) {
          obj._damagedBy.add(g.attack);
          damageObject(obj, g.attack.def.damage ?? 5, g);
          if (obj.life <= 0) break;
        }
      }
      if (obj.life > 0) {
        for (const p of game.projectiles) {
          if (p.owner === obj.owner || p.life <= 0) continue;
          if (!overlap(entityBox(p, true), box)) continue;
          p.life = 0;
          for (const e of pendingHits) if (e.source === p) e.cancelled = true;
          damageObject(obj, p.def?.damage ?? 5, p);
          break;
        }
      }
      if (obj.life <= 0) continue;
    }
    if (obj.fuse != null && obj.triggers.includes('fuse')) {
      obj.fuse -= dt;
      if (obj.fuse <= 0) { triggerObject(obj, 'fuse'); continue; }
    }
    if (obj.triggers.includes('contact') && obj.age >= obj.armDelay
        && obj._retriggerT <= 0) {
      const zone = objectTriggerBox(obj);
      for (const target of game.fighters) {
        if (!target || target.dead || target.invuln > 0) continue;
        if (target.playerIndex === obj.owner && !obj.hitOwner) continue;
        // Traînée de braises : pas de double touche sur la cible que le
        // balayage vient de lancer (elle est en hitstun pendant la traînée).
        if (obj.spec.noHitstunContact && target.hitstun > 0) continue;
        if (obj._hitTargets.has(target.playerIndex)) continue;
        if (overlap(zone, hurtbox(target))) {
          triggerObject(obj, 'contact');
          break;
        }
      }
    }
  }
  // Expiration/destruction d'un support temporaire : le combattant
  // debout dessus perd son sol tout de suite (coyote conservé), au
  // lieu d'un pas de course fantôme sur une plateforme disparue.
  for (const o of game.objects) {
    if (!o.platform || o.life > 0) continue;
    const top = o.y - o.h / 2;
    for (const g of game.fighters) {
      if (g.dead || !g.onGround) continue;
      if (Math.abs(g.y - top) < 2 && g.x >= o.x - o.w / 2 - 8
          && g.x <= o.x + o.w / 2 + 8) {
        // Sauf si un autre support réel est exactement au même niveau.
        const other = allPlatforms().some(p => p.src !== o
          && Math.abs(g.y - p.y) < 2 && g.x >= p.x - 8 && g.x <= p.x + p.w + 8);
        if (!other) { g.onGround = false; g.coyote = Math.max(g.coyote, 0.1); }
      }
    }
  }
  game.objects = game.objects.filter(o => o.life > 0);
}
// --- Surfaces de friction ---
const SURFACE_PRESETS = {
  eau: {
    owner: { frictionMul: 1.4, accelMul: 1.6, capMul: 1.18 },
    foe: { frictionMul: 0.35, accelMul: 0.7, capMul: 1 },
  },
  glace: {
    owner: { frictionMul: 0.6, accelMul: 0.9, capMul: 1.05 },
    foe: { frictionMul: 0.18, accelMul: 0.45, capMul: 0.85 },
  },
  boue: {
    owner: { frictionMul: 1.2, accelMul: 0.85, capMul: 0.9 },
    foe: { frictionMul: 2.0, accelMul: 0.5, capMul: 0.55 },
  },
};
// Tics de dégâts des surfaces posées au sol, par type puis par élément.
// damage par tic, interval entre tics, grace avant le premier, cap =
// plafond total par surface et par cible (bouclier absorbé compris).
const SURFACE_TICKS = {
  glace: { damage: 1.1, interval: 0.5, grace: 0.35, cap: 8,
    freezeGauge: 5, slow: { factor: 0.8, duration: 0.55 } },
  eau: { damage: 0.8, interval: 0.5, grace: 0.35, cap: 6, wet: 0.8 },
  boue: { damage: 1.0, interval: 0.5, grace: 0.35, cap: 7,
    slow: { factor: 0.65, duration: 0.55 } },
  feu: { damage: 1.3, interval: 0.5, grace: 0.35, cap: 9,
    burn: { dps: 1.5, duration: 0.7 } },
  foudre: { damage: 1.0, interval: 0.5, grace: 0.35, cap: 7, mark: 1.2 },
  air: { damage: 0.7, interval: 0.5, grace: 0.35, cap: 5 },
  terre: { damage: 1.0, interval: 0.5, grace: 0.35, cap: 7,
    slow: { factor: 0.7, duration: 0.55 } },
};
function surfaceTickProfile(type, element, spec = {}) {
  if (spec.tick === false) return null;
  const key = Object.keys(SURFACE_TICKS).find((k) => type === k
    || type.startsWith(k + '-')) || element;
  const base = SURFACE_TICKS[key];
  if (!base && !spec.tick) return null;
  return { ...(base || { damage: 1, interval: 0.5, grace: 0.35, cap: 6 }),
    ...(spec.tick || {}) };
}
function spawnSurface(owner, spec = {}) {
  const f = typeof owner === 'number' ? game.fighters[owner] : owner;
  if (!f) return null;
  const type = spec.type || 'eau';
  const family = surfaceFamily(type);
  // Plafond propriétaire cohérent par famille : glace / glace-bref /
  // glace-patin / glace-ult partagent 10 (traînées segmentées), les
  // autres familles 4. Avant, poser une plaque (défaut 4) amputait
  // la traînée du patin (10) et l'ult (8) réduisait l'ensemble.
  // Le plafond par type reste propre à chaque surface.
  if (!enforceCap(game.surfaces, f.playerIndex, type,
      spec.maxPerType ?? 2,
      spec.maxPerOwner ?? (family === 'glace' ? 10 : 4),
      spec.capMode || 'replace')) return null;
  const surf = {
    id: ++_objectSeq, type, family, owner: f.playerIndex,
    element: spec.element || f.element,
    color: spec.color || f.color, color2: spec.color2 || f.color2,
    glow: spec.glow || f.glow, spec,
    x: spec.x ?? (f.x + f.facing * (spec.offsetX || 0)),
    y: spec.y ?? f.y, w: spec.w ?? 240,
    age: 0, life: spec.duration ?? 4, duration: spec.duration ?? 4,
    ownerEffect: spec.ownerEffect, foeEffect: spec.foeEffect,
    applyWet: !!spec.applyWet, applyWetTo: spec.applyWetTo || 'foe',
    tick: surfaceTickProfile(type, spec.element || f.element, spec),
    _tickDealt: [0, 0],
  };
  game.surfaces.push(surf);
  particles.burst(surf.x, surf.y - 4, surf.color, 12, 180);
  return surf;
}
const NEUTRAL_SURFACE = { frictionMul: 1, accelMul: 1, capMul: 1, surface: null };
function surfaceEffectFor(f) {
  if (!f.onGround || !game.surfaces?.length) return NEUTRAL_SURFACE;
  // La plus récente gagne (dernière du registre).
  for (let i = game.surfaces.length - 1; i >= 0; i--) {
    const s = game.surfaces[i];
    if (s.life <= 0) continue;
    if (Math.abs(f.x - s.x) > s.w / 2 || Math.abs(f.y - s.y) >= 8) continue;
    const preset = SURFACE_PRESETS[s.type] || {};
    const mine = s.owner === f.playerIndex;
    const base = (mine ? preset.owner : preset.foe) || {};
    const over = (mine ? s.ownerEffect : s.foeEffect) || {};
    return { ...NEUTRAL_SURFACE, ...base, ...over, surface: s };
  }
  return NEUTRAL_SURFACE;
}
function applySurfaceTick(s, f) {
  const tick = s.tick;
  // Plafond partagé par famille + propriétaire : les segments d'une
  // traînée (patin, ult) ne cumulent pas chacun leur cap de 8 %.
  const dealt = Math.max(s._tickDealt[f.playerIndex] || 0,
    f._surfCapDealt || 0);
  const damage = Math.min(tick.damage, Math.max(0, tick.cap - dealt));
  if (damage <= 0) return;
  s._tickDealt[f.playerIndex] = dealt + damage;
  f._surfCapDealt = dealt + damage;
  const owner = game.fighters[s.owner];
  // Bouclier levé : le tic est absorbé en PV de bouclier (même taux
  // que les coups), aucun statut, le plafond de la surface compte.
  if (shieldUp(f)) {
    f.shieldHp -= damage * 1.4;
    f.shieldRegenDelay = Math.max(f.shieldRegenDelay, 1);
    if (f.shieldHp <= 0) {
      f.shieldHp = 0; f.shielding = false; f.stun = Math.max(f.stun, 2.2);
      playAt('heavy', f);
    } else playAt('shield', f);
    particles.spawn(f.x, f.y - 8, { count: 6, color: '#7dd3fc',
      shape: 'spark', angle: -Math.PI / 2, spread: 1.1, speed: 220,
      life: 0.25, size: 3 });
    return;
  }
  f.percent += damage;
  f.stats.taken += damage;
  if (owner && owner !== f) {
    owner.stats.dealt += damage;
    if (owner.ulting <= 0) {
      owner.ultGauge = clamp(owner.ultGauge + damage * 0.9, 0, ULT_MAX);
    }
    if (game.mode !== 'training') {
      journal.recordHit({ attacker: s.owner, damage,
        move: 'Surface ' + s.type });
    }
  }
  if (f.ulting <= 0) f.ultGauge = clamp(f.ultGauge + damage * 0.55, 0, ULT_MAX);
  // Statut de l'élément, rafraîchi à chaque tic sans écraser un statut
  // plus fort déjà en place.
  if (tick.slow && (f.slow <= 0 || tick.slow.factor <= f.slowFactor)) {
    f.slow = Math.max(f.slow, tick.slow.duration);
    f.slowFactor = tick.slow.factor;
  }
  if (tick.wet) {
    f.wet = Math.max(f.wet || 0, tick.wet);
    f.wetTotal = Math.max(f.wetTotal || 0, tick.wet);
    f.wetBy = s.owner;
  }
  if (tick.mark) {
    f.marked = Math.max(f.marked || 0, tick.mark);
    f.markedTotal = Math.max(f.markedTotal || 0, tick.mark);
    f.markedBy = s.owner;
  }
  if (tick.burn && f.burn <= tick.burn.duration) {
    f.burn = tick.burn.duration;
    f.burnDps = Math.max(f.burnDps || 0, tick.burn.dps);
  }
  if (tick.freezeGauge && f.freezeImmune <= 0 && f.frozen <= 0) {
    f.freezeGauge = Math.min(100, (f.freezeGauge || 0) + tick.freezeGauge);
    f.freezeGaugeDelay = 2;
    if (f.freezeGauge >= 100) {
      f.freezeGauge = 0; f.frozen = 0.75; f.freezeImmune = 3.5;
      playAt('freeze', f);
      particles.burst(f.x, f.y - 52, '#bae6fd', 24, 300);
    }
  }
  f.hitFlash = Math.max(f.hitFlash, JUICE.flashFramesLight * STEP);
  particles.spawn(f.x, f.y - 6, { count: 7, color: s.color,
    color2: s.color2, shape: 'spark', angle: -Math.PI / 2, spread: 0.9,
    speed: 200, life: 0.3, size: 3.4 });
  juice.spawnPop(f.x, f.y - 104, s.element, damage, f.playerIndex);
  playAt('hit', f);
  updateHud();
}
function updateSurfaces(dt) {
  for (const s of game.surfaces) {
    s.age += dt; s.life -= dt;
    if (s.life > 0 && s.applyWet) {
      for (const f of game.fighters) {
        if (f.dead || !f.onGround || !canAffect(f)) continue;
        const mine = s.owner === f.playerIndex;
        if (s.applyWetTo === 'foe' && mine) continue;
        if (s.applyWetTo === 'owner' && !mine) continue;
        if (Math.abs(f.x - s.x) <= s.w / 2 && Math.abs(f.y - s.y) < 8) {
          f.wet = Math.max(f.wet || 0, 0.4);
          f.wetBy = s.owner; f.wetTotal = Math.max(f.wetTotal || 0, 0.4);
        }
      }
    }
  }
  game.surfaces = game.surfaces.filter(s => s.life > 0);
  // Tics de dégâts : la surface qui gouverne la friction
  // (surfaceEffectFor, la plus récente sous les pieds) est aussi
  // celle qui ticque — sélection alignée. Une surface propre plus
  // récente couvre donc les tics adverses dessous, et inversement.
  // Grâce et plafond partagés par famille + propriétaire : passer
  // d'un segment de traînée au suivant ne réarme ni l'une ni
  // l'autre. Propriétaire immunisé, invulnérabilité et i-frames
  // d'esquive mettent le compteur en pause.
  for (const f of game.fighters) {
    // Le plafond partagé survit tant qu'une surface de la famille
    // du même propriétaire existe ; il repart à zéro avec elle.
    if (f._surfCapKey && !game.surfaces.some(s =>
        `${s.owner}:${surfaceFamily(s.type)}` === f._surfCapKey)) {
      f._surfCapKey = null; f._surfCapDealt = 0;
    }
    let surf = null;
    if (!f.dead && f.onGround) {
      const effSurf = surfaceEffectFor(f).surface;
      if (effSurf && effSurf.tick && effSurf.owner !== f.playerIndex) {
        surf = effSurf;
      }
    }
    if (!surf) { f._surfTickKey = null; f._surfTickT = 0; continue; }
    const key = `${surf.owner}:${surfaceFamily(surf.type)}`;
    if (f._surfCapKey !== key) { f._surfCapKey = key; f._surfCapDealt = 0; }
    if (f._surfTickKey !== key) {
      f._surfTickKey = key;
      f._surfTickT = surf.tick.grace;
    }
    if (f.invuln > 0 || dodgeIframe(f)) continue; // compteur en pause
    f._surfTickT -= dt;
    if (f._surfTickT <= 0) {
      f._surfTickT += surf.tick.interval;
      applySurfaceTick(surf, f);
    }
  }
}
// Spawn déclaratif depuis une définition de coup (spécial ou légère).
function spawnFromDef(f, def) {
  if (def.spawnObject) spawnObject(f, resolveOffsets(f, def.spawnObject));
  if (def.spawnSurface) {
    spawnSurface(f, { x: f.x + f.facing * (def.spawnSurface.offsetX || 0),
      y: f.y, ...def.spawnSurface });
  }
}
// --- Grappin pendulaire ---
function startGrapple(f, x, y, opts = {}) {
  const cx = f.x, cy = f.y - 46;
  const dist = Math.hypot(x - cx, y - cy);
  const length = clamp(opts.length ?? dist, 70, opts.range ?? 420);
  f.grapple = {
    x, y, length, t: 0, maxTime: opts.maxTime ?? 1.6,
    targetFoe: !!opts.targetFoe, pumpAccel: opts.pumpAccel ?? 900,
    releaseBoost: opts.releaseBoost || 0,
    reelSpeed: opts.reelSpeed || 0, minLength: opts.minLength || 90,
  };
  f.onGround = false;
  f.jumpBuffer = 0; // le haut qui a visé ne relâche pas la corde
  playAt('swing', f);
  return f.grapple;
}
function releaseGrapple(f, opts = {}) {
  if (!f.grapple) return false;
  const boost = opts.boost ? (f.grapple.releaseBoost || 0) : 0;
  f.grapple = null;
  if (boost) f.vy -= boost; // momentum tangentiel conservé tel quel
  return true;
}
// Contrainte de corde après intégration : projection sur le cercle,
// retrait de la seule composante radiale sortante de la vitesse.
function applyGrappleConstraint(f) {
  const g = f.grapple;
  if (!g) return;
  if (g.targetFoe) {
    const foe = game.fighters[1 - f.playerIndex];
    if (!foe || foe.dead) { releaseGrapple(f); return; }
    g.x = foe.x; g.y = foe.y - 70;
  }
  const cx = f.x, cy = f.y - 46;
  const dx = cx - g.x, dy = cy - g.y;
  const dist = Math.hypot(dx, dy);
  if (dist === 0) return;
  // Corde tendue (treuil) : projection systématique sur le cercle,
  // sinon le momentum initial rentre dans le cercle et le balancement
  // meurt en chute libre. Exception : au sol sous l'ancre, la corde
  // se détend pour laisser l'atterrissage relâcher le grappin.
  if (dist < g.length && f.onGround && f.vy >= 0) return;
  const ux = dx / dist, uy = dy / dist;
  f.x = g.x + ux * g.length;
  f.y = g.y + uy * g.length + 46;
  const radial = f.vx * ux + f.vy * uy;
  f.vx -= radial * ux; f.vy -= radial * uy; // tangentiel seul conservé
  if (f.vy < 0 || f.y < (g.y + 46)) f.onGround = false;
}
// Recherche d'ancre pour kind: 'grapple' : adversaire dans le trajet
// d'abord (si foeMode), sinon bord de plateforme le plus proche dans
// le cône de visée. Renvoie true si accroché / projeté.
function spawnGrapple(f, def) {
  const range = def.range ?? 340;
  let ax = f._axisX || 0, ay = f._axisY || 0;
  // Spécial haut/bas sans axe horizontal franc : diagonale avant, la
  // direction utile d'un lasso de récupération.
  if (Math.hypot(ax, ay) < 0.3 || (Math.abs(ay) > 0.5 && Math.abs(ax) < 0.4)) {
    // Lasso en spécial neutre (def.aimForward) : visée horizontale
    // avant à axe neutre (capture), diagonale seulement si l'axe
    // vertical est franc. Spécial haut historique : diagonale avant.
    if (def.aimForward && Math.abs(ay) <= 0.5) { ax = f.facing; ay = -0.12; }
    else { ax = f.facing * 0.7; ay = ay > 0.5 ? 0.7 : -0.7; }
  }
  const len = Math.hypot(ax, ay) || 1;
  ax /= len; ay /= len;
  const cx = f.x, cy = f.y - 46;
  const foe = game.fighters[1 - f.playerIndex];
  if (foe && !foe.dead && def.foeMode !== 'none') {
    const fx = foe.x - cx, fy = (foe.y - 46) - cy;
    const along = fx * ax + fy * ay;
    const perp = Math.abs(fx * -ay + fy * ax);
    if (along > 30 && along <= range && perp < 52 && foe.invuln <= 0
        && !dodgeIframe(foe)) {
      if (def.foeMode === 'pullFoe') {
        // Lasso de courant (capture) : l'adversaire est attiré vers
        // le lanceur par un pull dominant ; bouclier = applyHit
        // bloque et rien ne s'accroche. Le lanceur ne bouge pas.
        const fh = def.foeHit || {};
        particles.burst(foe.x, foe.y - 46, f.color, 14, 280);
        queueHit(f, foe, { damage: fh.damage ?? def.damage ?? 0,
          knockback: fh.knockback ?? 200, angle: fh.angle ?? 20,
          dir: f.facing, push: fh.push, pull: fh.pull,
          pullDecay: fh.pullDecay, burn: fh.burn, slow: fh.slow,
          stun: fh.stun, freezeGauge: fh.freezeGauge,
          ...hitStatusFields(fh), move: def.name || 'Lasso',
          elemental: true, moveKind: 'grapple' });
        return true;
      }
      if (def.foeMode === 'pullSelf') {
        const d = Math.hypot(fx, fy) || 1;
        const sp = def.pullSpeed ?? 720;
        f.vx = fx / d * sp; f.vy = fy / d * sp;
        f.onGround = false; f.fastFalling = false;
        particles.burst(foe.x, foe.y - 46, f.color, 14, 280);
        return true;
      }
      startGrapple(f, foe.x, foe.y - 70,
        { range, maxTime: def.maxTime, targetFoe: true,
          pumpAccel: def.pumpAccel, releaseBoost: def.releaseBoost,
          reelSpeed: def.reelSpeed, minLength: def.minLength });
      return true;
    }
  }
  let best = null, bestDist = Infinity;
  for (const p of allPlatforms()) {
    for (const ex of [p.x, p.x + p.w]) {
      const dx = ex - cx, dy = p.y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist < 70 || dist > range) continue;
      if ((dx * ax + dy * ay) / (dist || 1) < 0.35) continue; // cône
      if (dist < bestDist) { bestDist = dist; best = { x: ex, y: p.y }; }
    }
  }
  if (!best) return false; // whiff : rien, recharge consommée
  startGrapple(f, best.x, best.y,
    { range, maxTime: def.maxTime, pumpAccel: def.pumpAccel,
      releaseBoost: def.releaseBoost,
      reelSpeed: def.reelSpeed, minLength: def.minLength });
  return true;
}
// --- Double impulsion ---
function manageDoubleDash(f, at, inp, dt) {
  const dd = at.doubleDash, def = at.def;
  const startup = def.startup ?? 0.1;
  const dur1 = def.duration ?? 0.2;
  const speed1 = def.speed ?? 760;
  if (dd.phase === 1) {
    at.dashActive = at.t >= startup && at.t <= startup + dur1
      && Math.hypot(f.x - at.dashStartX, f.y - at.dashStartY) < (def.distance ?? 9999);
    if (at.dashActive) { f.vx = dd.dirX * speed1;
      // Répétition sans ressource (voir AIR) : la chute continue,
      // l'impulsion horizontale ne suspend plus vy.
      if (dd.dirY !== 0 || at.airMoveBoost !== false) f.vy = dd.dirY * speed1;
      f.fastFalling = false; }
    else if (at.t > startup) {
      dd.phase = 'window'; dd.windowStart = at.t;
      dd.neutralSeen = Math.hypot(inp.axisX, inp.axisY) < 0.3;
      at.dashHit = false;
      f.vx *= 0.35; if (at.airMoveBoost !== false && f.vy > 60) f.vy = 60; // suspension brève, ressource requise en l'air
    }
  } else if (dd.phase === 'window') {
    at.dashActive = false;
    const mag = Math.hypot(inp.axisX, inp.axisY);
    if (mag < 0.3) dd.neutralSeen = true;
    const qx = inp.axisX > 0.35 ? 1 : inp.axisX < -0.35 ? -1 : 0;
    const qy = inp.axisY > 0.35 ? 1 : inp.axisY < -0.35 ? -1 : 0;
    const pressedDir = inp.pressed.left || inp.pressed.right
      || inp.pressed.up || inp.pressed.down;
    const newDir = (qx !== 0 || qy !== 0)
      && (qx !== Math.sign(dd.dirX) || qy !== Math.sign(dd.dirY));
    if (mag > 0.55 && (qx || qy) && (pressedDir || dd.neutralSeen || newDir)) {
      // Sans ressource de mouvement aérien, la deuxième impulsion
      // ne monte plus : diagonale ascendante -> horizontale pleine,
      // haut pur -> horizontale dans le facing (voir AIR, anti-chaîne).
      let ex = qx, ey = qy;
      if (ey < 0 && at.airMoveBoost === false) { ey = 0; if (!ex) ex = f.facing; }
      const l = Math.hypot(ex, ey) || 1;
      dd.phase = 2; dd.phaseStart = at.t;
      dd.dirX = ex / l; dd.dirY = ey / l;
      at.hitDone = false; // hitDone séparé par impulsion
      at._clashed?.clear();
      at.dashHit = true; at.dashStopped = false;
      at.dashStartX = f.x; at.dashStartY = f.y;
      if (qx) f.facing = qx;
      const sp = def.secondSpeed ?? speed1;
      f.vx = dd.dirX * sp;
      if (dd.dirY !== 0 || at.airMoveBoost !== false) f.vy = dd.dirY * sp;
      f.fastFalling = false;
      at.totalOverride = at.t + (def.secondDuration ?? dur1) + (def.recovery ?? 0.3);
      particles.burst(f.x, f.y - 46, f.color, 16, 300);
      playAt('swingHeavy', f);
      relayLine(f, 'special'); // 2e impulsion = attaque électrique
    } else if (at.t - dd.windowStart >= dd.window) {
      dd.phase = 'done';
      at.totalOverride = at.t + (def.recovery ?? 0.3);
    }
  } else if (dd.phase === 2) {
    const dur2 = def.secondDuration ?? dur1;
    const dist2 = def.secondDistance ?? def.distance ?? 9999;
    at.dashActive = at.t - dd.phaseStart <= dur2
      && Math.hypot(f.x - at.dashStartX, f.y - at.dashStartY) < dist2;
    if (at.dashActive) {
      const sp = def.secondSpeed ?? speed1;
      f.vx = dd.dirX * sp;
      if (dd.dirY !== 0 || at.airMoveBoost !== false) f.vy = dd.dirY * sp;
      f.fastFalling = false;
    } else if (dd.phase === 2) {
      dd.phase = 'done'; at.dashHit = false;
      at.totalOverride = Math.min(at.totalOverride ?? Infinity,
        at.t + (def.recovery ?? 0.3));
    }
  }
  void dt;
}
// --- Déviation de projectiles ---
function deflectActive(f) {
  const at = f.attack;
  if (!at || at.charging || f.dead) return null;
  const def = at.def;
  const cfg = def.deflect || (def.kind === 'deflect' ? {} : null);
  if (!cfg) return null;
  const startup = def.startup ?? 0.1;
  const window = cfg.window ?? def.active ?? def.duration ?? 0.18;
  if (at.t < startup || at.t > startup + window) return null;
  return cfg;
}
function resolveDeflect() {
  for (const f of game.fighters) {
    const cfg = deflectActive(f);
    if (!cfg) continue;
    if (f.invuln > 0 || dodgeIframe(f)) continue; // jamais en i-frames
    const foe = game.fighters[1 - f.playerIndex];
    const hb = hurtbox(f), r = cfg.radius ?? 38;
    const zone = { x: hb.x - r, y: hb.y - r, w: hb.w + r * 2, h: hb.h + r * 2 };
    for (const p of game.projectiles) {
      if (p.owner === f.playerIndex || p.life <= 0) continue;
      if (p.ult || clashPowerOf(p, true) >= 3) continue; // transcendant
      const shooter = game.fighters[p.owner];
      if (shooter && (shooter.invuln > 0 || dodgeIframe(shooter))) continue;
      if (!overlap(zone, p._swept || entityBox(p, true))) continue;
      for (const e of pendingHits) if (e.source === p) e.cancelled = true;
      particles.burst(p.x, p.y, f.color, 18, 340);
      playAt('shield', p.x);
      if ((cfg.mode || 'reflect') === 'destroy') { p.life = 0; continue; }
      const speed = Math.hypot(p.vx, p.vy) * (cfg.speedMul ?? 1.05);
      const dir = foe && foe.x !== f.x ? Math.sign(foe.x - f.x) : f.facing;
      p.owner = f.playerIndex; p.element = f.element;
      p.color = f.color; p.color2 = f.color2; p.glow = f.glow;
      p.vx = dir * Math.max(320, speed);
      p.vy = -Math.abs(p.vy) * 0.25;
      p.hitDone = false; p.deflected = true;
      p.clashPower = Math.max(1, Math.min(2, clashPowerOf(p, true)));
    }
    game.projectiles = game.projectiles.filter(p => p.life > 0);
    // Repousse d'un attaquant au contact, une fois par activation.
    if (foe && !foe.dead && !f.attack._deflectPushed
        && (cfg.pushKnockback || cfg.pushDamage)
        && foe.invuln <= 0 && !dodgeIframe(foe)
        && foe.attack?.kind !== 'ult') {
      const foeBox = meleeBoxOf(foe);
      if (foeBox && overlap(zone, foeBox)) {
        f.attack._deflectPushed = true;
        queueHit(f, foe, {
          damage: cfg.pushDamage ?? 0,
          knockback: cfg.pushKnockback ?? 260,
          angle: cfg.pushAngle ?? 35,
          dir: foe.x >= f.x ? 1 : -1,
          push: cfg.push, pull: cfg.pull, pullDecay: cfg.pullDecay,
          burn: cfg.burn, slow: cfg.slow, stun: cfg.stun,
          freezeGauge: cfg.freezeGauge, ...hitStatusFields(cfg),
          move: f.attack.def.name || 'Déviation',
          elemental: true, moveKind: 'deflect',
        }, {});
      }
    }
  }
}

function clearAttack(f) {
  if (f.attack?.grabbedFoe) { f.attack.grabbedFoe.grabbedBy = null; f.attack.grabbedFoe = null; }
  f.attack = null; f.attackAnim = null; f.hitbox = null;
  f.attackProgress = 0; f.attackPhase = null; f.charge = 0; f.chargeState = null; f.attackTiming = null;
}
function setAttackTiming(f, def, totalOverride) {
  const startup = def.startup ?? 0.1, active = def.active ?? def.duration ?? 0.12;
  const total = totalOverride ?? (startup + active + (def.recovery ?? 0.25));
  f.attackTiming = { startup, active, total };
}
// Résolution simultanée (D4) : pendant un pas de simulation, tous les coups
// sont collectés puis résolus après la mise à jour des deux combattants et
// des entités, sur l'état commun. Aucun avantage d'ordre J1/J2.
let collectingHits = false;
const pendingHits = [];
function queueHit(attacker, target, hit, opts = {}) {
  const entry = { attacker, target, hit, ...opts, result: null, cancelled: false };
  if (collectingHits) { pendingHits.push(entry); return entry; }
  entry.result = opts.kind === 'grab' ? resolveGrab(entry) : applyHit(attacker, target, hit);
  opts.onResult?.(entry.result, entry);
  return entry;
}

// Contre/garde actif (refonte 2026-12-27, primitive 15a) : fenêtre
// startup..startup+duration d'un spécial kind 'counter', hors charge.
function counterActive(f) {
  const at = f?.attack;
  if (!at || at.charging || f.dead || at.def?.kind !== 'counter') return null;
  const startup = at.def.startup ?? 0.1;
  const dur = at.def.duration ?? at.def.active ?? 0.25;
  if (at.t < startup || at.t > startup + dur || at._counterUsed) return null;
  return at;
}
// Riposte de contre/garde : posture consommée AVANT la riposte (pas de
// chaîne infinie), facing vers l'attaquant, lunge propre optionnel.
function counterRiposte(target, attacker, at) {
  const def = at.def, cfg = def.counter || {};
  at._counterUsed = true;
  const dir = attacker.x >= target.x ? 1 : -1;
  target.facing = dir;
  clearAttack(target);
  if (cfg.lunge) target.vx = dir * cfg.lunge;
  particles.burst(target.x + dir * 30, target.y - 52, target.color, 26, 420);
  playAt('explosion', target.x);
  addTrauma(0.375);
  applyHit(target, attacker, { damage: def.damage ?? 10,
    knockback: def.knockback ?? 440, angle: def.angle ?? 42, dir,
    burn: def.burn, slow: def.slow, stun: def.stun, push: def.push,
    pull: def.pull, pullDecay: def.pullDecay,
    freezeGauge: def.freezeGauge, ...hitStatusFields(def),
    move: def.name || 'Contre', elemental: true, moveKind: 'counter',
    counterRiposte: true });
}

// Retourne un code : 'hit' | 'shield' | 'armor' | 'dodged' | 'invuln' |
// 'dead' | 'countered'.
function applyHit(attacker, target, hit) {
  // hit : {damage, knockback, angle, dir, burn, slow, stun, freeze, pushOnly,
  //        push, freezeGauge, move, ult, ultUid, elemental, ignoreArmor}
  if (target.dead) return 'dead';
  if (target.invuln > 0) return 'invuln';
  if (dodgeIframe(target)) return 'dodged'; // frames invulnérables absolues
  // Contre-ignition (Feu) : annule et riposte un coup adverse proche.
  // Grab (ignoreArmor), ultime et riposte de contre ne sont pas
  // contrables ; un attaquant hors de portée (projectile lointain)
  // touche normalement. Le mode 'armor' (Terre) passe par l'armure.
  if (!hit.counterRiposte && !hit.ult && !hit.ignoreArmor
      && hit.damage > 0 && attacker !== target) {
    const cat = counterActive(target);
    if (cat && cat.def.counter?.mode !== 'armor') {
      const radius = cat.def.counter?.radius ?? 170;
      const dist = Math.hypot(attacker.x - target.x,
        (attacker.y - 46) - (target.y - 46));
      if (dist <= radius) {
        counterRiposte(target, attacker, cat);
        return 'countered';
      }
    }
  }
  const el = ELEMENTS[target.element];
  if (target.shielding && target.shieldHp > 0 && target.onGround) {
    target.shieldHp -= hit.damage * 1.4; // proportionnel, aucun plat (D12)
    target.shieldStun = 0.12 + hit.damage * 0.008;
    target.shieldRegenDelay = 1;
    target.vx += (hit.dir || attacker.facing) * (120 + hit.knockback * 0.25) * KNOCKBACK_MUL;
    playAt('shield', target);
    game.hitstop = Math.max(game.hitstop, (hit.damage >= 10 ? 2 : 1) * STEP); // secondes, pas frames rAF
    addTrauma(traumaForDamage(hit.damage) * 0.45);
    { const c = contactPoint(attacker, target, hit.dir || attacker.facing);
      juice.spawnImpact(c.x, c.y, attacker.element, hit.damage * 0.6,
        (hit.dir || attacker.facing) > 0 ? 0 : Math.PI); }
    particles.spawn(target.x, target.y - 52, {
      count: 10, color: '#7dd3fc', color2: '#ffffff', shape: 'spark',
      angle: (hit.dir || attacker.facing) > 0 ? 0 : Math.PI, spread: 1.1,
      speed: 330 + hit.damage * 16, life: 0.28, size: 3.2,
    });
    if (target.shieldHp <= 0) {
      target.shieldHp = 0; target.shielding = false; target.stun = 2.2;
      playAt('heavy', target);
    }
    return 'shield';
  }
  // Plafond d'ultime : 40 % max par activation et par cible (32 avant
  // le playtest frère 2026-12-27),
  // quel que soit le nombre de tics/impacts (audit : foudre 54 % quasi
  // garanti contre eau 18 % unique). Éjection et statuts restent appliqués
  // au-delà ; un coup bloqué au bouclier ne consomme pas le plafond.
  if (hit.ult && hit.ultUid != null) {
    if (target._ultCapId !== hit.ultUid) { target._ultCapId = hit.ultUid; target._ultCapTotal = 0; }
    const remaining = Math.max(0, ULT_DAMAGE_CAP - target._ultCapTotal);
    if (hit.damage > remaining) hit.damage = remaining;
    target._ultCapTotal += hit.damage;
  }
  // Armure explicite (D1) : champ def.armor = seuil de dégâts. Un coup
  // <= seuil pendant startup/active inflige ses dégâts sans interrompre,
  // sans éjection ni statut. Le grab l'ignore (saisie + ignoreArmor).
  // Attribuée à Terre (forward/bas/saisie/séisme, seuil 6 ; tremplin 5).
  const at = target.attack;
  // Charge (branche G) : l'armure de la définition chargée gouverne
  // pendant la charge — def.armor pour une attaque directionnelle
  // armurée (Terre), variante neutre dès le seuil atteint (Mur de roc).
  const armorThreshold = at?.variantReady && at.variantDef?.armor
    ? at.variantDef.armor : at?.def?.armor;
  if (!hit.ignoreArmor && armorThreshold && hit.damage <= armorThreshold
      && at.t <= (at.def.startup ?? 0.1) + (at.def.active ?? at.def.duration ?? 0.12)) {
    target.percent += hit.damage; target.stats.taken += hit.damage;
    if (attacker !== target) {
      attacker.stats.dealt += hit.damage;
      if (attacker.ulting <= 0) attacker.ultGauge = clamp(attacker.ultGauge + hit.damage * 0.9, 0, ULT_MAX);
      if (game.mode !== 'training') journal.recordHit({ attacker: attacker.playerIndex, damage: hit.damage, move: hit.move || 'coup' });
      if (hit.ult && attacker._ultJournal) attacker._ultJournal.hit = true;
    }
    if (target.ulting <= 0) target.ultGauge = clamp(target.ultGauge + hit.damage * 0.55, 0, ULT_MAX);
    particles.burst(target.x, target.y - 52, '#e2e8f0', 8, 240);
    target.hitFlash = JUICE.flashFramesLight * STEP;
    juice.spawnPop(target.x, target.y - 104, attacker.element, hit.damage,
      target.playerIndex);
    playAt('shield', target); updateHud(); // armure : même retour que le bouclier
    // Garde de schiste (Terre) : coup encaissé sous le seuil = la
    // posture se referme en riposte si l'attaquant est à portée.
    const gat = counterActive(target);
    if (gat && gat.def.counter?.mode === 'armor' && attacker !== target
        && !hit.counterRiposte) {
      const radius = gat.def.counter?.radius ?? 160;
      const dist = Math.hypot(attacker.x - target.x,
        (attacker.y - 46) - (target.y - 46));
      if (dist <= radius) counterRiposte(target, attacker, gat);
      else { gat._counterUsed = true; clearAttack(target); }
    }
    return 'armor';
  }
  // Interaction de statut (étape 3, symétrique) : coup touché — donc
  // jamais bouclier/armure/esquive/i-frames, déjà sortis plus haut —
  // sur un statut de l'élément apparié : statut retiré, pose du statut
  // du coup supprimée en échange, phénomène neutre au contact.
  // Ultimes et coups du phénomène lui-même exemptés, cooldown de paire.
  if (settings.interactions && !hit.ult && !hit.interaction
      && attacker !== target && attacker.element) {
    const fx = resolveStatusInteraction({
      attackerElement: attacker.element,
      statuses: {
        burn: target.burn > 0, wet: target.wet > 0,
        marked: target.marked > 0,
        chill: target.slow > 0 || (target.freezeGauge || 0) >= 20,
      },
      enabled: true,
    });
    if (fx && interactionReady(fx)) {
      armInteractionCooldown(fx);
      cleanseStatus(target, fx.removeStatus);
      suppressHitStatus(hit, fx.suppressStatus);
      spawnInteractionPhenomenon(fx, target.x, target.y - 46, target.y);
    }
  }
  clearSpawn(target); // touché pendant l'apparition : corps plein aussitôt
  target.percent += hit.damage;
  target.stats.taken += hit.damage;
  if (attacker !== target) {
    attacker.stats.dealt += hit.damage;
    if (attacker.ulting <= 0) attacker.ultGauge = clamp(attacker.ultGauge + hit.damage * 0.9, 0, ULT_MAX);
    if (game.mode !== 'training') {
      journal.recordHit({ attacker: attacker.playerIndex, damage: hit.damage, move: hit.move || 'coup' });
    }
    if (hit.ult && attacker._ultJournal) attacker._ultJournal.hit = true;
  }
  // D1 : un coup reçu non bloqué annule l'attaque en cours (startup non
  // spawnée comprise ; une entité déjà spawnée persiste). Un coup reçu
  // pendant un attrapage libère le saisi.
  if (target.attack) clearAttack(target);
  // Coup non bloqué : décroche du bord et annule l'esquive en cours
  // (sinon le profil de vitesse écraserait l'éjection au pas suivant).
  if (target.ledge) detachLedge(target, LEDGE.hitLock);
  target.dodgeTime = 0;
  if (target.grabbedBy !== null && attacker.playerIndex !== target.grabbedBy) {
    target.grabbedBy = null;
  }
  if (target.ulting <= 0) target.ultGauge = clamp(target.ultGauge + hit.damage * 0.55, 0, ULT_MAX);
  const base = hit.knockback * 0.75;
  const growth = Math.min(hit.knockback * 0.016, 8.5);
  // Accroupi : éjection reçue -15 % (CROUCH.knockbackMul), dégâts
  // inchangés (percent déjà ajouté ci-dessus), hitstun dérivé de V
  // réduit d'autant. Push/pull d'Eau ajoutés plus bas non réduits.
  const crouchMul = target.crouching ? CROUCH.knockbackMul : 1;
  // hit.highScaling === false : tics de maintien (Ouragan) exemptés
  // du scaling haut %, sinon ils éjectent la cible du cyclone avant
  // la projection finale, qui seule doit tuer.
  const V = (base + growth * target.percent) * KNOCKBACK_MUL * crouchMul
    * (hit.highScaling === false ? 1 : kbHighMul(target.percent))
    / el.physics.weightKg;
  let ang = (hit.angle ?? 35) * Math.PI / 180;
  // DI bidimensionnelle (voir AIR) : rotation totale plafonnée à
  // ±12° comme avant ; l'axe vertical relève/abaisse la trajectoire
  // sur les lancements horizontaux (|cos|), l'horizontal domine sur
  // les lancements verticaux. Diagonale parfaite = même plafond.
  const di = clamp(target._diAxis || 0, -1, 1);
  const diY = clamp(target._diAxisY || 0, -1, 1);
  const diRot = clamp(-(di * (hit.dir || 1)) - diY * Math.abs(Math.cos(ang)), -1, 1);
  ang += diRot * AIR.diMax;
  const dir = hit.dir || attacker.facing || 1;
  target.vx = Math.cos(ang) * V * dir;
  target.vy = -Math.sin(ang) * V;
  if (hit.push) target.vx += dir * hit.push * KNOCKBACK_MUL; // Eau : déplacement sans éjection
  // Fouet liquide : attraction décroissante avec le % (attire à bas %,
  // éjection normale à haut % ; un push négatif constant tuerait le KO).
  if (hit.pull) {
    const pullEff = Math.max(0, hit.pull - (hit.pullDecay || 0) * target.percent);
    target.vx -= dir * pullEff * KNOCKBACK_MUL;
  }
  if (hit.pushOnly) { target.vy = Math.min(target.vy, -60); }
  target.hitstun = clamp(5 + V / 30, 10, 50) / 60;
  // Indicateur de DI : angle monde corrigé (y vers le bas) + temps d'affichage.
  target.diAngle = Math.atan2(target.vy, target.vx);
  target.diTime = 0.45;
  target.onGround = false;
  // L'éjection remplace tout état de déplacement : pas de jump-cut sur la
  // trajectoire reçue, pas de dash/skid/landing lag résiduel.
  target.jumpHold = false; target._tapJumpHold = false; target.fastFalling = false;
  target.crouching = false; target.crouchAmount = 0; target._dropPending = null; // un coup reçu déplie net
  target._dropFastFallLatch = false; target._dropJumpGrace = 0; // récupération libre après un coup
  target.dashTime = 0; target.skidTime = 0; target.landingLag = 0; target.landingLagTotal = 0;
  target.recoveryLeft = 1; // un coup reçu rend le spécial haut, sinon éjection = mort certaine
  target.airMoveLeft = 1; // idem mouvement aérien : l'anti-juggle repart, le stall reste borné par phase
  target._techWindow = 0; target._landingNoCancel = false;
  target.state = 'hurt'; target.stateTime = 0;
  target.nextComboStep = 0; target.comboWindow = 0; target.comboQueued = false; // un coup reçu casse le combo
  if (target._ultPending) { target._ultPending = null; target.ulting = 0; } // ultime interrompu pendant son startup
  if (hit.burn) { target.burn = hit.burn.duration; target.burnDps = hit.burn.dps; }
  if (hit.slow) { target.slow = hit.slow.duration; target.slowFactor = hit.slow.factor; }
  // Statuts vague 1 : mouillé / marque électrique. Ici seulement, donc
  // jamais sur bouclier, armure, esquive ni i-frames (retours plus haut).
  const wetDur = statusDuration(hit.wet), markDur = statusDuration(hit.mark);
  if (wetDur > 0) {
    target.wet = Math.max(target.wet || 0, wetDur);
    target.wetTotal = wetDur; target.wetBy = attacker.playerIndex;
    target._statusEvent = { type: 'wet', t: game.time };
    particles.burst(target.x, target.y - 56, '#38bdf8', 12, 240);
  }
  if (markDur > 0) {
    target.marked = Math.max(target.marked || 0, markDur);
    target.markedTotal = markDur; target.markedBy = attacker.playerIndex;
    target._statusEvent = { type: 'marked', t: game.time };
    particles.burst(target.x, target.y - 70, '#facc15', 12, 280);
  }
  // Coup reçu non bloqué : le grappin casse (momentum d'éjection gardé).
  if (target.grapple) target.grapple = null;
  // Rebond de plongeon : un seul par activation (multi-hit compris).
  if (hit.bounceOnHit && attacker !== target && !attacker.dead
      && !(hit._bounceActivation && hit._bounceActivation._bounced)) {
    if (hit._bounceActivation) hit._bounceActivation._bounced = true;
    // Plongeon météore : l'explosion au sol survit au rebond (l'attaque
    // se termine en l'air) le temps de retomber, 1,4 s max.
    if (attacker.attack?.def?.onLandObject) {
      attacker._landObjectPending = { spec: attacker.attack.def.onLandObject,
        until: game.time + 1.4 };
    }
    attacker.vy = -hit.bounceOnHit;
    attacker.onGround = false; attacker.fastFalling = false;
    attacker.jumpHold = false; attacker._tapJumpHold = false;
  }
  // Talonnade rétropropulsée : l'explosion au contact propulse
  // l'attaquant vers l'avant (jamais au whiff, bouclier ou armure :
  // ces branches sont déjà sorties plus haut).
  if (hit.recoilOnHit && attacker !== target && !attacker.dead) {
    attacker.vx = attacker.facing * hit.recoilOnHit;
  }
  // Reflux pivotant (Eau) / Talon d'afterimage (Foudre) : retournement
  // et brève invulnérabilité du lanceur au contact seulement.
  if (hit.flipFacingOnHit && attacker !== target && !attacker.dead) {
    attacker.facing = -attacker.facing;
  }
  if (hit.invulnOnHit && attacker !== target && !attacker.dead) {
    attacker.invuln = Math.max(attacker.invuln, hit.invulnOnHit);
  }
  // Micro-stun Foudre plafonné à 0,4 s, charge comprise (identité :
  // immobilisations courtes, contre-jeu préservé).
  if (hit.stun) target.stun = Math.max(target.stun,
    attacker.element === 'foudre' ? Math.min(hit.stun, 0.4) : hit.stun);
  if (hit.freeze && target.freezeImmune <= 0 && target.percent >= 40) {
    target.frozen = Math.min(hit.freeze.duration, 0.75);
    target.freezeImmune = 3.5;
    target.freezeGauge = 0;
    playAt('freeze', target);
  }
  // Jauge de gel (Glace, branche D) : chaque coup non bloqué ajoute des
  // points ; à 100, gel bref 0,75 s puis immunité 3,5 s (pas d'accumulation
  // pendant l'immunité). Décroissance après 2 s sans gain (voir updateFighter).
  if (hit.freezeGauge && target.freezeImmune <= 0 && target.frozen <= 0) {
    target.freezeGauge = Math.min(100, (target.freezeGauge || 0) + hit.freezeGauge);
    target.freezeGaugeDelay = 2;
    if (target.freezeGauge >= 100) {
      target.freezeGauge = 0;
      target.frozen = 0.75;
      target.freezeImmune = 3.5;
      playAt('freeze', target);
      particles.burst(target.x, target.y - 52, '#bae6fd', 24, 300);
    }
  }
  // Prison cristalline (Glace) : immobilisation courte PLAFONNÉE à
  // 0,75 s quel que soit le champ reçu, immunité 3,5 s ensuite (la
  // jauge ne s'accumule pas pendant l'immunité, bloc ci-dessus).
  // Bouclier, esquive et armure sont déjà sortis plus haut : rien
  // ne s'applique. Le cristal enferme sur place : l'éjection du
  // coup est presque annulée, la cible reste là où elle est prise.
  if (hit.prisonFreeze > 0 && target.freezeImmune <= 0 && target.frozen <= 0) {
    target.frozen = Math.min(0.75, hit.prisonFreeze);
    target.freezeImmune = 3.5;
    target.freezeGauge = 0;
    target.vx *= 0.22;
    target.vy = Math.min(target.vy, 0) * 0.25;
    playAt('freeze', target);
    particles.burst(target.x, target.y - 52, '#bae6fd', 26, 320);
  }
  // Hitstop calibré par force du coup : sec sur les jabs (le combo respire),
  // marqué sur les gros coups, jamais assez long pour rendre le jeu mou.
  // Stocké en secondes (frames/60) : à 120/144 Hz, un compteur en frames
  // rAF durait 2 à 2,4 fois moins longtemps qu'à 60 Hz.
  game.hitstop = Math.max(game.hitstop, hitstopFramesFor(hit.damage) * STEP);
  addTrauma(traumaForDamage(hit.damage));
  // Flash victime 1–2 frames (gelé pendant le hitstop, lisible sur
  // l'impact frame) + son stratifié élément/intensité, pan conservé.
  target.hitFlash = (hit.damage >= 4 ? JUICE.flashFramesHeavy
    : JUICE.flashFramesLight) * STEP;
  sound.play(hit.damage >= 11 ? 'heavy' : 'hit', {
    pan: panForFighter(target), element: attacker.element,
    intensity: clamp(hit.damage / 18, 0.15, 1),
  });
  input.rumble(target.playerIndex, 90 + hit.damage * 6, 0.55, 0.35);
  // Particules signées au point de contact, projetées dans la
  // direction d'éjection + impact frame + nombre de dégâts.
  const launchAngle = Math.atan2(target.vy, target.vx);
  const contact = contactPoint(attacker, target, dir);
  particles.spawnElement(contact.x, contact.y, attacker.element, {
    count: Math.round(10 + hit.damage * 1.2), angle: launchAngle,
    speed: 430 + hit.damage * 22,
  });
  juice.spawnImpact(contact.x, contact.y, attacker.element, hit.damage, launchAngle);
  juice.spawnPop(target.x, target.y - 104, attacker.element, hit.damage,
    target.playerIndex);
  updateHud();
  return 'hit';
}
function resolveGrab(entry) {
  const { attacker: f, target: foe, attack: at } = entry;
  if (f.attack !== at || at.grabbedFoe) return 'whiff';
  if (foe.dead) return 'dead';
  if (foe.invuln > 0) return 'invuln';
  if (dodgeIframe(foe)) return 'dodged';
  // Le grab bat le bouclier et ignore l'armure ; il perd contre une hitbox
  // active (tranché dans resolvePendingHits avant d'arriver ici).
  if (foe.ledge) detachLedge(foe, LEDGE.hitLock);
  foe.dodgeTime = 0;
  at.grabbedFoe = foe; at.holdT = 0.18; at.hitDone = true;
  clearSpawn(foe); // saisi pendant l'apparition : corps plein aussitôt
  foe.grabbedBy = f.playerIndex;
  foe.shielding = false; foe.crouching = false; foe.crouchAmount = 0; clearAttack(foe);
  foe.state = 'grabbed'; foe.stateTime = 0;
  foe.x = f.x + f.facing * 38; foe.y = f.y; foe.vx = 0; foe.vy = 0;
  playAt('hit', foe);
  particles.burst(foe.x, foe.y - 52, f.color, 10, 240);
  return 'grab';
}
// Clash power (D9) : léger 1, spécial-lourd 2, ultime 3. Le grab n'en a pas.
function clashPowerOf(ent, isProjectile) {
  if (ent.clashPower) return ent.clashPower;
  if (ent.ult || ent.ultZone) return 3;
  if (isProjectile && (ent.def?.damage ?? 99) <= 6) return 1;
  return 2;
}
function meleeClashPower(f) {
  const at = f.attack;
  if (!at || at.kind === 'grab') return 0;
  const base = at.kind === 'special' ? 2 : (at.key === 'jab' || at.key === 'air' || at.key === 'airBack') ? 1 : 2;
  // Pleine charge (branche G) : +1 catégorie, plafond ultime (3).
  return Math.min(3, base + (at.fullCharge ? 1 : 0));
}
// Géométrie de la boîte de mêlée, indépendante de la phase : c'est la
// forme exacte que meleeBoxOf expose pendant la fenêtre active, et que
// l'overlay d'entraînement dessine aussi en startup (fantôme de la
// boîte à venir) et en recovery (boîte passée), couleurs distinctes.
function meleeBoxGeometry(f) {
  const at = f.attack;
  if (!at) return null;
  if (at.kind === 'grab') {
    return at.grabbedFoe ? null
      : { x: f.facing > 0 ? f.x + 4 : f.x - 4 - (at.def.range ?? GRAB.range), y: f.y - 88, w: at.def.range ?? GRAB.range, h: 56 };
  }
  if (at.kind === 'common') {
    const [bx, by, bw, bh] = at.def.box;
    return { x: f.facing > 0 ? f.x + bx : f.x - bx - bw, y: f.y + by, w: bw, h: bh };
  }
  // Dash/double impulsion : boîte décalée vers l'avant, rien derrière
  // (D8). dashHit n'est posé qu'au spawn : pendant le startup, le kind
  // suffit à prévisualiser la même boîte.
  if (at.dashHit || at.def.kind === 'dash' || at.def.kind === 'doubleDash') {
    if (at.def.noHit) return null; // Pas fantôme : traversée sans hitbox
    return { x: f.facing > 0 ? f.x - 6 : f.x - 54, y: f.y - 92, w: 60, h: 92 };
  }
  return null;
}
// Phase d'attaque pour l'overlay : mêmes bornes que le moteur.
function attackPhaseOf(f) {
  const at = f.attack;
  if (!at) return null;
  const startup = at.def.startup ?? 0.1, active = at.def.active ?? at.def.duration ?? 0.12;
  if (at.charging) return 'startup';
  if (at.doubleDash) {
    if (at.dashActive) return 'active';
    return at.doubleDash.phase === 'window' || at.t < startup ? 'startup' : 'recovery';
  }
  return at.t < startup ? 'startup' : at.t <= startup + active ? 'active' : 'recovery';
}
function meleeBoxOf(f) {
  const at = f.attack;
  if (!at) return null;
  const startup = at.def.startup ?? 0.1, active = at.def.active ?? at.def.duration ?? 0.12;
  if (at.charging) return null; // gelée au point prêt : aucune hitbox (branche G)
  // Double impulsion : deux fenêtres actives séparées, rien pendant la
  // fenêtre de choix de la deuxième direction.
  if (at.doubleDash && !at.dashActive) return null;
  if (!at.doubleDash && (at.t < startup || at.t > startup + active)) return null;
  return meleeBoxGeometry(f);
}
function meleeHitEntry(f) {
  const at = f.attack, foe = game.fighters[1 - f.playerIndex], def = at.def;
  const box = meleeBoxOf(f);
  if (!box || !overlap(box, hurtbox(foe))) return null;
  if (at.kind === 'grab') {
    return { attacker: f, target: foe, hit: null, kind: 'grab', attack: at, box, result: null, cancelled: false };
  }
  // Multi-hit (Air) : damage par coup, seul le dernier éjecte fort
  // (finalKnockback/finalAngle). Bloqué ou armuré = activation consommée.
  const hitIndex = at.hitsDone || 0;
  const isFinalHit = !def.hits || hitIndex >= def.hits - 1;
  return { attacker: f, target: foe, attack: at, box, melee: true, result: null, cancelled: false,
    hit: { damage: def.damage,
      knockback: isFinalHit && def.finalKnockback ? def.finalKnockback : def.knockback,
      angle: isFinalHit && def.finalAngle != null ? def.finalAngle : def.angle,
      dir: at.hitDir ?? f.facing, // airBack : éjection vers l'arrière
      burn: def.burn, slow: def.slow, stun: def.stun, push: def.push, pull: def.pull,
      pullDecay: def.pullDecay, freezeGauge: def.freezeGauge,
      recoilOnHit: def.recoilOnHit,
      flipFacingOnHit: def.flipFacingOnHit, invulnOnHit: def.invulnOnHit,
      ...hitStatusFields(def), _bounceActivation: at,
      move: def.name || at.key,
      elemental: at.kind === 'special', moveKind: def.kind },
    onResult: (result) => {
      // Contact lu à l'atterrissage d'aérienne (voir AIR) : net,
      // bouclier, ou esquivé/contré = whiff punissable.
      if (result === 'hit' || result === 'armor') at._contact = 'hit';
      else if (result === 'shield') at._contact = 'shield';
      else if (result === 'dodged' || result === 'countered') at._contact = 'whiff';
      if (result === 'dodged' || result === 'countered') at.hitDone = true; // esquive/contre : activation consommée
      if (result === 'hit' || result === 'shield' || result === 'armor') {
        if (result === 'hit' && def.hits && (at.hitsDone || 0) < def.hits - 1) {
          at.hitsDone = (at.hitsDone || 0) + 1;
          at.nextHitT = at.t + (def.hitInterval || 0.07);
        } else at.hitDone = true;
        if (at.dashHit && def.pierce === false) { at.dashStopped = true; f.vx *= 0.2; }
      }
    } };
}
function resolvePendingHits() {
  // Détection sur état commun : une hitbox active que la cible vient de
  // rejoindre pendant sa propre mise à jour est collectée ici (D4).
  for (const f of game.fighters) {
    if (!f.attack || f.attack.hitDone || f.dead) continue;
    if (f.attack.t < (f.attack.nextHitT || 0)) continue; // multi-hit : intervalle entre coups
    if (pendingHits.some(e => e.attack === f.attack && !e.cancelled)) continue;
    const entry = meleeHitEntry(f);
    if (entry) pendingHits.push(entry);
  }
  const grabs = pendingHits.filter(e => e.kind === 'grab' && !e.cancelled);
  // Grab contre grab même frame : égalité, deux whiff + recul (D4).
  if (grabs.length === 2 && grabs[0].attacker !== grabs[1].attacker) {
    for (const e of grabs) {
      e.cancelled = true; e.result = 'clash';
      const at = e.attack;
      at.t = Math.max(at.t, (at.def.startup ?? 0.1) + (at.def.active ?? 0.1));
      e.attacker.vx = -e.attacker.facing * 280;
      e.attacker.hitbox = null;
      particles.burst(e.attacker.x + e.attacker.facing * 30, e.attacker.y - 60, '#e2e8f0', 10, 260);
    }
    playAt('shield', (grabs[0].attacker.x + grabs[1].attacker.x) / 2);
  } else if (grabs.length === 1) {
    // Grab contre hitbox active : la hitbox gagne, le grab whiff.
    const g = grabs[0], foe = g.target;
    const foeBox = meleeBoxOf(foe);
    const foeHitPending = pendingHits.some(e => e !== g && !e.cancelled && e.melee
      && e.attacker === foe && e.target === g.attacker);
    if ((foeBox && foe.attack?.kind !== 'grab' && overlap(foeBox, hurtbox(g.attacker))) || foeHitPending) {
      g.cancelled = true; g.result = 'beaten';
      g.attack.t = Math.max(g.attack.t, (g.attack.def.startup ?? GRAB.startup) + (g.attack.def.active ?? GRAB.active));
      g.attacker.hitbox = null;
    }
  }
  // Mêlée contre projectile (D9) : power >= détruit, sinon durabilité réduite.
  for (const f of game.fighters) {
    if (!f.attack || f.attack.hitDone || f.dead) continue;
    const box = meleeBoxOf(f);
    if (!box || f.attack.kind === 'grab') continue;
    const power = meleeClashPower(f);
    for (const p of game.projectiles) {
      if (p.owner === f.playerIndex || p.life <= 0) continue;
      f.attack._clashed ??= new Set();
      if (f.attack._clashed.has(p)) continue;
      const swept = p._swept || entityBox(p, true);
      if (!overlap(box, swept)) continue;
      f.attack._clashed.add(p);
      const pp = clashPowerOf(p, true);
      particles.burst(p.x, p.y, '#e2e8f0', 14, 320); playAt('shield', p.x);
      if (power >= pp) {
        p.life = 0;
        for (const e of pendingHits) if (e.source === p) e.cancelled = true;
      } else {
        p.clashPower = pp - power; // transcendance : il poursuit, affaibli
        const own = pendingHits.find(e => e.attack === f.attack && e.melee && !e.cancelled);
        if (!own) f.attack.hitDone = true; // activation dépensée sur le projectile
      }
    }
  }
  game.projectiles = game.projectiles.filter(p => p.life > 0);
  // Ordre de résolution indépendant du joueur : grab d'abord (il bat le
  // bouclier), puis dégâts décroissants. Deux coups simultanés sur des
  // cibles distinctes s'appliquent tous les deux (trade).
  const ordered = [...pendingHits].sort((a, b) =>
    (a.kind === 'grab' ? 0 : 1) - (b.kind === 'grab' ? 0 : 1)
    || (b.hit?.damage ?? 0) - (a.hit?.damage ?? 0));
  for (const entry of ordered) {
    if (entry.cancelled) continue;
    // Recheck sur état commun si l'attaquant n'a pas été interrompu ;
    // sinon la boîte collectée fait foi (trade simultané).
    if ((entry.attack && entry.melee) || entry.kind === 'grab') {
      const box = entry.attacker.attack === entry.attack ? meleeBoxOf(entry.attacker) : entry.box;
      if (!box || !overlap(box, hurtbox(entry.target))) {
        entry.result = 'whiff'; entry.onResult?.('whiff', entry); continue;
      }
      entry.box = box;
    }
    entry.result = entry.kind === 'grab' ? resolveGrab(entry)
      : applyHit(entry.attacker, entry.target, entry.hit);
    entry.onResult?.(entry.result, entry);
  }
  pendingHits.length = 0;
}

// Attaques légères par élément (branche D) : données dans
// ELEMENTS[x].lights (src/elements.js) — neutre à nombre de coups propre à l'élément, avant/haut/bas,
// aériennes et grab ont un profil propre à chaque élément (portée, startup,
// endlag, angle, effet). Le moteur ne garde que le grab de repli ci-dessous.
// Buffer d'entrées 0,12 s : une pression pendant la recovery, le hitstop
// ou un hitstun court n'est plus perdue, elle part dès que possible.
// La direction au moment de la pression est conservée.
// Attrapage anti-bouclier : profil par élément dans lights.grab (Terre
// long et armuré, Foudre court et rapide…). Traverse le bouclier, ignore
// l'armure. GRAB = repli si un élément ne déclare pas de grab.
const GRAB = { damage: 6, knockback: 430, angle: 45, startup: 0.22, active: 0.10, recovery: 0.5, range: 56 }; // boîte +4..+60, pas de trou à bout portant
const BUFFER_TIME = 0.12;
function captureBuffers(f, inp) {
  for (const action of ['attack', 'special', 'dodge', 'grab']) {
    if (inp.pressed[action]) {
      f.inputBuffer[action] = { t: BUFFER_TIME, axisX: inp.axisX, axisY: inp.axisY, seq: ++f.bufferSeq };
      // Presser pendant un jab met le coup suivant en file, même si la
      // recovery dure plus que le buffer général de 0,12 s.
      if (action === 'attack' && f.attack?.key === 'jab'
          && Math.abs(inp.axisX) <= 0.4 && Math.abs(inp.axisY) <= 0.5) f.comboQueued = true;
    }
  }
  if (inp.pressed.jump) {
    f.jumpBuffer = BUFFER_TIME;
    f._jumpTap = false; f.jumpAxisX = 0;
    // Clavier : saut = haut, donc haut+bas s'annulent dans axisY. On retient
    // un bas récent pour que la traversée de plateforme reste possible.
    f.jumpAxisY = f._downTimer > 0 ? 1 : inp.axisY;
  }
  // Tap jump : front montant du stick vers le haut, diagonales incluses.
  // Le bouton saut pressé la même frame gouverne seul (clavier Z/flèche
  // haut : axe Y -1 et pressed.jump simultanés, comportement inchangé,
  // pas d'impulsion diagonale ajoutée au clavier). Haut+attaque ou
  // haut+spécial (pressé la même frame, bufferisé il y a quelques
  // frames, ou attaque déjà en cours qu'on vise) consomme le front
  // sans saut : le verrou ne se réarme qu'après retour sous le seuil bas.
  if (inp.axisY > -TAP_JUMP.rearm) f._tapArmed = true;
  else if (inp.axisY <= -TAP_JUMP.axis && f._tapArmed) {
    f._tapArmed = false;
    const freshAction = ['attack', 'special'].some(a => inp.pressed[a]
      || (f.inputBuffer[a] && f.inputBuffer[a].t > BUFFER_TIME - 0.06));
    if (settings.tapJump && !inp.pressed.jump && !freshAction && !f.attack) {
      f.jumpBuffer = BUFFER_TIME;
      f._jumpTap = true;
      f.jumpAxisX = inp.axisX;
      f.jumpAxisY = inp.axisY;
    }
  }
}
// Synchronise le verrou tap jump sans déclencher (mort, saisi, pause,
// compte à rebours, écrans) : un stick tenu haut pendant ces états ne
// saute pas à la reprise, il faut repasser sous le seuil bas.
function syncTapLatch(f, inp) {
  if (!f || !inp) return;
  if (inp.axisY > -TAP_JUMP.rearm) f._tapArmed = true;
  else if (inp.axisY <= -TAP_JUMP.axis) f._tapArmed = false;
}
// Impulsion horizontale du tap jump diagonal, dès le décollage : vx signée
// proportionnelle à l'axe X au moment du front (même courbe saturée que la
// course, plafond aérien), pas une dérive qui s'installe après. Un momentum
// déjà supérieur dans le même sens est conservé ; un momentum contraire est
// remplacé, le saut part dans la direction demandée.
function applyTapImpulse(f, slowMul) {
  const axisX = f.jumpAxisX || 0;
  if (Math.abs(axisX) < 0.1) return;
  const dir = Math.sign(axisX);
  const impulse = Math.abs(moveFactor(axisX))
    * ELEMENTS[f.element].physics.airSpeed * MOVE.topMul * slowMul;
  f.vx = dir * Math.max(impulse, f.vx * dir);
  if (Math.abs(axisX) >= 0.25) f.facing = dir;
}
function bufferedInp(f, action, inp) {
  const b = f.inputBuffer[action];
  // pressAge : maintien déjà écoulé depuis le front montant bufferisé,
  // pour que la charge se mesure depuis l'appui, pas depuis le démarrage.
  return { axisX: b.axisX, axisY: b.axisY, held: inp.held, pressed: {},
    pressAge: BUFFER_TIME - b.t };
}
// Définition scalée par la charge (clone : la définition partagée de
// l'élément n'est jamais mutée). Plafonds : dégâts ×1,6, éjection ×1,45,
// recovery +0,18 s, le tout linéaire en ratio — voir CHARGE.
function scaledChargeDef(def, r) {
  const d = { ...def };
  d.damage = (def.damage ?? 0) * (1 + CHARGE.damageMul * r);
  d.knockback = (def.knockback ?? 0) * (1 + CHARGE.knockbackMul * r);
  if (def.finalKnockback) d.finalKnockback = def.finalKnockback * (1 + CHARGE.knockbackMul * r);
  if (def.push) d.push = def.push * (1 + CHARGE.pushMul * r);
  if (def.pull) d.pull = def.pull * (1 + CHARGE.pushMul * r);
  if (def.pushForce) d.pushForce = def.pushForce * (1 + CHARGE.pushMul * r);
  if (def.pullForce) d.pullForce = def.pullForce * (1 + 0.3 * r);
  if (def.freezeGauge) d.freezeGauge = Math.round(def.freezeGauge * (1 + CHARGE.freezeMul * r));
  if (def.stun) d.stun = def.stun * (1 + 0.3 * r);
  if (def.wet) d.wet = { duration: statusDuration(def.wet) * (1 + 0.3 * r) };
  if (def.mark) d.mark = { duration: statusDuration(def.mark) * (1 + 0.3 * r) };
  if (def.radius) d.radius = def.radius * (1 + 0.15 * r);
  if (def.width) d.width = def.width * (1 + 0.1 * r);
  if (def.height) d.height = def.height * (1 + 0.1 * r);
  // Mobilité des spéciaux sans dégâts utiles (récupérations, téléport,
  // dash) : la charge y achète de la distance, plafonnée comme le reste.
  if (def.riseVel) d.riseVel = def.riseVel * (1 + 0.25 * r);
  if (def.kind === 'teleport' && def.distance) d.distance = def.distance * (1 + 0.25 * r);
  if (def.endExplosion) {
    d.endExplosion = { ...def.endExplosion,
      damage: def.endExplosion.damage * (1 + CHARGE.damageMul * r),
      knockback: def.endExplosion.knockback * (1 + CHARGE.knockbackMul * r) };
  }
  if ((def.kind === 'dash' || def.kind === 'doubleDash') && def.distance) {
    d.distance = def.distance * (1 + 0.15 * r);
    if (def.speed) d.speed = def.speed * (1 + 0.1 * r);
  }
  d.recovery = (def.recovery ?? 0.25) + CHARGE.recoveryExtra * r;
  return d;
}
// Relâche d'une charge (manuelle ou auto à maxHold). Spécial neutre
// maintenu >= seuil : la variante remplace la définition, son startup
// court après la relâche et sa recharge remplace celle du neutre de base.
// Sinon, ratio = maintien au-delà du startup rapporté à la fenêtre de
// charge ; ratio 0 (tap) = définition et timing strictement intacts.
function releaseCharge(f, at, auto) {
  at.released = true; at.charging = false; at.autoReleased = !!auto;
  const base = at.def, startup = base.startup ?? 0.1;
  if (at.neutralVariant) {
    at.chargeRatio = clamp(at.holdT / CHARGE.maxHold, 0, 1);
    at.fullCharge = at.holdT >= CHARGE.maxHold;
    if (at.holdT >= CHARGE.neutralThreshold && at.variantDef) {
      at.def = at.variantDef; at.variant = true; at.spawned = false; at.t = 0;
      at.totalOverride = (at.def.startup ?? 0.1) + (at.def.duration ?? 0.12)
        + (at.def.recovery ?? 0.25);
      f.cooldowns.special = at.def.cooldown;
      f.attackAnim = at.def.anim || (at.def.kind === 'pillar' ? 'up' : 'forward');
      playAt('charge', f);
    }
    return;
  }
  const r = clamp((at.holdT - startup) / (CHARGE.maxHold - startup), 0, 1);
  at.chargeRatio = r; at.fullCharge = r >= 1;
  if (r <= 0) return;
  at.def = scaledChargeDef(base, r);
  const active = at.def.active ?? at.def.duration ?? 0.12;
  at.totalOverride = startup + active + (at.def.recovery ?? 0.25);
  // La recharge d'un spécial chargé repart à la relâche (sinon charger
  // 1,2 s l'aurait entièrement absorbée) ; celle d'une légère couvre la
  // fin réelle de l'attaque. La fenêtre de combo du jab 1 chargé repart
  // aussi de la relâche, sinon le combo mourrait pendant la charge.
  if (at.kind === 'special') f.cooldowns.special = Math.max(f.cooldowns.special, at.def.cooldown ?? 0);
  else f.cooldowns.attack = Math.max(0, at.totalOverride - at.t) + (at.comboStep >= 0 && at.comboStep === (at.chainLength ?? 3) - 1 ? 0.12 : 0);
  if (at.key === 'jab') f.comboWindow = active + (at.def.recovery ?? 0.25) + 0.24;
  playAt(r >= 1 ? 'charge' : 'swingHeavy', f);
}
function startGrab(f, inp) {
  if (!f.onGround) return false;
  materializeSpawn(f);
  if (Math.abs(inp.axisX) > 0.4) f.facing = Math.sign(inp.axisX);
  f.nextComboStep = 0; f.comboWindow = 0; f.comboQueued = false;
  const def = ELEMENTS[f.element].lights?.grab || GRAB;
  f.attack = { kind: 'grab', def, key: 'grab', t: 0, hitDone: false, grabbedFoe: null, holdT: 0 };
  f.state = 'grab'; f.stateTime = 0; f.attackAnim = 'grab';
  f.attackProgress = 0; f.attackPhase = 'startup'; f.charge = 0; f.chargeState = null; setAttackTiming(f, def);
  f.cooldowns.attack = def.startup + def.active + def.recovery;
  playAt('swing', f);
  return true;
}
function startCommonAttack(f, inp) {
  materializeSpawn(f);
  f.comboQueued = false;
  f._landObjectPending = null; // une nouvelle attaque remplace l'atterrissage différé
  let key = null, a = null, comboStep = -1;
  if (!f.onGround) {
    if (inp.axisY < -0.5) key = 'airUp';
    else if (inp.axisY > 0.5) key = 'airDown';
    // Aérienne arrière : direction opposée au facing. Repli documenté
    // sans lights.airBack (kits vague 2) : aérienne avant actuelle.
    else if (Math.abs(inp.axisX) > 0.4 && Math.sign(inp.axisX) === -f.facing
        && ELEMENTS[f.element].lights.airBack) key = 'airBack';
    else key = 'air';
  }
  else if (inp.axisY < -0.5) key = 'up';
  else if (inp.axisY > 0.5) key = 'down';
  else if (Math.abs(inp.axisX) > 0.4) { key = 'forward'; f.facing = Math.sign(inp.axisX); }
  const lights = ELEMENTS[f.element].lights;
  if (key) {
    a = lights[key];
    f.nextComboStep = 0; f.comboWindow = 0;
  } else {
    // Jab neutre au sol : enchaîne le combo si on est dans la fenêtre.
    comboStep = f.comboWindow > 0 ? Math.min(f.nextComboStep, lights.jabs.length - 1) : 0;
    a = lights.jabs[comboStep];
    f.nextComboStep = comboStep < lights.jabs.length - 1 ? comboStep + 1 : 0;
    f.comboWindow = a.startup + a.active + a.recovery + 0.24;
  }
  f.attack = { kind: 'common', def: a, key: key || 'jab', comboStep, chainLength: lights.jabs.length, t: 0, hitDone: false, hitsDone: 0, nextHitT: 0, airborne: !f.onGround,
    hitDir: key === 'airBack' ? -f.facing : null, // facing inchangé pendant le coup
    // Charge (branche G) : toutes les légères sauf jab 2/3 (combo).
    chargeable: comboStep <= 0, holdAction: 'attack', holdT: inp.pressAge || 0,
    released: false, charging: false, chargeRatio: 0, fullCharge: false, neutralVariant: false };
  // Flottaison d'aérienne (Vol plané) : ressource de mouvement
  // aérien, une fois par phase (voir AIR). Répétition : même coup,
  // gravité normale, plus de traversée en chaîne.
  if (!f.onGround && a.floatGravityMul) consumeAirMove(f, f.attack);
  f.state = 'attack'; f.stateTime = 0; f.attackAnim = a.anim;
  f.attackProgress = 0; f.attackPhase = 'startup'; f.charge = 0; f.chargeState = null; setAttackTiming(f, a);
  f.cooldowns.attack = a.startup + a.active + a.recovery + (comboStep === lights.jabs.length - 1 ? 0.12 : 0);
  if (a.lunge) f.vx = f.facing * Math.max(f.vx * f.facing, a.lunge);
  if (a.diveVel && !f.onGround) f.vy = Math.max(f.vy, a.diveVel); // plongeon météore
  playAt(a.damage >= 8 || comboStep === lights.jabs.length - 1 ? 'swingHeavy' : 'swing', f);
  return true;
}
function specialDirection(f, inp) {
  if (inp.axisY < -0.5) return 'up';
  if (inp.axisY > 0.5) return 'down';
  if (Math.abs(inp.axisX) > 0.4) { f.facing = Math.sign(inp.axisX); return 'forward'; }
  return 'neutral';
}
function startSpecial(f, inp) {
  f._landObjectPending = null;
  const dirKey = specialDirection(f, inp);
  const def = ELEMENTS[f.element].specials[dirKey];
  if (def.groundOnly && !f.onGround) return false;
  if (dirKey === 'up') {
    if (!f.onGround && f.recoveryLeft <= 0) return false;
    f.recoveryLeft = 0;
  }
  materializeSpawn(f);
  f.cooldowns.special = def.cooldown;
  f.nextComboStep = 0; f.comboWindow = 0; f.comboQueued = false;
  f.attack = { kind: 'special', def, dirKey, t: 0, spawned: false, hitDone: false, airborne: !f.onGround,
    chargeable: true, holdAction: 'special', holdT: inp.pressAge || 0,
    released: false, charging: false, chargeRatio: 0, fullCharge: false,
    neutralVariant: dirKey === 'neutral', variantDef: def.charged || null, variantReady: false };
  f.state = 'special'; f.stateTime = 0;
  f.attackAnim = def.anim || (dirKey === 'up' ? 'up' : dirKey === 'down' ? 'down' : 'forward');
  f.attackProgress = 0; f.attackPhase = 'startup'; f.charge = 0; f.chargeState = null; setAttackTiming(f, def);
  // Startup long : on entend la charge ; sinon le geste part tout de suite.
  playAt((def.startup ?? 0.1) >= 0.17 ? 'charge' : 'swingHeavy', f);
  return true;
}
function spawnSpecial(f, def, dirKey) {
  // Signature élémentaire dédiée (branche audio), pan sur le lanceur.
  playAt('special-' + f.element, f);
  const foe = game.fighters[1 - f.playerIndex];
  const base = { owner: f.playerIndex, element: f.element, color: f.color, color2: f.color2, glow: f.glow, def, hitDone: false, age: 0, damageMul: 1, damageBonus: 0 };
  // Pleine charge : +1 catégorie de clash pour l'entité spawnée, plafond 3.
  if (f.attack?.fullCharge) {
    base.clashPower = Math.min(3, ((def.kind === 'projectile' && (def.damage ?? 99) <= 6) ? 1 : 2) + 1);
  }
  switch (def.kind) {
    case 'projectile': {
      // Naissance rapprochée (18 px) + collision balayée : un spécial à bout
      // portant ne naît plus derrière la cible sans effet.
      // Prison cristalline : la variante chargée scale son projectile
      // selon le maintien au-delà du seuil (0,35 s = min, 1,2 s =
      // max) ; l'immobilisation n'existe qu'au-delà de
      // prison.threshold de l'échelle, de minDuration à maxDuration
      // (plafond moteur 0,75 s dans applyHit de toute façon).
      let pdef = def;
      if (def.chargeScaleProjectile && f.attack?.variant) {
        const hold = f.attack.holdT ?? CHARGE.neutralThreshold;
        const r = clamp((hold - CHARGE.neutralThreshold)
          / (CHARGE.maxHold - CHARGE.neutralThreshold), 0, 1);
        pdef = { ...def };
        for (const [k, [lo, hi]] of Object.entries(def.chargeScaleProjectile)) {
          pdef[k] = lo + (hi - lo) * r;
        }
        if (def.prison) {
          const th = def.prison.threshold ?? 0.45;
          pdef.prisonFreeze = r < th ? 0
            : (def.prison.minDuration ?? 0.35)
              + ((def.prison.maxDuration ?? 0.75)
                - (def.prison.minDuration ?? 0.35)) * ((r - th) / (1 - th));
        }
      }
      game.projectiles.push({ ...base, def: pdef, x: f.x + f.facing * 18, y: f.y - 58,
        vx: Math.cos((pdef.launchAngle || 0) * Math.PI / 180) * pdef.speed * f.facing,
        vy: -Math.sin((pdef.launchAngle || 0) * Math.PI / 180) * pdef.speed,
        gravity: pdef.gravity || 0, radius: pdef.radius || 15, life: pdef.life || 1,
        bouncesLeft: pdef.groundBounce?.count || 0,
        clashPower: base.clashPower ?? ((pdef.damage ?? 99) <= 6 ? 1 : 2) });
      break;
    }
    case 'wave': {
      // Vague : x = centre visuel, boîte = étendue visuelle (-0,55w..+0,5w),
      // spawn reculé pour que le bord arrière touche le lanceur : aucun trou
      // à bout portant, rien derrière. Jet d'eau (beam) : centré à hauteur
      // de torse, au-dessus des pieds, boîte = rectangle dessiné.
      const isBeam = def.beam === true; // jet d'eau de base, pas le Mur d'eau chargé
      const w = def.width || 80, h = def.height || 70;
      game.effects.push({ ...base, type: isBeam ? 'beam' : 'wave',
        x: f.x + f.facing * (isBeam ? 10 : w * 0.55 - 12), y: isBeam ? f.y - 52 : f.y,
        vx: (def.speed || 400) * f.facing, facing: f.facing,
        w, h, life: def.life || def.duration || 0.8, tick: 0 });
      break;
    }
    case 'dash':
      if (def.doubleDash) { // alias : kind dash + doubleDash = double impulsion
        spawnSpecial(f, { ...def, kind: 'doubleDash' }, dirKey);
        break;
      }
      // Dash spécial en l'air : ressource de mouvement aérien pour
      // l'effet vertical (vy plafonnée) et l'invulnérabilité ;
      // répétition = dash horizontal seul, chute conservée (AIR).
      const dashBoost = consumeAirMove(f, f.attack);
      f.vx = f.facing * def.speed;
      if (!f.onGround && dashBoost) f.vy = Math.min(f.vy, 40);
      if (def.invuln && dashBoost) f.invuln = Math.max(f.invuln, def.invuln);
      f.attack.dashHit = true; f.attack.dashStartX = f.x; f.attack.dashStopped = false;
      particles.burst(f.x, f.y - 46, f.color, 16, 260);
      break;
    case 'cone': {
      // Souffle du dragon : portée et durée scalent avec la charge au-delà
      // du seuil de variante (0,35 s -> base, 1,2 s -> max). Quasi
      // immobile (rooted, momentum coupé), ancré au lanceur, interrompu
      // si le lanceur est touché (voir updateEntities).
      const hold = f.attack?.holdT ?? CHARGE.neutralThreshold;
      const r = clamp((hold - CHARGE.neutralThreshold)
        / (CHARGE.maxHold - CHARGE.neutralThreshold), 0, 1);
      const range = (def.baseRange ?? 165) + ((def.maxRange ?? 315) - (def.baseRange ?? 165)) * r;
      const dur = (def.baseDuration ?? 0.45) + ((def.maxDuration ?? 0.92) - (def.baseDuration ?? 0.45)) * r;
      f.vx *= 0.15;
      game.effects.push({ ...base, type: 'cone', x: f.x + f.facing * 14, y: f.y - 58,
        facing: f.facing, range, w: range, h: 60 + range * 0.72,
        life: dur, tick: 0, hitOnce: false, chargeRatio: r });
      if (f.attack) {
        f.attack.totalOverride = (def.startup ?? 0.1) + dur + (def.recovery ?? 0.25);
        setAttackTiming(f, def, f.attack.totalOverride);
      }
      particles.burst(f.x + f.facing * 40, f.y - 58, f.color, 20, 340);
      break;
    }
    case 'recovery':
      if (def.diagonalImpulse) {
        // Catapulte tectonique : plaque sous les pieds (spawnObject
        // déclaratif, plateforme temporaire au point de départ) et
        // propulsion diagonale choisie à l'axe horizontal (sinon
        // facing), direction verrouillée, impulsion soutenue courte
        // le temps que la plaque se déploie (thrustTime). Aucun
        // correctif en route : l'axe au départ décide de tout.
        const axisX = clamp(f._axisX || 0, -1, 1);
        // Sphère rebondissante : axe neutre = rebond vertical renforcé
        // (momentum horizontal conservé borné), axe franc = diagonale
        // choisie. Catapulte Terre : toujours diagonale (facing).
        const vertical = def.verticalIfNeutral && Math.abs(axisX) <= 0.4;
        const dir = Math.abs(axisX) > 0.4 ? Math.sign(axisX) : f.facing;
        const vx = vertical ? clamp(f.vx, -190, 190)
          : dir * (def.driftSpeed || 520);
        const vy = -(def.riseVel || 820) * (vertical ? 1.08 : 1);
        f.vx = vx; f.vy = vy; f.onGround = false;
        if (!vertical) f.facing = dir;
        f.fastFalling = false;
        if (f.attack) {
          f.attack.thrustVx = vx; f.attack.thrustVy = vy;
          f.attack.thrustUntil = (def.startup ?? 0.1) + (def.thrustTime ?? 0.32);
        }
        if ((def.damage ?? 0) > 0 && (def.radius ?? 0) > 0) {
          game.effects.push({ ...base, type: 'explosion', x: f.x, y: f.y - 14,
            radius: def.radius, h: def.radius * 1.15, life: 0.3, hitOnce: true,
            facing: dir, damage: def.damage, knockback: def.knockback,
            angle: def.angle });
        }
        particles.burst(f.x, f.y - 4, f.color, 22, 340);
        break;
      }
      if (def.blastBelow) {
        // Réacteur inversé : explosion sous le personnage + poussée
        // soutenue haut ou diagonale choisie à l'axe, verrouillée.
        const axisX = clamp(f._axisX || 0, -1, 1);
        const diagonal = Math.abs(axisX) > 0.4;
        const vx = diagonal ? Math.sign(axisX) * (def.driftSpeed || 480)
          : clamp(f.vx, -280, 280);
        const vy = -def.riseVel * (diagonal ? 0.88 : 1);
        f.vx = vx; f.vy = vy; f.onGround = false;
        if (f.attack) {
          f.attack.thrustVx = vx; f.attack.thrustVy = vy;
          f.attack.thrustUntil = (def.startup ?? 0.1)
            + (f.attack.airborne ? (def.thrustTime ?? 0.4)
              : (def.thrustTimeGround ?? def.thrustTime ?? 0.4));
        }
        if ((def.damage ?? 0) > 0 && (def.radius ?? 0) > 0) {
          game.effects.push({ ...base, type: 'explosion', x: f.x, y: f.y + 30,
            radius: def.radius, h: def.radius * 1.3, life: 0.3, hitOnce: true,
            facing: f.facing, damage: def.damage, knockback: def.knockback,
            angle: def.angle });
        }
        particles.burst(f.x, f.y + 6, f.color, 24, 360);
        break;
      }
      f.vy = -def.riseVel; f.vx = clamp(f.vx, -def.driftSpeed, def.driftSpeed);
      // Air : damage 0 / radius 0 = récupération pure, aucune explosion.
      // (def.radius || 50 créait un hitbox fantôme qui annulait la vitesse adverse.)
      if ((def.damage ?? 0) > 0 && (def.radius ?? 0) > 0) {
        game.effects.push({ ...base, type: 'explosion', x: f.x, y: f.y - 20, radius: def.radius,
          life: 0.35, hitOnce: true, damage: def.damage, knockback: def.knockback, angle: def.angle });
      }
      particles.burst(f.x, f.y - 10, f.color, 20, 320);
      break;
    case 'verrouillage': {
      // Décharge directe rectiligne : segment instantané à hauteur
      // de torse, marque si la cible est sur la ligne.
      const origin = [f.x + f.facing * 36, f.y - 68];
      const end = [f.x + f.facing * (def.range ?? 430), f.y - 68];
      spawnArc(f, [origin, end], { width: 5, life: 0.22 });
      playAt('zap', f);
      if (segmentHitsFighter(origin[0], origin[1], end[0], end[1], foe, 34)) {
        queueHit(f, foe, { damage: def.damage ?? 4.5,
          knockback: def.knockback ?? 240, angle: def.angle ?? 35,
          dir: f.facing, stun: def.stun ?? 0.14,
          mark: def.mark || { duration: 4.5 },
          move: def.name || 'Verrouillage', elemental: true,
          moveKind: 'zone' });
      }
      break;
    }
    case 'surcharge': // Exécution en chaîne Foudre : arc marqué/balise/frontal
      spawnSurcharge(f, def);
      break;
    case 'teleport': {
      // Arc de retour : trajet électrique choisi à l'axe (correction
      // unique pendant le startup, voir updateFighter), clampé dans
      // la blast zone — la vitesse sortante est annulée au clamp,
      // jamais de suicide par téléport. Arrivée vulnérable : seule
      // l'invulnérabilité du trajet (def.invuln) couvre l'arrivée.
      const sx = f.x, sy = f.y;
      particles.burst(f.x, f.y - 46, f.color, 18, 300);
      const dx = (f._tpX ?? 0), dy = (f._tpY ?? -1);
      const len = Math.hypot(dx, dy) || 1;
      const rawX = f.x + dx / len * def.distance;
      const rawY = f.y + dy / len * def.distance;
      f.x = clamp(rawX, BLAST.left + 40, BLAST.right - 40);
      f.y = clamp(rawY, BLAST.top + 40, BLAST.bottom - 40);
      const arrival = def.arrivalSpeed ?? 160;
      f.vx = dx / len * arrival; f.vy = dy / len * arrival;
      if (f.x !== rawX && Math.sign(f.vx) === Math.sign(dx)) f.vx = 0;
      if (f.y !== rawY && Math.sign(f.vy) === Math.sign(dy)) f.vy = 0;
      if (Math.abs(dx) > 0.3) f.facing = Math.sign(dx);
      f.onGround = false; f.fastFalling = false;
      if (def.invuln) f.invuln = Math.max(f.invuln, def.invuln);
      spawnArc(f, [[sx, sy - 52], [f.x, f.y - 52]], { width: 4, life: 0.24 });
      particles.burst(f.x, f.y - 46, f.color, 18, 300);
      break;
    }
    case 'pillar': {
      // Pilier de pierre rapproché (offset 110 -> 72, largeur 64) : la boîte
      // 40..104 couvre le bout portant, alignée sur le visuel (D12).
      const isStone = f.element === 'terre' && dirKey === 'forward';
      const px = f.x + f.facing * (isStone ? 72 : (def.offsetX || 0));
      game.effects.push({ ...base, type: 'pillar', x: px, y: f.y, w: isStone ? 64 : (def.width || 54),
        h: def.height || 150, life: def.duration || 0.5, hitOnce: true, riseTime: def.riseTime ?? 0,
        damage: def.damage, knockback: def.knockback, angle: def.angle });
      if (def.recovery) { f.vy = -def.riseVel; f.vx = clamp(f.vx, -def.driftSpeed, def.driftSpeed); }
      break;
    }
    case 'trap':
      game.effects.push({ ...base, type: 'trap', x: f.x, y: f.y, w: def.width || 260, h: 26,
        life: def.trapDuration || 4, trap: true, hitDone: false,
        frictionScale: def.frictionScale ?? 0.18 });
      break;
    case 'object': { // objet persistant déclaratif (mèche, piège, balise…)
      let spec = def.object || def.spawnObject || {};
      // Nœud de marée / Vortex : la variante chargée scale son objet selon le
      // maintien au-delà du seuil (0,35 s = min, 1,2 s = max), comme le
      // cône du Souffle. L'aspiration démarre au relâchement (le système
      // de charge gèle l'attaque, aucun spawn pendant le maintien).
      if (def.chargeScaleObject && f.attack?.variant) {
        const hold = f.attack.holdT ?? CHARGE.neutralThreshold;
        const r = clamp((hold - CHARGE.neutralThreshold)
          / (CHARGE.maxHold - CHARGE.neutralThreshold), 0, 1);
        spec = { ...spec };
        for (const [k, [lo, hi]] of Object.entries(def.chargeScaleObject)) {
          spec[k] = lo + (hi - lo) * r;
        }
        if (spec.fuse != null) spec.duration = spec.fuse + 0.35;
      }
      spawnObject(f, resolveOffsets(f, spec));
      break;
    }
    case 'surface': // surface de friction déclarative (flaque, glace…)
      spawnSurface(f, { x: f.x + f.facing * ((def.surface || def.spawnSurface || {}).offsetX || 0),
        y: f.y, ...(def.surface || def.spawnSurface || {}) });
      break;
    case 'grapple': { // lasso : ancre plateforme ou adversaire, pendule
      const hooked = spawnGrapple(f, def);
      // Repli documenté (récupération lasso) : hors de portée des bords
      // en l'air, le fouet liquide se replie en impulsion diagonale vers
      // l'axe tenu (sinon facing) et rend la récupération : un second
      // lasso, à portée cette fois, peut accrocher. Au sol, whiff sec.
      if (!hooked && def.fallbackImpulse && !f.onGround) {
        const dir = Math.abs(f._axisX || 0) > 0.3
          ? Math.sign(f._axisX) : f.facing;
        f.vx = dir * (def.fallbackImpulse.vx || 560);
        f.vy = -(def.fallbackImpulse.vy || 720);
        f.fastFalling = false;
        f.recoveryLeft = 1; // la récupération n'est pas consommée au whiff
        particles.burst(f.x, f.y - 30, f.color, 20, 340);
        playAt('swingHeavy', f);
      }
      break;
    }
    case 'deflect': // fenêtre de déviation : rien à spawner, voir
      particles.burst(f.x, f.y - 52, f.color, 14, 260); // resolveDeflect
      break;
    case 'counter': // Contre-ignition / Garde de schiste : posture,
      // la riposte part de applyHit (primitive 15a). Momentum coupé.
      f.vx *= 0.2;
      particles.burst(f.x, f.y - 52, f.color, 16, 260);
      break;
    case 'stall': // Décrochage sous le vent : recul + chute franche.
      // Invulnérabilité = ressource de mouvement aérien en l'air
      // (répétition : recul/chute seuls, pas de chaîne d'i-frames).
      const stallBoost = consumeAirMove(f, f.attack);
      f.vx = -f.facing * (def.retreatSpeed ?? 380);
      if (!f.onGround) { f.vy = Math.max(f.vy, def.dropVel ?? 520); f.fastFalling = false; }
      if (def.invuln && stallBoost) f.invuln = Math.max(f.invuln, def.invuln);
      particles.burst(f.x, f.y - 46, f.color, 18, 320);
      break;
    case 'doubleDash': {
      consumeAirMove(f, f.attack); // voir AIR : montée une fois par phase
      // Double impulsion : phase 1 ici, fenêtre + phase 2 dans
      // manageDoubleDash. Total étendu pour couvrir les deux temps.
      const startup = def.startup ?? 0.1, dur = def.duration ?? 0.2;
      const window = (typeof def.doubleDash === 'object' ? def.doubleDash.window : null)
        ?? def.window ?? 0.28;
      let dirX = f.facing, dirY = 0;
      if (def.omni && Math.hypot(f._axisX || 0, f._axisY || 0) > 0.4) {
        const qx = f._axisX > 0.35 ? 1 : f._axisX < -0.35 ? -1 : 0;
        const qy = f._axisY > 0.35 ? 1 : f._axisY < -0.35 ? -1 : 0;
        const l = Math.hypot(qx, qy) || 1;
        dirX = qx / l; dirY = qy / l;
        if (qx) f.facing = qx;
      }
      f.attack.doubleDash = { phase: 1, dirX, dirY, window, neutralSeen: false };
      f.attack.dashHit = true; f.attack.dashActive = false;
      f.attack.dashStartX = f.x; f.attack.dashStartY = f.y;
      f.attack.dashStopped = false;
      f.attack.totalOverride = startup + dur + window + dur + (def.recovery ?? 0.3);
      f.vx = dirX * (def.speed ?? 760); f.vy = dirY * (def.speed ?? 760);
      if (def.invuln) f.invuln = Math.max(f.invuln, def.invuln);
      particles.burst(f.x, f.y - 46, f.color, 16, 300);
      break;
    }
    case 'zone':
    default:
      game.effects.push({ ...base, type: f.element === 'air' && dirKey === 'down' ? 'tornado' : 'zone',
        x: f.x, y: f.y - (def.height ? def.height / 2 : 40), radius: def.radius || 110,
        h: def.height || 90, life: def.duration || 0.4, hitOnce: true, facing: f.facing,
        damage: def.damage, knockback: def.knockback, angle: def.angle, bothSides: def.bothSides });
      particles.burst(f.x, f.y - 30, f.color, 22, 340);
      break;
  }
  // Déclaratif transverse : un spécial quelconque peut aussi poser un
  // objet/surface (ex. zone + mèche, dash + traînée de surface).
  if (def.kind !== 'object' && def.kind !== 'surface') spawnFromDef(f, def);
  // Balise-relais Foudre : tout spécial électrique (étincelle, double
  // impulsion, arc de retour) crée la ligne personnage-balise ; la
  // pose de la balise et l'Exécution a déjà son propre arc.
  if (def.kind !== 'object' && def.kind !== 'surcharge') relayLine(f, 'special');
  void foe;
}
// Bélier pyrotechnique : explosion à la fin de la propulsion. Une seule
// touche par activation : si la ruée a déjà touché/bloqué/été esquivée,
// l'explosion est visuelle ; sinon elle couvre le point d'arrivée.
// Recul propre ensuite : le whiff se punit.
function spawnEndExplosion(f, at) {
  const def = at.def, ex = def.endExplosion;
  game.effects.push({ owner: f.playerIndex, element: f.element, color: f.color,
    color2: f.color2, glow: f.glow,
    def: { ...def, damage: ex.damage, knockback: ex.knockback, angle: ex.angle },
    type: 'explosion', x: f.x + f.facing * 34, y: f.y - 46,
    radius: ex.radius, h: ex.height, life: 0.3, age: 0, hitOnce: true,
    hitDone: !!at.hitDone, facing: f.facing, damage: ex.damage,
    knockback: ex.knockback, angle: ex.angle, damageMul: 1, damageBonus: 0 });
  particles.burst(f.x + f.facing * 34, f.y - 46, f.color, 28, 440);
  playAt('explosion', f.x);
  addTrauma(0.438);
  f.vx = -f.facing * (ex.recoil || 0);
  at.dashHit = false;
}
function startUlt(f) {
  if (!settings.ults || f.ultGauge < ULT_MAX || f.ulting > 0) return;
  materializeSpawn(f);
  const def = ELEMENTS[f.element].ult;
  f.ultGauge = 0; f.ulting = def.duration + def.startup;
  f._ultJournal = { hit: false };
  f.state = 'ult'; f.stateTime = 0;
  // D5 : état d'attaque dédié verrouillant le lanceur pendant le startup
  // (ni course, ni attaque, ni bouclier, ni saut ; un coup reçu annule).
  f.attack = { kind: 'ult', def, key: 'ult', t: 0, hitDone: true, spawned: false,
    totalOverride: def.startup ?? 0.4 };
  f.attackAnim = def.anim || 'ult'; f.attackProgress = 0; f.attackPhase = 'startup'; f.charge = 0; f.chargeState = null;
  setAttackTiming(f, def, def.startup ?? 0.4);
  announce(def.name.toUpperCase(), 800);
  playAt('ult-' + f.element, f); addTrauma(0.438); // signature ultime
  particles.burst(f.x, f.y - 60, f.color, 42, 460);
  // Le startup retarde réellement le spawn ; un coup reçu pendant cette
  // fenêtre annule l'ultime (jauge perdue, contre-jeu possible).
  f._ultPending = { def, t: def.startup ?? 0 };
  updateHud();
}
function spawnUlt(f, def) {
  const base = { owner: f.playerIndex, element: f.element, color: f.color, color2: f.color2, glow: f.glow, def, age: 0, hitDone: false, damageMul: 1, damageBonus: 0, ult: true, ultUid: (game._ultSeq = (game._ultSeq || 0) + 1) };
  const foe = game.fighters[1 - f.playerIndex];
  switch (def.pattern) {
    case 'meteors': case 'boulders':
      game.effects.push({ ...base, type: 'spawner', life: def.duration, count: def.count, spawned: 0, interval: def.duration / def.count, tick: 0 });
      break;
    case 'tsunami': {
      // Raz-de-marée : direction choisie pendant le startup (axe
      // horizontal tenu), sinon facing au lancement.
      const dir = Math.abs(f._axisX || 0) > 0.4
        ? Math.sign(f._axisX) : f.facing;
      f.facing = dir;
      game.effects.push({ ...base, type: 'wave', x: f.x + dir * (def.width * 0.55 - 12), y: f.y, vx: def.speed * dir,
        facing: dir, w: def.width, h: def.height, life: def.life, tick: 0, ult: true });
      break;
    }
    case 'glacier': {
      // Glacier : vague de glace au sol, direction choisie pendant
      // le startup (axe horizontal tenu, sinon facing), surfaces
      // gelées et cristaux surgissants sur son trajet (voir
      // updateEntities), brisure finale projetante.
      const dir = Math.abs(f._axisX || 0) > 0.4
        ? Math.sign(f._axisX) : f.facing;
      f.facing = dir;
      const gy = groundAt(f.x, f.y) ?? f.y;
      game.effects.push({ ...base, type: 'wave', x: f.x + dir * (def.width * 0.55 - 12), y: gy,
        vx: def.speed * dir, facing: dir, w: def.width, h: def.height,
        life: def.life, tick: 0, ult: true });
      addTrauma(0.500);
      break;
    }
    case 'ouragan': {
      // Ouragan : cyclone mobile né sur le lanceur, direction initiale
      // = axe horizontal tenu sinon facing ; orientation légère à
      // l'axe pendant sa vie (voir ultZone), soulève et transporte.
      const dir = Math.abs(f._axisX || 0) > 0.4
        ? Math.sign(f._axisX) : f.facing;
      game.effects.push({ ...base, type: 'tornado',
        x: f.x + dir * 30, y: -def.height / 2 + 10,
        vx: dir * (def.speed || 235), facing: dir,
        radius: def.radius, h: def.height,
        life: def.duration, tick: 0, ultZone: true });
      break;
    }
    case 'cyclone': case 'blizzard':
      game.effects.push({ ...base, type: def.pattern === 'cyclone' ? 'tornado' : 'blizzard',
        x: def.pattern === 'cyclone' ? 0 : f.x, y: def.pattern === 'cyclone' ? -def.height / 2 : -80,
        radius: def.radius, h: def.height,
        life: def.duration, tick: 0, ultZone: true });
      break;
    case 'phenix': {
      // Phénix : comète dirigée vers la position de l'adversaire au
      // départ (visée figée), trajet borné à def.travel : pas de
      // traversée libre de l'arène, le lanceur voyage avec la comète.
      const sx = f.x, sy = f.y - 58;
      const tx = foe.x, ty = foe.y - 46;
      let dx = tx - sx, dy = ty - sy;
      const dist = Math.hypot(dx, dy) || 1;
      dx /= dist; dy /= dist;
      const travel = Math.min(def.travel || 580, Math.max(200, dist));
      const endX = clamp(sx + dx * travel, BLAST.left + 70, BLAST.right - 70);
      let endY = clamp(sy + dy * travel, BLAST.top + 90, BLAST.bottom - 70);
      if (foe.onGround) endY = Math.min(endY, foe.y - 58); // arrivée pieds au sol
      const realTravel = Math.hypot(endX - sx, endY - sy) || 1;
      const ux = (endX - sx) / realTravel, uy = (endY - sy) / realTravel;
      game.effects.push({ ...base, type: 'phenix', x: sx, y: sy,
        vx: ux * (def.speed || 1020), vy: uy * (def.speed || 1020),
        facing: ux >= 0 ? 1 : -1, radius: def.radius || 56,
        life: realTravel / (def.speed || 1020), hitOnce: false,
        _cometHit: false, endX, endY, ult: true });
      f.vx = ux * (def.speed || 1020); f.vy = uy * (def.speed || 1020);
      f.onGround = false; f.facing = ux >= 0 ? 1 : -1;
      break;
    }
    case 'rupture': {
      // Rupture tectonique : sol fracturé autour du lanceur, plaques
      // soulevées en séquence (voir updateEntities) qui projettent
      // en hauteur puis retombent (plateformes temporaires brèves).
      const centerX = clamp(f.x, -360, 360);
      const baseY = groundAt(centerX, f.y) ?? 0;
      game.effects.push({ ...base, type: 'rupture', x: centerX, y: baseY,
        w: (def.count || 5) * (def.spacing || 155), h: 24,
        life: def.duration, count: def.count || 5, spawned: 0,
        interval: def.interval || 0.17, tick: 0, facing: f.facing });
      addTrauma(0.500);
      break;
    }
    case 'lightningStrikes':
      game.effects.push({ ...base, type: 'strikes', life: def.duration, count: def.count, spawned: 0,
        interval: def.strikeInterval, tick: 0, targetX: foe.x });
      break;
    case 'reseauOrage': {
      // Réseau d'orage : marque posée au spawn (gardes D10 : ni sur
      // bouclier, ni en i-frames d'esquive, ni invulnérable), puis
      // télégraphie visible avant la décharge (voir updateEntities).
      if (canAffect(foe)) {
        const dur = statusDuration(def.mark) || 5;
        foe.marked = Math.max(foe.marked || 0, dur);
        foe.markedTotal = dur; foe.markedBy = f.playerIndex;
        foe._statusEvent = { type: 'marked', t: game.time };
        particles.burst(foe.x, foe.y - 70, '#facc15', 16, 300);
      }
      game.effects.push({ ...base, type: 'reseau-orage', x: f.x, y: f.y - 54,
        radius: 60, w: 120, h: 120, life: (def.telegraph ?? 0.38) + 0.32,
        telegraph: true, telegraphT: def.telegraph ?? 0.38, discharged: false,
        points: reseauPoints(f, foe, baliseOf(f)), hitDone: false });
      break;
    }
  }
  updateHud();
}

// Plateformes dynamiques : mur de glace (interaction gel de vague).
// src = identité stable du mur (l'objet plateforme est recréé à chaque
// appel), pour cibler l'immunité de descente sur la seule plateforme
// traversée.
function allPlatforms() {
  const walls = game.effects.filter(e => e.iceWall && e.life > 0)
    .map(e => ({ x: e.x - e.w / 2, y: e.y - e.h, w: e.w, iceWall: true, src: e }));
  // Plateformes temporaires créées (rocher-marche, plaque, disque) :
  // fines, solides par le dessus, traversables par le bas (descente).
  const temps = (game.objects || []).filter(o => o.platform && o.life > 0)
    .map(o => ({ x: o.x - o.w / 2, y: o.y - o.h / 2, w: o.w,
      tempPlatform: true, src: o }));
  return (walls.length || temps.length) ? [...PLATFORMS, ...walls, ...temps] : PLATFORMS;
}
// La plateforme traversée est-elle celle en immunité de re-collision ?
const dropImmune = (f, p) => !p.main && f.dropThrough > 0
  && (p.src ?? p) === f._dropPlatform;
function platformUnder(f, prevY) {
  for (const p of allPlatforms()) {
    if (f.x < p.x - 8 || f.x > p.x + p.w + 8) continue;
    if (prevY <= p.y + 1 && f.y >= p.y) {
      if (dropImmune(f, p)) continue;
      return p;
    }
  }
  return null;
}
function standingPlatform(f) {
  if (!f.onGround) return null;
  return allPlatforms().find(p => Math.abs(f.y - p.y) < 2
    && f.x >= p.x - 8 && f.x <= p.x + p.w + 8) || null;
}
// Démarrage d'esquive (sol ou air, voir DODGE) : direction figée,
// profil de vitesse appliqué chaque pas dans le bloc mouvement.
// Plancher de momentum : composante d'entrée projetée sur la direction
// choisie (sol : vx seule ; air : vecteur complet), bornée [0, plafond].
function startDodge(f, kind, dirX, dirY) {
  if (f.grapple) releaseGrapple(f); // esquive = lâcher la corde
  f.dodgeKind = kind;
  f.dodgeDirX = dirX; f.dodgeDirY = dirY;
  f.dodgeTotal = dodgeTotalOf(kind);
  const entry = kind === 'air' ? f.vx * dirX + f.vy * dirY : f.vx * dirX;
  f.dodgeFloor = clamp(entry, 0,
    kind === 'air' ? DODGE.floorCapAir : DODGE.floorCapGround);
  f.dodgeTime = 0.0001; f.dodgeCooldown = DODGE.cooldown;
  f.nextComboStep = 0; f.comboWindow = 0; f.comboQueued = false;
  f.dashTime = 0; f.skidTime = 0;
  if (kind === 'air') {
    f.airDodgeLeft--;
    f.jumpHold = false; f._tapJumpHold = false; f.fastFalling = false;
  }
  const speed = dodgeSpeedAt(kind, 0, f.dodgeFloor);
  f.vx = dirX * speed; if (kind === 'air') f.vy = dirY * speed;
  f.state = 'dodge'; f.stateTime = 0;
  playAt('dodge', f);
}
// Décrochage du bord sans option de remontée (coup, grab, trump,
// lâcher, timeout) : l'appelant pose vitesses et état ensuite.
function detachLedge(f, lock) {
  f.ledge = null;
  f._ledgeLock = Math.max(f._ledgeLock || 0, lock || 0);
}
// Accroche automatique façon Smash, bords de la principale seulement.
// Conditions (toutes requises) : en l'air, vivant, non saisi, pas déjà
// suspendu, pas en hitstun/stun/gel, pas d'ultime en cours, pas de
// grappin, pas d'attaque — sauf spécial haut (récupération) en cours,
// qui accroche et s'annule ; esquive aérienne acceptée (elle s'annule).
// Bas non maintenu (axe Y <= 0,55) et axe non poussé franchement vers
// l'extérieur (> 0,65 bloque : on choisit de ne pas accrocher).
// Zone : de 10 px dedans à 62 px dehors du bord, pieds entre +6 et
// +96 sous le dessus (+6 évite l'accroche en sortant de scène au sol ;
// spécial haut : jusqu'à -36). Vitesse : chute ou montée lente
// (vy >= -140) hors récupération, jamais de chute > 980 ni d'éjection
// vers l'extérieur > 520 px/s (le hitstun bloque déjà l'éjection).
// Orientation : facing vers l'arène, ou axe vers l'arène > 0,35, ou
// vitesse vers l'arène > 120 px/s. Un seul suspendu par bord : si
// l'adversaire occupe le bord depuis >= 0,10 s, ledge trump — il est
// éjecté vers l'extérieur/haut (280/-330), invulnérabilité plafonnée
// à 0,10 s, ré-accroche bloquée 0,35 s, ressources non rechargées ;
// avant 0,10 s d'occupation, l'accroche est refusée (pas de trump
// d'ordre de mise à jour dans la même frame). À l'accroche : snap
// suspendu, vitesses nulles, facing vers l'arène, double saut /
// esquive aérienne / récupération rechargés, buffers effacés,
// invulnérabilité décroissante par accroche sans sol (LEDGE).
function tryLedgeGrab(f, inp) {
  if (f.dead || f.onGround || f.ledge || f.grabbedBy !== null) return false;
  if (f.hitstun > 0 || f.stun > 0 || f.frozen > 0) return false;
  if (f.ulting > 0 || f._ultPending || f._pendingThrow || f.grapple) return false;
  if ((f._ledgeLock || 0) > 0) return false;
  const recovery = f.attack?.kind === 'special' && f.attack.dirKey === 'up';
  if (f.attack && !recovery) return false;
  if (inp.axisY > LEDGE.axis) return false; // bas maintenu : on passe
  if (f.vy > 980) return false;
  if (!recovery && f.vy < -140) return false;
  const main = PLATFORMS[0];
  for (const side of [-1, 1]) {
    const edgeX = side < 0 ? main.x : main.x + main.w;
    const out = (f.x - edgeX) * side;
    if (out < LEDGE.grabOutMin || out > LEDGE.grabOutMax) continue;
    const top = recovery ? LEDGE.grabTopRecovery : LEDGE.grabTop;
    if (f.y < main.y + top || f.y > main.y + LEDGE.grabBottom) continue;
    if (f.vx * side > 520) continue; // éjecté vers l'extérieur
    if (inp.axisX * side > 0.65) continue; // poussé vers l'extérieur
    const toward = f.facing === -side || inp.axisX * -side > 0.35
      || f.vx * -side > 120;
    if (!toward) continue;
    const foe = game.fighters[1 - f.playerIndex];
    if (foe && !foe.dead && foe.ledge && foe.ledge.side === side) {
      if (foe.ledge.time < LEDGE.trumpMinTime) return false;
      detachLedge(foe, LEDGE.trumpLock);
      foe.vx = side * 280; foe.vy = -330; foe.onGround = false;
      foe.invuln = Math.min(foe.invuln, 0.10);
      foe.state = 'fall'; foe.stateTime = 0;
      particles.burst(edgeX, main.y - 20, foe.color, 12, 240);
      playAt('dodge', foe);
    }
    clearAttack(f);
    f.dodgeTime = 0;
    f._ledgeGrabs = (f._ledgeGrabs || 0) + 1;
    const granted = LEDGE.invulnTable[
      Math.min(f._ledgeGrabs - 1, LEDGE.invulnTable.length - 1)];
    f.invuln = Math.max(f.invuln, granted);
    f.x = edgeX + side * LEDGE.hangOut;
    f.y = main.y + LEDGE.hangY;
    f.vx = 0; f.vy = 0; f.onGround = false; f.facing = -side;
    resetAirResources(f);
    f.fastFalling = false; f.jumpHold = false; f._tapJumpHold = false;
    f.shielding = false; f.crouching = false; f.crouchAmount = 0;
    f.landingLag = 0; f.landingLagTotal = 0; f.dashTime = 0; f.skidTime = 0;
    f.inputBuffer = {}; f.jumpBuffer = 0; f._jumpTap = false;
    f.ledge = { side, x: edgeX, y: main.y,
      hangX: f.x, hangY: f.y, time: 0,
      invuln: granted, invulnLeft: granted };
    f.state = 'ledge'; f.stateTime = 0;
    syncTapLatch(f, inp);
    particles.spawn(edgeX, main.y - 4, {
      count: 5, color: '#a8b6cc', shape: 'smoke',
      angle: side > 0 ? -0.4 : Math.PI + 0.4, spread: 0.6,
      speed: 80, life: 0.3, size: 4, gravity: -40, drag: 2.2,
    });
    playAt('land', f);
    return true;
  }
  return false;
}
// Suspension au bord : position stable épinglée, options après le
// grab lag de 0,14 s. Priorité : lâcher (bas ou arrière, axe > 0,55)
// > saut (bouton saut pressé/bufferisé, pas le tap jump stick) >
// attaque (pressée/bufferisée : remontée + légère avant, non
// chargeable) > roulade (esquive ou bouclier pressé, ou esquive
// bufferisée : remontée + roulade vers l'arène) > remontée normale
// (haut ou avant, axe > 0,55 — au clavier, haut = bouton saut, donc
// saut de bord ; la remontée normale se fait à l'avant). Timeout
// 3,0 s = lâcher forcé. Chaque sortie efface buffers et verrouille
// le tap jump sur l'axe courant (pas de double saut parasite).
function updateLedge(f, inp, dt, busy) {
  const ledge = f.ledge;
  const side = ledge.side;
  ledge.time += dt;
  ledge.invulnLeft = Math.max(0, Math.min(f.invuln, ledge.invuln));
  f.x = ledge.hangX; f.y = ledge.hangY;
  f.vx = 0; f.vy = 0; f.onGround = false; f.facing = -side;
  f.shielding = false; f.crouching = false;
  f.crouchAmount = Math.max(0, (f.crouchAmount || 0) - dt / CROUCH.exitTime);
  const hb = hurtbox(f); f.hurtW = hb.w; f.hurtH = hb.h;
  f.state = 'ledge';
  if (f.hitstun > 0 || f.stun > 0 || f.frozen > 0) {
    detachLedge(f, LEDGE.hitLock); // filet : applyHit décroche déjà
    f.state = 'hurt'; f.stateTime = 0;
    return;
  }
  const exit = () => {
    f.ledge = null;
    f.inputBuffer = {}; f.jumpBuffer = 0; f._jumpTap = false;
    syncTapLatch(f, inp);
  };
  const drop = (lock, vx, vy) => {
    exit();
    f._ledgeLock = Math.max(f._ledgeLock || 0, lock);
    f.invuln = Math.min(f.invuln, 0.08);
    f.vx = vx; f.vy = vy; f.onGround = false;
    f.state = 'fall'; f.stateTime = 0;
  };
  if (ledge.time >= LEDGE.maxHang) { drop(0.5, side * 60, 60); return; }
  if (busy || ledge.time < LEDGE.lock) return;
  const pressed = inp.pressed || {};
  if (inp.axisY > LEDGE.axis || inp.axisX * side > LEDGE.axis) {
    drop(LEDGE.regrabLock, side * 90, 40); return;
  }
  if (pressed.jump || (f.jumpBuffer > 0 && !f._jumpTap)) {
    exit();
    f.invuln = Math.max(f.invuln, LEDGE.jumpInvuln);
    f.vx = -side * 260;
    f.vy = -ELEMENTS[f.element].physics.jumpVel * 0.95;
    f.onGround = false; f.fastFalling = false;
    f.state = 'jump'; f.stateTime = 0;
    playAt('jump', f);
    return;
  }
  if (pressed.attack || f.inputBuffer.attack) {
    exit();
    f.x = ledge.x - side * 44; f.y = ledge.y;
    f.vx = 0; f.vy = 0; f.onGround = true; f.facing = -side;
    f.invuln = Math.max(f.invuln, LEDGE.attackInvuln);
    f.cooldowns.attack = 0;
    startCommonAttack(f, { axisX: -side, axisY: 0, held: inp.held, pressed: {} });
    if (f.attack) f.attack.chargeable = false;
    return;
  }
  if (pressed.dodge || pressed.shield || f.inputBuffer.dodge) {
    exit();
    f.x = ledge.x - side * 44; f.y = ledge.y;
    f.vx = 0; f.vy = 0; f.onGround = true; f.facing = -side;
    f.invuln = Math.max(f.invuln, LEDGE.rollInvuln);
    startDodge(f, 'ground', -side, 0);
    return;
  }
  if (inp.axisY < -LEDGE.axis || inp.axisX * -side > LEDGE.axis) {
    exit();
    f.x = ledge.x - side * 44; f.y = ledge.y;
    f.vx = 0; f.vy = 0; f.onGround = true; f.facing = -side;
    f.invuln = Math.max(f.invuln, LEDGE.getupInvuln);
    f.landingLag = LEDGE.getupLag; f.landingLagTotal = LEDGE.getupLag;
    f.state = 'idle'; f.stateTime = 0;
    playAt('land', f);
    return;
  }
}
// Descente à travers une plateforme fine (jamais la principale : les
// appelants filtrent p.main). Momentum horizontal conservé, chute
// normale : l'appui bas qui déclenche ne vaut pas chute rapide, il faut
// relâcher puis ré-appuyer bas en l'air pour chuter vite.
function startDropThrough(f, p) {
  f._dropPending = null;
  f.crouching = false;
  f.dropThrough = DROP.immunity;
  f._dropPlatform = p.src ?? p;
  f.onGround = false; f.y += 4; f.vy = 0;
  f.coyote = 0; f.jumpBuffer = 0; f._jumpTap = false; f.jumpHold = false; f._tapJumpHold = false; f.fastFalling = false;
  f._dropFastFallLatch = true; f._dropLatchRelease = 0; f._dropJumpGrace = DROP.jumpGrace;
  f.dashTime = 0; f.skidTime = 0;
  particles.spawn(f.x, f.y - 3, {
    count: 4, color: '#a8b6cc', shape: 'smoke', angle: Math.PI / 2,
    spread: 0.9, speed: 70, life: 0.3, size: 4, gravity: -40, drag: 2.2,
  });
}
function groundAt(x, y) {
  let best = null;
  for (const p of allPlatforms()) {
    if (x >= p.x && x <= p.x + p.w && p.y >= y - 4 && (best === null || p.y < best)) best = p.y;
  }
  return best;
}
// Accroupissement : recalculé depuis les conditions à chaque pas, aucun
// verrou. Toute plateforme (principale et fines : tilt/maintien bas sur
// fine = accroupi, seul le flick/tap traverse, voir DROP), bas maintenu
// avec hystérésis, libre d'agir (busy = hitstun/stun/gel/shieldStun,
// plus attaque/esquive/bouclier/landing lag/ultime exclus). Pendant la
// fenêtre de décision digital (tap/maintien) on reste debout : l'accroupi
// ne commence qu'une fois le maintien confirmé, sans traversée tardive.
function refreshCrouch(f, inp, busy) {
  const axis = f.crouching ? CROUCH.releaseAxis : CROUCH.axis;
  f.crouching = !busy && !f.dead && f.grabbedBy === null && f.onGround
    && inp.axisY > axis && !inp.held.shield && !f.shielding
    && !f.attack && f.dodgeTime === 0 && f.landingLag <= 0
    && f.ulting <= 0 && !f._ultPending && !f._pendingThrow
    && !f._dropPending
    && !!standingPlatform(f);
  if (f.crouching) { f.dashTime = 0; f.skidTime = 0; }
  return f.crouching;
}
// Vitesse d'axe Y analogique (axe/s) mesurée sur DROP.flickWindow de
// recul dans l'historique du combattant. L'historique est alimenté à
// chaque pas dans updateFighter, quel que soit l'état.
function stickYVelocity(f, currentY) {
  const hist = f._axisYHist || [];
  if (!hist.length) return 0;
  const now = f._axisClock || 0;
  // Échantillon le plus proche de now - flickWindow (historique horodaté).
  let back = hist[0];
  for (const h of hist) {
    if (Math.abs(h.t - (now - DROP.flickWindow)) < Math.abs(back.t - (now - DROP.flickWindow))) back = h;
  }
  const span = Math.max(1 / 240, now - back.t);
  return (currentY - back.y) / span;
}
function updateFighter(f, inp, dt) {
  const el = ELEMENTS[f.element];
  const foe = game.fighters[1 - f.playerIndex];
  f._diAxis = inp.axisX; f._diAxisY = inp.axisY;
  f._axisX = inp.axisX; f._axisY = inp.axisY; // visée grappin/double dash
  f.stateTime += dt;
  advanceSpawn(f, dt); // visuel seul, jamais un verrou de contrôle
  // Tilt/flick/tap (voir DROP) : fronts suivis dans tous les états
  // (mort, saisi, attaque, bouclier…) : un bas pressé pendant un état
  // engagé puis maintenu ne déclenchera pas de descente à la sortie de
  // l'état, il accroupira. Stick : vitesse d'axe analogique mesurée sur
  // l'historique horodaté. Digital (clavier/croix) : front d'appui, la
  // décision tap/maintien se joue dans le bloc canAct. Entrées sans
  // champs dédiés (IA, mannequin) : axisY vaut axe analogique, un
  // passage instantané à 1 est donc un flick.
  const stickY = inp.stickAxisY ?? inp.axisY;
  const digitalDown = !!inp.downDigital;
  f._axisClock = (f._axisClock || 0) + dt;
  f._axisYHist = (f._axisYHist || []).filter(h => h.t >= f._axisClock - DROP.flickWindow - dt);
  f._stickYVel = stickYVelocity(f, stickY);
  f._axisYHist.push({ y: stickY, t: f._axisClock });
  const flickFront = !digitalDown && stickY > DROP.axis
    && (f._prevStickY ?? 0) <= DROP.axis && f._stickYVel > DROP.flickSpeed;
  const digitalFront = digitalDown && !f._prevDigitalDown;
  f._prevStickY = stickY;
  f._prevDigitalDown = digitalDown;
  f._prevAxisY = inp.axisY;
  const prevAxisX = f._prevAxisX ?? 0;
  f._prevAxisX = inp.axisX;
  for (const k of ['hitstun', 'stun', 'frozen', 'freezeImmune', 'slow', 'burn', 'invuln', 'shieldStun', 'dodgeCooldown', 'coyote', 'jumpBuffer', 'dropThrough', '_dropJumpGrace', 'ulting', 'diTime', 'wet', 'marked', 'hitFlash', '_ledgeLock', '_techWindow']) {
    if (f[k] > 0) f[k] = Math.max(0, f[k] - dt);
  }
  if (f.wet <= 0) { f.wet = 0; f.wetBy = null; }
  if (f.marked <= 0) { f.marked = 0; f.markedBy = null; }
  // Grappin : timeout = relâche avec momentum conservé.
  if (f.grapple) {
    f.grapple.t += dt;
    // Treuil liquide (lasso) : la corde se raccourcit, le pendule
    // remonte vers l'ancre au lieu de plonger sous la blast zone.
    if (f.grapple.reelSpeed) {
      f.grapple.length = Math.max(f.grapple.minLength || 90,
        f.grapple.length - f.grapple.reelSpeed * dt);
    }
    if (f.grapple.t >= f.grapple.maxTime) releaseGrapple(f);
  }
  if (f.jumpBuffer <= 0) f._jumpTap = false; // buffer expiré : pas d'impulsion résiduelle
  if (f.dropThrough <= 0) f._dropPlatform = null;
  if (f.ulting <= 0 && !f._ultPending) flushUltJournal(f);
  f.cooldowns.attack = Math.max(0, f.cooldowns.attack - dt);
  f.cooldowns.special = Math.max(0, f.cooldowns.special - dt);
  // Jauge de gel : fond après 2 s sans gain ; cristaux visibles dès 60.
  if (f.freezeGauge > 0) {
    if (f.freezeGaugeDelay > 0) f.freezeGaugeDelay -= dt;
    else f.freezeGauge = Math.max(0, f.freezeGauge - 8 * dt);
    if (f.freezeGauge >= 60 && !f.dead && Math.random() < 0.35)
      particles.spawn(f.x, f.y - 60, { count: 1, color: '#bae6fd', speed: 40, life: 0.4, size: 4 });
  }
  if (f.burn > 0) { f.percent += f.burnDps * dt; if (Math.random() < 0.35) particles.spawn(f.x, f.y - 60, { count: 1, color: '#fb923c', speed: 60, life: 0.4, size: 5 }); }
  if (f.shieldRegenDelay > 0) f.shieldRegenDelay -= dt;
  else if (!f.shielding) f.shieldHp = Math.min(60, f.shieldHp + 14 * dt);
  if (f.dead) {
    f.crouching = false; f.crouchAmount = 0;
    syncTapLatch(f, inp);
    f.respawn -= dt;
    if (f.respawn <= 0 && f.stocks > 0) {
      f.dead = false; f.x = 0; f.y = -340; f.vx = 0; f.vy = 0; f.percent = 0;
      f.burn = 0; f.burnDps = 0; f.slow = 0; f.slowFactor = 1; f.frozen = 0; f.freezeImmune = 0;
      f.wet = 0; f.wetBy = null; f.marked = 0; f.markedBy = null; f.grapple = null;
      f._landObjectPending = null;
      f.freezeGauge = 0; f.freezeGaugeDelay = 0; f._ultCapId = null; f._ultCapTotal = 0;
      f.stun = 0; f.hitstun = 0; f.shieldStun = 0; f.shielding = false; f.dodgeTime = 0;
      f.ledge = null; f._ledgeGrabs = 0; f._ledgeLock = 0;
      f.ulting = 0; f.cooldowns = { attack: 0, special: 0 }; f.landing = 0; f.landingTime = 0;
      f.landingLag = 0; f.landingLagTotal = 0; f.skidTime = 0; f.dashTime = 0; f.dashDir = 0;
      f.crouching = false; f.crouchAmount = 0;
      f.jumpHold = false; f._tapJumpHold = false; f._jumpTap = false; f.jumpHeldTime = 0; f.fastFalling = false;
      resetAirResources(f); f._techWindow = 0; f._landingNoCancel = false; f.dropThrough = 0;
      f._dropPlatform = null; f._dropFastFallLatch = false; f._dropJumpGrace = 0;
      clearAttack(f);
      f.nextComboStep = 0; f.comboWindow = 0; f.comboQueued = false; f.inputBuffer = {}; f.jumpBuffer = 0;
      f.diTime = 0; f.grabbedBy = null; f.hitbox = null;
      if (game.mode === 'training' && f.playerIndex === 1) f.percent = game.training.percent;
      f.invuln = spawnInvuln(f); f.shieldHp = 60; f.state = 'fall';
      startSpawn(f, 'respawn'); // position (0,-340), invuln = animation + chute
      updateHud();
    }
    return;
  }
  // Saisi par un attrapage : épinglé devant l'attrapeur, aucune action.
  if (f.grabbedBy !== null) {
    const grabber = game.fighters[f.grabbedBy];
    if (!grabber || grabber.dead || grabber.attack?.kind !== 'grab') {
      f.grabbedBy = null;
    } else {
      f.x = grabber.x + grabber.facing * 38;
      f.y = grabber.y; f.vx = 0; f.vy = 0; f.onGround = true;
      f.facing = -grabber.facing;
      f.state = 'grabbed'; f.shielding = false; f.crouching = false; f.crouchAmount = 0;
      syncTapLatch(f, inp);
      return;
    }
  }
  // Décroissance du buffer, de la fenêtre de combo et du signal d'atterrissage.
  for (const action of Object.keys(f.inputBuffer)) {
    f.inputBuffer[action].t -= dt;
    if (f.inputBuffer[action].t <= 0) delete f.inputBuffer[action];
  }
  if (f.comboWindow > 0) {
    f.comboWindow -= dt;
    if (f.comboWindow <= 0 && !f.attack) f.nextComboStep = 0;
  }
  if (f.landingTime > 0) {
    f.landingTime = Math.max(0, f.landingTime - dt);
    f.landing = f.landingStrength * (f.landingTime / 0.18);
  } else f.landing = 0;
  if (f.landingLag > 0) { f.landingLag = Math.max(0, f.landingLag - dt);
    if (f.landingLag <= 0) f._landingNoCancel = false; }
  if (f.skidTime > 0) f.skidTime = Math.max(0, f.skidTime - dt);
  if (f.dashTime > 0) f.dashTime = Math.max(0, f.dashTime - dt);
  f._downTimer = inp.axisY > 0.6 ? 0.15 : Math.max(0, (f._downTimer || 0) - dt);
  if (f._ultPending) {
    f._ultPending.t -= dt;
    if (f._ultPending.t <= 0) { const def = f._ultPending.def; f._ultPending = null; spawnUlt(f, def); }
  }
  captureBuffers(f, inp);
  // Tech d'atterrissage (voir AIR) : esquive pressée en hitstun
  // aérien arme la fenêtre et consomme l'appui (pas d'esquive
  // aérienne différée si le timing est raté).
  if (inp.pressed.dodge && !f.onGround && f.hitstun > 0 && f.frozen <= 0) {
    f._techWindow = AIR.techWindow;
    delete f.inputBuffer.dodge;
  }
  // Un appui directionnel bref pendant une attaque ou un bouclier ne doit pas
  // être perdu : l'intention de retournement s'applique dès que possible.
  if ((f.attack || f.shielding) && (inp.pressed.left || inp.pressed.right)) {
    f._faceIntent = inp.pressed.left ? -1 : 1;
  }
  const busy = f.hitstun > 0 || f.stun > 0 || f.frozen > 0 || f.shieldStun > 0;
  const slowMul = f.slow > 0 ? f.slowFactor : 1;
  // Suspendu au bord : position épinglée et options de remontée
  // (voir updateLedge). Les timers ci-dessus (invuln, statuts) et les
  // buffers ont déjà tourné ce pas ; rien d'autre ne s'applique.
  if (f.ledge) { updateLedge(f, inp, dt, busy); return; }

  // Annulation de charge (branche G) : bouclier (au sol) ou esquive
  // pressés pendant le maintien annulent sans frappe. L'esquive part
  // aussitôt via le buffer ; le bouclier ne se lève qu'après cancelLag
  // de vulnérabilité. La recharge d'un spécial annulé reste consommée.
  if (f.attack?.chargeable && !f.attack.released) {
    const dodgeCancel = inp.pressed.dodge && f.dodgeCooldown <= 0
      && (f.onGround || f.airDodgeLeft > 0);
    const shieldCancel = inp.pressed.shield && f.onGround && f.shieldHp > 0;
    if (dodgeCancel || shieldCancel) {
      if (f.attack.kind === 'common') f.cooldowns.attack = Math.min(f.cooldowns.attack, 0.12);
      clearAttack(f);
      if (shieldCancel && !dodgeCancel) {
        f.landingLag = CHARGE.cancelLag; f.landingLagTotal = CHARGE.cancelLag;
      }
      playAt('dodge', f);
    }
  }

  // Annulation de dash (Courant porteur) : saut/attaque/esquive
  // pressés pendant la fenêtre coupent le courant ; l'action
  // bufferisée part aussitôt dans le bloc canAct ci-dessous, avec le
  // momentum conservé. Un saut sans ressource (ni sol, ni coyote, ni
  // double saut) ou une esquive indisponible ne gaspillent pas
  // l'annulation. La recharge du spécial reste consommée.
  if (f.attack?.kind === 'special' && f.attack.spawned && f.attack.dashHit
      && f.attack.def.dashCancel && !busy) {
    const dc = f.attack.def.dashCancel;
    const tActive = f.attack.t - (f.attack.def.startup ?? 0.1);
    if (tActive >= (dc.after ?? 0) && tActive <= (dc.until ?? Infinity)) {
      // Patin de banquise : attackOnly = seule l'attaque interrompt
      // la glissade (ni saut, ni esquive : elle est engagée).
      const wantJump = !dc.attackOnly && f.jumpBuffer > 0
        && (f.onGround || f.coyote > 0 || f.jumpsLeft > 0);
      const wantAttack = !!f.inputBuffer.attack;
      const wantDodge = !dc.attackOnly && !!f.inputBuffer.dodge && f.dodgeCooldown <= 0
        && (f.onGround || f.airDodgeLeft > 0);
      if (wantJump || wantAttack || wantDodge) {
        clearAttack(f);
        f.cooldowns.attack = 0;
        f.vx *= 0.85; // momentum du courant conservé, légèrement freiné
        if (!f.onGround) f.vy = Math.min(f.vy, 40);
        particles.burst(f.x, f.y - 46, f.color, 14, 280);
        playAt('dodge', f);
      }
    }
  }

  // Attaque en cours
  if (f.attack) {
    const at = f.attack;
    // Charge : maintien mesuré depuis l'appui ; relâche avant la fin du
    // startup = tap intact, maintien au-delà = gel au point prêt,
    // auto-relâche à maxHold. Un coup reçu annule via applyHit (D1),
    // armure de la définition chargée exceptée.
    if (at.chargeable && !at.released) {
      if (inp.held[at.holdAction]) {
        at.holdT += dt;
        if (at.holdT >= CHARGE.maxHold) { at.holdT = CHARGE.maxHold; releaseCharge(f, at, true); }
      } else releaseCharge(f, at, false);
    }
    at.t += dt;
    const def = at.def;
    const startup = def.startup ?? 0.1, active = def.active ?? def.duration ?? 0.12;
    at.charging = !!(at.chargeable && !at.released && at.t >= startup);
    if (at.charging) at.t = startup; // gelée au point prêt, aucune hitbox
    at.variantReady = !!(at.neutralVariant && !at.released && at.holdT >= CHARGE.neutralThreshold);
    if (at.chargeable && !at.released) {
      at.chargeRatio = at.neutralVariant
        ? clamp(at.holdT / CHARGE.maxHold, 0, 1)
        : clamp((at.holdT - startup) / (CHARGE.maxHold - startup), 0, 1);
      // Signal de rendu : orbe croissante, variante distinguée dès le
      // seuil, tremblement à l'approche de la pleine charge.
      f.charge = at.neutralVariant
        ? (at.holdT < CHARGE.neutralThreshold
          ? 0.7 * at.holdT / CHARGE.neutralThreshold
          : 0.7 + 0.3 * (at.holdT - CHARGE.neutralThreshold) / (CHARGE.maxHold - CHARGE.neutralThreshold))
        : (at.charging ? 0.45 + 0.55 * at.chargeRatio : 0.45 * clamp(at.t / startup, 0, 1));
      f.chargeState = at.variantReady ? 'variant'
        : (at.charging && at.chargeRatio > 0.9 ? 'full' : 'charge');
    } else {
      f.chargeState = null;
      if (!at.chargeable) f.charge = 0;
    }
    const total = at.totalOverride ?? (startup + active + (def.recovery ?? 0.25));
    f.attackProgress = clamp(at.t / total, 0, 1);
    f.attackPhase = at.charging || at.t < startup ? 'startup'
      : at.t <= startup + active ? 'active' : 'recovery';
    f.attackTiming = { startup, active, total };
    // Le lunge est tenu pendant startup+active : le pas en avant ne s'écrase pas.
    // Sur le jab, frein de contact : on reste face à l'adversaire au lieu de
    // le traverser entre deux coups du combo.
    if (def.lunge && !at.charging && at.t <= startup + active) {
      let lungeSpeed = def.lunge * (at.t < startup ? 0.75 : 1);
      if (at.key === 'jab') {
        const gap = (foe.x - f.x) * f.facing;
        if (gap > -12 && gap < 58) lungeSpeed = Math.min(lungeSpeed, Math.max(0, (gap - 36) * 9));
      }
      f.vx = f.facing * Math.max(f.vx * f.facing, lungeSpeed);
      if (at.key === 'jab' && lungeSpeed < def.lunge * 0.5) f.vx = f.facing * lungeSpeed;
    }
    // Arc de retour : correction légère de direction UNE fois pendant
    // le startup (axe franc différent de la direction figée à
    // l'appui) ; les changements suivants sont ignorés.
    if (at.kind === 'special' && def.kind === 'teleport' && def.correctable
        && !at.spawned && !at._tpCorrected
        && Math.hypot(inp.axisX, inp.axisY) > 0.4) {
      const cur = Math.atan2(f._tpY ?? -1, f._tpX ?? 0);
      const want = Math.atan2(inp.axisY, inp.axisX);
      let diff = Math.abs(want - cur) % (Math.PI * 2);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff > 0.35) {
        f._tpX = inp.axisX; f._tpY = inp.axisY; at._tpCorrected = true;
        particles.burst(f.x, f.y - 46, f.color, 10, 220);
      }
    }
    if (at.kind === 'special' && !at.spawned && !at.charging && at.t >= startup) { at.spawned = true; spawnSpecial(f, def, at.dirKey); }
    // Réacteur inversé : poussée soutenue, direction verrouillée.
    if (at.thrustVy != null && !at.charging && at.t <= at.thrustUntil) {
      f.vx = at.thrustVx; f.vy = at.thrustVy; f.onGround = false;
    }
    // Bélier : explosion quand la distance est couverte ou l'actif fini.
    if (at.dashHit && !at.doubleDash && def.endExplosion && !at._endBoom
        && ((def.distance && Math.abs(f.x - (at.dashStartX ?? f.x)) >= def.distance)
          || at.t >= startup + active)) {
      at._endBoom = true; spawnEndExplosion(f, at);
    }
    if (at.doubleDash && !at.charging) manageDoubleDash(f, at, inp, dt);
    const inActive = !at.charging && ((at.t >= startup && at.t <= startup + active)
      || (at.doubleDash && at.dashActive));
    // Légère déclarative : objet/surface posé à l'ouverture de l'actif
    // (balayage givrant = surface courte, faille = objet piège…).
    if (inActive && at.kind === 'common' && !at._sideSpawned
        && (def.spawnObject || def.spawnSurface)) {
      at._sideSpawned = true; spawnFromDef(f, def);
    }
    // Balise-relais Foudre : la légère électrique crée la ligne
    // personnage-balise à l'ouverture de sa fenêtre active (une fois
    // par activation, recharge/plafond dans relayLine).
    if (inActive && at.kind === 'common' && !at._relayDone) {
      at._relayDone = true; relayLine(f, 'light');
    }
    // Dash (D8) : vitesse maintenue pendant l'actif, indépendamment de
    // l'axe ; la distance déclarée borne le déplacement.
    if (at.dashHit && !at.doubleDash && inActive && !at.dashStopped) {
      if (def.distance && Math.abs(f.x - (at.dashStartX ?? f.x)) >= def.distance) at.dashHit = false;
      else {
        // Patin de banquise : correction légère à l'axe — pousser
        // dans le sens accélère (plafond maxMul), pousser contre
        // freine (plancher minMul), axe neutre revient à la vitesse
        // de croisière. Jamais de retournement, facing inchangé.
        if (def.dashSteer) {
          const along = clamp((inp.axisX || 0) * f.facing, -1, 1);
          const cur = Math.max(Math.abs(f.vx), def.speed * (def.dashSteer.minMul ?? 0.55));
          const target = along === 0 ? def.speed
            : clamp(cur + along * (def.dashSteer.accel ?? 1500) * dt,
                def.speed * (def.dashSteer.minMul ?? 0.55),
                def.speed * (def.dashSteer.maxMul ?? 1.16));
          const next = along === 0
            ? cur + clamp(target - cur, -(def.dashSteer.accel ?? 1500) * 0.6 * dt,
                (def.dashSteer.accel ?? 1500) * 0.6 * dt)
            : target;
          f.vx = f.facing * next;
        } else f.vx = f.facing * def.speed;
        // Patin de banquise : glace créée sous les pieds, segments
        // de surface gelée posés derrière la glissade.
        if (def.trailSurface && f.onGround) {
          at._surfTimer = (at._surfTimer || 0) - dt;
          if (at._surfTimer <= 0) {
            at._surfTimer = def.trailSurface.interval ?? 0.09;
            spawnSurface(f, { x: f.x, y: f.y, ...def.trailSurface });
          }
        }
        // Surf : trajectoire ondulante en l'air (au sol, la vague glisse
        // au ras du sol, pas de décollage parasite).
        if (def.waveAmp && !f.onGround && at.airMoveBoost !== false) {
          f.vy = Math.cos((at.t - startup) * (def.waveFreq || 18)) * def.waveAmp;
          f.fastFalling = false;
        }
        // Surf : l'adversaire touché est emporté brièvement (poussée
        // soutenue tant qu'il est proche et en hitstun, gardes D10).
        if (def.carryPush && at.hitDone && foe.hitstun > 0
            && Math.abs(foe.x - f.x) < 140 && canAffect(foe)) {
          foe.vx += f.facing * def.carryPush * dt;
        }
      }
    }
    // Attrapage : saisie collectée, résolue simultanément (D4). Traverse
    // le bouclier, ignore l'armure, perd contre hitbox active/grab miroir.
    if (at.kind === 'grab') {
      f.hitbox = inActive && !at.grabbedFoe ? meleeBoxOf(f) : null;
      if (inActive && !at.grabbedFoe && !at.hitDone && !at._grabQueued
          && overlap(f.hitbox, hurtbox(foe))) {
        at._grabQueued = true;
        queueHit(f, foe, null, { kind: 'grab', attack: at, box: f.hitbox,
          onResult: (result) => { at._grabQueued = false; if (result === 'dodged') at.hitDone = true; } });
      } else if (at.grabbedFoe) {
        at.holdT -= dt;
        foe.x = f.x + f.facing * 38; foe.y = f.y; foe.vx = 0; foe.vy = 0;
        if (at.holdT <= 0) {
          const victim = at.grabbedFoe;
          at.grabbedFoe = null; victim.grabbedBy = null; victim._pendingThrow = true;
          f.state = 'throw'; f.attackAnim = 'throw'; f.stateTime = 0;
          at.totalOverride = at.t + 0.3;
          queueHit(f, victim, { damage: def.damage, knockback: def.knockback,
            angle: def.angle, dir: f.facing, burn: def.burn, slow: def.slow, stun: def.stun,
            push: def.push, pull: def.pull, pullDecay: def.pullDecay,
            freezeGauge: def.freezeGauge, ...hitStatusFields(def),
            move: def.name || 'Projection', ignoreArmor: true },
            { onResult: () => { victim._pendingThrow = false; } });
        }
      }
    }
    if (inActive && !at.hitDone && at.t >= (at.nextHitT || 0) && at.kind !== 'grab') {
      const box = meleeBoxOf(f);
      f.hitbox = box;
      // Mur de glace destructible en 2 coups.
      if (box && !at.wallHitDone) {
        const wall = game.effects.find(e => e.iceWall && e.life > 0
          && overlap(box, { x: e.x - e.w / 2, y: e.y - e.h, w: e.w, h: e.h }));
        if (wall) {
          at.wallHitDone = true;
          wall.hp -= 1;
          particles.burst(wall.x, wall.y - wall.h / 2, '#bae6fd', 14, 300);
          playAt('hit', wall.x);
          if (wall.hp <= 0) wall.life = 0;
        }
      }
      if (box && overlap(box, hurtbox(foe)) && !pendingHits.some(e => e.attack === at)) {
        const entry = meleeHitEntry(f);
        if (entry) pendingHits.push(entry);
      }
      // Traînée gelée de la Glissade : segments de sol glissant derrière elle.
      if (at.dashHit && def.trailDuration && f.onGround) {
        at._trailTimer = (at._trailTimer || 0) - dt;
        if (at._trailTimer <= 0) {
          at._trailTimer = 0.07;
          game.effects.push({ owner: f.playerIndex, element: f.element, color: f.color,
            color2: f.color2, glow: f.glow, def, type: 'trap', x: f.x, y: f.y, w: 96, h: 20,
            life: def.trailDuration, trap: true, hitDone: true, noDamage: true,
            frictionScale: def.frictionScale ?? 0.18, age: 0 });
        }
      }
    }
    if (!inActive) f.hitbox = null;
    if (at.t >= total) clearAttack(f);
  } else f.hitbox = null;

  // Esquive : durée selon le type (sol 0,40 s, air 0,36 s). Un état
  // busy (hitstun/stun/gel) l'annule net ; à la sortie aérienne, la
  // montée résiduelle est plafonnée (pas de hauteur stockée).
  if (f.dodgeTime > 0) {
    if (busy) f.dodgeTime = 0;
    else {
      f.dodgeTime += dt;
      if (f.dodgeTime >= dodgeTotalOf(f.dodgeKind)) {
        f.dodgeTime = 0;
        if (f.dodgeKind === 'air' && !f.onGround)
          f.vy = Math.max(f.vy, DODGE.airExitVyCap);
      }
    }
  }
  // Landing lag annulable dans sa seconde moitié par esquive ou bouclier :
  // la première moitié reste punissable, la sortie défensive est réactive.
  if (f.landingLag > 0 && !f._landingNoCancel && f.landingLag <= f.landingLagTotal * 0.5
      && (f.inputBuffer.dodge || inp.held.shield)) {
    f.landingLag = 0; f.landingLagTotal = 0;
  }
  const canAct = !busy && !f.attack && f.dodgeTime === 0 && f.landingLag <= 0 && !f._pendingThrow;
  if (canAct && f._faceIntent) { f.facing = f._faceIntent; f._faceIntent = 0; }
  // D2 : le blocage persiste pendant le shieldStun si la touche est
  // maintenue ; un second coup (multi-hit) reste bloqué.
  f.shielding = inp.held.shield && f.onGround && f.shieldHp > 0 && !f.attack
    && f.dodgeTime === 0 && f.shieldStun > 0 && f.hitstun <= 0 && f.stun <= 0 && f.frozen <= 0;
  if (f.shielding) {
    f.state = 'shield';
    if (game.mode !== 'training') journal.recordShieldTime(f.playerIndex, dt);
    f.shieldHp -= 11 * dt; f.shieldRegenDelay = 1;
    if (f.shieldHp <= 0) { f.shieldHp = 0; f.shielding = false; f.stun = 2.2; }
  }
  if (canAct) {
    // Action bufferisée la plus récente d'abord ; si son cooldown court encore,
    // elle reste en buffer jusqu'à expiration (0,12 s) au lieu d'être perdue.
    const queued = ['attack', 'special', 'dodge', 'grab']
      .filter(a => f.inputBuffer[a])
      .sort((a, b) => f.inputBuffer[b].seq - f.inputBuffer[a].seq);
    let acted = false;
    // Descente de plateforme fine (voir DROP) : uniquement libre d'agir
    // (canAct exclut attaque/esquive en cours, hitstun, stun, gel,
    // landing lag) et sans intention engagée simultanée — bouclier tenu
    // = on reste en garde, bas+attaque/spécial/grab/esquive bufferisé =
    // l'action part (attaque bas façon Smash, annule une traversée
    // digital en attente), ultime pressé/en cours = pas d'annulation.
    // Flick stick : traversée immédiate au franchissement. Digital :
    // appui = décision en attente, relâche dans tapWindow = traversée,
    // maintien au-delà = accroupi (refreshCrouch) sans traversée
    // tardive. Un saut pendant l'attente ou l'accroupi bas tenu fait
    // partie de l'accord bas+saut (bloc saut ci-dessous, qui absorbe
    // le jumpBuffer via startDropThrough).
    const standing = standingPlatform(f);
    const dropEligible = standing && !standing.main && !inp.held.shield
      && !inp.pressed.ult && queued.length === 0
      && !(f.comboQueued && f.comboWindow > 0)
      && f.ulting <= 0 && !f._ultPending;
    if (f._dropPending) {
      const pend = f._dropPending;
      pend.t += dt;
      if (queued.length || inp.held.shield || inp.pressed.ult
          || !standing || standing.main) {
        f._dropPending = null; // action/garde/sortie de plateforme : annulé
      } else if (!digitalDown && inp.axisY <= DROP.axis) {
        f._dropPending = null;
        if (pend.t <= DROP.tapWindow && dropEligible) {
          startDropThrough(f, standing); acted = true;
        }
      } else if (pend.t > DROP.tapWindow) {
        f._dropPending = null; // maintien confirmé : accroupi, pas de traversée
      }
    }
    if (!acted && dropEligible) {
      if (flickFront) { startDropThrough(f, standing); acted = true; }
      else if (digitalFront) f._dropPending = { t: 0 };
    }
    else if (inp.pressed.ult) { startUlt(f); acted = true; }
    else if (f.comboQueued && f.comboWindow > 0 && f.cooldowns.attack <= 0) {
      startCommonAttack(f, { axisX: 0, axisY: 0, held: inp.held, pressed: {} });
      delete f.inputBuffer.attack;
      acted = true;
    }
    for (const action of acted ? [] : queued) {
      const binp = bufferedInp(f, action, inp);
      if (action === 'special' && f.cooldowns.special <= 0) {
        f._tpX = binp.axisX; f._tpY = binp.axisY === 0 && binp.axisX === 0 ? -1 : binp.axisY;
        if (startSpecial(f, binp)) { delete f.inputBuffer.special; acted = true; }
      } else if (action === 'attack' && f.cooldowns.attack <= 0) {
        startCommonAttack(f, binp);
        delete f.inputBuffer.attack; acted = true;
      } else if (action === 'grab' && f.cooldowns.attack <= 0) {
        if (startGrab(f, binp)) { delete f.inputBuffer.grab; acted = true; }
      } else if (action === 'dodge' && f.dodgeCooldown <= 0 && (f.onGround || f.airDodgeLeft > 0)) {
        delete f.inputBuffer.dodge;
        if (f.onGround) {
          // Roulade : direction d'axe ou facing, facing inchangé.
          const dir = Math.abs(binp.axisX) > 0.3 ? Math.sign(binp.axisX) : f.facing;
          startDodge(f, 'ground', dir, 0);
        } else {
          // Esquive aérienne directionnelle : axe libre, haut amorti,
          // neutre = facing (convention historique).
          let dx = binp.axisX, dy = binp.axisY;
          if (Math.hypot(dx, dy) > 0.35) {
            const mag = Math.hypot(dx, dy) || 1;
            dx /= mag; dy /= mag;
            // Échelle verticale APRÈS normalisation (sinon un haut pur
            // renormalisé vaudrait pleine vitesse : montée mesurée
            // 157,7 px avant correctif, ~89 px après).
            dy *= dy < 0 ? DODGE.airUpScale : DODGE.airDownScale;
          } else { dx = f.facing; dy = 0; }
          startDodge(f, 'air', dx, dy);
        }
        acted = true;
      }
      if (acted) break;
    }
    if (acted) f.dashTime = 0; // une action coupe le dash : combo/grab inchangés
    if (!acted && inp.held.shield && f.onGround && f.shieldHp > 0) {
      f.dashTime = 0;
      f.shielding = true; f.state = 'shield';
      if (game.mode !== 'training') journal.recordShieldTime(f.playerIndex, dt);
      f.shieldHp -= 11 * dt; f.shieldRegenDelay = 1;
      if (f.shieldHp <= 0) { f.shieldHp = 0; f.shielding = false; f.stun = 2.2; }
    }
  }
  // Saut pressé en grappin : relâche avec momentum (+ boost éventuel),
  // pas de double saut consommé.
  if (f.grapple && f.grapple.t > 0.15 && f.jumpBuffer > 0 && !busy) {
    releaseGrapple(f, { boost: true });
    f.jumpBuffer = 0; f._jumpTap = false;
  }
  if (canAct && !f.attack && !f.shielding && f.jumpBuffer > 0) {
    // Accord bas+saut : le bas a déjà fait descendre, le saut pressé juste
    // après (bas encore tenu, ou haut+bas clavier qui s'annulent en axe 0)
    // ne doit pas partir en double saut. Relâcher bas puis sauter
    // (axe négatif au clavier) reste un double saut immédiat.
    if (f._dropJumpGrace > 0
        && (inp.axisY > DROP.axis || (inp.axisY === 0 && f._downTimer > 0))) {
      f.jumpBuffer = 0; f._jumpTap = false;
    } else if (f.onGround || f.coyote > 0) {
      const standing = standingPlatform(f);
      // Bas maintenu depuis avant (atterrissage, état engagé) + saut :
      // l'ancien accord bas+saut descend toujours, plateforme fine seule.
      if (f.jumpAxisY > DROP.axis && standing && !standing.main) startDropThrough(f, standing);
      else {
        // Hauteur variable : tenu = full hop historique, relâché tôt =
        // short hop par coupure de vy (voir plus bas). Coyote/buffer inchangés.
        // Tap jump : impulsion diagonale immédiate, stick tenu = bouton tenu.
        f.vy = -el.physics.jumpVel; f.onGround = false; f.coyote = 0;
        if (f._jumpTap) applyTapImpulse(f, slowMul);
        f.jumpHold = true; f._tapJumpHold = f._jumpTap; f.jumpHeldTime = 0;
        f.fastFalling = false; f.dashTime = 0;
        playAt('jump', f);
      }
      f.jumpBuffer = 0; f._jumpTap = false;
    } else if (f.jumpsLeft > 0) {
      // Double saut : hauteur pleine par défaut (fiabilité de
      // récupération), bas tenu = double saut bas ×0,72 (feinte),
      // axe horizontal tenu = vx mélangée vers le plafond d'air sans
      // freiner un momentum supérieur dans le même sens (voir AIR).
      // Second appui haut au stick = double saut, diagonale incluse.
      const djLow = !f._jumpTap && (inp.axisY > 0.5 || f.jumpAxisY > 0.5);
      f.vy = -el.physics.doubleJumpVel * (djLow ? AIR.djLowMul : 1);
      f.jumpsLeft--; f.jumpBuffer = 0;
      if (!f._jumpTap && Math.abs(inp.axisX) > 0.3) {
        const target = moveFactor(inp.axisX) * el.physics.airSpeed * MOVE.topMul * slowMul;
        if (Math.sign(f.vx) !== Math.sign(target) || Math.abs(f.vx) < Math.abs(target))
          f.vx += (target - f.vx) * AIR.djDriftBlend;
      }
      if (f._jumpTap) applyTapImpulse(f, slowMul);
      f._jumpTap = false;
      f.jumpHold = false; f._tapJumpHold = false; f.fastFalling = false;
      playAt('jump', f);
      particles.burst(f.x, f.y, f.color, 10, 180);
    }
  }

  // Accroupissement : état recalculé après actions/saut (bas+attaque a
  // déjà démarré l'attaque bas, bas franc sur fine a déjà descendu,
  // saut parti = en l'air), avant le mouvement pour plafonner le
  // ramper dès cette frame. crouchAmount intégré ici, une fois par pas.
  refreshCrouch(f, inp, busy);
  f.crouchAmount = clamp((f.crouchAmount || 0)
    + (f.crouching ? dt / CROUCH.enterTime : -dt / CROUCH.exitTime), 0, 1);
  const hbNow = hurtbox(f); f.hurtW = hbNow.w; f.hurtH = hbNow.h;

  // Mouvement horizontal : courbes différenciées sol/air et par phase.
  // Cible = courbe saturée de l'axe (stick partiel = marche, stick franc
  // = course pleine), plafond historique inchangé, momentum supérieur au
  // plafond préservé.
  const surf = surfaceEffectFor(f); // flaque/glace/boue sous les pieds
  const maxSpeed = (f.onGround ? el.physics.runSpeed : el.physics.airSpeed) * slowMul;
  const cap = maxSpeed * MOVE.topMul * (f.onGround ? surf.capMul : 1);
  // Dash initial : appui directionnel franc depuis quasi-arrêt au sol.
  // Front montant sur le seuil 0,7 lui-même : l'ancien pressed (0,5)
  // + axe ≥0,7 la même frame ratait tout flick en 2-3 frames (pressed
  // partait à 0,55, le seuil était franchi la frame suivante sans
  // nouveau pressed). Clavier (0 -> ±1) inchangé ; déjà lancé dans le
  // sens = course, lancé à contre-sens = skid, jamais de dash.
  // Une action (attaque/grab/esquive/bouclier) le coupe : combo et
  // attrapage gardent leurs lunges/portées historiques.
  const dashFront = Math.abs(inp.axisX) >= MOVE.dashAxis
    && (Math.abs(prevAxisX) < MOVE.dashAxis || Math.sign(prevAxisX) !== Math.sign(inp.axisX));
  if (!busy && f.frozen <= 0 && !f.attack && !f.shielding && f.dodgeTime === 0
      && f.landingLag <= 0 && f.onGround && !f.crouching && dashFront) {
    const dir = Math.sign(inp.axisX);
    if (Math.abs(f.vx) < MOVE.dashFromSpeed) {
      f.dashDir = dir; f.dashTime = MOVE.dashTime; f.skidTime = 0;
      f.vx = dir * Math.max(Math.abs(f.vx), el.physics.runSpeed * MOVE.dashMul * slowMul);
      f.facing = dir; f._faceIntent = 0;
      particles.spawn(f.x - dir * 14, f.y - 3, {
        count: 5, color: '#a8b6cc', shape: 'smoke',
        angle: dir > 0 ? Math.PI + 0.3 : -0.3, spread: 0.5,
        speed: 130, life: 0.35, size: 5, gravity: -50, drag: 2.4,
      });
    }
  }
  if (f.dodgeTime > 0 && !busy) {
    // Profil d'esquive : vitesse imposée chaque pas, ni friction ni
    // axe (direction figée au départ), jamais sous le plancher de
    // momentum d'entrée. En l'air, vy suit aussi le profil ; la
    // gravité est suspendue ce pas (voir plus bas).
    const speed = dodgeSpeedAt(f.dodgeKind, f.dodgeTime, f.dodgeFloor || 0);
    f.vx = f.dodgeDirX * speed;
    if (f.dodgeKind === 'air' && !f.onGround) f.vy = f.dodgeDirY * speed;
  } else if (!busy && f.frozen <= 0 && !f.shielding && f.dodgeTime === 0 && f.landingLag <= 0
      && !f._ultPending && !f.attack?.charging
      && !f.attack?.def?.rooted
      && !(f.attack?.thrustVy != null && f.attack.t <= f.attack.thrustUntil)
      && !f.grapple && !f.attack?.doubleDash
      && !(f.attack?.dashHit && f.attackPhase === 'active')) {
    if (Math.abs(inp.axisX) > MOVE.moveThreshold) {
      const dir = Math.sign(inp.axisX);
      const turning = Math.sign(f.vx) === -dir && Math.abs(f.vx) > 40;
      // Skid : retournement à vitesse au sol, poussière + fenêtre signalée
      // au rendu (f.skidTime), freinage/relance au taux de retournement.
      if (turning && f.onGround && !f.attack && !f.crouching && Math.abs(f.vx) > MOVE.skidSpeed) {
        if (f.skidTime <= 0) {
          particles.spawn(f.x + dir * 12, f.y - 3, {
            count: 6, color: '#a8b6cc', shape: 'smoke',
            angle: dir > 0 ? -0.3 : Math.PI + 0.3, spread: 0.55,
            speed: 150, life: 0.4, size: 5, gravity: -50, drag: 2.4,
          });
        }
        f.skidTime = MOVE.skidTime; f.dashTime = 0;
      }
      let target = moveFactor(inp.axisX) * cap;
      // Accroupi : ramper plafonné, le momentum de course s'écrase vite
      // (accel renforcé ci-dessous), aucun dash possible.
      if (f.crouching) target = dir * Math.min(Math.abs(target), CROUCH.crawlSpeed);
      if (f.dashTime > 0 && f.onGround && dir === f.dashDir) {
        target = dir * el.physics.runSpeed * MOVE.dashMul * slowMul * surf.capMul;
      }
      if (Math.sign(f.vx) === dir && Math.abs(f.vx) > Math.abs(target)
          && Math.abs(target) >= cap * 0.99) {
        // Momentum d'éjection ou de dash : on le laisse retomber en douceur
        // au lieu de le couper net à la vitesse de course dès qu'on tient
        // la direction (ça tuait les récupérations après un gros coup).
        const decay = f.onGround ? MOVE.overspeedDecayGround : MOVE.overspeedDecayAir;
        f.vx = dir * Math.max(Math.abs(target), Math.abs(f.vx) - decay * dt);
      } else {
        const accel = (f.crouching && f.onGround ? 5200
          : f.onGround
            ? (turning ? MOVE.groundTurnAccel : MOVE.groundAccel)
            : (turning ? MOVE.airTurnAccel : MOVE.airAccel))
          * (f.onGround ? surf.accelMul : 1)
          // Recovery d'aérienne : dérive engagée (voir AIR).
          * (!f.onGround && f.attack?.kind === 'common'
            && f.attackPhase === 'recovery' ? AIR.recoveryDriftMul : 1);
        f.vx += clamp(target - f.vx, -accel * dt, accel * dt);
      }
      if (!f.attack) { f.facing = dir; f._faceIntent = 0; }
    } else if (f.onGround) {
      const trap = game.effects.find(e => e.trap && e.owner !== f.playerIndex
        && Math.abs(f.x - e.x) < e.w / 2 && Math.abs(f.y - e.y) < 8);
      // Piège glace : friction historique 2600×0,18 préservée ; sol normal
      // plus doux (1900) pour une courte glissade contrôlée à l'arrêt.
      const friction = trap ? 2600 * (trap.frictionScale ?? 0.18)
        : MOVE.groundFriction * surf.frictionMul;
      f.vx -= clamp(f.vx, -friction * dt, friction * dt);
    } else {
      // Air sans direction : le momentum du saut est conservé, érosion
      // lente seulement (avant : aucune, dérive infinie à vitesse pleine).
      f.vx -= clamp(f.vx, -MOVE.airDrag * dt, MOVE.airDrag * dt);
    }
  } else if (f.grapple && !busy && f.frozen <= 0) {
    // Pompage pendulaire : l'axe horizontal pousse le balancement,
    // la contrainte de corde fait le reste (tangentiel conservé).
    f.vx += inp.axisX * (f.grapple.pumpAccel || 900) * dt;
  } else if (f.hitstun > 0) {
    // Dérive de hitstun (voir AIR) : influence horizontale bornée,
    // jamais au-delà du plafond d'air dans le sens tenu. La
    // décélération d'éjection (520 px/s²) ne s'applique qu'à
    // l'excès au-delà du plafond quand l'axe pousse dans le sens de
    // vx, sinon elle mangerait la dérive frame par frame. Sans
    // entrée, trajectoire inchangée (seuils KO préservés).
    const axis = clamp(inp.axisX, -1, 1);
    const airCap = el.physics.airSpeed * MOVE.topMul;
    if (!f.onGround && Math.abs(axis) > MOVE.moveThreshold
        && Math.sign(f.vx) === Math.sign(axis) && f.vx !== 0) {
      const excess = Math.max(0, Math.abs(f.vx) - airCap);
      f.vx -= Math.sign(f.vx) * Math.min(excess, 520 * dt);
      if (Math.abs(f.vx) < airCap) f.vx += axis * AIR.hitstunDrift * dt;
    } else {
      f.vx -= clamp(f.vx, -520 * dt, 520 * dt);
      if (!f.onGround && Math.abs(axis) > MOVE.moveThreshold)
        f.vx += axis * AIR.hitstunDrift * dt;
    }
  } else if (f.attack?.charging && f.onGround) {
    // Charge maintenue au sol : enraciné, freinage dur dès le point prêt
    // (le momentum du startup ne doit pas faire glisser la charge),
    // modulé par la surface : sur glace adverse la charge patine.
    const fr = 6500 * surf.frictionMul;
    f.vx -= clamp(f.vx, -fr * dt, fr * dt);
  } else if (f.onGround) {
    // Bouclier poussé, stun, gel : friction au sol modulée par la
    // surface (glace = longue glissade, boue = arrêt net), sinon le
    // combattant glisse indéfiniment à vitesse constante.
    const fr = 2200 * surf.frictionMul;
    f.vx -= clamp(f.vx, -fr * dt, fr * dt);
  }

  // Gravité et intégration (sous-pas anti-tunneling)
  const prevY = f.y, wasGround = f.onGround;
  if (!f.onGround) {
    // Short hop : relâcher le saut tôt coupe vy une seule fois ; tenu
    // jusqu'à la fenêtre, le full hop historique est garanti. Tap jump :
    // stick maintenu vers le haut (au-delà du seuil de réarmement) vaut
    // bouton tenu, le ramener vers le centre tôt donne le short hop.
    if (f.jumpHold) {
      f.jumpHeldTime += dt;
      const jumpHeldNow = inp.held.jump
        || (f._tapJumpHold && inp.axisY <= -TAP_JUMP.rearm);
      if (f.vy >= 0 || f.jumpHeldTime >= MOVE.jumpHoldWindow) {
        f.jumpHold = false; f._tapJumpHold = false;
      } else if (!jumpHeldNow && f.jumpHeldTime >= MOVE.jumpCutMinTime) {
        f.vy *= MOVE.jumpCutMul;
        f.jumpHold = false; f._tapJumpHold = false;
      }
    }
    // Chute rapide réactive : seuil abaissé, déclenchable dès le sommet
    // (vy > -40), coup de pouce vertical immédiat, état tenu jusqu'au sol.
    // Verrou de descente : l'appui bas qui a fait traverser la plateforme
    // ne compte pas ; relâcher bas ~0,045 s lève le verrou, ré-appuyer en
    // l'air déclenche la chute rapide normalement. Le délai évite que
    // haut+bas clavier (axe 0, bas toujours tenu) lève le verrou pendant
    // l'accord bas+saut.
    if (f._dropFastFallLatch) {
      if (inp.axisY <= MOVE.fastFallAxis) {
        f._dropLatchRelease = (f._dropLatchRelease || 0) + dt;
        if (f._dropLatchRelease >= 0.045) { f._dropFastFallLatch = false; f._dropLatchRelease = 0; }
      } else f._dropLatchRelease = 0;
    }
    if (!f.fastFalling && !f._dropFastFallLatch && f.dodgeTime === 0
        && inp.axisY > MOVE.fastFallAxis && f.vy > -40 && f.hitstun <= 0) {
      f.fastFalling = true;
      f.vy = Math.max(f.vy, MOVE.fastFallKick);
    }
    const fastFall = f.fastFalling && f.hitstun <= 0;
    // Flottaison (Bulle de flottaison / Vol plané, primitive 15c).
    const floatDef = f.attack?.def;
    const floating = !fastFall && floatDef?.floatGravityMul
      && f.attack.airMoveBoost !== false
      && f.attack.t <= (floatDef.startup ?? 0.1) + (floatDef.floatTime ?? 0)
      && f.vy > -100;
    // Esquive aérienne : gravité suspendue, vy = profil (branche
    // mouvement) ; le plafond de sortie évite la hauteur stockée.
    if (!(f.dodgeTime > 0 && f.dodgeKind === 'air')) {
      f.vy += GRAVITY * el.physics.gravityScale * dt
        * (fastFall ? MOVE.fastFallGravityMul
          : floating ? floatDef.floatGravityMul : 1);
      f.vy = Math.min(f.vy, floating
        ? (floatDef.floatFallCap ?? 160)
        : MAX_FALL * (fastFall ? MOVE.fastFallCapMul : 1));
    }
  } else {
    f.jumpHold = false; f._tapJumpHold = false; f.fastFalling = false; f._dropFastFallLatch = false;
  }
  const steps = Math.max(1, Math.ceil(Math.hypot(f.vx, f.vy) * dt / 26));
  let landedSpeed = 0;
  for (let i = 0; i < steps; i++) {
    f.x += f.vx * dt / steps;
    f.y += f.vy * dt / steps;
    if (f.vy >= 0) {
      const p = platformUnder(f, prevY + (f.y - prevY) * i / steps);
      if (p && f.y >= p.y - 1) {
        if (!wasGround) landedSpeed = f.vy;
        f.y = p.y; f.vy = 0; f.onGround = true; break;
      }
    }
  }
  // Mur de glace solide horizontalement (D12) : on ne le traverse plus en
  // courant ; debout sur le dessus, on reste dessus (plateforme).
  // Même règle pour les murs construits (Rempart jaillissant, objets
  // spec.solidWall, primitive 15d), destructibles par PV.
  const solidWalls = [
    ...game.effects.filter(e => e.iceWall && e.life > 0)
      .map(e => ({ x: e.x, top: e.y - e.h, w: e.w, h: e.h })),
    ...(game.objects || []).filter(o => o.spec?.solidWall && o.life > 0)
      .map(o => ({ x: o.x, top: o.y - o.h / 2, w: o.w, h: o.h })),
  ];
  for (const e of solidWalls) {
    const top = e.top;
    if (f.y > top + 8 && overlap(hurtbox(f), { x: e.x - e.w / 2, y: top, w: e.w, h: e.h })) {
      if (f.x < e.x) { f.x = e.x - e.w / 2 - 17; if (f.vx > 0) f.vx = 0; }
      else { f.x = e.x + e.w / 2 + 17; if (f.vx < 0) f.vx = 0; }
    }
  }
  applyGrappleConstraint(f); // corde tendue : projection + tangentiel
  if (landedSpeed > 0) {
    if (f.grapple) releaseGrapple(f); // atterrissage = lâcher la corde
    // Aérienne déclarative : cratère/pointe/surface à l'impact.
    const landDef = f.attack?.airborne ? f.attack.def : null;
    if (landDef && !f.attack._landSpawned
        && (landDef.onLandObject || landDef.onLandSurface)) {
      f.attack._landSpawned = true;
      if (landDef.onLandObject) spawnObject(f, resolveOffsets(f, landDef.onLandObject));
      if (landDef.onLandSurface) spawnSurface(f,
        { x: f.x + f.facing * (landDef.onLandSurface.offsetX || 0), y: f.y,
          ...landDef.onLandSurface });
    } else if (f._landObjectPending) {
      // Explosion du plongeon météore après rebond sur l'adversaire.
      if (game.time <= f._landObjectPending.until) {
        spawnObject(f, resolveOffsets(f, f._landObjectPending.spec));
      }
      f._landObjectPending = null;
    }
    // Landing lag différencié (voir AIR) : tech > esquive aérienne >
    // aérienne légère modulée par contact > chute. Annulation en
    // seconde moitié sauf lag marqué _landingNoCancel (whiff,
    // bouclier, startup, chute dure sans tech : punition réelle).
    let lag = 0;
    f._landingNoCancel = false;
    if (f.hitstun > 0 && f.stun <= 0 && f.frozen <= 0
        && landedSpeed >= AIR.techMinFall
        && f._techWindow > 0 && f.dodgeCooldown <= 0) {
      // Tech réussi : hitstun effacé, roulade directionnelle ou
      // tech neutre bref invulnérable. Direction lue à l'impact.
      f.hitstun = 0; f._techWindow = 0;
      particles.burst(f.x, f.y - 8, f.color, 14, 260);
      playAt('dodge', f);
      if (Math.abs(inp.axisX) > 0.3) {
        startDodge(f, 'ground', Math.sign(inp.axisX), 0);
      } else {
        f.vx *= 0.25;
        f.invuln = Math.max(f.invuln, AIR.techNeutralInvuln);
        lag = AIR.techNeutralLag;
      }
    } else if (f.hitstun > 0 && f.stun <= 0 && f.frozen <= 0
        && landedSpeed > AIR.missedTechFall) {
      // Impact dur sans tech : chute au sol, lag non annulable.
      f.hitstun = 0; f._techWindow = 0;
      lag = AIR.missedTechLag; f._landingNoCancel = true;
    } else if (f.dodgeTime > 0 && f.dodgeKind === 'air' && f.hitstun <= 0) {
      // Touchdown pendant l'esquive aérienne : elle se termine au sol
      // avec un landing lag franc (pas de wavedash gratuit). Une
      // roulade sol qui retombe, elle, continue sans lag.
      f.dodgeTime = 0;
      lag = DODGE.airLandLag;
    } else if (f.hitstun <= 0 && f.dodgeTime === 0) {
      if (f.attack?.airborne && f.attack.kind === 'common') {
        // Aérienne légère : fin au contact du sol, lag par slot
        // modulé par contact/chute rapide/autocancel (voir AIR).
        const at = f.attack, def = at.def;
        const startup = def.startup ?? 0.1;
        const active = def.active ?? def.duration ?? 0.12;
        const recovery = def.recovery ?? 0.25;
        lag = at.key === 'airDown' ? 0.20
          : at.key === 'airUp' || at.key === 'airBack' ? 0.12 : 0.10;
        const contact = at._contact || 'whiff';
        const inRecovery = at.t > startup + active;
        const autocancel = inRecovery && contact !== 'shield'
          && at.t >= startup + active + recovery * AIR.autocancelFrom;
        if (autocancel) lag = AIR.autocancelLag;
        else if (contact === 'hit') lag *= AIR.landHitMul;
        else if (contact === 'shield') {
          lag *= AIR.landShieldMul; f._landingNoCancel = true;
        } else {
          lag *= AIR.landWhiffMul; f._landingNoCancel = true;
        }
        if (!autocancel && contact !== 'hit' && f.fastFalling)
          lag *= AIR.landFastFallMul;
        if (at.charging || at.t < startup) {
          lag = Math.max(lag, AIR.landStartupLag);
          if (contact !== 'hit') f._landingNoCancel = true;
        }
        clearAttack(f);
        f.cooldowns.attack = Math.min(f.cooldowns.attack, lag);
      } else if (f.attack?.airborne) {
        lag = 0.14; // spécial aérien : comportement historique
      } else if (landedSpeed > 900) lag = MOVE.landingLagFast;
      else if (landedSpeed > 520) lag = MOVE.landingLagHard;
      else if (landedSpeed > 120) lag = MOVE.landingLagSoft;
    }
    if (lag > 0) { f.landingLag = lag; f.landingLagTotal = lag; }
    f.jumpHold = false; f._tapJumpHold = false; f.fastFalling = false; f.dashTime = 0;
    f._dropFastFallLatch = false;
  }
  if (landedSpeed > 120) {
    // Signal d'écrasement pour le rendu, proportionnel à la chute, ~0,18 s.
    f.landingStrength = clamp((landedSpeed - 180) / 620, 0.12, 1);
    f.landingTime = 0.18;
    f.landing = f.landingStrength;
    const dust = Math.round(4 + f.landingStrength * 14);
    for (const side of [-1, 1]) {
      particles.spawn(f.x + side * 12, f.y - 3, {
        count: Math.ceil(dust / 2), color: '#a8b6cc', shape: 'smoke',
        angle: side > 0 ? -0.25 : Math.PI + 0.25, spread: 0.55,
        speed: 90 + f.landingStrength * 190, life: 0.45, size: 6, gravity: -60, drag: 2.4,
      });
    }
    if (landedSpeed > 520) playAt('land', f);
  }
  if (f.onGround) {
    const supported = allPlatforms().some(p => Math.abs(f.y - p.y) < 2 && f.x >= p.x - 8 && f.x <= p.x + p.w + 8 && !dropImmune(f, p));
    if (!supported) { f.onGround = false; f.coyote = 0.1; }
    else { resetAirResources(f); f._ledgeGrabs = 0; if (f.hitstun > 0 && Math.abs(f.vx) < 240) f.hitstun = 0; }
  }
  if (wasGround && !f.onGround && f.vy >= 0) f.coyote = Math.max(f.coyote, 0.1);
  // Accroche au bord de la principale (voir tryLedgeGrab) : après
  // intégration et support, avant état d'animation et éjection — la
  // position suspendue est dans les limites, le pas se termine là.
  if (tryLedgeGrab(f, inp)) return;
  // Second recalcul après physique : atterrissage bas maintenu sur la
  // principale = accroupi dès cette frame (landing lag écoulé), sortie
  // de plateforme en rampant = relevé immédiat. crouchAmount, lui,
  // n'avance qu'une fois par pas (avant le mouvement).
  refreshCrouch(f, inp, busy);

  // Poussière de course et traînée d'éjection.
  f._dustTimer = (f._dustTimer || 0) - dt;
  if (f.onGround && Math.abs(f.vx) > 235 && f._dustTimer <= 0) {
    f._dustTimer = 0.09;
    particles.spawn(f.x - Math.sign(f.vx) * 14, f.y - 3, {
      count: 2, color: '#8fa3bf', shape: 'smoke',
      angle: Math.sign(f.vx) > 0 ? Math.PI + 0.35 : -0.35, spread: 0.5,
      speed: 70 + Math.abs(f.vx) * 0.22, life: 0.4, size: 5, gravity: -50, drag: 2.2,
    });
  }
  const speed = Math.hypot(f.vx, f.vy);
  if (!f.onGround && f.hitstun > 0 && speed > 600) {
    particles.spawn(f.x, f.y - 48, {
      count: speed > 950 ? 3 : 2, color: f.color, color2: f.color2, shape: 'spark',
      angle: Math.atan2(-f.vy, -f.vx), spread: 0.35,
      speed: 90, life: 0.34, size: 4, drag: 0.6,
    });
  }
  // État d'animation
  if (!f.attack && f.dodgeTime === 0 && !f.shielding) {
    if (f.ledge) f.state = 'ledge';
    else if (f.frozen > 0 || f.stun > 0) f.state = 'hurt';
    else if (f.hitstun > 0) f.state = 'hurt';
    else if (f.ulting > 0) f.state = 'ult';
    else if (!f.onGround) f.state = f.vy < -40 ? 'jump' : 'fall';
    else if (f.crouching) f.state = 'crouch';
    else if (Math.abs(f.vx) > 40) f.state = 'run';
    else f.state = 'idle';
  }
  // Éjection
  if (f.x < BLAST.left || f.x > BLAST.right || f.y < BLAST.top || f.y > BLAST.bottom) {
    if (game.mode === 'training') {
      // Entraînement : pas de perte de vie, pas de fin de match.
      foe.stats.kos++;
    } else {
      f.stocks--; foe.stats.kos++;
      journal.recordKO({ scorer: foe.playerIndex, victim: f.playerIndex, victimPercent: f.percent });
    }
    f.grabbedBy = null;
    if (foe.attack?.grabbedFoe === f) foe.attack.grabbedFoe = null;
    particles.burst(clamp(f.x, BLAST.left + 60, BLAST.right - 60), clamp(f.y, BLAST.top + 60, BLAST.bottom - 60), f.color, 60, 620);
    playAt('ko', f); addTrauma(1); game.slowmo = 0.35; // pan clampé au bord d'éjection
    input.rumble(0, 260, 0.8, 0.5); input.rumble(1, 260, 0.8, 0.5);
    announce('K.O. !', 800);
    f.dead = true; f.respawn = 1.1; clearAttack(f); clearSpawn(f); f.ulting = 0; f._ultPending = null; f.shielding = false;
    f.ledge = null; f._ledgeGrabs = 0; f._ledgeLock = 0; f.dodgeTime = 0;
    f.wet = 0; f.wetBy = null; f.marked = 0; f.markedBy = null; f.grapple = null;
    f._landObjectPending = null;
    if (foe.grapple?.targetFoe) foe.grapple = null;
    // KO : objets et surfaces du propriétaire nettoyés (pas d'héritage).
    game.objects = game.objects.filter(o => o.owner !== f.playerIndex);
    game.surfaces = game.surfaces.filter(s2 => s2.owner !== f.playerIndex);
    f.crouching = false; f.crouchAmount = 0;
    f.inputBuffer = {}; f.nextComboStep = 0; f.comboWindow = 0; f.comboQueued = false;
    f.jumpBuffer = 0; f._jumpTap = false; f.jumpHold = false; f._tapJumpHold = false;
    f.dropThrough = 0; f._dropPlatform = null; f._dropFastFallLatch = false; f._dropJumpGrace = 0;
    // Les ultimes à génération continue ne doivent pas continuer à frapper
    // après le KO de leur lanceur (les projectiles déjà tirés restent).
    game.effects = game.effects.filter(e => e.owner !== f.playerIndex
      || (e.type !== 'spawner' && e.type !== 'strikes' && e.type !== 'rupture' && e.type !== 'phenix'
        && e.type !== 'cone' && e.type !== 'reseau-orage' && !e.ultZone));
    updateHud();
    // Fin différée à la fin du pas de simulation : si les deux combattants
    // sortent dans la même frame, c'est une mort subite, pas une victoire
    // du premier mis à jour.
    if (f.stocks <= 0) game.matchOver = true;
  }
}

// Poussée corporelle (jostle, voir JOSTLE) : les combattants ne se
// traversent pas, mais une cible immobile ne recule plus qu'à
// min(16 % de la vitesse du pousseur, 80 / poids cible) px/s, encore
// moins près du bord de sa plateforme (jusqu'à 20 % au bord). Le pousseur absorbe le reste du
// chevauchement : il ralentit au contact au lieu de labourer à pleine
// course. Deux pousseurs face à face : seul l'écart des plafonds
// déplace la paire (quasi immobile à forces égales). Chevauchement
// sans vitesse d'approche (téléportation, réapparition) : séparation
// graduelle partagée selon l'inverse des poids. Désactivée pendant
// esquive, dash et éjection pour ne pas casser ces états.
function jostleCap(pusher, pusherToward, target, dirToTarget) {
  if (!(pusherToward > 0)) return 0;
  // Vitesse de référence du pousseur : sa vitesse voulue (axe tenu vers
  // la cible × plafond de course), pas sa vx déjà ralentie au contact
  // (sinon le plafond s'effondre en boucle : cap -> vx -> cap...).
  const axisToward = (pusher._axisX || 0) * dirToTarget;
  const runCap = (ELEMENTS[pusher.element]?.physics.runSpeed || 360) * MOVE.topMul
    * (pusher.slow > 0 ? pusher.slowFactor : 1);
  const ref = Math.max(pusherToward,
    axisToward > MOVE.moveThreshold ? moveFactor(axisToward) * runCap : 0);
  const weight = ELEMENTS[target.element]?.physics.weightKg || 1;
  let cap = Math.min(JOSTLE.speedFraction * ref, JOSTLE.baseSpeed / weight);
  // Résistance de bord : cible au sol poussée vers le bord proche de
  // sa plateforme, la poussée tombe jusqu'à edgeMinMul au bord même.
  if (target.onGround) {
    const plat = standingPlatform(target);
    if (plat) {
      const edgeDist = Math.min(target.x - plat.x, plat.x + plat.w - target.x);
      if (edgeDist < JOSTLE.edgeRange) {
        const k = Math.max(0, edgeDist) / JOSTLE.edgeRange;
        cap *= JOSTLE.edgeMinMul + (1 - JOSTLE.edgeMinMul) * k;
      }
    }
  }
  return cap;
}
function separateFighters(dt = STEP) {
  const [a, b] = game.fighters;
  if (!a || !b || a.dead || b.dead) return;
  if (a.dodgeTime > 0 || b.dodgeTime > 0 || a.hitstun > 0 || b.hitstun > 0) return;
  if (a.grabbedBy !== null || b.grabbedBy !== null) return;
  if (a.attack?.dashHit || b.attack?.dashHit) return;
  if (a.grapple || b.grapple) return; // pendule libre
  // Au sol seulement : en l'air, un combattant transporté/éjecté qui
  // traverse l'autre ne doit pas être repoussé par la séparation
  // (Ouragan : la cible portée retombait hors de la zone).
  if (!a.onGround || !b.onGround) return;
  const dx = b.x - a.x;
  if (Math.abs(dx) >= JOSTLE.separation || Math.abs(a.y - b.y) >= 70) return;
  const dir = dx >= 0 ? 1 : -1; // de a vers b
  const overlap = JOSTLE.separation - Math.abs(dx);
  const aToward = a.vx * dir;   // vitesse de a vers b
  const bToward = -b.vx * dir;  // vitesse de b vers a
  const capOnB = jostleCap(a, aToward, b, dir); // recul max de b sous la poussée de a
  const capOnA = jostleCap(b, bToward, a, -dir);
  if (capOnB > 0 && capOnA > 0) {
    // Poussée mutuelle : la paire dérive à l'écart des plafonds, écart
    // maintenu. Correction asymétrique : chacun absorbe sa propre
    // approche du pas (vx·dt) au-delà de la dérive, sinon la résorption
    // moitié-moitié réinjecterait la moitié de la vitesse de fermeture.
    const drift = (capOnB - capOnA) * dt;
    a.x += dir * (drift - aToward * dt);
    b.x += dir * (drift + bToward * dt);
    // Chevauchement résiduel (approche réelle != vx·dt : bord, surface).
    const dx2 = b.x - a.x;
    if (Math.abs(dx2) < JOSTLE.separation) {
      const rest = JOSTLE.separation - Math.abs(dx2);
      a.x -= dir * rest / 2; b.x += dir * rest / 2;
    }
  } else if (capOnB > 0 || capOnA > 0) {
    // Un seul pousseur : la cible recule au plafond, le pousseur
    // absorbe le reste du chevauchement (ralentissement au contact).
    const targetShare = Math.min(overlap, (capOnB || capOnA) * dt);
    if (capOnB > 0) { b.x += dir * targetShare; a.x -= dir * (overlap - targetShare); }
    else { a.x -= dir * targetShare; b.x += dir * (overlap - targetShare); }
  } else {
    // Aucune approche : séparation graduelle, le plus léger recule plus.
    const wa = ELEMENTS[a.element]?.physics.weightKg || 1;
    const wb = ELEMENTS[b.element]?.physics.weightKg || 1;
    const total = Math.min(overlap, 240 * dt);
    a.x -= dir * total * (wb / (wa + wb));
    b.x += dir * total * (wa / (wa + wb));
  }
  // Plafonner aussi la vx du pousseur vers la cible (sinon elle reste
  // affichée à pleine course et le pas suivant re-laboure) : vitesse de
  // la cible + plafond de poussée + marge d'accélération d'un pas.
  if (capOnB > 0) {
    const capVx = Math.max(0, b.vx * dir + capOnB + 40);
    if (aToward > capVx) a.vx = dir * capVx;
  }
  if (capOnA > 0) {
    const capVx = Math.max(0, -a.vx * dir + capOnA + 40);
    if (bToward > capVx) b.vx = -dir * capVx;
  }
}
// Mort subite (règles playtest frère 2026-12-27) : 1 vie, 500 %
// chacun, aucun timer — elle ne se termine que par une élimination.
// Double KO en mort subite : relance immédiate à 500 % (voir
// resolveMatchOver). Le scaling haut % plafonné ×4 rend tout coup
// franc éjectant à 500 %.
function startSuddenDeath() {
  game.suddenDeath = true; game.matchOver = false; game.timer = 0;
  game.projectiles = []; game.effects = []; game.objects = []; game.surfaces = [];
  game._interactionCooldowns = {}; game.lastInteraction = null;
  game.fighters.forEach((f, i) => {
    f.dead = false; f.stocks = 1; f.percent = 500;
    f.x = i === 0 ? -190 : 190; f.y = -2; f.vx = 0; f.vy = 0;
    f.facing = i === 0 ? 1 : -1; f.invuln = spawnDuration(f); f.hitstun = 0; f.stun = 0; f.frozen = 0;
    f.burn = 0; f.slow = 0; f.attack = null; f.inputBuffer = {}; f.crouching = false; f.crouchAmount = 0;
    f.wet = 0; f.wetBy = null; f.marked = 0; f.markedBy = null; f.grapple = null;
    f.ledge = null; f._ledgeGrabs = 0; f._ledgeLock = 0; f.dodgeTime = 0; f.dodgeCooldown = 0;
    f.dropThrough = 0; f._dropPlatform = null; f._dropFastFallLatch = false; f._dropJumpGrace = 0;
    startSpawn(f, 'respawn'); // positions de départ, invuln = durée d'animation
  });
  announce('MORT SUBITE', 1000);
  updateHud();
}
function resolveMatchOver() {
  const [a, b] = game.fighters;
  // Double KO simultané : mort subite, y compris en mort subite
  // (relance à 500 %, jamais de vainqueur arbitraire).
  if (a.stocks <= 0 && b.stocks <= 0) { startSuddenDeath(); return; }
  endMatch(a.stocks > 0 ? 0 : 1, game.suddenDeath ? 'mort subite' : 'élimination');
}

// ---------- Interactions élémentaires (matrice 15 paires, symétrique) ----------
function entityMoveKind(ent, isProjectile) {
  if (isProjectile) return ent.element === 'foudre' ? 'lightning' : 'projectile';
  if (ent.type === 'beam') return 'wave';
  if (ent.type === 'cone' || ent.type === 'phenix') return 'zone';
  if (ent.type === 'wave' && ent.element === 'air') return 'tornado'; // Tornade horizontale
  if (ent.type === 'blizzard') return 'zone';
  return ent.type; // wave, trap, pillar, zone, tornado, explosion
}
function entityBox(ent, isProjectile) {
  if (isProjectile) {
    return { x: ent.x - ent.radius, y: ent.y - ent.radius, w: ent.radius * 2, h: ent.radius * 2 };
  }
  if (ent.type === 'wave') { // étendue visuelle exacte (D7)
    return { x: ent.facing > 0 ? ent.x - ent.w * 0.55 : ent.x - ent.w * 0.5,
      y: ent.y - ent.h, w: ent.w * 1.05, h: ent.h };
  }
  if (ent.type === 'cone') { // cône devant le lanceur (Souffle du dragon)
    const halfH = 30 + (ent.range || 200) * 0.36;
    return { x: ent.facing > 0 ? ent.x : ent.x - (ent.range || 200),
      y: ent.y - halfH, w: ent.range || 200, h: halfH * 2 };
  }
  if (ent.type === 'beam') { // centré sur y (torse), rectangle dessiné
    return { x: ent.facing > 0 ? ent.x : ent.x - ent.w, y: ent.y - ent.h / 2, w: ent.w, h: ent.h };
  }
  if (ent.type === 'pillar') {
    const grown = ent.riseTime > 0 ? Math.min(1, (ent.age || 0) / ent.riseTime) : 1;
    return { x: ent.x - ent.w / 2, y: ent.y - ent.h * grown, w: ent.w, h: ent.h * grown };
  }
  // Piège au sol : boîte d'interaction haute (la boule de feu vole à -58 px,
  // elle doit pouvoir fondre le sol gelé en passant au-dessus).
  if (ent.type === 'trap') return { x: ent.x - ent.w / 2, y: ent.y - 72, w: ent.w, h: 72 };
  const r = ent.radius || 80, h = ent.h ?? r * 2;
  return { x: ent.x - r, y: ent.y - h / 2, w: r * 2, h, circle: true }; // ellipse visuelle
}
const entDamage = (ent, base) => (base ?? 0) * (ent.damageMul ?? 1) + (ent.damageBonus ?? 0);
// Zones elliptiques (D7) : le test suit le visuel croissant, coins exclus.
// Facteurs de croissance partagés avec render.js (zone 0,35+0,65·grow,
// explosion 0,15+0,85·progress).
function zoneRadii(e) {
  const progress = clamp(e.age / Math.max(0.01, e.age + Math.max(0, e.life)), 0, 1);
  const k = e.type === 'explosion' ? 0.15 + 0.85 * progress
    : 0.35 + 0.65 * clamp(progress / 0.16, 0, 1);
  const rx = (e.radius || 80) * k;
  const ry = ((e.h ?? (e.radius || 80) * 2) / 2) * k;
  const cx = e.def?.bothSides === false ? e.x + (e.facing || 1) * (e.radius || 80) : e.x;
  return { cx, cy: e.y, rx, ry };
}
function ellipseHitsFighter(cx, cy, rx, ry, f) {
  const hb = hurtbox(f);
  const px = clamp(cx, hb.x, hb.x + hb.w), py = clamp(cy, hb.y, hb.y + hb.h);
  return ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 <= 1;
}
const zoneHitsFighter = (e, f) => {
  const { cx, cy, rx, ry } = zoneRadii(e);
  return ellipseHitsFighter(cx, cy, rx, ry, f);
};

// Cooldown de paire partagé par les deux camps (étape 3) : une
// interaction par paire toutes les INTERACTION_LIMITS.pairCooldown
// secondes, quel que soit le camp qui la déclenche. Horloge de match
// (game.time), remise à zéro au départ, mort subite et reset entraînement.
function interactionReady(fx) {
  const until = (game._interactionCooldowns || {})[pairKey(...fx.pair)] || 0;
  return game.time >= until;
}
function armInteractionCooldown(fx) {
  game._interactionCooldowns ??= {};
  game._interactionCooldowns[pairKey(...fx.pair)] =
    game.time + (fx.cooldown ?? INTERACTION_LIMITS.pairCooldown);
}
// Nettoyage réciproque des statuts (voir interactions.js règle 3).
function cleanseStatus(f, status) {
  if (status === 'burn') { f.burn = 0; f.burnDps = 0; }
  else if (status === 'wet') { f.wet = 0; f.wetBy = null; }
  else if (status === 'marked') { f.marked = 0; f.markedBy = null; }
  else if (status === 'chill') { f.slow = 0; f.freezeGauge = 0; }
}
function suppressHitStatus(hit, status) {
  if (status === 'burn') hit.burn = null;
  else if (status === 'wet') hit.wet = null;
  else if (status === 'marked') hit.mark = null;
  else if (status === 'chill') { hit.slow = null; hit.freezeGauge = 0; }
}

// Phénomène neutre d'interaction : entité inerte sans propriétaire
// (owner -1), télégraphiée par son nom, sa forme et l'anneau de son
// rayon exact (rendu drawEffect, type 'interaction'). Aucun dégât ni
// force avant la fin du télégraphe. Cas particuliers portés par des
// entités existantes neutres : mur de glace (plateforme solide,
// destructible par les deux camps) et flaques/nappe (pièges de
// friction owner -1 : la friction s'applique aux deux camps).
function spawnInteractionPhenomenon(fx, x, y, groundY) {
  showInteractionMsg(fx, x, y);
  const [elA, elB] = fx.pair;
  // Signature sonore de la paire : les deux matières, panoramiquées
  // au point de contact, jamais un son de camp.
  const pan = panForX(x);
  sound.play('hit', { pan, element: elA, intensity: 0.45 });
  sound.play('hit', { pan, element: elB, intensity: 0.45 });
  particles.spawnElement(x, y, elA, { count: 12, angle: -Math.PI / 2, spread: 2.4, speed: 260 });
  particles.spawnElement(x, y, elB, { count: 12, angle: -Math.PI / 2, spread: 2.4, speed: 260 });
  const base = {
    owner: -1, element: elA, element2: elB,
    color: ELEMENTS[elA].color, color2: ELEMENTS[elB].color,
    glow: ELEMENTS[elA].glow, def: {}, inert: true, hitDone: true,
    age: 0, damageMul: 1, damageBonus: 0, _interactionDone: true,
    interaction: fx.type, interactionName: fx.name, shape: fx.shape,
    pair: [...fx.pair],
  };
  if (fx.phenomenon === 'ice-wall') {
    const gy = groundY ?? groundAt(x, y) ?? 0;
    const wall = { ...base, type: 'pillar', x, y: gy, w: 120, h: 90,
      hp: 2, life: fx.duration, iceWall: true,
      telegraph: fx.telegraph, radius: fx.radius };
    game.effects.push(wall);
    return wall;
  }
  if (fx.phenomenon === 'puddle' || fx.phenomenon === 'mud') {
    const gy = groundY ?? groundAt(x, y) ?? 0;
    const trap = { ...base, type: 'trap', x, y: gy,
      w: fx.radius * 2, h: 20, life: fx.telegraph + fx.duration,
      trap: true, noDamage: true,
      // Flaque glissante (friction quasi nulle) ou boue (adhérence
      // forte) : même friction pour les deux camps (owner -1).
      frictionScale: fx.phenomenon === 'puddle' ? 0.18 : 2.6,
      telegraph: fx.telegraph, radius: fx.radius };
    game.effects.push(trap);
    return trap;
  }
  const zone = { ...base, type: 'interaction', x, y,
    radius: fx.radius, h: fx.radius * 1.5,
    life: fx.telegraph + fx.duration,
    phenomenon: fx.phenomenon, damage: fx.damage, control: fx.control,
    telegraph: fx.telegraph, _hitFighters: new Set(), _nextTry: {} };
  game.effects.push(zone);
  return zone;
}

// Vie du phénomène neutre (appelé depuis la boucle des effets, âge et
// durée déjà avancés là). Télégraphe : rien ne touche. Ensuite, selon
// le phénomène : dégâts une fois par combattant (bouclier/esquive =
// non consommé, nouvel essai après 0,3 s, règle D10), soulèvement,
// aspiration, répulsion ou ralentissement — toujours les deux camps.
function updateInteractionPhenomenon(e, dt) {
  if (e.age < (e.telegraph || 0)) return;
  const inside = (f) => !f.dead
    && Math.hypot(f.x - e.x, (f.y - 46) - e.y) <= e.radius;
  for (const f of game.fighters) {
    if (!inside(f)) continue;
    switch (e.phenomenon) {
      case 'thermal': // Attise : colonne ascendante, aucun dégât
        if (canAffect(f)) { f.vy = Math.min(f.vy, -300); f.onGround = false; }
        break;
      case 'trombe': // Trombe : aspiration + soulèvement vers le centre
        if (canAffect(f)) {
          f.vx += clamp(e.x - f.x, -1, 1) * 1500 * dt;
          f.vy = Math.min(f.vy, -240); f.onGround = false;
        }
        break;
      case 'storm': // Orage : répulsion horizontale vers l'extérieur
        if (canAffect(f)) f.vx += (f.x >= e.x ? 1 : -1) * 1700 * dt;
        break;
      case 'snow': // Tempête de neige : slow plafonné, rafraîchi dedans
        if (canAffect(f)) {
          f.slow = Math.max(f.slow, 0.3);
          f.slowFactor = Math.max(INTERACTION_LIMITS.minSlowFactor,
            Math.min(f.slowFactor || 1, INTERACTION_LIMITS.minSlowFactor));
        }
        break;
      default:
        break; // vapeur/poussière : masque seul, aucun effet mécanique
    }
    if (!(e.damage > 0) || e._hitFighters.has(f.playerIndex)) continue;
    if (e.age < (e._nextTry[f.playerIndex] ?? 0)) continue;
    e._nextTry[f.playerIndex] = e.age + 0.3;
    // Coup sans propriétaire : attaquant = cible (aucun crédit de
    // dégâts/journal/ultime pour un camp), éjection depuis le centre.
    queueHit(f, f, {
      damage: Math.min(e.damage, INTERACTION_LIMITS.maxFreeDamage),
      knockback: 210, angle: 55, dir: f.x >= e.x ? 1 : -1,
      stun: Math.min(e.control || 0, INTERACTION_LIMITS.maxControlLoss),
      move: e.interactionName || 'Interaction',
      elemental: false, interaction: true, moveKind: 'interaction',
    }, { source: e, onResult: (result) => {
      if (result === 'hit' || result === 'armor') {
        e._hitFighters.add(f.playerIndex);
        // Bris de gel : le bris nettoie marque + gel de l'exposé,
        // quel que soit son camp (réciproque).
        if (e.phenomenon === 'shatter') {
          cleanseStatus(f, 'marked'); cleanseStatus(f, 'chill');
        }
      }
    } });
  }
}

// Collecte des entités participant à la matrice : projectiles, zones/
// effets actifs, objets construits, surfaces — des deux camps, hors
// ultimes, hors entités déjà marquées ou inertes (phénomènes, vapeur,
// mur de glace neutre : pas de chaîne d'interactions).
function interactionEntities() {
  const out = [];
  for (const p of game.projectiles) {
    if (p.life <= 0 || p._interactionDone || p.ult) continue;
    out.push({ ent: p, category: 'projectile', box: p._swept || entityBox(p, true) });
  }
  for (const e of game.effects) {
    if (e.life <= 0 || e._interactionDone || e.inert || e.ult || e.ultZone) continue;
    if (['spawner', 'strikes', 'rupture', 'reseau-orage', 'arc', 'phenix']
        .includes(e.type)) continue;
    out.push({ ent: e, category: 'zone', box: entityBox(e, false) });
  }
  for (const o of game.objects || []) {
    // Objets-plateformes (rempart, bloc, plaque, disque, bulles) :
    // terrain temporaire, pas une attaque — hors matrice, un
    // projectile adverse les détruit normalement par leurs PV.
    if (o.life <= 0 || o._interactionDone || o.platform) continue;
    out.push({ ent: o, category: 'object', box: objectBox(o) });
  }
  for (const s of game.surfaces || []) {
    if (s.life <= 0 || s._interactionDone) continue;
    // Boîte rasante : un projectile à hauteur de jambes ou un objet
    // posé sur la surface la rencontre ; une surface adverse qui la
    // recouvre aussi (même hauteur de sol exigée par le recouvrement).
    out.push({ ent: s, category: 'surface',
      box: { x: s.x - s.w / 2, y: s.y - 26, w: s.w, h: 30 } });
  }
  return out;
}

// Application symétrique du descripteur : les deux entités marquées,
// projectiles consommés, autres durées ×0,5 et dégâts ×0,7, phénomène
// neutre au centre du recouvrement. Aucun camp ne gagne l'échange.
function applyEntityInteraction(fx, A, B) {
  armInteractionCooldown(fx);
  const weaken = (item, consume) => {
    item.ent._interactionDone = true;
    if (consume) { item.ent.life = 0; return; }
    item.ent.life *= fx.lifeMul;
    if (item.ent.damageMul !== undefined) {
      item.ent.damageMul = (item.ent.damageMul ?? 1) * fx.weakenMul;
    }
    if (item.category === 'object' && item.ent.damage != null) {
      item.ent.damage *= fx.weakenMul;
    }
  };
  weaken(A, fx.consumeAttacker);
  weaken(B, fx.consumeDefender);
  // Projectiles consommés : leurs coups en file sont annulés (D4).
  for (const item of [A, B]) {
    if (item.category === 'projectile' && item.ent.life <= 0) {
      for (const en of pendingHits) if (en.source === item.ent) en.cancelled = true;
    }
  }
  const cx = (Math.max(A.box.x, B.box.x)
    + Math.min(A.box.x + A.box.w, B.box.x + B.box.w)) / 2;
  const cy = (Math.max(A.box.y, B.box.y)
    + Math.min(A.box.y + A.box.h, B.box.y + B.box.h)) / 2;
  const groundY = [A, B].find((i) => i.category === 'surface')?.ent.y
    ?? groundAt(cx, cy) ?? undefined;
  spawnInteractionPhenomenon(fx, cx, cy, groundY);
}

function resolveInteractions() {
  if (!settings.interactions || game.countdown > 0) return;
  const items = interactionEntities();
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const A = items[i], B = items[j];
      if (A.ent.owner === B.ent.owner) continue; // jamais son propre camp
      if (A.ent.life <= 0 || B.ent.life <= 0) continue;
      if (A.ent._interactionDone || B.ent._interactionDone) continue;
      if (!overlap(A.box, B.box)) continue;
      const fx = resolveEntityInteraction({
        a: { element: A.ent.element, category: A.category, ult: !!A.ent.ult },
        b: { element: B.ent.element, category: B.category, ult: !!B.ent.ult },
        enabled: true,
      });
      if (!fx || !interactionReady(fx)) continue;
      applyEntityInteraction(fx, A, B);
    }
  }
}

// Clash générique (D9), après les interactions élémentaires qui gardent
// priorité (une entité ayant interagi est exemptée). Projectile contre
// projectile : supérieur détruit inférieur (durabilité réduite d'autant),
// égalité = annulation mutuelle. Projectile contre effet : l'effet détruit
// le projectile si son power est >=, sinon le projectile traverse affaibli.
function resolveGenericClash() {
  const projs = game.projectiles.filter(p => p.life > 0);
  for (let i = 0; i < projs.length; i++) {
    for (let j = i + 1; j < projs.length; j++) {
      const a = projs[i], b = projs[j];
      if (a.owner === b.owner || a.life <= 0 || b.life <= 0) continue;
      if (a._interactionDone || b._interactionDone) continue;
      if (!overlap(a._swept || entityBox(a, true), b._swept || entityBox(b, true))) continue;
      const pa = clashPowerOf(a, true), pb = clashPowerOf(b, true);
      particles.burst((a.x + b.x) / 2, (a.y + b.y) / 2, '#e2e8f0', 16, 340);
      playAt('shield', (a.x + b.x) / 2);
      if (pa === pb) { a.life = 0; b.life = 0; }
      else if (pa > pb) { b.life = 0; a.clashPower = pa - pb; }
      else { a.life = 0; b.clashPower = pb - pa; }
      for (const e of pendingHits) if ((e.source === a && a.life <= 0) || (e.source === b && b.life <= 0)) e.cancelled = true;
    }
  }
  const ents = game.effects.filter(e => !e.inert && !e.trap
    && e.type !== 'spawner' && e.type !== 'strikes' && e.type !== 'rupture'
    && e.type !== 'reseau-orage' && e.life > 0);
  for (const p of projs) {
    if (p.life <= 0 || p._interactionDone) continue;
    for (const e of ents) {
      if (e.owner === p.owner || e._interactionDone) continue;
      if (!overlap(p._swept || entityBox(p, true), entityBox(e, false))) continue;
      const pp = clashPowerOf(p, true), ep = clashPowerOf(e, false);
      particles.burst(p.x, p.y, '#e2e8f0', 12, 300); playAt('shield', p.x);
      if (pp <= ep) {
        p.life = 0;
        for (const en of pendingHits) if (en.source === p) en.cancelled = true;
      } else p.clashPower = pp - ep;
      break;
    }
  }
  game.projectiles = game.projectiles.filter(p => p.life > 0);
}
// Fragments (shardBurst générique) : à l'impact final (sol après le dernier rebond ou
// contact adversaire), le projectile se brise en fragments
// ralentissants posés au point d'impact (objet armé en différé :
// ils punissent la retombée, ne doublent pas la touche directe).
function spawnShardBurst(p, y) {
  const spec = p.def?.shardBurst;
  if (!spec || p._shardDone) return;
  p._shardDone = true;
  const owner = game.fighters[p.owner];
  if (!owner) return;
  spawnObject(owner, { x: p.x, y: y ?? (p.y + (spec.h || 44) / 2), ...spec });
  particles.burst(p.x, (y ?? p.y), p.color, 18, 340);
  playAt('hit', p.x);
}
function updateEntities(dt) {
  resolveInteractions();
  for (const p of game.projectiles) {
    p.age += dt; p.vy += (p.gravity || 0) * dt;
    // Verrouillage : poursuite limitée (virage borné en
    // rad/s pendant def.homing.duration, vitesse constante : virage
    // total max ~58°, aucun retournement, saut/esquive la font rater).
    if (p.def?.homing && p.age <= (p.def.homing.duration ?? 0.6)) {
      const target = game.fighters[1 - p.owner];
      const speed = Math.hypot(p.vx, p.vy);
      if (target && !target.dead && speed > 0) {
        const cur = Math.atan2(p.vy, p.vx);
        const want = Math.atan2((target.y - 46) - p.y, target.x - p.x);
        let diff = (want - cur) % (Math.PI * 2);
        if (diff > Math.PI) diff -= Math.PI * 2;
        if (diff < -Math.PI) diff += Math.PI * 2;
        const turn = clamp(diff, -(p.def.homing.turnRate ?? 1.7) * dt,
          (p.def.homing.turnRate ?? 1.7) * dt);
        p.vx = Math.cos(cur + turn) * speed;
        p.vy = Math.sin(cur + turn) * speed;
      }
    }
    const prevBottom = p.y + p.radius;
    const prevX = p.x, prevY = p.y;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.life -= dt;
    // Mur de glace : le projectile s'y écrase (1 coup sur les 2 requis).
    const wall = game.effects.find(e => e.iceWall && e.life > 0 && e.owner !== p.owner
      && overlap(entityBox(p, true), { x: e.x - e.w / 2, y: e.y - e.h, w: e.w, h: e.h }));
    if (wall && p.life > 0) {
      wall.hp -= 1; p.life = 0;
      particles.burst(p.x, p.y, '#bae6fd', 12, 280);
      if (wall.hp <= 0) wall.life = 0;
    }
    // Collision avec le dessus des plateformes (fines comprises) : un
    // projectile qui retombe ne traverse plus le décor.
    if (p.vy >= 0) {
      for (const plat of PLATFORMS) {
        // D3 : les projectiles d'ultime descendants traversent les
        // plateformes fines (sinon 0 touché sous une fine), pas la principale.
        if (p.ult && !plat.main) continue;
        if (p.x >= plat.x && p.x <= plat.x + plat.w
            && prevBottom <= plat.y + 2 && p.y + p.radius >= plat.y) {
          // groundBounce générique : rebond au sol borné (groundBounce), la
          // vie est prolongée le temps du second arc ; au-delà, brisure.
          if (p.bouncesLeft > 0 && p.def?.groundBounce && !p.hitDone) {
            p.bouncesLeft--;
            p.y = plat.y - p.radius - 1;
            p.vy = -Math.max(p.def.groundBounce.minVy ?? 300,
              Math.abs(p.vy) * (p.def.groundBounce.vyMul ?? 0.58));
            p.vx *= p.def.groundBounce.vxMul ?? 0.82;
            p.life = Math.max(p.life, 0.75);
            particles.burst(p.x, plat.y - 4, p.color, 14, 300);
            playAt('hit', p.x);
            break;
          }
          spawnShardBurst(p, plat.y - ((p.def?.shardBurst?.h || 44) / 2));
          p.life = 0;
          // onGroundObject (aiguille plantée) : au sol sans toucher, devient marche/objet.
          if (p.def?.onGroundObject && !p.hitDone) {
            const own = game.fighters[p.owner];
            if (own) spawnObject(own, { x: p.x,
              y: plat.y - ((p.def.onGroundObject.h || 36) / 2),
              ...p.def.onGroundObject });
          }
          break;
        }
      }
    }
    const foe = game.fighters[1 - p.owner], owner = game.fighters[p.owner];
    // Collision balayée sur le segment parcouru : ni tunneling à haute
    // vitesse, ni naissance derrière une cible à bout portant sans effet.
    const swept = {
      x: Math.min(prevX, p.x) - p.radius, y: Math.min(prevY, p.y) - p.radius,
      w: Math.abs(p.x - prevX) + p.radius * 2, h: Math.abs(p.y - prevY) + p.radius * 2,
    };
    p._swept = swept;
    if (!p.hitDone && p.life > 0 && overlap(swept, hurtbox(foe))) {
      queueHit(owner, foe, { damage: entDamage(p, p.def.damage), knockback: p.def.knockback, angle: p.def.angle,
        dir: Math.sign(p.vx) || owner.facing, burn: p.def.burn, slow: p.def.slow, stun: p.def.stun,
        push: p.def.push, pull: p.def.pull, pullDecay: p.def.pullDecay,
        freezeGauge: p.def.freezeGauge, prisonFreeze: p.def.prisonFreeze,
        ...hitStatusFields(p.def),
        move: p.def.name || 'projectile', ult: !!p.ult, ultUid: p.ultUid, elemental: true, moveKind: 'projectile' },
        { source: p, onResult: (result) => {
          if (result === 'hit' || result === 'shield' || result === 'armor') {
            p.hitDone = true; p.life = 0;
            spawnShardBurst(p); // grêle : fragments à l'impact final
            // Boule ardente : elle explose au contact (visuel seul, la
            // touche est déjà appliquée par le projectile).
            if (p.def?.explodeVisual) {
              game.effects.push({ owner: p.owner, element: p.element, color: p.color,
                color2: p.color2, glow: p.glow, def: p.def, type: 'explosion',
                x: p.x, y: p.y, radius: p.def.explodeVisual,
                h: p.def.explodeVisual * 1.6, life: 0.26, age: 0, hitOnce: true,
                hitDone: true, facing: Math.sign(p.vx) || 1,
                damageMul: 1, damageBonus: 0 });
              particles.burst(p.x, p.y, p.color, 18, 360);
              playAt('explosion', p.x);
            }
          }
          if (result === 'dodged' || result === 'countered') { p.hitDone = true; p.life = 0; } // i-frames/contre : consommé
        } });
    }
    if (p.y > 30 && Math.abs(p.x) <= 420) p.life = 0;
  }
  game.projectiles = game.projectiles.filter(p => p.life > 0
    && p.x > BLAST.left - 100 && p.x < BLAST.right + 100 && p.y < BLAST.bottom + 100);
  resolveInteractions(); // priorité élémentaire aussi après déplacement
  resolveGenericClash();

  for (const e of game.effects) {
    e.age += dt; e.life -= dt;
    if (e.inert) { // phénomène neutre / mur de glace : pas de hitbox de camp
      if (e.type === 'interaction') updateInteractionPhenomenon(e, dt);
      continue;
    }
    const foe = game.fighters[1 - e.owner], owner = game.fighters[e.owner];
    const def = e.def || {};
    if (e.type === 'reseau-orage') {
      // Réseau d'orage : télégraphie (lignes suivent lanceur, balise
      // et adversaire en temps réel), puis décharge unique suivant la
      // balise si elle est encore là. Contre-jeu : bouclier/esquive
      // au moment de la décharge (applyHit), sortir de portée,
      // détruire la balise (dégâts réduits), interrompre le lanceur
      // pendant la télégraphie (hitstun = réseau coupé).
      const balise = owner ? baliseOf(owner) : null;
      if (owner && foe) {
        e.x = owner.x; e.y = owner.y - 54;
        e.points = reseauPoints(owner, foe, balise);
      }
      if (!e.discharged) {
        e.telegraphT -= dt;
        if (!owner || owner.dead || owner.hitstun > 0) {
          e.life = 0; // interrompu pendant la télégraphie
        } else if (e.telegraphT <= 0) {
          e.discharged = true; e.telegraph = false;
          const dist = Math.hypot(foe.x - owner.x, (foe.y - 46) - (owner.y - 54));
          if (!foe.dead && dist <= (def.range ?? 780)) {
            queueHit(owner, foe, {
              damage: balise ? (def.baliseDamage ?? 27) : def.damage,
              knockback: balise ? (def.baliseKnockback ?? 575) : def.knockback,
              angle: def.angle, dir: foe.x >= owner.x ? 1 : -1,
              stun: def.stun, move: def.name || "Réseau d'orage",
              ult: true, ultUid: e.ultUid, elemental: true, moveKind: 'zone',
            }, { source: e });
            particles.burst(foe.x, foe.y - 52, e.color, 34, 480);
            playAt('zap', foe.x); playAt('heavy', foe.x);
            addTrauma(0.562);
          } else {
            playAt('zap', owner.x); // hors de portée : réseau à vide
          }
        }
      }
    } else if (e.type === 'rupture') {
      // Plaques en séquence de gauche à droite : pilier qui projette
      // en hauteur (hitOnce, riseTime, plafond d'ultime via ultUid)
      // + plaque plateforme temporaire au sommet, qui retombe à
      // l'expiration. Le lanceur n'est pas touché par ses plaques.
      e.tick -= dt;
      if (e.tick <= 0 && e.spawned < e.count) {
        e.tick = e.interval;
        const i = e.spawned++;
        const px = e.x + (i - (e.count - 1) / 2) * (def.spacing || 155);
        game.effects.push({ owner: e.owner, element: e.element, color: e.color,
          color2: e.color2, glow: e.glow, def, type: 'pillar',
          x: px, y: e.y, w: def.plaqueW || 112, h: def.plaqueH || 150,
          life: def.plaqueLife || 0.55, hitOnce: true, age: 0, hitDone: false,
          riseTime: def.riseTime ?? 0.14,
          damage: def.damage, knockback: def.knockback, angle: def.angle,
          damageMul: 1, damageBonus: 0, ult: true, ultUid: e.ultUid });
        if (owner && !owner.dead) {
          spawnObject(owner, { type: 'plaque-rupture', name: def.name,
            x: px, y: e.y - (def.plaqueH || 150) + 11,
            w: def.plaqueW || 112, h: 22, duration: 0.95, platform: true,
            maxPerType: 6, maxPerOwner: 12 });
        }
        particles.burst(px, e.y - 6, e.color, 18, 360);
        playAt('heavy', px);
        addTrauma(0.375);
      }
    } else if (e.type === 'spawner') {
      e.tick -= dt;
      if (e.tick <= 0 && e.spawned < e.count) {
        e.tick = e.interval; e.spawned++;
        const tx = foe.x + (Math.random() - 0.5) * (def.spread || 500);
        game.projectiles.push({ owner: e.owner, element: e.element, color: e.color, color2: e.color2, glow: e.glow,
          def, x: tx, y: -560, vx: (Math.random() - 0.5) * 120, vy: def.fallSpeed || 720,
          gravity: 500, radius: def.radius || 44, life: 2.2, hitDone: false, age: 0, damageMul: 1, damageBonus: 0, ult: true, ultUid: e.ultUid, clashPower: 3 });
      }
    } else if (e.type === 'strikes') {
      e.tick -= dt;
      if (e.tick <= 0 && e.spawned < e.count) {
        e.tick = e.interval; e.spawned++;
        game.effects.push({ owner: e.owner, element: e.element, color: e.color, color2: e.color2, glow: e.glow,
          def, type: 'pillar', x: foe.x + (Math.random() - 0.5) * 90, y: groundAt(foe.x, foe.y) ?? foe.y,
          w: def.radius * 1.4, h: 420, life: 0.22, hitOnce: true, age: 0, hitDone: false,
          damage: def.damage, knockback: def.knockback, angle: def.angle, damageMul: 1, damageBonus: 0, ult: true, ultUid: e.ultUid });
        playAt('zap', foe.x); // impact de foudre sur la cible
      }
    } else if (e.type === 'cone') {
      // Souffle du dragon : cône maintenu ancré au lanceur. Tics faibles
      // qui retiennent, souffle final éjectant à l'extinction si la cible
      // est encore dedans. Lanceur touché/mort = cône coupé, pas de final.
      if (owner.dead || owner.hitstun > 0 || owner.attack?.def !== def) {
        e.life = 0;
      } else {
        e.x = owner.x + e.facing * 14; e.y = owner.y - 58;
        const dx = (foe.x - e.x) * e.facing;
        const dy = (foe.y - 46) - e.y;
        const inside = !foe.dead && dx >= -12 && dx <= e.range
          && Math.abs(dy) <= 30 + Math.max(0, dx) * 0.36;
        e.tick -= dt;
        if (inside && e.tick <= 0 && e.life > 0) {
          e.tick = def.tickInterval || 0.12;
          queueHit(owner, foe, { damage: entDamage(e, def.damage),
            knockback: def.knockback, angle: def.angle, dir: e.facing,
            burn: def.burn, move: def.name || 'Souffle du dragon',
            elemental: true, moveKind: 'zone' }, { source: e });
        }
        if (e.life <= 0 && inside && !e._finalDone) {
          e._finalDone = true;
          queueHit(owner, foe, { damage: entDamage(e, def.finalDamage ?? def.damage),
            knockback: def.finalKnockback ?? def.knockback,
            angle: def.finalAngle ?? def.angle, dir: e.facing,
            burn: def.burn, move: def.name || 'Souffle du dragon',
            elemental: true, moveKind: 'zone' }, { source: e });
          particles.burst(e.x + e.facing * e.range * 0.6, e.y, e.color, 24, 420);
          playAt('explosion', e.x + e.facing * e.range * 0.5);
        }
      }
    } else if (e.type === 'phenix') {
      // Phénix : le lanceur voyage avec la comète (vitesse imposée),
      // touche une fois en traversant, explosion en éventail à l'arrivée.
      // Lanceur touché en route : explosion immédiate sur place.
      e.x += e.vx * dt; e.y += e.vy * dt;
      const interrupted = owner.hitstun > 0;
      if (interrupted) { e.endX = e.x; e.endY = e.y; }
      const arrived = e.life <= 0 || interrupted;
      if (!owner.dead && !arrived) {
        owner.vx = e.vx; owner.vy = e.vy; owner.onGround = false;
        owner.facing = e.vx >= 0 ? 1 : -1;
      }
      if (!e._cometHit && !e._queued
          && ellipseHitsFighter(e.x, e.y, e.radius, e.radius * 0.82, foe)) {
        e._queued = true;
        queueHit(owner, foe, { damage: entDamage(e, def.damage),
          knockback: def.knockback, angle: def.angle,
          dir: e.vx >= 0 ? 1 : -1, burn: def.burn,
          move: def.name || 'Phénix', ult: true, ultUid: e.ultUid,
          elemental: true, moveKind: 'zone' },
          { source: e, onResult: (result) => {
            e._queued = false;
            if (result === 'hit' || result === 'shield' || result === 'armor'
              || result === 'dodged') e._cometHit = true;
          } });
      }
      if (arrived) {
        e.life = 0;
        if (!owner.dead) {
          game.effects.push({ owner: e.owner, element: e.element, color: e.color,
            color2: e.color2, glow: e.glow,
            def: { ...def, damage: def.explosionDamage,
              knockback: def.explosionKnockback, angle: def.explosionAngle },
            type: 'explosion', x: e.endX, y: e.endY,
            radius: def.explosionRadius, h: def.explosionRadius * 1.45,
            life: 0.34, age: 0, hitOnce: true, hitDone: false, facing: e.facing,
            damage: def.explosionDamage, knockback: def.explosionKnockback,
            angle: def.explosionAngle, ult: true, ultUid: e.ultUid,
            damageMul: 1, damageBonus: 0, fan: true });
          // Recul propre du phénix : petit rebond arrière/haut, punissable.
          if (!interrupted) {
            owner.vx = -e.vx * 0.22; owner.vy = Math.min(owner.vy, -280);
            owner.onGround = false;
          }
          particles.burst(e.endX, e.endY, e.color, 38, 540);
          playAt('explosion', e.endX);
          addTrauma(0.562);
        }
      }
    } else if (e.type === 'wave' || e.type === 'beam') {
      e.x += (e.vx || 0) * dt;
      e.tick -= dt;
      // Glacier : surfaces gelées laissées derrière la vague et
      // cristaux surgissant sur son trajet (piliers brefs qui
      // projettent en hauteur, jauge réduite par cristal, plafond
      // d'ultime commun via ultUid).
      if (def.surfaceTrail && owner && !owner.dead) {
        e._surfT = (e._surfT ?? 0) - dt;
        if (e._surfT <= 0) {
          e._surfT = def.surfaceTrail.interval ?? 0.2;
          spawnSurface(owner, { x: e.x, y: e.y, ...def.surfaceTrail });
        }
      }
      if (def.crystalInterval && e.life > 0) {
        e._crystalT = (e._crystalT ?? def.crystalInterval) - dt;
        if (e._crystalT <= 0) {
          e._crystalT = def.crystalInterval;
          game.effects.push({ owner: e.owner, element: e.element, color: e.color,
            color2: e.color2, glow: e.glow,
            def: { ...def, freezeGauge: 8, slow: { factor: 0.5, duration: 1.2 } },
            type: 'pillar', x: e.x, y: e.y, w: 58, h: 132,
            life: 0.5, hitOnce: true, age: 0, hitDone: false,
            riseTime: 0.12, damage: def.crystalDamage ?? 6,
            knockback: def.crystalKnockback ?? 430,
            angle: def.crystalAngle ?? 72,
            damageMul: 1, damageBonus: 0, ult: !!e.ult, ultUid: e.ultUid });
          particles.burst(e.x, e.y - 8, e.color, 16, 340);
          playAt('heavy', e.x);
        }
      }
      const box = entityBox(e, false);
      // D12 : le mur de glace arrête la vague adverse.
      const wall = game.effects.find(w => w.iceWall && w.life > 0 && w.owner !== e.owner
        && overlap(box, { x: w.x - w.w / 2, y: w.y - w.h, w: w.w, h: w.h }));
      if (wall) {
        e.life = 0;
        particles.burst(wall.x, wall.y - wall.h / 2, '#bae6fd', 16, 320);
      } else if (overlap(box, hurtbox(foe))) {
        if (e.ult || def.carry) {
          if (!e.hitDone && !e._queued) {
            e._queued = true;
            queueHit(owner, foe, { damage: entDamage(e, def.damage), knockback: def.knockback, angle: def.angle, dir: e.facing, push: def.push, pull: def.pull, pullDecay: def.pullDecay, slow: def.slow, freezeGauge: def.freezeGauge, ...hitStatusFields(def), move: def.name || 'vague', ult: !!e.ult, ultUid: e.ultUid, elemental: true, moveKind: 'wave' },
              { source: e, onResult: (result) => {
                e._queued = false;
                if (result === 'hit' || result === 'shield' || result === 'armor') e.hitDone = true;
                if (result === 'hit') e._carryHit = true; // D10 : pas de carry sur bouclier
                if (result === 'dodged' || result === 'countered') e.hitDone = true; // D11 lingering / contre
              } });
          }
          if (e._carryHit && !e._finalDone && canAffect(foe)) foe.vx += e.facing * (def.pushForce || 300) * dt * 3;
        } else if (e.tick <= 0) {
          e.tick = def.tickInterval || 0.14;
          queueHit(owner, foe, { damage: entDamage(e, def.damage), knockback: 60, angle: 12, dir: e.facing, pushOnly: true, move: def.name || 'jet', elemental: true, moveKind: 'wave' },
            { source: e, onResult: (result) => {
              if (result === 'hit') { // D10 : pas de poussée sur bouclier/esquive
                foe.vx += e.facing * (def.pushForce || 400) * 0.22;
                if (Math.abs(foe.x) > 720) foe.vx = clamp(foe.vx, -420, 420); // frein du jet repoussé avec les limites
              }
            } });
        }
      }
        // Raz-de-marée : emporté puis projeté en fin de vague. La
        // projection part après finalAfter si la cible portée est
        // encore proche de la vague (échappée au loin = pas de final,
        // bouclier/esquive tranchés par applyHit comme un coup).
        if (def.finalEject && e._carryHit && !e._finalDone
            && e.age >= (def.finalAfter ?? 1)) {
          if (Math.abs(foe.x - e.x) <= (def.finalRadius || 320)) {
            e._finalDone = true;
            queueHit(owner, foe, { damage: entDamage(e, def.finalDamage ?? def.damage),
              knockback: def.finalKnockback ?? def.knockback,
              angle: def.finalAngle ?? def.angle, dir: e.facing,
              ...hitStatusFields(def), move: def.name || 'vague',
              ult: !!e.ult, ultUid: e.ultUid, elemental: true,
              moveKind: 'wave' }, { source: e });
            particles.burst(e.x, e.y - e.h * 0.6, e.color, 30, 480);
            playAt('explosion', e.x);
          } else if (e.age >= (def.finalAfter ?? 1) + 0.35) {
            e._finalDone = true; // cible échappée : pas de projection
          }
        }
    } else if (e.ultZone) {
      e.tick -= dt;
      // Ouragan mobile : avance bornée dans l'arène, orientable
      // légèrement à l'axe du lanceur (steer), sans retournement sec.
      if (def.pattern === 'ouragan') {
        const steer = clamp(owner?._axisX || 0, -1, 1) * (def.steer || 0);
        const targetVx = e.facing * (def.speed || 235) + steer;
        e.vx += clamp(targetVx - (e.vx || 0), -420 * dt, 420 * dt);
        e.x = clamp(e.x + e.vx * dt, -760, 760);
      }
      const dx = foe.x - e.x;
      // Ellipse visuelle exacte, plus de +60 px (D7).
      const inside = ellipseHitsFighter(e.x, e.y, e.radius, (e.h ?? e.radius * 2) / 2, foe);
      if (inside) {
        // pullForce: 0 (Blizzard) = aucune aspiration. D10 : aucune
        // aspiration sur invulnérable/esquive/bouclier.
        const pull = def.pullForce ?? 500;
        if (pull > 0 && canAffect(foe)) { foe.vx += -Math.sign(dx) * pull * dt; foe.vy -= 260 * dt; }
        // Ouragan : soulève (liftForce) et transporte latéralement à
        // la vitesse du cyclone, mêmes gardes D10.
        if (def.liftForce && canAffect(foe)) {
          foe.vy -= def.liftForce * dt;
          foe.vx += ((e.vx || 0) - foe.vx) * Math.min(1, 5 * dt);
          foe.onGround = false;
        }
        if (e.tick <= 0) {
          e.tick = def.tickInterval || 0.28;
          queueHit(owner, foe, { damage: entDamage(e, def.damage), knockback: def.tickKnockback ?? 90, angle: 70, dir: Math.sign(dx) || 1,
            highScaling: def.tickHighScaling,
            slow: def.slow, freeze: e.life < 0.4 ? def.freeze : null, freezeGauge: def.freezeGauge,
            ...hitStatusFields(def),
            move: def.name || 'ultime', ult: true, ultUid: e.ultUid, elemental: true, moveKind: 'zone' },
            { source: e });
        }
      }
      if (e.life <= 0 && def.finalEject && inside) {
        queueHit(owner, foe, { damage: def.finalDamage ?? 6, knockback: def.finalKnockback ?? def.knockback, angle: def.finalAngle ?? def.angle, dir: def.pattern === 'ouragan' ? (Math.sign(e.vx) || owner.facing) : (Math.sign(dx) || owner.facing), freezeGauge: def.freezeGauge, move: def.name || 'ultime', ult: true, ultUid: e.ultUid, elemental: true, moveKind: 'zone' },
          { source: e });
      }
    } else if (e.trap) {
      if (Math.abs(foe.x - e.x) < e.w / 2 && Math.abs(foe.y - e.y) < 10 && foe.onGround) {
        // D10 : pas de slow sur invulnérable/esquive/bouclier.
        if (canAffect(foe)) { foe.slow = Math.max(foe.slow, 0.25); foe.slowFactor = def.slow?.factor ?? 0.75; }
        // Sol gelé : les 4 % des données sont des dégâts directs, une fois,
        // au premier contact au sol (la traînée de Glissade n'en inflige pas).
        if (!e.hitDone && !e._queued && !e.noDamage && (def.damage ?? 0) > 0) {
          e._queued = true;
          queueHit(owner, foe, { damage: entDamage(e, def.damage), knockback: def.knockback,
            angle: def.angle, dir: foe.x >= e.x ? 1 : -1, slow: def.slow, freezeGauge: def.freezeGauge,
            ...hitStatusFields(def), move: def.name || 'piège', elemental: true, moveKind: 'trap' },
            { source: e, onResult: (result) => {
              e._queued = false;
              if (result === 'hit' || result === 'shield' || result === 'armor' || result === 'dodged' || result === 'countered') e.hitDone = true;
            } });
        }
      }
    } else if (e.hitOnce) {
      let touches;
      if (e.type === 'pillar') {
        // riseTime : la hitbox grandit pendant la montée du pilier.
        const grown = e.riseTime > 0 ? Math.min(1, e.age / e.riseTime) : 1;
        touches = overlap({ x: e.x - e.w / 2, y: e.y - e.h * grown, w: e.w, h: e.h * grown }, hurtbox(foe));
      } else {
        touches = zoneHitsFighter(e, foe); // ellipse croissante, coins exclus (D7)
      }
      if (!e.hitDone && !e._queued && touches) {
        const dir = foe.x >= e.x ? 1 : -1;
        e._queued = true;
        queueHit(owner, foe, { damage: entDamage(e, e.damage ?? def.damage), knockback: e.knockback ?? def.knockback,
          angle: e.angle ?? def.angle, dir, burn: def.burn, slow: def.slow, stun: def.stun, push: def.push,
          pull: def.pull, pullDecay: def.pullDecay,
          freezeGauge: def.freezeGauge, ...hitStatusFields(def),
          move: def.name || e.type, ult: !!e.ult, ultUid: e.ultUid, elemental: true, moveKind: entityMoveKind(e, false) },
          { source: e, onResult: (result) => {
            e._queued = false;
            // D11 : esquive réussie dans une hitbox persistante = activation
            // consommée, pas de touche à la sortie d'invulnérabilité.
            if (result === 'hit' || result === 'shield' || result === 'armor' || result === 'dodged' || result === 'countered') e.hitDone = true;
          } });
      }
      // D10 : aspiration/poussée avec les mêmes gardes que applyHit,
      // rayon visuel exact (plus de +70).
      if (def.pullForce && canAffect(foe) && zoneHitsFighter(e, foe)) {
        foe.vx += -Math.sign(foe.x - e.x) * def.pullForce * dt;
      }
      if (def.pushForce && canAffect(foe) && touches) {
        foe.vx += (foe.x >= e.x ? 1 : -1) * def.pushForce * 2.2 * dt;
      }
    }
  }
  game.effects = game.effects.filter(e => e.life > 0);
  // Primitives vague 1, toujours avant resolvePendingHits (collecte D4).
  updateObjects(dt);
  updateSurfaces(dt);
  resolveDeflect();
}

// HUD : références DOM cachées une fois, écritures seulement si la valeur
// affichée change (updateHud tourne à chaque pas de simulation).
let hudEls = null;
const hudCache = new WeakMap();
function hudSet(el, key, value, apply) {
  let m = hudCache.get(el);
  if (!m) hudCache.set(el, m = new Map());
  if (m.get(key) === value) return;
  m.set(key, value); apply(value);
}
function hudText(el, value) { hudSet(el, 'text', value, v => { el.textContent = v; }); }
// Écritures DOM conditionnelles génériques (refreshSelect/refreshJoin
// tournent à chaque rAF : innerHTML/textContent/className identiques
// ne doivent pas invalider le layout à 120 Hz).
function domText(el, value) { hudSet(el, 'text', value, v => { el.textContent = v; }); }
function domHTML(el, value) { hudSet(el, 'html', value, v => { el.innerHTML = v; }); }
function domClassName(el, value) {
  hudSet(el, 'className', value, v => { el.className = v; });
}
function domClassToggle(el, cls, on) {
  if (el.classList.contains(cls) !== !!on) el.classList.toggle(cls, !!on);
}
function hudStyle(el, prop, value) {
  hudSet(el, 'style:' + prop, value, v => { el.style[prop] = v; });
}
function getHudEls() {
  if (hudEls) return hudEls;
  hudEls = {
    timer: $('hud-timer'),
    players: [0, 1].map(i => {
      const el = $(i === 0 ? 'hud-p1' : 'hud-p2');
      const ult = el.querySelector('.hud-ult');
      return {
        root: el,
        element: el.querySelector('.hud-element'),
        pct: el.querySelector('.hud-percent'),
        stocks: el.querySelector('.hud-stocks'),
        ult, ultFill: ult.querySelector('.hud-ult-fill'),
        ultLabel: ult.querySelector('.hud-ult-label'),
      };
    }),
  };
  return hudEls;
}
function updateHud() {
  // Timer/mode réécrit ici : startMatch appelle updateHud avant le compte à
  // rebours, donc aucune étiquette d'entraînement ne survit au match suivant.
  const hud = getHudEls();
  const t = Math.max(0, Math.ceil(game.timer));
  hudText(hud.timer, game.mode === 'training' || game.suddenDeath ? '∞'
    : settings.time === 0 ? '∞'
    : Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'));
  hudSet(hud.timer, 'low', game.mode !== 'training' && !game.suddenDeath && settings.time !== 0 && t <= 30,
    v => hud.timer.classList.toggle('timer-low', v));
  game.fighters.forEach((f, i) => {
    const el = hud.players[i];
    // Nom d'élément supprimé hors tournoi (silhouette + bandeau le
    // disent) ; en tournoi seul le nom du joueur reste.
    hudText(el.element, game.mode === 'tournament' ? game.names[i] : '');
    hudText(el.pct, Math.floor(f.percent) + '%');
    hudStyle(el.pct, 'color', f.percent < 50 ? '#e8eefc' : f.percent < 100 ? '#fbbf24' : f.percent < 150 ? '#fb923c' : '#ef4444');
    // Palier de danger (vague 5, affichage seul) : halo et échelle CSS.
    hudSet(el.pct, 'tier', f.percent < 50 ? 0 : f.percent < 100 ? 1 : f.percent < 150 ? 2 : 3,
      v => { el.pct.className = 'hud-percent' + (v ? ' tier-' + v : ''); });
    hudSet(el.root, '--el', f.color, v => el.root.style.setProperty?.('--el', v));
    hudText(el.stocks, game.mode === 'training' ? '∞' : '◆'.repeat(Math.max(0, f.stocks)));
    hudStyle(el.stocks, 'color', f.color);
    // Couleur de la barre d'ultime = couleur de l'élément du joueur.
    hudSet(el.ult, '--ult-color', f.color, v => el.ult.style.setProperty?.('--ult-color', v));
    hudStyle(el.ult, 'opacity', settings.ults ? '' : '0.35');
    hudStyle(el.ultFill, 'width', (f.ultGauge / ULT_MAX * 100) + '%');
    hudSet(el.ult, 'ready', settings.ults && f.ultGauge >= ULT_MAX,
      v => el.ult.classList.toggle('ready', v));
    // « ULTIME » seulement quand la jauge est pleine, jamais permanent.
    if (el.ultLabel) hudText(el.ultLabel,
      settings.ults && f.ultGauge >= ULT_MAX ? 'ULTIME' : '');
  });
}

// ---------- Rendu ----------
// Interpolation d'affichage entre pas de simulation 60 Hz : positions
// prev (avant le dernier pas) → curr (état simulé), alpha = reste
// d'accumulateur / STEP. Copies d'affichage uniquement, l'état simulé et
// les flags logiques ne sont jamais mutés ni interpolés. Saut de position
// > seuil (téléportation, réapparition) = snap sur curr.
const INTERP_SNAP = 90;
let renderAlpha = 1;
let frameDt = STEP; // delta réel de la frame, pour les lissages indépendants du framerate
const prevPos = new Map();
function snapshotPositions() {
  prevPos.clear(); // les entités mortes ne s'accumulent pas dans la map
  for (const e of [...game.fighters, ...game.projectiles, ...game.effects, ...(game.objects || [])]) {
    if (Number.isFinite(e.x) && Number.isFinite(e.y)) prevPos.set(e, { x: e.x, y: e.y });
  }
}
function interpPos(prev, curr, alpha) {
  if (!prev || alpha >= 1) return { x: curr.x, y: curr.y };
  if (Math.hypot(curr.x - prev.x, curr.y - prev.y) > INTERP_SNAP) return { x: curr.x, y: curr.y };
  const a = Math.max(0, alpha);
  return { x: prev.x + (curr.x - prev.x) * a, y: prev.y + (curr.y - prev.y) * a };
}
function displayEntity(e) {
  const p = interpPos(prevPos.get(e), e, renderAlpha);
  return p.x === e.x && p.y === e.y ? e : { ...e, x: p.x, y: p.y };
}
// ---------- Caméra prédictive ----------
// Cible = positions prédites à lookahead secondes (vitesses des deux
// combattants, décalage borné), donc le retard de poursuite d'une éjection
// est compensé avant qu'elle ne sorte du cadre. Poursuite par ressort
// critiquement amorti intégré exactement (stable à tout framerate) :
// vitesse continue, bornée en translation comme en zoom (log-échelle,
// taux relatif borné) — aucun à-coup, même quand la cible saute (coup
// reçu, KO, réapparition). Le poids de cadrage d'un mort décroît en
// ~0,45 s (transition vers le survivant) et remonte avant sa réapparition
// (point de respawn connu 1,1 s à l'avance) : la caméra est déjà placée
// quand il réapparaît. Dernier filet : clamp de confinement qui déplace
// le centre au minimum pour garder les vivants dans le cadre (marge
// resserrée avec le poids), prioritaire sur la douceur en cas extrême.
const CAM = {
  lookahead: 0.26, lookX: 400, lookY: 260,
  omega: 7, omegaZoom: 6, maxSpeed: 3000, maxZoomRate: 1.7, // px/s, log-échelle/s
  // Limites vague 1 (±1180/-960/780) : zoom arrière jusqu'à 0,35,
  // proportionnel à l'ancien 0,40 pour ±1020/-840/680 — l'écart extrême
  // complet 2360×1740 px occupe alors 826×609 px d'écran (avant :
  // 816×608), donc les deux combattants aux coins opposés tiennent
  // dans le cadre. Bornes du centre décalées des mêmes deltas que la
  // blast (+160/-120/+100) : l'écart borne->limite reste 260 px en x,
  // 140 px en y, pour suivre une récupération profonde/haute sans
  // coller le combattant au bord du cadre.
  // Vague 2 (haut -1850) : écart extrême complet 2360×2630 px, zoom
  // arrière jusqu'à 0,25 (590×658 px d'écran, coins opposés tenus) ;
  // borne centre haute décalée du même delta que la blast (-890) :
  // -1710, écart borne->limite inchangé (140 px).
  // Vague 3 (limites ±1260/-2000/860) : écart extrême 2520×2860 px,
  // zoom arrière 0,23 (580×658 px d'écran, coins opposés tenus) ;
  // bornes du centre décalées des mêmes deltas que la blast
  // (+80/-150/+80), écarts borne->limite inchangés (260/140 px).
  minScale: 0.23, maxScale: 1.02,
  marginX: 40, feetTop: 150, feetBottom: H - 36, // cadre écran des pieds (tête ~115 px au-dessus)
  boundX: 1000, boundYMin: -1860, boundYMax: 720,
  weightDown: 2.4, weightUp: 3.0, respawnLead: 0.6,
};
function camPoint(f) {
  // Mort en attente de réapparition : viser le point de respawn dès
  // respawnLead secondes avant, pour pré-positionner le cadre.
  if (f.dead && f.stocks > 0 && f.respawn < CAM.respawnLead)
    return { x: 0, y: -340, px: 0, py: -340 };
  return {
    x: f.x, y: f.y,
    px: f.x + clamp((f.vx || 0) * CAM.lookahead, -CAM.lookX, CAM.lookX),
    py: f.y + clamp((f.vy || 0) * CAM.lookahead, -CAM.lookY, CAM.lookY),
  };
}
function cameraTarget(fighters, weights = [1, 1]) {
  const pts = fighters.map(camPoint);
  // Cadrage deux combattants : milieu prédit, zoom historique sur la
  // distance prédite, plafonné par le zoom qui contient positions
  // actuelles ET prédites (boîte englobante + marges tête/pieds).
  let t2 = { x: 0, y: -90, scale: 0.8 };
  if (pts.length === 2) {
    const dist = Math.hypot(pts[0].px - pts[1].px, pts[0].py - pts[1].py);
    const minX = Math.min(pts[0].x, pts[1].x, pts[0].px, pts[1].px);
    const maxX = Math.max(pts[0].x, pts[1].x, pts[0].px, pts[1].px);
    const minY = Math.min(pts[0].y, pts[1].y, pts[0].py, pts[1].py);
    const maxY = Math.max(pts[0].y, pts[1].y, pts[0].py, pts[1].py);
    const fit = Math.min(W / (maxX - minX + 2 * CAM.marginX + 60),
      H / (maxY - minY + (CAM.feetTop - 36) + (H - CAM.feetBottom) + 60));
    t2 = {
      x: clamp((pts[0].px + pts[1].px) / 2, -CAM.boundX, CAM.boundX),
      y: clamp((pts[0].py + pts[1].py) / 2 - 60, CAM.boundYMin, CAM.boundYMax),
      scale: clamp(Math.min(980 / (dist + 620), fit), CAM.minScale, CAM.maxScale),
    };
  }
  const w = Math.min(weights[0] ?? 1, weights[1] ?? 1);
  if (w >= 1 || pts.length < 2) return t2;
  // Cadrage survivant seul, fondu avec le cadrage double selon le poids
  // du combattant en transition (KO ou réapparition).
  const si = (weights[0] ?? 1) >= (weights[1] ?? 1) ? 0 : 1;
  const s = fighters[si], sp = pts[si];
  const speed = Math.hypot(s.vx || 0, s.vy || 0);
  const t1 = {
    x: clamp(sp.px, -CAM.boundX, CAM.boundX),
    y: clamp(sp.py - 80, CAM.boundYMin, CAM.boundYMax),
    scale: clamp(0.88 - speed * 0.00012, 0.62, 0.88),
  };
  return {
    x: t1.x + (t2.x - t1.x) * w,
    y: t1.y + (t2.y - t1.y) * w,
    scale: Math.exp(Math.log(t1.scale) + (Math.log(t2.scale) - Math.log(t1.scale)) * w),
  };
}
// Un pas de ressort critiquement amorti, intégration exacte : la vitesse
// ne saute jamais, le déplacement d'une frame est borné par maxVel*dt.
function springStep(cur, vel, target, omega, dt, maxVel) {
  const d = cur - target, e = Math.exp(-omega * dt);
  let next = target + (d + (vel + omega * d) * dt) * e;
  let v = (vel - omega * (vel + omega * d) * dt) * e;
  const maxStep = maxVel * dt;
  if (Math.abs(next - cur) > maxStep) {
    next = cur + Math.sign(next - cur) * maxStep;
    v = clamp(v, -maxVel, maxVel);
  }
  return [next, v];
}
function updateCamera(dt, fighters) {
  const cam = game.cam;
  if (!(dt > 0) || !fighters.length) return cam;
  fighters.forEach((f, i) => {
    const want = !f.dead ? 1
      : (f.stocks > 0 && f.respawn < CAM.respawnLead)
        ? clamp(1 - f.respawn / CAM.respawnLead, 0, 1) : 0;
    const rate = want > cam.weights[i] ? CAM.weightUp : CAM.weightDown;
    cam.weights[i] += clamp(want - cam.weights[i], -rate * dt, rate * dt);
  });
  const t = cameraTarget(fighters, cam.weights);
  cam.tx = t.x; cam.ty = t.y; cam.tScale = t.scale;
  [cam.x, cam.vx] = springStep(cam.x, cam.vx, t.x, CAM.omega, dt, CAM.maxSpeed);
  [cam.y, cam.vy] = springStep(cam.y, cam.vy, t.y, CAM.omega, dt, CAM.maxSpeed);
  const speed = Math.hypot(cam.vx, cam.vy);
  if (speed > CAM.maxSpeed) { cam.vx *= CAM.maxSpeed / speed; cam.vy *= CAM.maxSpeed / speed; }
  let logS;
  [logS, cam.vLog] = springStep(Math.log(cam.scale), cam.vLog, Math.log(t.scale),
    CAM.omegaZoom, dt, CAM.maxZoomRate);
  cam.scale = clamp(Math.exp(logS), CAM.minScale, CAM.maxScale);
  // Confinement : intervalle de centre gardant chaque vivant dans le
  // cadre ; marge relâchée tant que son poids de cadrage remonte.
  let loX = -Infinity, hiX = Infinity, loY = -Infinity, hiY = Infinity;
  let minFX = Infinity, maxFX = -Infinity, minFY = Infinity, maxFY = -Infinity;
  fighters.forEach((f, i) => {
    if (f.dead) return;
    const slack = (1 - cam.weights[i]) * 260; // px écran tolérés hors cadre en transition
    const mx = (W / 2 - CAM.marginX + slack) / cam.scale;
    loX = Math.max(loX, f.x - mx); hiX = Math.min(hiX, f.x + mx);
    loY = Math.max(loY, f.y - (CAM.feetBottom - H / 2 + slack) / cam.scale);
    hiY = Math.min(hiY, f.y + (H / 2 - CAM.feetTop + slack) / cam.scale);
    minFX = Math.min(minFX, f.x); maxFX = Math.max(maxFX, f.x);
    minFY = Math.min(minFY, f.y); maxFY = Math.max(maxFY, f.y);
  });
  // Intervalle infaisable (coins opposés vague 2 : écart vertical
  // 2630 px au zoom plancher 0,25, les marges pieds/tête ne tiennent
  // plus ensemble) : centrer sur le milieu des combattants, qui les
  // garde tous dans le cadre, plutôt que sur le milieu de
  // l'intervalle vide, qui en sortait un par le bas.
  if (loX <= hiX) { const c = clamp(cam.x, loX, hiX); if (c !== cam.x) { cam.x = c; cam.vx = 0; } }
  else if (minFX <= maxFX) { cam.x = (minFX + maxFX) / 2; cam.vx = 0; }
  if (loY <= hiY) { const c = clamp(cam.y, loY, hiY); if (c !== cam.y) { cam.y = c; cam.vy = 0; } }
  else if (minFY <= maxFY) { cam.y = (minFY + maxFY) / 2 - 46; cam.vy = 0; }
  return cam;
}
function resetCamera(fighters) {
  const cam = game.cam;
  cam.weights = [1, 1]; cam.vx = 0; cam.vy = 0; cam.vLog = 0;
  cam.shakeX = 0; cam.shakeY = 0; cam.shakeT = 0;
  const t = cameraTarget(fighters, cam.weights);
  cam.x = cam.tx = t.x; cam.y = cam.ty = t.y; cam.scale = cam.tScale = t.scale;
  return cam;
}
// Indicateur hors champ : position écran clampée, direction du
// combattant depuis l'indicateur, danger = proximité relative de la
// limite d'éjection la plus proche (0 centre, 1 sur la ligne ; le
// danger suit BLAST, donc l'anneau rouge > 0,85 part à |x| > 1003,
// y < -1573 (vague 2, haut -1850) ou y > 663). Avec les limites élargies, un
// combattant peut rester hors champ plus longtemps pendant sa
// récupération : l'indicateur doit dire où il est et s'il est sur le
// point de sortir. Centre du corps (y-46),
// pas les pieds : la tête sort du cadre avant les pieds.
function offscreenIndicator(f, cam) {
  const sx = (f.x - cam.x) * cam.scale + W / 2;
  const sy = (f.y - 46 - cam.y) * cam.scale + H / 2;
  if (sx >= 30 && sx <= W - 30 && sy >= 30 && sy <= H - 30) return null;
  const ix = clamp(sx, 40, W - 40), iy = clamp(sy, 40, H - 40);
  const danger = clamp(Math.max(
    Math.abs(f.x) / BLAST.right,
    f.y < 0 ? -f.y / -BLAST.top : f.y / BLAST.bottom,
  ), 0, 1);
  return { x: ix, y: iy, sx, sy, angle: Math.atan2(sy - iy, sx - ix), danger };
}
function drawFade() {
  if (fadeT <= 0) return;
  baseTransform();
  ctx.fillStyle = `rgba(7,11,22,${(0.55 * fadeT / FADE_TIME).toFixed(3)})`;
  ctx.fillRect(0, 0, W, H);
}
// Géométries exactes de l'overlay d'entraînement, calculées par les
// mêmes fonctions que le moteur (hurtbox, meleeBoxGeometry, entityBox,
// zoneRadii, objectBox/objectTriggerBox) : ce qui est dessiné est ce
// qui touche, au pixel. Chaque entrée : { category: 'hurt'|'hit'|
// 'entities', kind, phase, label, damage, owner, shape, ... } avec
// shape 'rect' (x,y,w,h), 'ellipse' (cx,cy,rx,ry + bbox x,y,w,h) ou
// 'polygon' (points + bbox). dispFighters : positions interpolées
// d'affichage, les boîtes suivent le stickman dessiné (offset appliqué
// aux boîtes moteur, dimensions inchangées). Exporté via __stick pour
// les tests d'alignement pixel.
function trainingBoxes(dispFighters = game.fighters) {
  const out = [];
  const rect = (e, b, dx = 0, dy = 0) => out.push({
    ...e, shape: 'rect', x: b.x + dx, y: b.y + dy, w: b.w, h: b.h });
  const ellipse = (e, cx, cy, rx, ry, dx = 0, dy = 0) => out.push({
    ...e, shape: 'ellipse', cx: cx + dx, cy: cy + dy, rx, ry,
    x: cx + dx - rx, y: cy + dy - ry, w: rx * 2, h: ry * 2 });
  game.fighters.forEach((f, i) => {
    if (f.dead) return;
    const disp = dispFighters[i] || f;
    const dx = disp.x - f.x, dy = disp.y - f.y;
    rect({ category: 'hurt', kind: 'hurtbox', phase: 'hurt',
      label: 'J' + (i + 1) + ' hurtbox', damage: null, owner: i },
      hurtbox(f), dx, dy);
    const geo = meleeBoxGeometry(f);
    if (geo) {
      rect({ category: 'hit', kind: f.attack.kind === 'grab' ? 'grab' : 'melee',
        phase: attackPhaseOf(f),
        label: f.attack.def.name || f.attack.key || 'coup',
        damage: f.attack.def.damage ?? null, owner: i }, geo, dx, dy);
    }
    const deflect = deflectActive(f);
    if (deflect) {
      const hb = hurtbox(f), r = deflect.radius ?? 38;
      rect({ category: 'hit', kind: 'deflect', phase: 'active',
        label: f.attack.def.name || 'Déviation',
        damage: deflect.pushDamage ?? null, owner: i },
        { x: hb.x - r, y: hb.y - r, w: hb.w + r * 2, h: hb.h + r * 2 }, dx, dy);
    }
  });
  for (const p of game.projectiles) {
    if (p.life <= 0) continue;
    const disp = displayEntity(p);
    // Forme moteur : rectangle balayé (swept), pas le cercle visuel.
    rect({ category: 'entities', kind: 'projectile', phase: 'active',
      label: p.def?.name || 'Projectile',
      damage: entDamage(p, p.def?.damage ?? 0), owner: p.owner },
      p._swept || entityBox(p, true), disp.x - p.x, disp.y - p.y);
  }
  for (const e of game.effects) {
    if (e.life <= 0) continue;
    const disp = displayEntity(e);
    const dx = disp.x - e.x, dy = disp.y - e.y;
    const def = e.def || {};
    const base = { category: 'entities', owner: e.owner,
      label: def.name || e.type, damage: entDamage(e, e.damage ?? def.damage ?? 0) };
    if (e.inert) {
      // Mur de glace neutre : solide/plateforme, boîte exacte du moteur.
      if (e.iceWall) rect({ ...base, kind: 'wall', phase: 'plateforme',
        label: 'Mur de glace (neutre)', damage: null },
        { x: e.x - e.w / 2, y: e.y - e.h, w: e.w, h: e.h }, dx, dy);
      // Phénomène neutre : anneau exact du rayon, phase télégraphe/active.
      if (e.type === 'interaction') ellipse({ ...base, kind: 'interaction',
        phase: e.age < (e.telegraph || 0) ? 'startup' : 'active',
        label: e.interactionName || 'Interaction',
        damage: e.damage || null }, e.x + dx, e.y + dy, e.radius, e.radius);
      if (e.trap) rect({ ...base, kind: 'trap', phase: 'surface',
        label: e.interactionName || 'Flaque neutre', damage: null },
        { x: e.x - e.w / 2, y: e.y - 10, w: e.w, h: 20 }, dx, dy);
      continue;
    }
    // Générateurs : aucune boîte propre, leurs enfants sont dessinés.
    if (e.type === 'spawner' || e.type === 'strikes' || e.type === 'rupture') continue;
    if (e.type === 'reseau-orage') {
      const owner = game.fighters[e.owner];
      if (!owner) continue;
      ellipse({ ...base, kind: 'zone', phase: e.discharged ? 'recovery' : 'startup',
        damage: baliseOf(owner) ? (def.baliseDamage ?? 27) : (def.damage ?? null) },
        owner.x, owner.y - 54, def.range ?? 780, def.range ?? 780);
    } else if (e.type === 'cone') {
      // Trapèze exact du test moteur : dx -12..range, demi-hauteur
      // 30 + max(0,dx)·0,36 autour de (e.x, e.y), orienté par facing.
      const fsign = e.facing || 1, range = e.range || 200;
      const farHalf = 30 + range * 0.36;
      const pts = [
        [e.x - 12 * fsign + dx, e.y - 30 + dy],
        [e.x + range * fsign + dx, e.y - farHalf + dy],
        [e.x + range * fsign + dx, e.y + farHalf + dy],
        [e.x - 12 * fsign + dx, e.y + 30 + dy],
      ];
      const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
      out.push({ ...base, kind: 'cone', phase: 'active', shape: 'polygon',
        points: pts, x: Math.min(...xs), y: Math.min(...ys),
        w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
    } else if (e.type === 'phenix') {
      ellipse({ ...base, kind: 'zone', phase: 'active' },
        e.x, e.y, e.radius, e.radius * 0.82, dx, dy);
    } else if (e.ultZone) {
      ellipse({ ...base, kind: 'zone', phase: 'active' },
        e.x, e.y, e.radius, (e.h ?? e.radius * 2) / 2, dx, dy);
    } else if (e.trap) {
      // Test moteur sur les pieds : |x| < w/2 et |y| < 10 au sol.
      rect({ ...base, kind: 'trap', phase: 'active',
        damage: e.noDamage ? null : base.damage },
        { x: e.x - e.w / 2, y: e.y - 10, w: e.w, h: 20 }, dx, dy);
    } else if (e.type === 'pillar' || e.type === 'wave' || e.type === 'beam') {
      rect({ ...base, kind: e.type, phase: 'active' }, entityBox(e, false), dx, dy);
    } else {
      // Zones/explosions/tornades : ellipse croissante exacte (D7).
      const { cx, cy, rx, ry } = zoneRadii(e);
      ellipse({ ...base, kind: 'zone', phase: 'active' },
        cx, cy, rx, ry, dx, dy);
    }
  }
  for (const o of game.objects || []) {
    if (o.life <= 0) continue;
    const disp = displayEntity(o);
    const dx = disp.x - o.x, dy = disp.y - o.y;
    const body = objectBox(o), trigger = objectTriggerBox(o);
    const sameBox = body.x === trigger.x && body.y === trigger.y
      && body.w === trigger.w && body.h === trigger.h;
    if (o.platform) {
      rect({ category: 'entities', kind: 'object', phase: 'plateforme',
        label: o.name || o.type, damage: null, owner: o.owner }, body, dx, dy);
    } else {
      // Zone de déclenchement = boîte qui touche ; corps = boîte
      // destructible/visuelle, dessinée distincte si elle diffère.
      rect({ category: 'entities', kind: 'object', owner: o.owner,
        phase: o.age < o.armDelay ? 'startup' : 'active',
        label: o.name || o.type, damage: o.damage ?? null }, trigger, dx, dy);
      if (!sameBox) {
        rect({ category: 'entities', kind: 'object-body', phase: 'objet',
          label: (o.name || o.type) + ' (corps)', damage: null, owner: o.owner },
          body, dx, dy);
      }
    }
  }
  for (const s2 of game.surfaces || []) {
    if (s2.life <= 0) continue;
    // Zone moteur : |x - centre| <= w/2, pieds à moins de 8 px de y.
    rect({ category: 'entities', kind: 'surface', phase: 'surface',
      label: 'Surface ' + s2.type, damage: s2.tick?.damage ?? null,
      owner: s2.owner },
      { x: s2.x - s2.w / 2, y: s2.y - 8, w: s2.w, h: 16 });
  }
  return out;
}
function drawFight(opts = {}) {
  baseTransform();
  ctx.fillStyle = '#070b16'; ctx.fillRect(0, 0, W, H);
  const dispFighters = game.fighters.map(displayEntity);
  // Pause/hitstop : image figée, caméra et alpha d'interpolation gelés
  // (avant : alpha forcé à 1 = saut d'affichage, caméra qui dérivait).
  if (!opts.freezeCam) updateCamera(frameDt, dispFighters);
  // Shake rééchantillonné à 60 Hz quelle que soit la fréquence d'écran,
  // figé en pause avec le reste de l'image.
  const cam = game.cam;
  if (!opts.freezeShake) {
    cam.shakeT -= frameDt;
    // Amplitude en trauma² bornée (vague 6) : ±shakeMaxPx au pire.
    const amp = game.trauma * game.trauma * JUICE.shakeMaxPx * 2;
    if (amp <= 0.01) { cam.shakeX = 0; cam.shakeY = 0; }
    else if (cam.shakeT <= 0) {
      cam.shakeX = (Math.random() - 0.5) * amp;
      cam.shakeY = (Math.random() - 0.5) * amp;
      cam.shakeT = STEP;
    }
  }
  const shakeX = cam.shakeX, shakeY = cam.shakeY;
  ctx.translate(W / 2 + shakeX, H / 2 + shakeY);
  ctx.scale(game.cam.scale, game.cam.scale);
  ctx.translate(-game.cam.x, -game.cam.y);
  drawArena(ctx, game.time, {
    camX: game.cam.x, camY: game.cam.y,
    fighters: dispFighters, quality: perf.particleScale(),
    reducedMotion: reducedMotionEffective(),
  });
  for (const s2 of game.surfaces || []) drawSurface(ctx, displayEntity(s2), game.time);
  for (const e of game.effects) {
    if (e.type === 'spawner' || e.type === 'strikes') continue;
    drawEffect(ctx, { ...displayEntity(e), progress: e.age / Math.max(0.01, e.age + e.life) }, game.time);
  }
  for (const o of game.objects || []) drawObject(ctx, displayEntity(o), game.time);
  for (const p of game.projectiles) drawProjectile(ctx, displayEntity(p), game.time);
  for (const f of dispFighters) {
    if (f.dead) continue;
    drawStickman(ctx, {
      ...f, shieldHp: f.shieldHp / 60, shielding: f.shielding,
      invuln: f.invuln, frozen: f.frozen > 0, burning: f.burn > 0,
    }, game.time);
    // Indicateur hors champ : pastille J1/J2 + % , flèche de direction,
    // anneau rouge quand la limite d'éjection approche (danger > 0,85).
    const ind = offscreenIndicator(f, game.cam);
    if (ind) {
      ctx.save(); baseTransform();
      const r = 17 + ind.danger * 4;
      ctx.fillStyle = f.color; ctx.beginPath(); ctx.arc(ind.x, ind.y, r, 0, Math.PI * 2); ctx.fill();
      if (ind.danger > 0.85) {
        ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(ind.x, ind.y, r + 3, 0, Math.PI * 2); ctx.stroke();
      }
      // Chevron pointant vers le combattant, sur le bord de la pastille.
      const ca = Math.cos(ind.angle), sa = Math.sin(ind.angle);
      ctx.fillStyle = f.color; ctx.beginPath();
      ctx.moveTo(ind.x + ca * (r + 12), ind.y + sa * (r + 12));
      ctx.lineTo(ind.x + ca * (r + 2) - sa * 7, ind.y + sa * (r + 2) + ca * 7);
      ctx.lineTo(ind.x + ca * (r + 2) + sa * 7, ind.y + sa * (r + 2) - ca * 7);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#0b1120'; ctx.font = '900 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('J' + (f.playerIndex + 1), ind.x, ind.y - 5);
      ctx.font = '800 10px system-ui';
      ctx.fillText(Math.floor(f.percent) + '%', ind.x, ind.y + 8);
      ctx.restore();
    }
  }
  particles.draw(ctx);
  juice.draw(ctx); // impact frames + pops, par-dessus les combattants
  if (game.mode === 'training' && game.training.showHitboxes) {
    // Boîtes moteur exactes + catégories + légende ancrée en haut à
    // gauche du cadre (coordonnées monde, taille écran constante via
    // uiScale = 1/zoom caméra).
    drawTrainingOverlay(ctx, dispFighters.filter(f => !f.dead), {
      boxes: trainingBoxes(dispFighters),
      cats: game.training.boxCats,
      uiScale: 1 / game.cam.scale,
      legend: { // sous le HUD J1 (coin haut-gauche occupé)
        x: game.cam.x - (W / 2 - 14) / game.cam.scale,
        y: game.cam.y - (H / 2 - 158) / game.cam.scale,
      },
    });
  }
  drawFade();
}
const backdropStats = { draws: 0, skipped: 0 };
let backdropScreen = null;
function drawBackdrop() {
  // Écrans DOM opaques (papier plein) : le canvas de fond n'est
  // visible que pendant le fondu d'entrée (fadeT). Hors fondu, on
  // garde la dernière image au lieu de redessiner arène + 2
  // combattants + particules à chaque rAF pour rien.
  if (fadeT <= 0 && backdropScreen === game.screen) {
    backdropStats.skipped++;
    return;
  }
  backdropScreen = game.screen;
  backdropStats.draws++;
  baseTransform();
  ctx.fillStyle = '#070b16'; ctx.fillRect(0, 0, W, H);
  ctx.translate(W / 2, H / 2 + 40); ctx.scale(0.92, 0.92); ctx.translate(0, 90);
  // Fond de menu vivant : dérive lente de la parallaxe, lumière neutre.
  // Mouvement réduit : cadre et décor figés, aucune particule décorative.
  const reduced = reducedMotionEffective();
  const backdropTime = reduced ? 0 : game.time;
  drawArena(ctx, backdropTime, {
    camX: Math.sin(backdropTime * 0.07) * 150,
    camY: -90 + Math.cos(backdropTime * 0.05) * 26,
    quality: perf.particleScale(), reducedMotion: reduced,
  });
  const demo = [
    { ...makeFighter(0, 'feu'), x: -170, state: 'idle' },
    { ...makeFighter(1, 'glace'), x: 170, state: 'idle' },
  ];
  for (const f of demo) drawStickman(ctx, f, backdropTime);
  particles.draw(ctx);
  if (!reduced && Math.random() < 0.25) particles.spawn((Math.random() - 0.5) * 900, -320, { count: 1, color: '#38bdf8', speed: 26, life: 2.4, size: 3, gravity: -14 });
  drawFade();
}

// ---------- Boucle ----------
let last = performance.now(), acc = 0;
// Fronts montants conservés entre rAF et pas de simulation : à
// 120/144 Hz (et pire en slowmo ×0,35), la plupart des rAF ne
// produisent aucun pas de 60 Hz ; sans ce verrou, un pressed né sur
// un rAF sans pas était écrasé par l'input.update() suivant et
// l'appui disparaissait. Les fronts (et l'axe au moment de l'appui)
// sont fusionnés dans le premier pas qui suit, une seule fois.
const pendingPressed = [null, null];
function latchPressed() {
  input.players.forEach((p, i) => {
    const fresh = Object.keys(p.pressed).filter((k) => p.pressed[k]);
    if (!fresh.length) return;
    if (!pendingPressed[i]) {
      pendingPressed[i] = { pressed: {}, axisX: p.axisX, axisY: p.axisY,
        downDigital: p.downDigital, stickAxisY: p.stickAxisY };
    }
    for (const k of fresh) pendingPressed[i].pressed[k] = true;
    pendingPressed[i].axisX = p.axisX;
    pendingPressed[i].axisY = p.axisY;
    pendingPressed[i].downDigital = p.downDigital;
    pendingPressed[i].stickAxisY = p.stickAxisY;
  });
}
function clearPendingPressed() {
  pendingPressed[0] = null;
  pendingPressed[1] = null;
}
function frame(now) {
  requestAnimationFrame(frame);
  perf.frame(now);
  frameInner(now);
  perf.presentStamp();
  particles.setQuality(perf.particleScale());
  updatePerfOverlay(now);
}
function frameInner(now) {
  navNow = now;
  const rawDt = (now - last) / 1000;
  last = now;
  // Écart > 0,25 s (onglet caché, reprise) : accumulateur remis à zéro,
  // aucun rattrapage en rafale. Sinon delta clampé, max 5 pas plus bas.
  let dt;
  if (!(rawDt >= 0) || rawDt > 0.25) {
    acc = 0; renderAlpha = 1; dt = 0; clearPendingPressed();
  }
  else dt = Math.min(rawDt, 0.1);
  frameDt = dt > 0 ? dt : STEP;
  game.time += dt;
  updateMusicIntensity(); // chaque frame, y compris menus (retour au calme)
  // Shake et fondu ne vivent qu'en combat / hors pause : en pause, l'image
  // figée ne doit ni perdre son shake ni avancer son fondu.
  if (game.screen === 'fight') {
    game.trauma = Math.max(0, game.trauma - dt * JUICE.traumaDecay);
    game.shake = game.trauma * game.trauma * JUICE.shakeMaxPx * 2;
  }
  if (game.screen !== 'pause') fadeT = Math.max(0, fadeT - dt);
  input.update();
  if (input.players.some(p => Object.values(p.pressed).some(Boolean))) perf.inputStamp(now);
  // Hors combat (menus, pause, compte à rebours) : le verrou tap jump suit
  // le stick sans déclencher, pas de saut parasite à la reprise.
  if (game.screen !== 'fight' || game.countdown > 0) {
    game.fighters.forEach((f, i) => syncTapLatch(f, input.players[i]));
  }

  if (game.screen === 'join') {
    // Attribution : tout appui rejoint, sauf B/Rond qui retourne au menu
    // (intercepté avant pollJoin, sinon il attribuerait la manette).
    // Le focus manette désigne « Retour » ; les directions rejoignent,
    // elles ne naviguent pas ici.
    navRefresh();
    if ((input.menuPads || []).some(p => p.backPressed)) {
      unlockAudio(); padNavUsed = true;
      $('btn-join-back')._navActivate?.();
      drawBackdrop(); particles.update(dt);
      return;
    }
    const done = input.pollJoin();
    refreshJoin();
    if (done) { sound.play('confirm'); openSelect(); }
    drawBackdrop(); particles.update(dt);
    return;
  }
  if (game.screen === 'select') {
    // Chaque joueur garde son curseur. Manette : direction dominante +
    // répétition au maintien ; clavier : fronts montants, inchangé.
    // B/Rond (Échap J1) : déverrouille son choix, ou retourne à
    // l'attribution si rien n'est verrouillé de son côté.
    for (let p = 0; p < 2; p++) {
      const inp = input.players[p];
      if (inp.pressed.back) {
        if (game.locked[p]) {
          game.locked[p] = false; cancelLockTimer();
          sound.play('select'); refreshSelect();
        } else {
          input.resetJoin(); show('join'); refreshJoin();
        }
        drawBackdrop(); particles.update(dt);
        return;
      }
      if (game.locked[p]) continue;
      const move = (dir) => {
        const d = dir === 'left' ? 5 : dir === 'right' ? 1 : 3;
        game.cursors[p] = (game.cursors[p] + d) % 6;
        sound.play('select');
      };
      if (input.joinState[p].source === 'gamepad') {
        const dir = navDirFromAxis(inp.axisX, inp.axisY);
        const tr = selectTrackers[p];
        if (tr.dir !== dir) {
          if (dir) move(dir);
          selectTrackers[p] = { dir, next: now + NAV_REPEAT_DELAY };
        } else if (dir && now >= tr.next) {
          move(dir);
          tr.next = now + NAV_REPEAT_INTERVAL;
        }
      } else {
        if (inp.pressed.left) move('left');
        if (inp.pressed.right) move('right');
        if (inp.pressed.up) move('up');
        if (inp.pressed.down) move('down');
      }
      if (inp.pressed.confirm || inp.pressed.attack) lockChoice(p);
    }
    refreshSelect();
    drawBackdrop(); drawSelectPreviews(); particles.update(dt);
    return;
  }
  if (game.screen === 'pause') {
    trainingPause.classList.toggle('hidden', game.mode !== 'training');
    if (game.mode === 'training') trainingPause._refresh();
    if (input.players.some(p => p.pressed.pause)) { show('fight'); sound.startMusic(); }
    else {
      navPoll(now); // après _refresh : réapplique le focus effacé par className
      if (game.screen !== 'pause') { drawBackdrop(); particles.update(dt); return; }
    }
    drawFight({ freezeCam: true, freezeShake: true }); return; // image figée ; retour immédiat : le même appui ne re-pause pas
  }
  if (game.screen === 'gamepads') {
    // Capture de remappage en cours : aucune navigation cette frame, y
    // compris celle où la capture se termine (le bouton capturé, souvent
    // B, ne doit pas enchaîner sur un retour au menu).
    const wasListening = !!remapListening;
    pollGamepadRemap(now);
    if (!wasListening) navPoll(now);
    drawBackdrop(); particles.update(dt); return;
  }
  if (game.screen !== 'fight') {
    navPoll(now); // menu, contrôles, entraînement, stats, réglages, tournoi, résultat
    drawBackdrop(); particles.update(dt); return;
  }

  // Pause (y compris Start de la manette qui vient de prendre la main
  // en entraînement : l'appui compte, il n'est pas avalé par l'attribution)
  const claimedPad = claimTrainingPad();
  if (input.players.some(p => p.pressed.pause) || claimedPad?.pausePressed) {
    clearPendingPressed();
    show('pause'); sound.stopMusic(); return;
  }
  if (game.countdown > 0) {
    const before = Math.ceil(game.countdown);
    game.countdown -= dt;
    const after = Math.ceil(game.countdown);
    if (after !== before && after > 0) announce(String(after), 620);
    if (game.countdown <= 0) announce('GO !', 620);
    for (const f of game.fighters) advanceSpawn(f, dt); // apparition pendant le compte à rebours
    drawFight(); particles.update(dt); juice.update(dt); // caméra déjà au cadre de départ, alpha inchangé
    return;
  }
  if (game.hitstop > 0) {
    game.hitstop -= dt; // secondes réelles : même durée à 60, 120 et 144 Hz
    // Les pressions pendant le gel d'impact entrent dans le buffer.
    game.fighters.forEach((f, i) => { if (!f.dead) captureBuffers(f, input.players[i]); });
    drawFight({ freezeCam: true }); return; // gel d'impact : ni caméra ni alpha ne sautent, le shake vit
  }
  // Chaque rAF de combat actif verrouille ses fronts, pas ou pas ;
  // captureBuffers du pas les consommera via l'entrée fusionnée.
  latchPressed();
  const timeScale = game.slowmo > 0 ? 0.35 : 1;
  if (game.slowmo > 0) game.slowmo -= dt;
  acc += dt * timeScale;
  let steps = 0;
  while (acc >= STEP && steps < 5) {
    acc -= STEP; steps++;
    game.matchElapsed += STEP;
    // Fin du temps (règles playtest frère 2026-12-27) : vainqueur au
    // nombre d'éliminations (stats.kos), vies/%/dégâts infligés ne
    // départagent plus. Égalité d'éliminations : mort subite 1 vie
    // 500 %, sans timer (le timer ne tourne plus en mort subite).
    if (game.mode !== 'training' && settings.time > 0 && !game.suddenDeath) game.timer -= STEP;
    if (game.mode !== 'training' && settings.time > 0 && !game.suddenDeath && game.timer <= 0) {
      const [a, b] = game.fighters;
      game.timer = 0;
      if (a.stats.kos === b.stats.kos) {
        startSuddenDeath();
      } else {
        endMatch(a.stats.kos > b.stats.kos ? 0 : 1,
          `fin du temps — éliminations ${a.stats.kos}–${b.stats.kos}`);
      }
      break;
    }
    const inputs = steps === 1
      ? input.players.map((p, i) => {
          const pend = pendingPressed[i];
          if (!pend) return p;
          return { ...p, axisX: pend.axisX, axisY: pend.axisY,
            downDigital: pend.downDigital, stickAxisY: pend.stickAxisY,
            pressed: { ...p.pressed, ...pend.pressed } };
        })
      : input.players.map(p => ({ ...p, pressed: Object.fromEntries(Object.keys(p.pressed).map(k => [k, false])) }));
    if (steps === 1) clearPendingPressed();
    if (game.mode === 'training') {
      // Mannequin : immobile, ou bouclier levé en permanence (PV restaurés
      // pour pouvoir répéter l'attrapage anti-bouclier).
      const dummy = game.fighters[1];
      if (game.training.dummyMode === 'shield') dummy.shieldHp = 60;
      inputs[1] = {
        axisX: 0, axisY: 0,
        held: { shield: game.training.dummyMode === 'shield' },
        pressed: {},
      };
    }
    snapshotPositions();
    collectingHits = true; pendingHits.length = 0;
    updateFighter(game.fighters[0], inputs[0], STEP);
    if (game.screen === 'fight') updateFighter(game.fighters[1], inputs[1], STEP);
    if (game.screen === 'fight') { separateFighters(); updateEntities(STEP); resolvePendingHits(); }
    collectingHits = false; pendingHits.length = 0;
    if (game.screen === 'fight' && game.matchOver) { resolveMatchOver(); break; }
    if (game.screen !== 'fight') break;
  }
  if (steps === 5) { acc = 0; renderAlpha = 1; }
  else renderAlpha = Math.min(1, Math.max(0, acc / STEP));
  if (steps > 0) updateHud();
  particles.update(dt); juice.update(dt);
  drawFight();
}
function refreshJoin() {
  for (let p = 0; p < 2; p++) {
    const card = $(p === 0 ? 'join-p1' : 'join-p2');
    const join = input.joinState[p];
    domClassToggle(card, 'ready', !!join.source);
    if (join.source) domText(card.querySelector('.join-state'), join.label + ' — prêt');
    else domHTML(card.querySelector('.join-state'), p === 0
      ? 'Manette : un bouton<br>Clavier : Entrée'
      : 'Manette : un bouton<br>Clavier : Entrée du pavé numérique');
  }
  const pads = input.gamepads.filter(g => g.connected);
  // Vue joueur : liste courte seulement, aucun diagnostic navigateur.
  domText($('join-gamepads'), pads.length
    ? 'Manettes : ' + pads.map(g => g.label).join(' · ')
    : 'Manettes : aucune');
}

// ---------- Écrans injectés : entraînement ----------
function elementSelect(value, onChange) {
  const sel = mkEl('select', 'settings-select');
  for (const key of ELEMENT_ORDER) {
    const opt = mkEl('option', '', ELEMENTS[key].name);
    opt.value = key;
    sel.appendChild(opt);
  }
  sel.value = value;
  sel.addEventListener('change', () => onChange(sel.value));
  // Gauche/droite à la manette : cycle les éléments (bouclage), même
  // callback que le changement souris/clavier.
  sel._navAdjust = (dir) => {
    const opts = [...(sel.children || [])].map((o) => o.value);
    if (!opts.length) return;
    const i = opts.indexOf(sel.value);
    sel.value = opts[(i + dir + opts.length) % opts.length];
    onChange(sel.value);
  };
  return sel;
}
function settingsRow(label, sub, control) {
  const row = mkEl('div', 'settings-row');
  const lab = mkEl('div', 'settings-label', label);
  if (sub) lab.appendChild(mkEl('small', '', sub));
  row.appendChild(lab);
  row.appendChild(control);
  return row;
}
function stepper(valueText, onMinus, onPlus) {
  const wrap = mkEl('div', 'settings-stepper');
  const val = mkEl('span', 'settings-value', valueText);
  wrap.appendChild(mkButton('−', onMinus, 'settings-btn'));
  wrap.appendChild(val);
  wrap.appendChild(mkButton('+', onPlus, 'settings-btn'));
  wrap._value = val;
  // Item de navigation unique : gauche/droite = −/+ (répétition au
  // maintien gérée par navPoll), les boutons −/+ restent cliquables.
  wrap._navAdjust = (dir) => { if (dir < 0) onMinus(); else onPlus(); };
  return wrap;
}
function toggleBtn(isOn, onToggle) {
  const b = mkButton(isOn ? 'Activé' : 'Désactivé', () => onToggle(), 'settings-toggle' + (isOn ? ' on' : ''));
  // Manette : droite = activé, gauche = désactivé (A bascule toujours).
  b._navAdjust = (dir) => { if ((dir > 0) !== isOn) onToggle(); };
  return b;
}
// Bouton à deux états libellés (comportement du mannequin) : A bascule,
// gauche/droite choisit directement l'état.
function stateBtn(isOn, labelOn, labelOff, onSet) {
  const b = mkButton(isOn ? labelOn : labelOff,
    () => onSet(!isOn), 'settings-toggle' + (isOn ? ' on' : ''));
  b._navAdjust = (dir) => { if ((dir > 0) !== isOn) onSet(dir > 0); };
  return b;
}
// Attribution solo (entraînement, tournoi sans attribution préalable) :
// la manette qui a navigué les menus devient J1, une manette déjà
// attribuée n'est jamais écrasée par le clavier. Sans geste manette,
// claviers conservés/complétés comme avant.
function ensureInputs() {
  input.assignTrainingPad(lastMenuPadIndex);
}
// Entraînement lancé au clavier/souris, manette prise ensuite : le premier
// appui franc d'une manette non attribuée la met en J1, sans repasser par
// les menus. Renvoie la manette qui vient de prendre la main, ou null.
function claimTrainingPad() {
  if (game.mode !== 'training') return null;
  const j1 = input.joinState[0];
  const j1PadLive = j1.source === 'gamepad'
    && (input.menuPads || []).some((p) => p.index === j1.gamepadIndex);
  if (j1PadLive) return null; // J1 a déjà sa manette : pas de vol
  const pad = (input.menuPads || []).find((p) => p.anyPressed
    && p.assignedTo === null);
  if (!pad) return null;
  lastMenuPadIndex = pad.index;
  // Start a déjà agi cette frame (pause) : ne pas le rejouer, sinon la
  // frame suivante referme la pause aussitôt ouverte.
  input.assignTrainingPad(pad.index, { replayPress: !pad.pausePressed });
  return pad;
}
function openTraining() {
  const t = game.training;
  const scr = screens.training;
  panelHeader(scr, 'Entraînement');
  const list = mkEl('div', 'settings-list');
  list.appendChild(settingsRow('Ton élément', '', elementSelect(t.playerElement, v => { t.playerElement = v; })));
  list.appendChild(settingsRow('Élément du mannequin', '', elementSelect(t.dummyElement, v => { t.dummyElement = v; })));
  list.appendChild(settingsRow('Comportement du mannequin', '',
    stateBtn(t.dummyMode === 'shield', 'Bouclier levé', 'Immobile', (on) => {
      t.dummyMode = on ? 'shield' : 'idle'; openTraining();
    })));
  const pctStep = stepper(t.percent + ' %',
    () => { t.percent = Math.max(0, t.percent - 10); openTraining(); },
    () => { t.percent = Math.min(300, t.percent + 10); openTraining(); });
  list.appendChild(settingsRow('Pourcentage du mannequin', '', pctStep));
  list.appendChild(settingsRow('Hitboxes / hurtboxes', '',
    toggleBtn(t.showHitboxes, () => { t.showHitboxes = !t.showHitboxes; openTraining(); })));
  // Catégories de l'overlay, chacune réglable gauche/droite à la manette.
  const catRows = [
    ['hurt', 'Hurtboxes', ''],
    ['hit', 'Hitboxes de mêlée', ''],
    ['entities', 'Entités', ''],
    ['labels', 'Étiquettes', ''],
  ];
  for (const [cat, label, sub] of catRows) {
    list.appendChild(settingsRow(label, sub,
      toggleBtn(t.boxCats[cat], () => { t.boxCats[cat] = !t.boxCats[cat]; openTraining(); })));
  }
  scr.appendChild(list);
  const actions = mkEl('div', 'panel-actions');
  actions.appendChild(mkButton('Lancer l’entraînement', startTraining, 'primary'));
  actions.appendChild(mkButton('Retour', () => show('menu')));
  scr.appendChild(actions);
  show('training');
}
function startTraining() {
  ensureInputs();
  game.mode = 'training';
  game.names = ['Joueur 1', 'Mannequin'];
  game.choices = [game.training.playerElement, game.training.dummyElement];
  startMatch();
  game.countdown = 0;
  game.fighters[1].percent = game.training.percent;
  updateHud();
}
function resetTraining() {
  if (game.mode !== 'training') return;
  const t = game.training;
  game.projectiles = []; game.effects = []; game.objects = []; game.surfaces = [];
  game._interactionCooldowns = {}; game.lastInteraction = null;
  particles.clear();
  const [a, b] = game.fighters;
  for (const g of game.fighters) {
    g.wet = 0; g.wetBy = null; g.marked = 0; g.markedBy = null; g.grapple = null;
    g.ledge = null; g._ledgeGrabs = 0; g._ledgeLock = 0; g.dodgeTime = 0; g.dodgeCooldown = 0;
    resetAirResources(g); g._techWindow = 0; g._landingNoCancel = false; g.landingLag = 0; g.landingLagTotal = 0;
    clearSpawn(g); // reset explicite : pas d'apparition rejouée
  }
  Object.assign(a, { x: -190, y: -2, vx: 0, vy: 0, percent: 0, dead: false, attack: null, hitstun: 0, grabbedBy: null,
    dropThrough: 0, _dropPlatform: null, _dropFastFallLatch: false, _dropJumpGrace: 0,
    crouching: false, crouchAmount: 0, _dropPending: null });
  Object.assign(b, { x: 190, y: -2, vx: 0, vy: 0, percent: t.percent, dead: false, attack: null,
    hitstun: 0, burn: 0, slow: 0, frozen: 0, stun: 0, grabbedBy: null, shieldHp: 60,
    crouching: false, crouchAmount: 0 });
  a.facing = 1; b.facing = -1;
  resetCamera(game.fighters); // reset explicite = coupe franche au cadre de départ
  updateHud();
}

// ---------- Écrans injectés : réglages de match ----------
function openSettings() {
  const scr = screens.settings;
  panelHeader(scr, 'Réglages');
  const list = mkEl('div', 'settings-list');
  list.appendChild(settingsRow('Vies', '', stepper(String(settings.stocks),
    () => { settings.stocks = Math.max(1, settings.stocks - 1); saveSettings(); openSettings(); },
    () => { settings.stocks = Math.min(5, settings.stocks + 1); saveSettings(); openSettings(); })));
  const timeLabel = settings.time === 0 ? 'Infini' : (settings.time / 60) + ' min';
  list.appendChild(settingsRow('Temps', '', stepper(timeLabel,
    () => { const i = TIME_OPTIONS.indexOf(settings.time); settings.time = TIME_OPTIONS[(i + TIME_OPTIONS.length - 1) % TIME_OPTIONS.length]; saveSettings(); openSettings(); },
    () => { const i = TIME_OPTIONS.indexOf(settings.time); settings.time = TIME_OPTIONS[(i + 1) % TIME_OPTIONS.length]; saveSettings(); openSettings(); })));
  list.appendChild(settingsRow('Ultimes', '',
    toggleBtn(settings.ults, () => { settings.ults = !settings.ults; saveSettings(); openSettings(); })));
  list.appendChild(settingsRow('Interactions élémentaires (off = mode pur)', '',
    toggleBtn(settings.interactions, () => { settings.interactions = !settings.interactions; saveSettings(); openSettings(); })));
  list.appendChild(settingsRow('Overlay performance', '',
    toggleBtn(settings.perfOverlay, () => { settings.perfOverlay = !settings.perfOverlay; saveSettings(); openSettings(); })));
  list.appendChild(settingsRow('Saut au stick', '',
    toggleBtn(settings.tapJump, () => { settings.tapJump = !settings.tapJump; saveSettings(); openSettings(); })));
  // Volume maître par pas de 10 % : le 'select' joué après coup donne le
  // retour audible au nouveau niveau (anti-spam audio si la nav en rejoue un).
  const stepVolume = (dir) => {
    const v = Math.round((sound.getMasterVolume() + dir * 0.1) * 10) / 10;
    sound.setMasterVolume(Math.min(1, Math.max(0, v))); // persisté côté audio
    openSettings();
    sound.play('select');
  };
  list.appendChild(settingsRow('Volume maître', '',
    stepper(Math.round(sound.getMasterVolume() * 100) + ' %',
      () => stepVolume(-1), () => stepVolume(1))));
  list.appendChild(settingsRow('Son activé', '',
    toggleBtn(!sound.isMuted(), () => {
      sound.setMuted(!sound.isMuted()); // persisté côté audio
      openSettings();
      sound.play('select'); // audible seulement si on vient de réactiver
    })));
  list.appendChild(settingsRow('Mouvement réduit (décor)', '',
    toggleBtn(settings.reducedMotion, () => {
      applyReducedMotionSetting(!settings.reducedMotion); openSettings();
    })));
  scr.appendChild(list);
  const actions = mkEl('div', 'panel-actions');
  actions.appendChild(mkButton('Retour', () => show('menu'), 'primary'));
  scr.appendChild(actions);
  show('settings');
}

// ---------- Écrans injectés : statistiques du journal ----------
function openStats() {
  const scr = screens.stats;
  const st = journal.stats();
  panelHeader(scr, 'Statistiques');
  const summary = mkEl('div', 'panel-grid');
  const cards = [
    ['Matchs', String(st.matches)],
    ['Durée moyenne', st.averageDuration === null ? '—' : Math.round(st.averageDuration) + ' s'],
    ['% moyen au KO', st.averageKoPercent === null ? '—' : Math.round(st.averageKoPercent) + ' %'],
    ['Ultimes touchés', st.ult.used === 0 ? '—' : `${st.ult.hit}/${st.ult.used} (${Math.round(st.ultHitRate * 100)} %)`],
  ];
  for (const [label, value] of cards) {
    const card = mkEl('div', 'panel-card');
    card.appendChild(mkEl('div', 'panel-note', label));
    card.appendChild(mkEl('div', 'panel-title', value));
    summary.appendChild(card);
  }
  scr.appendChild(summary);

  if (st.matches === 0) {
    scr.appendChild(mkEl('p', 'panel-subtitle', 'Aucun match enregistré.'));
  } else {
    const scroll = mkEl('div', 'stats-scroll');
    const table = mkEl('table', 'stats-matrix');
    const head = mkEl('tr');
    head.appendChild(mkEl('th', '', 'Victoires ↓ contre →'));
    for (const opp of ELEMENT_ORDER) head.appendChild(mkEl('th', '', ELEMENTS[opp].name));
    table.appendChild(head);
    for (const elKey of ELEMENT_ORDER) {
      const row = mkEl('tr');
      row.appendChild(mkEl('th', 'stats-rowhead', ELEMENTS[elKey].name));
      for (const opp of ELEMENT_ORDER) {
        const m = st.matchups[elKey][opp];
        let cls = 'stats-cell', text = '—', sub = '';
        if (elKey === opp) { cls += ' self'; text = m.matches ? String(m.matches) : '—'; sub = 'miroirs'; }
        else if (m.decisiveMatches === 0) { cls += ' empty'; }
        else {
          const rate = m.winRate;
          cls += rate > 0.65 ? ' win' : rate < 0.35 ? ' loss' : ' even';
          text = `${m.wins}–${m.losses}`;
          sub = Math.round(rate * 100) + ' %';
        }
        const cell = mkEl('td', cls, text);
        if (sub) cell.appendChild(mkEl('small', '', sub));
        row.appendChild(cell);
      }
      table.appendChild(row);
    }
    scroll.appendChild(table);
    scr.appendChild(scroll);
    scr.appendChild(mkEl('p', 'stats-legend',
      'Vert : plus de 65 % de victoires · Rouge : moins de 35 % · Jaune : équilibré. Alerte dès 20 matchs décisifs hors 35–65 %.'));
    if (st.alerts.length) {
      const alertCard = mkEl('div', 'panel-card wide');
      alertCard.appendChild(mkEl('h3', '', 'Alertes d’équilibrage'));
      for (const a of st.alerts) alertCard.appendChild(mkEl('p', 'panel-note', '⚠ ' + a.message));
      scr.appendChild(alertCard);
    }
    const byEl = mkEl('div', 'panel-card wide');
    byEl.appendChild(mkEl('h3', '', 'Par élément'));
    const t2 = mkEl('table', 'panel-table');
    const h2 = mkEl('tr');
    for (const h of ['Élément', 'Matchs', 'Victoires', 'KO', '% moyen au KO', 'Temps de bouclier']) {
      h2.appendChild(mkEl('th', h === 'Élément' ? '' : 'num', h));
    }
    t2.appendChild(h2);
    for (const elKey of ELEMENT_ORDER) {
      const a = st.byElement[elKey];
      const row = mkEl('tr');
      row.appendChild(mkEl('td', '', ELEMENTS[elKey].name));
      row.appendChild(mkEl('td', 'num', String(a.matches)));
      row.appendChild(mkEl('td', 'num', a.winRate === null ? '—' : `${a.wins} (${Math.round(a.winRate * 100)} %)`));
      row.appendChild(mkEl('td', 'num', String(a.kos)));
      row.appendChild(mkEl('td', 'num', a.averageKoPercent === null ? '—' : Math.round(a.averageKoPercent) + ' %'));
      row.appendChild(mkEl('td', 'num', a.shieldTime.toFixed(1) + ' s'));
      t2.appendChild(row);
    }
    byEl.appendChild(t2);
    scr.appendChild(byEl);
  }
  const actions = mkEl('div', 'panel-actions');
  actions.appendChild(mkButton('Exporter (JSON)', () => {
    try {
      const blob = new Blob([journal.exportJSON()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'stickman-journal.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch { announce('EXPORT IMPOSSIBLE', 900); }
  }));
  actions.appendChild(mkButton('Copier le JSON', async () => {
    try { await navigator.clipboard.writeText(journal.exportJSON()); announce('JOURNAL COPIÉ', 900); }
    catch { announce('COPIE IMPOSSIBLE', 900); }
  }));
  actions.appendChild(mkButton('Retour', () => show('menu'), 'primary'));
  scr.appendChild(actions);
  show('stats');
}

// ---------- Écrans injectés : manettes (remappage + calibration) ----------
const ACTION_LABELS = {
  jump: 'Saut', attack: 'Attaque', special: 'Spécial', shield: 'Bouclier',
  dodge: 'Esquive', grab: 'Attrapage', ult: 'Ultime', pause: 'Pause',
  confirm: 'Confirmer', back: 'Retour',
};
// remapListening ({ player, action, baseline:Set, keyEl }) est déclaré
// avec la navigation manette, qui doit le consulter.
const calibEls = [null, null];
function openGamepads() {
  remapListening = null;
  const scr = screens.gamepads;
  panelHeader(scr, 'Manettes');
  const grid = mkEl('div', 'panel-grid');
  for (let p = 0; p < 2; p++) {
    const card = mkEl('div', 'panel-card');
    card.appendChild(mkEl('h3', '', 'Joueur ' + (p + 1)));
    calibEls[p] = mkEl('p', 'panel-note', '');
    card.appendChild(calibEls[p]);
    const dzStep = stepper(Math.round(input.getDeadzone(p) * 100) + ' %',
      () => { input.setDeadzone(p, input.getDeadzone(p) - 0.01); openGamepads(); },
      () => { input.setDeadzone(p, input.getDeadzone(p) + 0.01); openGamepads(); });
    card.appendChild(settingsRow('Zone morte du stick', '', dzStep));
    const mapping = input.getGamepadMapping(p);
    for (const action of Object.keys(ACTION_LABELS)) {
      const keyEl = mkEl('span', 'panel-key', 'Bouton ' + mapping[action]);
      const btn = mkButton(ACTION_LABELS[action], () => {
        const state = input.getCalibrationState(p);
        remapListening = { player: p, action, baseline: new Set(state?.pressedButtons || []), keyEl };
        keyEl.classList.add('listening');
        keyEl.textContent = 'Appuie sur un bouton…';
      });
      const row = mkEl('div', 'panel-row');
      row.appendChild(btn);
      row.appendChild(keyEl);
      card.appendChild(row);
    }
    card.appendChild(mkButton('Réinitialiser le remappage', () => {
      input.resetGamepadMapping(p); openGamepads();
    }));
    grid.appendChild(card);
  }
  scr.appendChild(grid);
  const actions = mkEl('div', 'panel-actions');
  actions.appendChild(mkButton('Retour', () => { remapListening = null; show('menu'); }, 'primary'));
  scr.appendChild(actions);
  show('gamepads');
}
let calibLastUpdate = 0;
function pollGamepadRemap(now) {
  if (now - calibLastUpdate > 100) {
    calibLastUpdate = now;
    for (let p = 0; p < 2; p++) {
      if (!calibEls[p]) continue;
      const s = input.getCalibrationState(p);
      calibEls[p].textContent = s?.connected ? s.label : 'Aucune manette.';
    }
  }
  if (!remapListening) return;
  const s = input.getCalibrationState(remapListening.player);
  if (!s?.connected) return;
  const fresh = s.pressedButtons.find(b => !remapListening.baseline.has(b));
  if (fresh !== undefined) {
    input.setGamepadMapping(remapListening.player, { [remapListening.action]: fresh });
    sound.play('confirm');
    openGamepads();
  }
}

// ---------- Overlay performance ----------
let perfLastUpdate = 0;
function updatePerfOverlay(now) {
  const el = $('perf-overlay');
  if (!el) return;
  el.classList.toggle('hidden', !settings.perfOverlay);
  if (!settings.perfOverlay || now - perfLastUpdate < 200) return;
  perfLastUpdate = now;
  const s = perf.stats();
  const warn = perf.quality() !== 'high';
  domHTML(el,
    `<b>${s.fps.toFixed(0)} FPS</b> · frame ${s.frameMsAvg.toFixed(1)} ms (p95 ${s.frameMsP95.toFixed(1)})<br>`
    + `latence entrée→affichage ${s.inputLatencyMsAvg ? s.inputLatencyMsAvg.toFixed(1) + ' ms' : '—'}`
    + ` · particules/décor ×${perf.particleScale()}`
    + (warn ? `<br><span class="perf-warn">qualité ${perf.quality()} (adaptative)</span>` : ''));
}
addEventListener('keydown', (e) => {
  const tag = String(e.target?.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      || e.target?.isContentEditable) return;
  if (e.code === 'F9') {
    settings.perfOverlay = !settings.perfOverlay;
    saveSettings();
    e.preventDefault?.();
  }
});

// ---------- Tournoi local 4–8 joueurs, élimination directe ----------
let tournamentCount = 4;
// resetFocus : entrée depuis le tableau (même section), pas lors des
// reconstructions du compteur de joueurs où le focus doit rester en place.
function openTournamentSetup(resetFocus = false) {
  const scr = screens.tournament;
  panelHeader(scr, 'Tournoi');
  const list = mkEl('div', 'settings-list');
  list.appendChild(settingsRow('Joueurs', '', stepper(String(tournamentCount),
    () => { tournamentCount = Math.max(4, tournamentCount - 1); openTournamentSetup(); },
    () => { tournamentCount = Math.min(8, tournamentCount + 1); openTournamentSetup(); })));
  const rows = [];
  for (let i = 0; i < tournamentCount; i++) {
    const nameInput = mkEl('input', 'panel-key');
    nameInput.value = 'Joueur ' + (i + 1);
    nameInput.maxLength = 16;
    const sel = elementSelect(ELEMENT_ORDER[i % ELEMENT_ORDER.length], () => {});
    const control = mkEl('div', 'settings-stepper');
    control.appendChild(nameInput);
    control.appendChild(sel);
    list.appendChild(settingsRow('Participant ' + (i + 1), '', control));
    rows.push({ nameInput, sel });
  }
  scr.appendChild(list);
  const actions = mkEl('div', 'panel-actions');
  actions.appendChild(mkButton('Créer le tableau', () => {
    startTournament(rows.map((r, i) => ({
      name: (r.nameInput.value || '').trim() || 'Joueur ' + (i + 1),
      element: r.sel.value,
    })));
  }, 'primary'));
  actions.appendChild(mkButton('Retour', () => show('menu')));
  scr.appendChild(actions);
  if (resetFocus) navResetFocus();
  show('tournament');
}
function startTournament(players) {
  ensureInputs();
  const size = players.length <= 4 ? 4 : 8;
  const seeded = [...players];
  while (seeded.length < size) seeded.push(null); // byes pour les premiers
  const firstRound = [];
  for (let i = 0; i < size / 2; i++) {
    const a = seeded[i], b = seeded[size - 1 - i];
    firstRound.push({ a, b, winner: a && !b ? a : (!a && b ? b : null) });
  }
  game.tournament = { players, rounds: [firstRound], round: 0, match: 0, champion: null };
  game.mode = 'tournament';
  advanceTournamentCursor();
  renderTournament();
}
function currentTournamentMatch() {
  const t = game.tournament;
  if (!t || t.champion) return null;
  return t.rounds[t.round]?.[t.match] || null;
}
function advanceTournamentCursor() {
  const t = game.tournament;
  if (!t) return;
  for (;;) {
    const round = t.rounds[t.round];
    while (t.match < round.length && round[t.match].winner) t.match++;
    if (t.match < round.length) return;
    // Manche terminée : construire la suivante ou sacrer le champion.
    const winners = round.map(m => m.winner);
    if (winners.length === 1) { t.champion = winners[0]; return; }
    const next = [];
    for (let i = 0; i < winners.length; i += 2) {
      next.push({ a: winners[i], b: winners[i + 1], winner: null });
    }
    t.rounds.push(next);
    t.round++;
    t.match = 0;
  }
}
// Appelé depuis l'écran de résultat (bouton « Tableau du tournoi »).
function advanceTournament() {
  const t = game.tournament;
  const m = currentTournamentMatch();
  if (!t || !m || game.winner === null) { renderTournament(); return; }
  m.winner = game.winner === 0 ? m.a : m.b;
  game.winner = null;
  advanceTournamentCursor();
  renderTournament();
}
function renderTournament() {
  const t = game.tournament;
  const scr = screens.tournament;
  if (!t) { openTournamentSetup(); return; }
  panelHeader(scr, 'Tournoi');
  if (t.champion) {
    const champ = mkEl('p', 'tournament-champion',
      `🏆 ${t.champion.name} (${ELEMENTS[t.champion.element].name}) remporte le tournoi`);
    champ.style.color = ELEMENTS[t.champion.element].color;
    scr.appendChild(champ);
  }
  const bracket = mkEl('div', 'tournament-bracket');
  const roundNames = t.rounds.length === 1 && t.players.length <= 4
    ? ['Demi-finales'] : ['Premier tour', 'Demi-finales', 'Finale'];
  t.rounds.forEach((round, ri) => {
    const col = mkEl('div', 'tournament-round');
    col.appendChild(mkEl('p', 'tournament-round-title',
      ri === t.rounds.length - 1 && round.length === 1 ? 'Finale' : (roundNames[ri] || 'Manche ' + (ri + 1))));
    round.forEach((m, mi) => {
      const isCurrent = !t.champion && ri === t.round && mi === t.match && !m.winner;
      const card = mkEl('div', 'tournament-match' + (isCurrent ? ' current' : ''));
      for (const side of ['a', 'b']) {
        const p = m[side];
        const row = mkEl('div', 'tournament-player'
          + (m.winner && p === m.winner ? ' winner' : '')
          + (m.winner && p && p !== m.winner ? ' eliminated' : ''));
        row.appendChild(mkEl('span', '', p ? `${p.name} · ${ELEMENTS[p.element].name}` : '— bye —'));
        row.appendChild(mkEl('span', 'tournament-score', m.winner && p === m.winner ? '✓' : ''));
        card.appendChild(row);
      }
      col.appendChild(card);
    });
    bracket.appendChild(col);
  });
  scr.appendChild(bracket);
  const actions = mkEl('div', 'panel-actions');
  const m = currentTournamentMatch();
  if (m && !t.champion) {
    actions.appendChild(mkButton(`Lancer : ${m.a.name} contre ${m.b.name}`, () => {
      game.mode = 'tournament';
      game.names = [m.a.name, m.b.name];
      game.choices = [m.a.element, m.b.element];
      startMatch();
    }, 'primary'));
  }
  if (t.champion) {
    actions.appendChild(mkButton('Nouveau tournoi', () => openTournamentSetup(true), 'primary'));
  }
  actions.appendChild(mkButton('Abandonner', () => {
    game.tournament = null; game.mode = 'match'; game.names = ['Joueur 1', 'Joueur 2'];
    show('menu');
  }));
  scr.appendChild(actions);
  navResetFocus(); // focus initial Lancer/Nouveau, même depuis la préparation
  show('tournament');
}

// ---------- Interface ----------
// Un bouton focalisé + Entrée = double activation (clic + confirmation J1).
document.querySelectorAll?.('button').forEach(b =>
  b.addEventListener('click', () => b.blur()));
// Boutons de menu injectés (entraînement, tournoi, stats, manettes, réglages).
{
  const nav = screens.menu.querySelector('nav');
  const extra = [
    ['Entraînement', openTraining],
    ['Tournoi', openTournamentSetup],
    ['Statistiques', openStats],
    ['Manettes', openGamepads],
    ['Réglages', openSettings],
  ];
  for (const [label, fn] of extra) {
    const b = mkButton(label, () => { navReturnEl = b; sound.play('confirm'); fn(); });
    menuExtraButtons.push(b);
    nav.appendChild(b);
  }
}
// ---------- Menu principal : affiche de duel ----------
// Décor généré (enso à droite, nuages vermillon et sarcelle, papier)
// posé en fond de l'écran menu depuis le moteur : le dataURI reste
// dans assets-decor.js, aucun base64 dupliqué dans le CSS. Le panneau
// papier plein couvre la colonne gauche, le décor reste visible
// derrière le duel, à droite.
if (screens.menu?.style) {
  screens.menu.style.backgroundImage = `url("${DECOR_MENU}")`;
}
// drawMenuDuel(ctx, w, h, time) — w/h en pixels CSS, contexte déjà
// transformé par le DPR, fond transparent attendu (le décor est
// derrière) — est exporté par render.js. Import namespace défensif :
// un import nommé planterait le module tant que l'export n'existe
// pas. Dans le bundle monofichier, les imports sont retirés et la
// fonction render concaténée est en portée directe. Absent des deux
// côtés : repli drawElementPreview ci-dessous.
const menuDuelDraw = (typeof renderModule !== 'undefined'
    && typeof renderModule.drawMenuDuel === 'function')
  ? renderModule.drawMenuDuel
  : (typeof drawMenuDuel === 'function' ? drawMenuDuel : null);
const menuDuelCanvas = $('menu-duel');
const menuDuelCtx = menuDuelCanvas?.getContext?.('2d') || null;
const menuDuelStats = { draws: 0, fallback: !menuDuelDraw, w: 0, h: 0, quality: 1, reduced: false };
// Repli sans drawMenuDuel : drawElementPreview feu (gauche) et glace
// (droite, retourné horizontalement car l'aperçu regarde à droite),
// face à face sur le décor. L'aperçu peint un fond papier opaque :
// dessin hors écran, puis papier #efe6d4 rendu transparent (distance
// par canal, fondu net entre 14 et 34) pour ne garder que le
// combattant, son socle et son ombre. Hors écran réutilisés, bornés
// à 640 px de large ; échec de lecture des pixels (DOM simulé) :
// aperçu papier tel quel, jamais de plantage.
const menuDuelOff = [null, null];
function menuDuelPreview(element, pw, ph, scale, time, quality, reduced) {
  const idx = element === 'feu' ? 0 : 1;
  let cv = menuDuelOff[idx];
  if (!cv) { cv = document.createElement('canvas'); menuDuelOff[idx] = cv; }
  const bw = Math.round(pw * scale), bh = Math.round(ph * scale);
  if (cv.width !== bw) cv.width = bw;
  if (cv.height !== bh) cv.height = bh;
  const c = cv.getContext?.('2d');
  if (!c) return null;
  drawElementPreview(c, element, time,
    { w: bw, h: bh, quality, reducedMotion: reduced });
  try {
    const img = c.getImageData(0, 0, bw, bh);
    const d = img?.data;
    if (d) {
      for (let i = 0; i < d.length; i += 4) {
        const dist = Math.max(Math.abs(d[i] - 239),
          Math.abs(d[i + 1] - 230), Math.abs(d[i + 2] - 212));
        if (dist < 14) d[i + 3] = 0;
        else if (dist < 34) d[i + 3] = Math.round(d[i + 3] * (dist - 14) / 20);
      }
      c.putImageData(img, 0, 0);
    }
  } catch { /* pixels illisibles : aperçu papier tel quel */ }
  return cv;
}
function drawMenuDuelFallback(ctx, w, h, time, dpr, quality, reduced) {
  ctx.clearRect(0, 0, w, h);
  const pw = Math.max(80, Math.round(w * 0.60));
  const ph = Math.max(80, Math.round(pw * 0.95));
  const scale = Math.max(1, Math.min(dpr, 1.5, 640 / pw));
  // Sol de l'aperçu à ph-13 : les deux socles s'alignent à 90 % de h,
  // centres des combattants à 29 % et 71 % de la largeur du duel.
  const y = h * 0.90 - (ph - 13);
  const left = menuDuelPreview('feu', pw, ph, scale, time, quality, reduced);
  if (left) ctx.drawImage(left, w * 0.29 - pw / 2, y, pw, ph);
  const right = menuDuelPreview('glace', pw, ph, scale, time, quality, reduced);
  if (right) {
    ctx.save();
    ctx.translate(w * 0.71 + pw / 2, y);
    ctx.scale(-1, 1);
    ctx.drawImage(right, 0, 0, pw, ph);
    ctx.restore();
  }
}
// Dessin seulement quand l'écran menu est actif, fréquence adaptative
// (30 Hz qualité haute, 20 Hz moyenne, 15 Hz basse), boucle propre
// (le combat et sa boucle ne sont pas touchés).
// Redimensionnement lu à chaque tick menu : backing store au DPR
// (plafond 2), redessin immédiat au changement de taille, donc
// fenêtre, plein écran et bascule responsive couverts. Duel masqué
// (petit écran, taille nulle) : aucun dessin. Mouvement réduit
// (réglage ou système) : image fixe à t=0, redessinée au seul
// changement de taille, de qualité ou de réglage.
let menuDuelLast = -Infinity, menuDuelSizeKey = '', menuDuelStaticKey = '';
function menuDuelTick(now) {
  requestAnimationFrame(menuDuelTick);
  if (game.screen !== 'menu' || !menuDuelCtx || !menuDuelCanvas) return;
  const w = menuDuelCanvas.clientWidth || 0;
  const h = menuDuelCanvas.clientHeight || 0;
  if (w < 40 || h < 40) return;
  const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
  const sizeKey = `${w}x${h}@${dpr}`;
  const resized = sizeKey !== menuDuelSizeKey;
  if (resized) {
    menuDuelSizeKey = sizeKey;
    menuDuelCanvas.width = Math.round(w * dpr);
    menuDuelCanvas.height = Math.round(h * dpr);
    menuDuelStats.w = w;
    menuDuelStats.h = h;
  }
  const reduced = reducedMotionEffective();
  const quality = perf.particleScale();
  menuDuelStats.quality = quality;
  menuDuelStats.reduced = reduced;
  const staticKey = `${sizeKey}|${quality}|${reduced}`;
  if (reduced && !resized && staticKey === menuDuelStaticKey) return;
  const intervalMs = quality >= 1 ? 33 : quality >= 0.6 ? 50 : 67;
  if (!reduced && !resized && now - menuDuelLast < intervalMs) return;
  menuDuelLast = now;
  menuDuelStaticKey = staticKey;
  menuDuelCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const time = reduced ? 0 : game.time;
  if (menuDuelDraw) {
    menuDuelCtx.clearRect(0, 0, w, h);
    menuDuelDraw(menuDuelCtx, w, h, time,
      { quality, reducedMotion: reduced });
  } else {
    drawMenuDuelFallback(menuDuelCtx, w, h, time, dpr, quality, reduced);
  }
  menuDuelStats.draws++;
}
requestAnimationFrame(menuDuelTick);
screens.controls.appendChild(mkEl('p', 'hint',
  'Menus manette : stick/croix, A confirmer, B retour. '
  + 'Plateforme fine : bas maintenu = accroupi, tap bas = traverser.'));
// Contrôles du mannequin dans la pause (visibles en entraînement seulement).
trainingPause = mkEl('div', 'settings-list');
{
  // Contrôles du mannequin dans la pause, tous pilotables à la manette :
  // gauche/droite règle chaque ligne (comportement, %, hitboxes, détail
  // des catégories), A confirme (Reset, Reprendre…), B reprend le combat.
  const t = game.training;
  const refresh = () => trainingPause._refresh?.();
  const pctVal = mkEl('span', 'settings-value', '');
  const setMode = (on) => {
    t.dummyMode = on ? 'shield' : 'idle';
    if (game.fighters[1]) game.fighters[1].shieldHp = 60;
    refresh();
  };
  const modeBtn = mkButton('', () => setMode(t.dummyMode !== 'shield'), 'settings-toggle');
  modeBtn._navAdjust = (dir) => setMode(dir > 0);
  const setHit = (on) => { t.showHitboxes = on; refresh(); };
  const hitBtn = mkButton('', () => setHit(!t.showHitboxes), 'settings-toggle');
  hitBtn._navAdjust = (dir) => setHit(dir > 0);
  trainingPause.appendChild(settingsRow('Mannequin', '', modeBtn));
  const stepPct = (dir) => {
    t.percent = Math.min(300, Math.max(0, t.percent + dir * 10));
    if (game.fighters[1]) { game.fighters[1].percent = t.percent; updateHud(); }
    refresh();
  };
  const pctControl = mkEl('div', 'settings-stepper');
  pctControl.appendChild(mkButton('−', () => stepPct(-1), 'settings-btn'));
  pctControl.appendChild(pctVal);
  pctControl.appendChild(mkButton('+', () => stepPct(1), 'settings-btn'));
  // Item de navigation unique : gauche/droite = −/+ 10 %.
  pctControl._navAdjust = (dir) => stepPct(dir);
  trainingPause.appendChild(settingsRow('Pourcentage du mannequin', '', pctControl));
  trainingPause.appendChild(settingsRow('Hitboxes', '', hitBtn));
  // Détail des catégories en cycle (le réglage fin par catégorie est à
  // l'écran entraînement) : Tout / Mêlée seule / Entités seules /
  // Sans étiquettes.
  const detailPresets = [
    ['Tout', { hurt: true, hit: true, entities: true, labels: true }],
    ['Mêlée seule', { hurt: true, hit: true, entities: false, labels: true }],
    ['Entités seules', { hurt: true, hit: false, entities: true, labels: true }],
    ['Sans étiquettes', { hurt: true, hit: true, entities: true, labels: false }],
  ];
  const detailBtn = mkButton('', () => {}, 'settings-toggle');
  const cycleDetail = (dir) => {
    const cur = detailPresets.findIndex(([, cats]) =>
      Object.keys(cats).every((k) => t.boxCats[k] === cats[k]));
    const next = detailPresets[(cur + dir + detailPresets.length) % detailPresets.length];
    t.boxCats = { ...next[1] };
    refresh();
  };
  detailBtn._navActivate = () => { unlockAudio(); detailBtn.blur?.(); cycleDetail(1); };
  detailBtn.addEventListener('click', detailBtn._navActivate);
  detailBtn._navAdjust = (dir) => cycleDetail(dir);
  trainingPause.appendChild(settingsRow('Détail des boîtes', '', detailBtn));
  const acts = mkEl('div', 'panel-actions');
  acts.appendChild(mkButton('Reset positions et %', () => { resetTraining(); show('fight'); }));
  trainingPause.appendChild(acts);
  trainingPause._refresh = () => {
    domText(pctVal, t.percent + ' %');
    domText(modeBtn, t.dummyMode === 'shield' ? 'Bouclier levé' : 'Immobile');
    domClassName(modeBtn, 'settings-toggle' + (t.dummyMode === 'shield' ? ' on' : ''));
    domText(hitBtn, t.showHitboxes ? 'Activé' : 'Désactivé');
    domClassName(hitBtn, 'settings-toggle' + (t.showHitboxes ? ' on' : ''));
    const preset = detailPresets.find(([, cats]) =>
      Object.keys(cats).every((k) => t.boxCats[k] === cats[k]));
    domText(detailBtn, preset ? preset[0] : 'Personnalisé');
    domClassName(detailBtn, 'settings-toggle on');
  };
  screens.pause.appendChild(trainingPause);
}
// Bouton tableau injecté dans l'écran de résultat (tournoi).
bracketBtn = mkButton('Tableau', advanceTournament, 'primary');
bracketBtn.classList.add('hidden');
screens.result.querySelector('nav').appendChild(bracketBtn);

onButton('btn-play', () => {
  navReturnEl = $('btn-play');
  unlockAudio(); sound.play('confirm');
  game.mode = 'match'; game.tournament = null; game.names = ['Joueur 1', 'Joueur 2'];
  input.resetJoin(); show('join'); refreshJoin();
});
onButton('btn-controls', () => { navReturnEl = $('btn-controls'); show('controls'); });
onButton('btn-controls-back', () => show('menu'));
// Plein écran : un appui manette n'est pas une activation utilisateur pour
// le navigateur, la promesse peut rejeter — on absorbe, sans plantage.
onButton('btn-fullscreen', () => {
  try { document.documentElement.requestFullscreen?.()?.catch?.(() => {}); } catch { /* refusé */ }
});
onButton('btn-join-keyboard', () => { input.autoAssignKeyboard(); openSelect(); });
onButton('btn-join-back', () => show('menu'));
onButton('btn-resume', () => { show('fight'); sound.startMusic(); });
onButton('btn-restart', () => {
  if (game.mode === 'training') { resetTraining(); show('fight'); }
  else startMatch();
});
onButton('btn-pause-menu', () => {
  sound.stopMusic(); journal.cancelMatch();
  game.mode = 'match'; game.tournament = null; game.names = ['Joueur 1', 'Joueur 2'];
  show('menu');
});
onButton('btn-rematch', startMatch);
onButton('btn-change', openSelect);
onButton('btn-result-menu', () => {
  game.mode = 'match'; game.tournament = null; game.names = ['Joueur 1', 'Joueur 2'];
  show('menu');
});
input.onDisconnect = () => {
  if (game.screen === 'fight') { show('pause'); sound.stopMusic(); announce('MANETTE DÉCONNECTÉE', 1200); }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.screen === 'fight') { show('pause'); sound.stopMusic(); }
});

// Crochet de test automatisé (invisible pour les joueurs)
window.__stick = {
  game, input, startMatch, openSelect, show, settings, journal, perf,
  sound, AUDIO_HOOKS, musicIntensityFor, updateMusicIntensity, panForX, panForFighter,
  interpPos, displayEntity, getRenderAlpha: () => renderAlpha,
  CAM, cameraTarget, updateCamera, resetCamera, getFade: () => fadeT,
  BLAST, KNOCKBACK_MUL, KB_HIGH_START, KB_HIGH_COEF, KB_HIGH_CAP, kbHighMul,
  ULT_DAMAGE_CAP, CROUCH, offscreenIndicator, applyHit,
  getRenderScale: () => ({ x: renderScaleX, y: renderScaleY }),
  openTraining, startTraining, resetTraining, openSettings, openStats,
  entityBox, meleeBoxOf, meleeBoxGeometry, attackPhaseOf, trainingBoxes,
  clashPowerOf, meleeClashPower, hurtbox, CHARGE, DROP, JOSTLE,
  spawnObject, triggerObject, spawnSurface, surfaceEffectFor,
  INTERACTIONS, INTERACTION_LIMITS, resolveInteractions,
  lockChoice, cancelLockTimer, backdropStats,
  getPendingPressed: () => pendingPressed.map((p) => (p ? { ...p.pressed } : null)),
  SURFACE_TICKS, surfaceTickProfile,
  juice, JUICE, hitstopFramesFor, traumaForDamage, addTrauma, contactPoint,
  cardPreviews, previewStats, drawSelectPreviews, menuDuelStats,
  reducedMotionEffective, applyReducedMotionSetting,
  startSpawn, clearSpawn, advanceSpawn, materializeSpawn, particles,
  SPAWN_TIME_SCALE, spawnDuration, spawnInvuln, claimTrainingPad,
  startGrapple, releaseGrapple, isWet, isMarked, deflectActive, counterActive,
  openGamepads, openTournamentSetup, startTournament, advanceTournament,
  currentTournamentMatch, saveSettings,
  navFocus: () => (navEl ? {
    screen: game.screen, index: navIndex,
    text: navEl.textContent || '', value: navEl.value ?? null,
    className: navEl.className,
  } : null),
  autoFight(a = 'feu', b = 'glace') {
    input.autoAssignKeyboard();
    game.mode = 'match'; game.tournament = null; game.names = ['Joueur 1', 'Joueur 2'];
    game.choices = [a, b]; game.countdown = 0;
    startMatch(); game.countdown = 0;
  },
};
show('menu');
const params = new URLSearchParams(location.search);
if (params.has('demo')) {
  window.__stick.autoFight(params.get('a') || 'feu', params.get('b') || 'glace');
}
requestAnimationFrame(frame);
