// Test fumée du moteur complet avec DOM simulé (node tests/smoke.mjs)
class El {
  constructor(tag = 'div') {
    this.tag = tag; this.children = []; this.style = {}; this._qs = {};
    this.textContent = ''; this._innerHTML = ''; this._listeners = {};
    this.classList = {
      _s: new Set(),
      add: (c) => this.classList._s.add(c),
      remove: (c) => this.classList._s.delete(c),
      toggle: (c, force) => { force ? this.classList._s.add(c) : this.classList._s.delete(c); },
      contains: (c) => this.classList._s.has(c),
    };
  }
  // innerHTML remplace les enfants, comme le vrai DOM (les écrans injectés
  // se reconstruisent via panelHeader : sans ça, les anciens boutons
  // s'accumuleraient dans le harnais).
  set innerHTML(v) { this._innerHTML = v; this.children = []; }
  get innerHTML() { return this._innerHTML; }
  set className(v) { this.classList._s = new Set(v.split(' ').filter(Boolean)); }
  get className() { return [...this.classList._s].join(' '); }
  querySelector(sel) { return this._qs[sel] ??= new El(); }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener(type, fn) { (this._listeners[type] ??= []).push(fn); }
  click() { for (const fn of this._listeners.click || []) fn(); }
  focus() { this._focused = true; }
  blur() { this._focused = false; }
  // Géométrie nulle par défaut (navigation linéaire) ; un test peut poser
  // _rect pour exercer la navigation spatiale.
  getBoundingClientRect() { return this._rect || { left: 0, top: 0, width: 0, height: 0 }; }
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
p2.x = 1100; p2.y = -100; frames(5); // au-delà de la limite élargie (+1020)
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
// Descente de plateforme fine bas seul (Smash) : sans saut, sans attaque
// bas, sans chute rapide sur l'appui de descente ; ré-appui en l'air =
// chute rapide. Flèche bas J2 idem.
{
  const [a, b] = reset();
  b.x = 320; a.x = -230; a.y = -150; a.vx = 0; a.vy = 0; a.onGround = true; frames(3);
  key('KeyS'); frames(2);
  assert(!a.onGround && a.y > -150 && !a.attack && !a.fastFalling,
    `descente bas seul sans saut ni attaque ni chute rapide (y=${a.y.toFixed(0)})`);
  key('KeyS', false); frames(3);
  key('KeyS'); frames(2);
  assert(a.fastFalling, 'ré-appui bas en l\'air après descente = chute rapide');
  key('KeyS', false); frames(50);
  assert(a.onGround && a.y === 0, 'descente bas seul atterrit sur la plateforme principale');
  const [c, d] = reset();
  c.x = -320; d.x = 230; d.y = -150; d.vx = 0; d.vy = 0; d.onGround = true; frames(3);
  key('ArrowDown'); frames(2);
  assert(!d.onGround && d.y > -150, `descente flèche bas J2 (y=${d.y.toFixed(0)})`);
  key('ArrowDown', false); frames(50);
  assert(d.onGround && d.y === 0, 'descente flèche bas J2 atterrit sur la principale');
}
// Bas maintenu : pas d'enchaînement sur la fine suivante (dérive latérale
// depuis la plateforme haute), pas d'attaque bas ; relâcher puis
// ré-appuyer redescend.
{
  const [a, b] = reset();
  b.x = -320; a.x = 20; a.y = -300; a.vx = 0; a.vy = 0; a.onGround = true; frames(3);
  key('KeyS'); key('KeyD'); frames(5);
  assert(!a.onGround && a.y > -300 && !a.fastFalling,
    'descente bas maintenu : chute normale, pas de chute rapide');
  for (let i = 0; i < 60 && !a.onGround; i++) frames(1);
  key('KeyD', false);
  assert(a.onGround && a.y === -150,
    `descente tenue atterrit sur la fine suivante (x=${a.x.toFixed(0)}, y=${a.y.toFixed(0)})`);
  frames(35); // bas toujours tenu, landing lag écoulé
  assert(a.onGround && a.y === -150 && !a.attack,
    'bas maintenu : ni enchaînement de descente ni attaque bas au sol');
  key('KeyS', false); frames(3);
  key('KeyS'); frames(2);
  assert(!a.onGround && a.y > -150, 'relâcher puis ré-appuyer bas redescend');
  frames(60); key('KeyS', false);
  assert(a.onGround && a.y === 0, 'seconde descente atterrit sur la principale');
}
// Plateforme principale solide : bas maintenu ou ré-appuyé ne traverse
// jamais, et ne déclenche pas d'attaque bas.
{
  const [a, b] = reset();
  b.x = 320; a.x = 0; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; frames(3);
  key('KeyS'); frames(40);
  assert(a.onGround && a.y === 0 && !a.attack,
    'bas maintenu sur plateforme principale : infranchissable, pas d\'attaque bas');
  key('KeyS', false); frames(3);
  key('KeyS'); frames(10); key('KeyS', false);
  assert(a.onGround && a.y === 0, 'ré-appui bas sur plateforme principale : toujours infranchissable');
}
// Immunité de re-collision ~0,25 s sur la plateforme traversée, puis
// re-collision normale après la fenêtre.
{
  const [a, b] = reset();
  b.x = 320; a.x = -230; a.y = -150; a.vx = 0; a.vy = 0; a.onGround = true; frames(3);
  key('KeyS'); frames(2); key('KeyS', false);
  assert(a.dropThrough > 0.15 && a.dropThrough <= 0.25,
    `fenêtre d'immunité de descente ~0,25 s (${a.dropThrough.toFixed(2)} s)`);
  a.y = -175; a.vy = 320; a.onGround = false; frames(6);
  assert(!a.onGround && a.y > -150,
    `immunité : retraverse la plateforme sans re-collision (y=${a.y.toFixed(0)})`);
  frames(25);
  assert(a.dropThrough === 0 && a.onGround && a.y === 0,
    'fenêtre expirée, atterrissage sur la principale');
  a.landingLag = 0;
  key('KeyW'); frames(70); key('KeyW', false);
  assert(a.onGround && a.y === -150,
    `re-collision avec la plateforme fine après la fenêtre (y=${a.y.toFixed(0)})`);
}
// États engagés : la descente ne les annule pas.
{
  const [a, b] = reset();
  b.x = 320; a.x = -230; a.y = -150; a.vx = 0; a.vy = 0; a.onGround = true; frames(3);
  key('KeyH'); frames(3);
  key('KeyS'); frames(6);
  assert(a.onGround && a.y === -150 && a.shielding,
    'bouclier tenu + bas : pas de descente, garde maintenue');
  key('KeyS', false); key('KeyH', false); frames(3);
  const [c, d] = reset();
  d.x = 320; c.x = -230; c.y = -150; c.vx = 0; c.vy = 0; c.onGround = true; frames(3);
  key('KeyS'); key('KeyF'); frames(3);
  assert(c.onGround && c.y === -150 && c.attack?.key === 'down',
    'bas+attaque simultanés = attaque bas, pas de descente');
  key('KeyS', false); key('KeyF', false); frames(40);
  const [e, f] = reset();
  f.x = 320; e.x = -260; e.y = -150; e.vx = 0; e.vy = 0; e.onGround = true; frames(3);
  tap('KeyF', 2); key('KeyS'); frames(45);
  assert(e.onGround && e.y === -150 && !e.attack,
    'bas pressé pendant une attaque puis maintenu : pas de descente après');
  key('KeyS', false); frames(3);
}
// Accord bas+saut historique : le bas descend, le saut pressé juste après
// est absorbé (double saut conservé) ; relâcher bas puis sauter part en
// double saut immédiat. Bas pressé pendant le landing lag puis maintenu :
// pas de descente différée à la fin du lag.
{
  const [a, b] = reset();
  b.x = 320; a.x = -230; a.y = -150; a.vx = 0; a.vy = 0; a.onGround = true; frames(3);
  key('KeyS'); frames(2);
  tap('KeyW', 2); frames(2);
  assert(!a.onGround && a.vy > 0 && a.jumpsLeft === 1 && !a.fastFalling,
    `accord bas+saut : descente sans double saut (vy=${a.vy.toFixed(0)})`);
  key('KeyS', false); key('KeyW'); frames(2); key('KeyW', false);
  assert(a.jumpsLeft === 0 && a.vy < 0,
    'après descente, relâcher bas + saut = double saut conservé puis consommé');
  frames(80);
  const [c, d] = reset();
  d.x = 320; c.x = -230; c.y = -190; c.vx = 0; c.vy = 600; c.onGround = false;
  for (let i = 0; i < 30 && !c.onGround; i++) frames(1);
  key('KeyS'); frames(35);
  assert(c.onGround && c.y === -150 && !c.attack,
    'bas pressé pendant le landing lag puis maintenu : pas de descente différée');
  key('KeyS', false); frames(3);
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
  b.x = 1100; b.y = -100; frames(5); frames(95);
  assert(!b.dead && b.percent === 0 && b.burn === 0 && b.slow === 0 && b.ulting === 0
    && b.cooldowns.special === 0, 'réapparition sans statuts résiduels');
}
// Ultime à génération continue annulé par le KO du lanceur
{
  const [a] = reset();
  a.ultGauge = 260;
  tap('KeyT', 3); frames(40);
  assert(stick.game.effects.some(e => e.type === 'spawner'), 'ultime feu génère des météorites');
  a.x = 1100; a.y = -100; frames(6);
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
  c.stocks = 1; d.stocks = 1; c.x = 1100; d.x = -1100; c.y = -100; d.y = -100;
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
  b.x = 1100; b.y = -100; frames(100);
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
  b.stocks = 1; b.x = 1100; b.y = -100; frames(8);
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

// ---------- Caméra prédictive / fluidité moteur ----------
// Trajectoires simulées : les deux combattants restent dans le cadre,
// zoom continu (delta borné par frame), déplacement caméra borné.
{
  const cam = stick.game.cam;
  const mkF = (x, y, vx = 0, vy = 0) => ({ x, y, vx, vy, dead: false, respawn: 0, stocks: 3 });
  const sx = (f) => (f.x - cam.x) * cam.scale + 640;
  const sy = (f) => (f.y - cam.y) * cam.scale + 360;
  // Joue une trajectoire : step(i, dt) déplace les combattants, puis la
  // caméra avance d'une frame. Retourne marges et deltas maximaux.
  const trajectory = (fighters, n, dt, step) => {
    stick.resetCamera(fighters);
    let minMargin = Infinity, maxDScale = 0, maxCamStep = 0, prevScale = cam.scale;
    let prevX = cam.x, prevY = cam.y;
    for (let i = 0; i < n; i++) {
      step(i, dt);
      stick.updateCamera(dt, fighters);
      for (const f of fighters) {
        if (f.dead) continue;
        minMargin = Math.min(minMargin, sx(f), 1280 - sx(f), sy(f) - 60, 720 - sy(f));
      }
      maxDScale = Math.max(maxDScale, Math.abs(cam.scale - prevScale));
      maxCamStep = Math.max(maxCamStep, Math.hypot(cam.x - prevX, cam.y - prevY));
      prevScale = cam.scale; prevX = cam.x; prevY = cam.y;
    }
    return { minMargin, maxDScale, maxCamStep };
  };
  const checkTraj = (label, r, dt) => {
    assert(r.minMargin >= 0, `caméra ${label} : combattants dans le cadre (marge min ${r.minMargin.toFixed(0)} px)`);
    assert(r.maxDScale <= 0.032 * (dt * 60) + 0.002,
      `caméra ${label} : zoom continu (delta max ${r.maxDScale.toFixed(4)}/frame)`);
    assert(r.maxCamStep <= stick.CAM.maxSpeed * dt + 2,
      `caméra ${label} : déplacement borné (${r.maxCamStep.toFixed(1)} px/frame)`);
  };
  // Cible prédictive : le look-ahead suit la vitesse commune et anticipe
  // l'écartement (zoom out avant que la distance réelle ne grandisse).
  {
    const still = stick.cameraTarget([mkF(-190, 0), mkF(190, 0)]);
    const drift = stick.cameraTarget([mkF(-190, 0, 400), mkF(190, 0, 400)]);
    const apart = stick.cameraTarget([mkF(-190, 0, -800), mkF(190, 0, 800)]);
    assert(drift.x > still.x + 60, `caméra : look-ahead dans le sens du déplacement (${still.x.toFixed(0)} -> ${drift.x.toFixed(0)})`);
    assert(apart.scale < still.scale - 0.08,
      `caméra : zoom anticipé sur écartement (${still.scale.toFixed(2)} -> ${apart.scale.toFixed(2)})`);
  }
  // Éjection horizontale violente (1900 px/s) jusqu'au blast.
  {
    const a = mkF(0, -120, 1900, -700), b = mkF(-160, 0);
    const r = trajectory([a, b], 40, 1 / 60, (i, dt) => {
      if (a.x > 850) return;
      a.vy = Math.min(920, a.vy + 1750 * dt);
      a.vx -= Math.sign(a.vx) * Math.min(Math.abs(a.vx), 520 * dt);
      a.x += a.vx * dt; a.y += a.vy * dt;
    });
    checkTraj('éjection horizontale 1900 px/s', r, 1 / 60);
  }
  // Éjection verticale vers le blast haut.
  {
    const a = mkF(0, -200, 250, -1650), b = mkF(150, 0);
    const r = trajectory([a, b], 35, 1 / 60, (i, dt) => {
      if (a.y < -690) return;
      a.vy += 1750 * dt; a.x += a.vx * dt; a.y += a.vy * dt;
    });
    checkTraj('éjection verticale', r, 1 / 60);
  }
  // Course en sens opposés, chute commune, récupération du même côté.
  {
    const a = mkF(-60, 0, -470), b = mkF(60, 0, 470);
    checkTraj('course opposée', trajectory([a, b], 85, 1 / 60, (i, dt) => {
      a.x += a.vx * dt; b.x += b.vx * dt;
    }), 1 / 60);
    const c = mkF(-200, -100, 0, 300), d = mkF(200, -100, 0, 300);
    checkTraj('chute commune', trajectory([c, d], 45, 1 / 60, (i, dt) => {
      for (const f of [c, d]) { f.vy = Math.min(1334, f.vy + 1750 * dt); f.y += f.vy * dt; }
    }), 1 / 60);
    const e = mkF(500, 200, 420, -500), g = mkF(620, 260, 380, -300);
    checkTraj('récupération même côté', trajectory([e, g], 45, 1 / 60, (i, dt) => {
      for (const f of [e, g]) { f.vy = Math.min(920, f.vy + 1750 * dt); f.x += f.vx * dt; f.y += f.vy * dt; }
    }), 1 / 60);
  }
  // Même éjection à 144 Hz et 30 Hz : cadre tenu, deltas proportionnels.
  for (const hz of [144, 30]) {
    const a = mkF(0, -120, 1900, -700), b = mkF(-160, 0);
    const r = trajectory([a, b], Math.round(hz * 0.66), 1 / hz, (i, dt) => {
      if (a.x > 850) return;
      a.vy = Math.min(920, a.vy + 1750 * dt);
      a.vx -= Math.sign(a.vx) * Math.min(Math.abs(a.vx), 520 * dt);
      a.x += a.vx * dt; a.y += a.vy * dt;
    });
    checkTraj(`éjection à ${hz} Hz`, r, 1 / hz);
  }
  // KO puis réapparition : fondu de poids, caméra pré-placée au respawn,
  // zoom continu pendant toute la transition.
  {
    const a = mkF(420, 0), b = mkF(855, -100);
    b.dead = true; b.respawn = 1.1; b.stocks = 2;
    let respawnMargin = null;
    const r = trajectory([a, b], 150, 1 / 60, (i, dt) => {
      if (b.dead) {
        b.respawn -= dt;
        if (b.respawn <= 0) {
          b.dead = false; b.x = 0; b.y = -340; b.vx = 0; b.vy = 0;
          respawnMargin = 'pending';
        }
      } else {
        b.vy = Math.min(920, b.vy + 1750 * dt); b.y += b.vy * dt;
        if (respawnMargin === 'pending')
          respawnMargin = Math.min(sx(b), 1280 - sx(b), sy(b), 720 - sy(b));
      }
    });
    checkTraj('KO + réapparition', r, 1 / 60);
    assert(respawnMargin !== null && respawnMargin >= 0,
      `caméra : réapparition déjà dans le cadre (marge ${respawnMargin?.toFixed(0)} px)`);
  }
  // En jeu : combattants aux bords de la plateforme principale.
  {
    const [a, b] = reset();
    a.x = -400; b.x = 400; a.vx = 0; b.vx = 0;
    let prevScale = cam.scale, maxDScale = 0;
    for (let i = 0; i < 90; i++) {
      frames(1);
      maxDScale = Math.max(maxDScale, Math.abs(cam.scale - prevScale));
      prevScale = cam.scale;
    }
    assert(sx(a) >= 30 && sx(a) <= 1250 && sx(b) >= 30 && sx(b) <= 1250,
      `caméra en jeu : bords de plateforme dans le cadre (${sx(a).toFixed(0)}, ${sx(b).toFixed(0)})`);
    assert(maxDScale <= 0.032, `caméra en jeu : zoom continu (delta max ${maxDScale.toFixed(4)}/frame)`);
  }
  // Compte à rebours : caméra déjà au cadre de départ, aucune dérive.
  {
    releaseAll(); stick.startMatch();
    const { x, y, scale } = cam;
    frames(60);
    assert(Math.hypot(cam.x - x, cam.y - y) < 0.5 && Math.abs(cam.scale - scale) < 0.001,
      'compte à rebours : caméra immobile au cadre de départ');
    reset();
  }
  // Pause : image figée (caméra + alpha), reprise sans saut ni fondu.
  {
    reset();
    key('KeyD'); frames(20); key('KeyD', false);
    tap('Escape', 2);
    assert(stick.game.screen === 'pause' && stick.getFade() === 0, 'pause : aucun fondu');
    const frozen = { x: cam.x, y: cam.y, scale: cam.scale, alpha: stick.getRenderAlpha() };
    frames(30);
    assert(cam.x === frozen.x && cam.y === frozen.y && cam.scale === frozen.scale
      && stick.getRenderAlpha() === frozen.alpha, 'pause : caméra et interpolation figées');
    tap('Escape', 2);
    assert(stick.game.screen === 'fight', 'pause : reprise du combat');
    reset();
  }
  // Hitstop : gel caméra/alpha, durée en secondes indépendante du refresh.
  {
    reset();
    key('KeyD'); frames(15); key('KeyD', false);
    stick.game.hitstop = 0.1;
    const frozen = { x: cam.x, y: cam.y, scale: cam.scale };
    frames(3);
    assert(stick.game.hitstop > 0 && cam.x === frozen.x && cam.y === frozen.y
      && cam.scale === frozen.scale, 'hitstop : caméra figée pendant le gel');
    frames(10);
    assert(stick.game.hitstop <= 0, 'hitstop : gel terminé après sa durée');
    const framesMs = (n, ms) => {
      for (let i = 0; i < n; i++) { now += ms; const cb = rafCb; rafCb = null; cb(now); }
    };
    const countHitstop = (ms) => {
      reset(); stick.game.hitstop = 7 / 60;
      let n = 0;
      while (stick.game.hitstop > 0 && n < 60) { framesMs(1, ms); n++; }
      return n;
    };
    const at60 = countHitstop(16.7), at144 = countHitstop(1000 / 144);
    assert(at60 === 7 && at144 >= 16 && at144 <= 18,
      `hitstop : 7 frames à 60 Hz = ${at144} frames à 144 Hz (durée constante)`);
    reset();
  }
  // Slowmo KO : positions continues à l'entrée et à la sortie du ralenti.
  {
    const [a, b] = reset();
    a.x = -300; a.y = -420; a.vx = 850; a.vy = 0; a.onGround = false; b.x = 350;
    stick.game.slowmo = 0.35;
    let prevX = a.x, maxStep = 0;
    for (let i = 0; i < 45; i++) { frames(1); maxStep = Math.max(maxStep, Math.abs(a.x - prevX)); prevX = a.x; }
    assert(maxStep <= 16, `slowmo : aucun saut de position (pas max ${maxStep.toFixed(1)} px/frame)`);
    reset();
  }
  // Transition d'écran : fondu canvas bref, éteint en ~0,14 s.
  {
    stick.show('menu');
    assert(stick.getFade() > 0, 'transition : fondu déclenché vers le menu');
    frames(20);
    assert(stick.getFade() === 0, 'transition : fondu terminé');
    reset(); frames(12);
  }
  // Budget frame mesuré en simulation (canvas stub : logique + rendu
  // logique, hors rasterisation navigateur).
  {
    reset();
    key('KeyD'); key('ArrowLeft');
    const frameTimes = [];
    for (let i = 0; i < 600; i++) {
      if (i % 50 === 0) key('KeyF');
      if (i % 50 === 2) key('KeyF', false);
      if (i % 50 === 25) key('Numpad1');
      if (i % 50 === 27) key('Numpad1', false);
      const f0 = performance.now();
      frames(1);
      frameTimes.push(performance.now() - f0);
    }
    frameTimes.sort((x, y) => x - y);
    const avgMs = frameTimes.reduce((s, v) => s + v, 0) / frameTimes.length;
    const p95Ms = frameTimes[Math.floor(frameTimes.length * 0.95)];
    key('KeyD', false); key('ArrowLeft', false);
    console.log(`PERF sim+rendu logique : moy ${avgMs.toFixed(3)} ms/frame, p95 ${p95Ms.toFixed(3)} ms, `
      + `max ${frameTimes[frameTimes.length - 1].toFixed(3)} ms (600 frames, canvas stub)`);
    assert(avgMs < 4, `budget frame : ${avgMs.toFixed(3)} ms/frame en simulation (< 4 ms)`);
    const fa = mkF(-190, 0, 300), fb = mkF(190, 0, -300);
    stick.resetCamera([fa, fb]);
    const c0 = performance.now();
    for (let i = 0; i < 20000; i++) {
      fa.x = Math.sin(i * 0.01) * 400; fb.x = -fa.x;
      stick.updateCamera(1 / 60, [fa, fb]);
    }
    const camUs = (performance.now() - c0) / 20000 * 1000;
    console.log(`PERF caméra : ${camUs.toFixed(2)} µs/update (20000 updates)`);
    assert(camUs < 50, `budget caméra : ${camUs.toFixed(2)} µs/update (< 50 µs)`);
    reset();
  }
}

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
  // Descente de plateforme fine à la manette : stick bas franc, puis croix.
  wake.axes = [0, 0];
  wake.buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  fakePads = [wake];
  {
    const [a, b] = reset();
    b.x = 320; a.x = -230; a.y = -150; a.vx = 0; a.vy = 0; a.onGround = true;
    stick.input.joinState[0] = { source: 'gamepad', gamepadIndex: 0, gamepadId: wake.id, label: 'test' };
    frames(3);
    wake.axes = [0, 0.95]; frames(2);
    assert(!a.onGround && a.y > -150,
      `stick manette bas franc descend à travers la fine (y=${a.y.toFixed(0)})`);
    wake.axes = [0, 0]; frames(50);
    assert(a.onGround && a.y === 0, 'descente au stick atterrit sur la principale');
    const [c, d] = reset();
    d.x = 320; c.x = -230; c.y = -150; c.vx = 0; c.vy = 0; c.onGround = true;
    stick.input.joinState[0] = { source: 'gamepad', gamepadIndex: 0, gamepadId: wake.id, label: 'test' };
    frames(3);
    wake.buttons[13] = { pressed: true, value: 1 }; frames(2);
    assert(!c.onGround && c.y > -150,
      `croix manette bas descend à travers la fine (y=${c.y.toFixed(0)})`);
    wake.buttons[13] = { pressed: false, value: 0 }; frames(50);
    assert(c.onGround && c.y === 0, 'descente à la croix atterrit sur la principale');
  }
  // Nettoyage : plus de manette, retour au combat clavier.
  fakePads = [];
  frames(2);
  reset();
}

// ---------- Branche E : tap jump diagonal + course manette ----------
// Fausse manette Xbox (mapping standard) : stick axes[0..1],
// attaque = bouton 2 (X), spécial = bouton 1 (B). Feu : runSpeed 360,
// plafond sol 414, plafond air 391, dash 475.
{
  const pad = { index: 0, id: 'Xbox test', connected: true, mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => [pad] }, configurable: true,
  });
  const padReset = (x = 0) => {
    pad.axes = [0, 0, 0, 0];
    pad.buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const [a, b] = reset();
    b.x = 380; a.x = x; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = 1;
    stick.input.joinState[0] = { source: 'gamepad', gamepadIndex: 0, gamepadId: pad.id, label: 'test' };
    frames(3);
    return a;
  };
  assert(stick.settings.tapJump === true, 'tap jump activé par défaut');
  // Persistance du réglage comme les autres (même objet sauvegardé).
  globalThis.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; },
    setItem(k, v) { this._d[k] = v; } };
  stick.settings.tapJump = false; stick.saveSettings();
  assert(JSON.parse(globalThis.localStorage._d['stickman-elementaire:settings:v1']).tapJump === false,
    'tap jump persisté dans les réglages');
  stick.settings.tapJump = true; stick.saveSettings();
  delete globalThis.localStorage;
  // Tap jump vertical au sol, stick tenu = full hop, pas de re-saut à
  // l'atterrissage tant que le stick reste haut (hystérésis).
  {
    const a = padReset();
    pad.axes = [0, -1, 0, 0]; frames(1);
    assert(!a.onGround && a.vy < -700 && Math.abs(a.vx) < 20 && a.jumpsLeft === 1,
      `tap jump vertical au sol (vy=${a.vy.toFixed(0)}, vx=${a.vx.toFixed(0)})`);
    let minY = 0;
    for (let i = 0; i < 80; i++) { frames(1); minY = Math.min(minY, a.y); }
    assert(minY < -160, `tap jump stick tenu = full hop (apex y=${minY.toFixed(0)})`);
    assert(a.onGround && a.y === 0, 'tap jump tenu : atterrissage sans re-saut parasite');
    pad.axes = [0, 0, 0, 0]; frames(3);
    pad.axes = [0, -1, 0, 0]; frames(1);
    assert(!a.onGround && a.vy < -700, 'tap jump réarmé après retour du stick au centre');
    pad.axes = [0, 0, 0, 0];
  }
  // Tap jump relâché tôt = short hop.
  {
    const a = padReset();
    pad.axes = [0, -1, 0, 0]; frames(1);
    pad.axes = [0, 0, 0, 0];
    let minY = 0;
    for (let i = 0; i < 50; i++) { frames(1); minY = Math.min(minY, a.y); }
    assert(minY > -120, `tap jump relâché tôt = short hop (apex y=${minY.toFixed(0)})`);
  }
  // Diagonale droite : vx signée dès la 1re frame en l'air, conservée
  // après relâchement du stick (pas une dérive qui s'installe).
  {
    const a = padReset(-200);
    pad.axes = [0.7071, -0.7071, 0, 0]; frames(1);
    assert(!a.onGround && a.vy < -700 && a.vx > 300 && a.facing === 1,
      `tap jump diagonale droite, vx immédiate (vx=${a.vx.toFixed(0)}, vy=${a.vy.toFixed(0)})`);
    pad.axes = [0, 0, 0, 0]; frames(5);
    assert(!a.onGround && a.vx > 280,
      `tap jump diagonale : composante horizontale conservée (vx=${a.vx.toFixed(0)})`);
  }
  // Diagonale gauche : vx négative dès la 1re frame, retournement inclus.
  {
    const a = padReset(200);
    pad.axes = [-0.7071, -0.7071, 0, 0]; frames(1);
    assert(!a.onGround && a.vy < -700 && a.vx < -300 && a.facing === -1,
      `tap jump diagonale gauche, vx immédiate (vx=${a.vx.toFixed(0)}, vy=${a.vy.toFixed(0)})`);
    pad.axes = [0, 0, 0, 0];
  }
  // Double saut au second appui haut en l'air, diagonale incluse ;
  // pas de troisième saut.
  {
    const a = padReset(-200);
    pad.axes = [0, -1, 0, 0]; frames(1);
    pad.axes = [0, 0, 0, 0]; frames(3);
    pad.axes = [0.7071, -0.7071, 0, 0]; frames(1);
    assert(a.jumpsLeft === 0 && a.vy < -700 && a.vx > 300,
      `double tap jump diagonal en l'air (vx=${a.vx.toFixed(0)}, vy=${a.vy.toFixed(0)})`);
    pad.axes = [0, 0, 0, 0]; frames(2);
    pad.axes = [0, -1, 0, 0]; frames(1);
    assert(a.jumpsLeft === 0 && a.vy > -680,
      `pas de troisième tap jump (vy=${a.vy.toFixed(0)})`);
    pad.axes = [0, 0, 0, 0];
  }
  // Stick haut + attaque = attaque haut, pas de saut, y compris après
  // la fin de l'attaque stick toujours haut.
  {
    const a = padReset();
    pad.axes = [0, -1, 0, 0];
    pad.buttons[2] = { pressed: true, value: 1 };
    frames(2);
    assert(a.attack?.key === 'up' && a.onGround && a.y === 0 && a.jumpBuffer === 0,
      'stick haut + attaque = attaque haut sans saut parasite');
    pad.buttons[2] = { pressed: false, value: 0 };
    frames(45);
    assert(a.onGround && a.y === 0 && !a.attack,
      'attaque haut terminée stick tenu : toujours pas de saut parasite');
    pad.axes = [0, 0, 0, 0]; frames(3);
  }
  // Stick haut + spécial en l'air = récupération, double saut conservé.
  {
    const a = padReset();
    a.y = -220; a.vy = 0; a.onGround = false; a.coyote = 0; a.jumpsLeft = 1;
    pad.axes = [0, -1, 0, 0];
    pad.buttons[1] = { pressed: true, value: 1 };
    frames(2);
    assert(a.attack?.kind === 'special' && a.attack?.dirKey === 'up'
      && a.jumpsLeft === 1 && a.jumpBuffer === 0,
      'stick haut + spécial = récupération sans double saut parasite');
    pad.buttons[1] = { pressed: false, value: 0 };
    pad.axes = [0, 0, 0, 0]; frames(60);
  }
  // Option désactivée : pas de tap jump (la diagonale court au sol),
  // réactivation + réarmement = saut de nouveau.
  {
    stick.settings.tapJump = false;
    const a = padReset(-200);
    pad.axes = [0.7071, -0.7071, 0, 0]; frames(10);
    assert(a.onGround && a.y === 0 && a.vx > 200,
      `tap jump désactivé : diagonale = course au sol (vx=${a.vx.toFixed(0)})`);
    stick.settings.tapJump = true;
    pad.axes = [0, 0, 0, 0]; frames(10);
    a.vx = 0; frames(2);
    pad.axes = [0, -1, 0, 0]; frames(1);
    assert(!a.onGround && a.vy < -700, 'tap jump réactivé : saut au stick de nouveau');
    pad.axes = [0, 0, 0, 0];
  }
  // Course pleine magnitude : plafond de course atteint, y compris à
  // raw 0,9 (saturation, avant : 364 px/s seulement).
  {
    const a = padReset(-300);
    pad.axes = [1, 0, 0, 0]; frames(30);
    assert(a.vx >= 410 && a.state === 'run',
      `stick à fond = course pleine (vx=${a.vx.toFixed(0)}, plafond 414)`);
    const c = padReset(-300);
    pad.axes = [0.9, 0, 0, 0]; frames(30);
    assert(c.vx >= 410,
      `stick raw 0,9 = course pleine par saturation (vx=${c.vx.toFixed(0)})`);
    pad.axes = [0, 0, 0, 0];
  }
  // Stick partiel = marche, proportionnelle et nettement sous la course.
  {
    const a = padReset(-300);
    pad.axes = [0.5, 0, 0, 0]; frames(30);
    assert(a.vx > 150 && a.vx < 230,
      `stick partiel raw 0,5 = marche (vx=${a.vx.toFixed(0)})`);
    const c = padReset(-300);
    pad.axes = [0.35, 0, 0, 0]; frames(30);
    assert(c.vx > 80 && c.vx < 130,
      `stick partiel raw 0,35 = marche lente (vx=${c.vx.toFixed(0)})`);
    pad.axes = [0, 0, 0, 0];
  }
  // Dash au flick en 2 frames : le front de seuil 0,7 déclenche même
  // si pressed.right est parti la frame précédente à axe 0,57.
  {
    const a = padReset(-300);
    pad.axes = [0.65, 0, 0, 0]; frames(1);
    pad.axes = [1, 0, 0, 0]; frames(1);
    assert(a.dashTime > 0 && a.vx > 430,
      `dash manette au flick 2 frames (vx=${a.vx.toFixed(0)})`);
    pad.axes = [0, 0, 0, 0]; frames(5);
  }
  // Nettoyage : plus de manette, réglage par défaut, retour clavier.
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => [] }, configurable: true,
  });
  stick.settings.tapJump = true;
  reset();
}


// ---------- Branche C : priorités/hitboxes D1-D12 ----------
{
  const mkProj = (owner, element, x, vx, over = {}) => ({
    owner, element, color: '#fff', color2: '#fff', glow: '#fff',
    def: { name: 'proj', damage: 8, knockback: 200, angle: 30 },
    x, y: -58, vx, vy: 0, gravity: 0, radius: 15, life: 2, hitDone: false,
    age: 0, damageMul: 1, damageBonus: 0, ...over });
  const place = (a, b, ax, bx) => {
    a.x = ax; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = bx >= ax ? 1 : -1;
    b.x = bx; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = ax >= bx ? 1 : -1;
  };
  // D1 : jab dans le startup du Pilier de pierre = pilier annulé.
  {
    const [a, b] = reset('terre', 'feu'); place(a, b, 0, 70);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false);
    tap('Numpad1', 2); frames(35);
    assert(a.percent > 0 && !stick.game.effects.some(e => e.type === 'pillar'),
      `D1 jab interrompt le startup du pilier (terre ${a.percent.toFixed(0)}%, aucun pilier)`);
  }
  // D1 : stun (éclair) pendant le startup du Séisme = zone annulée.
  {
    const [a, b] = reset('terre', 'foudre'); place(a, b, 0, 180);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false);
    tap('Numpad2', 2); frames(30);
    assert(a.percent > 0 && !a.attack && !stick.game.effects.some(e => e.type === 'zone'),
      `D1 stun interrompt le startup du séisme (terre ${a.percent.toFixed(0)}%)`);
  }
  // D1 armure explicite : jab <= seuil n'interrompt pas, dégâts encaissés.
  {
    const [a, b] = reset('terre', 'feu'); place(a, b, 0, 70);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false);
    a.attack.def = { ...a.attack.def, armor: 10 };
    tap('Numpad1', 2); frames(35);
    assert(a.percent >= 3 && stick.game.effects.some(e => e.type === 'pillar'),
      `D1 armure seuil 10 : jab encaissé, pilier spawn (${a.percent.toFixed(0)}%)`);
  }
  // D1 : le grab ignore l'armure.
  {
    const [a, b] = reset('terre', 'feu'); place(a, b, 0, 50);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false);
    a.attack.def = { ...a.attack.def, armor: 99 };
    tap('Numpad5', 2); frames(20);
    assert((a.grabbedBy === 1 || a.percent >= 6) && !stick.game.effects.some(e => e.type === 'zone'),
      `D1 grab ignore l'armure et saisit pendant le startup (grabbedBy=${a.grabbedBy}, ${a.percent.toFixed(0)}%)`);
  }
  // D2 : jet d'eau multi-tick contre bouclier maintenu, aucun tick ne passe.
  {
    const [a, b] = reset('eau', 'glace'); place(a, b, -160, 0);
    key('Numpad3'); frames(3);
    tap('KeyG', 2); frames(65);
    assert(b.percent === 0 && b.shieldHp < 55,
      `D2 bouclier persistant en shieldStun, ticks bloqués (PV ${b.shieldHp.toFixed(0)})`);
    key('Numpad3', false);
  }
  // D3 : météorite d'ultime sous plateforme fine touche la cible dessous.
  {
    const [a, b] = reset('feu', 'glace');
    a.x = 320; b.x = -230; b.y = -150; b.vx = 0; b.vy = 0; b.onGround = true;
    stick.game.projectiles.push(mkProj(0, 'feu', -230, 0,
      { y: -430, vy: 760, gravity: 500, radius: 44, ult: true, clashPower: 3,
        def: { name: 'Météorite', damage: 12, knockback: 520, angle: 45 } }));
    frames(40);
    assert(b.percent >= 12, `D3 ultime descendant traverse la fine et touche (${b.percent.toFixed(0)}%)`);
  }
  // D4 : grab miroir même frame = égalité, deux whiff + recul, deux sens.
  for (const [ea, eb, ax, bx] of [['feu', 'glace', -25, 25], ['glace', 'feu', 25, -25]]) {
    const [a, b] = reset(ea, eb); place(a, b, ax, bx);
    key('KeyE'); key('Numpad5'); frames(2); key('KeyE', false); key('Numpad5', false);
    frames(20);
    assert(a.grabbedBy === null && b.grabbedBy === null && a.percent === 0 && b.percent === 0
      && Math.abs(b.x - a.x) > 50,
      `D4 grab miroir ${ea}/${eb} : égalité, recul (écart ${Math.abs(b.x - a.x).toFixed(0)})`);
  }
  // D4 : trade jab simultané, les deux touchent, deux sens/éléments.
  for (const [ea, eb, ax, bx] of [['feu', 'glace', -25, 25], ['glace', 'feu', 25, -25]]) {
    const [a, b] = reset(ea, eb); place(a, b, ax, bx);
    key('KeyF'); key('Numpad1'); frames(2); key('KeyF', false); key('Numpad1', false);
    frames(20);
    assert(a.percent >= 3 && b.percent >= 3,
      `D4 trade jab ${ea}/${eb} : les deux touchent (${a.percent.toFixed(0)}/${b.percent.toFixed(0)}%)`);
  }
  // D4 : bouclier pressé la frame d'actif bloque, quel que soit l'attaquant.
  {
    const [a, b] = reset(); place(a, b, -50, 0);
    key('KeyF'); frames(4); key('KeyF', false); key('Numpad3'); frames(12);
    assert(b.percent === 0, 'D4 bouclier frame d\'actif contre J1 bloque');
    key('Numpad3', false);
    const [c, d] = reset(); place(c, d, 0, 50);
    key('Numpad1'); frames(4); key('Numpad1', false); key('KeyH'); frames(12);
    assert(c.percent === 0, 'D4 bouclier frame d\'actif contre J2 bloque');
    key('KeyH', false);
  }
  // D4 : esquive en i-frames contre jab, quel que soit l'attaquant.
  {
    const [a, b] = reset(); place(a, b, -50, 0);
    tap('Numpad0', 1); frames(5); tap('KeyF', 2); frames(15);
    assert(b.percent === 0, 'D4 esquive i-frames contre J1');
    const [c, d] = reset(); place(c, d, 0, 50);
    tap('KeyR', 1); frames(5); tap('Numpad1', 2); frames(15);
    assert(c.percent === 0, 'D4 esquive i-frames contre J2');
  }
  // D4/règles : grab perd contre hitbox active simultanée.
  {
    const [a, b] = reset(); place(a, b, -25, 25);
    tap('KeyE', 2); frames(8); tap('Numpad1', 2); frames(20);
    assert(b.percent === 0 && a.percent > 0 && b.grabbedBy === null,
      `grab battu par hitbox active (J1 ${a.percent.toFixed(0)}%, J2 ${b.percent.toFixed(0)}%)`);
  }
  // Registre par activation : un jab ne touche qu'une fois.
  {
    const [a, b] = reset(); place(a, b, -50, 0);
    tap('KeyF', 2); frames(30);
    assert(b.percent === 3, `une activation = une touche (${b.percent.toFixed(0)}%)`);
  }
  // D5 : lanceur d'ultime verrouillé pendant le startup.
  {
    const [a, b] = reset(); place(a, b, 0, 320);
    a.ultGauge = 260; tap('KeyT', 2);
    key('KeyD'); frames(15);
    assert(a.attack?.kind === 'ult' && Math.abs(a.x) < 25,
      `D5 ultime : lanceur verrouillé au startup (x=${a.x.toFixed(0)})`);
    tap('KeyF', 2); frames(35); key('KeyD', false);
    assert(stick.game.effects.some(e => e.type === 'spawner'), 'D5 ultime spawn après startup verrouillé');
  }
  // D6 : courbe de frappe pilotée par les bornes réelles, visuel = hitbox.
  {
    const render = await import('../src/render.js');
    const timing = { startup: 0.06, active: 0.08, total: 0.29 };
    const anim = render.__animTest.parseAnim(
      { attackAnim: 'jab', attackProgress: timing.startup / timing.total,
        attackPhase: 'active', attackTiming: timing }, 'attack');
    const s = render.__animTest.strikeCurve(anim);
    const pose = render.__animTest.computePose(
      { state: 'attack', attackAnim: 'jab', attackProgress: anim.progress,
        attackPhase: 'active', attackTiming: timing, vx: 0, vy: 0, facing: 1 }, 0);
    assert(s >= 0.9 && pose.armF[2][0] >= 65 && 72 <= pose.armF[2][0] * 1.1,
      `D6 ouverture active : s=${s.toFixed(2)}, poing +${pose.armF[2][0].toFixed(0)} vs hitbox +72`);
    const grabTiming = { startup: 0.22, active: 0.10, total: 0.82 };
    const grabPose = render.__animTest.computePose(
      { state: 'grab', attackAnim: 'grab', attackProgress: grabTiming.startup / grabTiming.total,
        attackPhase: 'active', attackTiming: grabTiming, vx: 0, vy: 0, facing: 1 }, 0);
    assert(grabPose.armF[2][0] >= 54,
      `D6 grab ouverture active : mains +${grabPose.armF[2][0].toFixed(0)} vs boîte +60`);
    // D7 overlay : hurtbox 34x92 réelle + boîtes d'entités.
    const rects = [], ellipses = [];
    const fakeCtx = new Proxy({}, {
      get: (t, k) => (...args) => {
        if (k === 'rect') rects.push(args);
        if (k === 'ellipse') ellipses.push(args);
        if (k === 'measureText') return { width: 10 };
      },
      set: () => true,
    });
    render.drawTrainingOverlay(fakeCtx,
      [{ x: 0, y: 0, playerIndex: 0, percent: 0, state: 'idle', element: 'feu', vx: 0, vy: 0 }],
      { boxes: [{ x: 10, y: -50, w: 30, h: 30, circle: true }] });
    assert(rects.some(r => r[2] === 34 && r[3] === 92) && ellipses.length > 0,
      'D7 overlay : hurtbox 34x92 et boîte projectile dessinées');
  }
  // D7 : vague à bout portant touche, jet centré au torse.
  {
    const [a, b] = reset('eau', 'glace'); place(a, b, 0, 38);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(35);
    assert(b.percent >= 9, `D7 vague bout portant touche (${b.percent.toFixed(0)}%)`);
    const [c, d] = reset('eau', 'glace'); place(c, d, 0, 90);
    tap('KeyG', 2); frames(10);
    const beam = stick.game.effects.find(e => e.type === 'beam');
    const box = beam && stick.entityBox(beam, false);
    assert(beam && beam.y === -52 && box.y === -72 && box.h === 40,
      `D7 jet au torse, boîte alignée (y=${beam?.y})`);
    frames(30);
    assert(d.percent > 0, `D7 jet touche (${d.percent.toFixed(0)}%)`);
  }
  // D7 : coin d'explosion = pas de touche (ellipse, pas carré).
  {
    const [a, b] = reset('feu', 'glace');
    a.x = 320; b.x = -230; b.y = -150; b.vx = 0; b.vy = 0; b.onGround = true;
    stick.game.effects.push({ owner: 0, element: 'feu', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Explosion', damage: 10, knockback: 300, angle: 70 }, type: 'explosion',
      x: -160, y: -90, radius: 62, life: 0.35, age: 0, hitOnce: true, hitDone: false,
      damage: 10, knockback: 300, angle: 70, damageMul: 1 });
    frames(15);
    assert(b.percent === 0, 'D7 coin d\'explosion sans touche');
  }
  // D7 : bourrasque/cyclone sans le +60/+70 px fantôme.
  {
    const [a, b] = reset('air', 'glace'); place(a, b, 0, 175);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(35);
    assert(b.percent === 0 && Math.abs(b.x - 175) < 5,
      `D7 bourrasque rayon visuel exact (x=${b.x.toFixed(0)})`);
    const [c, d] = reset('air', 'glace'); place(c, d, -320, 250);
    stick.game.effects.push({ owner: 0, element: 'air', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Cyclone', damage: 4, pullForce: 640, tickInterval: 0.25 },
      type: 'tornado', x: 0, y: -170, radius: 170, h: 340, life: 2, age: 0,
      tick: 0, ultZone: true, ult: true, damageMul: 1 });
    frames(25);
    assert(d.percent === 0 && Math.abs(d.x - 250) < 5,
      `D7 cyclone sans aspiration hors rayon (x=${d.x.toFixed(0)})`);
  }
  // D8 : dash avant seulement, vitesse maintenue axe contraire, distance.
  {
    const [a, b] = reset('feu', 'glace'); place(a, b, 0, -45); a.facing = 1;
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(35);
    assert(b.percent === 0, 'D8 dash ne touche pas derrière');
    const [c, d] = reset('feu', 'glace'); place(c, d, -200, 380);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false);
    key('KeyA'); frames(45); key('KeyA', false);
    assert(c.x > 0 && c.x < 160,
      `D8 dash distance déclarée malgré axe contraire (x=${c.x.toFixed(0)}, départ -200)`);
    const [e, f] = reset('feu', 'glace'); place(e, f, 0, 120);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(35);
    assert(f.percent >= 12, `D8 dash touche devant (${f.percent.toFixed(0)}%)`);
  }
  // D9 : clash projectile égalité / supériorité ultime.
  {
    const [a, b] = reset('feu', 'glace'); place(a, b, -320, 320);
    stick.game.projectiles.push(
      mkProj(0, 'feu', -100, 620, { radius: 16, clashPower: 2, def: { name: 'Boule', damage: 9, knockback: 260, angle: 25 } }),
      mkProj(1, 'glace', 100, -700, { radius: 13, clashPower: 2, def: { name: 'Pic', damage: 8, knockback: 240, angle: 25 } }));
    frames(25);
    assert(stick.game.projectiles.length === 0, 'D9 clash égalité : annulation mutuelle');
    const [c, d] = reset('feu', 'glace'); place(c, d, -320, 320);
    stick.game.projectiles.push(
      mkProj(0, 'feu', -100, 300, { radius: 44, ult: true, clashPower: 3, def: { name: 'Météorite', damage: 12, knockback: 520, angle: 45 } }),
      mkProj(1, 'feu', 100, -620, { radius: 16, clashPower: 2, def: { name: 'Boule', damage: 9, knockback: 260, angle: 25 } }));
    frames(25);
    assert(stick.game.projectiles.length === 1 && stick.game.projectiles[0].ult,
      'D9 clash ultime 3 détruit spécial 2 et survit');
  }
  // D9 : mêlée contre projectile (jab 1 = lame 1, forward 2 = boule 2,
  // jab 1 < boule 2 = transcendance affaiblie).
  {
    const [a, b] = reset('feu', 'air'); place(a, b, 0, 320);
    stick.game.projectiles.push(mkProj(1, 'air', 110, -840,
      { radius: 18, clashPower: 1, def: { name: 'Lame', damage: 6, knockback: 210, angle: 20 } }));
    tap('KeyF', 2); frames(20);
    assert(stick.game.projectiles.length === 0 && a.percent === 0,
      'D9 jab détruit la lame de vent (1 >= 1)');
    const [c, d] = reset('feu', 'glace'); place(c, d, 0, 320);
    stick.game.projectiles.push(mkProj(1, 'feu', 220, -620,
      { radius: 16, clashPower: 2, def: { name: 'Boule', damage: 9, knockback: 260, angle: 25 } }));
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(25);
    assert(stick.game.projectiles.length === 0 && c.percent === 0,
      'D9 forward détruit la boule de feu (2 >= 2)');
    const [e, f] = reset('feu', 'glace'); place(e, f, 0, 320);
    const ball = mkProj(1, 'feu', 110, -620,
      { radius: 16, clashPower: 2, def: { name: 'Boule', damage: 9, knockback: 260, angle: 25 } });
    stick.game.projectiles.push(ball);
    tap('KeyF', 2); frames(20);
    assert(e.percent > 0 && ball.clashPower === 1,
      `D9 jab < boule : transcendance, durabilité 2->1 (J1 ${e.percent.toFixed(0)}%)`);
  }
  // Collision continue : projectile très rapide ne tunnelise pas.
  {
    const [a, b] = reset(); place(a, b, -320, 0);
    stick.game.projectiles.push(mkProj(0, 'foudre', -100, 3000, { radius: 14 }));
    frames(6);
    assert(b.percent > 0, `segment balayé anti-tunneling (${b.percent.toFixed(0)}%)`);
  }
  // D10 : gardes des forces/statuts.
  {
    const [a, b] = reset('air', 'glace'); place(a, b, -320, 100);
    b.invuln = 5;
    stick.game.effects.push({ owner: 0, element: 'air', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Cyclone', damage: 4, pullForce: 640, tickInterval: 0.25 },
      type: 'tornado', x: 0, y: -170, radius: 170, h: 340, life: 2, age: 0,
      tick: 0, ultZone: true, ult: true, damageMul: 1 });
    frames(25);
    assert(b.percent === 0 && Math.abs(b.x - 100) < 5,
      `D10 pas d'aspiration sur invulnérable (x=${b.x.toFixed(0)})`);
    const [c, d] = reset('air', 'glace'); place(c, d, 0, 80);
    key('Numpad3'); frames(3);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(45);
    assert(d.percent === 0 && d.x < 120,
      `D10 bourrasque sans poussée continue sur bouclier (x=${d.x.toFixed(0)})`);
    key('Numpad3', false);
    const [e, f] = reset('glace', 'feu'); place(e, f, -320, 0);
    stick.game.effects.push({ owner: 0, element: 'glace', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Sol gelé', damage: 4, knockback: 160, angle: 45, slow: { factor: 0.75, duration: 0.8 } },
      type: 'trap', x: 0, y: 0, w: 260, h: 26, life: 4, age: 0, trap: true, hitDone: false, damageMul: 1 });
    key('Numpad3'); frames(25);
    assert(f.percent === 0 && f.slow === 0, 'D10 sol gelé : ni dégâts ni slow sur bouclier');
    key('Numpad3', false);
    const [g, h] = reset('eau', 'glace'); place(g, h, -110, 0);
    key('Numpad3'); frames(3);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(60);
    assert(h.percent === 0 && h.x < 65,
      `D10 vague sans carry sur bouclier (x=${h.x.toFixed(0)})`);
    key('Numpad3', false);
    const [i, j] = reset('foudre', 'eau'); place(i, j, -320, 0);
    stick.game.effects.push({ owner: 0, element: 'eau', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Tourbillon', damage: 0, knockback: 0, angle: 60 }, type: 'zone',
      x: 0, y: -45, radius: 110, h: 90, life: 3, age: 0, hitOnce: true, hitDone: true,
      electrified: 2.5, _zapped: new Set(), damageMul: 1 });
    key('Numpad3'); frames(25);
    assert(j.percent === 0, 'D10 conduction bloquée : pas de dégâts');
    key('Numpad3', false); frames(45);
    assert(j.percent >= 4,
      `D10 conduction non consommée par le blocage, zap ensuite (${j.percent.toFixed(0)}%)`);
  }
  // D11 : esquive dans une zone persistante, pas de touche à la sortie.
  {
    const [a, b] = reset('feu', 'glace'); place(a, b, -320, 0);
    tap('Numpad0', 1); frames(6);
    const zone = { owner: 0, element: 'feu', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Onde', damage: 11, knockback: 400, angle: 55 }, type: 'zone',
      x: 0, y: -45, radius: 110, h: 90, life: 1.2, age: 0, hitOnce: true, hitDone: false, damageMul: 1 };
    stick.game.effects.push(zone);
    for (let i = 0; i < 45; i++) { b.x = 0; b.vx = 0; frames(1); }
    assert(b.percent === 0 && zone.hitDone,
      'D11 lingering : activation consommée par l\'esquive');
  }
  // D12 : mur de glace solide en course et contre la vague.
  {
    const wall = () => ({ owner: 1, element: 'glace', color: '#fff', color2: '#fff', glow: '#fff',
      def: {}, type: 'pillar', x: 100, y: 0, w: 120, h: 90, hp: 2, life: 5, age: 0,
      inert: true, iceWall: true, hitDone: true });
    const [a, b] = reset('feu', 'glace'); place(a, b, 0, 320);
    stick.game.effects.push(wall());
    key('KeyD'); frames(70); key('KeyD', false);
    assert(a.x < 28, `D12 mur de glace bloque la course (x=${a.x.toFixed(0)})`);
    const [c, d] = reset('eau', 'glace'); place(c, d, -220, 240);
    stick.game.effects.push(wall());
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(70);
    assert(d.percent === 0 && !stick.game.effects.some(e => e.type === 'wave' && e.x > 60),
      'D12 mur de glace arrête la vague');
  }
  // D12 : téléportation diagonale clampée dans la blast zone.
  {
    const [a, b] = reset('foudre', 'glace'); place(a, b, 700, -320);
    a.y = -600; a.onGround = false; a.vy = 0;
    const stocks = a.stocks;
    key('KeyD'); key('KeyW'); tap('KeyG', 2); key('KeyD', false); key('KeyW', false);
    frames(12);
    assert(!a.dead && a.stocks === stocks && a.x < 1020 && a.y >= -805,
      `D12 téléportation clampée (x=${a.x.toFixed(0)}, y=${a.y.toFixed(0)})`);
  }
  // D12 : bout portant jab/forward/grab/pilier, aucun trou mort.
  {
    const [a, b] = reset(); place(a, b, 0, 34);
    tap('KeyF', 2); frames(20);
    assert(b.percent >= 3, `D12 jab bout portant (${b.percent.toFixed(0)}%)`);
    const [c, d] = reset(); place(c, d, 0, 34);
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(25);
    assert(d.percent >= 9, `D12 forward bout portant (${d.percent.toFixed(0)}%)`);
    const [e, f] = reset(); place(e, f, 0, 34);
    tap('KeyE', 2); frames(45);
    assert(f.percent >= 6, `D12 grab bout portant (${f.percent.toFixed(0)}%)`);
    const [g, h] = reset('terre', 'glace'); place(g, h, 0, 34);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(45);
    assert(h.percent >= 13, `D12 pilier bout portant (${h.percent.toFixed(0)}%)`);
  }
  // D12 : perte bouclier proportionnelle, sans plat +2.
  {
    const [a, b] = reset(); place(a, b, -50, 0);
    key('Numpad3'); frames(3);
    const hp0 = b.shieldHp;
    tap('KeyF', 2); frames(8);
    const loss = hp0 - b.shieldHp;
    assert(b.percent === 0 && loss > 4.5 && loss < 6.6,
      `D12 bouclier jab 3% : perte ${loss.toFixed(1)} PV (1,4x + drain, sans +2)`);
    key('Numpad3', false);
  }

  // D7/D9/D10 compléments : blizzard exact, projectile contre zone,
  // i-frames absolues contre ultime, aspiration tourbillon gardée.
  {
    const [a, b] = reset('glace', 'feu'); place(a, b, -320, 340);
    stick.game.effects.push({ owner: 0, element: 'glace', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Blizzard', damage: 3, pullForce: 0, tickInterval: 0.3,
        slow: { factor: 0.45, duration: 2.4 } },
      type: 'blizzard', x: 0, y: -80, radius: 300, h: 320, life: 2, age: 0,
      tick: 0, ultZone: true, ult: true, damageMul: 1 });
    frames(25);
    assert(b.percent === 0 && b.slow === 0, 'D7 blizzard rayon visuel exact, pas de slow hors zone');
    const [c, d] = reset('feu', 'eau'); place(c, d, -320, 320);
    stick.game.effects.push({ owner: 1, element: 'eau', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Tourbillon', damage: 10, knockback: 430, angle: 65 }, type: 'zone',
      x: 0, y: -45, radius: 105, h: 90, life: 3, age: 0, hitOnce: true, hitDone: true, damageMul: 1 });
    stick.game.projectiles.push(mkProj(0, 'feu', -160, 620,
      { radius: 16, clashPower: 2, def: { name: 'Boule', damage: 9, knockback: 260, angle: 25 } }));
    frames(25);
    assert(stick.game.projectiles.length === 0,
      'D9 projectile spécial détruit par zone spéciale (2 <= 2)');
    const [e, f] = reset('feu', 'glace'); place(e, f, -320, 0);
    tap('Numpad0', 1); frames(6);
    stick.game.projectiles.push(mkProj(0, 'feu', f.x - 60, 620,
      { radius: 44, ult: true, clashPower: 3, def: { name: 'Météorite', damage: 12, knockback: 520, angle: 45 } }));
    frames(12);
    assert(f.percent === 0, `D9 i-frames esquive absolues, même contre ultime (${f.percent.toFixed(0)}%, dodge=${f.dodgeTime.toFixed(2)}, x=${f.x.toFixed(0)})`);
    const [g, h] = reset('eau', 'glace'); place(g, h, -320, 60);
    h.invuln = 5;
    stick.game.effects.push({ owner: 0, element: 'eau', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Tourbillon', damage: 10, knockback: 430, angle: 65, pullForce: 520 },
      type: 'zone', x: 0, y: -45, radius: 105, h: 90, life: 1.5, age: 0,
      hitOnce: true, hitDone: true, damageMul: 1 });
    frames(25);
    assert(h.percent === 0 && Math.abs(h.x - 60) < 5,
      `D10 pas d'aspiration tourbillon sur invulnérable (x=${h.x.toFixed(0)})`);
  }
  reset();
}


// ---------- Branche D : moveset spécialisé par élément ----------
{
  const { ELEMENTS, ELEMENT_ORDER } = await import('../src/elements.js');
  const placeD = (a, b, ax, bx) => {
    a.x = ax; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = bx >= ax ? 1 : -1;
    b.x = bx; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = ax >= bx ? 1 : -1;
  };
  // Profils lisibles et distincts (données)
  assert(ELEMENT_ORDER.every(k => ELEMENTS[k].lights?.jabs?.length === 3
    && ELEMENTS[k].lights.forward && ELEMENTS[k].lights.grab),
    'D-moveset : lights complètes pour les 6 éléments');
  assert(ELEMENTS.foudre.lights.forward.startup < ELEMENTS.feu.lights.forward.startup
    && ELEMENTS.feu.lights.forward.startup < ELEMENTS.terre.lights.forward.startup,
    'D-moveset : forward Foudre plus rapide que Feu, Feu plus rapide que Terre');
  assert(ELEMENTS.eau.lights.forward.box[2] > ELEMENTS.foudre.lights.forward.box[2]
    && ELEMENTS.feu.lights.forward.recovery > ELEMENTS.foudre.lights.forward.recovery,
    'D-moveset : Eau longue portée, Feu endlag plus long que Foudre');
  assert(ELEMENT_ORDER.every(k => ELEMENTS[k].lights.jabs[0].startup === 0.06
    && ELEMENTS[k].lights.grab.startup === 0.22),
    'D-moveset : jab 1 et grab, startup uniforme (ancres d\'équité D4)');
  assert(ELEMENTS.terre.lights.forward.armor === 6 && ELEMENTS.terre.specials.down.armor === 6
    && !ELEMENTS.terre.specials.forward.armor,
    'D-moveset : armure Terre forward/séisme seuil 6, pilier interruptible');
  assert(ELEMENTS.feu.specials.down.burn && ELEMENTS.air.specials.forward.angle >= 60
    && ELEMENTS.eau.specials.forward.angle <= 25 && ELEMENTS.glace.specials.neutral.freezeGauge === 28,
    'D-moveset : spéciaux aux rôles distincts (burn zone, tornade soulève, vague carry bas, jauge glace)');
  // Armure Terre : forward encaisse un jab et touche quand même
  {
    const [a, b] = reset('terre', 'feu'); placeD(a, b, 0, 60);
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(3);
    tap('Numpad1', 2); frames(45);
    assert(a.percent >= 3 && b.percent >= 12,
      `D-moveset : forward Terre armuré encaisse le jab et touche (terre ${a.percent.toFixed(0)}%, feu ${b.percent.toFixed(0)}%)`);
  }
  // Armure percée par un coup > seuil : forward Feu (10 %) interrompt Terre
  {
    const [a, b] = reset('terre', 'feu'); placeD(a, b, 0, 60);
    key('KeyD'); key('ArrowLeft'); tap('KeyF', 2); tap('Numpad1', 2);
    key('KeyD', false); key('ArrowLeft', false); frames(40);
    assert(a.percent >= 10 && b.percent === 0,
      `D-moveset : forward Feu perce l'armure Terre (terre ${a.percent.toFixed(0)}%, feu ${b.percent.toFixed(0)}%)`);
  }
  // Saisie Terre armurée : jab encaissé, projection 8 %
  {
    const [a, b] = reset('terre', 'feu'); placeD(a, b, 0, 50);
    tap('KeyE', 2); frames(2); tap('Numpad1', 2); frames(60);
    assert(a.percent >= 3 && b.percent >= 8,
      `D-moveset : saisie Terre armurée, projection 8% (terre ${a.percent.toFixed(0)}%, feu ${b.percent.toFixed(0)}%)`);
  }
  // Air multi-hit : forward = 3 coups, total 7,5 % à 0 %
  {
    const [a, b] = reset('air', 'feu'); placeD(a, b, 0, 55);
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(45);
    assert(Math.abs(b.percent - 7.5) < 0.01,
      `D-moveset : forward Air multi-hit 3x2,5% (${b.percent.toFixed(1)}%)`);
  }
  // Jauge de gel : pic +28, forward à 85 -> gel, décroissance, immunité
  {
    const [a, b] = reset('glace', 'feu'); placeD(a, b, -160, 0);
    tap('KeyG', 2); frames(40);
    assert(b.freezeGauge === 28 && b.slow > 0,
      `D-moveset : pic de glace +28 jauge de gel (${b.freezeGauge})`);
    placeD(a, b, 0, 55); b.freezeGauge = 85; b.hitstun = 0; a.cooldowns.attack = 0;
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(20);
    assert(b.frozen > 0 && b.freezeGauge === 0 && b.freezeImmune > 0,
      `D-moveset : jauge 100 = gel bref + immunité (frozen ${b.frozen.toFixed(2)}s)`);
    b.frozen = 0; b.freezeGauge = 50; b.freezeGaugeDelay = 0; frames(60);
    assert(b.freezeGauge < 46, `D-moveset : jauge de gel décroît (${b.freezeGauge.toFixed(0)})`);
  }
  // Eau pushback : déplacement supérieur à Feu à 0 % (même cible Terre)
  {
    const disp = {};
    for (const el of ['eau', 'feu']) {
      const [a, b] = reset(el, 'terre'); placeD(a, b, 0, 55);
      key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(90);
      disp[el] = b.x;
    }
    assert(disp.eau > disp.feu + 3,
      `D-moveset : forward Eau déplace plus que Feu à 0% (x ${disp.eau.toFixed(0)} > ${disp.feu.toFixed(0)})`);
  }
  // Foudre touche avant Terre (temps jusqu'au premier dégât, forward).
  // Tap (relâche après 2 frames) : maintenir chargerait l'attaque
  // (branche G) au lieu de mesurer le startup.
  {
    const timeToHit = {};
    for (const el of ['foudre', 'terre']) {
      const [a, b] = reset(el, 'feu'); placeD(a, b, 0, 55);
      key('KeyD'); key('KeyF');
      let t = 0; while (b.percent === 0 && t < 60) { frames(1); t++; if (t === 2) key('KeyF', false); }
      key('KeyF', false); key('KeyD', false);
      timeToHit[el] = t;
    }
    assert(timeToHit.foudre < timeToHit.terre,
      `D-moveset : forward Foudre touche en ${timeToHit.foudre} frames, Terre en ${timeToHit.terre}`);
  }
  // Seuils KO forward au centre vs Feu (poids 1,0), sans DI ni recovery :
  // aucun élément ne kill >15 % plus tôt que la moyenne.
  {
    const forwardKO = (atk, p) => {
      const [a, b] = reset(atk, 'feu'); placeD(a, b, 0, 55);
      b.percent = p; const stocks = b.stocks;
      key('KeyD'); tap('KeyF', 2); key('KeyD', false);
      for (let i = 0; i < 300; i++) {
        frames(1);
        if (b.stocks < stocks) return true;
        if (i > 40 && b.onGround && b.hitstun <= 0) return false;
      }
      return false;
    };
    const th = {};
    for (const el of ELEMENT_ORDER) {
      let lo = 0, hi = 260;
      for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; forwardKO(el, m) ? hi = m : lo = m; }
      th[el] = hi;
    }
    const mean = ELEMENT_ORDER.reduce((acc, k) => acc + th[k], 0) / 6;
    assert(ELEMENT_ORDER.every(k => th[k] >= 0.85 * mean && th[k] <= 1.2 * mean),
      `D-moveset : seuils KO forward vs Feu dans la fourchette (moy ${mean.toFixed(0)}% ; `
      + ELEMENT_ORDER.map(k => `${k} ${th[k].toFixed(0)}`).join(', ') + ')');
    assert(th.terre < th.feu && th.air > th.glace,
      'D-moveset : Terre kill le plus tôt au centre, Air le plus tard');
  }
  // Plafond d'ultime : deux impacts de 20 % même activation = 32 % max
  {
    const [a, b] = reset('feu', 'glace'); placeD(a, b, -320, 0);
    const mkUlt = () => ({ owner: 0, element: 'feu', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Impact ult', damage: 20, knockback: 120, angle: 45 },
      x: b.x - 40, y: -58, vx: 500, vy: 0, gravity: 0, radius: 16, life: 1,
      hitDone: false, age: 0, damageMul: 1, damageBonus: 0, ult: true, ultUid: 777001, clashPower: 3 });
    stick.game.projectiles.push(mkUlt()); frames(20);
    placeD(a, b, -320, 0); b.hitstun = 0; b.vx = 0; b.vy = 0;
    stick.game.projectiles.push(mkUlt()); frames(20);
    assert(b.percent === 32, `D-moveset : plafond ultime 32% par activation (${b.percent.toFixed(0)}%)`);
  }
  // Ultimes resserrés : Foudre cible immobile <= 25 %, Eau 22 % sans KO à 0 %
  {
    const [a, b] = reset('foudre', 'feu'); placeD(a, b, -120, 60);
    a.ultGauge = 260; tap('KeyT', 2); frames(240);
    assert(b.percent >= 20 && b.percent <= 25,
      `D-moveset : ultime Foudre cible immobile ${b.percent.toFixed(0)}% (avant 54%)`);
    const [c, d] = reset('eau', 'feu'); placeD(c, d, -120, 60);
    const stocks = d.stocks; c.ultGauge = 260; tap('KeyT', 2); frames(240);
    assert(d.percent === 22 && d.stocks === stocks,
      `D-moveset : ultime Eau 22% sans KO à 0% au centre (${d.percent.toFixed(0)}%)`);
  }
  reset();
}

// ---------- Branche F : navigation complète des menus à la manette ----------
// Manette simulée non attribuée : le menu principal doit se naviguer avant
// toute attribution. Croix = boutons 12-15, A = 0, B = 1.
{
  const pad = { index: 0, id: 'Xbox nav', connected: true, mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => [pad] }, configurable: true,
  });
  const setBtn = (i, v) => { pad.buttons[i] = { pressed: v, value: v ? 1 : 0 }; };
  const tapBtn = (i) => { setBtn(i, true); frames(2); setBtn(i, false); frames(2); };
  const el = (id) => document.getElementById(id);
  const focused = (id) => el(id).classList.contains('pad-focus');
  stick.game.mode = 'match'; stick.game.tournament = null;
  stick.input.resetJoin(); stick.show('menu'); frames(3);
  assert(stick.game.screen === 'menu' && focused('btn-play'),
    'nav manette : focus initial du menu sur Jouer en 1v1');
  // Bas à la croix déplace le focus ; maintien : pas de répétition avant
  // ~0,35 s, puis répétition ~0,12 s.
  setBtn(13, true); frames(2);
  assert(focused('btn-controls') && !focused('btn-play'),
    'nav manette : croix bas déplace le focus du menu');
  frames(18);
  assert(focused('btn-controls'),
    'nav manette : maintien sans répétition avant le délai initial');
  frames(4);
  assert(focused('btn-fullscreen'),
    'nav manette : répétition au maintien après ~0,35 s');
  setBtn(13, false); frames(3);
  // Stick gauche haut : retour au bouton précédent.
  pad.axes = [0, -1, 0, 0]; frames(2);
  assert(focused('btn-controls'), 'nav manette : stick haut déplace le focus');
  pad.axes = [0, 0, 0, 0]; frames(3);
  // Élément désactivé sauté.
  el('btn-controls').disabled = true;
  stick.show('controls'); frames(2); stick.show('menu'); frames(3);
  assert(focused('btn-play'), 'nav manette : retour menu, focus initial restauré');
  tapBtn(13);
  assert(focused('btn-fullscreen'),
    'nav manette : bouton désactivé sauté (Contrôles désactivé)');
  el('btn-controls').disabled = false;
  // A ouvre l'écran visé, B revient au menu.
  tapBtn(12); // haut : Contrôles
  assert(focused('btn-controls'), 'nav manette : croix haut revient sur Contrôles');
  tapBtn(0);
  assert(stick.game.screen === 'controls' && focused('btn-controls-back'),
    'nav manette : A ouvre l\'écran visé, focus sur Retour');
  tapBtn(1);
  assert(stick.game.screen === 'menu' && focused('btn-play'),
    'nav manette : B revient au menu principal');
  // Réglages de match : gauche/droite ajuste vies et temps, focus conservé
  // malgré la reconstruction de l'écran à chaque ajustement.
  stick.settings.stocks = 3; stick.settings.time = 300;
  for (let i = 0; i < 7; i++) tapBtn(13); // play -> ... -> Réglages de match
  tapBtn(0);
  assert(stick.game.screen === 'settings' && stick.navFocus()?.index === 0,
    'nav manette : réglages ouverts, focus initial sur Vies');
  tapBtn(15); // droite
  assert(stick.settings.stocks === 4 && stick.navFocus()?.index === 0,
    `nav manette : droite ajuste les vies 3 -> 4, focus conservé (${stick.settings.stocks})`);
  tapBtn(14); // gauche
  assert(stick.settings.stocks === 3, 'nav manette : gauche réajuste les vies 4 -> 3');
  tapBtn(13); // bas : Temps
  tapBtn(15);
  assert(stick.settings.time === 420,
    `nav manette : droite ajuste le temps 5 -> 7 min (${stick.settings.time} s)`);
  tapBtn(14);
  assert(stick.settings.time === 300, 'nav manette : gauche réajuste le temps');
  tapBtn(1);
  assert(stick.game.screen === 'menu', 'nav manette : B quitte les réglages');
  // Attribution : A sur Jouer ouvre l'attribution, B retourne sans attribuer.
  frames(2);
  assert(focused('btn-play'), 'nav manette : menu, focus Jouer avant attribution');
  tapBtn(0);
  assert(stick.game.screen === 'join' && focused('btn-join-back'),
    'nav manette : attribution ouverte, focus sur Retour');
  tapBtn(1);
  assert(stick.game.screen === 'menu' && stick.input.joinState[0].source === null,
    'nav manette : B à l\'attribution retourne sans attribuer la manette');
  // Sélection : curseur du joueur manette, A verrouille, B déverrouille
  // puis retourne à l'attribution.
  stick.game.cursors = [0, 3];
  stick.input.joinState[0] = { source: 'gamepad', gamepadIndex: 0, gamepadId: pad.id, label: 'test' };
  stick.input.joinState[1] = { source: 'keyboard2', gamepadIndex: null, gamepadId: null, label: 'Clavier J2' };
  stick.openSelect(); frames(3);
  tapBtn(15);
  assert(stick.game.cursors[0] === 1 && stick.game.cursors[1] === 3,
    'nav manette : sélection, droite déplace le curseur J1 seul');
  tapBtn(0);
  assert(stick.game.locked[0] === true, 'nav manette : sélection, A verrouille');
  tapBtn(1);
  assert(stick.game.locked[0] === false && stick.game.screen === 'select',
    'nav manette : sélection, B déverrouille sans quitter');
  tapBtn(1);
  assert(stick.game.screen === 'join' && stick.input.joinState[0].source === null,
    'nav manette : sélection, B retourne à l\'attribution');
  tapBtn(1); // B attribution -> menu
  assert(stick.game.screen === 'menu', 'nav manette : B attribution vers menu');
  // Manettes : zone morte ajustable gauche/droite ; capture de remappage
  // non perturbée par la navigation (B capturé ne fait pas retour). La
  // capture lit la manette attribuée au joueur (comportement existant).
  stick.input.joinState[0] = { source: 'gamepad', gamepadIndex: 0, gamepadId: pad.id, label: 'test' };
  stick.input.setDeadzone(0, 0.18);
  stick.openGamepads(); frames(3);
  assert(stick.game.screen === 'gamepads' && stick.navFocus()?.index === 0,
    'nav manette : écran manettes, focus sur la zone morte J1');
  tapBtn(15);
  assert(Math.abs(stick.input.getDeadzone(0) - 0.19) < 1e-9
    && stick.navFocus()?.index === 0,
  `nav manette : droite ajuste la zone morte (${stick.input.getDeadzone(0).toFixed(2)})`);
  tapBtn(14);
  assert(Math.abs(stick.input.getDeadzone(0) - 0.18) < 1e-9,
    'nav manette : gauche réajuste la zone morte');
  tapBtn(13); // bas : première action remappable (Saut)
  tapBtn(0);  // A : démarre la capture
  tapBtn(1);  // B : capturé comme nouveau bouton de saut, pas un retour
  assert(stick.game.screen === 'gamepads'
    && stick.input.getGamepadMapping(0).jump === 1,
  'nav manette : capture de remappage prioritaire, B capturé sans retour');
  stick.input.resetGamepadMapping(0);
  tapBtn(1);
  assert(stick.game.screen === 'menu',
    'nav manette : B quitte l\'écran manettes hors capture');
  // Pause : focus Reprendre, bas déplace, B reprend le combat.
  reset(); frames(3);
  stick.show('pause'); frames(3);
  assert(focused('btn-resume'), 'nav manette : pause, focus initial Reprendre');
  tapBtn(13);
  assert(focused('btn-restart'), 'nav manette : pause, bas déplace le focus');
  tapBtn(1);
  assert(stick.game.screen === 'fight', 'nav manette : pause, B reprend le combat');
  // Résultat : grâce anti-martelage puis B vers le menu.
  stick.game.mode = 'match'; stick.game.tournament = null;
  el('btn-rematch').classList.remove('hidden');
  el('btn-change').classList.remove('hidden');
  stick.show('result'); frames(3);
  assert(focused('btn-rematch'), 'nav manette : résultat, focus initial Revanche');
  tapBtn(1);
  assert(stick.game.screen === 'result',
    'nav manette : résultat, B ignoré pendant la grâce anti-martelage');
  frames(25);
  tapBtn(1);
  assert(stick.game.screen === 'menu', 'nav manette : résultat, B vers le menu');
  // Navigation spatiale (géométrie posée à la main, grille 2 colonnes du
  // menu en faible hauteur) : bas suit la colonne, droite change de colonne.
  const extra = el('screen-menu').querySelector('nav').children;
  const rect = (e, left, top, width = 290) => { e._rect = { left, top, width, height: 50 }; };
  rect(el('btn-play'), 0, 0, 600);
  rect(el('btn-controls'), 0, 60); rect(el('btn-fullscreen'), 310, 60);
  rect(extra[0], 0, 120); rect(extra[1], 310, 120);
  rect(extra[2], 0, 180); rect(extra[3], 310, 180);
  rect(extra[4], 0, 240);
  stick.show('controls'); frames(2); stick.show('menu'); frames(3);
  tapBtn(13);
  assert(focused('btn-controls'), 'nav manette spatiale : bas depuis Jouer');
  tapBtn(15);
  assert(focused('btn-fullscreen'), 'nav manette spatiale : droite change de colonne');
  tapBtn(13);
  assert(extra[1].classList.contains('pad-focus'),
    'nav manette spatiale : bas suit la colonne de droite (Tournoi)');
  tapBtn(14);
  assert(extra[0].classList.contains('pad-focus'),
    'nav manette spatiale : gauche revient colonne de gauche (Entraînement)');
  for (const e of [el('btn-play'), el('btn-controls'), el('btn-fullscreen'), ...extra]) {
    delete e._rect;
  }
  // Entraînement : focus initial Lancer, sélecteur d'élément cyclé
  // gauche/droite, B retour.
  stick.game.training.playerElement = 'feu';
  stick.openTraining(); frames(3);
  assert(stick.navFocus()?.text === 'Lancer l’entraînement',
    'nav manette : entraînement, focus initial Lancer');
  tapBtn(13); tapBtn(13); // Lancer -> Retour -> premier sélecteur (bouclage)
  assert(stick.navFocus()?.index === 0 && stick.navFocus()?.value === 'feu',
    'nav manette : entraînement, bouclage vers le sélecteur d\'élément');
  tapBtn(15);
  assert(stick.game.training.playerElement === 'eau',
    'nav manette : entraînement, droite cycle l\'élément feu -> eau');
  tapBtn(14);
  assert(stick.game.training.playerElement === 'feu',
    'nav manette : entraînement, gauche cycle en sens inverse');
  tapBtn(1);
  assert(stick.game.screen === 'menu', 'nav manette : B quitte l\'entraînement');
  // Tournoi : nombre de joueurs ajustable, tableau créé à A, B abandonne.
  stick.openTournamentSetup(); frames(3);
  assert(stick.navFocus()?.text === 'Créer le tableau',
    'nav manette : tournoi, focus initial Créer le tableau');
  tapBtn(13); tapBtn(13); // Créer -> Retour -> compteur de joueurs
  assert(stick.navFocus()?.index === 0,
    'nav manette : tournoi, bouclage vers le compteur de joueurs');
  tapBtn(15);
  assert(stick.navFocus()?.index === 0,
    'nav manette : tournoi, droite ajuste le nombre de joueurs, focus conservé');
  tapBtn(14); // retour à 4 joueurs
  for (let i = 0; i < 5; i++) tapBtn(13); // compteur -> 4 sélecteurs -> Créer
  tapBtn(0);
  assert(stick.game.screen === 'tournament' && !!stick.game.tournament
    && stick.navFocus()?.text.startsWith('Lancer :'),
  'nav manette : tournoi, A crée le tableau, focus sur Lancer le match');
  tapBtn(1);
  assert(stick.game.screen === 'menu' && stick.game.tournament === null,
    'nav manette : tournoi, B abandonne vers le menu');
  // Statistiques : focus Retour, B menu.
  stick.openStats(); frames(3);
  assert(stick.navFocus()?.text === 'Retour',
    'nav manette : statistiques, focus initial Retour');
  tapBtn(1);
  assert(stick.game.screen === 'menu', 'nav manette : B quitte les statistiques');
  // Nettoyage : plus de manette, retour au combat clavier.
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => [] }, configurable: true,
  });
  reset();
}


// ---------- Branche G : attaques chargées ----------
{
  const { ELEMENTS, ELEMENT_ORDER } = await import('../src/elements.js');
  const placeG = (a, b, ax, bx) => {
    a.x = ax; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = bx >= ax ? 1 : -1;
    b.x = bx; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = ax >= bx ? 1 : -1;
  };
  assert(ELEMENT_ORDER.every(k => {
    const n = ELEMENTS[k].specials.neutral, v = n.charged;
    return v && v.name !== n.name && v.desc && v.cooldown > n.cooldown;
  }), 'G-charge : 6 variantes neutres distinctes, recharge plus longue que le neutre de base');
  assert(stick.CHARGE.neutralThreshold === 0.35 && stick.CHARGE.maxHold === 1.2,
    'G-charge : seuil variante 0,35 s, maintien maximal 1,2 s');

  // Spécial neutre Feu : tap = projectile, maintien = explosion de proximité
  {
    const [a, b] = reset('feu', 'glace'); placeG(a, b, -260, 0);
    tap('KeyG', 2); frames(12);
    assert(stick.game.projectiles.length === 1,
      'G-charge : neutre Feu tap = boule de feu (projectile)');
    frames(60);
    const tapDmg = b.percent;
    const [c, d] = reset('feu', 'glace'); placeG(c, d, -60, 0);
    key('KeyG'); frames(30); // 0,5 s > seuil 0,35 s
    assert(c.chargeState === 'variant' && d.percent === 0
      && stick.game.projectiles.length === 0 && stick.game.effects.length === 0,
      'G-charge : neutre Feu maintenu, variante en préparation, rien ne part');
    key('KeyG', false); frames(40);
    assert(d.percent >= 14 && stick.game.projectiles.length === 0,
      `G-charge : neutre Feu chargé = Explosion de braise ${d.percent.toFixed(1)}% sans projectile (tap ${tapDmg.toFixed(1)}%)`);
    // Relâche avant le seuil = neutre de base, sans délai ajouté
    const [e, f] = reset('feu', 'glace'); placeG(e, f, -260, 0);
    key('KeyG'); frames(12); key('KeyG', false); frames(4);
    assert(stick.game.projectiles.length === 1,
      'G-charge : neutre Feu relâché à 0,2 s = boule de feu de base');
    frames(60);
    assert(f.percent >= 9 && f.percent < 12,
      `G-charge : neutre court, dégâts de base (${f.percent.toFixed(1)}%)`);
  }
  // Spécial neutre Glace : tap = pic (+28 jauge), chargé = zone (+45 jauge)
  {
    const [a, b] = reset('glace', 'feu'); placeG(a, b, -200, 0);
    tap('KeyG', 2); frames(60);
    const tapGauge = b.freezeGauge;
    const [c, d] = reset('glace', 'feu'); placeG(c, d, -60, 0);
    key('KeyG'); frames(30);
    assert(c.chargeState === 'variant' && d.percent === 0,
      'G-charge : neutre Glace maintenu, variante en préparation');
    key('KeyG', false); frames(50);
    assert(d.percent >= 10 && d.freezeGauge >= 45 && tapGauge >= 25 && tapGauge < 35,
      `G-charge : Prison de givre ${d.percent.toFixed(1)}% +${d.freezeGauge.toFixed(0)} jauge (tap +${tapGauge.toFixed(0)})`);
  }
  // Légère directionnelle : retardée tant qu'on maintient, plus puissante
  {
    const [a, b] = reset('feu', 'glace'); placeG(a, b, -70, 0);
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(25);
    const tapDmg = b.percent;
    const [c, d] = reset('feu', 'glace'); placeG(c, d, -70, 0);
    key('KeyD'); key('KeyF'); frames(45); // 0,75 s de maintien
    assert(d.percent === 0 && c.attack?.charging && stick.meleeBoxOf(c) === null,
      'G-charge : forward maintenu retardé, aucune hitbox pendant la charge');
    key('KeyF', false); key('KeyD', false); frames(25);
    assert(d.percent > tapDmg + 2.5 && d.percent < 15,
      `G-charge : forward chargé ${d.percent.toFixed(1)}% > tap ${tapDmg.toFixed(1)}%`);
  }
  // Plafond ×1,6, auto-relâche ~1,2 s, clash pleine charge +1 (cap 3),
  // recovery allongée
  {
    const [a, b] = reset('feu', 'glace'); placeG(a, b, -70, 0);
    key('KeyD'); key('KeyF');
    let t = 0, clashAtHit = 0;
    while (b.percent === 0 && t < 110) {
      frames(1); t++;
      if (a.attack?.fullCharge) clashAtHit = stick.meleeClashPower(a);
    }
    const dmg = b.percent;
    key('KeyF', false); key('KeyD', false);
    assert(t >= 66 && t <= 82,
      `G-charge : auto-relâche à pleine charge après ${t} frames (~1,2 s)`);
    assert(dmg >= 15.8 && dmg < 16.4,
      `G-charge : plafond dégâts ×1,6 mesuré (${dmg.toFixed(2)}% pour 10% de base)`);
    assert(clashAtHit === 3,
      'G-charge : forward pleine charge, clash power 2 -> 3');
    let rec = 0; while (a.attack && rec < 80) { frames(1); rec++; }
    const [c, d] = reset('feu', 'glace'); placeG(c, d, -300, 200);
    key('KeyD'); tap('KeyF', 2); key('KeyD', false);
    let tapTotal = 0; while (c.attack && tapTotal < 80) { frames(1); tapTotal++; }
    assert(rec + 66 > tapTotal + 6,
      `G-charge : recovery pleine charge allongée (fin à ${rec + 66} frames vs tap ${tapTotal + 2})`);
  }
  // Annulation par coup reçu : pas de frappe, pas de charge parasite
  {
    const [a, b] = reset('feu', 'glace'); placeG(a, b, -55, 0);
    key('KeyD'); key('KeyF'); frames(30);
    assert(a.attack?.charging, 'G-charge : charge en cours avant interruption');
    tap('Numpad1', 2); frames(15);
    assert(a.percent > 0 && !a.attack,
      'G-charge : coup reçu pendant la charge = annulée sans frappe');
    key('KeyF', false); key('KeyD', false); frames(40);
    assert(b.percent === 0,
      'G-charge : relâche après annulation, aucune frappe parasite');
  }
  // Annulation bouclier puis esquive
  {
    const [a, b] = reset('feu', 'glace'); placeG(a, b, -70, 0);
    key('KeyD'); key('KeyF'); frames(30);
    key('KeyH'); frames(3);
    assert(!a.attack && b.percent === 0,
      'G-charge : bouclier pendant la charge = annulée sans frappe');
    key('KeyF', false); key('KeyD', false); frames(20);
    assert(a.shielding && b.percent === 0,
      'G-charge : bouclier levé après la vulnérabilité d\'annulation');
    key('KeyH', false); frames(30);
    assert(!a.attack && b.percent === 0,
      'G-charge : bouton maintenu après annulation, pas de charge parasite');
    const [c, d] = reset('feu', 'glace'); placeG(c, d, -70, 0);
    key('KeyD'); key('KeyF'); frames(30);
    tap('KeyR', 1); frames(4);
    assert(!c.attack && c.dodgeTime > 0,
      'G-charge : esquive pendant la charge = annulée, esquive immédiate');
    key('KeyF', false); key('KeyD', false); frames(40);
    assert(d.percent === 0, 'G-charge : esquive annule sans frappe');
  }
  // Armure Terre pendant la charge (forward armuré + variante Mur de roc)
  {
    const [a, b] = reset('terre', 'feu'); placeG(a, b, -55, 0);
    key('KeyD'); key('KeyF'); frames(30);
    tap('Numpad1', 2); frames(12);
    assert(a.percent >= 3 && a.attack?.charging,
      `G-charge : forward Terre armuré encaisse le jab en charge (${a.percent.toFixed(1)}%)`);
    key('KeyF', false); key('KeyD', false); frames(30);
    assert(b.percent > 12,
      `G-charge : forward Terre chargé frappe après armure (${b.percent.toFixed(1)}%)`);
    const [c, d] = reset('terre', 'feu'); placeG(c, d, 0, 60);
    key('KeyG'); frames(30);
    assert(c.chargeState === 'variant', 'G-charge : Mur de roc en préparation');
    tap('Numpad1', 2); frames(12);
    assert(c.percent >= 3 && c.attack && !c.attack.released,
      'G-charge : armure 8 de la variante dès le seuil, charge intacte');
    key('KeyG', false); frames(50);
    assert(d.percent >= 15,
      `G-charge : Mur de roc frappe (${d.percent.toFixed(1)}%)`);
  }
  // Jab 1 chargeable, combo conservé ; jab 2 non chargeable
  {
    const [a, b] = reset('feu', 'glace'); placeG(a, b, -45, 0);
    key('KeyF'); frames(40);
    assert(b.percent === 0 && a.attack?.charging,
      'G-charge : jab 1 maintenu retardé');
    key('KeyF', false); frames(20);
    const jab1 = b.percent;
    assert(jab1 > 3.6 && jab1 < 4.6,
      `G-charge : jab 1 chargé ${jab1.toFixed(1)}% (base 3%)`);
    tap('KeyF', 2); frames(25);
    assert(b.percent > jab1 + 2.5,
      `G-charge : combo jab 2 enchaîné après jab 1 chargé (${b.percent.toFixed(1)}%)`);
    const [c, d] = reset('feu', 'glace'); placeG(c, d, -45, 0);
    tap('KeyF', 2); frames(22);
    const afterJab1 = d.percent;
    key('KeyF'); frames(25); // jab 2 maintenu : il doit partir quand même
    assert(d.percent > afterJab1 + 2.5,
      'G-charge : jab 2 exclu de la charge, frappe bouton maintenu');
    key('KeyF', false); frames(30);
  }
  // Spécial directionnel chargé : dash retardé puis renforcé
  {
    const [a, b] = reset('feu', 'glace'); placeG(a, b, -140, 0);
    key('KeyD'); key('KeyG'); frames(50);
    assert(b.percent === 0 && a.attack?.charging && a.x < -90,
      `G-charge : dash spécial maintenu retardé (x=${a.x.toFixed(0)})`);
    key('KeyG', false); key('KeyD', false); frames(45);
    assert(b.percent > 15,
      `G-charge : dash spécial chargé ${b.percent.toFixed(1)}% (base 12%)`);
  }
  // Grab exclu : frappe bouton maintenu
  {
    const [a, b] = reset('feu', 'glace'); placeG(a, b, -45, 0);
    key('KeyE'); frames(45);
    assert(b.percent > 0,
      `G-charge : grab exclu de la charge, projection bouton maintenu (${b.percent.toFixed(1)}%)`);
    key('KeyE', false); frames(30);
  }
  // Manette : même charge via held (bouton attaque 2, stick avant)
  {
    const pad = {
      index: 0, id: 'Manette charge (Vendor: 0000 Product: 0000)',
      connected: true, mapping: 'standard', axes: [0.9, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    };
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [pad] }, configurable: true,
    });
    const [a, b] = reset('feu', 'glace'); placeG(a, b, -70, 0);
    stick.input.joinState[0] = { source: 'gamepad', gamepadIndex: 0, gamepadId: pad.id, label: 'test' };
    frames(3);
    pad.buttons[2] = { pressed: true, value: 1 };
    frames(45);
    assert(b.percent === 0 && a.attack?.charging,
      'G-charge : forward manette maintenu retardé comme au clavier');
    pad.buttons[2] = { pressed: false, value: 0 };
    pad.axes = [0, 0, 0, 0];
    frames(25);
    assert(b.percent > 12.5,
      `G-charge : forward manette chargé ${b.percent.toFixed(1)}% à la relâche`);
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [] }, configurable: true,
    });
    reset();
  }
}


// ---------- Branche hooks audio : intensité, panoramique, signatures, réglages ----------
{
  const near = (v, target) => Math.abs(v - target) < 0.01;
  // Intensité musicale : croissante avec le % max puis les vies perdues.
  {
    const [a, b] = reset('feu', 'glace'); frames(2);
    const i0 = stick.sound.getMusicIntensity();
    assert(near(i0, 0.22), `audio-hooks : intensité de départ 0,22 (${i0.toFixed(2)})`);
    b.percent = 75; frames(2);
    const i1 = stick.sound.getMusicIntensity();
    assert(near(i1, 0.46) && i1 > i0, `audio-hooks : 75 % -> intensité 0,46 (${i1.toFixed(2)})`);
    b.percent = 150; frames(2);
    const i2 = stick.sound.getMusicIntensity();
    assert(near(i2, 0.70) && i2 > i1, `audio-hooks : 150 % -> intensité 0,70 (${i2.toFixed(2)})`);
    a.stocks = 2; b.stocks = 2; frames(2); // 2 vies perdues sur 6
    const i3 = stick.sound.getMusicIntensity();
    assert(near(i3, 0.80) && i3 > i2,
      `audio-hooks : vies perdues -> intensité 0,80 (${i3.toFixed(2)})`);
    // Bornes et cas limites de la formule pure.
    const hi = stick.musicIntensityFor([
      { percent: 999, stocks: 0, dead: false }, { percent: 0, stocks: 1, dead: false }]);
    const lo = stick.musicIntensityFor([
      { percent: -50, stocks: 3, dead: false }, { percent: 0, stocks: 3, dead: false }]);
    const deadIgnored = stick.musicIntensityFor([
      { percent: 200, stocks: 3, dead: true }, { percent: 0, stocks: 3, dead: false }]);
    assert(hi <= 1 && near(hi, 0.95) && near(lo, 0.22) && near(deadIgnored, 0.22),
      `audio-hooks : intensité bornée 0..1, % du mort ignoré (${hi.toFixed(2)}/${lo.toFixed(2)})`);
    // Hors combat : retour au calme (menu et compte à rebours).
    stick.show('menu'); frames(2);
    assert(near(stick.sound.getMusicIntensity(), 0.15),
      `audio-hooks : menu = retour au calme 0,15 (${stick.sound.getMusicIntensity().toFixed(2)})`);
    stick.game.choices = ['feu', 'glace']; stick.startMatch(); frames(2);
    assert(stick.game.countdown > 0 && near(stick.sound.getMusicIntensity(), 0.15),
      'audio-hooks : compte à rebours au calme');
    reset('feu', 'glace'); frames(2);
    assert(near(stick.sound.getMusicIntensity(), 0.22),
      'audio-hooks : reprise du combat, intensité de base restaurée');
  }
  // Panoramique : signé selon la position écran, clampé à ±0,85.
  {
    reset('feu', 'glace');
    stick.game.cam.x = 0; stick.game.cam.scale = 1;
    assert(stick.panForX(0) === 0 && near(stick.panForX(-640), -0.85)
      && near(stick.panForX(640), 0.85) && near(stick.panForX(-320), -0.425)
      && near(stick.panForX(9999), 0.85) && near(stick.panForX(-9999), -0.85),
      'audio-hooks : pan centre 0, bords ±0,85, hors champ clampé');
    const [a] = stick.game.fighters; a.x = 320;
    assert(stick.panForFighter(a) > 0.4, 'audio-hooks : pan combattant à droite positif');
  }
  // Signatures élémentaires + pan des effets, via espion sur sound.play.
  {
    const calls = [];
    const origPlay = stick.sound.play.bind(stick.sound);
    stick.sound.play = (name, opts) => { calls.push({ name, pan: opts?.pan }); return true; };
    const find = (name) => calls.find(c => c.name === name);
    try {
      // Spécial Feu à gauche : signature special-feu, pan négatif, pas de générique.
      let [a, b] = reset('feu', 'glace');
      a.x = -300; b.x = 300; a.facing = 1; b.facing = -1; frames(3);
      calls.length = 0;
      tap('KeyG', 2); frames(25);
      const spec = find('special-feu');
      assert(spec && spec.pan < -0.1 && !find('explosion') && !find('projectile'),
        `audio-hooks : spécial = special-feu pan gauche (${spec?.pan.toFixed(2)})`);
      // Ultime Feu à gauche, puis à droite après reset : signe inversé.
      frames(50); // recovery du spécial écoulée (ultime non bufferisé)
      a.ultGauge = 260; calls.length = 0;
      tap('KeyT', 2); frames(5);
      const ultL = find('ult-feu');
      assert(ultL && ultL.pan < -0.1 && !find('ult'),
        `audio-hooks : ultime = ult-feu pan gauche (${ultL?.pan.toFixed(2)})`);
      [a, b] = reset('feu', 'glace');
      a.x = 300; b.x = -300; a.facing = -1; b.facing = 1; frames(3);
      a.ultGauge = 260; calls.length = 0;
      tap('KeyT', 2); frames(5);
      const ultR = find('ult-feu');
      assert(ultR && ultR.pan > 0.1, `audio-hooks : ultime à droite, pan positif (${ultR?.pan.toFixed(2)})`);
      // Impact à droite : pan sur le point d'impact (cible).
      [a, b] = reset('feu', 'glace');
      a.x = 240; b.x = 300; a.facing = 1; b.facing = -1; frames(2);
      calls.length = 0;
      tap('KeyF', 2); frames(20);
      const impact = calls.find(c => c.name === 'hit' || c.name === 'heavy');
      assert(impact && impact.pan > 0.05,
        `audio-hooks : impact pan droite (${impact?.name} ${impact?.pan.toFixed(2)})`);
      // Bouclier à droite.
      [a, b] = reset('feu', 'glace');
      a.x = 240; b.x = 300; a.facing = 1; b.facing = -1; frames(2);
      key('Numpad3'); frames(3);
      calls.length = 0;
      tap('KeyF', 2); frames(20); key('Numpad3', false);
      const shield = find('shield');
      assert(shield && shield.pan > 0.05, `audio-hooks : bouclier pan droite (${shield?.pan.toFixed(2)})`);
      // Atterrissage dur à gauche.
      [a, b] = reset('feu', 'glace');
      b.x = 320; a.x = -300; a.y = -260; a.vx = 0; a.vy = 700; a.onGround = false;
      calls.length = 0;
      frames(30);
      const land = find('land');
      assert(land && land.pan < -0.05, `audio-hooks : atterrissage pan gauche (${land?.pan.toFixed(2)})`);
      // KO à droite : pan fort, clampé.
      [a, b] = reset('feu', 'glace');
      a.x = -300; b.x = 1100; b.y = -100;
      calls.length = 0;
      frames(3);
      const ko = find('ko');
      assert(ko && ko.pan > 0.5 && ko.pan <= 0.85,
        `audio-hooks : KO pan droite clampé (${ko?.pan.toFixed(2)})`);
    } finally {
      stick.sound.play = origPlay;
    }
  }
  // Réglages volume maître / muet : souris (clic), manette (_navAdjust,
  // même chemin que gauche/droite), persistance via l'API audio.
  {
    globalThis.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; },
      setItem(k, v) { this._d[k] = v; } };
    const persisted = () => JSON.parse(
      globalThis.localStorage._d['stickman-elementaire.audio.v1']);
    // Lignes : 0 vies, 1 temps, 2 ultimes, 3 interactions, 4 overlay,
    // 5 saut au stick, 6 volume maître, 7 son activé. Re-lecture après
    // chaque ajustement : l'écran se reconstruit comme les autres réglages.
    const rowControl = (i) => byId['screen-settings'].children[2].children[i].children[1];
    stick.sound.setMasterVolume(0.8); stick.sound.setMuted(false);
    stick.openSettings(); frames(2);
    assert(stick.game.screen === 'settings'
      && rowControl(6).children[1].textContent === '80 %',
      'audio-hooks : réglage volume affiché à 80 %');
    rowControl(6).children[2].click(); // bouton + (souris/clavier)
    assert(near(stick.sound.getMasterVolume(), 0.9) && near(persisted().volume, 0.9)
      && rowControl(6).children[1].textContent === '90 %',
      `audio-hooks : volume + -> 90 % persisté (${persisted().volume})`);
    rowControl(6).children[0].click(); rowControl(6).children[0].click(); // − −
    assert(near(stick.sound.getMasterVolume(), 0.7),
      'audio-hooks : volume − − -> 70 %');
    rowControl(6)._navAdjust(1); // manette droite
    assert(near(stick.sound.getMasterVolume(), 0.8),
      'audio-hooks : volume ajustable manette droite -> 80 %');
    rowControl(6)._navAdjust(-1); // manette gauche
    assert(near(stick.sound.getMasterVolume(), 0.7),
      'audio-hooks : volume ajustable manette gauche -> 70 %');
    // Bornes 0..1 par les boutons.
    stick.sound.setMasterVolume(1); stick.openSettings();
    rowControl(6).children[2].click();
    assert(stick.sound.getMasterVolume() === 1, 'audio-hooks : volume plafonné à 100 %');
    stick.sound.setMasterVolume(0); stick.openSettings();
    rowControl(6).children[0].click();
    assert(stick.sound.getMasterVolume() === 0, 'audio-hooks : volume plancher à 0 %');
    stick.sound.setMasterVolume(0.7); stick.openSettings();
    // Muet : bascule, volume conservé, persistance.
    assert(rowControl(7).textContent === 'Activé' && !stick.sound.isMuted(),
      'audio-hooks : son activé par défaut dans les réglages');
    rowControl(7).click();
    assert(stick.sound.isMuted() && persisted().muted === true
      && near(persisted().volume, 0.7) && rowControl(7).textContent === 'Désactivé',
      'audio-hooks : muet activé, persisté, volume conservé');
    rowControl(7).click();
    assert(!stick.sound.isMuted() && persisted().muted === false,
      'audio-hooks : muet désactivé, persisté');
    // Nettoyage : état audio par défaut, plus de stockage simulé.
    stick.sound.setMasterVolume(0.8); stick.sound.setMuted(false);
    delete globalThis.localStorage;
    reset('feu', 'glace');
  }
}

// ---------- Playtest 2026-12-26 : limites élargies, knockback +10 %,
// accroupissement ----------
// Seuils KO d'éjection directe mesurés dans le moteur réel : victime
// Feu (poids de référence 1,0) lancée par la légère avant/haut de
// chaque élément, aucune entrée (pas de DI, pas de récupération) ; KO
// direct = franchissement de la limite avant redescente à hauteur de
// départ. Avant (±860/-700, knockback ×1) mesuré par la même méthode :
// avant centre moy 197,7 · avant bord moy 128,8 · haut centre moy
// 246,5 · haut plateforme haute moy 175,7.
const { ELEMENTS: EL, ELEMENT_ORDER: EL_ORDER } = await import('../src/elements.js');
{
  assert(stick.BLAST.left === -1020 && stick.BLAST.right === 1020
    && stick.BLAST.top === -840 && stick.BLAST.bottom === 680
    && stick.KNOCKBACK_MUL === 1.10,
    'blast élargies ±1020/-840/680, knockback global ×1,10');
  // Anciennes limites franchies sans KO, nouvelles limites = KO.
  for (const [x, y, alive, label] of [
    [1000, -100, true, 'x=1000 (ancienne limite 860) : vivant'],
    [1030, -100, false, 'x=1030 : KO'],
    [-1000, -100, true, 'x=-1000 : vivant'],
    [0, -820, true, 'y=-820 (ancienne limite -700) : vivant'],
    [0, -860, false, 'y=-860 : KO'],
    [0, 660, true, 'y=660 (ancienne limite 560) : vivant'],
    [0, 700, false, 'y=700 : KO'],
  ]) {
    const [, b] = reset();
    const stocks = b.stocks;
    b.x = x; b.y = y; b.vx = 0; b.vy = 0; b.onGround = false;
    frames(3);
    assert(alive ? (!b.dead && b.stocks === stocks) : (b.dead && b.stocks === stocks - 1),
      `blast : ${label}`);
  }
  // Knockback +10 % exact dans applyHit (victime Feu, poids 1,0) :
  // (0,75·400 + 6,4·100) × 1,10 = 1034 px/s ; push Eau ×1,10 aussi.
  {
    const [a, b] = reset('feu', 'feu');
    a.x = -100; b.x = 0; b.percent = 90;
    stick.applyHit(a, b, { damage: 10, knockback: 400, angle: 0, dir: 1 });
    assert(Math.abs(b.vx - 1034) < 1,
      `knockback +10 % : vx=${b.vx.toFixed(0)} px/s (avant : 940)`);
    const [c, d] = reset('eau', 'feu');
    c.x = -100; d.x = 0; d.percent = 0;
    stick.applyHit(c, d, { damage: 0, knockback: 0, angle: 0, dir: 1, push: 100 });
    assert(Math.abs(d.vx - 110) < 1, `push +10 % : vx=${d.vx.toFixed(0)} px/s`);
  }
  // Matrice des seuils KO directs, avant/après.
  const directKO = (atk, move, start, p) => {
    const [a, b] = reset(atk, 'feu');
    const def = EL[atk].lights[move];
    a.x = start.x > 0 ? -350 : 320; a.y = 0; a.facing = 1;
    b.x = start.x; b.y = start.y; b.vx = 0; b.vy = 0; b.onGround = true;
    b.percent = p - def.damage; b.invuln = 0; b.shielding = false;
    stick.applyHit(a, b, { damage: def.damage, dir: 1, push: def.push,
      knockback: def.finalKnockback ?? def.knockback,
      angle: def.finalAngle ?? def.angle, move: def.name });
    for (let i = 0; i < 240; i++) {
      frames(1);
      if (b.dead) return true;
      if (i > 10 && b.vy > 0 && b.y >= start.y) return false;
      if (b.onGround && b.hitstun <= 0) return false;
    }
    return false;
  };
  const threshold = (atk, move, start) => {
    let lo = 0, hi = 320; // directKO(lo) faux, directKO(hi) vrai
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (directKO(atk, move, start, mid)) hi = mid; else lo = mid;
    }
    return hi;
  };
  for (const [move, start, label, beforeMean, minRatio] of [
    ['forward', { x: 0, y: 0 }, 'avant centre', 197.7, 0.97],
    ['forward', { x: 420, y: 0 }, 'avant bord', 128.8, 1.05],
    ['up', { x: 0, y: 0 }, 'haut centre', 246.5, 0.97],
    ['up', { x: 0, y: -300 }, 'haut plateforme haute', 175.7, 1.05],
  ]) {
    const ps = EL_ORDER.map(atk => threshold(atk, move, start));
    const mean = ps.reduce((s, v) => s + v, 0) / ps.length;
    const table = EL_ORDER.map((atk, i) => `${atk}:${ps[i]}`).join(' ');
    assert(mean >= beforeMean * minRatio,
      `seuils KO ${label} : ${table} moy=${mean.toFixed(1)} (avant ${beforeMean})`);
    assert(Math.min(...ps) >= mean * 0.85,
      `seuils KO ${label} : aucun élément >15 % plus tôt que la moyenne (min ${Math.min(...ps)}, moy ${mean.toFixed(1)})`);
  }
  // Caméra adaptée : zoom arrière 0,40, centre autorisé jusqu'à ±760,
  // extrêmes du nouveau cadre tenus à l'écran.
  {
    const mkF = (x, y) => ({ x, y, vx: 0, vy: 0, dead: false, stocks: 3, respawn: 0 });
    const wide = stick.cameraTarget([mkF(-1000, -800), mkF(1000, 600)]);
    assert(wide.scale <= 0.40 + 1e-9 && stick.CAM.minScale === 0.40,
      `caméra : zoom arrière élargi (scale ${wide.scale.toFixed(2)})`);
    const side = stick.cameraTarget([mkF(1000, 0), mkF(1000, 0)]);
    assert(side.x > 640 && side.x <= 760,
      `caméra : centre suit la récupération lointaine (x=${side.x.toFixed(0)})`);
    const fighters = [mkF(-1000, -800), mkF(1000, 600)];
    stick.resetCamera(fighters);
    for (let i = 0; i < 180; i++) stick.updateCamera(1 / 60, fighters);
    const cam = stick.game.cam;
    const inFrame = fighters.every(f => {
      const sx = (f.x - cam.x) * cam.scale + 640;
      const sy = (f.y - cam.y) * cam.scale + 360;
      return sx >= 0 && sx <= 1280 && sy >= 0 && sy <= 720;
    });
    assert(inFrame, 'caméra : extrêmes ±1000/-800/600 tenus dans le cadre');
  }
  // Indicateur hors champ : direction + danger blast.
  {
    const cam = { x: 0, y: 0, scale: 1 };
    assert(stick.offscreenIndicator({ x: 0, y: 0, percent: 0 }, cam) === null,
      'indicateur : rien quand le combattant est dans le cadre');
    const right = stick.offscreenIndicator({ x: 1000, y: 0, percent: 120 }, cam);
    assert(right && right.x === 1240 && Math.abs(right.angle) < 0.2 && right.danger > 0.95,
      `indicateur : bord droit, direction et danger (danger ${right?.danger.toFixed(2)})`);
    const top = stick.offscreenIndicator({ x: 0, y: -800, percent: 90 }, cam);
    assert(top && top.y === 40 && Math.abs(top.angle + Math.PI / 2) < 0.2 && top.danger > 0.9,
      'indicateur : bord haut, direction et danger');
  }
}
// Accroupissement moteur.
{
  // Entrée, hurtbox mesurée, ramper, relevé rapide, course reprise.
  const [a, b] = reset();
  a.x = 0; b.x = 320;
  const standH = stick.hurtbox(a).h;
  key('KeyS'); frames(10);
  const crouchBox = stick.hurtbox(a);
  assert(a.crouching && a.state === 'crouch' && a.crouchAmount > 0.95,
    'accroupi : bas maintenu sur la principale = état crouch exposé');
  assert(standH === 92 && Math.abs(crouchBox.h - 54) < 1
    && Math.abs(crouchBox.y - (a.y - 54)) < 1 && Math.abs(a.hurtH - 54) < 1,
    `accroupi : hurtbox 92 -> ${crouchBox.h.toFixed(0)} px de haut, sommet à y-54`);
  const x0 = a.x;
  key('KeyD'); frames(30);
  assert(a.crouching && Math.abs(a.vx) <= 60 && a.x - x0 > 10 && a.x - x0 < 45
    && a.dashTime === 0,
    `accroupi : ramper plafonné (vx=${a.vx.toFixed(0)}, +${(a.x - x0).toFixed(0)} px en 0,5 s, pas de dash)`);
  key('KeyD', false); key('KeyS', false); frames(4);
  assert(!a.crouching && a.crouchAmount === 0 && a.state !== 'crouch',
    'accroupi : relâcher bas = relevé complet en 4 frames');
  key('KeyD'); frames(20); key('KeyD', false);
  assert(a.vx > 250, `accroupi : course reprise sans lag après relevé (vx=${a.vx.toFixed(0)})`);
  // Attaque bas depuis l'accroupi.
  const [c, d] = reset();
  c.x = 0; d.x = 55; c.facing = 1;
  key('KeyS'); frames(8);
  assert(c.crouching, 'accroupi : posture avant attaque bas');
  tap('KeyF', 2);
  assert(c.attack?.key === 'down', 'accroupi : bas+attaque = attaque bas');
  frames(25); key('KeyS', false);
  assert(d.percent > 0, `accroupi : attaque bas touche (${d.percent.toFixed(0)}%)`);
  // Plateforme fine : descente prioritaire, bas maintenu sans
  // enchaînement ni accroupissement sur la fine, accroupi une fois
  // posé sur la principale.
  const [e, f] = reset();
  f.x = 320; e.x = 20; e.y = -300; e.vx = 0; e.vy = 0; e.onGround = true; frames(3);
  key('KeyS'); key('KeyD'); frames(5);
  assert(!e.onGround && !e.crouching, 'accroupi : bas franc sur fine = descente, pas accroupi');
  for (let i = 0; i < 90 && !e.onGround; i++) frames(1);
  key('KeyD', false); frames(35);
  assert(e.onGround && e.y === -150 && !e.crouching && !e.attack,
    'accroupi : bas maintenu sur fine = ni enchaînement ni accroupi');
  key('KeyS', false); frames(3);
  key('KeyS'); frames(2);
  assert(!e.onGround, 'accroupi : ré-appui bas sur fine redescend');
  for (let i = 0; i < 90 && !e.onGround; i++) frames(1);
  frames(15);
  assert(e.onGround && e.y === 0 && e.crouching,
    'accroupi : bas maintenu après descente = accroupi sur la principale');
  key('KeyS', false); frames(5);
  // Pas en l'air, pas en hitstun, bouclier prioritaire.
  const [g, h] = reset();
  h.x = 320; g.x = 0; g.y = -220; g.vy = 0; g.onGround = false;
  key('KeyS'); frames(5);
  assert(!g.onGround && !g.crouching, 'accroupi : jamais en l\'air');
  key('KeyS', false); frames(60);
  g.x = 0; g.y = 0; g.vx = 0; g.onGround = true; frames(3);
  key('KeyS'); frames(8);
  assert(g.crouching, 'accroupi : posture avant coup reçu');
  stick.applyHit(h, g, { damage: 5, knockback: 300, angle: 40, dir: -1 });
  assert(!g.crouching && g.crouchAmount === 0 && g.hitstun > 0,
    'accroupi : coup reçu déplie net, pas d\'accroupi en hitstun');
  frames(5);
  assert(!g.crouching, 'accroupi : bas maintenu en hitstun/chute = pas accroupi');
  key('KeyS', false);
  const [i, j] = reset();
  j.x = 320; i.x = 0;
  key('KeyS'); key('KeyH'); frames(10);
  assert(i.shielding && !i.crouching, 'accroupi : bouclier prioritaire sur bas maintenu');
  key('KeyH', false); frames(6);
  assert(i.crouching, 'accroupi : bouclier relâché, bas maintenu = accroupi');
  key('KeyS', false); frames(5);
  // La hurtbox réduite passe sous l'attaque haut adverse (debout : touché).
  const [k, l] = reset('feu', 'glace');
  k.x = -17; l.x = 17; k.facing = 1;
  key('KeyW'); tap('KeyF', 2); key('KeyW', false); frames(25);
  assert(l.percent > 0, `accroupi : debout, l'attaque haut touche (${l.percent.toFixed(0)}%)`);
  const [m, n] = reset('feu', 'glace');
  m.x = -17; n.x = 17; m.facing = 1;
  key('ArrowDown'); frames(10);
  assert(n.crouching, 'accroupi : J2 flèche bas maintenue = accroupi');
  key('KeyW'); tap('KeyF', 2); key('KeyW', false); frames(25);
  assert(n.percent === 0, 'accroupi : hurtbox 54 px passe sous l\'attaque haut');
  key('ArrowDown', false); frames(5);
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
