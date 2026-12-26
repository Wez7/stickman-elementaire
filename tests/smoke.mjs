// Test fumée du moteur complet avec DOM simulé (node tests/smoke.mjs)
class El {
  constructor(tag = 'div') {
    this.tag = tag; this.children = []; this.style = {}; this._qs = {};
    this.textContent = ''; this._innerHTML = '';
    this.classList = {
      _s: new Set(),
      add: (c) => this.classList._s.add(c),
      remove: (c) => this.classList._s.delete(c),
      toggle: (c, force) => { force ? this.classList._s.add(c) : this.classList._s.delete(c); },
      contains: (c) => this.classList._s.has(c),
    };
  }
  set innerHTML(v) { this._innerHTML = v; }
  get innerHTML() { return this._innerHTML; }
  set className(v) { this.classList._s = new Set(v.split(' ').filter(Boolean)); }
  get className() { return [...this.classList._s].join(' '); }
  querySelector(sel) { return this._qs[sel] ??= new El(); }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener() {}
  getContext() {
    return new Proxy({}, {
      get: (t, k) => {
        if (k === 'canvas') return this;
        if (k === 'measureText') return () => ({ width: 10 });
        if (k === 'createLinearGradient' || k === 'createRadialGradient')
          return () => ({ addColorStop() {} });
        if (typeof k === 'string') return t[k] ?? (() => {});
        return undefined;
      },
      set: (t, k, v) => { t[k] = v; return true; },
    });
  }
}
const byId = {};
const listeners = {};
globalThis.window = globalThis;
globalThis.document = {
  getElementById: (id) => byId[id] ??= new El(id === 'game' ? 'canvas' : 'div'),
  createElement: (tag) => new El(tag),
  addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
  documentElement: { requestFullscreen() {} },
  hidden: false,
};
globalThis.addEventListener = (type, fn) => { (listeners[type] ??= []).push(fn); };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [] }, configurable: true });
globalThis.location = { search: '?demo&a=feu&b=glace' };
let rafCb = null;
globalThis.requestAnimationFrame = (cb) => { rafCb = cb; };

await import('../src/game.js');
const stick = globalThis.__stick;
let now = performance.now();
function frames(n) {
  for (let i = 0; i < n; i++) { now += 16.7; const cb = rafCb; rafCb = null; cb(now); }
}
function key(code, down = true) {
  const type = down ? 'keydown' : 'keyup';
  for (const fn of listeners[type] || []) fn({ code, repeat: false, preventDefault() {} });
}
const assert = (cond, msg) => { if (!cond) { console.error('ÉCHEC:', msg); process.exit(1); } console.log('OK:', msg); };

assert(stick.game.screen === 'fight', 'mode démo démarre un combat');
frames(30);
const [p1, p2] = stick.game.fighters;
assert(p1.onGround && p2.onGround, 'les deux combattants sont au sol sur l\'arène');
const x0 = p1.x;
key('KeyD'); frames(30); key('KeyD', false);
assert(p1.x > x0 + 60, `J1 avance au clavier (${x0.toFixed(0)} -> ${p1.x.toFixed(0)})`);
// Attaque légère à portée
p1.x = p2.x - 60; p1.facing = 1; p1.vx = 0;
key('KeyF'); frames(4); key('KeyF', false); frames(20);
assert(p2.percent > 0, `attaque légère inflige des dégâts (${p2.percent.toFixed(1)}%)`);
// Spécial projectile feu
p1.x = p2.x - 260; p1.facing = 1; p1.cooldowns.special = 0;
const before = p2.percent;
key('KeyG'); frames(3); key('KeyG', false); frames(50);
assert(p2.percent > before, `boule de feu touche (${before.toFixed(1)}% -> ${p2.percent.toFixed(1)}%)`);
// Saut + double saut
key('KeyW'); frames(3); key('KeyW', false); frames(10);
assert(!p1.onGround && p1.y < -40, `J1 saute (y=${p1.y.toFixed(0)})`);
frames(90);
assert(p1.onGround, 'J1 retombe sur une plateforme');
// Ultime
p1.ultGauge = 260; p1.cooldowns.special = 0;
key('KeyT'); frames(3); key('KeyT', false); frames(30);
assert(p1.ultGauge === 0, 'ultime consommé');
assert(stick.game.projectiles.length + stick.game.effects.length > 0, 'ultime produit des entités');
// KO par éjection
const stocks = p2.stocks;
p2.x = 900; p2.y = -100; frames(5);
assert(p2.stocks === stocks - 1, `éjection = perte de vie (${stocks} -> ${p2.stocks})`);
frames(90);
assert(!p2.dead && p2.percent === 0, 'réapparition à 0%');
// ---------- Tests ciblés bugs moteur ----------
const ALL_KEYS = ['KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyF', 'KeyG', 'KeyH', 'KeyR', 'KeyT', 'KeyE',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Numpad0', 'Numpad1', 'Numpad2', 'Numpad3', 'Numpad5', 'Escape'];
const releaseAll = () => { for (const c of ALL_KEYS) key(c, false); };
function reset(a = 'feu', b = 'glace') {
  releaseAll();
  stick.autoFight(a, b);
  frames(6);
  return stick.game.fighters;
}
const tap = (code, n = 2) => { key(code); frames(n); key(code, false); };

// Retournement : appui bref pendant une attaque, appliqué après
{
  const [a] = reset();
  a.x = 0; a.facing = 1;
  tap('KeyF', 2);
  tap('KeyA', 1);
  frames(35);
  assert(a.facing === -1, 'retournement après appui bref pendant une attaque');
}
// Poussée corporelle : on ne traverse plus l'adversaire en courant
{
  const [a, b] = reset();
  a.x = -100; b.x = 0;
  key('KeyD'); frames(70); key('KeyD', false);
  assert(a.x < b.x - 20, `pas de traversée de l'adversaire (${a.x.toFixed(0)} < ${b.x.toFixed(0)})`);
}
// Attaque avant direction maintenue
{
  const [a, b] = reset();
  a.x = -85; b.x = 0; a.facing = 1;
  key('KeyD'); frames(2); tap('KeyF', 3); frames(25); key('KeyD', false);
  assert(b.percent >= 9, `attaque avant maintenue inflige 9% (${b.percent.toFixed(1)}%)`);
}
// Bouclier : bloque, casse, régénère
{
  const [a, b] = reset();
  a.x = -55; b.x = 0; a.facing = 1;
  key('Numpad3'); frames(3);
  tap('KeyF', 3); frames(20);
  assert(b.percent === 0 && b.shieldHp < 60, 'bouclier bloque les dégâts et encaisse');
  b.shieldHp = 4; a.cooldowns.attack = 0; a.comboWindow = 0; a.nextComboStep = 0;
  tap('KeyF', 3); frames(20);
  assert(b.stun > 0, 'bouclier brisé = étourdissement');
  key('Numpad3', false); b.stun = 0; frames(150);
  assert(b.shieldHp > 10, `bouclier régénère (${b.shieldHp.toFixed(0)} PV)`);
}
// Esquive : invulnérabilité puis cooldown
{
  const [a, b] = reset();
  a.x = -55; b.x = 0; a.facing = 1;
  tap('Numpad0', 1); frames(5);
  tap('KeyF', 3); frames(18);
  assert(b.percent === 0, 'esquive invulnérable pendant la fenêtre');
  tap('Numpad0', 1); frames(3);
  assert(b.dodgeTime === 0, 'cooldown d\'esquive respecté');
}
// Traversée de plateforme fine au clavier (bas + saut) et bord de plateforme principale
{
  const [a, b] = reset();
  b.x = 300;
  a.x = -230; a.y = -150; a.vy = 0; a.onGround = true; frames(3);
  key('KeyS'); frames(2); tap('KeyW', 2); key('KeyS', false); frames(40);
  assert(a.y > -20 && a.onGround, `traversée de plateforme fine au clavier (y=${a.y.toFixed(0)})`);
  const [c, d] = reset();
  d.x = -300; c.x = 424; c.y = 0; c.onGround = true; frames(3);
  key('KeyS'); frames(2); tap('KeyW', 2); key('KeyS', false); frames(6);
  assert(c.y < -10, 'bas+saut au bord de la plateforme principale = saut, pas de chute');
}
// Double saut unique, pas de saut pendant un spécial, récupération rendue après un coup
{
  const [a, b] = reset();
  b.x = 320; a.x = 0; a.y = -220; a.vy = 0; a.onGround = false; a.jumpsLeft = 1; a.coyote = 0;
  tap('KeyW', 2); frames(4);
  assert(a.jumpsLeft === 0 && a.vy < 0, 'double saut consommé une fois');
  const [c, d] = reset();
  d.x = 320; c.x = 0; c.y = -220; c.vy = 0; c.onGround = false; c.jumpsLeft = 1; c.coyote = 0;
  key('KeyW'); tap('KeyG', 2); key('KeyW', false); frames(4);
  assert(c.jumpsLeft === 1, 'pas de double saut déclenché par la touche du spécial haut');
  const [e, f] = reset();
  e.x = 0; f.x = 55; f.facing = -1; e.recoveryLeft = 0;
  tap('Numpad1', 3); frames(25);
  assert(e.percent > 0 && e.recoveryLeft === 1, 'un coup reçu rend le spécial haut');
}
// Momentum : tenir la direction ne coupe pas une éjection à la vitesse de course
{
  const [a, b] = reset();
  b.x = -320; a.x = 0; a.y = -220; a.vx = 900; a.vy = 0; a.onGround = false;
  key('KeyD'); frames(10); key('KeyD', false);
  assert(a.vx > 700, `momentum d'éjection conservé (${a.vx.toFixed(0)} px/s)`);
}
// Glissade bouclier : friction au sol
{
  const [, b] = reset();
  b.x = 0; b.vx = 500;
  key('Numpad3'); frames(35); key('Numpad3', false);
  assert(Math.abs(b.vx) < 60, `friction du bouclier poussé (vx=${b.vx.toFixed(0)})`);
}
// Projectile arrêté par une plateforme fine
{
  const [, b] = reset();
  b.x = 320;
  stick.game.projectiles.push({ owner: 0, element: 'feu', x: -230, y: -195, vx: 0, vy: 620,
    gravity: 0, radius: 16, life: 2, hitDone: false, age: 0,
    def: { damage: 9, knockback: 260, angle: 25 } });
  frames(14);
  assert(stick.game.projectiles.length === 0, 'projectile arrêté par la plateforme fine');
}
// Vague sans poussée sur cible invulnérable
{
  const [a, b] = reset('eau', 'glace');
  a.x = -190; b.x = 110; b.invuln = 5;
  tap('KeyG', 3); frames(70);
  assert(Math.abs(b.x - 110) < 6, `vague sans poussée sur invulnérable (x=${b.x.toFixed(0)})`);
}
// Statuts nettoyés à la réapparition
{
  const [, b] = reset();
  b.burn = 5; b.burnDps = 3; b.slow = 5; b.ulting = 5; b.cooldowns.special = 9;
  b.x = 900; b.y = -100; frames(5); frames(95);
  assert(!b.dead && b.percent === 0 && b.burn === 0 && b.slow === 0 && b.ulting === 0
    && b.cooldowns.special === 0, 'réapparition sans statuts résiduels');
}
// Ultime à génération continue annulé par le KO du lanceur
{
  const [a] = reset();
  a.ultGauge = 260;
  tap('KeyT', 3); frames(40);
  assert(stick.game.effects.some(e => e.type === 'spawner'), 'ultime feu génère des météorites');
  a.x = 900; a.y = -100; frames(6);
  assert(!stick.game.effects.some(e => e.type === 'spawner'), 'générateur d\'ultime annulé au KO');
}
// Pause/reprise au clavier, hitstop préservé
{
  reset();
  stick.game.hitstop = 5;
  tap('Escape', 2);
  assert(stick.game.screen === 'pause', 'pause au clavier');
  tap('Escape', 2);
  assert(stick.game.screen === 'fight' && stick.game.hitstop > 0, 'reprise au clavier, hitstop préservé');
}
// Entrées pendant le compte à rebours ignorées, revanche sans résidus
{
  releaseAll();
  stick.startMatch();
  tap('KeyF', 2); frames(8);
  assert(!stick.game.fighters[0].attack, 'attaque pendant le compte à rebours ignorée');
  stick.game.slowmo = 1;
  stick.game.projectiles.push({ owner: 0, x: 0, y: 0, vx: 0, vy: 0, radius: 10, life: 5, def: {} });
  stick.startMatch();
  assert(stick.game.slowmo === 0 && stick.game.projectiles.length === 0
    && stick.game.countdown > 3, 'revanche sans slowmo ni projectiles résiduels');
}
// Égalité parfaite au timer et double KO simultané : mort subite
{
  const [a, b] = reset();
  a.percent = 40; b.percent = 40; stick.game.timer = 0.01;
  frames(5);
  assert(stick.game.suddenDeath && a.stocks === 1 && a.percent === 150 && b.percent === 150,
    'égalité parfaite au timer = mort subite');
  const [c, d] = reset();
  c.stocks = 1; d.stocks = 1; c.x = 900; d.x = -900; c.y = -100; d.y = -100;
  frames(6);
  assert(stick.game.screen === 'fight' && stick.game.suddenDeath && c.stocks === 1 && d.stocks === 1,
    'double KO simultané = mort subite, pas de victoire arbitraire');
}
// ---------- Audit croisé données/moteur ----------
// Air up : récupération pure, pas d'explosion fantôme
{
  const [a, b] = reset('air', 'glace');
  a.x = 0; a.y = -200; a.vy = 0; a.onGround = false; a.coyote = 0;
  b.x = 40; b.y = -200; b.vx = 300; b.vy = 0; b.onGround = false;
  key('KeyW'); tap('KeyG', 2); key('KeyW', false); frames(20);
  assert(b.percent === 0 && !stick.game.effects.some(e => e.type === 'explosion'),
    'Air up damage 0 : aucune explosion, adversaire intact');
}
// Blizzard pullForce 0 : aucune aspiration
{
  const [a, b] = reset('glace', 'feu');
  a.x = -250; b.x = 60; b.vx = 0;
  a.ultGauge = 260; tap('KeyT', 3); frames(45); // startup 0,45 s écoulé
  const bx = b.x; frames(30);
  assert(Math.abs(b.x - bx) < 25, `Blizzard sans aspiration (dx=${(b.x - bx).toFixed(0)})`);
}
// Startup d'ultime : spawn retardé, interruption possible
{
  const [a, b] = reset('feu', 'glace');
  b.x = 320; a.ultGauge = 260;
  tap('KeyT', 2); frames(6);
  assert(stick.game.effects.length === 0, 'startup ultime : rien ne spawn immédiatement');
  frames(35);
  assert(stick.game.effects.some(e => e.type === 'spawner'), 'ultime spawn après son startup');
  const [c, d] = reset('feu', 'glace');
  c.x = 0; d.x = 55; d.facing = -1; c.ultGauge = 260;
  tap('KeyT', 2); tap('Numpad1', 2); frames(45);
  assert(!stick.game.effects.some(e => e.type === 'spawner'), 'ultime interrompu par un coup pendant le startup');
}
// Zone Séisme : hauteur respectée, pas de hitbox carrée géante
{
  const [a, b] = reset('terre', 'glace');
  a.x = 0; b.x = 60; b.y = -300; b.vy = 0; b.onGround = false;
  key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(30);
  assert(b.percent === 0, 'Séisme height 40 : adversaire en hauteur non touché');
}
// Sol gelé : 4 % directs au premier contact + friction déclarée
{
  const [a, b] = reset('glace', 'feu');
  a.x = -60; b.x = 40;
  key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(35);
  assert(b.percent >= 4, `Sol gelé inflige ses 4% (${b.percent.toFixed(1)}%)`);
  const trap = stick.game.effects.find(e => e.trap);
  assert(trap && trap.frictionScale === 0.18, 'frictionScale du piège glace branchée (0,18)');
}
// Glissade gelée : pierce false arrête le dash + traînée gelée
{
  const [a, b] = reset('glace', 'feu');
  a.x = -120; b.x = 0; a.facing = 1;
  key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(16);
  assert(b.percent > 0 && Math.abs(a.vx) < 300,
    `Glissade pierce false : dash arrêté sur impact (vx=${a.vx.toFixed(0)})`);
  assert(stick.game.effects.some(e => e.trap && e.noDamage), 'traînée gelée de la Glissade présente');
}
// Bourrasque Air : repoussée continue
{
  const [a, b] = reset('air', 'glace');
  a.x = 0; b.x = 70; b.vx = 0;
  key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(13);
  assert(b.percent > 0 && b.vx > 60, `Bourrasque pushForce repousse (vx=${b.vx.toFixed(0)})`);
}
// Pilier riseTime : hitbox progressive
{
  const [, b] = reset('terre', 'glace');
  b.x = 110; b.y = -150; b.vy = 0; b.onGround = false;
  stick.game.effects.push({ owner: 0, element: 'terre', type: 'pillar', x: 110, y: 0,
    w: 56, h: 150, life: 2, hitOnce: true, hitDone: false, riseTime: 10, age: 0,
    damage: 10, knockback: 300, angle: 70, def: {} });
  frames(8);
  assert(b.percent === 0, 'pilier en montée : haut de la hitbox pas encore actif');
}
// ---------- Vague top 8 : grab, interactions, entraînement, réglages,
// tournoi, journal, DI, spécial à bout portant ----------
// Attrapage : traverse le bouclier, projection 6 % à 45°
{
  const [a, b] = reset();
  a.x = -40; b.x = 0; a.facing = 1;
  key('Numpad3'); frames(3);
  assert(b.shielding, 'mannequin bouclier levé avant attrapage');
  tap('KeyE', 2); frames(45);
  key('Numpad3', false);
  assert(b.percent >= 6, `attrapage traverse le bouclier, projection 6% (${b.percent.toFixed(1)}%)`);
  assert(b.vx > 0 || b.x > 10, 'projection vers l\'avant');
}
// Attrapage raté : whiff long et punissable
{
  const [a, b] = reset();
  a.x = -200; b.x = 200; a.facing = 1;
  tap('KeyE', 2); frames(30);
  assert(a.attack?.kind === 'grab', 'whiff d\'attrapage encore en recovery à 0,5 s');
  frames(35);
  assert(!a.attack, 'attrapage terminé après sa recovery');
}
// Spécial à bout portant : effet visible
{
  const [a, b] = reset('feu', 'glace');
  a.x = 0; b.x = 36; a.facing = 1;
  tap('KeyG', 2); frames(35);
  assert(b.percent > 0, `spécial à bout portant touche (${b.percent.toFixed(1)}%)`);
}
// Interaction conduction : éclair dans une zone d'eau
{
  const [a, b] = reset('foudre', 'eau');
  a.x = -320; b.x = 320;
  const zone = { owner: 1, element: 'eau', color: '#38bdf8', color2: '#bae6fd', glow: '#38bdf8',
    def: { name: 'Tourbillon', damage: 2, knockback: 100, angle: 60 }, type: 'zone',
    x: 0, y: -45, radius: 110, h: 90, life: 3, age: 0, hitOnce: true, hitDone: true, damageMul: 1 };
  stick.game.effects.push(zone);
  stick.game.projectiles.push({ owner: 0, element: 'foudre', color: '#facc15', color2: '#fef08a',
    glow: '#facc15', def: { name: 'Éclair', damage: 8, knockback: 200, angle: 30 },
    x: -160, y: -45, vx: 720, vy: 0, gravity: 0, radius: 15, life: 2, hitDone: false, age: 0, damageMul: 1 });
  frames(25);
  assert(zone.electrified !== undefined && zone.electrified > 0,
    'conduction : zone d\'eau électrifiée par l\'éclair');
  assert(stick.game.projectiles.length === 0, 'conduction : éclair consommé');
}
// Interaction vapeur : projectiles feu/eau destruction mutuelle
{
  const [a, b] = reset('feu', 'eau');
  a.x = -320; b.x = 320;
  const mkProj = (owner, element, x, vx) => ({ owner, element, color: '#fff', color2: '#fff', glow: '#fff',
    def: { name: 'proj', damage: 8, knockback: 200, angle: 30 },
    x, y: -120, vx, vy: 0, gravity: 0, radius: 16, life: 2, hitDone: false, age: 0, damageMul: 1 });
  stick.game.projectiles.push(mkProj(0, 'feu', -90, 620), mkProj(1, 'eau', 90, -620));
  frames(25);
  assert(stick.game.projectiles.length === 0, 'vapeur : les deux projectiles se détruisent');
  assert(stick.game.effects.some(e => e.inert), 'vapeur : nuage inerte présent');
}
// Interactions fonte, gel de vague, paratonnerre, attise
{
  const mkProj = (owner, element, x, y, vx) => ({ owner, element, color: '#fff', color2: '#fff', glow: '#fff',
    def: { name: 'proj', damage: 8, knockback: 200, angle: 30 },
    x, y, vx, vy: 0, gravity: 0, radius: 16, life: 2, hitDone: false, age: 0, damageMul: 1, damageBonus: 0 });
  // Fonte : projectile feu sur sol gelé
  let [a, b] = reset('feu', 'glace');
  a.x = -320; b.x = 320;
  const trap = { owner: 1, element: 'glace', color: '#bae6fd', color2: '#fff', glow: '#7dd3fc',
    def: { name: 'Sol gelé', damage: 4, knockback: 100, angle: 40 }, type: 'trap',
    x: 60, y: 0, w: 240, h: 26, life: 4, age: 0, trap: true, hitDone: true, frictionScale: 0.18, damageMul: 1 };
  stick.game.effects.push(trap);
  stick.game.projectiles.push(mkProj(0, 'feu', -80, -36, 640));
  frames(25);
  assert(trap.life <= 0, 'fonte : sol gelé fondu par le projectile feu');
  assert(stick.game.effects.some(e => e.trap && e.element === 'eau' && e.noDamage),
    'fonte : flaque glissante à la place');
  // Gel de vague : pic de glace sur vague d'eau -> mur plateforme
  [a, b] = reset('glace', 'eau');
  a.x = -320; b.x = 320;
  const wave = { owner: 1, element: 'eau', color: '#38bdf8', color2: '#bae6fd', glow: '#38bdf8',
    def: { name: 'Vague', damage: 7, knockback: 200, angle: 30 }, type: 'wave',
    x: 40, y: 0, vx: 0, facing: 1, w: 110, h: 90, life: 2, age: 0, tick: 0, hitDone: true, damageMul: 1 };
  stick.game.effects.push(wave);
  stick.game.projectiles.push(mkProj(0, 'glace', -90, -50, 640));
  frames(25);
  const wall = stick.game.effects.find(e => e.iceWall);
  assert(wall && wall.hp === 2 && wave.life <= 0, 'gel de vague : mur de glace créé, vague consommée');
  // Paratonnerre : éclair sur pilier de pierre, onde au sol
  [a, b] = reset('foudre', 'terre');
  a.x = -320; b.x = 30;
  const pillar = { owner: 1, element: 'terre', color: '#d6a35c', color2: '#fff', glow: '#b45309',
    def: { name: 'Pilier de pierre', damage: 10, knockback: 300, angle: 70 }, type: 'pillar',
    x: 0, y: 0, w: 56, h: 150, life: 2, age: 0, hitOnce: true, hitDone: true, damageMul: 1 };
  stick.game.effects.push(pillar);
  stick.game.projectiles.push(mkProj(0, 'foudre', -140, -80, 760));
  frames(25);
  assert(stick.game.projectiles.length === 0 && b.percent >= 3,
    `paratonnerre : éclair absorbé, onde au sol 3% (${b.percent.toFixed(1)}%)`);
  // Attise : lame de vent sur boule de feu
  [a, b] = reset('air', 'feu');
  a.x = -320; b.x = 320;
  const fireball = mkProj(1, 'feu', 60, -120, -260);
  stick.game.projectiles.push(mkProj(0, 'air', -90, -120, 620), fireball);
  frames(25);
  assert(fireball.radius > 16 && fireball.damageBonus === 2 && fireball.life > 0,
    `attise : boule de feu amplifiée (r=${fireball.radius.toFixed(0)}, +${fireball.damageBonus}%)`);
}
// Entraînement : mannequin réglable, reset, pas de fin de match
{
  releaseAll();
  stick.game.training.percent = 80;
  stick.game.training.dummyMode = 'shield';
  stick.game.training.playerElement = 'feu';
  stick.game.training.dummyElement = 'glace';
  stick.startTraining();
  frames(6);
  const [a, b] = stick.game.fighters;
  assert(stick.game.mode === 'training' && b.percent === 80 && b.shielding,
    'entraînement : mannequin à 80 % bouclier levé');
  a.x = b.x - 40; a.facing = 1;
  tap('KeyE', 2); frames(45);
  assert(b.percent >= 86, `entraînement : attrapage sur mannequin bouclier (${b.percent.toFixed(0)}%)`);
  stick.resetTraining(); frames(3);
  assert(b.percent === 80 && Math.abs(b.x - 190) < 2, 'entraînement : reset positions et %');
  const stocksBefore = b.stocks;
  b.x = 900; b.y = -100; frames(100);
  assert(stick.game.screen === 'fight' && b.stocks === stocksBefore && !b.dead && b.percent === 80,
    'entraînement : éjection sans perte de vie ni fin de match');
  stick.game.training.dummyMode = 'idle';
  stick.game.training.percent = 0;
}
// HUD réinitialisé à startMatch : pas d'étiquette ENTRAÎNEMENT pendant le
// compte à rebours du combat suivant, vies/%/jauges remis à zéro.
{
  releaseAll();
  stick.startTraining(); frames(6);
  assert(byId['hud-timer'].textContent === 'ENTRAÎNEMENT', 'HUD entraînement : étiquette affichée');
  stick.game.mode = 'match';
  stick.game.names = ['Joueur 1', 'Joueur 2'];
  stick.game.choices = ['feu', 'glace'];
  stick.startMatch(); // compte à rebours en cours, aucune frame jouée
  assert(stick.game.countdown > 3 && byId['hud-timer'].textContent === '5:00',
    `HUD match : chronomètre dès le compte à rebours (${byId['hud-timer'].textContent})`);
  const hud1 = byId['hud-p1'];
  assert(hud1.querySelector('.hud-percent').textContent === '0%'
    && hud1.querySelector('.hud-stocks').textContent === '◆◆◆'
    && hud1.querySelector('.hud-ult').querySelector('.hud-ult-fill').style.width === '0%'
    && hud1.querySelector('.hud-element').textContent === 'FEU',
    'HUD match : %, vies, jauge et nom réinitialisés');
}
// Réglages appliqués : vies, temps, ultimes off
{
  stick.settings.stocks = 5; stick.settings.time = 120; stick.settings.ults = false;
  const [a, b] = reset();
  assert(a.stocks === 5 && b.stocks === 5, 'réglages : 5 vies appliquées');
  assert(stick.game.timer <= 120 && stick.game.timer > 115, `réglages : temps 2 min appliqué (${stick.game.timer.toFixed(0)} s)`);
  a.ultGauge = 260;
  tap('KeyT', 2); frames(10);
  assert(a.ulting === 0 && a.ultGauge === 260, 'réglages : ultime désactivé ne part pas');
  stick.settings.stocks = 3; stick.settings.time = 300; stick.settings.ults = true;
}
// Tournoi : le tableau avance jusqu'au champion
{
  releaseAll();
  stick.startTournament([
    { name: 'Alpha', element: 'feu' }, { name: 'Bravo', element: 'eau' },
    { name: 'Charlie', element: 'terre' }, { name: 'Delta', element: 'glace' },
  ]);
  const m1 = stick.currentTournamentMatch();
  assert(m1 && m1.a.name === 'Alpha' && m1.b.name === 'Delta', 'tournoi : premier match Alpha contre Delta');
  stick.game.winner = 0; stick.advanceTournament();
  const m2 = stick.currentTournamentMatch();
  assert(m2 && m2.a.name === 'Bravo' && m2.b.name === 'Charlie', 'tournoi : deuxième demi-finale');
  stick.game.winner = 1; stick.advanceTournament();
  const fin = stick.currentTournamentMatch();
  assert(fin && fin.a.name === 'Alpha' && fin.b.name === 'Charlie', 'tournoi : finale Alpha contre Charlie');
  stick.game.winner = 1; stick.advanceTournament();
  assert(stick.game.tournament.champion?.name === 'Charlie', 'tournoi : champion sacré');
  stick.game.tournament = null; stick.game.mode = 'match';
}
// Journal : un match complet est enregistré, DI exposée
{
  stick.journal.clear();
  const [a, b] = reset('feu', 'glace');
  a.x = -55; b.x = 0; a.facing = 1;
  tap('KeyF', 3); frames(14);
  assert(b.percent > 0 && b.diTime > 0 && Number.isFinite(b.diAngle),
    `DI exposée pendant le hitstun (angle ${b.diAngle.toFixed(2)})`);
  frames(20);
  b.stocks = 1; b.x = 900; b.y = -100; frames(8);
  assert(stick.game.screen === 'result', 'journal : fin de match atteinte');
  const matches = stick.journal.listMatches();
  assert(matches.length === 1 && matches[0].winner === 0
    && matches[0].players[0].hits >= 1 && matches[0].kos.length === 1,
    'journal : match enregistré avec coups et KO');
  const st = stick.journal.stats();
  assert(st.matches === 1 && st.winMatrix.feu.glace === 1, 'journal : matrice de victoires à jour');
  stick.journal.clear();
}
// Écrans injectés : ouverture sans plantage
{
  stick.openTraining(); assert(stick.game.screen === 'training', 'écran entraînement s\'ouvre');
  stick.openSettings(); assert(stick.game.screen === 'settings', 'écran réglages s\'ouvre');
  stick.openStats(); assert(stick.game.screen === 'stats', 'écran statistiques s\'ouvre');
  stick.openGamepads(); frames(8);
  assert(stick.game.screen === 'gamepads', 'écran manettes s\'ouvre, calibration pollée');
  stick.openTournamentSetup(); assert(stick.game.screen === 'tournament', 'écran tournoi s\'ouvre');
  stick.show('menu');
}
// Perf : échantillons collectés pendant les frames
{
  frames(10);
  assert(stick.perf.stats().samples > 0, 'perf : temps de frame mesurés');
}
// ---------- Tests ciblés mouvements ----------
// Short hop vs full hop : relâcher tôt coupe la hauteur, tenir la garde
{
  const [a, b] = reset();
  b.x = 320; a.x = 0;
  key('KeyW'); frames(2); key('KeyW', false);
  let shortMin = 0;
  for (let i = 0; i < 50; i++) { frames(1); shortMin = Math.min(shortMin, a.y); }
  const [c, d] = reset();
  d.x = 320; c.x = 0;
  key('KeyW');
  let fullMin = 0;
  for (let i = 0; i < 50; i++) { frames(1); fullMin = Math.min(fullMin, c.y); }
  key('KeyW', false);
  assert(fullMin < -150 && shortMin > fullMin + 50,
    `short hop plus bas que full hop (${shortMin.toFixed(0)} vs ${fullMin.toFixed(0)})`);
}
// Dash initial depuis l'arrêt, skid au retournement à vitesse
{
  const [a, b] = reset();
  b.x = 340; a.x = -200; a.vx = 0;
  key('KeyD'); frames(1);
  assert(a.dashTime > 0 && a.vx > 430, `dash initial à l'appui franc (vx=${a.vx.toFixed(0)})`);
  key('KeyD', false); frames(20);
  const [c, d] = reset();
  d.x = 340; c.x = 0; c.vx = 380; c.facing = 1;
  key('KeyA'); frames(2);
  assert(c.skidTime > 0 && c.facing === -1 && c.vx < 380,
    `skid au retournement à vitesse (vx=${c.vx.toFixed(0)})`);
  frames(10); key('KeyA', false);
  assert(c.vx < 0, `skid terminé, reparti à gauche (vx=${c.vx.toFixed(0)})`);
}
// Landing lag différencié : chute douce, chute rapide, attaque aérienne bas
{
  const [a, b] = reset();
  b.x = 340; a.x = 0; a.y = -30; a.vy = 200; a.onGround = false;
  for (let i = 0; i < 30 && !a.onGround; i++) frames(1);
  assert(a.landingLag > 0 && a.landingLag <= 0.05,
    `landing lag chute douce (${a.landingLag.toFixed(3)} s)`);
  const [c, d] = reset();
  d.x = 340; c.x = 0; c.y = -160; c.vy = 600; c.onGround = false;
  for (let i = 0; i < 30 && !c.onGround; i++) frames(1);
  assert(c.landingLag >= 0.13, `landing lag chute rapide (${c.landingLag.toFixed(3)} s)`);
  const [e, f] = reset();
  f.x = 340; e.x = 0; e.y = -70; e.vy = 250; e.onGround = false;
  key('KeyS'); tap('KeyF', 2); key('KeyS', false);
  for (let i = 0; i < 40 && !e.onGround; i++) frames(1);
  assert(e.landingLag > 0.15, `landing lag attaque aérienne bas (${e.landingLag.toFixed(3)} s)`);
}
// Landing lag annulable en seconde moitié par bouclier, pas avant
{
  const [a, b] = reset();
  b.x = 340; a.x = 0; a.y = -30; a.vy = 700; a.onGround = false;
  key('KeyH');
  for (let i = 0; i < 30 && !a.onGround; i++) frames(1);
  assert(a.landingLag > 0 && !a.shielding, 'landing lag : bouclier pas encore actif');
  frames(2);
  assert(!a.shielding, 'landing lag : première moitié non annulable');
  frames(2);
  assert(a.shielding && a.landingLag === 0, 'landing lag annulé par bouclier en seconde moitié');
  key('KeyH', false);
}
// Chute rapide réactive dès le sommet, momentum aérien conservé sans direction
{
  const [a, b] = reset();
  b.x = 340; a.x = -230; a.y = -260; a.vy = 0; a.vx = 340; a.onGround = false;
  frames(15);
  assert(!a.onGround && a.vx > 280, `momentum aérien conservé sans direction (vx=${a.vx.toFixed(0)})`);
  const [c, d] = reset();
  d.x = 340; c.x = 0; c.y = -260; c.vy = 0; c.onGround = false;
  key('KeyS'); frames(3); key('KeyS', false);
  assert(c.fastFalling && c.vy > 240, `chute rapide réactive au sommet (vy=${c.vy.toFixed(0)})`);
}
reset();

// Interpolation du rendu : position affichée entre prev et curr selon alpha,
// snap sur téléportation, état simulé jamais muté par l'affichage.
{
  const mid = stick.interpPos({ x: 0, y: 100 }, { x: 10, y: 80 }, 0.5);
  assert(mid.x === 5 && mid.y === 90, 'interpolation : alpha 0,5 = milieu prev/curr');
  const at0 = stick.interpPos({ x: 0, y: 0 }, { x: 12, y: 0 }, 0);
  assert(at0.x === 0, 'interpolation : alpha 0 = prev');
  const snap = stick.interpPos({ x: 0, y: 0 }, { x: 500, y: -340 }, 0.5);
  assert(snap.x === 500 && snap.y === -340, 'interpolation : téléportation = snap sur curr');
  const [a] = reset();
  key('KeyD'); frames(10); key('KeyD', false);
  const disp = stick.displayEntity(a);
  assert(disp !== a || stick.getRenderAlpha() >= 1, 'interpolation : copie d\'affichage distincte si alpha < 1');
  assert(Number.isFinite(disp.x) && Math.abs(disp.x - a.x) <= 90, 'interpolation : affichage borné près de l\'état simulé');
  const rs = stick.getRenderScale();
  assert(rs.x > 0 && rs.y > 0, 'canvas : échelle de rendu positive (DPR)');
}
reset();

// Détection manettes : l'appui qui réveille rejoint, n'importe quel
// bouton rejoint, le stick rejoint, mapping non standard accepté.
{
  const mkPad = (index, over = {}) => ({
    index,
    id: 'Manette de test (Vendor: 0000 Product: 0000)',
    connected: true,
    mapping: '', // non standard : doit être listée et utilisable
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    ...over,
  });
  let fakePads = [];
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => fakePads }, configurable: true,
  });
  // 1) Manette qui apparaît bouton déjà tenu (l'appui de réveil) :
  // elle rejoint immédiatement, sans pressed fantôme.
  stick.input.resetJoin(); stick.show('join'); frames(2);
  const wake = mkPad(0);
  wake.buttons[0] = { pressed: true, value: 1 };
  fakePads = [wake];
  frames(2);
  assert(stick.input.joinState[0].source === 'gamepad'
    && stick.input.joinState[0].gamepadIndex === 0,
  'manette apparue bouton tenu rejoint immédiatement');
  assert(!stick.input.players[0].pressed.confirm,
    'appui de réveil sans confirmer fantôme');
  assert(stick.input.gamepads.length === 1 && stick.input.gamepads[0].mapping === '',
    'manette mapping non standard listée');
  assert(stick.input.rawGamepadCount === 1, 'diagnostic : nombre brut de manettes');
  assert(document.getElementById('join-gamepads').textContent.includes('navigateur : 1'),
    'diagnostic affiché sur l\'écran d\'attribution');
  // 2) N'importe quel bouton rejoint (ici Select, hors actions mappées).
  wake.buttons[0] = { pressed: false, value: 0 };
  stick.input.resetJoin(); stick.show('join'); frames(2);
  wake.buttons[8] = { pressed: true, value: 1 };
  frames(2);
  assert(stick.input.joinState[0].source === 'gamepad',
    'bouton quelconque (Select) rejoint');
  wake.buttons[8] = { pressed: false, value: 0 };
  // 3) Mouvement franc du stick rejoint ; diagnostic avec emplacement vide.
  stick.input.resetJoin(); stick.show('join'); frames(2);
  wake.axes = [0.9, 0, 0, 0];
  fakePads = [null, wake];
  frames(2);
  assert(stick.input.joinState[0].source === 'gamepad',
    'mouvement franc du stick rejoint');
  assert(stick.input.rawGamepadCount === 1,
    'diagnostic : emplacements vides non comptés');
  // Nettoyage : plus de manette, retour au combat clavier.
  fakePads = [];
  frames(2);
  reset();
}

// 600 frames de combat chaotique sans plantage
const codes = ['KeyA', 'KeyD', 'KeyW', 'KeyF', 'KeyG', 'KeyH', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Numpad1', 'Numpad2'];
for (let i = 0; i < 600; i++) {
  if (i % 17 === 0) { const c = codes[(i / 17 | 0) % codes.length]; key(c); setTimeout(() => key(c, false), 0); key(c, false); }
  frames(1);
}
assert(stick.game.fighters.every(f => Number.isFinite(f.x) && Number.isFinite(f.y) && Number.isFinite(f.percent)),
  '600 frames chaotiques sans NaN ni plantage');
console.log('SMOKE TEST COMPLET : OK');
