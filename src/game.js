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
const BLAST = { left: -860, right: 860, top: -700, bottom: 560 };
const PLATFORMS = [
  { x: -420, y: 0, w: 840, main: true },
  { x: -330, y: -150, w: 200 },
  { x: 130, y: -150, w: 200 },
  { x: -110, y: -300, w: 220 },
];
const ULT_MAX = 260;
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
const settings = { stocks: 3, time: 300, ults: true, interactions: true, perfOverlay: false };
function loadSettings() {
  try {
    const raw = globalThis.localStorage?.getItem(SETTINGS_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (Number.isInteger(data.stocks)) settings.stocks = Math.min(5, Math.max(1, data.stocks));
    if (TIME_OPTIONS.includes(data.time)) settings.time = data.time;
    for (const k of ['ults', 'interactions', 'perfOverlay']) {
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
  winner: null, stats: null, cam: { x: 0, y: -90, scale: 0.92 },
  suddenDeath: false, matchOver: false,
  mode: 'match', // 'match' | 'training' | 'tournament'
  matchElapsed: 0,
  training: { playerElement: 'feu', dummyElement: 'glace', dummyMode: 'idle', percent: 0, showHitboxes: true },
  tournament: null,
  names: ['Joueur 1', 'Joueur 2'],
};

function show(name) {
  game.screen = name;
  for (const [k, el] of Object.entries(screens)) el.classList.toggle('hidden', k !== name);
  $('hud').classList.toggle('hidden', !(name === 'fight' || name === 'pause'));
  if (name !== 'fight') $('announce').classList.add('hidden');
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
  b.addEventListener('click', () => { unlockAudio(); b.blur?.(); onClick(); });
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
function openSelect() {
  game.locked = [false, false];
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
    hitstun: 0, stun: 0, frozen: 0, freezeImmune: 0, slow: 0, slowFactor: 1,
    burn: 0, burnDps: 0, invuln: 0, shieldHp: 60, shielding: false, shieldStun: 0, shieldRegenDelay: 0,
    dodgeTime: 0, dodgeCooldown: 0, attack: null, cooldowns: { attack: 0, special: 0 },
    // Ressenti : buffer d'entrées, combo jab, signaux pour le rendu.
    inputBuffer: {}, bufferSeq: 0, nextComboStep: 0, comboWindow: 0, comboQueued: false,
    attackProgress: 0, attackPhase: null, charge: 0, landing: 0, landingTime: 0, landingStrength: 0,
    landingLag: 0, landingLagTotal: 0, skidTime: 0, dashTime: 0, dashDir: 0,
    jumpHold: false, jumpHeldTime: 0, fastFalling: false,
    ultGauge: 0, ulting: 0, coyote: 0, jumpBuffer: 0, jumpAxisY: 0, dropThrough: 0, dead: false, respawn: 0,
    stats: { dealt: 0, taken: 0, kos: 0 },
  };
}
function startMatch() {
  game.fighters = [makeFighter(0, game.choices[0]), makeFighter(1, game.choices[1])];
  game.projectiles = []; game.effects = []; particles.clear();
  game.timer = settings.time; game.winner = null; game.countdown = 3.2; game.hitstop = 0; game.shake = 0;
  game.slowmo = 0; game.suddenDeath = false; game.matchOver = false;
  game.matchElapsed = 0;
  game.cam = { x: 0, y: -90, scale: 0.92 };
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
const hurtbox = (f) => ({ x: f.x - 17, y: f.y - 92, w: 34, h: 92 });

function applyHit(attacker, target, hit) {
  // hit : {damage, knockback, angle, dir, burn, slow, stun, freeze, pushOnly,
  //        move, ult, elemental}
  if (target.dead || target.invuln > 0) return false;
  if (target.dodgeTime > 0.067 && target.dodgeTime < 0.25) return false; // frames invulnérables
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
    target.shieldHp -= hit.damage * 1.15 + 2;
    target.shieldStun = 0.12 + hit.damage * 0.008;
    target.shieldRegenDelay = 1;
    target.vx += (hit.dir || attacker.facing) * (120 + hit.knockback * 0.25);
    sound.play('shield');
    game.hitstop = Math.max(game.hitstop, hit.damage >= 10 ? 2 : 1);
    particles.spawn(target.x, target.y - 52, {
      count: 10, color: '#7dd3fc', color2: '#ffffff', shape: 'spark',
      angle: (hit.dir || attacker.facing) > 0 ? 0 : Math.PI, spread: 1.1,
      speed: 330 + hit.damage * 16, life: 0.28, size: 3.2,
    });
    if (target.shieldHp <= 0) {
      target.shieldHp = 0; target.shielding = false; target.stun = 2.2;
      announce('BOUCLIER BRISÉ', 650); sound.play('heavy');
    }
    return true;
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
  // Un coup reçu pendant un attrapage libère le saisi.
  if (target.attack?.kind === 'grab' && target.attack.grabbedFoe) {
    target.attack.grabbedFoe.grabbedBy = null;
    target.attack.grabbedFoe = null;
  }
  if (target.grabbedBy !== null && attacker.playerIndex !== target.grabbedBy) {
    target.grabbedBy = null;
  }
  if (target.ulting <= 0) target.ultGauge = clamp(target.ultGauge + hit.damage * 0.55, 0, ULT_MAX);
  const base = hit.knockback * 0.75;
  const growth = Math.min(hit.knockback * 0.016, 8.5);
  const V = (base + growth * target.percent) / el.physics.weightKg;
  let ang = (hit.angle ?? 35) * Math.PI / 180;
  // DI : la cible incline sa trajectoire de ±12° avec son axe horizontal
  const di = clamp(target._diAxis || 0, -1, 1);
  ang += di * (hit.dir || 1) * -0.21;
  const dir = hit.dir || attacker.facing || 1;
  target.vx = Math.cos(ang) * V * dir;
  target.vy = -Math.sin(ang) * V;
  if (hit.pushOnly) { target.vy = Math.min(target.vy, -60); }
  target.hitstun = clamp(5 + V / 30, 10, 50) / 60;
  // Indicateur de DI : angle monde corrigé (y vers le bas) + temps d'affichage.
  target.diAngle = Math.atan2(target.vy, target.vx);
  target.diTime = 0.45;
  target.onGround = false;
  // L'éjection remplace tout état de déplacement : pas de jump-cut sur la
  // trajectoire reçue, pas de dash/skid/landing lag résiduel.
  target.jumpHold = false; target.fastFalling = false;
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
    sound.play('freeze');
  }
  // Hitstop calibré par force du coup : sec sur les jabs (le combo respire),
  // marqué sur les gros coups, jamais assez long pour rendre le jeu mou.
  const hitstopFrames = hit.damage >= 16 ? 7 : hit.damage >= 12 ? 6 : hit.damage >= 9 ? 4
    : hit.damage >= 6 ? 3 : 2;
  game.hitstop = Math.max(game.hitstop, hitstopFrames);
  game.shake = Math.min(4 + hit.damage * 0.55, 13);
  sound.play(hit.damage >= 11 ? 'heavy' : 'hit');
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
  return true;
}

// Combo jab en 3 coups : 3 / 3 / 6 dégâts, le troisième éjecte nettement plus.
// Chaque coup avance d'un pas (lunge) pour rester au contact.
const JABS = [
  { damage: 3, knockback: 170, angle: 28, startup: 0.06, active: 0.08, recovery: 0.15, box: [26, -78, 54, 40], anim: 'jab', lunge: 205 },
  { damage: 3, knockback: 190, angle: 30, startup: 0.06, active: 0.08, recovery: 0.16, box: [26, -80, 56, 42], anim: 'jab', lunge: 230 },
  { damage: 6, knockback: 360, angle: 40, startup: 0.10, active: 0.10, recovery: 0.32, box: [24, -84, 64, 48], anim: 'forward', lunge: 300 },
];
const COMMON = {
  forward: { damage: 9,  knockback: 370, angle: 38, startup: 0.14, active: 0.11, recovery: 0.30, box: [24, -84, 66, 48], anim: 'forward', lunge: 340 },
  up:      { damage: 8,  knockback: 350, angle: 78, startup: 0.11, active: 0.12, recovery: 0.28, box: [-30, -150, 60, 66], anim: 'up' },
  down:    { damage: 7,  knockback: 330, angle: 55, startup: 0.12, active: 0.11, recovery: 0.28, box: [18, -34, 62, 34], anim: 'down', lunge: 150 },
  air:     { damage: 6,  knockback: 300, angle: 35, startup: 0.09, active: 0.12, recovery: 0.24, box: [22, -80, 58, 46], anim: 'forward', lunge: 270 },
  airUp:   { damage: 7,  knockback: 330, angle: 80, startup: 0.10, active: 0.12, recovery: 0.26, box: [-28, -148, 56, 62], anim: 'up' },
  airDown: { damage: 9,  knockback: 390, angle: -62, startup: 0.13, active: 0.12, recovery: 0.34, box: [-24, -40, 56, 52], anim: 'down' },
};
// Buffer d'entrées 0,12 s : une pression pendant la recovery, le hitstop
// ou un hitstun court n'est plus perdue, elle part dès que possible.
// La direction au moment de la pression est conservée.
// Attrapage anti-bouclier : portée ~46 px, startup 0,22 s, projection
// 6 % à 45°, whiff punissable 0,5 s. Traverse le bouclier.
const GRAB = { damage: 6, knockback: 430, angle: 45, startup: 0.22, active: 0.10, recovery: 0.5, range: 46 };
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
    // Clavier : saut = haut, donc haut+bas s'annulent dans axisY. On retient
    // un bas récent pour que la traversée de plateforme reste possible.
    f.jumpAxisY = f._downTimer > 0 ? 1 : inp.axisY;
  }
}
function bufferedInp(f, action, inp) {
  const b = f.inputBuffer[action];
  return { axisX: b.axisX, axisY: b.axisY, held: inp.held, pressed: {} };
}
function startGrab(f, inp) {
  if (!f.onGround) return false;
  if (Math.abs(inp.axisX) > 0.4) f.facing = Math.sign(inp.axisX);
  f.nextComboStep = 0; f.comboWindow = 0; f.comboQueued = false;
  f.attack = { kind: 'grab', def: GRAB, key: 'grab', t: 0, hitDone: false, grabbedFoe: null, holdT: 0 };
  f.state = 'grab'; f.stateTime = 0; f.attackAnim = 'grab';
  f.attackProgress = 0; f.attackPhase = 'startup'; f.charge = 0;
  f.cooldowns.attack = GRAB.startup + GRAB.active + GRAB.recovery;
  sound.play('swing');
  return true;
}
function startCommonAttack(f, inp) {
  f.comboQueued = false;
  let key = null, a = null, comboStep = -1;
  if (!f.onGround) key = inp.axisY < -0.5 ? 'airUp' : inp.axisY > 0.5 ? 'airDown' : 'air';
  else if (inp.axisY < -0.5) key = 'up';
  else if (inp.axisY > 0.5) key = 'down';
  else if (Math.abs(inp.axisX) > 0.4) { key = 'forward'; f.facing = Math.sign(inp.axisX); }
  if (key) {
    a = COMMON[key];
    f.nextComboStep = 0; f.comboWindow = 0;
  } else {
    // Jab neutre au sol : enchaîne le combo si on est dans la fenêtre.
    comboStep = f.comboWindow > 0 ? f.nextComboStep : 0;
    a = JABS[comboStep];
    f.nextComboStep = comboStep < 2 ? comboStep + 1 : 0;
    f.comboWindow = a.startup + a.active + a.recovery + 0.24;
  }
  f.attack = { kind: 'common', def: a, key: key || 'jab', comboStep, t: 0, hitDone: false, airborne: !f.onGround };
  f.state = 'attack'; f.stateTime = 0; f.attackAnim = a.anim;
  f.attackProgress = 0; f.attackPhase = 'startup'; f.charge = 0;
  f.cooldowns.attack = a.startup + a.active + a.recovery + (comboStep === 2 ? 0.12 : 0);
  if (a.lunge) f.vx = f.facing * Math.max(f.vx * f.facing, a.lunge);
  sound.play(a.damage >= 8 || comboStep === 2 ? 'swingHeavy' : 'swing');
  return true;
}
function specialDirection(f, inp) {
  if (inp.axisY < -0.5) return 'up';
  if (inp.axisY > 0.5) return 'down';
  if (Math.abs(inp.axisX) > 0.4) { f.facing = Math.sign(inp.axisX); return 'forward'; }
  return 'neutral';
}
const ELEMENT_SOUND = { feu: 'explosion', eau: 'splash', terre: 'rock', air: 'wind', foudre: 'zap', glace: 'freeze' };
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
  f.attack = { kind: 'special', def, dirKey, t: 0, spawned: false, hitDone: false, airborne: !f.onGround };
  f.state = 'special'; f.stateTime = 0;
  f.attackAnim = dirKey === 'up' ? 'up' : dirKey === 'down' ? 'down' : 'forward';
  f.attackProgress = 0; f.attackPhase = 'startup'; f.charge = 0;
  // Startup long : on entend la charge ; sinon le geste part tout de suite.
  sound.play((def.startup ?? 0.1) >= 0.17 ? 'charge' : 'swingHeavy');
  return true;
}
function spawnSpecial(f, def, dirKey) {
  sound.play(ELEMENT_SOUND[f.element] || 'projectile');
  const foe = game.fighters[1 - f.playerIndex];
  const base = { owner: f.playerIndex, element: f.element, color: f.color, color2: f.color2, glow: f.glow, def, hitDone: false, age: 0, damageMul: 1, damageBonus: 0 };
  switch (def.kind) {
    case 'projectile':
      // Naissance rapprochée (18 px) + collision balayée : un spécial à bout
      // portant ne naît plus derrière la cible sans effet.
      game.projectiles.push({ ...base, x: f.x + f.facing * 18, y: f.y - 58,
        vx: Math.cos((def.launchAngle || 0) * Math.PI / 180) * def.speed * f.facing,
        vy: -Math.sin((def.launchAngle || 0) * Math.PI / 180) * def.speed,
        gravity: def.gravity || 0, radius: def.radius || 15, life: def.life || 1 });
      break;
    case 'wave':
      game.effects.push({ ...base, type: dirKey === 'neutral' && f.element === 'eau' ? 'beam' : 'wave',
        x: f.x + f.facing * 16, y: f.y, vx: (def.speed || 400) * f.facing, facing: f.facing,
        w: def.width || 80, h: def.height || 70, life: def.life || def.duration || 0.8, tick: 0 });
      break;
    case 'dash':
      f.vx = f.facing * def.speed; if (!f.onGround) f.vy = Math.min(f.vy, 40);
      if (def.invuln) f.invuln = Math.max(f.invuln, def.invuln);
      f.attack.dashHit = true;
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
      f.x += dx / len * def.distance; f.y += dy / len * def.distance;
      f.vx = dx / len * 160; f.vy = dy / len * 160;
      if (def.invuln) f.invuln = Math.max(f.invuln, def.invuln);
      particles.burst(f.x, f.y - 46, f.color, 18, 300);
      break;
    }
    case 'pillar': {
      const px = f.x + f.facing * (def.offsetX || 0);
      game.effects.push({ ...base, type: 'pillar', x: px, y: f.y, w: def.width || 54,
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
  announce(def.name.toUpperCase(), 800);
  sound.play('ult'); game.shake = Math.max(game.shake, 7);
  particles.burst(f.x, f.y - 60, f.color, 42, 460);
  // Le startup retarde réellement le spawn ; un coup reçu pendant cette
  // fenêtre annule l'ultime (jauge perdue, contre-jeu possible).
  f._ultPending = { def, t: def.startup ?? 0 };
  updateHud();
}
function spawnUlt(f, def) {
  const base = { owner: f.playerIndex, element: f.element, color: f.color, color2: f.color2, glow: f.glow, def, age: 0, hitDone: false, damageMul: 1, damageBonus: 0, ult: true };
  const foe = game.fighters[1 - f.playerIndex];
  switch (def.pattern) {
    case 'meteors': case 'boulders':
      game.effects.push({ ...base, type: 'spawner', life: def.duration, count: def.count, spawned: 0, interval: def.duration / def.count, tick: 0 });
      break;
    case 'tsunami':
      game.effects.push({ ...base, type: 'wave', x: f.x + f.facing * 60, y: f.y, vx: def.speed * f.facing,
        facing: f.facing, w: def.width, h: def.height, life: def.life, tick: 0, ult: true });
      break;
    case 'cyclone': case 'blizzard':
      game.effects.push({ ...base, type: def.pattern === 'cyclone' ? 'tornado' : 'blizzard',
        x: def.pattern === 'cyclone' ? 0 : f.x, y: -80, radius: def.radius, h: def.height,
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
function allPlatforms() {
  const walls = game.effects.filter(e => e.iceWall && e.life > 0)
    .map(e => ({ x: e.x - e.w / 2, y: e.y - e.h, w: e.w, iceWall: true }));
  return walls.length ? [...PLATFORMS, ...walls] : PLATFORMS;
}
function platformUnder(f, prevY) {
  for (const p of allPlatforms()) {
    if (f.x < p.x - 8 || f.x > p.x + p.w + 8) continue;
    if (prevY <= p.y + 1 && f.y >= p.y) {
      if (!p.main && f.dropThrough > 0) continue;
      return p;
    }
  }
  return null;
}
function groundAt(x, y) {
  let best = null;
  for (const p of allPlatforms()) {
    if (x >= p.x && x <= p.x + p.w && p.y >= y - 4 && (best === null || p.y < best)) best = p.y;
  }
  return best;
}
function updateFighter(f, inp, dt) {
  const el = ELEMENTS[f.element];
  const foe = game.fighters[1 - f.playerIndex];
  f._diAxis = inp.axisX;
  f.stateTime += dt;
  for (const k of ['hitstun', 'stun', 'frozen', 'freezeImmune', 'slow', 'burn', 'invuln', 'shieldStun', 'dodgeCooldown', 'coyote', 'jumpBuffer', 'dropThrough', 'ulting', 'diTime']) {
    if (f[k] > 0) f[k] = Math.max(0, f[k] - dt);
  }
  if (f.ulting <= 0 && !f._ultPending) flushUltJournal(f);
  f.cooldowns.attack = Math.max(0, f.cooldowns.attack - dt);
  f.cooldowns.special = Math.max(0, f.cooldowns.special - dt);
  if (f.burn > 0) { f.percent += f.burnDps * dt; if (Math.random() < 0.35) particles.spawn(f.x, f.y - 60, { count: 1, color: '#fb923c', speed: 60, life: 0.4, size: 5 }); }
  if (f.shieldRegenDelay > 0) f.shieldRegenDelay -= dt;
  else if (!f.shielding) f.shieldHp = Math.min(60, f.shieldHp + 14 * dt);
  if (f.dead) {
    f.respawn -= dt;
    if (f.respawn <= 0 && f.stocks > 0) {
      f.dead = false; f.x = 0; f.y = -340; f.vx = 0; f.vy = 0; f.percent = 0;
      f.burn = 0; f.burnDps = 0; f.slow = 0; f.slowFactor = 1; f.frozen = 0; f.freezeImmune = 0;
      f.stun = 0; f.hitstun = 0; f.shieldStun = 0; f.shielding = false; f.dodgeTime = 0;
      f.ulting = 0; f.cooldowns = { attack: 0, special: 0 }; f.landing = 0; f.landingTime = 0;
      f.landingLag = 0; f.landingLagTotal = 0; f.skidTime = 0; f.dashTime = 0; f.dashDir = 0;
      f.jumpHold = false; f.jumpHeldTime = 0; f.fastFalling = false;
      f.jumpsLeft = 1; f.airDodgeLeft = 1; f.recoveryLeft = 1; f.dropThrough = 0;
      f.attack = null; f.attackAnim = null; f.attackProgress = 0; f.attackPhase = null; f.charge = 0;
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
      f.state = 'grabbed'; f.shielding = false;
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

  // Attaque en cours
  if (f.attack) {
    const at = f.attack; at.t += dt;
    const def = at.def;
    const startup = def.startup ?? 0.1, active = def.active ?? def.duration ?? 0.12;
    const total = at.totalOverride ?? (startup + active + (def.recovery ?? 0.25));
    f.attackProgress = clamp(at.t / total, 0, 1);
    f.attackPhase = at.t < startup ? 'startup' : at.t <= startup + active ? 'active' : 'recovery';
    f.charge = at.kind === 'special' && at.t < startup ? clamp(at.t / startup, 0, 1) : 0;
    // Le lunge est tenu pendant startup+active : le pas en avant ne s'écrase pas.
    // Sur le jab, frein de contact : on reste face à l'adversaire au lieu de
    // le traverser entre deux coups du combo.
    if (def.lunge && at.t <= startup + active) {
      let lungeSpeed = def.lunge * (at.t < startup ? 0.75 : 1);
      if (at.key === 'jab') {
        const gap = (foe.x - f.x) * f.facing;
        if (gap > -12 && gap < 58) lungeSpeed = Math.min(lungeSpeed, Math.max(0, (gap - 36) * 9));
      }
      f.vx = f.facing * Math.max(f.vx * f.facing, lungeSpeed);
      if (at.key === 'jab' && lungeSpeed < def.lunge * 0.5) f.vx = f.facing * lungeSpeed;
    }
    if (at.kind === 'special' && !at.spawned && at.t >= startup) { at.spawned = true; spawnSpecial(f, def, at.dirKey); }
    const inActive = at.t >= startup && at.t <= startup + active;
    // Attrapage : saisie (traverse le bouclier), maintien bref, projection.
    if (at.kind === 'grab') {
      f.hitbox = inActive && !at.grabbedFoe
        ? { x: f.facing > 0 ? f.x + 14 : f.x - 14 - GRAB.range, y: f.y - 88, w: GRAB.range, h: 56 }
        : null;
      if (inActive && !at.grabbedFoe && !foe.dead && foe.invuln <= 0
          && !(foe.dodgeTime > 0.067 && foe.dodgeTime < 0.25)
          && overlap(f.hitbox, hurtbox(foe))) {
        at.grabbedFoe = foe; at.holdT = 0.18; at.hitDone = true;
        foe.grabbedBy = f.playerIndex;
        foe.shielding = false; foe.attack = null; foe.attackAnim = null;
        foe.state = 'grabbed'; foe.stateTime = 0;
        foe.x = f.x + f.facing * 38; foe.y = f.y; foe.vx = 0; foe.vy = 0;
        sound.play('hit');
        particles.burst(foe.x, foe.y - 52, f.color, 10, 240);
      } else if (at.grabbedFoe) {
        at.holdT -= dt;
        foe.x = f.x + f.facing * 38; foe.y = f.y; foe.vx = 0; foe.vy = 0;
        if (at.holdT <= 0) {
          const victim = at.grabbedFoe;
          at.grabbedFoe = null; victim.grabbedBy = null;
          f.state = 'throw'; f.attackAnim = 'throw'; f.stateTime = 0;
          at.totalOverride = at.t + 0.3;
          applyHit(f, victim, { damage: GRAB.damage, knockback: GRAB.knockback,
            angle: GRAB.angle, dir: f.facing, move: 'Projection' });
        }
      }
    }
    if (inActive && !at.hitDone && at.kind !== 'grab') {
      let box = null;
      if (at.kind === 'common') {
        const [bx, by, bw, bh] = def.box;
        box = { x: f.facing > 0 ? f.x + bx : f.x - bx - bw, y: f.y + by, w: bw, h: bh };
      } else if (at.dashHit) {
        box = { x: f.x - 30, y: f.y - 92, w: 60, h: 92 };
      }
      f.hitbox = box;
      // Mur de glace destructible en 2 coups.
      if (box && !at.wallHitDone) {
        const wall = game.effects.find(e => e.iceWall && e.life > 0
          && overlap(box, { x: e.x - e.w / 2, y: e.y - e.h, w: e.w, h: e.h }));
        if (wall) {
          at.wallHitDone = true;
          wall.hp -= 1;
          particles.burst(wall.x, wall.y - wall.h / 2, '#bae6fd', 14, 300);
          sound.play('hit');
          if (wall.hp <= 0) wall.life = 0;
        }
      }
      if (box && overlap(box, hurtbox(foe))) {
        if (applyHit(f, foe, { damage: def.damage, knockback: def.knockback, angle: def.angle, dir: f.facing, burn: def.burn, slow: def.slow, stun: def.stun,
            move: at.kind === 'special' ? def.name : (at.key === 'jab' ? `Jab ${at.comboStep + 1}` : at.key),
            elemental: at.kind === 'special', moveKind: def.kind })) {
          at.hitDone = true;
          // pierce: false (Glissade gelée) : le dash s'arrête sur l'impact.
          // pierce: true (Feu, Foudre) : il traverse.
          if (at.dashHit && def.pierce === false) f.vx *= 0.2;
        }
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
    if (at.t >= total) {
      if (at.grabbedFoe) { at.grabbedFoe.grabbedBy = null; at.grabbedFoe = null; }
      f.attack = null; f.attackAnim = null; f.hitbox = null;
      f.attackProgress = 0; f.attackPhase = null; f.charge = 0;
    }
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
  const canAct = !busy && !f.attack && f.dodgeTime === 0 && f.landingLag <= 0;
  if (canAct && f._faceIntent) { f.facing = f._faceIntent; f._faceIntent = 0; }
  f.shielding = false;
  if (canAct) {
    // Action bufferisée la plus récente d'abord ; si son cooldown court encore,
    // elle reste en buffer jusqu'à expiration (0,12 s) au lieu d'être perdue.
    const queued = ['attack', 'special', 'dodge', 'grab']
      .filter(a => f.inputBuffer[a])
      .sort((a, b) => f.inputBuffer[b].seq - f.inputBuffer[a].seq);
    let acted = false;
    if (inp.pressed.ult) { startUlt(f); acted = true; }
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
        f.state = 'dodge'; f.stateTime = 0; sound.play('dodge');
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
    if (f.onGround || f.coyote > 0) {
      const standing = allPlatforms().find(p => Math.abs(f.y - p.y) < 2 && f.x >= p.x - 8 && f.x <= p.x + p.w + 8);
      if (f.jumpAxisY > 0.6 && standing && !standing.main && f.onGround) { f.dropThrough = 0.22; f.onGround = false; f.y += 4; }
      else {
        // Hauteur variable : tenu = full hop historique, relâché tôt =
        // short hop par coupure de vy (voir plus bas). Coyote/buffer inchangés.
        f.vy = -el.physics.jumpVel; f.onGround = false; f.coyote = 0;
        f.jumpHold = true; f.jumpHeldTime = 0; f.fastFalling = false; f.dashTime = 0;
        sound.play('jump');
      }
      f.jumpBuffer = 0;
    } else if (f.jumpsLeft > 0) {
      // Double saut à hauteur fixe : fiabilité de récupération prioritaire.
      f.vy = -el.physics.doubleJumpVel; f.jumpsLeft--; f.jumpBuffer = 0;
      f.jumpHold = false; f.fastFalling = false;
      sound.play('jump');
      particles.burst(f.x, f.y, f.color, 10, 180);
    }
  }

  // Mouvement horizontal : courbes différenciées sol/air et par phase.
  // Cible proportionnelle à l'axe (stick analogique = marche/course),
  // plafond historique inchangé, momentum supérieur au plafond préservé.
  const maxSpeed = (f.onGround ? el.physics.runSpeed : el.physics.airSpeed) * slowMul;
  const cap = maxSpeed * MOVE.topMul;
  // Dash initial : appui directionnel franc depuis quasi-arrêt au sol.
  // Clavier (axe ±1) et stick flick (≥0,7) le déclenchent ; déjà lancé
  // dans le sens = course, lancé à contre-sens = skid, jamais de dash.
  // Une action (attaque/grab/esquive/bouclier) le coupe : combo et
  // attrapage gardent leurs lunges/portées historiques.
  if (!busy && f.frozen <= 0 && !f.attack && !f.shielding && f.dodgeTime === 0
      && f.landingLag <= 0 && f.onGround && Math.abs(inp.axisX) >= 0.7
      && (inp.pressed.left || inp.pressed.right)) {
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
  if (!busy && f.frozen <= 0 && !f.shielding && f.dodgeTime === 0 && f.landingLag <= 0) {
    if (Math.abs(inp.axisX) > 0.12) {
      const dir = Math.sign(inp.axisX);
      const turning = Math.sign(f.vx) === -dir && Math.abs(f.vx) > 40;
      // Skid : retournement à vitesse au sol, poussière + fenêtre signalée
      // au rendu (f.skidTime), freinage/relance au taux de retournement.
      if (turning && f.onGround && !f.attack && Math.abs(f.vx) > MOVE.skidSpeed) {
        if (f.skidTime <= 0) {
          particles.spawn(f.x + dir * 12, f.y - 3, {
            count: 6, color: '#a8b6cc', shape: 'smoke',
            angle: dir > 0 ? -0.3 : Math.PI + 0.3, spread: 0.55,
            speed: 150, life: 0.4, size: 5, gravity: -50, drag: 2.4,
          });
        }
        f.skidTime = MOVE.skidTime; f.dashTime = 0;
      }
      let target = inp.axisX * cap;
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
        const accel = f.onGround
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
  } else if (f.onGround) {
    // Bouclier poussé, stun, gel : friction au sol, sinon le combattant
    // glisse indéfiniment à vitesse constante.
    f.vx -= clamp(f.vx, -2200 * dt, 2200 * dt);
  }

  // Gravité et intégration (sous-pas anti-tunneling)
  const prevY = f.y, wasGround = f.onGround;
  if (!f.onGround) {
    // Short hop : relâcher le saut tôt coupe vy une seule fois ; tenu
    // jusqu'à la fenêtre, le full hop historique est garanti.
    if (f.jumpHold) {
      f.jumpHeldTime += dt;
      if (f.vy >= 0 || f.jumpHeldTime >= MOVE.jumpHoldWindow) f.jumpHold = false;
      else if (!inp.held.jump && f.jumpHeldTime >= MOVE.jumpCutMinTime) {
        f.vy *= MOVE.jumpCutMul;
        f.jumpHold = false;
      }
    }
    // Chute rapide réactive : seuil abaissé, déclenchable dès le sommet
    // (vy > -40), coup de pouce vertical immédiat, état tenu jusqu'au sol.
    if (!f.fastFalling && inp.axisY > MOVE.fastFallAxis && f.vy > -40 && f.hitstun <= 0) {
      f.fastFalling = true;
      f.vy = Math.max(f.vy, MOVE.fastFallKick);
    }
    const fastFall = f.fastFalling && f.hitstun <= 0;
    f.vy += GRAVITY * el.physics.gravityScale * dt * (fastFall ? MOVE.fastFallGravityMul : 1);
    f.vy = Math.min(f.vy, MAX_FALL * (fastFall ? MOVE.fastFallCapMul : 1));
  } else {
    f.jumpHold = false; f.fastFalling = false;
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
    f.jumpHold = false; f.fastFalling = false; f.dashTime = 0;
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
    if (landedSpeed > 520) sound.play('land');
  }
  if (f.onGround) {
    const supported = allPlatforms().some(p => Math.abs(f.y - p.y) < 2 && f.x >= p.x - 8 && f.x <= p.x + p.w + 8 && !(f.dropThrough > 0 && !p.main));
    if (!supported) { f.onGround = false; f.coyote = 0.1; }
    else { f.jumpsLeft = 1; f.airDodgeLeft = 1; f.recoveryLeft = 1; if (f.hitstun > 0 && Math.abs(f.vx) < 240) f.hitstun = 0; }
  }
  if (wasGround && !f.onGround && f.vy >= 0) f.coyote = Math.max(f.coyote, 0.1);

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
    sound.play('ko'); game.shake = 16; game.slowmo = 0.35;
    input.rumble(0, 260, 0.8, 0.5); input.rumble(1, 260, 0.8, 0.5);
    announce('K.O. !', 800);
    f.dead = true; f.respawn = 1.1; f.attack = null; f.ulting = 0; f._ultPending = null; f.shielding = false;
    f.attackProgress = 0; f.attackPhase = null; f.charge = 0;
    f.inputBuffer = {}; f.nextComboStep = 0; f.comboWindow = 0; f.comboQueued = false;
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
    f.burn = 0; f.slow = 0; f.attack = null; f.inputBuffer = {};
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
  if (ent.type === 'wave' || ent.type === 'beam') {
    return { x: ent.facing > 0 ? ent.x : ent.x - ent.w, y: ent.y - ent.h, w: ent.w, h: ent.h };
  }
  if (ent.type === 'pillar') return { x: ent.x - ent.w / 2, y: ent.y - ent.h, w: ent.w, h: ent.h };
  // Piège au sol : boîte d'interaction haute (la boule de feu vole à -58 px,
  // elle doit pouvoir fondre le sol gelé en passant au-dessus).
  if (ent.type === 'trap') return { x: ent.x - ent.w / 2, y: ent.y - 72, w: ent.w, h: 72 };
  const r = ent.radius || 80, h = ent.h ?? r * 2;
  return { x: ent.x - r, y: ent.y - h / 2, w: r * 2, h };
}
const entDamage = (ent, base) => (base ?? 0) * (ent.damageMul ?? 1) + (ent.damageBonus ?? 0);

function applyInteractionFx(fx, att, def, attIsProj, defIsProj) {
  showInteractionMsg(fx.message);
  const cx = (att.x + def.x) / 2, cy = (att.y + def.y) / 2 - 30;
  particles.burst(cx, cy, '#e2e8f0', 22, 340);
  sound.play('heavy');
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
        applyHit(src, f, { damage: fx.damageBonus || 3, knockback: 180, angle: 55,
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
    if (!p.hitDone && p.life > 0 && overlap(swept, hurtbox(foe))) {
      if (applyHit(owner, foe, { damage: entDamage(p, p.def.damage), knockback: p.def.knockback, angle: p.def.angle,
        dir: Math.sign(p.vx) || owner.facing, burn: p.def.burn, slow: p.def.slow, stun: p.def.stun,
        move: p.def.name || 'projectile', ult: !!p.ult, elemental: true, moveKind: 'projectile' })) {
        p.hitDone = true; p.life = 0;
      }
    }
    if (p.y > 30 && Math.abs(p.x) <= 420) p.life = 0;
  }
  game.projectiles = game.projectiles.filter(p => p.life > 0 && Math.abs(p.x) < 1000 && p.y < 700);

  for (const e of game.effects) {
    e.age += dt; e.life -= dt;
    if (e.inert) continue; // vapeur, mur de glace : visuel/plateforme seulement
    const foe = game.fighters[1 - e.owner], owner = game.fighters[e.owner];
    const def = e.def || {};
    // Zone d'eau électrifiée (conduction) : 4 % + étourdissement 0,25 s à
    // qui y entre, y compris l'émetteur de l'eau. Une fois par combattant.
    if (e.electrified > 0) {
      e.electrified -= dt;
      for (const f of game.fighters) {
        if (e._zapped?.has(f.playerIndex)) continue;
        if (overlap(entityBox(e, false), hurtbox(f))) {
          e._zapped.add(f.playerIndex);
          applyHit(owner, f, { damage: 4, knockback: 160, angle: 60, stun: 0.25,
            dir: f.x >= e.x ? 1 : -1, move: 'Conduction' });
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
          gravity: 500, radius: def.radius || 44, life: 2.2, hitDone: false, age: 0, damageMul: 1, damageBonus: 0, ult: true });
      }
    } else if (e.type === 'strikes') {
      e.tick -= dt;
      if (e.tick <= 0 && e.spawned < e.count) {
        e.tick = e.interval; e.spawned++;
        game.effects.push({ owner: e.owner, element: e.element, color: e.color, color2: e.color2, glow: e.glow,
          def, type: 'pillar', x: foe.x + (Math.random() - 0.5) * 90, y: groundAt(foe.x, foe.y) ?? foe.y,
          w: def.radius * 1.4, h: 420, life: 0.22, hitOnce: true, age: 0, hitDone: false,
          damage: def.damage, knockback: def.knockback, angle: def.angle, damageMul: 1, damageBonus: 0, ult: true });
        sound.play('zap');
      }
    } else if (e.type === 'wave' || e.type === 'beam') {
      e.x += (e.vx || 0) * dt;
      e.tick -= dt;
      const box = { x: e.facing > 0 ? e.x : e.x - e.w, y: e.y - e.h, w: e.w, h: e.h };
      if (overlap(box, hurtbox(foe))) {
        if (e.ult || def.carry) {
          if (!e.hitDone && applyHit(owner, foe, { damage: entDamage(e, def.damage), knockback: def.knockback, angle: def.angle, dir: e.facing, move: def.name || 'vague', ult: !!e.ult, elemental: true, moveKind: 'wave' })) e.hitDone = true;
          // Pas de poussée si le coup a été esquivé ou si la cible est
          // invulnérable/morte : la vague ne doit pas emporter un fantôme.
          if (e.hitDone && !foe.dead) foe.vx += e.facing * (def.pushForce || 300) * dt * 3;
        } else if (e.tick <= 0) {
          e.tick = def.tickInterval || 0.14;
          if (applyHit(owner, foe, { damage: entDamage(e, def.damage), knockback: 60, angle: 12, dir: e.facing, pushOnly: true, move: def.name || 'jet', elemental: true, moveKind: 'wave' })) {
            foe.vx += e.facing * (def.pushForce || 400) * 0.22;
            if (Math.abs(foe.x) > 560) foe.vx = clamp(foe.vx, -420, 420);
          }
        }
      }
    } else if (e.ultZone) {
      e.tick -= dt;
      const dx = foe.x - e.x, dy = (foe.y - 46) - e.y;
      if (Math.hypot(dx, dy) < e.radius + 60) {
        // pullForce: 0 (Blizzard) = aucune aspiration, ni horizontale ni verticale.
        const pull = def.pullForce ?? 500;
        if (pull > 0) { foe.vx += -Math.sign(dx) * pull * dt; foe.vy -= 260 * dt; }
        if (e.tick <= 0) {
          e.tick = def.tickInterval || 0.28;
          applyHit(owner, foe, { damage: entDamage(e, def.damage), knockback: 90, angle: 70, dir: Math.sign(dx) || 1,
            slow: def.slow, freeze: e.life < 0.4 ? def.freeze : null, move: def.name || 'ultime', ult: true, elemental: true, moveKind: 'zone' });
        }
      }
      if (e.life <= 0 && def.finalEject && Math.hypot(dx, dy) < e.radius + 90) {
        applyHit(owner, foe, { damage: 6, knockback: def.knockback, angle: def.angle, dir: Math.sign(dx) || owner.facing, move: def.name || 'ultime', ult: true, elemental: true, moveKind: 'zone' });
      }
    } else if (e.trap) {
      if (Math.abs(foe.x - e.x) < e.w / 2 && Math.abs(foe.y - e.y) < 10 && foe.onGround) {
        foe.slow = Math.max(foe.slow, 0.25); foe.slowFactor = def.slow?.factor ?? 0.75;
        // Sol gelé : les 4 % des données sont des dégâts directs, une fois,
        // au premier contact au sol (la traînée de Glissade n'en inflige pas).
        if (!e.hitDone && !e.noDamage && (def.damage ?? 0) > 0) {
          if (applyHit(owner, foe, { damage: entDamage(e, def.damage), knockback: def.knockback,
            angle: def.angle, dir: foe.x >= e.x ? 1 : -1, slow: def.slow, move: def.name || 'piège', elemental: true, moveKind: 'trap' })) e.hitDone = true;
        }
      }
    } else if (e.hitOnce) {
      let box;
      if (e.type === 'pillar') {
        // riseTime : la hitbox grandit pendant la montée du pilier.
        const grown = e.riseTime > 0 ? Math.min(1, e.age / e.riseTime) : 1;
        box = { x: e.x - e.w / 2, y: e.y - e.h * grown, w: e.w, h: e.h * grown };
      } else {
        // Zone : largeur 2×radius, hauteur déclarée (Séisme 260×40, pas 260×260).
        // bothSides: false = seulement devant ; absent/true = centrée.
        const h = e.h ?? e.radius * 2;
        const x0 = def.bothSides === false && e.facing < 0 ? e.x - e.radius * 2
          : def.bothSides === false ? e.x : e.x - e.radius;
        box = { x: x0, y: e.y - h / 2, w: e.radius * 2, h };
      }
      if (!e.hitDone && overlap(box, hurtbox(foe))) {
        const dir = foe.x >= e.x ? 1 : -1;
        if (applyHit(owner, foe, { damage: entDamage(e, e.damage ?? def.damage), knockback: e.knockback ?? def.knockback,
          angle: e.angle ?? def.angle, dir, burn: e.burnOnHit || def.burn, slow: def.slow, stun: def.stun,
          move: def.name || e.type, ult: !!e.ult, elemental: true, moveKind: entityMoveKind(e, false) })) e.hitDone = true;
      }
      if (def.pullForce && Math.abs(foe.x - e.x) < e.radius + 70) foe.vx += -Math.sign(foe.x - e.x) * def.pullForce * dt;
      // Bourrasque Air : repoussée continue vers l'extérieur de la zone.
      if (def.pushForce && !foe.dead && foe.invuln <= 0 && overlap(box, hurtbox(foe))) {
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
function drawFight() {
  baseTransform();
  ctx.fillStyle = '#070b16'; ctx.fillRect(0, 0, W, H);
  const dispFighters = game.fighters.map(displayEntity);
  const alive = dispFighters.filter(f => !f.dead);
  let tx = 0, ty = -90, ts = 0.92;
  if (alive.length === 2) {
    tx = clamp((alive[0].x + alive[1].x) / 2, -330, 330);
    ty = clamp((alive[0].y + alive[1].y) / 2 - 60, -330, 60);
    const dist = Math.hypot(alive[0].x - alive[1].x, alive[0].y - alive[1].y);
    ts = clamp(980 / (dist + 620), 0.52, 1.02);
  } else if (alive.length === 1) { tx = clamp(alive[0].x, -330, 330); ty = clamp(alive[0].y - 80, -330, 60); ts = 0.85; }
  const camK = 1 - Math.exp(-frameDt * 5);   // ≈ 0,08 à 60 fps, stable à 120/144 Hz
  const zoomK = 1 - Math.exp(-frameDt * 3.7); // ≈ 0,06 à 60 fps
  game.cam.x += (tx - game.cam.x) * camK;
  game.cam.y += (ty - game.cam.y) * camK;
  game.cam.scale += (ts - game.cam.scale) * zoomK;
  const shakeX = game.shake > 0 ? (Math.random() - 0.5) * game.shake : 0;
  const shakeY = game.shake > 0 ? (Math.random() - 0.5) * game.shake : 0;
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
    // Indicateur hors champ
    const sx = (f.x - game.cam.x) * game.cam.scale + W / 2;
    const sy = (f.y - game.cam.y) * game.cam.scale + H / 2;
    if (sx < 30 || sx > W - 30 || sy < 30 || sy > H - 30) {
      ctx.save(); baseTransform();
      const ix = clamp(sx, 36, W - 36), iy = clamp(sy, 36, H - 36);
      ctx.fillStyle = f.color; ctx.beginPath(); ctx.arc(ix, iy, 17, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0b1120'; ctx.font = '900 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('J' + (f.playerIndex + 1), ix, iy);
      ctx.restore();
    }
  }
  particles.draw(ctx);
  if (game.mode === 'training' && game.training.showHitboxes) {
    drawTrainingOverlay(ctx, dispFighters.filter(f => !f.dead));
  }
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
  const rawDt = (now - last) / 1000;
  last = now;
  // Écart > 0,25 s (onglet caché, reprise) : accumulateur remis à zéro,
  // aucun rattrapage en rafale. Sinon delta clampé, max 5 pas plus bas.
  let dt;
  if (!(rawDt >= 0) || rawDt > 0.25) { acc = 0; renderAlpha = 1; dt = 0; }
  else dt = Math.min(rawDt, 0.1);
  frameDt = dt > 0 ? dt : STEP;
  game.time += dt;
  game.shake = Math.max(0, game.shake - dt * 42);
  input.update();
  if (input.players.some(p => Object.values(p.pressed).some(Boolean))) perf.inputStamp(now);

  if (game.screen === 'join') {
    const done = input.pollJoin();
    refreshJoin();
    if (done) { sound.play('confirm'); openSelect(); }
    drawBackdrop(); particles.update(dt);
    return;
  }
  if (game.screen === 'select') {
    for (let p = 0; p < 2; p++) {
      if (game.locked[p]) continue;
      const inp = input.players[p];
      if (inp.pressed.left) { game.cursors[p] = (game.cursors[p] + 5) % 6; sound.play('select'); }
      if (inp.pressed.right) { game.cursors[p] = (game.cursors[p] + 1) % 6; sound.play('select'); }
      if (inp.pressed.up) { game.cursors[p] = (game.cursors[p] + 3) % 6; sound.play('select'); }
      if (inp.pressed.down) { game.cursors[p] = (game.cursors[p] + 3) % 6; sound.play('select'); }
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
    renderAlpha = 1; drawFight(); return; // retour immédiat : le même appui ne re-pause pas
  }
  if (game.screen === 'gamepads') { pollGamepadRemap(now); drawBackdrop(); particles.update(dt); return; }
  if (game.screen !== 'fight') { drawBackdrop(); particles.update(dt); return; }

  // Pause
  if (input.players.some(p => p.pressed.pause)) { show('pause'); sound.stopMusic(); return; }
  if (game.countdown > 0) {
    const before = Math.ceil(game.countdown);
    game.countdown -= dt;
    const after = Math.ceil(game.countdown);
    if (after !== before && after > 0) announce(String(after), 620);
    if (game.countdown <= 0) announce('GO !', 620);
    renderAlpha = 1; drawFight(); particles.update(dt);
    return;
  }
  if (game.hitstop > 0) {
    game.hitstop--;
    // Les pressions pendant le gel d'impact entrent dans le buffer.
    game.fighters.forEach((f, i) => { if (!f.dead) captureBuffers(f, input.players[i]); });
    renderAlpha = 1; drawFight(); return;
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
    updateFighter(game.fighters[0], inputs[0], STEP);
    if (game.screen === 'fight') updateFighter(game.fighters[1], inputs[1], STEP);
    if (game.screen === 'fight') { separateFighters(); updateEntities(STEP); }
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
  Object.assign(a, { x: -190, y: -2, vx: 0, vy: 0, percent: 0, dead: false, attack: null, hitstun: 0, grabbedBy: null });
  Object.assign(b, { x: 190, y: -2, vx: 0, vy: 0, percent: t.percent, dead: false, attack: null,
    hitstun: 0, burn: 0, slow: 0, frozen: 0, stun: 0, grabbedBy: null, shieldHp: 60 });
  a.facing = 1; b.facing = -1;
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
let remapListening = null; // { player, action, baseline:Set, keyEl }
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
function openTournamentSetup() {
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
    actions.appendChild(mkButton('Nouveau tournoi', openTournamentSetup, 'primary'));
  }
  actions.appendChild(mkButton('Abandonner le tournoi', () => {
    game.tournament = null; game.mode = 'match'; game.names = ['Joueur 1', 'Joueur 2'];
    show('menu');
  }));
  scr.appendChild(actions);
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
  for (const [label, fn] of extra) nav.appendChild(mkButton(label, () => { sound.play('confirm'); fn(); }));
}
screens.controls.appendChild(mkEl('p', 'hint',
  'Attrapage anti-bouclier : E (J1), pavé num. 5 (J2), LB/L1 (manette). '
  + 'F9 : overlay performance. Remappage manettes et zones mortes dans le menu « Manettes ».'));
// Contrôles du mannequin dans la pause (visibles en entraînement seulement).
const trainingPause = mkEl('div', 'settings-list');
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
const bracketBtn = mkButton('Tableau du tournoi', advanceTournament, 'primary');
bracketBtn.classList.add('hidden');
screens.result.querySelector('nav').appendChild(bracketBtn);

$('btn-play').addEventListener('click', () => {
  unlockAudio(); sound.play('confirm');
  game.mode = 'match'; game.tournament = null; game.names = ['Joueur 1', 'Joueur 2'];
  input.resetJoin(); show('join'); refreshJoin();
});
$('btn-controls').addEventListener('click', () => show('controls'));
$('btn-controls-back').addEventListener('click', () => show('menu'));
$('btn-fullscreen').addEventListener('click', () => document.documentElement.requestFullscreen?.());
$('btn-join-keyboard').addEventListener('click', () => { input.autoAssignKeyboard(); openSelect(); });
$('btn-join-back').addEventListener('click', () => show('menu'));
$('btn-resume').addEventListener('click', () => { show('fight'); sound.startMusic(); });
$('btn-restart').addEventListener('click', () => {
  if (game.mode === 'training') { resetTraining(); show('fight'); }
  else startMatch();
});
$('btn-pause-menu').addEventListener('click', () => {
  sound.stopMusic(); journal.cancelMatch();
  game.mode = 'match'; game.tournament = null; game.names = ['Joueur 1', 'Joueur 2'];
  show('menu');
});
$('btn-rematch').addEventListener('click', startMatch);
$('btn-change').addEventListener('click', openSelect);
$('btn-result-menu').addEventListener('click', () => {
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
  interpPos, displayEntity, getRenderAlpha: () => renderAlpha,
  getRenderScale: () => ({ x: renderScaleX, y: renderScaleY }),
  openTraining, startTraining, resetTraining, openSettings, openStats,
  openGamepads, openTournamentSetup, startTournament, advanceTournament,
  currentTournamentMatch, saveSettings,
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
