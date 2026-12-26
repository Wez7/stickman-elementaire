// Stickman élémentaire — moteur principal.
// Assemble elements.js, input.js, render.js, audio.js. Simulation 60 Hz à pas fixe.
import { ELEMENTS, ELEMENT_ORDER } from './elements.js';
import { InputManager } from './input.js';
import { Particles, drawArena, drawStickman, drawProjectile, drawEffect, drawTrainingOverlay } from './render.js';
import { SoundEngine } from './audio.js';
import { MatchJournal } from './journal.js';
import { resolveInteraction } from './interactions.js';
import { PerfMonitor } from './perf.js';

const W = 1280, H = 720, STEP = 1 / 60;
const GRAVITY = 1750, MAX_FALL = 920;
// Limites d'éjection élargies (playtest 2026-12-26 : ±860/-700/560
// coupaient des récupérations encore possibles). +160 px par côté
// (+36 % de marge au-delà du bord de la principale, ±420), +140 en haut,
// +120 en bas. Compensées par KNOCKBACK_MUL ci-dessous : seuils KO
// d'éjection directe quasi inchangés au centre, repoussés de ~7-9 % au
// bord et sur la plateforme haute, là où la récupération se joue
// (matrice mesurée, voir tests/smoke.mjs section blast/knockback).
const BLAST = { left: -1020, right: 1020, top: -840, bottom: 680 };
// Éjection globale +10 % (playtest : frappes plus franches), appliquée
// dans applyHit à toute éjection (légères, spéciaux, projectiles,
// entités, projection de grab, ultimes) et au push d'Eau. Le hitstun,
// dérivé de la vitesse, suit. Aucun élément ne tue plus de 15 % plus
// tôt que la moyenne des six sur les légères avant/haut/bas (mesuré :
// écart maximal 13 %, Terre haut depuis la plateforme haute, payé par
// le startup/endlag les plus longs du roster).
const KNOCKBACK_MUL = 1.10;
const PLATFORMS = [
  { x: -420, y: 0, w: 840, main: true },
  { x: -330, y: -150, w: 200 },
  { x: 130, y: -150, w: 200 },
  { x: -110, y: -300, w: 220 },
];
const ULT_MAX = 260;
const ULT_DAMAGE_CAP = 32; // plafond de dégâts par activation d'ultime et par cible (branche D)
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
// Descente de plateforme fine façon Smash : un appui bas franc seul suffit
// (plus besoin de bas+saut, qui reste accepté). Front montant uniquement :
// bas maintenu ne redescend pas sur la plateforme suivante, il faut
// relâcher puis ré-appuyer. L'immunité de re-collision ne vise que la
// plateforme traversée (pas toutes les fines), la principale est solide.
const DROP = {
  axis: 0.6,        // axe Y franc : clavier/croix = 1, stick poussé à fond
  immunity: 0.25,   // s sans re-collision avec la plateforme traversée
  jumpGrace: 0.11,  // s : un saut pressé dans l'accord bas+saut est absorbé
};
// Accroupissement (playtest 2026-12-26) : bas maintenu au sol sur la
// plateforme PRINCIPALE uniquement. Sur plateforme fine, le bas franc
// reste la descente (prioritaire, front montant) et le bas maintenu
// après descente n'enchaîne ni descente ni accroupissement. Jamais en
// l'air, en hitstun/stun/gel, en attaque, en esquive ni en bouclier.
// Hurtbox : 92 -> 54 px de haut (-41 %, le haut léger adverse passe
// au-dessus), 34 -> 36 px de large. Déplacement : ramper à 55 px/s
// max (pas de dash), facing libre. Bas+attaque depuis l'accroupi =
// attaque bas existante. Relâcher bas = relevé en 0,05 s, aucun lag.
// Signaux rendu : f.crouching (bool), f.crouchAmount (0..1, fondu
// d'entrée 0,08 s / sortie 0,05 s), f.state = 'crouch', hurtbox
// interpolée par crouchAmount (f.hurtW/f.hurtH tenus à jour).
const CROUCH = {
  axis: 0.55,        // entrée : axe Y au-delà (clavier/croix = 1)
  releaseAxis: 0.35, // sortie : hystérésis, relevé dès repassage sous
  height: 54,        // hurtbox accroupie (debout : 92)
  width: 36,         // hurtbox accroupie (debout : 34)
  crawlSpeed: 55,    // px/s max en rampant
  enterTime: 0.08,   // s pour crouchAmount 0 -> 1
  exitTime: 0.05,    // s pour crouchAmount 1 -> 0 (relevé rapide)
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
const journal = new MatchJournal();
const perf = new PerfMonitor();

// ---------- Réglages de match persistés ----------
const SETTINGS_KEY = 'stickman-elementaire:settings:v1';
const TIME_OPTIONS = [60, 120, 180, 300, 420, 600, 0]; // 0 = temps infini
const settings = { stocks: 3, time: 300, ults: true, interactions: true, perfOverlay: false, tapJump: true };
function loadSettings() {
  try {
    const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (Number.isInteger(data.stocks)) settings.stocks = Math.min(5, Math.max(1, data.stocks));
    if (TIME_OPTIONS.includes(data.time)) settings.time = data.time;
    for (const k of ['ults', 'interactions', 'perfOverlay', 'tapJump']) {
      if (typeof data[k] === 'boolean') settings[k] = data[k];
    }
  } catch { /* stockage inaccessible : valeurs par défaut */ }
}
function saveSettings() {
  try { globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* session seulement */ }
}
loadSettings();

const game = {
  screen: 'menu', time: 0, shake: 0, hitstop: 0, slowmo: 0,
  cursors: [0, 3], locked: [false, false], choices: ['feu', 'glace'],
  fighters: [], projectiles: [], effects: [], timer: 300, countdown: 0,
  winner: null, stats: null,
  cam: { x: 0, y: -90, scale: 0.92, vx: 0, vy: 0, vLog: 0, weights: [1, 1],
    shakeX: 0, shakeY: 0, shakeT: 0, tx: 0, ty: -90, tScale: 0.92 },
  suddenDeath: false, matchOver: false,
  mode: 'match', // 'match' | 'training' | 'tournament'
  matchElapsed: 0, initialStocks: 3, // vies au départ du match (intensité musicale)
  training: { playerElement: 'feu', dummyElement: 'glace', dummyMode: 'idle', percent: 0, showHitboxes: true },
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
  for (const [k, el] of Object.entries(screens)) el.classList.toggle('hidden', k !== name);
  $('hud').classList.toggle('hidden', !(name === 'fight' || name === 'pause'));
  if (name !== 'fight') $('announce').classList.add('hidden');
  navOnShow(name, changed); // focus manette : reset si écran nouveau, conservé si rebuild
}
function announce(text, ms = 700) {
  const el = $('announce');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(announce._t);
  announce._t = setTimeout(() => el.classList.add('hidden'), ms);
}
// Message bref d'interaction élémentaire (« Vapeur », « Conduction »…) :
// l'animation CSS dure 1,1 s, on la relance en réassignant la classe.
function showInteractionMsg(name) {
  const el = $('interaction-msg');
  if (!el) return;
  el.textContent = name.toUpperCase();
  el.classList.remove('hidden');
  el.className = 'panel-interaction';
  void el.offsetWidth; // reflow : relance l'animation
  clearTimeout(showInteractionMsg._t);
  showInteractionMsg._t = setTimeout(() => el.classList.add('hidden'), 1150);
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
  items.forEach((el, i) => el.classList.toggle('pad-focus', i === navIndex));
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
  items.forEach((el, i) => el.classList.toggle('pad-focus', i === navIndex));
  sound.play('select');
  navEl.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}
function navActivate() {
  const items = navRefresh();
  const el = items[navIndex];
  if (!el) return;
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
const cardsEl = $('select-cards');
const cardEls = ELEMENT_ORDER.map((key, i) => {
  const e = ELEMENTS[key];
  const card = document.createElement('div');
  card.className = 'card';
  card.innerHTML = `
    <div class="lock"></div>
    <div class="orb" style="background:radial-gradient(circle at 35% 35%, ${e.color2}, ${e.color} 70%);box-shadow:0 0 22px ${e.glow}"></div>
    <h3>${e.name}</h3><p>${e.description}</p>
    <div class="stats">
      Vitesse <b>${'●'.repeat(e.stats.speed)}${'○'.repeat(5 - e.stats.speed)}</b><br>
      Poids <b>${'●'.repeat(e.stats.weight)}${'○'.repeat(5 - e.stats.weight)}</b><br>
      Dégâts <b>${'●'.repeat(e.stats.power)}${'○'.repeat(5 - e.stats.power)}</b><br>
      Saut <b>${'●'.repeat(e.stats.jump)}${'○'.repeat(5 - e.stats.jump)}</b>
    </div>`;
  card.addEventListener('click', () => {
    unlockAudio();
    const p = !game.locked[0] ? 0 : (!game.locked[1] ? 1 : -1);
    if (p >= 0) { game.cursors[p] = i; lockChoice(p); }
  });
  cardsEl.appendChild(card);
  return card;
});
function refreshSelect() {
  cardEls.forEach((card, i) => {
    card.classList.toggle('cursor-p1', game.cursors[0] === i);
    card.classList.toggle('cursor-p2', game.cursors[1] === i);
    const locks = [];
    if (game.locked[0] && game.cursors[0] === i) locks.push('<span class="hud-tag tag-p1">J1</span>');
    if (game.locked[1] && game.cursors[1] === i) locks.push('<span class="hud-tag tag-p2">J2</span>');
    card.querySelector('.lock').innerHTML = locks.join('');
  });
  for (let p = 0; p < 2; p++) {
    const e = ELEMENTS[ELEMENT_ORDER[game.cursors[p]]];
    $(p === 0 ? 'select-p1' : 'select-p2').querySelector('.select-choice').textContent =
      e.name + (game.locked[p] ? ' — prêt' : '');
  }
}
function lockChoice(p) {
  if (game.locked[p]) return;
  game.locked[p] = true;
  game.choices[p] = ELEMENT_ORDER[game.cursors[p]];
  sound.play('confirm');
  refreshSelect();
  if (game.locked[0] && game.locked[1]) setTimeout(startMatch, 450);
}
// Répétition du curseur de sélection, par joueur manette (même rythme que
// les menus). Amorcée à l'entrée : le stick tenu pour rejoindre ne déplace
// pas le curseur immédiatement.
const selectTrackers = [{ dir: null, next: 0 }, { dir: null, next: 0 }];
function openSelect() {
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
    percent: 0, stocks: settings.stocks, onGround: true, jumpsLeft: 1, airDodgeLeft: 1, recoveryLeft: 1,
    state: 'idle', stateTime: 0, attackAnim: null,
    diAngle: 0, diTime: 0, grabbedBy: null, hitbox: null,
    hitstun: 0, stun: 0, frozen: 0, freezeImmune: 0, freezeGauge: 0, freezeGaugeDelay: 0, slow: 0, slowFactor: 1,
    _ultCapId: null, _ultCapTotal: 0,
    burn: 0, burnDps: 0, invuln: 0, shieldHp: 60, shielding: false, shieldStun: 0, shieldRegenDelay: 0,
    dodgeTime: 0, dodgeCooldown: 0, attack: null, cooldowns: { attack: 0, special: 0 },
    // Ressenti : buffer d'entrées, combo jab, signaux pour le rendu.
    inputBuffer: {}, bufferSeq: 0, nextComboStep: 0, comboWindow: 0, comboQueued: false,
    attackProgress: 0, attackPhase: null, charge: 0, chargeState: null, attackTiming: null, landing: 0, landingTime: 0, landingStrength: 0,
    landingLag: 0, landingLagTotal: 0, skidTime: 0, dashTime: 0, dashDir: 0,
    crouching: false, crouchAmount: 0, hurtW: 34, hurtH: 92,
    jumpHold: false, jumpHeldTime: 0, fastFalling: false,
    ultGauge: 0, ulting: 0, coyote: 0, jumpBuffer: 0, jumpAxisY: 0, jumpAxisX: 0, dropThrough: 0, dead: false, respawn: 0,
    // Descente de plateforme : axe Y précédent (front montant), plateforme
    // traversée en immunité, verrou chute rapide, grâce d'accord bas+saut.
    _prevAxisY: 0, _dropPlatform: null, _dropFastFallLatch: false, _dropLatchRelease: 0, _dropJumpGrace: 0,
    // Tap jump : verrou d'hystérésis armé, saut bufferisé issu du stick,
    // maintien du stick valant bouton tenu (full/short hop). _prevAxisX
    // sert au front de seuil du dash initial.
    _tapArmed: true, _jumpTap: false, _tapJumpHold: false, _prevAxisX: 0,
    stats: { dealt: 0, taken: 0, kos: 0 },
  };
}
function startMatch() {
  game.fighters = [makeFighter(0, game.choices[0]), makeFighter(1, game.choices[1])];
  game.projectiles = []; game.effects = []; particles.clear();
  game.timer = settings.time; game.winner = null; game.countdown = 3.2; game.hitstop = 0; game.shake = 0;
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
  $('result-detail').innerHTML =
    `${game.names[0]} (${ELEMENTS[a.element].name}) contre ${game.names[1]} (${ELEMENTS[b.element].name}) — ${reason}<br>` +
    `J1 : ${a.stats.kos} éjection(s), ${Math.round(a.stats.dealt)} % infligés · ` +
    `J2 : ${b.stats.kos} éjection(s), ${Math.round(b.stats.dealt)} % infligés`;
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

// Retourne un code : 'hit' | 'shield' | 'armor' | 'dodged' | 'invuln' | 'dead'.
function applyHit(attacker, target, hit) {
  // hit : {damage, knockback, angle, dir, burn, slow, stun, freeze, pushOnly,
  //        push, freezeGauge, move, ult, ultUid, elemental, ignoreArmor}
  if (target.dead) return 'dead';
  if (target.invuln > 0) return 'invuln';
  if (dodgeIframe(target)) return 'dodged'; // frames invulnérables absolues
  // Interaction de statut : une attaque eau/glace éteint la brûlure (vapeur/fonte).
  if (settings.interactions && hit.elemental && target.burn > 0
      && (attacker.element === 'eau' || attacker.element === 'glace')) {
    const fx = resolveInteraction({
      attackerElement: attacker.element, defenderElement: 'feu',
      moveKind: hit.moveKind || 'zone',
      targetState: { kind: 'fighter', burning: true }, enabled: true,
    });
    if (fx?.removeStatus === 'burn') {
      target.burn = 0; target.burnDps = 0;
      showInteractionMsg(fx.message);
      particles.burst(target.x, target.y - 56, '#e2e8f0', 16, 220);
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
    particles.spawn(target.x, target.y - 52, {
      count: 10, color: '#7dd3fc', color2: '#ffffff', shape: 'spark',
      angle: (hit.dir || attacker.facing) > 0 ? 0 : Math.PI, spread: 1.1,
      speed: 330 + hit.damage * 16, life: 0.28, size: 3.2,
    });
    if (target.shieldHp <= 0) {
      target.shieldHp = 0; target.shielding = false; target.stun = 2.2;
      announce('BOUCLIER BRISÉ', 650); playAt('heavy', target);
    }
    return 'shield';
  }
  // Plafond d'ultime (branche D) : 32 % max par activation et par cible,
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
    playAt('shield', target); updateHud(); // armure : même retour que le bouclier
    return 'armor';
  }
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
  if (target.grabbedBy !== null && attacker.playerIndex !== target.grabbedBy) {
    target.grabbedBy = null;
  }
  if (target.ulting <= 0) target.ultGauge = clamp(target.ultGauge + hit.damage * 0.55, 0, ULT_MAX);
  const base = hit.knockback * 0.75;
  const growth = Math.min(hit.knockback * 0.016, 8.5);
  const V = (base + growth * target.percent) * KNOCKBACK_MUL / el.physics.weightKg;
  let ang = (hit.angle ?? 35) * Math.PI / 180;
  // DI : la cible incline sa trajectoire de ±12° avec son axe horizontal
  const di = clamp(target._diAxis || 0, -1, 1);
  ang += di * (hit.dir || 1) * -0.21;
  const dir = hit.dir || attacker.facing || 1;
  target.vx = Math.cos(ang) * V * dir;
  target.vy = -Math.sin(ang) * V;
  if (hit.push) target.vx += dir * hit.push * KNOCKBACK_MUL; // Eau : déplacement sans éjection
  if (hit.pushOnly) { target.vy = Math.min(target.vy, -60); }
  target.hitstun = clamp(5 + V / 30, 10, 50) / 60;
  // Indicateur de DI : angle monde corrigé (y vers le bas) + temps d'affichage.
  target.diAngle = Math.atan2(target.vy, target.vx);
  target.diTime = 0.45;
  target.onGround = false;
  // L'éjection remplace tout état de déplacement : pas de jump-cut sur la
  // trajectoire reçue, pas de dash/skid/landing lag résiduel.
  target.jumpHold = false; target._tapJumpHold = false; target.fastFalling = false;
  target.crouching = false; target.crouchAmount = 0; // un coup reçu déplie net
  target._dropFastFallLatch = false; target._dropJumpGrace = 0; // récupération libre après un coup
  target.dashTime = 0; target.skidTime = 0; target.landingLag = 0; target.landingLagTotal = 0;
  target.recoveryLeft = 1; // un coup reçu rend le spécial haut, sinon éjection = mort certaine
  target.state = 'hurt'; target.stateTime = 0;
  target.nextComboStep = 0; target.comboWindow = 0; target.comboQueued = false; // un coup reçu casse le combo
  if (target._ultPending) { target._ultPending = null; target.ulting = 0; } // ultime interrompu pendant son startup
  if (hit.burn) { target.burn = hit.burn.duration; target.burnDps = hit.burn.dps; }
  if (hit.slow) { target.slow = hit.slow.duration; target.slowFactor = hit.slow.factor; }
  if (hit.stun) target.stun = Math.max(target.stun, hit.stun);
  if (hit.freeze && target.freezeImmune <= 0 && target.percent >= 40) {
    target.frozen = Math.min(hit.freeze.duration, 0.9);
    target.freezeImmune = 3;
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
      announce('GELÉ', 500);
      playAt('freeze', target);
      particles.burst(target.x, target.y - 52, '#bae6fd', 24, 300);
    }
  }
  // Hitstop calibré par force du coup : sec sur les jabs (le combo respire),
  // marqué sur les gros coups, jamais assez long pour rendre le jeu mou.
  // Stocké en secondes (frames/60) : à 120/144 Hz, un compteur en frames
  // rAF durait 2 à 2,4 fois moins longtemps qu'à 60 Hz.
  const hitstopFrames = hit.damage >= 16 ? 7 : hit.damage >= 12 ? 6 : hit.damage >= 9 ? 4
    : hit.damage >= 6 ? 3 : 2;
  game.hitstop = Math.max(game.hitstop, hitstopFrames * STEP);
  game.shake = Math.min(4 + hit.damage * 0.55, 13);
  playAt(hit.damage >= 11 ? 'heavy' : 'hit', target);
  input.rumble(target.playerIndex, 90 + hit.damage * 6, 0.55, 0.35);
  // Étincelles projetées dans la direction d'éjection + halo élémentaire.
  const launchAngle = Math.atan2(target.vy, target.vx);
  particles.spawn(target.x, target.y - 52, {
    count: Math.round(9 + hit.damage * 1.4), color: ELEMENTS[attacker.element].color,
    color2: '#ffffff', shape: 'spark', angle: launchAngle, spread: 0.85,
    speed: 430 + hit.damage * 22, life: 0.34, size: 3.6,
  });
  particles.burst(target.x, target.y - 52, ELEMENTS[attacker.element].color, 6 + hit.damage * 0.6, 260);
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
  at.grabbedFoe = foe; at.holdT = 0.18; at.hitDone = true;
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
  const base = at.kind === 'special' ? 2 : (at.key === 'jab' || at.key === 'air') ? 1 : 2;
  // Pleine charge (branche G) : +1 catégorie, plafond ultime (3).
  return Math.min(3, base + (at.fullCharge ? 1 : 0));
}
function meleeBoxOf(f) {
  const at = f.attack;
  if (!at) return null;
  const startup = at.def.startup ?? 0.1, active = at.def.active ?? at.def.duration ?? 0.12;
  if (at.charging) return null; // gelée au point prêt : aucune hitbox (branche G)
  if (at.t < startup || at.t > startup + active) return null;
  if (at.kind === 'grab') {
    return at.grabbedFoe ? null
      : { x: f.facing > 0 ? f.x + 4 : f.x - 4 - (at.def.range ?? GRAB.range), y: f.y - 88, w: at.def.range ?? GRAB.range, h: 56 };
  }
  if (at.kind === 'common') {
    const [bx, by, bw, bh] = at.def.box;
    return { x: f.facing > 0 ? f.x + bx : f.x - bx - bw, y: f.y + by, w: bw, h: bh };
  }
  if (at.dashHit) { // boîte décalée vers l'avant, rien derrière (D8)
    return { x: f.facing > 0 ? f.x - 6 : f.x - 54, y: f.y - 92, w: 60, h: 92 };
  }
  return null;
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
      angle: isFinalHit && def.finalAngle != null ? def.finalAngle : def.angle, dir: f.facing,
      burn: def.burn, slow: def.slow, stun: def.stun, push: def.push, freezeGauge: def.freezeGauge,
      move: def.name || at.key,
      elemental: at.kind === 'special', moveKind: def.kind },
    onResult: (result) => {
      if (result === 'dodged') at.hitDone = true; // esquive réussie : activation consommée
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
// ELEMENTS[x].lights (src/elements.js) — jab combo 3 coups, avant/haut/bas,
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
  if (def.pushForce) d.pushForce = def.pushForce * (1 + CHARGE.pushMul * r);
  if (def.pullForce) d.pullForce = def.pullForce * (1 + 0.3 * r);
  if (def.freezeGauge) d.freezeGauge = Math.round(def.freezeGauge * (1 + CHARGE.freezeMul * r));
  if (def.stun) d.stun = def.stun * (1 + 0.3 * r);
  if (def.radius) d.radius = def.radius * (1 + 0.15 * r);
  if (def.width) d.width = def.width * (1 + 0.1 * r);
  if (def.height) d.height = def.height * (1 + 0.1 * r);
  // Mobilité des spéciaux sans dégâts utiles (récupérations, téléport,
  // dash) : la charge y achète de la distance, plafonnée comme le reste.
  if (def.riseVel) d.riseVel = def.riseVel * (1 + 0.25 * r);
  if (def.kind === 'teleport' && def.distance) d.distance = def.distance * (1 + 0.25 * r);
  if (def.kind === 'dash' && def.distance) {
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
      f.attackAnim = at.def.kind === 'pillar' ? 'up' : 'forward';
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
  else f.cooldowns.attack = Math.max(0, at.totalOverride - at.t) + (at.comboStep === 2 ? 0.12 : 0);
  if (at.key === 'jab') f.comboWindow = active + (at.def.recovery ?? 0.25) + 0.24;
  playAt(r >= 1 ? 'charge' : 'swingHeavy', f);
}
function startGrab(f, inp) {
  if (!f.onGround) return false;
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
  f.comboQueued = false;
  let key = null, a = null, comboStep = -1;
  if (!f.onGround) key = inp.axisY < -0.5 ? 'airUp' : inp.axisY > 0.5 ? 'airDown' : 'air';
  else if (inp.axisY < -0.5) key = 'up';
  else if (inp.axisY > 0.5) key = 'down';
  else if (Math.abs(inp.axisX) > 0.4) { key = 'forward'; f.facing = Math.sign(inp.axisX); }
  const lights = ELEMENTS[f.element].lights;
  if (key) {
    a = lights[key];
    f.nextComboStep = 0; f.comboWindow = 0;
  } else {
    // Jab neutre au sol : enchaîne le combo si on est dans la fenêtre.
    comboStep = f.comboWindow > 0 ? f.nextComboStep : 0;
    a = lights.jabs[comboStep];
    f.nextComboStep = comboStep < 2 ? comboStep + 1 : 0;
    f.comboWindow = a.startup + a.active + a.recovery + 0.24;
  }
  f.attack = { kind: 'common', def: a, key: key || 'jab', comboStep, t: 0, hitDone: false, hitsDone: 0, nextHitT: 0, airborne: !f.onGround,
    // Charge (branche G) : toutes les légères sauf jab 2/3 (combo).
    chargeable: comboStep <= 0, holdAction: 'attack', holdT: inp.pressAge || 0,
    released: false, charging: false, chargeRatio: 0, fullCharge: false, neutralVariant: false };
  f.state = 'attack'; f.stateTime = 0; f.attackAnim = a.anim;
  f.attackProgress = 0; f.attackPhase = 'startup'; f.charge = 0; f.chargeState = null; setAttackTiming(f, a);
  f.cooldowns.attack = a.startup + a.active + a.recovery + (comboStep === 2 ? 0.12 : 0);
  if (a.lunge) f.vx = f.facing * Math.max(f.vx * f.facing, a.lunge);
  playAt(a.damage >= 8 || comboStep === 2 ? 'swingHeavy' : 'swing', f);
  return true;
}
function specialDirection(f, inp) {
  if (inp.axisY < -0.5) return 'up';
  if (inp.axisY > 0.5) return 'down';
  if (Math.abs(inp.axisX) > 0.4) { f.facing = Math.sign(inp.axisX); return 'forward'; }
  return 'neutral';
}
function startSpecial(f, inp) {
  const dirKey = specialDirection(f, inp);
  const def = ELEMENTS[f.element].specials[dirKey];
  if (def.groundOnly && !f.onGround) return false;
  if (dirKey === 'up') {
    if (!f.onGround && f.recoveryLeft <= 0) return false;
    f.recoveryLeft = 0;
  }
  f.cooldowns.special = def.cooldown;
  f.nextComboStep = 0; f.comboWindow = 0; f.comboQueued = false;
  f.attack = { kind: 'special', def, dirKey, t: 0, spawned: false, hitDone: false, airborne: !f.onGround,
    chargeable: true, holdAction: 'special', holdT: inp.pressAge || 0,
    released: false, charging: false, chargeRatio: 0, fullCharge: false,
    neutralVariant: dirKey === 'neutral', variantDef: def.charged || null, variantReady: false };
  f.state = 'special'; f.stateTime = 0;
  f.attackAnim = dirKey === 'up' ? 'up' : dirKey === 'down' ? 'down' : 'forward';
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
    case 'projectile':
      // Naissance rapprochée (18 px) + collision balayée : un spécial à bout
      // portant ne naît plus derrière la cible sans effet.
      game.projectiles.push({ ...base, x: f.x + f.facing * 18, y: f.y - 58,
        vx: Math.cos((def.launchAngle || 0) * Math.PI / 180) * def.speed * f.facing,
        vy: -Math.sin((def.launchAngle || 0) * Math.PI / 180) * def.speed,
        gravity: def.gravity || 0, radius: def.radius || 15, life: def.life || 1,
        clashPower: base.clashPower ?? ((def.damage ?? 99) <= 6 ? 1 : 2) });
      break;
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
      f.vx = f.facing * def.speed; if (!f.onGround) f.vy = Math.min(f.vy, 40);
      if (def.invuln) f.invuln = Math.max(f.invuln, def.invuln);
      f.attack.dashHit = true; f.attack.dashStartX = f.x; f.attack.dashStopped = false;
      particles.burst(f.x, f.y - 46, f.color, 16, 260);
      break;
    case 'recovery':
      f.vy = -def.riseVel; f.vx = clamp(f.vx, -def.driftSpeed, def.driftSpeed);
      // Air : damage 0 / radius 0 = récupération pure, aucune explosion.
      // (def.radius || 50 créait un hitbox fantôme qui annulait la vitesse adverse.)
      if ((def.damage ?? 0) > 0 && (def.radius ?? 0) > 0) {
        game.effects.push({ ...base, type: 'explosion', x: f.x, y: f.y - 20, radius: def.radius,
          life: 0.35, hitOnce: true, damage: def.damage, knockback: def.knockback, angle: def.angle });
      }
      particles.burst(f.x, f.y - 10, f.color, 20, 320);
      break;
    case 'teleport': {
      particles.burst(f.x, f.y - 46, f.color, 18, 300);
      const dx = (f._tpX ?? 0), dy = (f._tpY ?? -1);
      const len = Math.hypot(dx, dy) || 1;
      f.x = clamp(f.x + dx / len * def.distance, BLAST.left + 40, BLAST.right - 40);
      f.y = clamp(f.y + dy / len * def.distance, BLAST.top + 40, BLAST.bottom - 40);
      f.vx = dx / len * 160; f.vy = dy / len * 160;
      if (def.invuln) f.invuln = Math.max(f.invuln, def.invuln);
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
    case 'zone':
    default:
      game.effects.push({ ...base, type: f.element === 'air' && dirKey === 'down' ? 'tornado' : 'zone',
        x: f.x, y: f.y - (def.height ? def.height / 2 : 40), radius: def.radius || 110,
        h: def.height || 90, life: def.duration || 0.4, hitOnce: true, facing: f.facing,
        damage: def.damage, knockback: def.knockback, angle: def.angle, bothSides: def.bothSides });
      particles.burst(f.x, f.y - 30, f.color, 22, 340);
      break;
  }
  void foe;
}
function startUlt(f) {
  if (!settings.ults || f.ultGauge < ULT_MAX || f.ulting > 0) return;
  const def = ELEMENTS[f.element].ult;
  f.ultGauge = 0; f.ulting = def.duration + def.startup;
  f._ultJournal = { hit: false };
  f.state = 'ult'; f.stateTime = 0;
  // D5 : état d'attaque dédié verrouillant le lanceur pendant le startup
  // (ni course, ni attaque, ni bouclier, ni saut ; un coup reçu annule).
  f.attack = { kind: 'ult', def, key: 'ult', t: 0, hitDone: true, spawned: false,
    totalOverride: def.startup ?? 0.4 };
  f.attackAnim = 'ult'; f.attackProgress = 0; f.attackPhase = 'startup'; f.charge = 0; f.chargeState = null;
  setAttackTiming(f, def, def.startup ?? 0.4);
  announce(def.name.toUpperCase(), 800);
  playAt('ult-' + f.element, f); game.shake = Math.max(game.shake, 7); // signature ultime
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
    case 'tsunami':
      game.effects.push({ ...base, type: 'wave', x: f.x + f.facing * (def.width * 0.55 - 12), y: f.y, vx: def.speed * f.facing,
        facing: f.facing, w: def.width, h: def.height, life: def.life, tick: 0, ult: true });
      break;
    case 'cyclone': case 'blizzard':
      game.effects.push({ ...base, type: def.pattern === 'cyclone' ? 'tornado' : 'blizzard',
        x: def.pattern === 'cyclone' ? 0 : f.x, y: def.pattern === 'cyclone' ? -def.height / 2 : -80,
        radius: def.radius, h: def.height,
        life: def.duration, tick: 0, ultZone: true });
      break;
    case 'lightningStrikes':
      game.effects.push({ ...base, type: 'strikes', life: def.duration, count: def.count, spawned: 0,
        interval: def.strikeInterval, tick: 0, targetX: foe.x });
      break;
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
  return walls.length ? [...PLATFORMS, ...walls] : PLATFORMS;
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
// Descente à travers une plateforme fine (jamais la principale : les
// appelants filtrent p.main). Momentum horizontal conservé, chute
// normale : l'appui bas qui déclenche ne vaut pas chute rapide, il faut
// relâcher puis ré-appuyer bas en l'air pour chuter vite.
function startDropThrough(f, p) {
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
// verrou. Plateforme principale seule (standingPlatform().main), bas
// maintenu avec hystérésis, libre d'agir (busy = hitstun/stun/gel/
// shieldStun, plus attaque/esquive/bouclier/landing lag/ultime exclus).
// Sur plateforme fine : jamais accroupi, la descente bas franc garde la
// priorité et le bas maintenu après descente n'enchaîne rien.
function refreshCrouch(f, inp, busy) {
  const axis = f.crouching ? CROUCH.releaseAxis : CROUCH.axis;
  f.crouching = !busy && !f.dead && f.grabbedBy === null && f.onGround
    && inp.axisY > axis && !inp.held.shield && !f.shielding
    && !f.attack && f.dodgeTime === 0 && f.landingLag <= 0
    && f.ulting <= 0 && !f._ultPending && !f._pendingThrow
    && !!standingPlatform(f)?.main;
  if (f.crouching) { f.dashTime = 0; f.skidTime = 0; }
  return f.crouching;
}
function updateFighter(f, inp, dt) {
  const el = ELEMENTS[f.element];
  const foe = game.fighters[1 - f.playerIndex];
  f._diAxis = inp.axisX;
  f.stateTime += dt;
  // Front montant bas franc, suivi dans tous les états (mort, saisi,
  // attaque, bouclier…) : un bas pressé pendant un état engagé puis
  // maintenu ne déclenchera pas de descente à la sortie de l'état.
  const downFront = inp.axisY > DROP.axis && (f._prevAxisY ?? 0) <= DROP.axis;
  f._prevAxisY = inp.axisY;
  const prevAxisX = f._prevAxisX ?? 0;
  f._prevAxisX = inp.axisX;
  for (const k of ['hitstun', 'stun', 'frozen', 'freezeImmune', 'slow', 'burn', 'invuln', 'shieldStun', 'dodgeCooldown', 'coyote', 'jumpBuffer', 'dropThrough', '_dropJumpGrace', 'ulting', 'diTime']) {
    if (f[k] > 0) f[k] = Math.max(0, f[k] - dt);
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
      f.freezeGauge = 0; f.freezeGaugeDelay = 0; f._ultCapId = null; f._ultCapTotal = 0;
      f.stun = 0; f.hitstun = 0; f.shieldStun = 0; f.shielding = false; f.dodgeTime = 0;
      f.ulting = 0; f.cooldowns = { attack: 0, special: 0 }; f.landing = 0; f.landingTime = 0;
      f.landingLag = 0; f.landingLagTotal = 0; f.skidTime = 0; f.dashTime = 0; f.dashDir = 0;
      f.crouching = false; f.crouchAmount = 0;
      f.jumpHold = false; f._tapJumpHold = false; f._jumpTap = false; f.jumpHeldTime = 0; f.fastFalling = false;
      f.jumpsLeft = 1; f.airDodgeLeft = 1; f.recoveryLeft = 1; f.dropThrough = 0;
      f._dropPlatform = null; f._dropFastFallLatch = false; f._dropJumpGrace = 0;
      clearAttack(f);
      f.nextComboStep = 0; f.comboWindow = 0; f.comboQueued = false; f.inputBuffer = {}; f.jumpBuffer = 0;
      f.diTime = 0; f.grabbedBy = null; f.hitbox = null;
      if (game.mode === 'training' && f.playerIndex === 1) f.percent = game.training.percent;
      f.invuln = 2; f.shieldHp = 60; f.state = 'fall'; updateHud();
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
  if (f.landingLag > 0) f.landingLag = Math.max(0, f.landingLag - dt);
  if (f.skidTime > 0) f.skidTime = Math.max(0, f.skidTime - dt);
  if (f.dashTime > 0) f.dashTime = Math.max(0, f.dashTime - dt);
  f._downTimer = inp.axisY > 0.6 ? 0.15 : Math.max(0, (f._downTimer || 0) - dt);
  if (f._ultPending) {
    f._ultPending.t -= dt;
    if (f._ultPending.t <= 0) { const def = f._ultPending.def; f._ultPending = null; spawnUlt(f, def); }
  }
  captureBuffers(f, inp);
  // Un appui directionnel bref pendant une attaque ou un bouclier ne doit pas
  // être perdu : l'intention de retournement s'applique dès que possible.
  if ((f.attack || f.shielding) && (inp.pressed.left || inp.pressed.right)) {
    f._faceIntent = inp.pressed.left ? -1 : 1;
  }
  const busy = f.hitstun > 0 || f.stun > 0 || f.frozen > 0 || f.shieldStun > 0;
  const slowMul = f.slow > 0 ? f.slowFactor : 1;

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
    if (at.kind === 'special' && !at.spawned && !at.charging && at.t >= startup) { at.spawned = true; spawnSpecial(f, def, at.dirKey); }
    const inActive = !at.charging && at.t >= startup && at.t <= startup + active;
    // Dash (D8) : vitesse maintenue pendant l'actif, indépendamment de
    // l'axe ; la distance déclarée borne le déplacement.
    if (at.dashHit && inActive && !at.dashStopped) {
      if (def.distance && Math.abs(f.x - (at.dashStartX ?? f.x)) >= def.distance) at.dashHit = false;
      else f.vx = f.facing * def.speed;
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
            push: def.push, freezeGauge: def.freezeGauge,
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

  // Esquive
  if (f.dodgeTime > 0) {
    f.dodgeTime += dt;
    if (f.dodgeTime >= 0.36) f.dodgeTime = 0;
  }
  // Landing lag annulable dans sa seconde moitié par esquive ou bouclier :
  // la première moitié reste punissable, la sortie défensive est réactive.
  if (f.landingLag > 0 && f.landingLag <= f.landingLagTotal * 0.5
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
    if (f.shieldHp <= 0) { f.shieldHp = 0; f.shielding = false; f.stun = 2.2; announce('BOUCLIER BRISÉ', 650); }
  }
  if (canAct) {
    // Action bufferisée la plus récente d'abord ; si son cooldown court encore,
    // elle reste en buffer jusqu'à expiration (0,12 s) au lieu d'être perdue.
    const queued = ['attack', 'special', 'dodge', 'grab']
      .filter(a => f.inputBuffer[a])
      .sort((a, b) => f.inputBuffer[b].seq - f.inputBuffer[a].seq);
    let acted = false;
    // Descente bas seul : uniquement libre d'agir (canAct exclut déjà
    // attaque/esquive en cours, hitstun, stun, gel, landing lag) et sans
    // intention engagée simultanée — bouclier tenu = on reste en garde,
    // bas+attaque/spécial/grab/esquive bufferisé = l'action part (down
    // tilt façon Smash), ultime en cours ou pressé = pas d'annulation.
    // Un saut simultané, lui, fait partie de l'accord bas+saut : la
    // descente l'absorbe (startDropThrough vide le jumpBuffer).
    const dropPlat = downFront && !inp.held.shield && !inp.pressed.ult
      && queued.length === 0 && !(f.comboQueued && f.comboWindow > 0)
      && f.ulting <= 0 && !f._ultPending
      ? standingPlatform(f) : null;
    if (dropPlat && !dropPlat.main) { startDropThrough(f, dropPlat); acted = true; }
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
        f.dodgeTime = 0.0001; f.dodgeCooldown = 0.75;
        f.nextComboStep = 0; f.comboWindow = 0; f.comboQueued = false;
        if (!f.onGround) f.airDodgeLeft--;
        const dir = Math.abs(binp.axisX) > 0.3 ? Math.sign(binp.axisX) : f.facing;
        f.vx = dir * 560; if (!f.onGround) f.vy = Math.min(f.vy, 60);
        f.state = 'dodge'; f.stateTime = 0; playAt('dodge', f);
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
      if (f.shieldHp <= 0) { f.shieldHp = 0; f.shielding = false; f.stun = 2.2; announce('BOUCLIER BRISÉ', 650); }
    }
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
      // Double saut à hauteur fixe : fiabilité de récupération prioritaire.
      // Second appui haut au stick = double saut, diagonale incluse.
      f.vy = -el.physics.doubleJumpVel; f.jumpsLeft--; f.jumpBuffer = 0;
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
  const maxSpeed = (f.onGround ? el.physics.runSpeed : el.physics.airSpeed) * slowMul;
  const cap = maxSpeed * MOVE.topMul;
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
  if (!busy && f.frozen <= 0 && !f.shielding && f.dodgeTime === 0 && f.landingLag <= 0
      && !f._ultPending && !f.attack?.charging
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
        target = dir * el.physics.runSpeed * MOVE.dashMul * slowMul;
      }
      if (Math.sign(f.vx) === dir && Math.abs(f.vx) > Math.abs(target)
          && Math.abs(target) >= cap * 0.99) {
        // Momentum d'éjection ou de dash : on le laisse retomber en douceur
        // au lieu de le couper net à la vitesse de course dès qu'on tient
        // la direction (ça tuait les récupérations après un gros coup).
        const decay = f.onGround ? MOVE.overspeedDecayGround : MOVE.overspeedDecayAir;
        f.vx = dir * Math.max(Math.abs(target), Math.abs(f.vx) - decay * dt);
      } else {
        const accel = f.crouching && f.onGround ? 5200
          : f.onGround
            ? (turning ? MOVE.groundTurnAccel : MOVE.groundAccel)
            : (turning ? MOVE.airTurnAccel : MOVE.airAccel);
        f.vx += clamp(target - f.vx, -accel * dt, accel * dt);
      }
      if (!f.attack) { f.facing = dir; f._faceIntent = 0; }
    } else if (f.onGround) {
      const trap = game.effects.find(e => e.trap && e.owner !== f.playerIndex
        && Math.abs(f.x - e.x) < e.w / 2 && Math.abs(f.y - e.y) < 8);
      // Piège glace : friction historique 2600×0,18 préservée ; sol normal
      // plus doux (1900) pour une courte glissade contrôlée à l'arrêt.
      const friction = trap ? 2600 * (trap.frictionScale ?? 0.18) : MOVE.groundFriction;
      f.vx -= clamp(f.vx, -friction * dt, friction * dt);
    } else {
      // Air sans direction : le momentum du saut est conservé, érosion
      // lente seulement (avant : aucune, dérive infinie à vitesse pleine).
      f.vx -= clamp(f.vx, -MOVE.airDrag * dt, MOVE.airDrag * dt);
    }
  } else if (f.hitstun > 0) {
    f.vx -= clamp(f.vx, -520 * dt, 520 * dt); // décélération d'éjection
  } else if (f.attack?.charging && f.onGround) {
    // Charge maintenue au sol : enraciné, freinage dur dès le point prêt
    // (le momentum du startup ne doit pas faire glisser la charge).
    f.vx -= clamp(f.vx, -6500 * dt, 6500 * dt);
  } else if (f.onGround) {
    // Bouclier poussé, stun, gel : friction au sol, sinon le combattant
    // glisse indéfiniment à vitesse constante.
    f.vx -= clamp(f.vx, -2200 * dt, 2200 * dt);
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
    if (!f.fastFalling && !f._dropFastFallLatch
        && inp.axisY > MOVE.fastFallAxis && f.vy > -40 && f.hitstun <= 0) {
      f.fastFalling = true;
      f.vy = Math.max(f.vy, MOVE.fastFallKick);
    }
    const fastFall = f.fastFalling && f.hitstun <= 0;
    f.vy += GRAVITY * el.physics.gravityScale * dt * (fastFall ? MOVE.fastFallGravityMul : 1);
    f.vy = Math.min(f.vy, MAX_FALL * (fastFall ? MOVE.fastFallCapMul : 1));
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
  for (const e of game.effects) {
    if (!e.iceWall || e.life <= 0) continue;
    const top = e.y - e.h;
    if (f.y > top + 8 && overlap(hurtbox(f), { x: e.x - e.w / 2, y: top, w: e.w, h: e.h })) {
      if (f.x < e.x) { f.x = e.x - e.w / 2 - 17; if (f.vx > 0) f.vx = 0; }
      else { f.x = e.x + e.w / 2 + 17; if (f.vx < 0) f.vx = 0; }
    }
  }
  if (landedSpeed > 0) {
    // Landing lag différencié : attaque aérienne > chute rapide > chute
    // dure > chute douce. Annulable en seconde moitié (esquive/bouclier).
    // En hitstun ou esquive, ces états gouvernent déjà, pas de double peine.
    let lag = 0;
    if (f.hitstun <= 0 && f.dodgeTime === 0) {
      if (f.attack?.airborne) {
        lag = f.attack.key === 'airDown' ? 0.20
          : f.attack.key === 'airUp' ? 0.12
          : f.attack.kind === 'special' ? 0.14 : 0.10;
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
    else { f.jumpsLeft = 1; f.airDodgeLeft = 1; f.recoveryLeft = 1; if (f.hitstun > 0 && Math.abs(f.vx) < 240) f.hitstun = 0; }
  }
  if (wasGround && !f.onGround && f.vy >= 0) f.coyote = Math.max(f.coyote, 0.1);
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
    if (f.frozen > 0 || f.stun > 0) f.state = 'hurt';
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
    playAt('ko', f); game.shake = 16; game.slowmo = 0.35; // pan clampé au bord d'éjection
    input.rumble(0, 260, 0.8, 0.5); input.rumble(1, 260, 0.8, 0.5);
    announce('K.O. !', 800);
    f.dead = true; f.respawn = 1.1; clearAttack(f); f.ulting = 0; f._ultPending = null; f.shielding = false;
    f.crouching = false; f.crouchAmount = 0;
    f.inputBuffer = {}; f.nextComboStep = 0; f.comboWindow = 0; f.comboQueued = false;
    f.jumpBuffer = 0; f._jumpTap = false; f.jumpHold = false; f._tapJumpHold = false;
    f.dropThrough = 0; f._dropPlatform = null; f._dropFastFallLatch = false; f._dropJumpGrace = 0;
    // Les ultimes à génération continue ne doivent pas continuer à frapper
    // après le KO de leur lanceur (les projectiles déjà tirés restent).
    game.effects = game.effects.filter(e => e.owner !== f.playerIndex
      || (e.type !== 'spawner' && e.type !== 'strikes' && !e.ultZone));
    updateHud();
    // Fin différée à la fin du pas de simulation : si les deux combattants
    // sortent dans la même frame, c'est une mort subite, pas une victoire
    // du premier mis à jour.
    if (f.stocks <= 0) game.matchOver = true;
  }
}

// Poussée corporelle : les combattants ne se traversent plus en courant.
// Désactivée pendant esquive, dash et éjection pour ne pas casser ces états.
function separateFighters() {
  const [a, b] = game.fighters;
  if (!a || !b || a.dead || b.dead) return;
  if (a.dodgeTime > 0 || b.dodgeTime > 0 || a.hitstun > 0 || b.hitstun > 0) return;
  if (a.grabbedBy !== null || b.grabbedBy !== null) return;
  if (a.attack?.dashHit || b.attack?.dashHit) return;
  const dx = b.x - a.x;
  if (Math.abs(dx) < 34 && Math.abs(a.y - b.y) < 70) {
    const push = (34 - Math.abs(dx)) / 2;
    const dir = dx >= 0 ? 1 : -1;
    a.x -= dir * push; b.x += dir * push;
  }
}
function startSuddenDeath() {
  game.suddenDeath = true; game.matchOver = false; game.timer = 30;
  game.projectiles = []; game.effects = [];
  game.fighters.forEach((f, i) => {
    f.dead = false; f.stocks = 1; f.percent = 150;
    f.x = i === 0 ? -190 : 190; f.y = -2; f.vx = 0; f.vy = 0;
    f.facing = i === 0 ? 1 : -1; f.invuln = 1; f.hitstun = 0; f.stun = 0; f.frozen = 0;
    f.burn = 0; f.slow = 0; f.attack = null; f.inputBuffer = {}; f.crouching = false; f.crouchAmount = 0;
    f.dropThrough = 0; f._dropPlatform = null; f._dropFastFallLatch = false; f._dropJumpGrace = 0;
  });
  announce('MORT SUBITE', 1000);
  updateHud();
}
function resolveMatchOver() {
  const [a, b] = game.fighters;
  if (a.stocks <= 0 && b.stocks <= 0 && !game.suddenDeath) { startSuddenDeath(); return; }
  endMatch(a.stocks > 0 ? 0 : 1, 'élimination');
}

// ---------- Interactions élémentaires v1 ----------
function entityMoveKind(ent, isProjectile) {
  if (isProjectile) return ent.element === 'foudre' ? 'lightning' : 'projectile';
  if (ent.type === 'beam') return 'wave';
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

function applyInteractionFx(fx, att, def, attIsProj, defIsProj) {
  showInteractionMsg(fx.message);
  const cx = (att.x + def.x) / 2, cy = (att.y + def.y) / 2 - 30;
  particles.burst(cx, cy, '#e2e8f0', 22, 340);
  playAt('heavy', cx);
  att._interactionDone = true;
  if (fx.consumeAttacker) att.life = 0;
  if (fx.consumeDefender) def.life = 0;
  if (fx.weakenMul && !fx.consumeAttacker) att.damageMul = (att.damageMul ?? 1) * fx.weakenMul;

  if (fx.type === 'vapeur') {
    // Nuage de vapeur 1,2 s : masque sans bloquer, aucun dégât.
    game.effects.push({ owner: att.owner, element: 'eau', color: '#e2e8f0', color2: '#ffffff',
      glow: '#cbd5e1', def: {}, type: 'zone', x: cx, y: cy, radius: 95, h: 130,
      life: fx.duration || 1.2, age: 0, inert: true, hitDone: true });
  } else if (fx.type === 'fonte') {
    if (fx.durationMul) def.life *= fx.durationMul; // pilier de glace -50 %
    if (fx.consumeDefender) {
      // Flaque glissante 1 s à la place du sol gelé fondu.
      game.effects.push({ owner: att.owner, element: 'eau', color: '#7dd3fc', color2: '#e0f2fe',
        glow: '#38bdf8', def: {}, type: 'trap', x: def.x, y: def.y, w: def.w || 200, h: 20,
        life: 1, age: 0, trap: true, hitDone: true, noDamage: true, frictionScale: 0.18 });
    }
  } else if (fx.type === 'gel-de-vague' && fx.wall) {
    const groundY = defIsProj ? att.y : def.y;
    game.effects.push({ owner: att.element === 'glace' ? att.owner : def.owner,
      element: 'glace', color: ELEMENTS.glace.color, color2: ELEMENTS.glace.color2,
      glow: ELEMENTS.glace.glow, def: {}, type: 'pillar', x: cx, y: groundY,
      w: fx.wall.width, h: fx.wall.height, hp: fx.wall.hp,
      life: fx.duration || 2.5, age: 0, inert: true, iceWall: true, hitDone: true });
  } else if (fx.type === 'paratonnerre') {
    // Onde au sol sans propriétaire : 3 % dans le rayon, pour les deux.
    const pillar = att.type === 'pillar' ? att : def;
    const src = game.fighters[pillar.owner];
    for (const f of game.fighters) {
      if (Math.abs(f.x - pillar.x) <= (fx.radius || 70) && Math.abs(f.y - pillar.y) < 90) {
        queueHit(src, f, { damage: fx.damageBonus || 3, knockback: 180, angle: 55,
          dir: f.x >= pillar.x ? 1 : -1, move: 'Paratonnerre' });
      }
    }
  } else if (fx.type === 'conduction') {
    const water = [att, def].find(e => ['wave', 'beam', 'zone'].includes(e.type));
    if (water) {
      water.electrified = fx.duration || 1;
      water._zapped = new Set();
      water.color2 = '#fde68a';
      if (water.life < 1) water.life = 1;
    }
  } else if (fx.type === 'attise') {
    if (fx.transformed) {
      // Tornade de feu : brûlure au contact.
      att.burnOnHit = fx.status ? { dps: fx.status.dps, duration: fx.status.duration } : { dps: 1, duration: 2 };
      att.color = ELEMENTS.feu.color; att.color2 = ELEMENTS.feu.color2; att.glow = ELEMENTS.feu.glow;
    } else {
      const fire = [att, def].find(e => e.element === 'feu');
      if (fire) {
        fire.radius = (fire.radius || 15) * (fx.sizeMul || 1.3);
        fire.damageBonus = (fire.damageBonus ?? 0) + (fx.damageBonus || 2);
        fire._interactionDone = true;
      }
    }
  }
  void attIsProj; void defIsProj;
}
function tryInteraction(att, def, attIsProj, defIsProj) {
  if (!settings.interactions || att._interactionDone) return false;
  if (att.owner === def.owner || att.life <= 0 || def.life <= 0) return false;
  const fx = resolveInteraction({
    attackerElement: att.element, defenderElement: def.element,
    moveKind: entityMoveKind(att, attIsProj),
    targetState: { kind: entityMoveKind(def, defIsProj) },
    enabled: true,
  });
  if (!fx) return false;
  applyInteractionFx(fx, att, def, attIsProj, defIsProj);
  return true;
}
function resolveInteractions() {
  if (!settings.interactions) return;
  const projs = game.projectiles;
  for (let i = 0; i < projs.length; i++) {
    for (let j = i + 1; j < projs.length; j++) {
      const a = projs[i], b = projs[j];
      if (a.owner === b.owner) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) > a.radius + b.radius) continue;
      if (!tryInteraction(a, b, true, true)) tryInteraction(b, a, true, true);
    }
  }
  const ents = game.effects.filter(e => !e.inert && e.type !== 'spawner' && e.type !== 'strikes');
  for (const p of projs) {
    for (const e of ents) {
      if (p.owner === e.owner || p.life <= 0) continue;
      if (!overlap(entityBox(p, true), entityBox(e, false))) continue;
      if (!tryInteraction(p, e, true, false)) tryInteraction(e, p, false, true);
    }
  }
  for (let i = 0; i < ents.length; i++) {
    for (let j = i + 1; j < ents.length; j++) {
      const a = ents[i], b = ents[j];
      if (a.owner === b.owner) continue;
      if (!overlap(entityBox(a, false), entityBox(b, false))) continue;
      if (!tryInteraction(a, b, false, false)) tryInteraction(b, a, false, false);
    }
  }
}

// Clash générique (D9), après les 6 interactions élémentaires qui gardent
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
    && e.type !== 'spawner' && e.type !== 'strikes' && e.life > 0);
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
function updateEntities(dt) {
  resolveInteractions();
  for (const p of game.projectiles) {
    p.age += dt; p.vy += (p.gravity || 0) * dt;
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
            && prevBottom <= plat.y + 2 && p.y + p.radius >= plat.y) { p.life = 0; break; }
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
        freezeGauge: p.def.freezeGauge,
        move: p.def.name || 'projectile', ult: !!p.ult, ultUid: p.ultUid, elemental: true, moveKind: 'projectile' },
        { source: p, onResult: (result) => {
          if (result === 'hit' || result === 'shield' || result === 'armor') { p.hitDone = true; p.life = 0; }
          if (result === 'dodged') p.hitDone = true; // traversé en i-frames : ne touche plus cette cible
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
    if (e.inert) continue; // vapeur, mur de glace : visuel/plateforme seulement
    const foe = game.fighters[1 - e.owner], owner = game.fighters[e.owner];
    const def = e.def || {};
    // Zone d'eau électrifiée (conduction) : 4 % + étourdissement 0,25 s à
    // qui y entre, y compris l'émetteur de l'eau. Une fois par combattant.
    if (e.electrified > 0) {
      e.electrified -= dt;
      e._zapNext ??= {};
      for (const f of game.fighters) {
        if (e._zapped?.has(f.playerIndex)) continue;
        if (e.age < (e._zapNext[f.playerIndex] ?? 0)) continue;
        if ((e.type === 'zone' || e.type === 'tornado' ? zoneHitsFighter(e, f)
          : overlap(entityBox(e, false), hurtbox(f)))) {
          // D10 : bloquée/esquivée, la décharge n'est pas consommée
          // (nouvelle tentative après 0,3 s, pas de drain par frame).
          e._zapNext[f.playerIndex] = e.age + 0.3;
          queueHit(owner, f, { damage: 4, knockback: 160, angle: 60, stun: 0.25,
            dir: f.x >= e.x ? 1 : -1, move: 'Conduction' },
            { source: e, onResult: (result) => {
              if (result === 'hit' || result === 'armor') e._zapped?.add(f.playerIndex);
            } });
        }
      }
    }
    if (e.type === 'spawner') {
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
    } else if (e.type === 'wave' || e.type === 'beam') {
      e.x += (e.vx || 0) * dt;
      e.tick -= dt;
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
            queueHit(owner, foe, { damage: entDamage(e, def.damage), knockback: def.knockback, angle: def.angle, dir: e.facing, freezeGauge: def.freezeGauge, move: def.name || 'vague', ult: !!e.ult, ultUid: e.ultUid, elemental: true, moveKind: 'wave' },
              { source: e, onResult: (result) => {
                e._queued = false;
                if (result === 'hit' || result === 'shield' || result === 'armor') e.hitDone = true;
                if (result === 'hit') e._carryHit = true; // D10 : pas de carry sur bouclier
                if (result === 'dodged') e.hitDone = true; // D11 lingering
              } });
          }
          if (e._carryHit && canAffect(foe)) foe.vx += e.facing * (def.pushForce || 300) * dt * 3;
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
    } else if (e.ultZone) {
      e.tick -= dt;
      const dx = foe.x - e.x;
      // Ellipse visuelle exacte, plus de +60 px (D7).
      const inside = ellipseHitsFighter(e.x, e.y, e.radius, (e.h ?? e.radius * 2) / 2, foe);
      if (inside) {
        // pullForce: 0 (Blizzard) = aucune aspiration. D10 : aucune
        // aspiration sur invulnérable/esquive/bouclier.
        const pull = def.pullForce ?? 500;
        if (pull > 0 && canAffect(foe)) { foe.vx += -Math.sign(dx) * pull * dt; foe.vy -= 260 * dt; }
        if (e.tick <= 0) {
          e.tick = def.tickInterval || 0.28;
          queueHit(owner, foe, { damage: entDamage(e, def.damage), knockback: 90, angle: 70, dir: Math.sign(dx) || 1,
            slow: def.slow, freeze: e.life < 0.4 ? def.freeze : null, freezeGauge: def.freezeGauge,
            move: def.name || 'ultime', ult: true, ultUid: e.ultUid, elemental: true, moveKind: 'zone' },
            { source: e });
        }
      }
      if (e.life <= 0 && def.finalEject && inside) {
        queueHit(owner, foe, { damage: 6, knockback: def.knockback, angle: def.angle, dir: Math.sign(dx) || owner.facing, freezeGauge: def.freezeGauge, move: def.name || 'ultime', ult: true, ultUid: e.ultUid, elemental: true, moveKind: 'zone' },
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
            angle: def.angle, dir: foe.x >= e.x ? 1 : -1, slow: def.slow, freezeGauge: def.freezeGauge, move: def.name || 'piège', elemental: true, moveKind: 'trap' },
            { source: e, onResult: (result) => {
              e._queued = false;
              if (result === 'hit' || result === 'shield' || result === 'armor' || result === 'dodged') e.hitDone = true;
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
          angle: e.angle ?? def.angle, dir, burn: e.burnOnHit || def.burn, slow: def.slow, stun: def.stun, push: def.push,
          freezeGauge: def.freezeGauge,
          move: def.name || e.type, ult: !!e.ult, ultUid: e.ultUid, elemental: true, moveKind: entityMoveKind(e, false) },
          { source: e, onResult: (result) => {
            e._queued = false;
            // D11 : esquive réussie dans une hitbox persistante = activation
            // consommée, pas de touche à la sortie d'invulnérabilité.
            if (result === 'hit' || result === 'shield' || result === 'armor' || result === 'dodged') e.hitDone = true;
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
        element: el.querySelector('.hud-element'),
        pct: el.querySelector('.hud-percent'),
        stocks: el.querySelector('.hud-stocks'),
        ult, ultFill: ult.querySelector('.hud-ult-fill'),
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
  hudText(hud.timer, game.mode === 'training' ? 'ENTRAÎNEMENT'
    : (settings.time === 0 && !game.suddenDeath) ? '∞'
    : Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'));
  game.fighters.forEach((f, i) => {
    const el = hud.players[i];
    hudText(el.element,
      (game.mode === 'tournament' ? game.names[i] + ' · ' : '') + ELEMENTS[f.element].name.toUpperCase());
    hudText(el.pct, Math.floor(f.percent) + '%');
    hudStyle(el.pct, 'color', f.percent < 50 ? '#e8eefc' : f.percent < 100 ? '#fbbf24' : f.percent < 150 ? '#fb923c' : '#ef4444');
    hudText(el.stocks, game.mode === 'training' ? '∞' : '◆'.repeat(Math.max(0, f.stocks)));
    hudStyle(el.stocks, 'color', f.color);
    // Couleur de la barre d'ultime = couleur de l'élément du joueur.
    hudSet(el.ult, '--ult-color', f.color, v => el.ult.style.setProperty?.('--ult-color', v));
    hudStyle(el.ult, 'opacity', settings.ults ? '' : '0.35');
    hudStyle(el.ultFill, 'width', (f.ultGauge / ULT_MAX * 100) + '%');
    hudSet(el.ult, 'ready', settings.ults && f.ultGauge >= ULT_MAX,
      v => el.ult.classList.toggle('ready', v));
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
  for (const e of [...game.fighters, ...game.projectiles, ...game.effects]) {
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
  // Limites élargies (±1020/-840/680) : zoom arrière jusqu'à 0,40
  // (l'écart vertical extrême 1520 px tient alors dans les 720 px
  // d'écran) et centre autorisé plus loin pour suivre une récupération
  // profonde/haute sans coller le combattant au bord du cadre.
  minScale: 0.40, maxScale: 1.02,
  marginX: 40, feetTop: 150, feetBottom: H - 36, // cadre écran des pieds (tête ~115 px au-dessus)
  boundX: 760, boundYMin: -700, boundYMax: 540,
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
  fighters.forEach((f, i) => {
    if (f.dead) return;
    const slack = (1 - cam.weights[i]) * 260; // px écran tolérés hors cadre en transition
    const mx = (W / 2 - CAM.marginX + slack) / cam.scale;
    loX = Math.max(loX, f.x - mx); hiX = Math.min(hiX, f.x + mx);
    loY = Math.max(loY, f.y - (CAM.feetBottom - H / 2 + slack) / cam.scale);
    hiY = Math.min(hiY, f.y + (H / 2 - CAM.feetTop + slack) / cam.scale);
  });
  if (loX <= hiX) { const c = clamp(cam.x, loX, hiX); if (c !== cam.x) { cam.x = c; cam.vx = 0; } }
  else cam.x = (loX + hiX) / 2;
  if (loY <= hiY) { const c = clamp(cam.y, loY, hiY); if (c !== cam.y) { cam.y = c; cam.vy = 0; } }
  else cam.y = (loY + hiY) / 2;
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
// limite d'éjection la plus proche (0 centre, 1 sur la ligne). Avec
// les limites élargies, un combattant peut rester hors champ plus
// longtemps pendant sa récupération : l'indicateur doit dire où il
// est et s'il est sur le point de sortir. Centre du corps (y-46),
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
    if (game.shake <= 0) { cam.shakeX = 0; cam.shakeY = 0; }
    else if (cam.shakeT <= 0) {
      cam.shakeX = (Math.random() - 0.5) * game.shake;
      cam.shakeY = (Math.random() - 0.5) * game.shake;
      cam.shakeT = STEP;
    }
  }
  const shakeX = cam.shakeX, shakeY = cam.shakeY;
  ctx.translate(W / 2 + shakeX, H / 2 + shakeY);
  ctx.scale(game.cam.scale, game.cam.scale);
  ctx.translate(-game.cam.x, -game.cam.y);
  drawArena(ctx, game.time);
  for (const e of game.effects) {
    if (e.type === 'spawner' || e.type === 'strikes') continue;
    drawEffect(ctx, { ...displayEntity(e), progress: e.age / Math.max(0.01, e.age + e.life) }, game.time);
  }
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
  if (game.mode === 'training' && game.training.showHitboxes) {
    const boxes = [
      ...game.projectiles.map(p => ({ x: p.x - p.radius, y: p.y - p.radius,
        w: p.radius * 2, h: p.radius * 2, circle: true })),
      ...game.effects.filter(e => !e.inert && e.type !== 'spawner' && e.type !== 'strikes')
        .map(e => e.trap ? { x: e.x - e.w / 2, y: e.y - 20, w: e.w, h: 20 } : entityBox(e, false)),
    ];
    drawTrainingOverlay(ctx, dispFighters.filter(f => !f.dead), { boxes });
  }
  drawFade();
}
function drawBackdrop() {
  baseTransform();
  ctx.fillStyle = '#070b16'; ctx.fillRect(0, 0, W, H);
  ctx.translate(W / 2, H / 2 + 40); ctx.scale(0.92, 0.92); ctx.translate(0, 90);
  drawArena(ctx, game.time);
  const demo = [
    { ...makeFighter(0, 'feu'), x: -170, state: 'idle' },
    { ...makeFighter(1, 'glace'), x: 170, state: 'idle' },
  ];
  for (const f of demo) drawStickman(ctx, f, game.time);
  particles.draw(ctx);
  if (Math.random() < 0.25) particles.spawn((Math.random() - 0.5) * 900, -320, { count: 1, color: '#38bdf8', speed: 26, life: 2.4, size: 3, gravity: -14 });
  drawFade();
}

// ---------- Boucle ----------
let last = performance.now(), acc = 0;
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
  if (!(rawDt >= 0) || rawDt > 0.25) { acc = 0; renderAlpha = 1; dt = 0; }
  else dt = Math.min(rawDt, 0.1);
  frameDt = dt > 0 ? dt : STEP;
  game.time += dt;
  updateMusicIntensity(); // chaque frame, y compris menus (retour au calme)
  // Shake et fondu ne vivent qu'en combat / hors pause : en pause, l'image
  // figée ne doit ni perdre son shake ni avancer son fondu.
  if (game.screen === 'fight') game.shake = Math.max(0, game.shake - dt * 42);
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
          game.locked[p] = false; sound.play('select'); refreshSelect();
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
    drawBackdrop(); particles.update(dt);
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

  // Pause
  if (input.players.some(p => p.pressed.pause)) { show('pause'); sound.stopMusic(); return; }
  if (game.countdown > 0) {
    const before = Math.ceil(game.countdown);
    game.countdown -= dt;
    const after = Math.ceil(game.countdown);
    if (after !== before && after > 0) announce(String(after), 620);
    if (game.countdown <= 0) announce('GO !', 620);
    drawFight(); particles.update(dt); // caméra déjà au cadre de départ, alpha inchangé
    return;
  }
  if (game.hitstop > 0) {
    game.hitstop -= dt; // secondes réelles : même durée à 60, 120 et 144 Hz
    // Les pressions pendant le gel d'impact entrent dans le buffer.
    game.fighters.forEach((f, i) => { if (!f.dead) captureBuffers(f, input.players[i]); });
    drawFight({ freezeCam: true }); return; // gel d'impact : ni caméra ni alpha ne sautent, le shake vit
  }
  const timeScale = game.slowmo > 0 ? 0.35 : 1;
  if (game.slowmo > 0) game.slowmo -= dt;
  acc += dt * timeScale;
  let steps = 0;
  while (acc >= STEP && steps < 5) {
    acc -= STEP; steps++;
    game.matchElapsed += STEP;
    if (game.mode !== 'training' && (settings.time > 0 || game.suddenDeath)) game.timer -= STEP;
    if (game.mode !== 'training' && (settings.time > 0 || game.suddenDeath) && game.timer <= 0) {
      const [a, b] = game.fighters;
      if (a.stocks === b.stocks && a.percent === b.percent && !game.suddenDeath) {
        startSuddenDeath(); // égalité parfaite : pas de vainqueur arbitraire
      } else {
        game.timer = 0;
        const winner = a.stocks !== b.stocks ? (a.stocks > b.stocks ? 0 : 1)
          : a.percent !== b.percent ? (a.percent < b.percent ? 0 : 1)
          : (a.stats.dealt >= b.stats.dealt ? 0 : 1);
        endMatch(winner, 'fin du temps');
      }
      break;
    }
    const inputs = steps === 1 ? [...input.players]
      : input.players.map(p => ({ ...p, pressed: Object.fromEntries(Object.keys(p.pressed).map(k => [k, false])) }));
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
  particles.update(dt);
  drawFight();
}
function refreshJoin() {
  for (let p = 0; p < 2; p++) {
    const card = $(p === 0 ? 'join-p1' : 'join-p2');
    const join = input.joinState[p];
    card.classList.toggle('ready', !!join.source);
    if (join.source) card.querySelector('.join-state').textContent = join.label + ' — prêt';
    else card.querySelector('.join-state').innerHTML = p === 0
      ? 'Appuie sur un bouton de ta manette<br>ou sur Entrée (clavier J1)'
      : 'Appuie sur un bouton de ta manette<br>ou sur Entrée du pavé numérique (clavier J2)';
  }
  const pads = input.gamepads.filter(g => g.connected);
  // Diagnostic : nombre brut vu par le navigateur, pour distinguer
  // « le navigateur ne voit rien » de « le jeu ne rejoint pas ».
  const raw = Number.isFinite(input.rawGamepadCount) ? input.rawGamepadCount : pads.length;
  $('join-gamepads').textContent = pads.length
    ? 'Manettes détectées : ' + pads.map(g => g.label
      + (g.mapping ? '' : ' (mapping non standard)')).join(' · ')
      + ` · navigateur : ${raw} · appuie sur n'importe quel bouton pour rejoindre.`
    : `Manettes détectées : aucune · navigateur : ${raw}. `
      + 'Branche la manette en USB ou appuie sur A/Croix, page cliquée au préalable.';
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
  return b;
}
function ensureInputs() {
  if (!input.joinState[0].source || !input.joinState[1].source) input.autoAssignKeyboard();
}
function openTraining() {
  const t = game.training;
  const scr = screens.training;
  panelHeader(scr, 'Entraînement',
    'Mannequin réglable, hitboxes affichables, aucun journal, pas de fin de match. '
    + 'En combat : Échap pour les réglages du mannequin.');
  const list = mkEl('div', 'settings-list');
  list.appendChild(settingsRow('Ton élément', '', elementSelect(t.playerElement, v => { t.playerElement = v; })));
  list.appendChild(settingsRow('Élément du mannequin', '', elementSelect(t.dummyElement, v => { t.dummyElement = v; })));
  list.appendChild(settingsRow('Comportement du mannequin', 'Bouclier = parfait pour tester l’attrapage (E / pavé 5 / LB)',
    mkButton(t.dummyMode === 'shield' ? 'Bouclier levé' : 'Immobile', () => {
      t.dummyMode = t.dummyMode === 'shield' ? 'idle' : 'shield'; openTraining();
    }, 'settings-toggle' + (t.dummyMode === 'shield' ? ' on' : ''))));
  const pctStep = stepper(t.percent + ' %',
    () => { t.percent = Math.max(0, t.percent - 10); openTraining(); },
    () => { t.percent = Math.min(300, t.percent + 10); openTraining(); });
  list.appendChild(settingsRow('Pourcentage du mannequin', 'Appliqué au lancement, au reset et après chaque éjection', pctStep));
  list.appendChild(settingsRow('Hitboxes / hurtboxes', 'Boîtes, vecteurs de vitesse et état en direct',
    toggleBtn(t.showHitboxes, () => { t.showHitboxes = !t.showHitboxes; openTraining(); })));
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
  announce('ENTRAÎNEMENT', 800);
}
function resetTraining() {
  if (game.mode !== 'training') return;
  const t = game.training;
  game.projectiles = []; game.effects = []; particles.clear();
  const [a, b] = game.fighters;
  Object.assign(a, { x: -190, y: -2, vx: 0, vy: 0, percent: 0, dead: false, attack: null, hitstun: 0, grabbedBy: null,
    dropThrough: 0, _dropPlatform: null, _dropFastFallLatch: false, _dropJumpGrace: 0,
    crouching: false, crouchAmount: 0 });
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
  panelHeader(scr, 'Réglages de match', 'Appliqués aux prochains matchs et tournois, sauvegardés sur cet appareil.');
  const list = mkEl('div', 'settings-list');
  list.appendChild(settingsRow('Vies', '1 à 5 par joueur', stepper(String(settings.stocks),
    () => { settings.stocks = Math.max(1, settings.stocks - 1); saveSettings(); openSettings(); },
    () => { settings.stocks = Math.min(5, settings.stocks + 1); saveSettings(); openSettings(); })));
  const timeLabel = settings.time === 0 ? 'Infini' : (settings.time / 60) + ' min';
  list.appendChild(settingsRow('Temps', 'Mort subite en cas d’égalité parfaite', stepper(timeLabel,
    () => { const i = TIME_OPTIONS.indexOf(settings.time); settings.time = TIME_OPTIONS[(i + TIME_OPTIONS.length - 1) % TIME_OPTIONS.length]; saveSettings(); openSettings(); },
    () => { const i = TIME_OPTIONS.indexOf(settings.time); settings.time = TIME_OPTIONS[(i + 1) % TIME_OPTIONS.length]; saveSettings(); openSettings(); })));
  list.appendChild(settingsRow('Ultimes', 'Jauge et déclenchement',
    toggleBtn(settings.ults, () => { settings.ults = !settings.ults; saveSettings(); openSettings(); })));
  list.appendChild(settingsRow('Interactions élémentaires', 'Vapeur, fonte, conduction… (désactivé = mode pur)',
    toggleBtn(settings.interactions, () => { settings.interactions = !settings.interactions; saveSettings(); openSettings(); })));
  list.appendChild(settingsRow('Overlay performance', 'FPS, temps de frame, latence d’entrée (touche F9 en jeu)',
    toggleBtn(settings.perfOverlay, () => { settings.perfOverlay = !settings.perfOverlay; saveSettings(); openSettings(); })));
  list.appendChild(settingsRow('Saut au stick', 'Pousser le stick vers le haut pour sauter, diagonales incluses (tap jump)',
    toggleBtn(settings.tapJump, () => { settings.tapJump = !settings.tapJump; saveSettings(); openSettings(); })));
  // Volume maître par pas de 10 % : le 'select' joué après coup donne le
  // retour audible au nouveau niveau (anti-spam audio si la nav en rejoue un).
  const stepVolume = (dir) => {
    const v = Math.round((sound.getMasterVolume() + dir * 0.1) * 10) / 10;
    sound.setMasterVolume(Math.min(1, Math.max(0, v))); // persisté côté audio
    openSettings();
    sound.play('select');
  };
  list.appendChild(settingsRow('Volume maître', 'Musique et effets, par pas de 10 %',
    stepper(Math.round(sound.getMasterVolume() * 100) + ' %',
      () => stepVolume(-1), () => stepVolume(1))));
  list.appendChild(settingsRow('Son activé', 'Désactiver = muet, le volume est conservé',
    toggleBtn(!sound.isMuted(), () => {
      sound.setMuted(!sound.isMuted()); // persisté côté audio
      openSettings();
      sound.play('select'); // audible seulement si on vient de réactiver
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
  panelHeader(scr, 'Statistiques',
    'Journal local des matchs (hors entraînement) : matrice de victoires, % moyen au KO, alertes d’équilibrage.');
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
    scr.appendChild(mkEl('p', 'panel-subtitle', 'Aucun match enregistré pour l’instant. Joue un 1v1 ou un tournoi, puis reviens ici.'));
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
  actions.appendChild(mkButton('Exporter le journal (JSON)', () => {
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
  panelHeader(scr, 'Manettes',
    'Remappage par joueur : clique une action, puis appuie sur le bouton voulu de la manette attribuée. '
    + 'Attribue d’abord les manettes via « Jouer en 1v1 » si aucune n’est détectée.');
  const grid = mkEl('div', 'panel-grid');
  for (let p = 0; p < 2; p++) {
    const card = mkEl('div', 'panel-card');
    card.appendChild(mkEl('h3', '', 'Joueur ' + (p + 1)));
    calibEls[p] = mkEl('p', 'panel-note', 'Calibration…');
    card.appendChild(calibEls[p]);
    const dzStep = stepper(Math.round(input.getDeadzone(p) * 100) + ' %',
      () => { input.setDeadzone(p, input.getDeadzone(p) - 0.01); openGamepads(); },
      () => { input.setDeadzone(p, input.getDeadzone(p) + 0.01); openGamepads(); });
    card.appendChild(settingsRow('Zone morte du stick', '0,08 à 0,35', dzStep));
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
      calibEls[p].textContent = s?.connected
        ? `${s.label} · stick brut (${(s.rawAxes[0] ?? 0).toFixed(2)}, ${(s.rawAxes[1] ?? 0).toFixed(2)})`
          + ` → filtré (${s.axisX.toFixed(2)}, ${s.axisY.toFixed(2)})`
          + ` · boutons pressés : ${s.pressedButtons.length ? s.pressedButtons.join(', ') : 'aucun'}`
        : 'Aucune manette attribuée à ce joueur.';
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
  el.innerHTML =
    `<b>${s.fps.toFixed(0)} FPS</b> · frame ${s.frameMsAvg.toFixed(1)} ms (p95 ${s.frameMsP95.toFixed(1)})<br>`
    + `latence entrée→affichage ${s.inputLatencyMsAvg ? s.inputLatencyMsAvg.toFixed(1) + ' ms' : '—'}`
    + ` · particules ×${perf.particleScale()}`
    + (warn ? `<br><span class="perf-warn">qualité ${perf.quality()} (adaptative)</span>` : '');
}
addEventListener('keydown', (e) => {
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
  panelHeader(scr, 'Tournoi local',
    'Élimination directe sur un seul PC, avec les réglages de match actuels. '
    + 'Les manettes/claviers J1 et J2 se partagent entre les matchs.');
  const list = mkEl('div', 'settings-list');
  list.appendChild(settingsRow('Joueurs', '4 à 8', stepper(String(tournamentCount),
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
  panelHeader(scr, 'Tournoi local',
    t.champion ? '' : 'Tableau entre les matchs. Le prochain match se lance d’ici.');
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
  actions.appendChild(mkButton('Abandonner le tournoi', () => {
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
    ['Tournoi local', openTournamentSetup],
    ['Statistiques', openStats],
    ['Manettes', openGamepads],
    ['Réglages de match', openSettings],
  ];
  for (const [label, fn] of extra) {
    const b = mkButton(label, () => { sound.play('confirm'); fn(); });
    menuExtraButtons.push(b);
    nav.appendChild(b);
  }
}
screens.controls.appendChild(mkEl('p', 'hint',
  'Menus à la manette : stick gauche ou croix pour déplacer le focus, A/Croix pour confirmer, '
  + 'B/Rond pour revenir, gauche/droite pour régler les curseurs. '
  + 'Plateforme fine : appui bas franc seul pour descendre à travers (relâcher puis ré-appuyer pour redescendre). '
  + 'Attrapage anti-bouclier : E (J1), pavé num. 5 (J2), LB/L1 (manette). '
  + 'F9 : overlay performance. Remappage manettes et zones mortes dans le menu « Manettes ».'));
// Contrôles du mannequin dans la pause (visibles en entraînement seulement).
trainingPause = mkEl('div', 'settings-list');
{
  const t = game.training;
  const pctVal = mkEl('span', 'settings-value', '');
  const modeBtn = mkButton('', () => {
    t.dummyMode = t.dummyMode === 'shield' ? 'idle' : 'shield';
    if (game.fighters[1]) game.fighters[1].shieldHp = 60;
  }, 'settings-toggle');
  const hitBtn = mkButton('', () => { t.showHitboxes = !t.showHitboxes; }, 'settings-toggle');
  trainingPause.appendChild(settingsRow('Mannequin', '', modeBtn));
  const pctControl = mkEl('div', 'settings-stepper');
  pctControl.appendChild(mkButton('−', () => {
    t.percent = Math.max(0, t.percent - 10);
    if (game.fighters[1]) { game.fighters[1].percent = t.percent; updateHud(); }
  }, 'settings-btn'));
  pctControl.appendChild(pctVal);
  pctControl.appendChild(mkButton('+', () => {
    t.percent = Math.min(300, t.percent + 10);
    if (game.fighters[1]) { game.fighters[1].percent = t.percent; updateHud(); }
  }, 'settings-btn'));
  trainingPause.appendChild(settingsRow('Pourcentage du mannequin', '', pctControl));
  trainingPause.appendChild(settingsRow('Hitboxes', '', hitBtn));
  const acts = mkEl('div', 'panel-actions');
  acts.appendChild(mkButton('Reset positions et %', () => { resetTraining(); show('fight'); }));
  trainingPause.appendChild(acts);
  trainingPause._refresh = () => {
    pctVal.textContent = t.percent + ' %';
    modeBtn.textContent = t.dummyMode === 'shield' ? 'Bouclier levé' : 'Immobile';
    modeBtn.className = 'settings-toggle' + (t.dummyMode === 'shield' ? ' on' : '');
    hitBtn.textContent = t.showHitboxes ? 'Activé' : 'Désactivé';
    hitBtn.className = 'settings-toggle' + (t.showHitboxes ? ' on' : '');
  };
  screens.pause.appendChild(trainingPause);
}
// Bouton tableau injecté dans l'écran de résultat (tournoi).
bracketBtn = mkButton('Tableau du tournoi', advanceTournament, 'primary');
bracketBtn.classList.add('hidden');
screens.result.querySelector('nav').appendChild(bracketBtn);

onButton('btn-play', () => {
  unlockAudio(); sound.play('confirm');
  game.mode = 'match'; game.tournament = null; game.names = ['Joueur 1', 'Joueur 2'];
  input.resetJoin(); show('join'); refreshJoin();
});
onButton('btn-controls', () => show('controls'));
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
  BLAST, KNOCKBACK_MUL, CROUCH, offscreenIndicator, applyHit,
  getRenderScale: () => ({ x: renderScaleX, y: renderScaleY }),
  openTraining, startTraining, resetTraining, openSettings, openStats,
  entityBox, meleeBoxOf, clashPowerOf, meleeClashPower, hurtbox, CHARGE,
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
