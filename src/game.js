// Stickman élémentaire — moteur principal.
// Assemble elements.js, input.js, render.js, audio.js. Simulation 60 Hz à pas fixe.
import { ELEMENTS, ELEMENT_ORDER } from './elements.js';
import { InputManager } from './input.js';
import { Particles, drawArena, drawStickman, drawProjectile, drawEffect } from './render.js';
import { SoundEngine } from './audio.js';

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

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);
const screens = {
  menu: $('screen-menu'), controls: $('screen-controls'), join: $('screen-join'),
  select: $('screen-select'), pause: $('screen-pause'), result: $('screen-result'),
};
const input = new InputManager();
const sound = new SoundEngine();
const particles = new Particles(700);

const game = {
  screen: 'menu', time: 0, shake: 0, hitstop: 0, slowmo: 0,
  cursors: [0, 3], locked: [false, false], choices: ['feu', 'glace'],
  fighters: [], projectiles: [], effects: [], timer: 300, countdown: 0,
  winner: null, stats: null, cam: { x: 0, y: -90, scale: 0.92 },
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
    percent: 0, stocks: 3, onGround: true, jumpsLeft: 1, airDodgeLeft: 1, recoveryLeft: 1,
    state: 'idle', stateTime: 0, attackAnim: null,
    hitstun: 0, stun: 0, frozen: 0, freezeImmune: 0, slow: 0, slowFactor: 1,
    burn: 0, burnDps: 0, invuln: 0, shieldHp: 60, shielding: false, shieldStun: 0, shieldRegenDelay: 0,
    dodgeTime: 0, dodgeCooldown: 0, attack: null, cooldowns: { attack: 0, special: 0 },
    ultGauge: 0, ulting: 0, coyote: 0, jumpBuffer: 0, dropThrough: 0, dead: false, respawn: 0,
    stats: { dealt: 0, taken: 0, kos: 0 },
  };
}
function startMatch() {
  game.fighters = [makeFighter(0, game.choices[0]), makeFighter(1, game.choices[1])];
  game.projectiles = []; game.effects = []; particles.clear();
  game.timer = 300; game.winner = null; game.countdown = 3.2; game.hitstop = 0; game.shake = 0;
  show('fight');
  sound.startMusic();
  updateHud();
}
function endMatch(winnerIndex, reason) {
  game.winner = winnerIndex;
  sound.stopMusic();
  const [a, b] = game.fighters;
  const w = game.fighters[winnerIndex];
  $('result-title').textContent = `Joueur ${winnerIndex + 1} gagne`;
  $('result-title').style.color = ELEMENTS[w.element].color;
  $('result-detail').innerHTML =
    `${ELEMENTS[a.element].name} contre ${ELEMENTS[b.element].name} — ${reason}<br>` +
    `J1 : ${a.stats.kos} éjection(s), ${Math.round(a.stats.dealt)} % infligés · ` +
    `J2 : ${b.stats.kos} éjection(s), ${Math.round(b.stats.dealt)} % infligés`;
  show('result');
}

// ---------- Combat ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const hurtbox = (f) => ({ x: f.x - 17, y: f.y - 92, w: 34, h: 92 });

function applyHit(attacker, target, hit) {
  // hit : {damage, knockback, angle, dir, burn, slow, stun, freeze, pushOnly}
  if (target.dead || target.invuln > 0) return false;
  if (target.dodgeTime > 0.067 && target.dodgeTime < 0.25) return false; // frames invulnérables
  const el = ELEMENTS[target.element];
  if (target.shielding && target.shieldHp > 0 && target.onGround) {
    target.shieldHp -= hit.damage * 1.15 + 2;
    target.shieldStun = 0.12 + hit.damage * 0.008;
    target.shieldRegenDelay = 1;
    target.vx += (hit.dir || attacker.facing) * (120 + hit.knockback * 0.25);
    sound.play('shield');
    particles.burst(target.x, target.y - 50, '#7dd3fc', 8, 220);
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
  target.onGround = false;
  target.state = 'hurt'; target.stateTime = 0;
  if (hit.burn) { target.burn = hit.burn.duration; target.burnDps = hit.burn.dps; }
  if (hit.slow) { target.slow = hit.slow.duration; target.slowFactor = hit.slow.factor; }
  if (hit.stun) target.stun = Math.max(target.stun, hit.stun);
  if (hit.freeze && target.freezeImmune <= 0 && target.percent >= 40) {
    target.frozen = Math.min(hit.freeze.duration, 0.9);
    target.freezeImmune = 3;
    sound.play('freeze');
  }
  game.hitstop = hit.damage >= 14 ? 7 : hit.damage >= 9 ? 5 : hit.damage >= 5 ? 3 : 2;
  game.shake = Math.min(4 + hit.damage * 0.55, 13);
  sound.play(hit.damage >= 11 ? 'heavy' : 'hit');
  input.rumble(target.playerIndex, 90 + hit.damage * 6, 0.55, 0.35);
  particles.burst(target.x, target.y - 52, ELEMENTS[attacker.element].color, 10 + hit.damage, 300);
  updateHud();
  return true;
}

const COMMON = {
  jab:     { damage: 4,  knockback: 210, angle: 30, startup: 0.07, active: 0.09, recovery: 0.16, box: [26, -78, 52, 40], anim: 'jab' },
  forward: { damage: 9,  knockback: 370, angle: 38, startup: 0.14, active: 0.11, recovery: 0.30, box: [24, -84, 66, 48], anim: 'forward' },
  up:      { damage: 8,  knockback: 350, angle: 78, startup: 0.11, active: 0.12, recovery: 0.28, box: [-30, -150, 60, 66], anim: 'up' },
  down:    { damage: 7,  knockback: 330, angle: 55, startup: 0.12, active: 0.11, recovery: 0.28, box: [18, -34, 62, 34], anim: 'down' },
  air:     { damage: 6,  knockback: 300, angle: 35, startup: 0.09, active: 0.12, recovery: 0.24, box: [22, -80, 58, 46], anim: 'forward' },
  airUp:   { damage: 7,  knockback: 330, angle: 80, startup: 0.10, active: 0.12, recovery: 0.26, box: [-28, -148, 56, 62], anim: 'up' },
  airDown: { damage: 9,  knockback: 390, angle: -62, startup: 0.13, active: 0.12, recovery: 0.34, box: [-24, -40, 56, 52], anim: 'down' },
};
function startCommonAttack(f, inp) {
  let key;
  if (!f.onGround) key = inp.axisY < -0.5 ? 'airUp' : inp.axisY > 0.5 ? 'airDown' : 'air';
  else if (inp.axisY < -0.5) key = 'up';
  else if (inp.axisY > 0.5) key = 'down';
  else if (Math.abs(inp.axisX) > 0.4) { key = 'forward'; f.facing = Math.sign(inp.axisX); }
  else key = 'jab';
  const a = COMMON[key];
  f.attack = { kind: 'common', def: a, t: 0, hitDone: false };
  f.state = 'attack'; f.stateTime = 0; f.attackAnim = a.anim;
  f.cooldowns.attack = a.startup + a.active + a.recovery;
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
  if (dirKey === 'up') {
    if (!f.onGround && f.recoveryLeft <= 0) return;
    f.recoveryLeft = 0;
  }
  if (def.groundOnly && !f.onGround) return;
  f.cooldowns.special = def.cooldown;
  f.attack = { kind: 'special', def, dirKey, t: 0, spawned: false, hitDone: false };
  f.state = 'special'; f.stateTime = 0;
  f.attackAnim = dirKey === 'up' ? 'up' : dirKey === 'down' ? 'down' : 'forward';
  sound.play(ELEMENT_SOUND[f.element] || 'projectile');
}
function spawnSpecial(f, def, dirKey) {
  const foe = game.fighters[1 - f.playerIndex];
  const base = { owner: f.playerIndex, element: f.element, color: f.color, color2: f.color2, glow: f.glow, def, hitDone: false, age: 0 };
  switch (def.kind) {
    case 'projectile':
      game.projectiles.push({ ...base, x: f.x + f.facing * 30, y: f.y - 58,
        vx: Math.cos((def.launchAngle || 0) * Math.PI / 180) * def.speed * f.facing,
        vy: -Math.sin((def.launchAngle || 0) * Math.PI / 180) * def.speed,
        gravity: def.gravity || 0, radius: def.radius || 15, life: def.life || 1 });
      break;
    case 'wave':
      game.effects.push({ ...base, type: dirKey === 'neutral' && f.element === 'eau' ? 'beam' : 'wave',
        x: f.x + f.facing * 40, y: f.y, vx: (def.speed || 400) * f.facing, facing: f.facing,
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
      game.effects.push({ ...base, type: 'explosion', x: f.x, y: f.y - 20, radius: def.radius || 50,
        life: 0.35, hitOnce: true, damage: def.damage, knockback: def.knockback, angle: def.angle });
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
        h: def.height || 150, life: def.duration || 0.5, hitOnce: true,
        damage: def.damage, knockback: def.knockback, angle: def.angle });
      if (def.recovery) { f.vy = -def.riseVel; f.vx = clamp(f.vx, -def.driftSpeed, def.driftSpeed); }
      break;
    }
    case 'trap':
      game.effects.push({ ...base, type: 'trap', x: f.x, y: f.y, w: def.width || 260, h: 26,
        life: def.trapDuration || 4, trap: true });
      break;
    case 'zone':
    default:
      game.effects.push({ ...base, type: f.element === 'air' && dirKey === 'down' ? 'tornado' : 'zone',
        x: f.x, y: f.y - (def.height ? def.height / 2 : 40), radius: def.radius || 110,
        h: def.height || 90, life: def.duration || 0.4, hitOnce: true,
        damage: def.damage, knockback: def.knockback, angle: def.angle, bothSides: def.bothSides });
      particles.burst(f.x, f.y - 30, f.color, 22, 340);
      break;
  }
  void foe;
}
function startUlt(f) {
  if (f.ultGauge < ULT_MAX || f.ulting > 0) return;
  const def = ELEMENTS[f.element].ult;
  f.ultGauge = 0; f.ulting = def.duration + def.startup;
  f.state = 'ult'; f.stateTime = 0;
  announce(def.name.toUpperCase(), 800);
  sound.play('ult'); game.shake = Math.max(game.shake, 7);
  particles.burst(f.x, f.y - 60, f.color, 42, 460);
  const base = { owner: f.playerIndex, element: f.element, color: f.color, color2: f.color2, glow: f.glow, def, age: 0, hitDone: false };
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

function platformUnder(f, prevY) {
  for (const p of PLATFORMS) {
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
  for (const p of PLATFORMS) {
    if (x >= p.x && x <= p.x + p.w && p.y >= y - 4 && (best === null || p.y < best)) best = p.y;
  }
  return best;
}
function updateFighter(f, inp, dt) {
  const el = ELEMENTS[f.element];
  const foe = game.fighters[1 - f.playerIndex];
  f._diAxis = inp.axisX;
  f.stateTime += dt;
  for (const k of ['hitstun', 'stun', 'frozen', 'freezeImmune', 'slow', 'burn', 'invuln', 'shieldStun', 'dodgeCooldown', 'coyote', 'jumpBuffer', 'dropThrough', 'ulting']) {
    if (f[k] > 0) f[k] = Math.max(0, f[k] - dt);
  }
  f.cooldowns.attack = Math.max(0, f.cooldowns.attack - dt);
  f.cooldowns.special = Math.max(0, f.cooldowns.special - dt);
  if (f.burn > 0) { f.percent += f.burnDps * dt; if (Math.random() < 0.35) particles.spawn(f.x, f.y - 60, { count: 1, color: '#fb923c', speed: 60, life: 0.4, size: 5 }); }
  if (f.shieldRegenDelay > 0) f.shieldRegenDelay -= dt;
  else if (!f.shielding) f.shieldHp = Math.min(60, f.shieldHp + 14 * dt);
  if (f.dead) {
    f.respawn -= dt;
    if (f.respawn <= 0 && f.stocks > 0) {
      f.dead = false; f.x = 0; f.y = -340; f.vx = 0; f.vy = 0; f.percent = 0;
      f.invuln = 2; f.shieldHp = 60; f.state = 'fall'; updateHud();
    }
    return;
  }
  const busy = f.hitstun > 0 || f.stun > 0 || f.frozen > 0 || f.shieldStun > 0;
  const slowMul = f.slow > 0 ? f.slowFactor : 1;

  // Attaque en cours
  if (f.attack) {
    const at = f.attack; at.t += dt;
    const def = at.def;
    const startup = def.startup ?? 0.1, active = def.active ?? def.duration ?? 0.12;
    if (at.kind === 'special' && !at.spawned && at.t >= startup) { at.spawned = true; spawnSpecial(f, def, at.dirKey); }
    const inActive = at.t >= startup && at.t <= startup + active;
    if (inActive && !at.hitDone) {
      let box = null;
      if (at.kind === 'common') {
        const [bx, by, bw, bh] = def.box;
        box = { x: f.facing > 0 ? f.x + bx : f.x - bx - bw, y: f.y + by, w: bw, h: bh };
      } else if (at.dashHit) {
        box = { x: f.x - 30, y: f.y - 92, w: 60, h: 92 };
      }
      if (box && overlap(box, hurtbox(foe))) {
        if (applyHit(f, foe, { damage: def.damage, knockback: def.knockback, angle: def.angle, dir: f.facing, burn: def.burn, slow: def.slow, stun: def.stun })) at.hitDone = true;
      }
    }
    if (at.t >= startup + active + (def.recovery ?? 0.25)) { f.attack = null; f.attackAnim = null; }
  }

  // Esquive
  if (f.dodgeTime > 0) {
    f.dodgeTime += dt;
    if (f.dodgeTime >= 0.36) f.dodgeTime = 0;
  }
  const canAct = !busy && !f.attack && f.dodgeTime === 0;
  f.shielding = false;
  if (canAct) {
    if (inp.pressed.ult) startUlt(f);
    else if (inp.pressed.special && f.cooldowns.special <= 0) {
      f._tpX = inp.axisX; f._tpY = inp.axisY === 0 && inp.axisX === 0 ? -1 : inp.axisY;
      startSpecial(f, inp);
    } else if (inp.pressed.attack && f.cooldowns.attack <= 0) startCommonAttack(f, inp);
    else if (inp.pressed.dodge && f.dodgeCooldown <= 0 && (f.onGround || f.airDodgeLeft > 0)) {
      f.dodgeTime = 0.0001; f.dodgeCooldown = 0.75;
      if (!f.onGround) f.airDodgeLeft--;
      const dir = Math.abs(inp.axisX) > 0.3 ? Math.sign(inp.axisX) : f.facing;
      f.vx = dir * 560; if (!f.onGround) f.vy = Math.min(f.vy, 60);
      f.state = 'dodge'; f.stateTime = 0; sound.play('dodge');
    } else if (inp.held.shield && f.onGround && f.shieldHp > 0) {
      f.shielding = true; f.state = 'shield';
      f.shieldHp -= 11 * dt; f.shieldRegenDelay = 1;
      if (f.shieldHp <= 0) { f.shieldHp = 0; f.shielding = false; f.stun = 2.2; announce('BOUCLIER BRISÉ', 650); }
    }
  }
  if (inp.pressed.jump) f.jumpBuffer = 0.1;
  if (canAct && !f.shielding && f.jumpBuffer > 0) {
    if (f.onGround || f.coyote > 0) {
      if (inp.axisY > 0.6 && !PLATFORMS[0]) { /* jamais */ }
      const onMain = Math.abs(f.y) < 2 && Math.abs(f.x) <= 420;
      if (inp.axisY > 0.6 && !onMain && f.onGround) { f.dropThrough = 0.22; f.onGround = false; f.y += 4; }
      else { f.vy = -el.physics.jumpVel; f.onGround = false; f.coyote = 0; sound.play('jump'); }
      f.jumpBuffer = 0;
    } else if (f.jumpsLeft > 0) {
      f.vy = -el.physics.doubleJumpVel; f.jumpsLeft--; f.jumpBuffer = 0;
      sound.play('jump');
      particles.burst(f.x, f.y, f.color, 10, 180);
    }
  }

  // Mouvement horizontal
  const maxSpeed = (f.onGround ? el.physics.runSpeed : el.physics.airSpeed) * slowMul;
  if (!busy && f.frozen <= 0 && !f.shielding && f.dodgeTime === 0) {
    if (Math.abs(inp.axisX) > 0.12) {
      const accel = f.onGround ? 3200 : 1900;
      f.vx += inp.axisX * accel * dt;
      f.vx = clamp(f.vx, -maxSpeed * 1.15, maxSpeed * 1.15);
      if (!f.attack) f.facing = Math.sign(inp.axisX);
    } else if (f.onGround) {
      const trap = game.effects.find(e => e.trap && Math.abs(f.x - e.x) < e.w / 2 && Math.abs(f.y - e.y) < 8);
      const friction = trap ? 260 : 2600;
      f.vx -= clamp(f.vx, -friction * dt, friction * dt);
    }
  } else if (f.hitstun > 0) {
    f.vx -= clamp(f.vx, -520 * dt, 520 * dt); // décélération d'éjection
  }

  // Gravité et intégration (sous-pas anti-tunneling)
  const prevY = f.y, wasGround = f.onGround;
  if (!f.onGround) {
    const fastFall = inp.axisY > 0.65 && f.vy > 0 && f.hitstun <= 0;
    f.vy += GRAVITY * el.physics.gravityScale * dt * (fastFall ? 1.55 : 1);
    f.vy = Math.min(f.vy, MAX_FALL * (fastFall ? 1.35 : 1));
  }
  const steps = Math.max(1, Math.ceil(Math.hypot(f.vx, f.vy) * dt / 26));
  for (let i = 0; i < steps; i++) {
    f.x += f.vx * dt / steps;
    f.y += f.vy * dt / steps;
    if (f.vy >= 0) {
      const p = platformUnder(f, prevY + (f.y - prevY) * i / steps);
      if (p && f.y >= p.y - 1) { f.y = p.y; f.vy = 0; f.onGround = true; break; }
    }
  }
  if (f.onGround) {
    const supported = PLATFORMS.some(p => Math.abs(f.y - p.y) < 2 && f.x >= p.x - 8 && f.x <= p.x + p.w + 8 && !(f.dropThrough > 0 && !p.main));
    if (!supported) { f.onGround = false; f.coyote = 0.1; }
    else { f.jumpsLeft = 1; f.airDodgeLeft = 1; f.recoveryLeft = 1; if (f.hitstun > 0 && Math.abs(f.vx) < 240) f.hitstun = 0; }
  }
  if (wasGround && !f.onGround && f.vy >= 0) f.coyote = Math.max(f.coyote, 0.1);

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
    f.stocks--; foe.stats.kos++;
    particles.burst(clamp(f.x, BLAST.left + 60, BLAST.right - 60), clamp(f.y, BLAST.top + 60, BLAST.bottom - 60), f.color, 60, 620);
    sound.play('ko'); game.shake = 16; game.slowmo = 0.35;
    input.rumble(0, 260, 0.8, 0.5); input.rumble(1, 260, 0.8, 0.5);
    announce('K.O. !', 800);
    f.dead = true; f.respawn = 1.1; f.attack = null;
    updateHud();
    if (f.stocks <= 0) endMatch(foe.playerIndex, 'élimination');
  }
}

function updateEntities(dt) {
  for (const p of game.projectiles) {
    p.age += dt; p.vy += (p.gravity || 0) * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    p.life -= dt;
    const foe = game.fighters[1 - p.owner], owner = game.fighters[p.owner];
    if (!p.hitDone && overlap({ x: p.x - p.radius, y: p.y - p.radius, w: p.radius * 2, h: p.radius * 2 }, hurtbox(foe))) {
      if (applyHit(owner, foe, { damage: p.def.damage, knockback: p.def.knockback, angle: p.def.angle,
        dir: Math.sign(p.vx) || owner.facing, burn: p.def.burn, slow: p.def.slow, stun: p.def.stun })) {
        p.hitDone = true; p.life = 0;
      }
    }
    if (p.y > 30 && Math.abs(p.x) <= 420) p.life = 0;
  }
  game.projectiles = game.projectiles.filter(p => p.life > 0 && Math.abs(p.x) < 1000 && p.y < 700);

  for (const e of game.effects) {
    e.age += dt; e.life -= dt;
    const foe = game.fighters[1 - e.owner], owner = game.fighters[e.owner];
    const def = e.def || {};
    if (e.type === 'spawner') {
      e.tick -= dt;
      if (e.tick <= 0 && e.spawned < e.count) {
        e.tick = e.interval; e.spawned++;
        const tx = foe.x + (Math.random() - 0.5) * (def.spread || 500);
        game.projectiles.push({ owner: e.owner, element: e.element, color: e.color, color2: e.color2, glow: e.glow,
          def, x: tx, y: -560, vx: (Math.random() - 0.5) * 120, vy: def.fallSpeed || 720,
          gravity: 500, radius: def.radius || 44, life: 2.2, hitDone: false, age: 0 });
      }
    } else if (e.type === 'strikes') {
      e.tick -= dt;
      if (e.tick <= 0 && e.spawned < e.count) {
        e.tick = e.interval; e.spawned++;
        game.effects.push({ owner: e.owner, element: e.element, color: e.color, color2: e.color2, glow: e.glow,
          def, type: 'pillar', x: foe.x + (Math.random() - 0.5) * 90, y: groundAt(foe.x, foe.y) ?? foe.y,
          w: def.radius * 1.4, h: 420, life: 0.22, hitOnce: true, age: 0, hitDone: false,
          damage: def.damage, knockback: def.knockback, angle: def.angle });
        sound.play('zap');
      }
    } else if (e.type === 'wave' || e.type === 'beam') {
      e.x += (e.vx || 0) * dt;
      e.tick -= dt;
      const box = { x: e.facing > 0 ? e.x : e.x - e.w, y: e.y - e.h, w: e.w, h: e.h };
      if (overlap(box, hurtbox(foe))) {
        if (e.ult || def.carry) {
          if (!e.hitDone && applyHit(owner, foe, { damage: def.damage, knockback: def.knockback, angle: def.angle, dir: e.facing })) e.hitDone = true;
          foe.vx += e.facing * (def.pushForce || 300) * dt * 3;
        } else if (e.tick <= 0) {
          e.tick = def.tickInterval || 0.14;
          applyHit(owner, foe, { damage: def.damage, knockback: 60, angle: 12, dir: e.facing, pushOnly: true });
          foe.vx += e.facing * (def.pushForce || 400) * 0.22;
          if (Math.abs(foe.x) > 560) foe.vx = clamp(foe.vx, -420, 420);
        }
      }
    } else if (e.ultZone) {
      e.tick -= dt;
      const dx = foe.x - e.x, dy = (foe.y - 46) - e.y;
      if (Math.hypot(dx, dy) < e.radius + 60) {
        foe.vx += -Math.sign(dx) * (def.pullForce || 500) * dt;
        foe.vy -= 260 * dt;
        if (e.tick <= 0) {
          e.tick = def.tickInterval || 0.28;
          applyHit(owner, foe, { damage: def.damage, knockback: 90, angle: 70, dir: Math.sign(dx) || 1,
            slow: def.slow, freeze: e.life < 0.4 ? def.freeze : null });
        }
      }
      if (e.life <= 0 && def.finalEject && Math.hypot(dx, dy) < e.radius + 90) {
        applyHit(owner, foe, { damage: 6, knockback: def.knockback, angle: def.angle, dir: Math.sign(dx) || owner.facing });
      }
    } else if (e.trap) {
      if (Math.abs(foe.x - e.x) < e.w / 2 && Math.abs(foe.y - e.y) < 10 && foe.onGround) {
        foe.slow = Math.max(foe.slow, 0.25); foe.slowFactor = def.slow?.factor ?? 0.75;
      }
    } else if (e.hitOnce && !e.hitDone) {
      let box;
      if (e.type === 'pillar') box = { x: e.x - e.w / 2, y: e.y - e.h, w: e.w, h: e.h };
      else box = { x: e.x - e.radius, y: e.y - e.radius, w: e.radius * 2, h: e.radius * 2 };
      if (overlap(box, hurtbox(foe))) {
        const dir = foe.x >= e.x ? 1 : -1;
        if (applyHit(owner, foe, { damage: e.damage ?? def.damage, knockback: e.knockback ?? def.knockback,
          angle: e.angle ?? def.angle, dir, burn: def.burn, slow: def.slow, stun: def.stun })) e.hitDone = true;
      }
      if (def.pullForce && Math.abs(foe.x - e.x) < e.radius + 70) foe.vx += -Math.sign(foe.x - e.x) * def.pullForce * dt;
    }
  }
  game.effects = game.effects.filter(e => e.life > 0);
}

function updateHud() {
  game.fighters.forEach((f, i) => {
    const el = $(i === 0 ? 'hud-p1' : 'hud-p2');
    el.querySelector('.hud-element').textContent = ELEMENTS[f.element].name.toUpperCase();
    const pct = el.querySelector('.hud-percent');
    pct.textContent = Math.floor(f.percent) + '%';
    pct.style.color = f.percent < 50 ? '#e8eefc' : f.percent < 100 ? '#fbbf24' : f.percent < 150 ? '#fb923c' : '#ef4444';
    el.querySelector('.hud-stocks').textContent = '◆'.repeat(Math.max(0, f.stocks));
    el.querySelector('.hud-stocks').style.color = f.color;
    const ult = el.querySelector('.hud-ult');
    ult.querySelector('.hud-ult-fill').style.width = (f.ultGauge / ULT_MAX * 100) + '%';
    ult.classList.toggle('ready', f.ultGauge >= ULT_MAX);
  });
}

// ---------- Rendu ----------
function drawFight() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#070b16'; ctx.fillRect(0, 0, W, H);
  const alive = game.fighters.filter(f => !f.dead);
  let tx = 0, ty = -90, ts = 0.92;
  if (alive.length === 2) {
    tx = clamp((alive[0].x + alive[1].x) / 2, -330, 330);
    ty = clamp((alive[0].y + alive[1].y) / 2 - 60, -330, 60);
    const dist = Math.hypot(alive[0].x - alive[1].x, alive[0].y - alive[1].y);
    ts = clamp(980 / (dist + 620), 0.52, 1.02);
  } else if (alive.length === 1) { tx = clamp(alive[0].x, -330, 330); ty = clamp(alive[0].y - 80, -330, 60); ts = 0.85; }
  game.cam.x += (tx - game.cam.x) * 0.08;
  game.cam.y += (ty - game.cam.y) * 0.08;
  game.cam.scale += (ts - game.cam.scale) * 0.06;
  const shakeX = game.shake > 0 ? (Math.random() - 0.5) * game.shake : 0;
  const shakeY = game.shake > 0 ? (Math.random() - 0.5) * game.shake : 0;
  ctx.translate(W / 2 + shakeX, H / 2 + shakeY);
  ctx.scale(game.cam.scale, game.cam.scale);
  ctx.translate(-game.cam.x, -game.cam.y);
  drawArena(ctx, game.time);
  for (const e of game.effects) {
    if (e.type === 'spawner' || e.type === 'strikes') continue;
    drawEffect(ctx, { ...e, progress: e.age / Math.max(0.01, e.age + e.life) }, game.time);
  }
  for (const p of game.projectiles) drawProjectile(ctx, p, game.time);
  for (const f of game.fighters) {
    if (f.dead) continue;
    drawStickman(ctx, {
      ...f, shieldHp: f.shieldHp / 60, shielding: f.shielding,
      invuln: f.invuln, frozen: f.frozen > 0, burning: f.burn > 0,
    }, game.time);
    // Indicateur hors champ
    const sx = (f.x - game.cam.x) * game.cam.scale + W / 2;
    const sy = (f.y - game.cam.y) * game.cam.scale + H / 2;
    if (sx < 30 || sx > W - 30 || sy < 30 || sy > H - 30) {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      const ix = clamp(sx, 36, W - 36), iy = clamp(sy, 36, H - 36);
      ctx.fillStyle = f.color; ctx.beginPath(); ctx.arc(ix, iy, 17, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0b1120'; ctx.font = '900 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('J' + (f.playerIndex + 1), ix, iy);
      ctx.restore();
    }
  }
  particles.draw(ctx);
}
function drawBackdrop() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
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
  let dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  game.time += dt;
  game.shake = Math.max(0, game.shake - dt * 42);
  input.update();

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
  if (game.screen !== 'fight') { drawBackdrop(); particles.update(dt); return; }

  // Pause
  if (input.players.some(p => p.pressed.pause)) { show('pause'); sound.stopMusic(); return; }
  if (game.countdown > 0) {
    const before = Math.ceil(game.countdown);
    game.countdown -= dt;
    const after = Math.ceil(game.countdown);
    if (after !== before && after > 0) announce(String(after), 620);
    if (game.countdown <= 0) announce('GO !', 620);
    drawFight(); particles.update(dt);
    return;
  }
  if (game.hitstop > 0) { game.hitstop--; drawFight(); return; }
  const timeScale = game.slowmo > 0 ? 0.35 : 1;
  if (game.slowmo > 0) game.slowmo -= dt;
  acc += dt * timeScale;
  let steps = 0;
  while (acc >= STEP && steps < 5) {
    acc -= STEP; steps++;
    game.timer -= STEP;
    if (game.timer <= 0) {
      game.timer = 0;
      const [a, b] = game.fighters;
      const winner = a.stocks !== b.stocks ? (a.stocks > b.stocks ? 0 : 1)
        : a.percent !== b.percent ? (a.percent < b.percent ? 0 : 1) : 0;
      endMatch(winner, 'fin du temps');
      break;
    }
    const inputs = steps === 1 ? input.players
      : input.players.map(p => ({ ...p, pressed: Object.fromEntries(Object.keys(p.pressed).map(k => [k, false])) }));
    updateFighter(game.fighters[0], inputs[0], STEP);
    if (game.screen === 'fight') updateFighter(game.fighters[1], inputs[1], STEP);
    if (game.screen === 'fight') updateEntities(STEP);
    if (game.screen !== 'fight') break;
  }
  if (steps === 5) acc = 0;
  const t = Math.max(0, Math.ceil(game.timer));
  $('hud-timer').textContent = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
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
  $('join-gamepads').textContent = pads.length
    ? 'Manettes détectées : ' + pads.map(g => g.label).join(' · ')
    : "Manettes détectées : aucune pour l'instant. Appuie sur un bouton pour réveiller une manette.";
}

// ---------- Interface ----------
$('btn-play').addEventListener('click', () => { unlockAudio(); sound.play('confirm'); input.resetJoin(); show('join'); refreshJoin(); });
$('btn-controls').addEventListener('click', () => show('controls'));
$('btn-controls-back').addEventListener('click', () => show('menu'));
$('btn-fullscreen').addEventListener('click', () => document.documentElement.requestFullscreen?.());
$('btn-join-keyboard').addEventListener('click', () => { input.autoAssignKeyboard(); openSelect(); });
$('btn-join-back').addEventListener('click', () => show('menu'));
$('btn-resume').addEventListener('click', () => { show('fight'); sound.startMusic(); });
$('btn-restart').addEventListener('click', startMatch);
$('btn-pause-menu').addEventListener('click', () => { sound.stopMusic(); show('menu'); });
$('btn-rematch').addEventListener('click', startMatch);
$('btn-change').addEventListener('click', openSelect);
$('btn-result-menu').addEventListener('click', () => show('menu'));
input.onDisconnect = () => {
  if (game.screen === 'fight') { show('pause'); sound.stopMusic(); announce('MANETTE DÉCONNECTÉE', 1200); }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.screen === 'fight') { show('pause'); sound.stopMusic(); }
});

// Crochet de test automatisé (invisible pour les joueurs)
window.__stick = {
  game, input, startMatch, openSelect, show,
  autoFight(a = 'feu', b = 'glace') {
    input.autoAssignKeyboard();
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
