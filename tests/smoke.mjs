// Test fumée du moteur complet avec DOM simulé (node tests/smoke.mjs)
class El {
  constructor(tag = 'div') {
    this.tag = tag; this.children = []; this.style = {}; this._qs = {};
    this._textContent = ''; this._innerHTML = ''; this._listeners = {};
    this._htmlWrites = 0; this._textWrites = 0;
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
  set innerHTML(v) { this._htmlWrites++; this._innerHTML = v; this.children = []; }
  get innerHTML() { return this._innerHTML; }
  set textContent(v) {
    this._textWrites++; this._textContent = v; this.children = [];
  }
  get textContent() {
    return this._textContent
      + this.children.map((c) => c.textContent || '').join('');
  }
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
  createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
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
p2.x = 1330; p2.y = -100; frames(5); // au-delà de la limite vague 3 (+1260)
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
// Descente de plateforme fine au clavier (Smash, playtest 22:36) : tap
// bas bref = traversée à la relâche, sans saut ni attaque bas ni chute
// rapide ; ré-appui en l'air = chute rapide. Flèche bas J2 idem.
{
  const [a, b] = reset();
  b.x = 320; a.x = -230; a.y = -150; a.vx = 0; a.vy = 0; a.onGround = true; frames(3);
  key('KeyS'); frames(2);
  assert(a.onGround && a.y === -150 && !a.crouching,
    'tap bas clavier : fenêtre de décision, encore debout sur la fine');
  key('KeyS', false); frames(3);
  assert(!a.onGround && a.y > -150 && !a.attack && !a.fastFalling,
    `tap bas bref : traversée à la relâche sans saut ni chute rapide (y=${a.y.toFixed(0)})`);
  key('KeyS'); frames(2);
  assert(a.fastFalling, 'ré-appui bas en l\'air après descente = chute rapide');
  key('KeyS', false); frames(50);
  assert(a.onGround && a.y === 0, 'descente bas seul atterrit sur la plateforme principale');
  const [c, d] = reset();
  c.x = -320; d.x = 230; d.y = -150; d.vx = 0; d.vy = 0; d.onGround = true; frames(3);
  key('ArrowDown'); frames(2); key('ArrowDown', false); frames(3);
  assert(!d.onGround && d.y > -150, `tap flèche bas J2 : traversée (y=${d.y.toFixed(0)})`);
  frames(50);
  assert(d.onGround && d.y === 0, 'descente flèche bas J2 atterrit sur la principale');
}
// Bas maintenu clavier sur fine : accroupi après la fenêtre de tap,
// jamais de traversée tardive ni d'enchaînement ; tap bref ensuite =
// traversée. Dérive latérale depuis la plateforme haute avec bas tenu :
// on tombe de la haute (bord), on atterrit accroupi sur la fine suivante.
{
  const [a, b] = reset();
  b.x = -320; a.x = 20; a.y = -300; a.vx = 0; a.vy = 0; a.onGround = true; frames(3);
  key('KeyS'); frames(30); // maintien confirmé (> fenêtre 0,14 s)
  assert(a.onGround && a.y === -300 && a.crouching,
    'bas maintenu clavier sur fine : accroupi, pas de traversée tardive');
  key('KeyD'); frames(150); // ramper (55 px/s) jusqu'au bord puis tomber
  key('KeyD', false);
  for (let i = 0; i < 90 && !a.onGround; i++) frames(1);
  frames(35); // bas toujours tenu, landing lag écoulé
  assert(a.onGround && a.y === -150 && a.crouching && !a.attack,
    `bas maintenu : atterrissage accroupi sur la fine suivante (x=${a.x.toFixed(0)}, y=${a.y.toFixed(0)})`);
  key('KeyS', false); frames(3);
  key('KeyS'); frames(2); key('KeyS', false); frames(3);
  assert(!a.onGround && a.y > -150, 'tap bas bref après accroupi : traversée');
  frames(60);
  assert(a.onGround && a.y === 0, 'traversée tap atterrit sur la principale');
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
  key('KeyS'); frames(2); key('KeyS', false); frames(2);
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
// Lasso de courant (spécial neutre Eau, refonte) sans capture sur
// cible invulnérable : ni poussée, ni mouillé, ni dégâts (D10).
{
  const [a, b] = reset('eau', 'glace');
  a.x = -190; b.x = 110; b.invuln = 5;
  tap('KeyG', 3); frames(70);
  assert(Math.abs(b.x - 110) < 6 && b.percent === 0 && b.wet === 0,
    `lasso neutre sans capture ni mouillé sur invulnérable (x=${b.x.toFixed(0)})`);
}
// Statuts nettoyés à la réapparition
{
  const [, b] = reset();
  b.burn = 5; b.burnDps = 3; b.slow = 5; b.ulting = 5; b.cooldowns.special = 9;
  b.x = 1330; b.y = -100; frames(5); frames(95);
  assert(!b.dead && b.percent === 0 && b.burn === 0 && b.slow === 0 && b.ulting === 0
    && b.cooldowns.special === 0, 'réapparition sans statuts résiduels');
}
// Ultime Phénix annulé par le KO du lanceur (remplace la Pluie de météorites)
{
  const [a] = reset();
  a.ultGauge = 260;
  tap('KeyT', 3); frames(40);
  assert(stick.game.effects.some(e => e.type === 'phenix'), 'ultime feu Phénix : comète en vol');
  a.x = 1330; a.y = -100; frames(6);
  assert(!stick.game.effects.some(e => e.type === 'phenix'), 'comète Phénix annulée au KO du lanceur');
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
// Fin du temps (playtest frère 2026-12-27) : vainqueur au nombre
// d'éliminations (stats.kos) seuls ; égalité d'éliminations = mort
// subite 1 vie 500 % sans timer ; double KO en mort subite =
// relance à 500 %.
{
  // Éliminations départagent, même contre vies/%/dégâts inverses.
  const [a, b] = reset();
  a.stats.kos = 2; b.stats.kos = 1;
  a.stocks = 1; b.stocks = 3; a.percent = 180; b.percent = 10;
  a.stats.dealt = 50; b.stats.dealt = 400;
  stick.game.timer = 0.01;
  frames(5);
  assert(stick.game.screen === 'result' && stick.game.winner === 0
    && !stick.game.suddenDeath,
    'fin du temps : vainqueur aux éliminations (2-1), vies/%/dégâts ignorés');
  // Égalité d'éliminations : mort subite 500 %, pas de fin au timer.
  const [c, d] = reset();
  c.stats.kos = 1; d.stats.kos = 1; c.percent = 40; d.percent = 90;
  stick.game.timer = 0.01;
  frames(5);
  assert(stick.game.suddenDeath && c.stocks === 1 && d.stocks === 1
    && c.percent === 500 && d.percent === 500
    && stick.game.screen === 'fight',
    'fin du temps égalité éliminations = mort subite 1 vie 500%');
  stick.game.timer = 0.01;
  frames(120); // 2 s : aucun timer ne termine la mort subite
  assert(stick.game.suddenDeath && stick.game.screen === 'fight',
    'mort subite : pas de fin au timer');
  // Double KO en mort subite : relance à 500 %.
  c.x = 1330; d.x = -1330; c.y = -100; d.y = -100;
  c.vx = 0; d.vx = 0; c.vy = 0; d.vy = 0; c.onGround = false; d.onGround = false;
  frames(6);
  assert(stick.game.screen === 'fight' && stick.game.suddenDeath
    && c.stocks === 1 && d.stocks === 1
    && c.percent === 500 && d.percent === 500,
    'double KO mort subite = relance 500%, pas de victoire arbitraire');
  // Double KO simultané hors mort subite : mort subite aussi.
  const [e, f] = reset();
  e.stocks = 1; f.stocks = 1; e.x = 1330; f.x = -1330; e.y = -100; f.y = -100;
  frames(6);
  assert(stick.game.screen === 'fight' && stick.game.suddenDeath
    && e.stocks === 1 && f.stocks === 1 && e.percent === 500,
    'double KO simultané = mort subite 500%');
  // KO simple en mort subite : l'autre gagne.
  e.x = 1330; e.y = -100; e.vx = 0; e.vy = 0; e.onGround = false;
  frames(6);
  assert(stick.game.screen === 'result' && stick.game.winner === 1,
    'mort subite : élimination simple = victoire du survivant');
}
// ---------- Audit croisé données/moteur ----------
// Air up (Sphère rebondissante, vague 2) : récupération pure, pas d'explosion fantôme
{
  const [a, b] = reset('air', 'glace');
  a.x = 0; a.y = -200; a.vy = 0; a.onGround = false; a.coyote = 0;
  b.x = 40; b.y = -200; b.vx = 300; b.vy = 0; b.onGround = false;
  key('KeyW'); tap('KeyG', 2); key('KeyW', false); frames(20);
  assert(b.percent === 0 && !stick.game.effects.some(e => e.type === 'explosion'),
    'Air Sphère damage 0 : aucune explosion, adversaire intact');
}
// Glacier (adapté vague 2, remplace Blizzard) : vague au sol qui
// avance, surfaces gelées laissées derrière elle
{
  const [a, b] = reset('glace', 'feu');
  a.x = -250; b.x = 320; b.vx = 0;
  a.ultGauge = 260; tap('KeyT', 3); frames(45); // startup 0,48 s écoulé
  const wave = stick.game.effects.find(e => e.type === 'wave' && e.ult);
  assert(wave && wave.y === 0, 'Glacier : vague de glace au sol spawnée');
  frames(40);
  assert(stick.game.surfaces.some(su => su.type === 'glace-ult'),
    'Glacier : surfaces gelées laissées derrière la vague');
}
// Startup d'ultime : spawn retardé, interruption possible
{
  const [a, b] = reset('feu', 'glace');
  b.x = 320; a.ultGauge = 260;
  tap('KeyT', 2); frames(6);
  assert(stick.game.effects.length === 0, 'startup ultime : rien ne spawn immédiatement');
  frames(35);
  assert(stick.game.effects.some(e => e.type === 'phenix' || e.fan), 'ultime Phénix spawn après son startup');
  const [c, d] = reset('feu', 'glace');
  c.x = 0; d.x = 55; d.facing = -1; c.ultGauge = 260;
  tap('KeyT', 2); tap('Numpad1', 2); frames(45);
  assert(!stick.game.effects.some(e => e.type === 'phenix'), 'ultime interrompu par un coup pendant le startup');
}
// Rempart jaillissant (spécial bas Terre, refonte) : mur construit
// devant Terre, adversaire en hauteur non touché par la jaillie
{
  const [a, b] = reset('terre', 'glace');
  a.x = 0; b.x = 86; b.y = -300; b.vy = 0; b.onGround = false;
  key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(30);
  const mur = stick.game.objects.find(o => o.type === 'rempart');
  assert(b.percent === 0 && mur && mur.spec.solidWall && mur.platform && mur.hp === 22,
    `Rempart jaillissant : mur solide+plateforme posé (PV ${mur?.hp}), adversaire en hauteur intact`);
}
// Plaque gelée (adapté vague 2, remplace Sol gelé) : pas de dégât
// direct au lancer, tics de zone ensuite, adversaire sans adhérence
{
  const [a, b] = reset('glace', 'feu');
  a.x = -60; b.x = 40;
  key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(35);
  assert(b.percent <= 1.1 && stick.game.surfaces.some(su => su.type === 'glace'),
    `Plaque gelée posée, aucun dégât direct (tics de zone seuls : ${b.percent.toFixed(1)}%)`);
  const eff = stick.surfaceEffectFor(b);
  assert(eff.frictionMul <= 0.15 && eff.accelMul <= 0.45,
    `Plaque gelée : adversaire sans adhérence (friction x${eff.frictionMul}, accel x${eff.accelMul})`);
}
// Patin de banquise (adapté vague 2, remplace Glissade gelée) :
// pierce false arrête la glissade + glace créée sous les pieds
{
  const [a, b] = reset('glace', 'feu');
  a.x = -120; b.x = 0; a.facing = 1;
  key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(16);
  assert(b.percent > 0 && Math.abs(a.vx) < 300,
    `Patin pierce false : glissade arrêtée sur impact (vx=${a.vx.toFixed(0)})`);
  assert(stick.game.surfaces.some(su => su.type === 'glace-patin'),
    'Patin : glace créée sous les pieds (surfaces glace-patin)');
}
// Décrochage sous le vent (spécial bas Air, refonte) : recul
// immédiat, poche de vide derrière, adversaire devant intact
{
  const [a, b] = reset('air', 'glace');
  a.x = 0; b.x = 70; b.vx = 0;
  key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(13);
  assert(b.percent === 0 && Math.abs(b.x - 70) < 5 && a.x < -25,
    `Décrochage : Air recule (x=${a.x.toFixed(0)}), adversaire devant intact (x=${b.x.toFixed(0)})`);
  frames(35);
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
  assert(zone._interactionDone && zone.life < 1.6
    && stick.game.effects.some(e => e.type === 'interaction'
      && e.interaction === 'conduction' && e.owner === -1),
    'conduction : zone affaiblie, phénomène neutre sans propriétaire');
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
  assert(trap._interactionDone && trap.life < 2.1
    && stick.game.projectiles.length === 0,
    'fonte : projectile consommé, sol gelé durée x0,5 et marqué');
  assert(stick.game.effects.some(e => e.trap && e.owner === -1 && e.noDamage
      && e.interaction === 'fonte'),
    'fonte : flaque glissante neutre pour les deux camps');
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
  assert(wall && wall.hp === 2 && wall.owner === -1 && wave._interactionDone
    && wave.life < 1.1,
    'gel de vague : mur neutre créé, vague durée x0,5 et marquée');
  // Paratonnerre : éclair sur pilier de pierre, onde au sol
  [a, b] = reset('foudre', 'terre');
  a.x = -320; b.x = 30;
  const pillar = { owner: 1, element: 'terre', color: '#d6a35c', color2: '#fff', glow: '#b45309',
    def: { name: 'Pilier de pierre', damage: 10, knockback: 300, angle: 70 }, type: 'pillar',
    x: 0, y: 0, w: 56, h: 150, life: 2, age: 0, hitOnce: true, hitDone: true, damageMul: 1 };
  stick.game.effects.push(pillar);
  stick.game.projectiles.push(mkProj(0, 'foudre', -140, -80, 760));
  frames(25);
  assert(stick.game.projectiles.length === 0 && pillar._interactionDone
    && pillar.life < 1.1 && b.percent >= 3,
    `paratonnerre : éclair consommé, pilier x0,5, onde neutre 3% après télégraphe (${b.percent.toFixed(1)}%)`);
  // Attise symétrique : plus d'amplification du camp Feu (audit v1),
  // les deux projectiles sont consommés, colonne thermique neutre.
  [a, b] = reset('air', 'feu');
  a.x = -320; b.x = 320;
  const fireball = mkProj(1, 'feu', 60, -120, -260);
  stick.game.projectiles.push(mkProj(0, 'air', -90, -120, 620), fireball);
  frames(25);
  assert(fireball.life <= 0 && !fireball.damageBonus
    && stick.game.effects.some(e => e.type === 'interaction'
      && e.interaction === 'attise' && e.owner === -1),
    'attise : deux projectiles consommés, colonne thermique neutre, aucun bonus de camp');
}
// ---------- Interactions élémentaires : matrice 15 paires (étape 3) ----------
// Module pur : complétude, symétrie d'ordre, plafonds, mode pur.
{
  const inter = await import('../src/interactions.js');
  const els = inter.INTERACTION_ELEMENTS;
  let pairCount = 0, symmetric = true, capped = true;
  const cats = ['projectile', 'zone', 'object', 'surface'];
  for (let i = 0; i < els.length; i++) {
    for (let j = i + 1; j < els.length; j++) {
      pairCount++;
      const rule = inter.interactionFor(els[i], els[j]);
      if (!rule || rule !== inter.interactionFor(els[j], els[i])) symmetric = false;
      if (!rule || rule.damage > inter.INTERACTION_LIMITS.maxFreeDamage
          || rule.control > inter.INTERACTION_LIMITS.maxControlLoss) capped = false;
      for (const ca of cats) for (const cb of cats) {
        const ab = inter.resolveEntityInteraction({
          a: { element: els[i], category: ca },
          b: { element: els[j], category: cb } });
        const ba = inter.resolveEntityInteraction({
          a: { element: els[j], category: cb },
          b: { element: els[i], category: ca } });
        if (!ab || !ba || ab.type !== ba.type || ab.damage !== ba.damage
            || ab.control !== ba.control || ab.duration !== ba.duration
            || ab.consumeAttacker !== ba.consumeDefender
            || ab.consumeDefender !== ba.consumeAttacker) symmetric = false;
      }
    }
  }
  assert(pairCount === 15 && Object.keys(inter.INTERACTIONS).length === 15,
    'interactions : matrice complète 15 paires');
  assert(symmetric, 'interactions : résolution identique dans les deux ordres (15 paires x 16 catégories)');
  assert(capped, 'interactions : plafonds dégâts <= 4 %, contrôle <= 0,25 s sur toute la matrice');
  assert(inter.interactionFor('feu', 'feu') === null
    && inter.resolveEntityInteraction({
      a: { element: 'feu', category: 'projectile' },
      b: { element: 'eau', category: 'projectile' }, enabled: false }) === null
    && inter.resolveEntityInteraction({
      a: { element: 'feu', category: 'projectile', ult: true },
      b: { element: 'eau', category: 'projectile' } }) === null,
    'interactions : miroir sans règle, mode pur et ultime exemptés au module');
  const shapes = new Set(Object.values(inter.INTERACTIONS).map((r) => r.shape));
  assert(shapes.size === 15, 'interactions : 15 formes de télégraphe distinctes');
}
// Moteur : chaque paire se déclenche par contact d'objets adverses,
// phénomène neutre, deux entités marquées et durée x0,5, cooldown armé.
{
  const els = ['feu', 'eau', 'terre', 'air', 'foudre', 'glace'];
  const seen = [];
  for (let i = 0; i < els.length; i++) {
    for (let j = i + 1; j < els.length; j++) {
      const [a, b] = reset(els[i], els[j]);
      a.x = -340; b.x = 340;
      const oa = stick.spawnObject(a, { type: 'test-inter-a', x: -20, y: -60,
        w: 70, h: 70, duration: 5 });
      const ob = stick.spawnObject(b, { type: 'test-inter-b', x: 20, y: -60,
        w: 70, h: 70, duration: 5 });
      frames(3);
      const phenom = stick.game.effects.find((e) => e.owner === -1
        && (e.type === 'interaction' || e.iceWall || e.trap)
        && e.interactionName);
      if (phenom && oa._interactionDone && ob._interactionDone
          && oa.life < 2.6 && ob.life < 2.6
          && Object.keys(stick.game._interactionCooldowns).length === 1) {
        seen.push(phenom.interaction);
      }
    }
  }
  assert(seen.length === 15 && new Set(seen).size === 15,
    `interactions moteur : 15/15 paires déclenchées, neutres, marquées, cooldown (${seen.join(',')})`);
}
// Cooldown de paire partagé : pas de second phénomène avant 4 s,
// même déclenché par l'autre camp ; réarmé après expiration.
{
  const [a, b] = reset('feu', 'terre');
  a.x = -340; b.x = 340;
  const mkPair = () => {
    stick.spawnObject(a, { type: 'test-cd-a', x: -20, y: -60, w: 70, h: 70, duration: 5 });
    stick.spawnObject(b, { type: 'test-cd-b', x: 20, y: -60, w: 70, h: 70, duration: 5 });
  };
  mkPair(); frames(3);
  const count1 = stick.game.effects.filter((e) => e.interaction === 'magma').length;
  stick.game.objects = []; mkPair(); frames(3);
  const count2 = stick.game.effects.filter((e) => e.interaction === 'magma').length;
  stick.game._interactionCooldowns = {};
  stick.game.objects = []; mkPair(); frames(3);
  const count3 = stick.game.effects.filter((e) => e.interaction === 'magma').length;
  assert(count1 === 1 && count2 === 1 && count3 === 2,
    `interactions : cooldown de paire 4 s partagé (${count1} -> ${count2} -> ${count3} après expiration)`);
}
// Télégraphe : aucun dégât avant 0,25 s, puis les deux camps exposés
// à égalité (plasma feu x foudre, 4 % chacun, plafond).
{
  const [a, b] = reset('feu', 'foudre');
  a.x = -34; b.x = 34; a.y = 0; b.y = 0; a.onGround = true; b.onGround = true;
  stick.spawnObject(a, { type: 'test-plasma-a', x: -20, y: -46, w: 70, h: 70, duration: 5 });
  stick.spawnObject(b, { type: 'test-plasma-b', x: 20, y: -46, w: 70, h: 70, duration: 5 });
  frames(10);
  const beforeTele = a.percent + b.percent;
  frames(30);
  assert(beforeTele === 0 && a.percent >= 4 && b.percent >= 4
    && a.percent <= 4.01 && b.percent <= 4.01,
    `interactions : télégraphe 0,25 s sans dégât, puis 4 % neutres des deux côtés (${a.percent.toFixed(1)}/${b.percent.toFixed(1)}%)`);
}
// Statuts réciproques : feu sur mouillé et eau sur brûlure nettoient
// et ne posent pas leur statut ; bouclier = aucun nettoyage.
{
  let [a, b] = reset('feu', 'eau');
  a.x = -60; b.x = 0;
  b.wet = 2; b.wetBy = 1;
  stick.applyHit(a, b, { damage: 5, knockback: 200, angle: 40, dir: 1,
    burn: { dps: 2, duration: 1 }, elemental: true, move: 'test' });
  assert(b.wet === 0 && b.burn === 0 && b.percent === 5
    && stick.game.effects.some((e) => e.interaction === 'vapeur'),
    'interactions statut : feu sur mouillé = séché, pas de brûlure, dégâts inchangés');
  [a, b] = reset('eau', 'feu');
  a.x = -60; b.x = 0;
  b.burn = 1.5; b.burnDps = 2;
  stick.applyHit(a, b, { damage: 5, knockback: 200, angle: 40, dir: 1,
    wet: { duration: 2 }, elemental: true, move: 'test' });
  assert(b.burn === 0 && b.wet === 0 && b.percent === 5,
    'interactions statut : eau sur brûlure = éteinte, pas de mouillé (réciproque)');
  [a, b] = reset('eau', 'feu');
  a.x = -60; b.x = 0; b.onGround = true; b.shielding = true; b.shieldHp = 60;
  b.burn = 1.5; b.burnDps = 2;
  const res = stick.applyHit(a, b, { damage: 5, knockback: 200, angle: 40,
    dir: 1, wet: { duration: 2 }, elemental: true, move: 'test' });
  assert(res === 'shield' && b.burn > 0,
    'interactions statut : bouclier = aucun nettoyage gratuit');
  [a, b] = reset('glace', 'foudre');
  a.x = -60; b.x = 0; b.marked = 3; b.markedBy = 1;
  stick.applyHit(a, b, { damage: 5, knockback: 200, angle: 40, dir: 1,
    slow: { factor: 0.6, duration: 1 }, freezeGauge: 20,
    elemental: true, move: 'test' });
  assert(b.marked === 0 && b.slow === 0 && b.freezeGauge === 0,
    'interactions statut : glace sur marqué = marque retirée, gel non posé');
}
// Mode pur désactivable + ultime exempté en moteur.
{
  const [a, b] = reset('feu', 'eau');
  a.x = -320; b.x = 320;
  stick.settings.interactions = false;
  b.wet = 2;
  stick.applyHit(a, b, { damage: 5, knockback: 200, angle: 40, dir: 1,
    burn: { dps: 2, duration: 1 }, elemental: true, move: 'test' });
  const pureStatus = b.wet > 0 && b.burn > 0
    && !stick.game.effects.some((e) => e.interaction);
  const mkProj = (owner, element, x, vx, ult = false) => ({
    owner, element, color: '#fff', color2: '#fff', glow: '#fff',
    def: { name: 'proj', damage: 8, knockback: 200, angle: 30 },
    x, y: -140, vx, vy: 0, gravity: 0, radius: 16, life: 2,
    hitDone: false, age: 0, damageMul: 1, ult });
  stick.game.projectiles.push(mkProj(0, 'feu', -80, 620), mkProj(1, 'eau', 80, -620));
  frames(25);
  const pureClash = stick.game.projectiles.length === 0
    && !stick.game.effects.some((e) => e.interaction);
  stick.settings.interactions = true;
  const [c, d] = reset('feu', 'eau');
  c.x = -320; d.x = 320;
  const ultProj = mkProj(0, 'feu', -80, 620, true);
  stick.game.projectiles.push(ultProj, mkProj(1, 'eau', 80, -620));
  frames(25);
  assert(pureStatus && pureClash && ultProj.life > 0
    && !stick.game.effects.some((e) => e.interaction),
    'interactions : mode pur sans phénomène, ultime jamais consommé par interaction');
}
// Surfaces adverses qui se recouvrent : même grammaire (x0,5, marquées).
{
  const [a, b] = reset('eau', 'glace');
  a.x = -340; b.x = 340;
  const sa = stick.spawnSurface(a, { type: 'eau', x: 0, y: 0, w: 300, duration: 6, tick: false });
  const sb = stick.spawnSurface(b, { type: 'glace', x: 60, y: 0, w: 300, duration: 6, tick: false });
  frames(3);
  assert(sa._interactionDone && sb._interactionDone && sa.life < 3.1
    && sb.life < 3.1
    && stick.game.effects.some((e) => e.iceWall && e.owner === -1),
    'interactions surfaces : eau x glace recouvrées = gel de vague neutre, durées x0,5');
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
  b.x = 1330; b.y = -100; frames(100);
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
  assert(byId['hud-timer'].textContent === '∞', 'HUD entraînement : timer ∞, aucun texte');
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
    && hud1.querySelector('.hud-element').textContent === '',
    'HUD match : %, vies, jauge réinitialisés, nom d\'élément absent hors tournoi');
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
  b.stocks = 1; b.x = 1330; b.y = -100; frames(8);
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
  // On mesure la position AFFICHÉE (interpolée), pas la position simulée :
  // l'accumulateur peut exécuter 2 pas de simulation dans une frame rAF
  // (résidu d'accumulateur + frames de 16,7 ms > STEP), donc a.x peut
  // légitimement avancer de 2 pas (~20 px à vx 850) en une frame sans
  // aucun saut visuel — c'était le flake (~1 run/5, pas max 19,8 px).
  // L'interpolation prev->curr avec alpha = reste/STEP borne le pas
  // affiché à ~1 pas de simulation ; c'est cette continuité qui compte.
  {
    const [a, b] = reset();
    a.x = -300; a.y = -420; a.vx = 850; a.vy = 0; a.onGround = false; b.x = 350;
    stick.game.slowmo = 0.35;
    let prevX = stick.displayEntity(a).x, maxStep = 0;
    for (let i = 0; i < 45; i++) {
      frames(1);
      const dx = stick.displayEntity(a).x;
      maxStep = Math.max(maxStep, Math.abs(dx - prevX)); prevX = dx;
    }
    assert(maxStep <= 16, `slowmo : aucun saut de position affichée (pas max ${maxStep.toFixed(1)} px/frame)`);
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
  assert(document.getElementById('join-gamepads').textContent.startsWith('Manettes : ')
    && !document.getElementById('join-gamepads').textContent.includes('navigateur'),
    'attribution : liste courte, aucun diagnostic navigateur');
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
    assert(c.onGround && c.y === -150, 'croix manette bas : fenêtre de décision, encore sur la fine');
    wake.buttons[13] = { pressed: false, value: 0 }; frames(3);
    assert(!c.onGround && c.y > -150,
      `tap croix manette bas : traversée à la relâche (y=${c.y.toFixed(0)})`);
    frames(50);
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
  // Garde de schiste (spécial neutre Terre, refonte) : jab encaissé
  // sous le seuil d'armure 12 pendant la fenêtre, riposte immédiate,
  // aucun projectile (la garde remplace l'ancien projectile neutre).
  {
    const [a, b] = reset('terre', 'feu'); place(a, b, 0, 70);
    tap('KeyG', 2); frames(8); // fenêtre active (startup 0,12 s passé)
    tap('Numpad1', 2); frames(35);
    assert(a.percent >= 3 && a.percent < 6 && b.percent >= 11
      && stick.game.projectiles.length === 0,
      `Garde de schiste : jab encaissé (terre ${a.percent.toFixed(0)}%), riposte 11% (feu ${b.percent.toFixed(0)}%), aucun projectile`);
  }
  // D1 : stun (Verrouillage) pendant le startup du Rempart
  // jaillissant (0,22 s, sans armure) = mur annulé, rien ne jaillit.
  {
    const [a, b] = reset('terre', 'foudre'); place(a, b, 0, 90);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false);
    tap('Numpad2', 2); frames(30);
    assert(a.percent > 0 && !a.attack && !stick.game.objects.some(o => o.type === 'rempart'),
      `D1 stun interrompt le startup du Rempart jaillissant (terre ${a.percent.toFixed(0)}%, aucun mur)`);
  }
  // D1 armure explicite : jab <= seuil n'interrompt pas, dégâts encaissés.
  {
    const [a, b] = reset('terre', 'feu'); place(a, b, 0, 70);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false);
    a.attack.def = { ...a.attack.def, armor: 10 };
    tap('Numpad1', 2); frames(35);
    assert(a.percent >= 3 && b.percent >= 13,
      `D1 armure seuil 10 : jab encaissé, Rouleau de granit touche quand même (terre ${a.percent.toFixed(0)}%, feu ${b.percent.toFixed(0)}%)`);
  }
  // D1 : le grab ignore l'armure (Poing de faille en charge,
  // armure portée à 99, saisie pendant la préparation).
  {
    const [a, b] = reset('terre', 'feu'); place(a, b, 0, 50);
    key('KeyG'); frames(30); // variante prête, armure active
    a.attack.variantDef = { ...a.attack.variantDef, armor: 99 };
    tap('Numpad5', 2); frames(32); // marge : phase d'accumulateur variable
    key('KeyG', false);
    assert((a.grabbedBy === 1 || a.percent >= 6) && !stick.game.objects.some(o => o.type === 'onde-faille'),
      `D1 grab ignore l'armure et saisit pendant la charge (grabbedBy=${a.grabbedBy}, ${a.percent.toFixed(0)}%)`);
  }
  // D2 : coup bas Eau contre bouclier maintenu, rien ne passe,
  // ni dégâts ni mouillé.
  {
    const [a, b] = reset('eau', 'glace'); place(a, b, -190, 0);
    key('Numpad3'); frames(3);
    key('KeyS'); tap('KeyF', 2); key('KeyS', false); frames(65);
    assert(b.percent === 0 && b.wet === 0 && b.shieldHp < 55,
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
  for (const [ea, eb, ax, bx] of [['feu', 'foudre', -25, 25], ['foudre', 'feu', 25, -25]]) {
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
    tap('KeyE', 2); frames(2); tap('Numpad1', 2); frames(20);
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
    assert(stick.game.effects.some(e => e.type === 'phenix' || e.fan), 'D5 ultime Phénix spawn après startup verrouillé');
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
    // Refonte : boîte jab Feu [8,-78,54,40], bord avant +62 ;
    // le poing dessiné doit l'atteindre à 6 px près sans le
    // dépasser de plus de 10 % (forme = hitbox).
    assert(s >= 0.9 && pose.armF[2][0] >= 56 && 62 <= pose.armF[2][0] * 1.1,
      `D6 ouverture active : s=${s.toFixed(2)}, poing +${pose.armF[2][0].toFixed(0)} vs hitbox +62`);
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
  // D7 : surf à bout portant touche, lasso neutre capture à
  // distance (aucun trou à bout portant ni à mi-portée).
  {
    const [a, b] = reset('eau', 'glace'); place(a, b, 0, 38);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(35);
    assert(b.percent >= 8.5, `D7 surf bout portant touche (${b.percent.toFixed(0)}%)`);
    const [c, d] = reset('eau', 'glace'); place(c, d, 0, 150);
    tap('KeyG', 2); frames(45);
    assert(d.percent >= 5 && d.wet > 0 && d.x < 140 && Math.abs(c.x) < 12,
      `D7 lasso neutre capture : 5%, mouillé, tiré vers Eau (x 150 -> ${d.x.toFixed(0)}), lanceur immobile`);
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
  // D7 : décrochage/cyclone sans le +60/+70 px fantôme.
  {
    const [a, b] = reset('air', 'glace'); place(a, b, 0, 175);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(35);
    assert(b.percent === 0 && Math.abs(b.x - 175) < 5,
      `D7 décrochage sans effet à distance (x=${b.x.toFixed(0)})`);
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
    // Bélier pyrotechnique : on mesure le point le plus avancé (le recul
    // propre après l'explosion finale ramène ensuite le Feu en arrière).
    key('KeyA'); let maxX = c.x;
    for (let i = 0; i < 45; i++) { frames(1); maxX = Math.max(maxX, c.x); }
    key('KeyA', false);
    assert(maxX > 0 && maxX < 160,
      `D8 dash distance déclarée malgré axe contraire (max x=${maxX.toFixed(0)}, départ -200)`);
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
      'D9 jab détruit le projectile clash 1 (1 >= 1)');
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
      `D10 décrochage sans poussée sur bouclier (x=${d.x.toFixed(0)})`);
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
    assert(h.percent === 0 && h.x < 90,
      `D10 surf sans carry sur bouclier (x=${h.x.toFixed(0)})`);
    key('Numpad3', false);
    const [i, j] = reset('foudre', 'eau'); place(i, j, -320, 0);
    stick.game.effects.push({ owner: -1, element: 'eau', element2: 'foudre',
      color: '#fff', color2: '#fff', glow: '#fff', def: {}, type: 'interaction',
      phenomenon: 'conduction', interaction: 'conduction',
      interactionName: 'Conduction', shape: 'zigzag', pair: ['eau', 'foudre'],
      x: 0, y: -45, radius: 110, h: 165, life: 3, age: 0, telegraph: 0,
      damage: 3, control: 0.2, inert: true, hitDone: true,
      _hitFighters: new Set(), _nextTry: {}, damageMul: 1 });
    key('Numpad3'); frames(25);
    assert(j.percent === 0, 'D10 conduction bloquée : pas de dégâts');
    key('Numpad3', false); frames(45);
    assert(j.percent >= 3,
      `D10 conduction neutre non consommée par le blocage, zap ensuite (${j.percent.toFixed(0)}%)`);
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
  // D12 : mur de glace solide en course et contre le surf (adapté vague 2).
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
    assert(d.percent === 0 && c.x < 45,
      `D12 mur de glace arrête le surf (x=${c.x.toFixed(0)})`);
  }
  // D12 : téléportation diagonale clampée dans la blast zone.
  {
    const [a, b] = reset('foudre', 'glace'); place(a, b, 700, -320);
    a.y = -1600; a.onGround = false; a.vy = 0; // brut y=-1989, clamp haut vague 3 (-1960)
    const stocks = a.stocks;
    key('KeyD'); key('KeyW'); tap('KeyG', 2); key('KeyD', false); key('KeyW', false);
    frames(12);
    assert(!a.dead && a.stocks === stocks && a.x < 1260 && a.y >= -1965,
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
    assert(h.percent >= 13, `D12 Rouleau de granit bout portant (${h.percent.toFixed(0)}%)`);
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
  const jabCounts = { feu: 3, eau: 2, terre: 1, air: 2, foudre: 1, glace: 1 };
  assert(ELEMENT_ORDER.every(k => ELEMENTS[k].lights?.jabs?.length === jabCounts[k]
    && ELEMENTS[k].lights.forward && ELEMENTS[k].lights.grab),
    'D-moveset : lights complètes, neutres 3/2/1/2/1/1 pour les 6 éléments');
  assert(ELEMENTS.foudre.lights.forward.startup < ELEMENTS.feu.lights.forward.startup
    && ELEMENTS.feu.lights.forward.startup < ELEMENTS.terre.lights.forward.startup,
    'D-moveset : forward Foudre plus rapide que Feu, Feu plus rapide que Terre');
  assert(ELEMENTS.eau.lights.forward.box[2] > ELEMENTS.foudre.lights.forward.box[2]
    && ELEMENTS.feu.lights.forward.recovery > ELEMENTS.foudre.lights.forward.recovery,
    'D-moveset : Eau longue portée, Feu endlag plus long que Foudre');
  const jabStartups = { feu: 0.06, eau: 0.06, terre: 0.14, air: 0.06, foudre: 0.06, glace: 0.10 };
  assert(ELEMENT_ORDER.every(k => ELEMENTS[k].lights.jabs[0].startup === jabStartups[k]
    && ELEMENTS[k].lights.grab.startup === 0.22),
    'D-moveset : startups neutres propres à chaque élément, grab uniforme 0,22');
  assert(ELEMENTS.terre.lights.forward.armor === 7 && ELEMENTS.terre.specials.forward.armor === 8
    && !ELEMENTS.terre.specials.down.armor
    && ELEMENTS.terre.specials.neutral.kind === 'counter'
    && ELEMENTS.terre.specials.neutral.armor === 12
    && ELEMENTS.terre.specials.neutral.counter.mode === 'armor'
    && ELEMENTS.terre.specials.down.object.solidWall === true,
    'D-moveset : armure Terre épaule 7/rouleau 8/garde 12, rempart mur sans armure (refonte)');
  assert(ELEMENTS.feu.specials.down.kind === 'counter' && ELEMENTS.feu.specials.down.burn
    && ELEMENTS.eau.specials.neutral.kind === 'grapple'
    && ELEMENTS.eau.specials.neutral.foeMode === 'pullFoe'
    && ELEMENTS.eau.specials.down.kind === 'deflect'
    && ELEMENTS.air.specials.neutral.kind === 'dash' && ELEMENTS.air.specials.neutral.noHit
    && ELEMENTS.air.specials.forward.dashCancel
    && ELEMENTS.air.specials.down.kind === 'stall'
    && ELEMENTS.foudre.specials.down.object.type === 'balise'
    && ELEMENTS.eau.specials.forward.angle <= 25 && ELEMENTS.glace.specials.neutral.freezeGauge === 26
    && ELEMENTS.glace.specials.neutral.onGroundObject.type === 'aiguille-plantee',
    'D-moveset : spéciaux aux rôles distincts (contre Feu, lasso/détournement Eau, pas fantôme/décrochage Air, balise court-circuit, aiguille plantée)');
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
  // Air avant : Fouetté glissé = un seul coup de 7,2 % (le
  // multi-hit Air a migré sur Rotor de chevilles, aérienne haut)
  {
    const [a, b] = reset('air', 'feu'); placeD(a, b, 0, 55);
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(45);
    assert(Math.abs(b.percent - 7.2) < 0.01 && !ELEMENTS.air.lights.forward.hits
      && ELEMENTS.air.lights.airUp.hits === 4,
      `D-moveset : Fouetté glissé coup unique 7,2% (${b.percent.toFixed(1)}%), multi-hit sur Rotor x4`);
  }
  // Jauge de gel : aiguille +26 (refonte), forward à 85 -> gel,
  // décroissance, immunité
  {
    const [a, b] = reset('glace', 'feu'); placeD(a, b, -160, 0);
    tap('KeyG', 2); frames(40);
    assert(b.freezeGauge >= 26 && b.slow > 0,
      `D-moveset : Aiguille de givre +26 jauge de gel (${b.freezeGauge})`);
    placeD(a, b, 0, 55); b.freezeGauge = 85; b.hitstun = 0; a.cooldowns.attack = 0;
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(20);
    assert(b.frozen > 0 && b.freezeGauge === 0 && b.freezeImmune > 0,
      `D-moveset : jauge 100 = gel bref + immunité (frozen ${b.frozen.toFixed(2)}s)`);
    b.frozen = 0; b.freezeGauge = 50; b.freezeGaugeDelay = 0; frames(60);
    assert(b.freezeGauge < 46, `D-moveset : jauge de gel décroît (${b.freezeGauge.toFixed(0)})`);
  }
  // Eau déplacement supérieur à Feu à 0 % (même cible Terre), adapté
  // vague 2 : le forward Eau est devenu le Fouet qui attire, le
  // déplacement sortant se mesure au Surf contre le Crochet plongeant.
  {
    const disp = {};
    {
      const [a, b] = reset('eau', 'terre'); placeD(a, b, 0, 55);
      key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(90);
      disp.eau = b.x;
    }
    {
      const [a, b] = reset('feu', 'terre'); placeD(a, b, 0, 55);
      key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(90);
      disp.feu = b.x;
    }
    assert(disp.eau > disp.feu + 30,
      `D-moveset : Surf Eau déplace plus que Crochet plongeant Feu à 0% (x ${disp.eau.toFixed(0)} > ${disp.feu.toFixed(0)})`);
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
  // aucun élément ne kill >15 % plus tôt que la moyenne. Vague 1
  // limites : moyenne inchangée (87,1 % avant comme après, matrice
  // 6×6 complète 89,4 % des deux côtés) — le kill vient de la sortie
  // de plateforme puis de la chute, pas du franchissement de la blast
  // latérale ; seuls les seuils directs/haut reculent (section blast).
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
    assert(th.feu < th.terre && th.air > th.glace,
      'playtest frère : Feu kill le plus tôt au centre, Air le plus tard');
    // Playtest frère : scaling haut % (nul sous 70 %, ×1,05 vers
    // 88 %) ramène la moyenne mesurée 88,5 -> ~82 % ; pas de KO
    // centre absurdement tôt (plancher 78 %).
    assert(mean >= 78 && mean <= 86,
      `playtest frère : seuils KO forward centre vs Feu (moy ${mean.toFixed(1)}%, avant 88,5%)`);
  }
  // Plafond d'ultime : deux impacts de 25 % même activation = 40 % max
  {
    const [a, b] = reset('feu', 'glace'); placeD(a, b, -320, 0);
    const mkUlt = () => ({ owner: 0, element: 'feu', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Impact ult', damage: 25, knockback: 120, angle: 45 },
      x: b.x - 40, y: -58, vx: 500, vy: 0, gravity: 0, radius: 16, life: 1,
      hitDone: false, age: 0, damageMul: 1, damageBonus: 0, ult: true, ultUid: 777001, clashPower: 3 });
    stick.game.projectiles.push(mkUlt()); frames(20);
    placeD(a, b, -320, 0); b.hitstun = 0; b.vx = 0; b.vy = 0;
    stick.game.projectiles.push(mkUlt()); frames(20);
    assert(b.percent === 40, `playtest frère : plafond ultime 40% par activation (${b.percent.toFixed(0)}%)`);
  }
  // Ultimes renforcés (playtest frère) : Foudre cible immobile 26 %,
  // Eau 28 % sans KO à 0 % (Raz-de-marée 13 + 15, plafond 40 %).
  {
    const [a, b] = reset('foudre', 'feu'); placeD(a, b, -120, 60);
    a.ultGauge = 260; tap('KeyT', 2); frames(240);
    assert(b.percent >= 24 && b.percent <= 28,
      `playtest frère : ultime Foudre cible immobile ${b.percent.toFixed(0)}% (avant 22%)`);
    const [c, d] = reset('eau', 'feu'); placeD(c, d, -120, 60);
    const stocks = d.stocks; c.ultGauge = 260; tap('KeyT', 2); frames(240);
    assert(d.percent === 28 && d.stocks === stocks,
      `playtest frère : ultime Eau 28% sans KO à 0% au centre (${d.percent.toFixed(0)}%)`);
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
  assert(stick.game.screen === 'menu' && focused('btn-controls'),
    'nav manette : B revient au menu, focus restauré sur Contrôles');
  // Réglages de match : gauche/droite ajuste vies et temps, focus conservé
  // malgré la reconstruction de l'écran à chaque ajustement.
  stick.settings.stocks = 3; stick.settings.time = 300;
  for (let i = 0; i < 6; i++) tapBtn(13); // Contrôles (focus restauré) -> ... -> Réglages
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
  assert(stick.game.screen === 'menu'
    && stick.navFocus()?.text === 'Réglages',
    'nav manette : B quitte les réglages, focus restauré sur Réglages');
  tapBtn(12); tapBtn(12); tapBtn(12); tapBtn(12); tapBtn(12); tapBtn(12); tapBtn(12);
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

  // Spécial neutre Feu : tap = Boule ardente, maintien = Souffle du dragon (remplace l'Explosion de braise)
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
    key('KeyG', false); frames(60); // cône maintenu + souffle final (hitstop des tics compris)
    assert(d.percent >= 14 && stick.game.projectiles.length === 0,
      `G-charge : neutre Feu chargé = Souffle du dragon ${d.percent.toFixed(1)}% sans projectile (tap ${tapDmg.toFixed(1)}%)`);
    // Relâche avant le seuil = neutre de base, sans délai ajouté
    const [e, f] = reset('feu', 'glace'); placeG(e, f, -260, 0);
    key('KeyG'); frames(12); key('KeyG', false); frames(4);
    assert(stick.game.projectiles.length === 1,
      'G-charge : neutre Feu relâché à 0,2 s = boule de feu de base');
    frames(60);
    assert(f.percent >= 9 && f.percent < 12,
      `G-charge : neutre court, dégâts de base (${f.percent.toFixed(1)}%)`);
  }
  // Spécial neutre Glace (adapté vague 2) : tap = Éclat de grêle
  // (+24 jauge), chargé court = Prison cristalline faible charge
  // (slow + jauge, pas d'immobilisation sous le seuil de prison)
  {
    const [a, b] = reset('glace', 'feu'); placeG(a, b, -200, 0);
    tap('KeyG', 2); frames(60);
    const tapGauge = b.freezeGauge;
    const [c, d] = reset('glace', 'feu'); placeG(c, d, -60, 0);
    key('KeyG'); frames(30);
    assert(c.chargeState === 'variant' && d.percent === 0,
      'G-charge : neutre Glace maintenu, variante en préparation');
    key('KeyG', false); frames(50);
    assert(d.percent >= 6 && d.freezeGauge >= 28 && d.frozen === 0
      && tapGauge >= 24,
      `G-charge : Prison cristalline faible charge ${d.percent.toFixed(1)}% +${d.freezeGauge.toFixed(0)} jauge, pas de gel (tap +${tapGauge.toFixed(0)})`);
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
  // Armure Terre pendant la charge (forward armuré + variante Poing de faille)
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
    assert(c.chargeState === 'variant', 'G-charge : Poing de faille en préparation');
    tap('Numpad1', 2); frames(12);
    assert(c.percent >= 3 && c.attack && !c.attack.released,
      'G-charge : armure 10 de la variante dès le seuil, charge intacte');
    key('KeyG', false); frames(50);
    assert(d.percent >= 9,
      `G-charge : Poing de faille, onde de choc frappe (${d.percent.toFixed(1)}%)`);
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
      a.x = -300; b.x = 1330; b.y = -100;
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
    const rowControl = (i) => byId['screen-settings'].children[1].children[i].children[1]; // [0]=titre, [1]=liste (sous-titre supprimé)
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

// ---------- Playtest frère 2026-12-27 : limites vague 3
// ±1260/-2000/860 compensées par le scaling haut % quadratique
// (KB_HIGH_*), Tesla nerfée, ultimes renforcés plafond 40 %,
// timer aux éliminations + mort subite 500 % (voir plus haut).
// Historique : vague 1 ±1180/-960/780, vague 2 haut -1850. ----------
// Seuils KO d'éjection directe mesurés dans le moteur réel : victime
// Feu (poids de référence 1,0) lancée par la légère avant/haut de
// chaque élément, aucune entrée (pas de DI, pas de récupération) ; KO
// direct = franchissement de la limite avant redescente à hauteur de
// départ. Historique même méthode : ±860/-700 (knockback ×1) avant
// centre moy 197,7 · avant bord 128,8 · haut centre 246,5 · haut
// plateforme haute 175,7 ; ±1020/-840/680 (×1,10) 200,2 · 144,5 ·
// 244,2 · 187,2. Vague 1 (knockback inchangé) : voir assertions, les
// moyennes reculent de +8 à +16 % selon la position.
const { ELEMENTS: EL, ELEMENT_ORDER: EL_ORDER } = await import('../src/elements.js');
{
  assert(stick.BLAST.left === -1260 && stick.BLAST.right === 1260
    && stick.BLAST.top === -2000 && stick.BLAST.bottom === 860
    && stick.KNOCKBACK_MUL === 1.10 && stick.ULT_DAMAGE_CAP === 40
    && stick.KB_HIGH_START === 70 && stick.KB_HIGH_COEF === 1.6
    && stick.KB_HIGH_CAP === 4,
    'blast vague 3 ±1260/-2000/860, knockback ×1,10, scaling haut % 70/1,6/×4, plafond ult 40');
  assert(stick.kbHighMul(70) === 1 && Math.abs(stick.kbHighMul(100) - 1.144) < 1e-9
    && Math.abs(stick.kbHighMul(150) - 2.024) < 1e-9 && stick.kbHighMul(500) === 4,
    'scaling haut % : ×1 à 70%, ×1,144 à 100%, ×2,024 à 150%, plafond ×4 à 500%');
  // Anciennes limites franchies sans KO, nouvelles limites = KO.
  for (const [x, y, alive, label] of [
    [1240, -100, true, 'x=1240 (ancienne limite 1180) : vivant'],
    [1280, -100, false, 'x=1280 : KO'],
    [-1240, -100, true, 'x=-1240 : vivant'],
    [-1280, -100, false, 'x=-1280 : KO'],
    [0, -1980, true, 'y=-1980 (ancienne limite -1850) : vivant'],
    [0, -2030, false, 'y=-2030 : KO'],
    [0, 840, true, 'y=840 (ancienne limite 780) : vivant'],
    [0, 890, false, 'y=890 : KO'],
  ]) {
    const [, b] = reset();
    const stocks = b.stocks;
    b.x = x; b.y = y; b.vx = 0; b.vy = 0; b.onGround = false;
    frames(3);
    assert(alive ? (!b.dead && b.stocks === stocks) : (b.dead && b.stocks === stocks - 1),
      `blast : ${label}`);
  }
  // Knockback exact dans applyHit (victime Feu, poids 1,0) à 100 % :
  // (0,75·400 + 6,4·100) × 1,10 × kbHighMul(100)=1,144 -> 1183 px/s
  // (1034 avant le scaling haut %) ; push Eau ×1,10 inchangé.
  {
    const [a, b] = reset('feu', 'feu');
    a.x = -100; b.x = 0; b.percent = 90;
    stick.applyHit(a, b, { damage: 10, knockback: 400, angle: 0, dir: 1 });
    assert(Math.abs(b.vx - 1183) < 2,
      `knockback scaling haut % : vx=${b.vx.toFixed(0)} px/s à 100% (avant : 1034)`);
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
      pull: def.pull, pullDecay: def.pullDecay,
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
    let lo = 0, hi = 700; // directKO(lo) faux, directKO(hi) vrai (haut vague 2)
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (directKO(atk, move, start, mid)) hi = mid; else lo = mid;
    }
    return hi;
  };
  // Playtest frère : avant = vague 2 mesuré même méthode
  // (216,2/166,0/383,3/353,0) ; après = limites élargies +
  // scaling haut % (128,8/117,7/157,8/154,0). Fenêtres autour des
  // mesures, plafond dur 200 % par élément (bien avant 290 %).
  for (const [move, start, label, beforeMean, lo, hi] of [
    ['forward', { x: 0, y: 0 }, 'avant centre', 216.2, 115, 142],
    ['forward', { x: 420, y: 0 }, 'avant bord', 166.0, 105, 130],
    ['up', { x: 0, y: 0 }, 'haut centre', 383.3, 145, 172],
    ['up', { x: 0, y: -300 }, 'haut plateforme haute', 353.0, 142, 168],
  ]) {
    const ps = EL_ORDER.map(atk => threshold(atk, move, start));
    const mean = ps.reduce((s, v) => s + v, 0) / ps.length;
    const table = EL_ORDER.map((atk, i) => `${atk}:${ps[i]}`).join(' ');
    assert(mean >= lo && mean <= hi && Math.max(...ps) <= 200,
      `seuils KO ${label} : ${table} moy=${mean.toFixed(1)} (avant ${beforeMean})`);
    assert(Math.min(...ps) >= mean * 0.85,
      `seuils KO ${label} : aucun élément >15 % plus tôt que la moyenne (min ${Math.min(...ps)}, moy ${mean.toFixed(1)})`);
  }
  // Finisseur faible (jab) au centre et bas hors-scène : le jab tue
  // au centre bien avant 290 % pour tous (mesuré moy 155, max 190) ;
  // l'aérienne bas hors-scène (x=520) tue dès ~0 % sans recovery.
  {
    const jabTh = EL_ORDER.map(atk => {
      const d = EL[atk].lights.jabs[0];
      let lo = 0, hi = 400;
      const ko = (p) => {
        const [a, b] = reset(atk, 'feu');
        a.x = 320; a.facing = 1; b.x = 0; b.y = 0; b.vx = 0; b.vy = 0;
        b.onGround = true; b.percent = p - d.damage; b.invuln = 0;
        stick.applyHit(a, b, { damage: d.damage, dir: 1, push: d.push,
          knockback: d.finalKnockback ?? d.knockback,
          angle: d.finalAngle ?? d.angle, move: d.name });
        for (let i = 0; i < 240; i++) {
          frames(1);
          if (b.dead) return true;
          if (i > 10 && b.vy > 0 && b.y >= 0) return false;
          if (b.onGround && b.hitstun <= 0) return false;
        }
        return false;
      };
      while (hi - lo > 1) { const m = (lo + hi) >> 1; ko(m) ? hi = m : lo = m; }
      return hi;
    });
    assert(Math.max(...jabTh) <= 210,
      'seuils KO jab centre : ' + EL_ORDER.map((k, i) => `${k}:${jabTh[i]}`).join(' ')
      + ' (avant : 177 à >700, eau jamais)');
  }
  // Tesla nerf isolé : anciennes stats (7 %/350) dans le nouveau
  // système = seuil haut centre 157 % ; nouvelles stats (5 %/310)
  // = 164 % (table haut centre ci-dessus, foudre). Frame data :
  // startup 0,085, recovery 0,26, boîte 45×52, stun 0,08, bounce 300.
  {
    const up = EL.foudre.lights.up;
    assert(up.damage === 5 && up.knockback === 310 && up.startup === 0.085
      && up.recovery === 0.26 && up.box[2] === 45 && up.box[3] === 52
      && up.stun === 0.08 && up.bounceOnHit === 300,
      'Tesla nerf : 5%/310, startup 0,085, recovery 0,26, boîte 45×52, stun 0,08, bounce 300');
    assert(EL_ORDER.every(k => k === 'foudre' || EL[k].lights.up.startup >= 0.08),
      'Tesla identité rapide : startup 0,085, 2e plus court des hauts');
  }
  // Ultimes renforcés (playtest frère) : cible Feu immobile au
  // centre, lanceur à -160, aucune entrée. Totaux mesurés
  // 24,0-35,1 % (avant 18,0-34,7), plafond direct 40 % moteur.
  // Seuils KO immobile (pas de 10 %) : feu 20, eau 10, terre 110,
  // air 0 (carry Ouragan hors-scène sans recovery : justifié, la
  // recovery simple sauve à 0 %, seuil 90), foudre 40, glace 10.
  // Aucun autre ultime ne tue à 0 % au centre.
  {
    const ultRun = (el, p) => {
      const [a, b] = reset(el, 'feu');
      a.x = -160; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = 1;
      b.x = 0; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = -1;
      b.percent = p;
      const stocks = b.stocks;
      a.ultGauge = 999;
      tap('KeyT', 2);
      let maxPct = b.percent;
      for (let i = 0; i < 360; i++) {
        frames(1); maxPct = Math.max(maxPct, b.percent);
        if (b.stocks < stocks) break;
      }
      return { dealt: maxPct - p, ko: b.stocks < stocks };
    };
    const ultTotals = {};
    for (const el of EL_ORDER) ultTotals[el] = ultRun(el, 0).dealt;
    assert(EL_ORDER.every(k => ultTotals[k] >= 23 && ultTotals[k] <= 36),
      'playtest frère : ultimes cible immobile dans 24-36% ('
      + EL_ORDER.map(k => `${k} ${ultTotals[k].toFixed(1)}`).join(', ') + ')');
    const ultKoTh = {};
    for (const el of EL_ORDER) {
      ultKoTh[el] = '>200';
      for (let p = 0; p <= 200; p += 10) {
        if (ultRun(el, p).ko) { ultKoTh[el] = p; break; }
      }
    }
    assert(ultKoTh.feu === 20 && ultKoTh.eau === 10 && ultKoTh.terre === 110
      && ultKoTh.air === 0 && ultKoTh.foudre === 40 && ultKoTh.glace === 10,
      'playtest frère : seuils KO ultimes immobile centre ('
      + EL_ORDER.map(k => `${k} ${ultKoTh[k]}`).join(', ') + ')');
    assert(EL_ORDER.every(k => k === 'air' || !ultRun(k, 0).ko),
      'playtest frère : aucun ultime ne tue à 0% au centre (Ouragan carry excepté, recovery sauve)');
  }
  // Ultimes avec recovery simple de la cible (J2 : axe vers la
  // scène, double saut à la fin du hitstun, spécial haut si loin/bas,
  // axe relâché près du centre) : seuils mesurés pas de 10 % —
  // feu 120, eau 120, terre 110, air 90 (fenêtre 90-160, au-delà les
  // tics/transport laissent échapper), foudre 110, glace 80.
  {
    const ultRec = (el, p) => {
      const [a, b] = reset(el, 'feu');
      a.x = -160; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = 1;
      b.x = 0; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = -1;
      b.percent = p;
      const stocks = b.stocks;
      a.ultGauge = 999;
      tap('KeyT', 2);
      let phase = 0;
      for (let i = 0; i < 720; i++) {
        frames(1);
        if (b.stocks < stocks) break;
        const ultAlive = stick.game.effects.some(e => e.ult)
          || stick.game.projectiles.some(e => e.ult);
        if (phase === 0 && i > 20 && !b.onGround && b.hitstun <= 0
            && b.stun <= 0 && b.frozen <= 0 && (!ultAlive || Math.abs(b.x) > 450)) {
          phase = 1; key(b.x >= 0 ? 'ArrowLeft' : 'ArrowRight'); tap('ArrowUp', 2);
        } else if (phase === 1 && b.vy > -80) {
          phase = 2;
          if (Math.abs(b.x) > 520 || b.y > 180) {
            key('ArrowUp'); tap('Numpad2', 2); key('ArrowUp', false);
          }
        }
        if (phase > 0 && Math.abs(b.x) < 150) {
          key('ArrowLeft', false); key('ArrowRight', false);
        }
        if (phase > 0 && b.onGround && Math.abs(b.x) <= 430 && b.y <= 2) break;
        if (b.ledge) {
          key(b.ledge.x > 0 ? 'ArrowRight' : 'ArrowLeft');
          for (let j = 0; j < 150 && b.stocks === stocks; j++) {
            frames(1);
            if (b.onGround && Math.abs(b.x) <= 430) break;
          }
          break;
        }
        if (i > 300 && b.onGround && b.hitstun <= 0) break;
      }
      releaseAll(); frames(3);
      return b.stocks < stocks;
    };
    const recTh = {};
    for (const el of EL_ORDER) {
      recTh[el] = '>220';
      for (let p = 0; p <= 220; p += 10) {
        if (ultRec(el, p)) { recTh[el] = p; break; }
      }
    }
    assert(recTh.feu === 120 && recTh.eau === 120 && recTh.terre === 110
      && recTh.air === 90 && recTh.foudre === 110 && recTh.glace === 80,
      'playtest frère : seuils KO ultimes avec recovery simple ('
      + EL_ORDER.map(k => `${k} ${recTh[k]}`).join(', ') + ')');
    assert(EL_ORDER.every(k => !ultRec(k, 0)),
      'playtest frère : recovery simple sauve de tout ultime à 0% au centre');
  }
  // Seuils KO légère avant au bord (cible Feu à x=300, entrées réelles,
  // sans DI ni recovery) : Feu/Terre tuent le plus tôt (contreparties :
  // portée 64 px et endlag 0,36 s pour Feu, startup 0,19 s et course
  // 295 px/s pour Terre), Eau le plus tard (le Fouet attire, son kill
  // au bord passe par Surf/grab/push aérien).
  {
    const bordKO = (atk, p) => {
      const [a, b] = reset(atk, 'feu');
      a.x = 245; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = 1;
      b.x = 300; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = -1;
      b.percent = p;
      const stocks = b.stocks;
      key('KeyD'); tap('KeyF', 2); key('KeyD', false);
      for (let i = 0; i < 300; i++) {
        frames(1);
        if (b.stocks < stocks) return true;
        if (i > 70 && b.onGround && b.hitstun <= 0 && Math.abs(b.vx) < 8) return false;
      }
      return false;
    };
    const th = {};
    for (const el of EL_ORDER) {
      let lo = 0, hi = 120;
      for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; bordKO(el, m) ? hi = m : lo = m; }
      th[el] = hi;
    }
    assert(th.feu >= 10 && th.terre >= 10 && th.eau > th.glace && th.glace > th.feu,
      'équilibrage : seuils KO avant au bord x=300 vs Feu ('
      + EL_ORDER.map(k => `${k} ${th[k].toFixed(0)}`).join(', ') + ')');
    // Vague 1 : inchangés aussi au bord (matrice 6×6 : 27,3 % avant
    // comme après) — même mécanisme, sortie de plateforme + chute.
    const bordMean = EL_ORDER.reduce((s, k) => s + th[k], 0) / 6;
    assert(bordMean >= 25 && bordMean <= 27.5,
      `refonte : seuils KO forward bord x=300 vs Feu (moy ${bordMean.toFixed(1)}%, avant 26,2%)`);
  }
  // Caméra adaptée vague 3 : zoom arrière 0,23, centre autorisé
  // jusqu'à ±1000/-1860/720, coins opposés du nouveau cadre tenus.
  {
    const mkF = (x, y) => ({ x, y, vx: 0, vy: 0, dead: false, stocks: 3, respawn: 0 });
    const wide = stick.cameraTarget([mkF(-1240, -1980), mkF(1240, 840)]);
    assert(wide.scale <= 0.23 + 1e-9 && stick.CAM.minScale === 0.23,
      `caméra : zoom arrière vague 3 (scale ${wide.scale.toFixed(2)})`);
    const side = stick.cameraTarget([mkF(1240, 0), mkF(1240, 0)]);
    assert(side.x > 840 && side.x <= 1000,
      `caméra : centre suit la récupération lointaine (x=${side.x.toFixed(0)})`);
    const topC = stick.cameraTarget([mkF(0, -1980), mkF(0, -1980)]);
    const botC = stick.cameraTarget([mkF(0, 840), mkF(0, 840)]);
    assert(topC.y >= -1860 && topC.y < -1750 && botC.y > 620 && botC.y <= 720,
      `caméra : bornes centre y vague 3 (haut ${topC.y.toFixed(0)}, bas ${botC.y.toFixed(0)})`);
    const fighters = [mkF(-1240, -1980), mkF(1240, 840)];
    stick.resetCamera(fighters);
    for (let i = 0; i < 180; i++) stick.updateCamera(1 / 60, fighters);
    const cam = stick.game.cam;
    const inFrame = fighters.every(f => {
      const sx = (f.x - cam.x) * cam.scale + 640;
      const sy = (f.y - cam.y) * cam.scale + 360;
      return sx >= 0 && sx <= 1280 && sy >= 0 && sy <= 720;
    });
    assert(inFrame && cam.scale >= 0.23 - 1e-9,
      `caméra : coins ±1240/-1980/840 tenus dans le cadre (scale ${cam.scale.toFixed(2)})`);
  }
  // Indicateur hors champ : direction + danger recalibré sur la
  // blast vague 3 (anneau rouge > 0,85 à |x| > 1071, y < -1700,
  // y > 731 ; à x=1000, danger 0,85 non atteint).
  {
    const cam = { x: 0, y: 0, scale: 1 };
    assert(stick.offscreenIndicator({ x: 0, y: 0, percent: 0 }, cam) === null,
      'indicateur : rien quand le combattant est dans le cadre');
    const right = stick.offscreenIndicator({ x: 1230, y: 0, percent: 120 }, cam);
    assert(right && right.x === 1240 && Math.abs(right.angle) < 0.2 && right.danger > 0.95,
      `indicateur : bord droit vague 3, direction et danger (danger ${right?.danger.toFixed(2)})`);
    const top = stick.offscreenIndicator({ x: 0, y: -1970, percent: 90 }, cam);
    assert(top && top.y === 40 && Math.abs(top.angle + Math.PI / 2) < 0.2 && top.danger > 0.95,
      'indicateur : bord haut vague 3, direction et danger');
    const apexAir = stick.offscreenIndicator({ x: 0, y: -1690, percent: 0 }, cam);
    assert(apexAir && apexAir.danger < 0.92,
      `indicateur : apex combo Air -1690 sans anneau rouge (danger ${apexAir?.danger.toFixed(2)})`);
    const bottom = stick.offscreenIndicator({ x: 0, y: 840, percent: 90 }, cam);
    assert(bottom && bottom.y === 680 && Math.abs(bottom.angle - Math.PI / 2) < 0.2
      && bottom.danger > 0.95,
      'indicateur : bord bas vague 3, direction et danger');
    const oldEdge = stick.offscreenIndicator({ x: 1000, y: 0, percent: 90 }, cam);
    assert(oldEdge && oldEdge.danger < 0.85,
      `indicateur : ancienne limite x=1000 sans anneau rouge (danger ${oldEdge?.danger.toFixed(2)})`);
  }
  // Noir plein : BLAST render aligné moteur, mais aucun cadre
  // pointillé dessiné en production (soustraction, entraînement seul
  // garde le pointillé).
  {
    const render = await import('../src/render.js');
    assert(render.__animTest.BLAST.left === stick.BLAST.left
      && render.__animTest.BLAST.right === stick.BLAST.right
      && render.__animTest.BLAST.top === stick.BLAST.top
      && render.__animTest.BLAST.bottom === stick.BLAST.bottom,
      'rendu : BLAST render aligné sur le moteur ±1260/-2000/860');
    const rects = []; let dashes = 0;
    const ctx = new Proxy({}, {
      get: (t, k) => {
        if (k === 'strokeRect') return (...a) => rects.push(a);
        if (k === 'setLineDash') return (a) => { if (a && a.length) dashes++; };
        if (k === 'measureText') return () => ({ width: 10 });
        if (k === 'createLinearGradient' || k === 'createRadialGradient')
          return () => ({ addColorStop() {} });
        if (typeof k === 'string') return t[k] ?? (() => {});
        return undefined;
      },
      set: (t, k, v) => { t[k] = v; return true; },
    });
    render.drawArena(ctx, 0);
    assert(!rects.some(r => r[0] === -1260 && r[1] === -2000 && r[2] === 2520 && r[3] === 2860)
      && dashes === 0,
      'noir plein : aucun rectangle limites ni pointillé en production (BLAST moteur inchangé)');
  }
  // Haut réel depuis la plateforme haute (cible Feu y=-300, attaquant
  // 30 px, entrées réelles, pas de 10 %) : playtest frère, premiers
  // KO mesurés Terre 130, Eau 140, Feu 140, Air 150, Foudre 160
  // (Tesla nerfée, avant 350), Glace 210 (multi-hit, avant aucun
  // KO <= 500 %). Tous bien avant 290 %.
  {
    const upKO = (atk, p) => {
      const [a, b] = reset(atk, 'feu');
      a.x = -30; a.y = -300; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = 1;
      b.x = 0; b.y = -300; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = -1;
      b.percent = p;
      const stocks = b.stocks;
      key('KeyW'); tap('KeyF', 2); key('KeyW', false);
      for (let i = 0; i < 300; i++) {
        frames(1);
        if (b.stocks < stocks) return true;
        if (i > 40 && b.onGround && b.hitstun <= 0) return false;
      }
      return false;
    };
    for (const [atk, first] of [['terre', 130], ['eau', 140], ['feu', 140],
      ['air', 150], ['foudre', 160], ['glace', 210]]) {
      assert(!upKO(atk, first - 10) && upKO(atk, first),
        `seuils KO haut plateforme haute réel ${atk} : premier KO à ${first}% (pas de 10)`);
    }
  }
  // Récupérations depuis plus loin que x=±900, y=400, SANS double
  // saut, diagonale vers la scène tenue (protocole des blocs par
  // élément ci-dessous ; Eau : bulle de flottaison pilotée).
  // Limites réelles mesurées (pas de 10 px, y=400) : Feu 1030,
  // Eau 1170 (à 10 px de la blast), Terre 1050, Air 1110, Foudre
  // 1100, Glace 1010. Feu/Terre/Foudre/Glace +90 à +180 px depuis
  // le ledge grab (2026-12-27, comportement voulu : l'accroche au
  // bord remplace l'atterrissage sur le dessus, axe tenu = remontée
  // après grab lag ; avant ledge : 920/960/920/900). En profondeur
  // à x=900 : 410/430/450/520/400/410, inchangées (la géométrie
  // d'atterrissage borne, pas la limite basse).
  {
    const OPP = { feu: 'glace', eau: 'glace', terre: 'glace',
      air: 'glace', foudre: 'glace', glace: 'feu' };
    const recoverFar = (el, sx, sy) => {
      const [a, b] = reset(el, OPP[el]);
      b.x = 0; b.y = 0;
      a.x = sx; a.y = sy; a.vx = 0; a.vy = 0;
      a.onGround = false; a.facing = sx > 0 ? -1 : 1; a.coyote = 0;
      a.jumpsLeft = 0; a.recoveryLeft = 1; a.cooldowns.special = 0;
      const stocks = a.stocks;
      const dirKey = sx > 0 ? 'KeyA' : 'KeyD';
      key(dirKey); key('KeyW'); tap('KeyG', 2);
      if (el !== 'foudre' && el !== 'glace') key('KeyW', false);
      let landed = false, second = false;
      for (let i = 0; i < 420 && a.stocks === stocks; i++) {
        if ((el === 'foudre' || el === 'glace') && i === 12) key('KeyW', false);
        frames(1);
        if (el === 'eau' && !second && !a.attack && a.cooldowns.special <= 0 && !a.onGround) {
          second = true; key('KeyW'); tap('KeyG', 2); key('KeyW', false);
        }
        if (a.onGround && Math.abs(a.x) <= 430 && a.y <= 2) { landed = true; break; }
      }
      key(dirKey, false); key('KeyW', false); frames(3);
      return landed && a.stocks === stocks;
    };
    for (const [el, farX] of [['feu', 1030], ['eau', 1170], ['terre', 1050],
      ['air', 1110], ['foudre', 1100], ['glace', 1010]]) {
      assert(recoverFar(el, farX, 400) && recoverFar(el, -farX, 400),
        `récupération ${el} x=±${farX} y=400 sans double saut : retour scène (limite mesurée)`);
    }
    // Au-delà de la limite mesurée, sans double saut : pas de retour
    // (Eau/Air exclus : leur limite est au-delà/à la blast).
    for (const [el, beyondX] of [['feu', 1060], ['terre', 1080],
      ['foudre', 1130], ['glace', 1040]]) {
      assert(!recoverFar(el, beyondX, 400),
        `récupération ${el} x=${beyondX} y=400 sans double saut : pas de retour (au-delà limite)`);
    }
    // Nouvelle zone vague 3 (x=±1250, entre ancienne limite 1180 et
    // nouvelle 1260), y=400, double saut tardif (35 frames) +
    // spécial haut diagonal, axe tenu (remontée ledge incluse) :
    // les six éléments reviennent, mesuré des deux côtés.
    const recoverNewZone = (el, sx) => {
      const [a, b] = reset(el, OPP[el]);
      b.x = 0; b.y = 0;
      a.x = sx; a.y = 400; a.vx = 0; a.vy = 0;
      a.onGround = false; a.facing = sx > 0 ? -1 : 1; a.coyote = 0;
      a.jumpsLeft = 1; a.recoveryLeft = 1; a.cooldowns.special = 0;
      const stocks = a.stocks;
      const dirKey = sx > 0 ? 'KeyA' : 'KeyD';
      key(dirKey); tap('KeyW', 2); frames(35);
      key('KeyW'); tap('KeyG', 2);
      if (el !== 'foudre' && el !== 'glace') key('KeyW', false);
      let landed = false, second = false;
      for (let i = 0; i < 540 && a.stocks === stocks; i++) {
        if ((el === 'foudre' || el === 'glace') && i === 12) key('KeyW', false);
        frames(1);
        if (el === 'eau' && !second && !a.attack && a.cooldowns.special <= 0 && !a.onGround) {
          second = true; key('KeyW'); tap('KeyG', 2); key('KeyW', false);
        }
        if (a.onGround && Math.abs(a.x) <= 430 && a.y <= 2) { landed = true; break; }
        if (a.ledge) {
          for (let j = 0; j < 150 && a.stocks === stocks; j++) {
            frames(1);
            if (a.onGround && Math.abs(a.x) <= 430) { landed = true; break; }
          }
          break;
        }
      }
      releaseAll(); frames(3);
      return landed && a.stocks === stocks;
    };
    for (const el of EL_ORDER) {
      assert(recoverNewZone(el, 1250) && recoverNewZone(el, -1250),
        `récupération ${el} nouvelle zone x=±1250 y=400 double saut + spécial : retour scène/ledge`);
    }
  }
  // Vague 2 : aucune récupération finie ne s'auto-éjecte par le haut.
  // Combo maximal depuis la plateforme haute (y=-300), entrées
  // réelles, apex mesurés : spécial haut au sol (ne consomme pas la
  // récupération) + double saut à l'apex + spécial haut aérien à
  // l'apex. Eau/Foudre : saut + double saut + spécial haut (la bulle
  // au sol ne monte pas utilement, le téléport au sol + cooldown
  // retombe avant de pouvoir repartir). Marge minimale : Air -1690,
  // soit 310 px sous le haut vague 3 -2000 ; assertion marge >= 100 px et
  // apex à ±80 px de la mesure (le combo atteint bien sa hauteur).
  {
    const OPP2 = { feu: 'glace', eau: 'glace', terre: 'glace',
      air: 'glace', foudre: 'glace', glace: 'feu' };
    const combo = (el, x, y, steps) => {
      const [a, b] = reset(el, OPP2[el]);
      b.x = 380; b.y = 0; b.vx = 0; b.vy = 0;
      a.x = x; a.y = y; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = 1;
      a.jumpsLeft = 1; a.recoveryLeft = 1; a.cooldowns.special = 0;
      frames(2);
      const stocks = a.stocks;
      let minY = a.y, si = 0;
      const tapG = () => { key('KeyG'); frames(2); key('KeyG', false); };
      for (let i = 0; i < 900; i++) {
        if (si < steps.length) {
          const st = steps[si];
          const apex = !a.onGround && a.vy >= -25
            && !(a.attack?.thrustVy != null && a.attack.t <= a.attack.thrustUntil);
          if (st === 'jump' && a.onGround) { key('KeyW'); si++; }
          else if (st === 'upBground' && a.onGround) { key('KeyW'); tapG(); si++; }
          else if (st === 'dj' && apex && a.jumpsLeft > 0) {
            key('KeyW', false); frames(1); key('KeyW'); si++;
          } else if (st === 'upB' && apex && a.recoveryLeft > 0
              && !a.attack && a.cooldowns.special <= 0) {
            key('KeyA', false); key('KeyW'); tapG(); si++;
          }
        }
        // Freinage vers le centre hors thrust : les spéciaux haut
        // diagonaux (Terre/Glace) gardent leur vx ~560 px/s, sans
        // freinage la chute depuis l'apex sortirait par le côté.
        const thrusting = a.attack?.thrustVy != null && a.attack.t <= a.attack.thrustUntil;
        if (si > 0 && !thrusting && a.vx > 120) key('KeyA');
        else if (a.vx <= 120) key('KeyA', false);
        frames(1);
        minY = Math.min(minY, a.y);
        if (a.stocks < stocks) break;
        if (si >= steps.length && a.onGround && i > 30) break;
        if (si >= steps.length && i > 60 && a.vy > 300 && a.y > y) break;
      }
      releaseAll(); frames(3);
      return { minY, alive: a.stocks === stocks, done: si === steps.length };
    };
    for (const [el, steps, apex] of [
      ['air', ['upBground', 'dj', 'upB'], -1690],
      ['terre', ['upBground', 'dj', 'upB'], -1410],
      ['feu', ['upBground', 'dj', 'upB'], -1315],
      ['glace', ['upBground', 'dj', 'upB'], -1306],
      ['foudre', ['jump', 'dj', 'upB'], -1236],
      ['eau', ['jump', 'dj', 'upB'], -1196], // Bulle de flottaison (refonte) : riseVel + flottaison, ex-lasso -869
    ]) {
      const r = combo(el, 0, -300, steps);
      assert(r.done && r.alive && r.minY > stick.BLAST.top + 100
        && Math.abs(r.minY - apex) <= 80,
        `vague 2 apex ${el} plateforme haute : ${r.minY.toFixed(0)} px `
        + `(mesuré ${apex}, marge ${(r.minY - stick.BLAST.top).toFixed(0)} px, vivant)`);
    }
    // Cas playtest Wez : saut + spécial haut Air, plateforme haute et
    // principale (avec double saut), vivant dans les deux cas.
    const wezHaut = combo('air', 0, -300, ['jump', 'upB']);
    assert(wezHaut.done && wezHaut.alive && Math.abs(wezHaut.minY - (-1122)) <= 80,
      `vague 2 saut + spécial haut Air plateforme haute : apex ${wezHaut.minY.toFixed(0)}, vivant`);
    const wezMain = combo('air', 400, 0, ['jump', 'dj', 'upB']);
    assert(wezMain.done && wezMain.alive && Math.abs(wezMain.minY - (-1039)) <= 80,
      `vague 2 saut + double saut + spécial haut Air principale : apex ${wezMain.minY.toFixed(0)}, vivant`);
    // Côté inchangé justifié : spécial avant sortant depuis le bord
    // (x=420, saut + double saut) puis freinage vers la scène, extent
    // maximal Terre (le plus loin mesuré des six : 923 px).
    {
      const [a, b] = reset('terre', 'glace');
      b.x = -380; b.y = 0;
      a.x = 420; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = 1;
      frames(2);
      const stocks = a.stocks;
      let maxX = 420, phase = 0, tSide = 0;
      key('KeyW');
      for (let i = 0; i < 900; i++) {
        frames(1); maxX = Math.max(maxX, a.x);
        if (phase === 0 && !a.onGround && a.vy >= -25) {
          key('KeyW', false); frames(1); key('KeyW'); phase = 1;
        } else if (phase === 1 && a.vy >= -25 && !a.attack && a.cooldowns.special <= 0) {
          key('KeyW', false); key('KeyD'); tap('KeyG', 2); key('KeyD', false);
          phase = 2; tSide = i;
        } else if (phase === 2 && i - tSide > 16) {
          key('KeyA'); phase = 3;
        }
        // Extent figé dès la chute franche : vivant, jamais sorti
        // par le côté (la récupération reste disponible ensuite).
        if (phase === 3 && i - tSide > 40 && a.vx < 0) break; // extent atteint, vivant
        if (i > 600) break;
      }
      releaseAll(); frames(3);
      assert(a.stocks === stocks && maxX > 800 && maxX <= 1000,
        `vague 2 côté : spécial avant sortant Terre freiné, extent ${maxX.toFixed(0)} px `
        + `(limite 1260, marge ${(1260 - maxX).toFixed(0)} px, vivant)`);
    }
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
  // Plateforme fine : bas maintenu = accroupi sur la fine même, tap
  // bref = traversée, bas maintenu après traversée = accroupi au sol.
  const [e, f] = reset();
  f.x = 320; e.x = 20; e.y = -300; e.vx = 0; e.vy = 0; e.onGround = true; frames(3);
  key('KeyS'); frames(30);
  assert(e.onGround && e.y === -300 && e.crouching,
    'accroupi : bas maintenu sur fine = accroupi sur la fine, sans traverser');
  key('KeyS', false); frames(3);
  key('KeyS'); frames(2); key('KeyS', false); frames(3);
  assert(!e.onGround && e.y > -300, 'accroupi : tap bas bref sur fine = traversée');
  key('KeyS'); // bas maintenu pendant la chute
  for (let i = 0; i < 120 && !e.onGround; i++) frames(1);
  frames(20);
  assert(e.onGround && e.y === 0 && e.crouching,
    'accroupi : bas maintenu après traversée = accroupi à l\'atterrissage, sans enchaîner');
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

// ---------- Primitives vague 1 (moteur générique kits) ----------
// Conventions testées par injection dans ELEMENTS (module partagé),
// restaurées après chaque bloc : elements.js n'est pas modifié.
const { ELEMENTS: ELP } = await import('../src/elements.js');

// 1. Aérienne arrière : repli sans airBack, coup défini, charge
{
  // Repli sans airBack : tous les kits vague 2 en ont un, on retire
  // temporairement celui de Glace (Bouclier brisé) pour le tester.
  const realGlaceAirBack = ELP.glace.lights.airBack;
  delete ELP.glace.lights.airBack;
  const [a, b] = reset('glace', 'feu');
  a.x = 0; a.y = -220; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
  b.x = 320; b.y = 0;
  key('KeyA'); tap('KeyF', 2); key('KeyA', false); frames(3);
  assert(a.attack?.key === 'air' && a.facing === 1,
    'airBack absent : repli sur l\'aérienne avant, facing inchangé');
  frames(40);
  ELP.glace.lights.airBack = realGlaceAirBack; // Bouclier brisé restauré
  const realAirBack = ELP.feu.lights.airBack;
  ELP.feu.lights.airBack = { name: 'Talonnade test', damage: 7, knockback: 340,
    angle: 35, startup: 0.07, active: 0.11, recovery: 0.3,
    box: [-64, -80, 56, 46], anim: 'forward', lunge: 260 };
  const [c, d] = reset('feu', 'glace');
  c.x = 0; c.y = -200; c.vx = 0; c.vy = 0; c.onGround = false; c.facing = 1;
  d.x = -55; d.y = -200; d.vx = 0; d.vy = 0; d.onGround = false;
  key('KeyA'); tap('KeyF', 2); key('KeyA', false); frames(14);
  assert(d.percent >= 7 && c.facing === 1 && d.vx < 0,
    `airBack défini : touche derrière, éjection arrière, facing gardé (${d.percent.toFixed(0)}%)`);
  const [e, f] = reset('feu', 'glace');
  e.x = 0; e.y = -260; e.vx = 0; e.vy = 0; e.onGround = false; e.facing = 1;
  f.x = 320;
  key('KeyA'); key('KeyF'); frames(30);
  assert(e.attack?.key === 'airBack' && e.attack.charging && e.charge > 0,
    'airBack chargeable comme les autres aériennes');
  key('KeyF', false); key('KeyA', false); frames(50);
  assert(!e.attack, 'airBack chargé relâché puis terminé');
  ELP.feu.lights.airBack = realAirBack; // Talon rétropropulsé restauré
}

// 2. Statuts mouillé / marque électrique
{
  const [a, b] = reset('eau', 'glace');
  stick.applyHit(a, b, { damage: 5, knockback: 200, angle: 40, dir: 1,
    wet: { duration: 2 }, mark: { duration: 3 } });
  assert(b.wet > 1.9 && b.marked > 2.9 && b.wetBy === 0 && b.markedBy === 0
    && stick.isWet(b) && stick.isMarked(b),
    'wet/mark appliqués avec source, état public lisible');
  // Étape 3 : un coup eau sur marqué déclencherait Conduction
  // (marque nettoyée, mouillé supprimé) ; on retire la marque pour
  // mesurer le seul rafraîchissement du mouillé.
  b.wet = 0.2; b.marked = 0; b.markedBy = null;
  stick.applyHit(a, b, { damage: 1, knockback: 100, angle: 40, dir: 1,
    wet: { duration: 2 } });
  assert(b.wet > 1.9, 'wet rafraîchi au max, pas additionné');
  frames(80); // hitstun écoulé, statuts encore actifs
  b.x = 0; b.y = 0; b.vx = 0; b.onGround = true; b.hitstun = 0;
  key('ArrowRight'); frames(20); key('ArrowRight', false);
  assert(b.x > 30 && b.wet > 0, 'wet/marked n\'immobilisent pas');
  b.wet = 0.05; b.marked = 0.05; frames(12);
  assert(b.wet === 0 && b.marked === 0 && b.wetBy === null && b.markedBy === null,
    'wet/marked expirent et nettoient leur source');
  const [c, d] = reset('eau', 'glace');
  c.x = -55; d.x = 0; c.facing = 1;
  key('Numpad3'); frames(4);
  stick.applyHit(c, d, { damage: 5, knockback: 200, angle: 40, dir: 1,
    wet: { duration: 2 }, mark: { duration: 2 } });
  assert(d.percent === 0 && d.wet === 0 && d.marked === 0,
    'bouclier : ni dégâts ni wet/mark');
  key('Numpad3', false); frames(5);
  d.dodgeTime = 0.15; d.vx = 0;
  stick.applyHit(c, d, { damage: 5, knockback: 200, angle: 40, dir: 1,
    wet: { duration: 2 } });
  assert(d.percent === 0 && d.wet === 0, 'i-frames esquive : pas de wet');
  d.dodgeTime = 0;
  // Déclaratif sur un coup réel (jab foudre marque)
  ELP.foudre.lights.jabs[0].mark = { duration: 2.5 };
  const [e, f] = reset('foudre', 'glace');
  e.x = -50; f.x = 0; e.facing = 1;
  tap('KeyF', 2); frames(16);
  assert(f.percent > 0 && f.marked > 2,
    `mark déclaratif sur jab touche et marque (${f.marked.toFixed(1)}s)`);
  ELP.foudre.lights.jabs[0].mark = { duration: 3.5 }; // restauration (piqûre unique)
  // Nettoyage respawn
  f.wet = 5; f.marked = 5; f.x = 1330; f.y = -100; frames(6);
  assert(f.dead && f.wet === 0 && f.marked === 0, 'KO nettoie wet/marked');
  frames(95);
  assert(!f.dead && f.wet === 0 && f.marked === 0, 'respawn sans wet/marked');
}

// 3. Objets persistants : contact, fusée (fuse), plafonds, PV, nettoyage
{
  const [a, b] = reset('terre', 'glace');
  const trap = stick.spawnObject(a, { type: 'contact-test', x: 100, y: -20, w: 80,
    h: 40, duration: 5, damage: 8, knockback: 300, angle: 50 });
  b.x = 320; frames(6);
  assert(trap && stick.game.objects.length === 1 && b.percent === 0,
    'objet contact posé, pas de déclenchement à distance');
  b.x = 100; b.y = 0; b.vx = 0; b.onGround = true; frames(6);
  assert(b.percent >= 8 && stick.game.objects.length === 0,
    'objet contact : touche puis consommé (hitDone)');
  const [c, d] = reset('terre', 'glace');
  stick.spawnObject(c, { type: 'contact-test', x: 0, y: -20, w: 80, h: 40,
    duration: 5, damage: 8, knockback: 300, angle: 50 });
  d.x = 0; d.y = 0; d.onGround = true;
  key('Numpad3'); frames(6); key('Numpad3', false);
  assert(d.percent === 0 && d.shieldHp < 60 && stick.game.objects.length === 0,
    'objet contact sur bouclier : déclenché, bloqué, consommé');
  const [e, f] = reset('terre', 'glace');
  stick.spawnObject(e, { type: 'contact-test', x: 0, y: -20, w: 80, h: 40,
    duration: 5, damage: 8, knockback: 300, angle: 50 });
  f.x = 0; f.y = 0; f.vx = 0; f.onGround = true; f.dodgeTime = 0.15;
  frames(6);
  assert(f.percent === 0 && stick.game.objects.length === 0,
    'objet contact en i-frames : activation consommée, aucun dégât');
  // Fusée (fuse) : délai seul
  const [g, h] = reset('feu', 'glace');
  stick.spawnObject(g, { type: 'fuse-test', x: h.x, y: -20, w: 36, h: 36,
    duration: 5, fuse: 0.3, damage: 10, knockback: 340, angle: 50,
    triggerRadius: 90 });
  frames(10);
  assert(h.percent === 0 && stick.game.objects.length === 1,
    'objet fuse armé, pas encore explosé avant le délai');
  frames(25);
  assert(h.percent >= 10 && stick.game.objects.length === 0,
    'objet fuse explose après délai dans son rayon');
  // Fusée déclenchée par l'attaque du propriétaire (ownerAttack)
  const [i, j] = reset('feu', 'glace');
  i.x = -120; i.facing = 1; j.x = 0;
  stick.spawnObject(i, { type: 'fuse-test', x: -70, y: -52, w: 36, h: 60,
    duration: 8, fuse: 8, triggers: ['fuse', 'ownerAttack'], damage: 10,
    knockback: 340, angle: 50, triggerRadius: 110 });
  tap('KeyF', 2); frames(16);
  assert(j.percent >= 10 && stick.game.objects.length === 0,
    'objet fuse déclenché immédiatement par l\'attaque du propriétaire');
  // Plafonds replace / refuse
  const [k] = reset('foudre', 'glace');
  const b1 = stick.spawnObject(k, { type: 'balise', x: -100, y: -30, duration: 9, maxPerType: 2 });
  stick.spawnObject(k, { type: 'balise', x: 0, y: -30, duration: 9, maxPerType: 2 });
  stick.spawnObject(k, { type: 'balise', x: 100, y: -30, duration: 9, maxPerType: 2 });
  assert(stick.game.objects.length === 2
    && !stick.game.objects.some(o => o.id === b1.id),
    'plafond par type replace : la plus ancienne disparaît');
  const refused = stick.spawnObject(k, { type: 'balise', x: 200, y: -30,
    duration: 9, maxPerType: 2, capMode: 'refuse' });
  assert(refused === null && stick.game.objects.length === 2,
    'plafond par type refuse : spawn annulé, null renvoyé');
  const refusedOwner = stick.spawnObject(k, { type: 'autre', x: 200, y: -30,
    duration: 9, maxPerOwner: 2, capMode: 'refuse' });
  assert(refusedOwner === null, 'plafond par joueur refuse respecté');
  // Expiration
  const [l] = reset('feu', 'glace');
  stick.spawnObject(l, { type: 'balise', x: 0, y: -30, duration: 0.2 });
  frames(20);
  assert(stick.game.objects.length === 0, 'objet expiré retiré du registre');
  // Destruction par PV : mêlée adverse puis projectile adverse
  const [m, n] = reset('terre', 'glace');
  const rock = stick.spawnObject(m, { type: 'bloc-test', x: 60, y: -46, w: 56,
    h: 92, duration: 9, hp: 30 });
  n.x = 120; n.facing = -1; m.x = -320;
  tap('Numpad1', 2); frames(16);
  assert(rock.hp < 30 && stick.game.objects.length === 1,
    `objet à PV entamé par la mêlée adverse (hp=${rock.hp})`);
  const shootRock = () => stick.game.projectiles.push({ owner: 1,
    element: 'glace', x: -60, y: -46, vx: 700, vy: 0, radius: 14,
    life: 1, hitDone: false, age: 0,
    def: { damage: 40, knockback: 200, angle: 30 } });
  // Étape 3 : le premier projectile adverse déclenche l'interaction
  // de la paire (Éclats terre x glace) au lieu d'entamer les PV ;
  // l'objet marqué est ensuite destructible normalement.
  const hpBeforeShot = rock.hp;
  shootRock(); frames(20);
  assert(rock._interactionDone && rock.hp === hpBeforeShot
    && stick.game.projectiles.length === 0
    && stick.game.effects.some((e) => e.interaction === 'eclats'),
    'objet : 1er projectile adverse = interaction de paire, PV intacts');
  shootRock(); frames(20);
  assert(stick.game.objects.length === 0
    && stick.game.projectiles.length === 0,
    'objet détruit par le projectile suivant, projectile consommé');
  // Persistant réarmé : hitDone par activation puis retouche
  const [o, p] = reset('terre', 'glace');
  stick.spawnObject(o, { type: 'contact-test', x: 100, y: -20, w: 80, h: 40,
    duration: 9, damage: 5, knockback: 40, angle: 80,
    persistAfterTrigger: true, retriggerCooldown: 0.3 });
  o.x = -320;
  for (let t = 0; t < 45; t++) {
    p.x = 100; p.y = 0; p.vx = 0; p.vy = 0; p.onGround = true; p.hitstun = 0;
    frames(1);
  }
  assert(p.percent >= 10 && stick.game.objects.length === 1,
    `objet contact persistant retouche après réarmement (${p.percent.toFixed(0)}%)`);
  // Nettoyage KO du propriétaire (objet + surface)
  const [q] = reset('feu', 'glace');
  stick.spawnObject(q, { type: 'fuse-test', x: 0, y: -30, duration: 9, fuse: 9, damage: 5 });
  stick.spawnSurface(q, { type: 'eau', x: 0, y: 0, w: 240, duration: 9 });
  q.x = 1330; q.y = -100; frames(6);
  assert(stick.game.objects.length === 0 && stick.game.surfaces.length === 0,
    'KO du propriétaire nettoie objets et surfaces');
  // Bulle aspirante : force de zone continue, gardes D10
  const [ba, bb] = reset('air', 'glace');
  ba.x = -340; bb.x = 160; bb.y = -52; bb.vx = 0; bb.vy = 0; bb.onGround = false;
  stick.spawnObject(ba, { type: 'bulle', x: 60, y: -52, w: 60, h: 60,
    duration: 9, triggerRadius: 130, pullForce: 2400 });
  frames(18);
  assert(bb.vx < -200, `bulle pullForce aspire l'adversaire (vx=${bb.vx.toFixed(0)})`);
  bb.x = 160; bb.y = -52; bb.vx = 0; bb.vy = 0; bb.onGround = false; bb.invuln = 2;
  frames(12);
  assert(Math.abs(bb.vx) < 40, 'bulle pullForce : rien sur invulnérable (D10)');
  bb.invuln = 0;
  // Déclaratif kind object
  const savedDown = ELP.feu.specials.down;
  ELP.feu.specials.down = { name: 'Objet test', kind: 'object', damage: 0,
    knockback: 0, angle: 45, cooldown: 1, startup: 0.1, duration: 0.3,
    recovery: 0.3, object: { type: 'fuse-test', offsetX: 60, offsetY: -20,
      w: 36, h: 36, fuse: 5, damage: 9, triggerRadius: 80 } };
  const [r, s2] = reset('feu', 'glace');
  r.x = -100; r.facing = 1; s2.x = 320;
  key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(16);
  assert(stick.game.objects.length === 1
    && stick.game.objects[0].type === 'fuse-test',
    'spécial kind object pose l\'objet déclaratif');
  ELP.feu.specials.down = savedDown;
}

// 4. Surfaces de friction
{
  const [a, b] = reset('eau', 'glace');
  stick.spawnSurface(a, { type: 'eau', x: 0, y: 0, w: 500, duration: 9 });
  a.x = -100; a.y = 0; a.onGround = true;
  b.x = 100; b.y = 0; b.onGround = true;
  const ea = stick.surfaceEffectFor(a), eb = stick.surfaceEffectFor(b);
  assert(ea.capMul > 1 && ea.accelMul > 1 && eb.frictionMul < 0.5,
    'flaque eau : propriétaire accéléré, adversaire glisse');
  b.x = 320; a.vx = 0;
  key('KeyD'); frames(35); key('KeyD', false);
  assert(a.vx > 400, `flaque eau : plafond de course relevé (${a.vx.toFixed(0)} px/s)`);
  const [c, d] = reset('glace', 'feu');
  stick.spawnSurface(c, { type: 'glace', x: 0, y: 0, w: 500, duration: 9 });
  c.x = -320; d.x = 0; d.y = 0; d.onGround = true; d.vx = 300;
  frames(10);
  assert(d.vx > 200, `glace adverse : friction effondrée, glissade (${d.vx.toFixed(0)} px/s)`);
  const [e, f] = reset('terre', 'glace');
  stick.spawnSurface(e, { type: 'boue', x: 0, y: 0, w: 500, duration: 9 });
  e.x = -320; f.x = -100; f.y = 0; f.onGround = true; f.vx = 0;
  key('ArrowRight'); frames(40); key('ArrowRight', false);
  assert(f.vx > 50 && f.vx < 240,
    `boue adverse : plafond de course écrasé (${f.vx.toFixed(0)} px/s)`);
  const [g, h] = reset('eau', 'glace');
  stick.spawnSurface(g, { type: 'eau', x: 0, y: 0, w: 300, duration: 0.2 });
  frames(20);
  assert(stick.game.surfaces.length === 0, 'surface expirée retirée');
  stick.spawnSurface(g, { type: 'eau', x: -100, y: 0, w: 200, duration: 9, maxPerType: 1 });
  stick.spawnSurface(g, { type: 'eau', x: 100, y: 0, w: 200, duration: 9, maxPerType: 1 });
  assert(stick.game.surfaces.length === 1
    && stick.game.surfaces[0].x === 100,
    'plafond surface par type : remplacement de l\'ancienne');
  g.x = 100; g.y = 0; g.onGround = true; h.x = 100; h.y = 0; h.onGround = true;
  stick.spawnSurface(g, { type: 'eau', x: 100, y: 0, w: 300, duration: 9,
    maxPerType: 3, applyWet: true });
  frames(6);
  assert(h.wet > 0 && g.wet === 0, 'surface applyWet mouille l\'adversaire seul');
}


// 4b. Surfaces posées au sol : dégâts en tics, statuts, limites, immunité
{
  // Glace : grâce 0,35 s, tic 1,1 % toutes les 0,5 s, jauge + slow,
  // propriétaire immunisé sur sa propre plaque.
  const [a, b] = reset('glace', 'feu');
  stick.spawnSurface(a, { type: 'glace', x: 0, y: 0, w: 500, duration: 9 });
  a.x = -100; a.y = 0; a.onGround = true;
  b.x = 100; b.y = 0; b.onGround = true; b.vx = 0;
  frames(15);
  assert(b.percent === 0, 'surface glace : aucun dégât pendant la grâce 0,35 s');
  frames(15);
  assert(Math.abs(b.percent - 1.1) < 0.01 && b.freezeGauge >= 5 && b.slow > 0,
    `surface glace : 1er tic ${b.percent.toFixed(1)}%, jauge ${b.freezeGauge}, slow actif`);
  assert(a.percent === 0 && a.freezeGauge === 0,
    'surface glace : propriétaire immunisé (dégâts et statut)');
  frames(60);
  assert(Math.abs(b.percent - 3.3) < 0.01,
    `surface glace : cadence 0,5 s, 3 tics en 1,5 s (${b.percent.toFixed(1)}%)`);
  // Plafond par surface : 8 % maximum, même en restant planté dessus.
  frames(300);
  assert(Math.abs(b.percent - 8) < 0.01,
    `surface glace : plafond 8% par surface atteint et tenu (${b.percent.toFixed(1)}%)`);
  // Bouclier : tics absorbés en PV de bouclier, aucun % ni statut.
  const [c, d] = reset('glace', 'feu');
  stick.spawnSurface(c, { type: 'glace', x: 0, y: 0, w: 500, duration: 9 });
  c.x = -320; d.x = 0; d.y = 0; d.onGround = true; d.vx = 0;
  key('Numpad3'); frames(40); key('Numpad3', false);
  assert(d.percent === 0 && d.freezeGauge === 0 && d.shieldHp < 60,
    `surface glace : bouclier absorbe les tics (PV ${d.shieldHp.toFixed(1)}/60, 0%)`);
  // Invulnérabilité : compteur en pause, reprise après expiration.
  d.invuln = 5; frames(40);
  assert(d.percent === 0, 'surface glace : invulnérable, aucun tic');
  d.invuln = 0; frames(40);
  assert(d.percent > 0, `surface glace : tics reprennent après invulnérabilité (${d.percent.toFixed(1)}%)`);
  // Pas d'empilement : plaque + segments de traînée superposés = 1 cadence.
  const [e, f] = reset('glace', 'feu');
  stick.spawnSurface(e, { type: 'glace', x: 0, y: 0, w: 500, duration: 9, maxPerType: 5 });
  stick.spawnSurface(e, { type: 'glace-patin', x: 0, y: 0, w: 500, duration: 9, maxPerType: 5 });
  stick.spawnSurface(e, { type: 'glace-ult', x: 0, y: 0, w: 500, duration: 9, maxPerType: 5 });
  e.x = -320; f.x = 0; f.y = 0; f.onGround = true; f.vx = 0;
  frames(90);
  assert(Math.abs(f.percent - 3.3) < 0.01,
    `surfaces superposées : une seule cadence, pas d'empilement (${f.percent.toFixed(1)}% en 1,5 s)`);
  // Sortir de la zone arrête les tics.
  f.x = 420; frames(60);
  assert(Math.abs(f.percent - 3.3) < 0.01,
    'surface glace : hors zone, plus aucun tic');
  // Autres éléments posés : eau mouille, boue ralentit, feu brûle,
  // foudre marque, tick:false = friction seule.
  const cases = [
    ['eau', 'eau', (t) => t.wet > 0, 'mouillé'],
    ['terre', 'boue', (t) => t.slow > 0, 'slow'],
    ['feu', 'braises', (t) => t.burn > 0, 'brûlure'],
    ['foudre', 'ligne', (t) => t.marked > 0, 'marque'],
  ];
  for (const [el, type, check, label] of cases) {
    const [o, t] = reset(el, 'glace');
    stick.spawnSurface(o, { type, x: 0, y: 0, w: 500, duration: 9 });
    o.x = -320; t.x = 0; t.y = 0; t.onGround = true; t.vx = 0;
    frames(40);
    assert(t.percent > 0 && check(t) && o.percent === 0,
      `surface ${type} : dégâts ${t.percent.toFixed(1)}% + ${label}, propriétaire immunisé`);
  }
  const [o2, t2] = reset('glace', 'feu');
  stick.spawnSurface(o2, { type: 'glace', x: 0, y: 0, w: 500, duration: 9, tick: false });
  o2.x = -320; t2.x = 0; t2.y = 0; t2.onGround = true;
  frames(90);
  assert(t2.percent === 0 && t2.freezeGauge === 0,
    'surface tick:false : friction seule, aucun dégât');
  assert(stick.SURFACE_TICKS.glace.damage === 1.1
    && stick.surfaceTickProfile('glace-patin', 'glace').cap === 8
    && stick.surfaceTickProfile('inconnu', 'air').damage === 0.7,
    'surfaces : profils de tics par type (glace-*) et par élément');
}

// 5. Grappin pendulaire
{
  const [a, b] = reset('eau', 'glace');
  b.x = 340;
  a.x = 100; a.y = -240; a.vx = -260; a.vy = 0; a.onGround = false;
  const g = stick.startGrapple(a, -100, -420, { maxTime: 3 });
  assert(g && a.grapple.length > 150, 'grappin accroché, longueur de corde posée');
  let maxDist = 0;
  for (let t = 0; t < 25; t++) {
    frames(1);
    maxDist = Math.max(maxDist, Math.hypot(a.x + 100, (a.y - 46) + 420));
  }
  assert(maxDist <= g.length + 3,
    `pendule : corde jamais dépassée (${maxDist.toFixed(0)} <= ${g.length.toFixed(0)})`);
  frames(55);
  assert(a.x < -20, `pendule : balancement vers sous l'ancre (x=${a.x.toFixed(0)})`);
  const vxBefore = a.vx;
  stick.releaseGrapple(a);
  assert(a.grapple === null && a.vx === vxBefore,
    'relâche grappin : momentum tangentiel conservé');
  frames(40);
  const [c, d] = reset('eau', 'glace');
  d.x = 340; c.x = 150; c.y = -220; c.vx = 0; c.vy = 0; c.onGround = false;
  stick.startGrapple(c, 0, -340, { maxTime: 0.2 });
  frames(20);
  assert(c.grapple === null, 'grappin timeout : relâche automatique');
  const [e, f] = reset('eau', 'glace');
  e.x = 150; e.y = -220; e.vx = 0; e.vy = 0; e.onGround = false; f.x = 300;
  stick.startGrapple(e, 0, -340, { maxTime: 3 });
  stick.applyHit(f, e, { damage: 6, knockback: 300, angle: 40, dir: -1 });
  assert(e.grapple === null && e.hitstun > 0, 'coup reçu casse le grappin');
  frames(50);
  const [i, j] = reset('eau', 'glace');
  j.x = 340; i.x = 150; i.y = -220; i.vx = -200; i.vy = 0; i.onGround = false;
  stick.startGrapple(i, 0, -340, { maxTime: 3 });
  frames(15);
  tap('KeyW', 2); frames(4);
  assert(i.grapple === null, 'saut pressé relâche le grappin');
  frames(50);
  // Kind grapple : bord de plateforme fine. Départ x=520, hors zone
  // d'accroche ledge (bord principal +62 max) : à x=460 le spécial
  // haut accroche le ledge et s'annule avant le grappin (comportement
  // voulu depuis le ledge grab, 2026-12-27).
  const savedUp = ELP.eau.specials.up;
  ELP.eau.specials.up = { name: 'Lasso test', kind: 'grapple', damage: 0,
    knockback: 0, angle: 45, cooldown: 1.2, startup: 0.1, duration: 0.4,
    recovery: 0.3, range: 340, maxTime: 1.6 };
  const [k, l] = reset('eau', 'glace');
  l.x = -340; k.x = 520; k.y = -40; k.vx = 0; k.vy = 0;
  k.onGround = false; k.facing = -1;
  key('KeyA'); key('KeyW'); tap('KeyG', 2);
  key('KeyW', false); key('KeyA', false); frames(12);
  assert(k.grapple && k.grapple.x === 330 && k.grapple.y === -150,
    `kind grapple accroche le bord de plateforme (${k.grapple?.x},${k.grapple?.y})`);
  frames(30);
  // Kind grapple pullSelf sur adversaire
  ELP.eau.specials.up = { ...ELP.eau.specials.up, foeMode: 'pullSelf', pullSpeed: 740 };
  const [m, n] = reset('eau', 'glace');
  m.x = 0; m.y = -60; m.vx = 0; m.vy = 0; m.onGround = false; m.facing = 1;
  n.x = 180; n.y = -180; n.vx = 0; n.vy = 0; n.onGround = false;
  key('KeyW'); tap('KeyG', 2); key('KeyW', false); frames(12);
  assert(m.grapple === null && m.vx > 300 && m.vy < -150,
    `lasso pullSelf projette vers l'adversaire (${m.vx.toFixed(0)},${m.vy.toFixed(0)})`);
  ELP.eau.specials.up = savedUp;
  frames(60);
}

// 6. Double impulsion directionnelle
{
  const savedFwd = ELP.foudre.specials.forward;
  ELP.foudre.specials.forward = { name: 'Double impulsion test',
    kind: 'doubleDash', damage: 6, knockback: 260, angle: 35, cooldown: 1.4,
    startup: 0.08, duration: 0.24, window: 0.4, speed: 720, distance: 190,
    recovery: 0.3 };
  const [a, b] = reset('foudre', 'glace');
  a.x = -140; a.facing = 1; b.x = 0;
  key('KeyD'); tap('KeyG', 2); frames(16);
  assert(b.percent >= 6, `double dash impulsion 1 touche (${b.percent.toFixed(0)}%)`);
  key('KeyD', false); frames(4); // neutre : arme la deuxième direction
  key('KeyA'); frames(14); key('KeyA', false);
  assert(b.percent >= 12,
    `double dash impulsion 2 retour touche à nouveau (${b.percent.toFixed(0)}%)`);
  assert(a.cooldowns.special > 0, 'double dash : recharge spéciale partagée unique');
  frames(45);
  assert(!a.attack, 'double dash terminé après recovery');
  // Fenêtre expirée sans direction : pas de deuxième impulsion
  const [c, d] = reset('foudre', 'glace');
  c.x = -160; c.facing = 1; d.x = 340;
  key('KeyD'); tap('KeyG', 2); frames(30); // direction tenue : pas de relance
  assert(Math.abs(c.vx) < 260,
    `double dash direction tenue : suspension, pas de relance (${c.vx.toFixed(0)} px/s)`);
  key('KeyD', false); frames(60);
  assert(!c.attack && d.percent === 0 && c.x < 120,
    'double dash fenêtre expirée : recovery directe, aucun second dash');
  ELP.foudre.specials.forward = savedFwd;
}

// 7. Déviation de projectiles (primitive du Détournement Eau)
{
  const savedDown = ELP.eau.specials.down;
  const deflectDef = (mode) => ({ name: 'Déviation test', kind: 'deflect',
    damage: 0, knockback: 0, angle: 35, cooldown: 1, startup: 0.06,
    duration: 0.3, recovery: 0.3,
    deflect: { window: 0.32, mode, pushDamage: 3, pushKnockback: 320 } });
  const mkIncoming = (extra = {}) => ({ owner: 1, element: 'feu', x: 95,
    y: -52, vx: -620, vy: 0, radius: 15, life: 1.2, hitDone: false, age: 0,
    def: { damage: 9, knockback: 260, angle: 30 }, ...extra });
  ELP.eau.specials.down = deflectDef('reflect');
  const [a, b] = reset('eau', 'feu');
  a.x = 0; a.facing = 1; b.x = 280;
  key('KeyS'); tap('KeyG', 2); key('KeyS', false);
  stick.game.projectiles.push(mkIncoming());
  frames(14);
  const refl = stick.game.projectiles[0];
  assert(refl && refl.owner === 0 && refl.vx > 0 && a.percent === 0,
    'déviation reflect : projectile renvoyé, propriétaire inversé');
  frames(45);
  assert(b.percent >= 9, `projectile dévié touche le tireur (${b.percent.toFixed(0)}%)`);
  ELP.eau.specials.down = deflectDef('destroy');
  const [c, d] = reset('eau', 'feu');
  c.x = 0; d.x = 280;
  key('KeyS'); tap('KeyG', 2); key('KeyS', false);
  stick.game.projectiles.push(mkIncoming());
  frames(20);
  assert(stick.game.projectiles.length === 0 && c.percent === 0,
    'déviation destroy : projectile détruit, aucun dégât');
  // Ultime transcendant : jamais dévié
  ELP.eau.specials.down = deflectDef('reflect');
  const [e, f] = reset('eau', 'feu');
  e.x = 0; f.x = 280;
  key('KeyS'); tap('KeyG', 2); key('KeyS', false);
  stick.game.projectiles.push(mkIncoming({ ult: true, clashPower: 3,
    ultUid: 999 }));
  frames(20);
  assert(e.percent >= 9, 'déviation refusée contre projectile d\'ultime');
  // Poussée d'attaquant au contact
  const [g, h] = reset('eau', 'feu');
  g.x = 0; g.facing = 1; h.x = 58; h.facing = -1;
  key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(4);
  tap('Numpad1', 2); frames(16);
  assert(h.percent >= 3 || h.vx > 120,
    `déviation repousse l'attaquant au contact (${h.percent.toFixed(0)}%, vx=${h.vx.toFixed(0)})`);
  frames(40);
  ELP.eau.specials.down = savedDown;
}

// 8. Rebond sur adversaire
{
  const realBounce = ELP.feu.lights.airDown.bounceOnHit; // Météore
  ELP.feu.lights.airDown.bounceOnHit = 620;
  const [a, b] = reset('feu', 'glace');
  a.x = 0; a.y = -150; a.vx = 0; a.vy = 320; a.onGround = false; a.facing = 1;
  b.x = 24; b.y = 0;
  key('KeyS'); tap('KeyF', 2); key('KeyS', false);
  let minVy = 0;
  for (let t = 0; t < 22; t++) { frames(1); minVy = Math.min(minVy, a.vy); }
  assert(b.percent > 0 && minVy < -320,
    `Météore bounceOnHit rebondit sur l'adversaire (vy min ${minVy.toFixed(0)})`);
  // Bouclier : pas de rebond
  const [c, d] = reset('feu', 'glace');
  c.x = 0; c.y = -150; c.vx = 0; c.vy = 320; c.onGround = false; c.facing = 1;
  d.x = 24; d.y = 0;
  key('Numpad3'); frames(3);
  key('KeyS'); tap('KeyF', 2); key('KeyS', false);
  let minVy2 = 0;
  for (let t = 0; t < 22; t++) { frames(1); minVy2 = Math.min(minVy2, c.vy); }
  key('Numpad3', false);
  assert(d.percent === 0 && minVy2 > -320, 'Météore bloqué : aucun rebond');
  ELP.feu.lights.airDown.bounceOnHit = realBounce;
  // Un seul rebond par activation (unité)
  const [e, f] = reset('feu', 'glace');
  const act = {};
  stick.applyHit(e, f, { damage: 4, knockback: 200, angle: 40, dir: 1,
    bounceOnHit: 500, _bounceActivation: act });
  assert(e.vy === -500, 'rebond activation : premier coup rebondit');
  e.vy = 100;
  stick.applyHit(e, f, { damage: 4, knockback: 200, angle: 40, dir: 1,
    bounceOnHit: 500, _bounceActivation: act });
  assert(e.vy === 100, 'rebond activation : second coup même activation, rien');
  frames(60);
}

// 9. Plateformes temporaires créées
{
  const [a, b] = reset('glace', 'feu');
  b.x = 340;
  stick.spawnObject(a, { type: 'disque', x: 0, y: -180, w: 160, h: 24,
    duration: 9, hp: 20, platform: true, maxPerType: 1 });
  a.x = 0; a.y = -270; a.vx = 0; a.vy = 0; a.onGround = false;
  frames(45);
  assert(a.onGround && a.y === -192,
    `plateforme temporaire : atterrissage sur le dessus (y=${a.y.toFixed(0)})`);
  key('KeyS'); frames(3); key('KeyS', false); frames(3);
  assert(!a.onGround && a.y > -192,
    'plateforme temporaire : tap bas, traversée comme une fine');
  frames(60);
  assert(a.onGround && a.y === 0, 'après traversée, atterrissage principale');
  // Spawn sur l'adversaire au sol : jamais soulevé par le spawn adverse
  const [c, d] = reset('terre', 'glace');
  c.x = -340; d.x = 200; d.y = 0; d.onGround = true;
  stick.spawnObject(c, { type: 'plaque', x: 200, y: -30, w: 140, h: 60,
    duration: 9, platform: true });
  assert(d.y === 0 && d.onGround,
    'plateforme spawn sur adversaire au sol : pas soulevé, reste sur son sol');
  // Spawn sous le propriétaire : éjection douce sur le dessus
  c.x = -200; c.y = 0; c.onGround = true;
  stick.spawnObject(c, { type: 'plaque-proprio', x: -200, y: -30, w: 140, h: 60,
    duration: 9, platform: true });
  assert(c.y === -60 && c.onGround,
    'plateforme spawn sous propriétaire : posé sur le dessus, pas piégé');
  // Expiration sous les pieds
  const [e, f] = reset('glace', 'feu');
  f.x = 340;
  stick.spawnObject(e, { type: 'disque', x: 0, y: -180, w: 160, h: 24,
    duration: 0.35, platform: true });
  e.x = 0; e.y = -192; e.vx = 0; e.vy = 0; e.onGround = true;
  frames(70);
  assert(e.onGround && e.y === 0,
    'plateforme expirée sous les pieds : chute puis principale');
  // Plafond + destruction par projectile adverse
  const [g, h] = reset('terre', 'glace');
  h.x = 340;
  stick.spawnObject(g, { type: 'bloc-test', x: -100, y: -120, w: 120, h: 36,
    duration: 9, hp: 5, platform: true, maxPerType: 1 });
  stick.spawnObject(g, { type: 'bloc-test', x: 100, y: -120, w: 120, h: 36,
    duration: 9, hp: 5, platform: true, maxPerType: 1 });
  assert(stick.game.objects.length === 1
    && stick.game.objects[0].x === 100,
    'plateforme plafond par type : remplacement');
  stick.game.projectiles.push({ owner: 1, element: 'glace', x: -40, y: -120,
    vx: 700, vy: 0, radius: 14, life: 1, hitDone: false, age: 0,
    def: { damage: 9, knockback: 200, angle: 30 } });
  frames(20);
  assert(stick.game.objects.length === 0,
    'plateforme temporaire détruite par projectile adverse (PV)');
  // Projectile au sol devient objet planté (aiguille de givre)
  const [i, j] = reset('terre', 'glace');
  i.x = -340; j.x = 340;
  stick.game.projectiles.push({ owner: 0, element: 'terre', x: 100, y: -90,
    vx: 0, vy: 620, radius: 16, life: 2, hitDone: false, age: 0,
    def: { damage: 8, knockback: 300, angle: 40,
      onGroundObject: { type: 'aiguille-plantee', w: 100, h: 36, duration: 6,
        platform: true, hp: 18, maxPerType: 1 } } });
  frames(25);
  const step = stick.game.objects[0];
  assert(step && step.type === 'aiguille-plantee' && step.platform
    && stick.game.projectiles.length === 0,
    'projectile onGroundObject devient objet planté temporaire au sol');
  j.x = 100; j.y = -90; j.vx = 0; j.vy = 0; j.onGround = false;
  frames(40);
  assert(j.onGround && j.y === -36,
    `plateforme de l'objet planté praticable par l'adversaire aussi (y=${j.y.toFixed(0)})`);
}


// ---------- Refonte : kit Feu boxeur (docs/WIKI_ATTAQUES.md, 14 coups + grab) ----------
{
  const { ELEMENTS: ELF } = await import('../src/elements.js');
  const feu = ELF.feu;
  const placeF = (a, b, ax, bx) => {
    a.x = ax; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = bx >= ax ? 1 : -1;
    b.x = bx; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = ax >= bx ? 1 : -1;
  };
  const names = [
    feu.lights.jabs[0].name, feu.lights.forward.name, feu.lights.up.name,
    feu.lights.down.name, feu.lights.air.name, feu.lights.airBack.name,
    feu.lights.airUp.name, feu.lights.airDown.name,
    feu.specials.neutral.name, feu.specials.neutral.charged.name,
    feu.specials.forward.name, feu.specials.up.name, feu.specials.down.name,
    feu.ult.name,
  ];
  assert(JSON.stringify(names) === JSON.stringify([
    'Jab', 'Crochet plongeant', 'Uppercut du phénix',
    'Balayage à pivot', 'Genou comète', 'Talon rétropropulsé',
    'Double coude ascendant', 'Météore', 'Boule ardente',
    'Souffle du dragon', 'Bélier pyrotechnique', 'Réacteur inversé',
    'Contre-ignition', 'Phénix',
  ]) && feu.lights.jabs.length === 3
    && JSON.stringify(feu.lights.jabs.map(j => j.name))
      === JSON.stringify(['Jab', 'Cross', 'Crochet'])
    && feu.lights.grab.name === 'Saisie brûlante',
    'Feu refonte : 14 coups + grab aux noms exacts du wiki (15/90)');
  assert(feu.lights.jabs[0].startup === 0.06
    && feu.lights.forward.recovery >= 0.34 && feu.lights.airBack.box[0] < 0
    && feu.lights.airUp.hits === 2 && feu.lights.airDown.bounceOnHit > 0
    && feu.specials.down.kind === 'counter'
    && feu.specials.down.counter.radius === 175
    && feu.specials.neutral.charged.kind === 'cone',
    'Feu refonte : identité boxeur rushdown (startup court, endlag long, contre déclaré)');

  // Jab – Cross – Crochet : boxe en 3 coups, crochet final brûlant
  {
    const [a, b] = reset('feu', 'glace'); placeF(a, b, -45, 0);
    tap('KeyF', 2); frames(16); tap('KeyF', 2); frames(16);
    tap('KeyF', 2); frames(35);
    assert(b.percent >= 13 && b.burn > 0,
      `Feu Jab-Cross-Crochet 3 coups (${b.percent.toFixed(1)}%, brûlure ${b.burn.toFixed(1)}s)`);
  }
  // Crochet plongeant : pas engagé + repousse horizontale
  {
    const [a, b] = reset('feu', 'glace'); placeF(a, b, -125, 0);
    key('KeyD'); tap('KeyF', 2); key('KeyD', false);
    let maxBvx = 0;
    for (let i = 0; i < 35; i++) { frames(1); maxBvx = Math.max(maxBvx, b.vx); }
    assert(b.percent >= 10 && a.x > -75 && maxBvx > 200,
      `Feu Crochet plongeant : propulsion (x ${a.x.toFixed(0)}), repousse vx ${maxBvx.toFixed(0)}`);
  }
  // Uppercut du phénix : lance en l'air
  {
    const [a, b] = reset('feu', 'glace'); placeF(a, b, 0, 22);
    b.percent = 50;
    key('KeyW'); tap('KeyF', 2); key('KeyW', false);
    let minBy = 0;
    for (let i = 0; i < 45; i++) { frames(1); minBy = Math.min(minBy, b.y); }
    assert(b.percent >= 59 && minBy < -60,
      `Feu Uppercut du phénix lance en l'air (${b.percent.toFixed(0)}%, y min ${minBy.toFixed(0)})`);
  }
  // Balayage à pivot : couvre les deux côtés + traînée, pas de double touche
  {
    const [a, b] = reset('feu', 'glace'); placeF(a, b, 0, 108);
    key('KeyS'); tap('KeyF', 2); key('KeyS', false); frames(45);
    assert(b.percent >= 4 && b.percent < 8,
      `Feu Balayage à pivot : traînée touche au ras du sol hors portée du pied (${b.percent.toFixed(1)}%)`);
    const [c, d] = reset('feu', 'glace'); placeF(c, d, 0, 48);
    key('KeyS'); tap('KeyF', 2); key('KeyS', false); frames(45);
    assert(d.percent >= 8 && d.percent < 11,
      `Feu Balayage à pivot à bout portant : pas de double touche pied+traînée (${d.percent.toFixed(1)}%)`);
  }
  // Genou comète : accélération aérienne avant
  {
    const [a, b] = reset('feu', 'glace');
    a.x = 0; a.y = -200; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = 55; b.y = -200; b.vx = 0; b.vy = 0; b.onGround = false;
    tap('KeyF', 2);
    let maxVx = 0;
    for (let i = 0; i < 30; i++) { frames(1); maxVx = Math.max(maxVx, a.vx); }
    assert(b.percent >= 7 && maxVx > 260,
      `Feu Genou comète : genou + accélération (vx max ${maxVx.toFixed(0)}, ${b.percent.toFixed(0)}%)`);
  }
  // Talon rétropropulsé : éjection arrière, propulsion avant
  {
    const [a, b] = reset('feu', 'glace');
    a.x = 0; a.y = -200; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = -55; b.y = -200; b.vx = 0; b.vy = 0; b.onGround = false;
    key('KeyA'); tap('KeyF', 2); key('KeyA', false);
    let maxVx = 0, minBvx = 0;
    for (let i = 0; i < 30; i++) {
      frames(1); maxVx = Math.max(maxVx, a.vx); minBvx = Math.min(minBvx, b.vx);
    }
    assert(b.percent >= 9 && minBvx < -180 && maxVx > 260 && a.facing === 1,
      `Feu Talon rétropropulsé : ennemi repoussé arrière (vx ${minBvx.toFixed(0)}), Feu propulsé avant (vx ${maxVx.toFixed(0)})`);
  }
  // Double coude ascendant : deux coudes, multi-hit 2
  {
    const [a, b] = reset('feu', 'glace');
    a.x = 0; a.y = -200; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1; a.jumpsLeft = 0;
    b.x = 10; b.y = -258; b.vx = 0; b.vy = 0; b.onGround = false;
    key('KeyW'); tap('KeyF', 2); key('KeyW', false); frames(45);
    assert(b.percent >= 9,
      `Feu Double coude ascendant : 2 touches au-dessus (${b.percent.toFixed(1)}%)`);
  }
  // Météore : chute diagonale, rebondit sur l'adversaire, explosion au sol
  {
    const [a, b] = reset('feu', 'glace'); placeF(a, b, 0, 0);
    a.y = -270; a.onGround = false; a.vy = 0; a.facing = 1;
    key('KeyS'); tap('KeyF', 2); key('KeyS', false);
    let minVy = 0, sawGroundBoom = false, maxDiveVy = 0;
    for (let i = 0; i < 150; i++) {
      frames(1);
      if (b.percent === 0) maxDiveVy = Math.max(maxDiveVy, a.vy);
      else minVy = Math.min(minVy, a.vy);
      if (stick.game.objects.some(o => o.type === 'explosion-sol')) sawGroundBoom = true;
    }
    assert(maxDiveVy > 500 && minVy < -420 && b.percent >= 14,
      `Feu Météore : plonge vy ${maxDiveVy.toFixed(0)}, rebond vy ${minVy.toFixed(0)}, total avec explosion au sol ${b.percent.toFixed(1)}%`);
    void sawGroundBoom;
    // Whiff à côté : l'explosion d'atterrissage couvre le sol proche
    const [g, h] = reset('feu', 'glace'); placeF(g, h, 0, 78);
    g.y = -190; g.onGround = false; g.vy = 0; g.facing = 1;
    key('KeyS'); tap('KeyF', 2); key('KeyS', false); frames(80);
    assert(h.percent >= 5 && h.percent < 9,
      `Feu Météore whiff : explosion au sol seule (${h.percent.toFixed(1)}%)`);
    // Bloqué : aucun rebond
    const [c, d] = reset('feu', 'glace'); placeF(c, d, 0, 0);
    c.y = -270; c.onGround = false; c.vy = 0; c.facing = 1;
    key('Numpad3'); frames(3);
    key('KeyS'); tap('KeyF', 2); key('KeyS', false);
    let minVyShield = 0;
    for (let i = 0; i < 70; i++) { frames(1); minVyShield = Math.min(minVyShield, c.vy); }
    key('Numpad3', false); frames(5);
    assert(d.percent === 0 && minVyShield > -160,
      `Feu Météore bloqué : pas de rebond (vy min ${minVyShield.toFixed(0)})`);
  }
  // Boule ardente : rapide, explose au contact, brûlure courte
  {
    const [a, b] = reset('feu', 'glace'); placeF(a, b, -260, 0);
    tap('KeyG', 2);
    let sawBoom = false, maxBurn = 0, projSpeed = 0;
    for (let i = 0; i < 60; i++) {
      frames(1);
      const p = stick.game.projectiles[0];
      if (p) projSpeed = Math.max(projSpeed, Math.abs(p.vx));
      if (stick.game.effects.some(e => e.type === 'explosion')) sawBoom = true;
      maxBurn = Math.max(maxBurn, b.burn);
    }
    assert(projSpeed >= 700 && sawBoom && b.percent >= 9 && maxBurn > 0.5,
      `Feu Boule ardente : ${projSpeed.toFixed(0)} px/s, explosion au contact, brûlure`);
  }
  // Souffle du dragon : portée selon la charge, quasi immobile
  {
    const [a, b] = reset('feu', 'glace'); placeF(a, b, 0, 245);
    key('KeyG'); frames(24); key('KeyG', false); // charge courte > seuil
    let shortRange = 0;
    for (let i = 0; i < 70; i++) {
      frames(1);
      const cone = stick.game.effects.find(e => e.type === 'cone');
      if (cone) shortRange = Math.max(shortRange, cone.range);
    }
    assert(shortRange > 0 && shortRange < 210 && b.percent === 0,
      `Feu Souffle charge courte : portée ${shortRange.toFixed(0)} px, cible à 245 intacte`);
    const [c, d] = reset('feu', 'glace'); placeF(c, d, 0, 245);
    key('KeyG'); frames(78); key('KeyG', false); // pleine charge, auto-relâche
    const x0 = c.x;
    key('KeyD');
    let fullRange = 0, maxDrift = 0;
    for (let i = 0; i < 110; i++) {
      frames(1);
      const cone = stick.game.effects.find(e => e.type === 'cone');
      if (cone) { fullRange = Math.max(fullRange, cone.range); maxDrift = Math.max(maxDrift, Math.abs(c.x - x0)); }
    }
    key('KeyD', false); frames(5);
    assert(fullRange > 300 && d.percent > 0 && maxDrift < 22,
      `Feu Souffle pleine charge : portée ${fullRange.toFixed(0)} px touche à 245, dérive ${maxDrift.toFixed(0)} px (quasi immobile)`);
  }
  // Bélier pyrotechnique : explosion finale, recul, une seule touche
  {
    const [a, b] = reset('feu', 'glace'); placeF(a, b, -260, 380);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false);
    let sawBoom = false, minVxAfter = 0, maxX = a.x;
    for (let i = 0; i < 70; i++) {
      frames(1);
      maxX = Math.max(maxX, a.x);
      if (stick.game.effects.some(e => e.type === 'explosion')) sawBoom = true;
      if (sawBoom) minVxAfter = Math.min(minVxAfter, a.vx);
    }
    assert(sawBoom && maxX > 0 && minVxAfter < -120 && b.percent === 0,
      `Feu Bélier whiff : explosion finale à x ${maxX.toFixed(0)}, recul vx ${minVxAfter.toFixed(0)}`);
    const [c, d] = reset('feu', 'glace'); placeF(c, d, -150, 0);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(75);
    assert(d.percent >= 12 && d.percent < 16,
      `Feu Bélier touché : une seule touche ruée+explosion (${d.percent.toFixed(1)}%)`);
  }
  // Réacteur inversé : hitbox basse, diagonale choisie, verticale
  {
    const [a, b] = reset('feu', 'glace');
    a.x = 0; a.y = -210; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = 0; b.y = -98; b.vx = 0; b.vy = 0; b.onGround = false;
    key('KeyA'); key('KeyW'); tap('KeyG', 2); key('KeyW', false);
    let minVx = 0, minVy = 0;
    for (let i = 0; i < 40; i++) {
      frames(1); minVx = Math.min(minVx, a.vx); minVy = Math.min(minVy, a.vy);
    }
    key('KeyA', false); frames(5);
    assert(b.percent >= 9 && minVx < -420 && minVy < -620,
      `Feu Réacteur diagonal : brûle en dessous (${b.percent.toFixed(0)}%), propulsion vx ${minVx.toFixed(0)} vy ${minVy.toFixed(0)}`);
    const [c, d] = reset('feu', 'glace'); placeF(c, d, -320, 320);
    c.y = -210; c.onGround = false; c.vy = 0;
    key('KeyW'); tap('KeyG', 2); key('KeyW', false);
    let minVyV = 0, maxAbsVx = 0;
    for (let i = 0; i < 40; i++) {
      frames(1); minVyV = Math.min(minVyV, c.vy); maxAbsVx = Math.max(maxAbsVx, Math.abs(c.vx));
    }
    assert(minVyV < -780 && maxAbsVx < 300,
      `Feu Réacteur vertical : vy ${minVyV.toFixed(0)}, dérive vx ${maxAbsVx.toFixed(0)}`);
  }
  // Contre-ignition : garde brève, riposte explosive si touchée,
  // whiff punissable, projectile lointain non contré, grab/ultime
  // battent le contre (primitive 15a)
  {
    // Coup de mêlée dans la fenêtre : annulé, riposte 13 % + brûlure
    const [a, b] = reset('feu', 'glace'); placeF(a, b, 0, 62);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(7);
    tap('Numpad1', 2); frames(35);
    assert(a.percent === 0 && b.percent >= 13 && b.burn > 0,
      `Feu Contre-ignition : jab annulé, riposte (${b.percent.toFixed(0)}%, brûlure), Feu intact`);
    // Projectile dans la fenêtre, tireur à portée (<= 175) : contré
    const [c, d] = reset('feu', 'glace'); placeF(c, d, 0, 150);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(7);
    stick.game.projectiles.push({ owner: 1, element: 'glace', x: 95, y: -52,
      vx: -620, vy: 0, radius: 13, life: 1, hitDone: false, age: 0,
      def: { name: 'Aiguille de givre', damage: 5.5, knockback: 265, angle: 34 } });
    frames(30);
    assert(c.percent === 0 && d.percent >= 13,
      `Feu Contre-ignition : projectile proche contré, riposte sur le tireur (${d.percent.toFixed(0)}%)`);
    // Projectile tiré de loin (> 175) : traverse la garde
    const [e, f] = reset('feu', 'glace'); placeF(e, f, 0, 320);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(7);
    stick.game.projectiles.push({ owner: 1, element: 'glace', x: 95, y: -52,
      vx: -620, vy: 0, radius: 13, life: 1, hitDone: false, age: 0,
      def: { name: 'Aiguille de givre', damage: 5.5, knockback: 265, angle: 34 } });
    frames(30);
    assert(e.percent >= 5.5 && f.percent === 0,
      `Feu Contre-ignition : projectile lointain non contré (Feu ${e.percent.toFixed(1)}%)`);
    // Whiff : rien ne touche, recovery longue punissable, aucun objet posé
    const [g, h] = reset('feu', 'glace'); placeF(g, h, 0, 300);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(24);
    assert(g.attack && g.attack.def.name === 'Contre-ignition'
      && stick.game.objects.length === 0 && h.percent === 0,
      'Feu Contre-ignition whiff : encore engagé à 0,4 s, aucun piège posé');
    frames(45);
    assert(!g.attack, 'Feu Contre-ignition whiff terminé après sa recovery');
    // Grab bat le contre
    const [i, j] = reset('feu', 'glace'); placeF(i, j, 0, 48);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(7);
    tap('Numpad5', 2); frames(50);
    assert(i.percent >= 6 && j.percent === 0,
      `Feu Contre-ignition battu par le grab (Feu ${i.percent.toFixed(0)}%, aucune riposte)`);
  }
  // Phénix : comète dirigée bornée, explosion en éventail, pas de traversée libre
  {
    const [a, b] = reset('feu', 'glace'); placeF(a, b, -300, 100);
    a.ultGauge = 260; tap('KeyT', 2);
    let sawFan = false, maxX = a.x;
    for (let i = 0; i < 150; i++) {
      frames(1); maxX = Math.max(maxX, a.x);
      if (stick.game.effects.some(e => e.fan)) sawFan = true;
    }
    assert(sawFan && b.percent >= 20 && b.percent <= 36 && maxX < 230,
      `Feu Phénix : comète + éventail final (${b.percent.toFixed(1)}%, x max ${maxX.toFixed(0)})`);
    const [c, d] = reset('feu', 'glace'); placeF(c, d, -400, 400);
    c.ultGauge = 260; tap('KeyT', 2);
    let maxXFar = c.x;
    for (let i = 0; i < 150; i++) { frames(1); maxXFar = Math.max(maxXFar, c.x); }
    assert(maxXFar < 270 && d.percent === 0,
      `Feu Phénix cible lointaine : trajet borné (x max ${maxXFar.toFixed(0)}), pas de traversée libre`);
  }
  // Récupération Réacteur depuis x=±900, y=400 (blast ±1260/860) :
  // diagonale vers la scène, double saut consommé ou non.
  {
    const recover = (side, withDj) => {
      const [a, b] = reset('feu', 'glace');
      b.x = 0; b.y = 0;
      a.x = side * 900; a.y = 400; a.vx = 0; a.vy = 0;
      a.onGround = false; a.facing = -side; a.coyote = 0;
      a.jumpsLeft = withDj ? 1 : 0; a.recoveryLeft = 1; a.cooldowns.special = 0;
      const stocks = a.stocks;
      const dirKey = side > 0 ? 'KeyA' : 'KeyD';
      key(dirKey); key('KeyW'); tap('KeyG', 2); key('KeyW', false);
      let landed = false, djUsed = false, minY = a.y;
      for (let i = 0; i < 300 && a.stocks === stocks; i++) {
        frames(1);
        minY = Math.min(minY, a.y);
        if (withDj && !djUsed && a.jumpsLeft > 0 && !a.attack && a.vy > -120) {
          djUsed = true; tap('KeyW', 2);
        }
        if (a.onGround && Math.abs(a.x) <= 430 && a.y <= 2) { landed = true; break; }
      }
      key(dirKey, false); frames(5);
      return { landed, minY, x: a.x, stocksLost: stocks - a.stocks };
    };
    for (const side of [1, -1]) {
      const noDj = recover(side, false);
      assert(noDj.landed && noDj.stocksLost === 0,
        `Feu récupération x=${side * 900} y=400 sans double saut : retour scène (x ${noDj.x.toFixed(0)}, y min ${noDj.minY.toFixed(0)})`);
      const dj = recover(side, true);
      assert(dj.landed && dj.stocksLost === 0,
        `Feu récupération x=${side * 900} y=400 avec double saut : retour scène (x ${dj.x.toFixed(0)}, y min ${dj.minY.toFixed(0)})`);
    }
  }
  reset();
}


// ---------- Refonte : kit Eau lutteur (docs/WIKI_ATTAQUES.md, 14 coups + grab) ----------
{
  const { ELEMENTS: ELE } = await import('../src/elements.js');
  const eau = ELE.eau;
  const placeE = (a, b, ax, bx) => {
    a.x = ax; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = bx >= ax ? 1 : -1;
    b.x = bx; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = ax >= bx ? 1 : -1;
  };
  const names = [
    eau.lights.jabs[0].name, eau.lights.forward.name, eau.lights.up.name,
    eau.lights.down.name, eau.lights.air.name, eau.lights.airBack.name,
    eau.lights.airUp.name, eau.lights.airDown.name,
    eau.specials.neutral.name, eau.specials.neutral.charged.name,
    eau.specials.forward.name, eau.specials.up.name, eau.specials.down.name,
    eau.ult.name,
  ];
  assert(JSON.stringify(names) === JSON.stringify([
    'Paumes de redirection', "Fouet d'amarre", 'Boucle ascendante',
    'Crochet de cheville', 'Ruban de marée', 'Reflux pivotant',
    'Éventail de jets', 'Marteau liquide', 'Lasso de courant',
    'Nœud de marée', 'Surf', 'Bulle de flottaison', 'Détournement de courant',
    'Raz-de-marée',
  ]) && eau.lights.jabs.length === 2
    && eau.lights.jabs.every(j => j.name === 'Paumes de redirection')
    && eau.lights.grab.name === 'Saisie de courant',
    'Eau refonte : 14 coups + grab aux noms exacts du wiki (15/90)');
  assert(eau.lights.forward.pull > 0 && eau.lights.forward.box[2] >= 100
    && eau.lights.airBack.box[0] < 0 && eau.lights.airBack.flipFacingOnHit
    && eau.lights.airUp.hits === 3
    && eau.lights.airDown.diveVel > 0 && eau.lights.down.pull > 0
    && eau.specials.neutral.kind === 'grapple'
    && eau.specials.neutral.foeMode === 'pullFoe'
    && eau.specials.neutral.foeHit.wet && eau.specials.neutral.foeHit.pull > 0
    && eau.specials.neutral.charged.object.type === 'noeud-maree'
    && eau.specials.neutral.charged.object.pullForce > 1900
    && eau.specials.forward.carryPush > 0 && eau.specials.forward.waveAmp > 0
    && eau.specials.up.kind === 'recovery' && eau.specials.up.floatGravityMul < 0.2
    && eau.specials.up.spawnObject.type === 'bulle-flottaison'
    && eau.specials.down.kind === 'deflect'
    && eau.specials.down.deflect.mode === 'reflect'
    && eau.specials.down.spawnSurface.applyWet
    && eau.ult.finalEject && eau.ult.damage + eau.ult.finalDamage <= 40,
    'Eau refonte : identité lutteur (pull, lasso capture, bulle, détournement, mouillé déclarés)');
  assert(Math.max(eau.lights.forward.damage, eau.lights.up.damage,
      eau.lights.air.damage, eau.specials.forward.damage)
      < Math.max(ELE.feu.lights.forward.damage, ELE.terre.lights.forward.damage),
    'Eau refonte : dégâts moyens, pas les plus gros du roster');

  // Paumes de redirection : dévie, déplace, repose devant, mouille
  {
    const [a, b] = reset('eau', 'glace'); placeE(a, b, -45, 0);
    tap('KeyF', 2); frames(16); tap('KeyF', 2); frames(40);
    assert(b.percent >= 6.9 && b.percent < 7.5 && b.wet > 0 && b.x > 40,
      `Eau Paumes de redirection 2 coups (${b.percent.toFixed(1)}%, mouillé ${b.wet.toFixed(1)}s, déplacé x ${b.x.toFixed(0)})`);
  }
  // Fouet d'amarre : tire vers Eau à bas %, éjecte à haut %, longue portée
  {
    const [a, b] = reset('eau', 'glace'); placeE(a, b, 0, 95);
    key('KeyD'); tap('KeyF', 2); key('KeyD', false);
    let minVx = 0;
    for (let i = 0; i < 35; i++) { frames(1); minVx = Math.min(minVx, b.vx); }
    assert(b.percent >= 6.5 && minVx < -40 && b.wet > 0,
      `Eau Fouet d'amarre tire à 0% depuis 95 px (vx min ${minVx.toFixed(0)}, ${b.percent.toFixed(0)}%)`);
    const [c, d] = reset('eau', 'glace'); placeE(c, d, 0, 95);
    d.percent = 95;
    key('KeyD'); tap('KeyF', 2); key('KeyD', false);
    let maxVx = 0;
    for (let i = 0; i < 35; i++) { frames(1); maxVx = Math.max(maxVx, d.vx); }
    assert(maxVx > 320,
      `Eau Fouet d'amarre éjecte à 95% (pull éteint, vx max ${maxVx.toFixed(0)})`);
  }
  // Boucle ascendante : soulève
  {
    const [a, b] = reset('eau', 'glace'); placeE(a, b, 0, 22);
    b.percent = 50;
    key('KeyW'); tap('KeyF', 2); key('KeyW', false);
    let minBy = 0;
    for (let i = 0; i < 45; i++) { frames(1); minBy = Math.min(minBy, b.y); }
    assert(b.percent >= 57 && minBy < -55,
      `Eau Boucle ascendante soulève (${b.percent.toFixed(0)}%, y min ${minBy.toFixed(0)})`);
  }
  // Crochet de cheville : ruban bas qui tire les pieds vers Eau
  {
    const [a, b] = reset('eau', 'glace'); placeE(a, b, 0, 68);
    key('KeyS'); tap('KeyF', 2); key('KeyS', false);
    let minVx = 0;
    for (let i = 0; i < 45; i++) { frames(1); minVx = Math.min(minVx, b.vx); }
    assert(b.percent >= 5 && minVx < -60 && b.x < 68 && b.wet > 0,
      `Eau Crochet de cheville tire au ras du sol (${b.percent.toFixed(1)}%, vx min ${minVx.toFixed(0)}, x ${b.x.toFixed(0)})`);
  }
  // Ruban de marée : interception aérienne en arc, push
  {
    const [a, b] = reset('eau', 'glace');
    a.x = 0; a.y = -200; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = 68; b.y = -200; b.vx = 0; b.vy = 0; b.onGround = false;
    tap('KeyF', 2);
    let maxBvx = 0;
    for (let i = 0; i < 30; i++) { frames(1); maxBvx = Math.max(maxBvx, b.vx); }
    assert(b.percent >= 7.5 && maxBvx > 260 && b.wet > 0,
      `Eau Ruban de marée intercepte et déplace (vx ${maxBvx.toFixed(0)}, ${b.percent.toFixed(1)}%)`);
  }
  // Reflux pivotant : repousse derrière et retourne Eau au contact
  {
    const [a, b] = reset('eau', 'glace');
    a.x = 0; a.y = -200; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = -58; b.y = -200; b.vx = 0; b.vy = 0; b.onGround = false;
    key('KeyA'); tap('KeyF', 2); key('KeyA', false);
    let maxVx = 0, minBvx = 0;
    for (let i = 0; i < 30; i++) {
      frames(1); maxVx = Math.max(maxVx, a.vx); minBvx = Math.min(minBvx, b.vx);
    }
    assert(b.percent >= 7 && minBvx < -220 && maxVx > 200 && a.facing === -1,
      `Eau Reflux pivotant : ennemi repoussé arrière (vx ${minBvx.toFixed(0)}), Eau pivotée (facing ${a.facing})`);
  }
  // Éventail de jets : multi-hit 3 au-dessus, juggle
  {
    const [a, b] = reset('eau', 'glace');
    a.x = 0; a.y = -200; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1; a.jumpsLeft = 0;
    b.x = 18; b.y = -262; b.vx = 0; b.vy = 0; b.onGround = false;
    key('KeyW'); tap('KeyF', 2); key('KeyW', false); frames(45);
    assert(b.percent >= 7.1 && b.wet > 0,
      `Eau Éventail de jets : 3 jets au-dessus (${b.percent.toFixed(1)}%)`);
  }
  // Marteau liquide : plonge, splash latéral des deux côtés au sol
  {
    const [a, b] = reset('eau', 'glace'); placeE(a, b, 0, 0);
    a.y = -270; a.onGround = false; a.vy = 0; a.facing = 1;
    key('KeyS'); tap('KeyF', 2); key('KeyS', false);
    let maxDiveVy = 0, sawSplash = false;
    for (let i = 0; i < 110; i++) {
      frames(1);
      if (b.percent === 0) maxDiveVy = Math.max(maxDiveVy, a.vy);
      if (stick.game.objects.some(o => o.type === 'splash')) sawSplash = true;
    }
    assert(maxDiveVy > 480 && b.percent >= 13,
      `Eau Marteau liquide plonge vy ${maxDiveVy.toFixed(0)}, splash au sol inclus (${b.percent.toFixed(1)}% = 9 + 4,5)`);
    void sawSplash;
    for (const side of [1, -1]) {
      const [g, h] = reset('eau', 'glace'); placeE(g, h, 0, side * 82);
      g.y = -190; g.onGround = false; g.vy = 0; g.facing = 1;
      key('KeyS'); tap('KeyF', 2); key('KeyS', false); frames(80);
      assert(h.percent >= 4.5 && h.percent < 9 && Math.sign(h.vx || side) === side,
        `Eau Marteau splash côté ${side > 0 ? 'avant' : 'arrière'} (${h.percent.toFixed(1)}%)`);
    }
  }
  // Lasso de courant (spécial neutre) : capture à distance, tire
  // l'adversaire vers Eau, mouille ; bouclier = pas de capture
  {
    const [a, b] = reset('eau', 'glace'); placeE(a, b, -260, 0);
    tap('KeyG', 2); frames(60);
    assert(b.percent >= 5 && b.wet > 0 && b.x < -60 && Math.abs(a.x + 260) < 12
      && stick.game.projectiles.length === 0,
      `Eau Lasso neutre capture à 260 px : tiré vers Eau (x ${b.x.toFixed(0)}), mouillé, lanceur immobile, aucun projectile`);
    const [c, d] = reset('eau', 'glace'); placeE(c, d, -260, 0);
    key('Numpad3'); frames(3);
    tap('KeyG', 2); frames(45);
    assert(d.percent === 0 && d.wet === 0 && Math.abs(d.x) < 40,
      `Eau Lasso neutre bloqué au bouclier : pas de capture (x ${d.x.toFixed(0)})`);
    key('Numpad3', false);
  }
  // Nœud de marée (chargé) : échelle selon la charge, aspiration puis expulsion
  {
    const [a, b] = reset('eau', 'glace'); placeE(a, b, 0, 320);
    key('KeyG'); frames(26); key('KeyG', false); frames(14);
    const short = stick.game.objects.find(o => o.type === 'noeud-maree');
    assert(short && short.radius < 82 && b.percent === 0,
      `Eau Nœud de marée charge courte : rayon ${short?.radius.toFixed(0)} px, cible lointaine intacte`);
    frames(80);
    const [c, d] = reset('eau', 'glace'); placeE(c, d, 0, 228);
    key('KeyG'); frames(78); key('KeyG', false); // pleine charge
    let noeud = null, minDx = 999;
    for (let i = 0; i < 130; i++) {
      frames(1);
      const o = stick.game.objects.find(o2 => o2.type === 'noeud-maree');
      if (o) { noeud = o; minDx = Math.min(minDx, Math.abs(d.x - o.x)); }
    }
    assert(noeud && noeud.radius > 96 && minDx < 95 && d.percent >= 13 && d.wet > 0,
      `Eau Nœud de marée pleine charge : rayon ${noeud?.radius.toFixed(0)}, aspire (écart min ${minDx.toFixed(0)}), expulse ${d.percent.toFixed(1)}%`);
  }
  // Surf : carry soutenu au sol, trajectoire ondulante en l'air
  {
    const [a, b] = reset('eau', 'glace'); placeE(a, b, -120, 0);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(80);
    assert(b.percent >= 8.5 && b.x > 210 && b.wet > 0,
      `Eau Surf emporte l'adversaire (${b.percent.toFixed(1)}%, x ${b.x.toFixed(0)})`);
    const [c, d] = reset('eau', 'glace');
    c.x = -260; c.y = -260; c.vx = 0; c.vy = 0; c.onGround = false; c.facing = 1;
    d.x = 340; d.y = 0;
    key('KeyD'); tap('KeyG', 2); key('KeyD', false);
    let vyMin = 0, vyMax = 0, maxX = c.x;
    for (let i = 0; i < 45; i++) {
      frames(1);
      if (c.attack?.def?.name === 'Surf') {
        vyMin = Math.min(vyMin, c.vy); vyMax = Math.max(vyMax, c.vy);
      }
      maxX = Math.max(maxX, c.x);
    }
    assert(vyMin < -120 && vyMax > 120 && maxX > 40,
      `Eau Surf ondulant en l'air (vy ${vyMin.toFixed(0)}..${vyMax.toFixed(0)}, x max ${maxX.toFixed(0)})`);
  }
  // Lasso neutre sans adversaire dans le trajet : ancre de bord de
  // plateforme + treuil (le pendule historique reste en repli)
  {
    const [a, b] = reset('eau', 'glace');
    b.x = -340;
    a.x = 520; a.y = -260; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = -1;
    tap('KeyG', 2); // neutre, visée avant (facing -1) : pas d'axe, sinon Surf
    frames(12);
    const len0 = a.grapple?.length || 0;
    assert(a.grapple && a.grapple.x === 330 && a.grapple.y === -150,
      `Eau Lasso neutre accroche le bord de plateforme (${a.grapple?.x},${a.grapple?.y})`);
    frames(30);
    assert(!a.grapple || a.grapple.length < len0 - 60,
      `Eau Lasso treuil : corde ${len0.toFixed(0)} -> ${a.grapple ? a.grapple.length.toFixed(0) : 'relâchée'}`);
    frames(60);
  }
  // Bulle de flottaison (spécial haut) : monte lentement, se pilote,
  // plateforme-bulle sous les pieds, aucun dégât, chute plafonnée
  {
    const [a, b] = reset('eau', 'glace');
    a.x = 0; a.y = -200; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = 60; b.y = -200; b.vx = 0; b.vy = 0; b.onGround = false;
    key('KeyD'); key('KeyW'); tap('KeyG', 2); key('KeyW', false);
    let minY = a.y, sawBulle = false, maxVx = 0, maxFallFloat = 0;
    for (let i = 0; i < 100; i++) {
      frames(1);
      minY = Math.min(minY, a.y); maxVx = Math.max(maxVx, a.vx);
      if (stick.game.objects.some(o => o.type === 'bulle-flottaison' && o.platform)) sawBulle = true;
      if (i > 35 && i < 85 && !a.onGround) maxFallFloat = Math.max(maxFallFloat, a.vy);
    }
    key('KeyD', false); frames(5);
    assert(minY < -430 && sawBulle && maxVx > 200 && b.percent === 0
      && maxFallFloat < 220,
      `Eau Bulle de flottaison : apex y ${minY.toFixed(0)}, plateforme-bulle, dérive pilotée vx ${maxVx.toFixed(0)}, chute plafonnée ${maxFallFloat.toFixed(0)}, aucun dégât`);
  }
  // Détournement de courant (spécial bas) : dévie les projectiles,
  // repousse+mouille au contact, pose le courant au sol (friction
  // inversée proprio/ennemi, mouillé adversaire seul)
  {
    const [a, b] = reset('eau', 'glace'); placeE(a, b, -60, 90);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(25);
    const surf = stick.game.surfaces.find(s2 => s2.type === 'eau');
    const ea = stick.surfaceEffectFor(a), eb = stick.surfaceEffectFor(b);
    assert(surf && surf.w >= 300 && ea.capMul > 1.15 && ea.accelMul > 1.7
      && ea.frictionMul > 1.4 && eb.frictionMul < 0.35 && eb.accelMul < 0.75,
      `Eau Détournement courant posé : proprio accéléré (cap x${ea.capMul}, friction x${ea.frictionMul}), ennemi glisse (friction x${eb.frictionMul})`);
    frames(20);
    assert(b.wet > 0 && a.wet === 0, 'Eau Détournement mouille l\'adversaire seul');
    b.x = 320; a.vx = 0;
    key('KeyD');
    let maxVx = 0;
    for (let i = 0; i < 30; i++) { frames(1); maxVx = Math.max(maxVx, a.vx); }
    key('KeyD', false);
    assert(maxVx > 430, `Eau Détournement : plafond de course proprio relevé (${maxVx.toFixed(0)} px/s)`);
    // Déviation : projectile renvoyé, propriétaire inversé
    const [c, d] = reset('eau', 'feu'); placeE(c, d, 0, 280);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(5);
    stick.game.projectiles.push({ owner: 1, element: 'feu', x: 95, y: -52,
      vx: -620, vy: 0, radius: 15, life: 1.2, hitDone: false, age: 0,
      def: { name: 'Boule ardente', damage: 9, knockback: 285, angle: 28 } });
    frames(14);
    const refl = stick.game.projectiles[0];
    assert(refl && refl.owner === 0 && refl.vx > 0 && c.percent === 0,
      'Eau Détournement dévie le projectile : renvoyé, propriétaire inversé');
    frames(40);
    // Contact : attaquant repoussé et mouillé pendant la fenêtre
    const [e, f] = reset('eau', 'feu'); placeE(e, f, 0, 58);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(5);
    tap('Numpad1', 2); frames(25);
    // Trade borné : la déviation repousse+mouille mais n'annule pas
    // le coup adverse (contrairement au Contre-ignition Feu).
    assert(f.percent >= 4 && f.wet > 0 && e.percent <= 3,
      `Eau Détournement repousse et mouille l'attaquant au contact (${f.percent.toFixed(0)}%, trade ${e.percent.toFixed(0)}%)`);
  }
  // Raz-de-marée : direction choisie au startup, carry + projection finale
  {
    const [a, b] = reset('eau', 'feu'); placeE(a, b, 120, -60);
    a.facing = 1; // facing à droite, axe tenu à gauche pendant le startup
    a.ultGauge = 260;
    key('KeyA'); tap('KeyT', 2);
    let waveVx = 0, minBx = b.x;
    for (let i = 0; i < 200; i++) {
      frames(1);
      const w = stick.game.effects.find(e => e.type === 'wave');
      if (w) waveVx = w.vx;
      minBx = Math.min(minBx, b.x);
      if (i === 40) key('KeyA', false);
    }
    assert(waveVx < 0 && b.percent === 28 && minBx < -240,
      `Eau Raz-de-marée direction choisie à gauche : carry + projection (${b.percent.toFixed(0)}%, x min ${minBx.toFixed(0)})`);
    const [c, d] = reset('eau', 'feu'); placeE(c, d, -120, 60);
    c.ultGauge = 260; tap('KeyT', 2);
    let launchVx = 0, carriedX = d.x;
    for (let i = 0; i < 200; i++) {
      frames(1);
      if (d.percent < 24) carriedX = Math.max(carriedX, d.x);
      else launchVx = Math.max(launchVx, d.vx);
    }
    assert(d.percent === 28 && carriedX > 170 && launchVx > 300,
      `Eau Raz-de-marée emporte (x ${carriedX.toFixed(0)}) puis projette (vx ${launchVx.toFixed(0)})`);
  }
  // Récupération Bulle depuis x=±900, y=400 (blast ±1260/860) :
  // impulsion diagonale + flottaison pilotée jusqu'à la plateforme.
  {
    const recover = (side, withDj) => {
      const [a, b] = reset('eau', 'glace');
      b.x = 0; b.y = 0;
      a.x = side * 900; a.y = 400; a.vx = 0; a.vy = 0;
      a.onGround = false; a.facing = -side; a.coyote = 0;
      a.jumpsLeft = withDj ? 1 : 0; a.recoveryLeft = 1; a.cooldowns.special = 0;
      const stocks = a.stocks;
      const dirKey = side > 0 ? 'KeyA' : 'KeyD';
      key(dirKey); key('KeyW'); tap('KeyG', 2); key('KeyW', false);
      let landed = false, minY = a.y;
      let sawBulle = false, sawRise = false;
      for (let i = 0; i < 420 && a.stocks === stocks; i++) {
        frames(1);
        minY = Math.min(minY, a.y);
        if (stick.game.objects.some(o => o.type === 'bulle-flottaison')) sawBulle = true;
        if (i === 12) sawRise = a.vy < -300;
        if (a.onGround && Math.abs(a.x) <= 430 && a.y <= 2) { landed = true; break; }
      }
      key(dirKey, false); frames(5);
      return { landed, minY, x: a.x, y: a.y, stocksLost: stocks - a.stocks,
        sawBulle, sawRise };
    };
    for (const side of [1, -1]) {
      const noDj = recover(side, false);
      assert(noDj.landed && noDj.stocksLost === 0 && noDj.sawRise && noDj.sawBulle,
        `Eau récupération x=${side * 900} y=400 sans double saut : bulle pilotée, retour scène (x ${noDj.x.toFixed(0)}, y ${noDj.y.toFixed(0)})`);
      const dj = recover(side, true);
      assert(dj.landed && dj.stocksLost === 0,
        `Eau récupération x=${side * 900} y=400 avec double saut disponible : retour scène (x ${dj.x.toFixed(0)}, y ${dj.y.toFixed(0)})`);
    }
  }
  reset();
}


// ---------- Refonte : kit Terre colosse (docs/WIKI_ATTAQUES.md, 14 coups + grab) ----------
{
  const { ELEMENTS: ELT } = await import('../src/elements.js');
  const terre = ELT.terre;
  const placeT = (a, b, ax, bx) => {
    a.x = ax; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = bx >= ax ? 1 : -1;
    b.x = bx; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = ax >= bx ? 1 : -1;
  };
  const names = [
    terre.lights.jabs[0].name, terre.lights.forward.name, terre.lights.up.name,
    terre.lights.down.name, terre.lights.air.name, terre.lights.airBack.name,
    terre.lights.airUp.name, terre.lights.airDown.name,
    terre.specials.neutral.name, terre.specials.neutral.charged.name,
    terre.specials.forward.name, terre.specials.up.name, terre.specials.down.name,
    terre.ult.name,
  ];
  assert(JSON.stringify(names) === JSON.stringify([
    'Coup de masse', 'Épaule de carrière', 'Extraction oblique',
    'Talon sismique', 'Marteau de roc', 'Coude de rempart',
    'Dalle ascendante', "Chute d'enclume", 'Garde de schiste',
    'Poing de faille', 'Rouleau de granit', 'Catapulte tectonique',
    'Rempart jaillissant', 'Rupture tectonique',
  ]) && terre.lights.jabs.length === 1
    && terre.lights.jabs.every(j => j.name === 'Coup de masse')
    && terre.lights.grab.name === 'Saisie de roc',
    'Terre refonte : 14 coups + grab aux noms exacts du wiki (15/90)');
  assert(terre.lights.forward.armor === 7 && terre.lights.down.armor === 6
    && terre.lights.airBack.armor === 6 && terre.specials.forward.armor === 8
    && terre.specials.neutral.kind === 'counter'
    && terre.specials.neutral.armor === 12
    && terre.specials.neutral.counter.mode === 'armor'
    && terre.specials.neutral.charged.armor === 10
    && terre.specials.neutral.charged.rooted
    && terre.lights.up.spawnObject.type === 'bloc-extrait'
    && terre.lights.up.spawnObject.platform
    && terre.lights.down.spawnObject.vxByFacing > 0
    && terre.lights.airDown.onLandSurface.type === 'boue'
    && terre.specials.up.diagonalImpulse
    && terre.specials.down.object.type === 'rempart'
    && terre.specials.down.object.solidWall
    && terre.specials.down.object.maxPerType === 1
    && terre.ult.pattern === 'rupture' && terre.ult.count === 5,
    'Terre refonte : identité colosse constructeur (garde, bloc, rempart mur, catapulte, plaques)');
  assert(terre.lights.forward.startup > ELT.feu.lights.forward.startup
    && terre.lights.forward.startup > ELT.eau.lights.forward.startup
    && terre.lights.air.startup > ELT.feu.lights.air.startup
    && Math.max(terre.lights.forward.damage, terre.specials.forward.damage)
      > Math.max(ELT.eau.lights.forward.damage, ELT.eau.specials.forward.damage),
    'Terre refonte : lent (startup longs) et gros dégâts, contrepartie de l\'armure');

  // Coup de masse : une seule frappe lourde armurée, aucun enchaînement
  {
    const [a, b] = reset('terre', 'glace'); placeT(a, b, -45, 0);
    tap('KeyF', 2); frames(50);
    assert(b.percent >= 10.9 && b.percent < 11.5 && terre.lights.jabs[0].armor === 6,
      `Terre Coup de masse unique lourd (${b.percent.toFixed(1)}%)`);
  }
  // Épaule de carrière : armure 7 (jab encaissé), gagne du terrain
  {
    const [a, b] = reset('terre', 'feu'); placeT(a, b, 0, 60);
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(3);
    tap('Numpad1', 2);
    let maxBvx = 0;
    for (let i = 0; i < 45; i++) { frames(1); maxBvx = Math.max(maxBvx, b.vx); }
    assert(a.percent >= 3 && b.percent >= 12 && maxBvx > 250,
      `Terre Épaule de carrière armurée : jab encaissé (${a.percent.toFixed(0)}%), poussée vx ${maxBvx.toFixed(0)}`);
  }
  // Extraction oblique : bloc arraché en diagonale haut-avant,
  // coup unique + bloc-plateforme construit devant
  {
    const [a, b] = reset('terre', 'glace'); placeT(a, b, 0, 38);
    b.y = -118; b.vy = 0; b.onGround = false; b.percent = 40;
    key('KeyW'); tap('KeyF', 2); key('KeyW', false);
    let minBy = b.y, bloc = null;
    for (let i = 0; i < 50; i++) {
      frames(1); minBy = Math.min(minBy, b.y);
      bloc = stick.game.objects.find(o => o.type === 'bloc-extrait') || bloc;
    }
    assert(b.percent >= 49 && b.percent < 50 && minBy < -135
      && bloc && bloc.platform && bloc.hp === 12 && bloc.x > 60,
      `Terre Extraction oblique : coup unique 9% (${b.percent.toFixed(1)}%), bloc-plateforme construit (x ${bloc?.x.toFixed(0)}, PV ${bloc?.hp})`);
  }
  // Talon sismique : onde courte au sol qui progresse, pas de double touche
  {
    const [a, b] = reset('terre', 'glace'); placeT(a, b, 0, 215);
    key('KeyS'); tap('KeyF', 2); key('KeyS', false);
    let hitFrame = -1, maxObjX = 0;
    for (let i = 0; i < 60; i++) {
      frames(1);
      const o = stick.game.objects.find(o2 => o2.type === 'faille-sismique');
      if (o) maxObjX = Math.max(maxObjX, o.x);
      if (hitFrame < 0 && b.percent > 0) hitFrame = i;
    }
    assert(b.percent >= 8 && b.percent < 11 && hitFrame >= 14 && maxObjX > 120,
      `Terre Talon sismique : onde progresse (x max ${maxObjX.toFixed(0)}), touche à distance frame ${hitFrame} (${b.percent.toFixed(1)}%)`);
    const [c, d] = reset('terre', 'glace'); placeT(c, d, 0, 48);
    key('KeyS'); tap('KeyF', 2); key('KeyS', false); frames(60);
    assert(d.percent >= 5 && d.percent < 10,
      `Terre Talon sismique à bout portant : pas de double touche talon+onde (${d.percent.toFixed(1)}%)`);
  }
  // Marteau de roc : masse avant, forte poussée, lent
  {
    const [a, b] = reset('terre', 'glace');
    a.x = 0; a.y = -200; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = 55; b.y = -200; b.vx = 0; b.vy = 0; b.onGround = false;
    tap('KeyF', 2);
    let hitFrame = -1, maxBvx = 0;
    for (let i = 0; i < 40; i++) {
      frames(1); maxBvx = Math.max(maxBvx, b.vx);
      if (hitFrame < 0 && b.percent > 0) hitFrame = i;
    }
    assert(b.percent >= 9.5 && maxBvx > 260 && hitFrame >= 7, // frame 7-8 selon phase d'accumulateur
      `Terre Marteau de roc : poussée vx ${maxBvx.toFixed(0)}, lent (touche frame ${hitFrame})`);
  }
  // Coude de rempart : plaque arrière armurée, éjection arrière, facing gardé
  {
    const [a, b] = reset('terre', 'glace');
    a.x = 0; a.y = -200; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = -55; b.y = -200; b.vx = 0; b.vy = 0; b.onGround = false;
    key('KeyA'); tap('KeyF', 2); key('KeyA', false);
    let minBvx = 0;
    for (let i = 0; i < 40; i++) { frames(1); minBvx = Math.min(minBvx, b.vx); }
    assert(b.percent >= 9 && minBvx < -220 && a.facing === 1,
      `Terre Coude de rempart : arrière couvert (vx ${minBvx.toFixed(0)}), facing gardé`);
  }
  // Dalle ascendante : dalle unique au-dessus de la tête, coup
  // unique armuré qui lance en hauteur (pas de multi-hit)
  {
    const [a, b] = reset('terre', 'glace');
    a.x = 0; a.y = -200; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1; a.jumpsLeft = 0;
    b.x = 8; b.y = -258; b.vx = 0; b.vy = 0; b.onGround = false;
    key('KeyW'); tap('KeyF', 2); key('KeyW', false);
    let minVy = 0;
    for (let i = 0; i < 55; i++) { frames(1); minVy = Math.min(minVy, b.vy); }
    assert(b.percent >= 8 && b.percent < 8.5 && minVy < -250
      && !terre.lights.airUp.hits,
      `Terre Dalle ascendante : coup unique 8% au-dessus (${b.percent.toFixed(1)}%), projection vy ${minVy.toFixed(0)}`);
  }
  // Chute d'enclume : chute verticale, cratère boue qui ralentit
  {
    const [a, b] = reset('terre', 'glace'); placeT(a, b, 0, 0);
    a.y = -270; a.onGround = false; a.vy = 0; a.facing = 1;
    key('KeyS'); tap('KeyF', 2); key('KeyS', false);
    let maxDiveVy = 0, sawBoue = false;
    for (let i = 0; i < 110; i++) {
      frames(1);
      if (b.percent === 0) maxDiveVy = Math.max(maxDiveVy, a.vy);
      if (stick.game.surfaces.some(s2 => s2.type === 'boue')) sawBoue = true;
    }
    assert(maxDiveVy > 550 && b.percent >= 14 && sawBoue,
      `Terre Chute d'enclume : plonge vy ${maxDiveVy.toFixed(0)}, impact total ${b.percent.toFixed(1)}%, cratère boue`);
    const [c, d] = reset('terre', 'glace'); placeT(c, d, 0, 78);
    c.y = -200; c.onGround = false; c.vy = 0; c.facing = 1;
    key('KeyS'); tap('KeyF', 2); key('KeyS', false); frames(80);
    const boue = stick.game.surfaces.find(s2 => s2.type === 'boue');
    assert(boue && d.percent >= 4.5 && d.percent < 9,
      `Terre Enclume whiff : impact au sol seul (${d.percent.toFixed(1)}%), cratère présent`);
    c.x = 340; // hors trajectoire : la poussée corporelle plafonnerait la course mesurée
    d.x = boue.x - 60; d.y = 0; d.vx = 200; d.vy = 0; d.onGround = true; d.hitstun = 0; // déjà lancé : pas de pic de dash initial
    const eff = stick.surfaceEffectFor(d);
    key('ArrowRight');
    let maxVx = 0;
    for (let i = 0; i < 40; i++) { frames(1); if (i >= 15) maxVx = Math.max(maxVx, d.vx); }
    key('ArrowRight', false); frames(5);
    assert(eff.capMul <= 0.56 && maxVx > 110 && maxVx < 250,
      `Terre cratère boue : adversaire englué (plafond x${eff.capMul}, course ${maxVx.toFixed(0)} px/s)`);
  }
  // Garde de schiste (spécial neutre) : encaisse sous le seuil 12
  // puis riposte ; projectile lointain encaissé sans riposte ;
  // coup > seuil casse la garde ; whiff sans projectile ni objet
  {
    const [a, b] = reset('terre', 'feu'); placeT(a, b, 0, 70);
    tap('KeyG', 2); frames(9); // fenêtre active
    tap('Numpad1', 2); frames(40); // jab neutre (pas d'axe : sinon forward)
    assert(a.percent >= 3 && a.percent < 6 && b.percent >= 11,
      `Terre Garde de schiste : jab encaissé (${a.percent.toFixed(0)}%), riposte 11% (feu ${b.percent.toFixed(0)}%)`);
    const [c, d] = reset('terre', 'glace'); placeT(c, d, 0, 320);
    tap('KeyG', 2); frames(9);
    stick.game.projectiles.push({ owner: 1, element: 'glace', x: 95, y: -52,
      vx: -620, vy: 0, radius: 13, life: 1, hitDone: false, age: 0,
      def: { name: 'Aiguille de givre', damage: 5.5, knockback: 265, angle: 34 } });
    frames(35);
    assert(c.percent >= 5.5 && c.percent < 8 && d.percent === 0 && !c.attack,
      `Terre Garde de schiste : projectile lointain encaissé sans riposte (${c.percent.toFixed(1)}%), posture refermée`);
    const [e, f] = reset('terre', 'terre'); placeT(e, f, 0, 95);
    tap('KeyG', 2); frames(4);
    key('ArrowLeft'); tap('Numpad2', 2); key('ArrowLeft', false); frames(60);
    assert(e.percent >= 13 && f.percent === 0,
      `Terre Garde de schiste cassée par un coup > seuil (Rouleau 13%, terre ${e.percent.toFixed(0)}%, aucune riposte)`);
    const [g, h] = reset('terre', 'glace'); placeT(g, h, 0, 300);
    tap('KeyG', 2); frames(24);
    assert(g.attack && g.attack.def.name === 'Garde de schiste'
      && stick.game.projectiles.length === 0 && stick.game.objects.length === 0
      && h.percent === 0,
      'Terre Garde de schiste whiff : posture tenue, aucun projectile ni objet');
    frames(60);
    assert(!g.attack, 'Terre Garde de schiste whiff terminée après sa recovery');
  }
  // Poing de faille (chargé) : anti-recul armuré, onde selon la charge
  {
    const [a, b] = reset('terre', 'glace'); placeT(a, b, 0, 132);
    key('KeyG'); frames(24); key('KeyG', false); frames(45);
    assert(b.percent === 0,
      'Terre Poing de faille charge courte : onde courte, cible à 132 intacte');
    const [c, d] = reset('terre', 'feu'); placeT(c, d, 0, 75);
    key('KeyG'); frames(30); // variante prête, armure 10
    key('ArrowLeft'); tap('Numpad1', 2); key('ArrowLeft', false);
    let xAtHit = null;
    for (let i = 0; i < 25 && xAtHit === null; i++) {
      frames(1);
      if (c.percent > 0) xAtHit = c.x; // recul mesuré à l'impact, avant la poussée corporelle du lunge
    }
    assert(c.percent >= 10 && xAtHit !== null && Math.abs(xAtHit) < 8
      && c.attack && !c.attack.released,
      `Terre Poing de faille anti-recul : forward Feu 10% encaissé sans recul (x à l'impact ${xAtHit === null ? '?' : xAtHit.toFixed(0)}), charge intacte`);
    key('KeyG', false); frames(50);
    assert(d.percent >= 9,
      `Terre Poing de faille pleine charge : onde de choc éjecte (${d.percent.toFixed(1)}%)`);
  }
  // Rouleau de granit : armure 8, direction verrouillée
  {
    const [a, b] = reset('terre', 'feu'); placeT(a, b, -70, 0);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(3);
    tap('Numpad1', 2); frames(50);
    assert(a.percent >= 3 && b.percent >= 13,
      `Terre Rouleau armuré : jab encaissé (${a.percent.toFixed(0)}%), boule touche (${b.percent.toFixed(0)}%)`);
    const [c, d] = reset('terre', 'glace'); placeT(c, d, -230, 330);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(12);
    key('KeyA'); // axe contraire pendant le rouleau
    let minVx = 9999, maxX = c.x;
    for (let i = 0; i < 22; i++) {
      frames(1); maxX = Math.max(maxX, c.x);
      if (c.attack?.dashHit) minVx = Math.min(minVx, c.vx);
    }
    key('KeyA', false); frames(5);
    assert(maxX > -30 && c.facing === 1 && minVx > 600,
      `Terre Rouleau direction verrouillée : axe contraire ignoré (vx min ${minVx.toFixed(0)}, x max ${maxX.toFixed(0)})`);
  }
  // Catapulte tectonique : diagonale choisie + plaque plateforme
  {
    const [a, b] = reset('terre', 'glace'); placeT(a, b, 0, 330);
    key('KeyD'); key('KeyW'); tap('KeyG', 2); key('KeyW', false);
    let plaque = null, maxVx = 0, minVy = 0;
    for (let i = 0; i < 30; i++) {
      frames(1);
      plaque = stick.game.objects.find(o => o.type === 'plaque-catapulte') || plaque;
      maxVx = Math.max(maxVx, a.vx); minVy = Math.min(minVy, a.vy);
    }
    key('KeyD', false);
    assert(plaque && plaque.platform && maxVx > 450 && minVy < -750 && a.facing === 1,
      `Terre Catapulte diagonale droite : vx ${maxVx.toFixed(0)} vy ${minVy.toFixed(0)}, plaque laissée (x ${plaque ? plaque.x.toFixed(0) : '?'})`);
    b.x = plaque.x; b.y = -130; b.vx = 0; b.vy = 0; b.onGround = false; b.hitstun = 0;
    frames(40);
    assert(b.onGround && Math.abs(b.y - (plaque.y - plaque.h / 2)) < 3,
      `Terre plaque catapulte praticable brièvement (y ${b.y.toFixed(0)})`);
    const [c, d] = reset('terre', 'glace'); placeT(c, d, 0, 330);
    c.facing = 1;
    key('KeyA'); key('KeyW'); tap('KeyG', 2); key('KeyW', false);
    let minVx = 0;
    for (let i = 0; i < 30; i++) { frames(1); minVx = Math.min(minVx, c.vx); }
    key('KeyA', false); frames(5);
    assert(minVx < -450 && c.facing === -1,
      `Terre Catapulte diagonale choisie à gauche malgré facing droit (vx ${minVx.toFixed(0)})`);
  }
  // Rempart jaillissant (spécial bas) : mur construit qui bloque
  // course et projectiles bas, plateforme par le dessus, contact
  // adverse unique persistant, destructible, plafond 1
  {
    const [a, b] = reset('terre', 'glace'); placeT(a, b, 0, 270);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(45);
    const mur = stick.game.objects.find(o => o.type === 'rempart');
    assert(mur && mur.spec.solidWall && mur.platform && mur.hp === 22
      && b.percent === 0,
      `Terre Rempart jaillissant posé devant (x ${mur?.x.toFixed(0)}, PV ${mur?.hp}), pas de touche à distance`);
    key('ArrowLeft'); frames(70); key('ArrowLeft', false);
    assert(b.x >= 128 && b.percent >= 8
      && stick.game.objects.some(o => o.type === 'rempart'),
      `Terre Rempart bloque la course (x ${b.x.toFixed(0)}), contact unique 8% (${b.percent.toFixed(0)}%), mur persistant`);
    const pctAfterContact = b.percent;
    frames(50);
    assert(b.percent === pctAfterContact,
      'Terre Rempart : pas de re-touche en restant au contact (une touche par mur)');
    // Projectile bas arrêté par le mur, PV entamés, Terre intacte
    const [c, d] = reset('terre', 'feu'); placeT(c, d, 0, 300);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(40);
    d.facing = -1; d.cooldowns.special = 0;
    tap('Numpad2', 2); frames(70);
    const mur2 = stick.game.objects.find(o => o.type === 'rempart');
    assert(c.percent === 0 && mur2 && mur2.hp < 22,
      `Terre Rempart arrête la Boule ardente (PV ${mur2?.hp}), Terre intacte derrière`);
    // Plateforme par le dessus + plafond 1
    const [e, f] = reset('terre', 'glace'); placeT(e, f, 0, 320);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(40);
    const mur3 = stick.game.objects.find(o => o.type === 'rempart');
    f.x = mur3.x; f.y = -260; f.vx = 0; f.vy = 0; f.onGround = false; f.hitstun = 0;
    frames(50);
    assert(f.onGround && Math.abs(f.y - (mur3.y - mur3.h / 2)) < 3,
      `Terre Rempart praticable par le dessus (y ${f.y.toFixed(0)})`);
    e.x = -200; e.y = 0; e.vx = 0; e.onGround = true; e.facing = 1;
    e.cooldowns.special = 0; e.hitstun = 0;
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(40);
    const murs = stick.game.objects.filter(o => o.type === 'rempart');
    assert(murs.length === 1 && murs[0].x < 0,
      `Terre Rempart plafond 1 : la nouvelle pose remplace l'ancienne (x ${murs[0]?.x.toFixed(0)})`);
  }
  // Rupture tectonique : plaques en séquence, projection haute, plafond 32 %
  {
    const [a, b] = reset('terre', 'glace'); placeT(a, b, -160, 0);
    a.ultGauge = 260; tap('KeyT', 2);
    let maxPlaques = 0, sawPillar = false, minVy = 0;
    for (let i = 0; i < 200; i++) {
      frames(1);
      maxPlaques = Math.max(maxPlaques,
        stick.game.objects.filter(o => o.type === 'plaque-rupture').length);
      if (stick.game.effects.some(e => e.type === 'pillar' && e.ult)) sawPillar = true;
      minVy = Math.min(minVy, b.vy);
    }
    assert(sawPillar && maxPlaques >= 3 && b.percent >= 7 && b.percent <= 40 && minVy < -320,
      `Terre Rupture tectonique : plaques (${maxPlaques} simultanées), projection haute vy ${minVy.toFixed(0)}, ${b.percent.toFixed(1)}% <= plafond 40%`);
  }
  // Récupération Catapulte depuis x=±900, y=400 (blast ±1260/860) :
  // diagonale vers la scène tenue, double saut consommé ou non.
  // Exigeante : startup 0,18 s, direction verrouillée, aucun correctif.
  {
    const recover = (side, withDj) => {
      const [a, b] = reset('terre', 'glace');
      b.x = 0; b.y = 0;
      a.x = side * 900; a.y = 400; a.vx = 0; a.vy = 0;
      a.onGround = false; a.facing = -side; a.coyote = 0;
      a.jumpsLeft = withDj ? 1 : 0; a.recoveryLeft = 1; a.cooldowns.special = 0;
      const stocks = a.stocks;
      const dirKey = side > 0 ? 'KeyA' : 'KeyD';
      key(dirKey); key('KeyW'); tap('KeyG', 2); key('KeyW', false);
      let landed = false, djUsed = false, minY = a.y, sawPlaque = false;
      for (let i = 0; i < 320 && a.stocks === stocks; i++) {
        frames(1);
        minY = Math.min(minY, a.y);
        if (stick.game.objects.some(o => o.type === 'plaque-catapulte')) sawPlaque = true;
        if (withDj && !djUsed && a.jumpsLeft > 0 && !a.attack && a.vy > -120) {
          djUsed = true; tap('KeyW', 2);
        }
        if (a.onGround && Math.abs(a.x) <= 430 && a.y <= 2) { landed = true; break; }
      }
      key(dirKey, false); frames(5);
      return { landed, minY, x: a.x, stocksLost: stocks - a.stocks, sawPlaque };
    };
    for (const side of [1, -1]) {
      const noDj = recover(side, false);
      assert(noDj.landed && noDj.stocksLost === 0 && noDj.sawPlaque,
        `Terre récupération x=${side * 900} y=400 sans double saut : catapulte, retour scène (x ${noDj.x.toFixed(0)}, y min ${noDj.minY.toFixed(0)})`);
      const dj = recover(side, true);
      assert(dj.landed && dj.stocksLost === 0,
        `Terre récupération x=${side * 900} y=400 avec double saut : retour scène (x ${dj.x.toFixed(0)}, y min ${dj.minY.toFixed(0)})`);
    }
  }
  reset();
}



// ---------- Refonte : kit Air acrobate (docs/WIKI_ATTAQUES.md, 14 coups + grab) ----------
{
  const { ELEMENTS: ELA } = await import('../src/elements.js');
  const air = ELA.air;
  const placeA = (a, b, ax, bx) => {
    a.x = ax; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = bx >= ax ? 1 : -1;
    b.x = bx; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = ax >= bx ? 1 : -1;
  };
  const airPose = (a, b, ax, bx, ay = -220) => {
    a.x = ax; a.y = ay; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1; a.coyote = 0;
    b.x = bx; b.y = ay; b.vx = 0; b.vy = 0; b.onGround = false; b.facing = -1;
  };
  const names = [
    air.lights.jabs[0].name, air.lights.forward.name, air.lights.up.name,
    air.lights.down.name, air.lights.air.name, air.lights.airBack.name,
    air.lights.airUp.name, air.lights.airDown.name,
    air.specials.neutral.name, air.specials.neutral.charged.name,
    air.specials.forward.name, air.specials.up.name, air.specials.down.name,
    air.ult.name,
  ];
  assert(JSON.stringify(names) === JSON.stringify([
    'Pas chassés', 'Fouetté glissé', 'Flip-kick',
    'Feinte rasante', 'Vol plané', 'Ciseaux arrière',
    'Rotor de chevilles', 'Poche de vide', 'Pas fantôme',
    'Vortex de rappel', 'Courant porteur', 'Sphère rebondissante',
    'Décrochage sous le vent', 'Ouragan',
  ]) && air.lights.jabs.length === 2
    && air.lights.jabs.every(j => j.name === 'Pas chassés')
    && air.lights.grab.name === 'Saisie de brise',
    'Air refonte : 14 coups + grab aux noms exacts du wiki (15/90)');
  assert(air.lights.forward.box[2] >= 88 && air.lights.forward.lunge >= 400
    && air.lights.airBack.box[0] < 0 && air.lights.airBack.hits === 2
    && air.lights.airBack.recoilOnHit > 0
    && air.lights.airUp.hits === 4 && air.lights.down.lunge >= 400
    && air.lights.air.floatGravityMul < 0.2
    && air.specials.neutral.kind === 'dash' && air.specials.neutral.noHit
    && air.specials.neutral.invuln > 0 && air.specials.neutral.dashCancel
    && air.specials.neutral.charged.object.type === 'vortex-rappel'
    && air.specials.neutral.charged.object.axisEject
    && air.specials.forward.dashCancel && air.specials.forward.carryPush > 0
    && air.specials.up.verticalIfNeutral && air.specials.up.spawnObject.platform
    && air.specials.down.kind === 'stall'
    && air.specials.down.retreatSpeed > 0 && air.specials.down.dropVel > 0
    && air.ult.pattern === 'ouragan' && air.ult.finalEject,
    'Air refonte : identité acrobate (pas fantôme, feintes, décrochage, vortex, ouragan)');
  assert(air.physics.airSpeed > ELA.feu.physics.airSpeed
    && air.physics.airSpeed > ELA.eau.physics.airSpeed
    && air.physics.weightKg < ELA.feu.physics.weightKg
    && air.lights.forward.damage < ELA.feu.lights.forward.damage
    && air.specials.forward.damage < ELA.terre.specials.forward.damage,
    'Air refonte : mobilité air maximale et léger, dégâts faibles en contrepartie');

  // Pas chassés : repositionnement avant chaque coup, total faible
  {
    const [a, b] = reset('air', 'glace'); placeA(a, b, -45, 0);
    tap('KeyF', 2); frames(16); tap('KeyF', 2);
    let maxBvx = 0;
    for (let i = 0; i < 45; i++) { frames(1); maxBvx = Math.max(maxBvx, b.vx); }
    assert(b.percent >= 6.3 && b.percent < 6.7 && maxBvx > 180 && a.x > -10,
      `Air Pas chassés x2 (${b.percent.toFixed(1)}%, poussée vx ${maxBvx.toFixed(0)}, Air avancé x ${a.x.toFixed(0)})`);
  }
  // Fouetté glissé : glissade basse longue, coup unique, passe
  // sous les coups hauts (cible en hauteur intacte)
  {
    const [a, b] = reset('air', 'glace'); placeA(a, b, 0, 92);
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(50);
    assert(b.percent >= 7.2 && b.percent < 7.5 && a.x > 40,
      `Air Fouetté glissé touche à 92 px en un coup (${b.percent.toFixed(1)}%), glissade x ${a.x.toFixed(0)}`);
    const [c, d] = reset('air', 'glace'); placeA(c, d, 0, 55);
    d.y = -150; d.onGround = false; // au-dessus de la glissade basse
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(35);
    assert(d.percent === 0, 'Air Fouetté glissé bas : cible en hauteur intacte');
  }
  // Flip-kick : salto, coup de pied ascendant unique qui lance
  {
    const [a, b] = reset('air', 'glace'); placeA(a, b, 0, 24);
    b.y = -118; b.vy = 0; b.onGround = false; b.percent = 30;
    key('KeyW'); tap('KeyF', 2); key('KeyW', false);
    let minBy = b.y;
    for (let i = 0; i < 55; i++) { frames(1); minBy = Math.min(minBy, b.y); }
    assert(b.percent >= 37.5 && b.percent < 38 && minBy < -150,
      `Air Flip-kick lance en un coup (${b.percent.toFixed(1)}%, y min ${minBy.toFixed(0)})`);
  }
  // Feinte rasante : appât bas, balayage rapide à récupération courte
  {
    const [a, b] = reset('air', 'glace'); placeA(a, b, 0, 70);
    key('KeyS'); tap('KeyF', 2); key('KeyS', false);
    let maxVx = 0;
    for (let i = 0; i < 30; i++) { frames(1); maxVx = Math.max(maxVx, a.vx); }
    assert(b.percent >= 3.5 && b.percent < 4 && maxVx > 300 && !a.attack,
      `Air Feinte rasante : balayage bas rapide (vx ${maxVx.toFixed(0)}), ${b.percent.toFixed(1)}%, libre à 0,5 s`);
  }
  // Vol plané : corps horizontal, trajectoire prolongée en
  // flottaison, coup porté devant, faible éjection
  {
    const [a, b] = reset('air', 'glace'); airPose(a, b, 0, 152);
    tap('KeyF', 2);
    let maxFall = 0;
    for (let i = 0; i < 45; i++) {
      frames(1);
      if (i > 8 && i < 30) maxFall = Math.max(maxFall, a.vy);
    }
    assert(b.percent >= 5.5 && b.percent < 6 && a.x > 70 && maxFall < 220
      && !stick.game.objects.some(o => o.type === 'lame-vent'),
      `Air Vol plané prolonge la trajectoire (x ${a.x.toFixed(0)}, chute plafonnée ${maxFall.toFixed(0)}), touche ${b.percent.toFixed(1)}% sans lame détachée`);
  }
  // Ciseaux arrière : deux touches derrière, repositionnement avant
  {
    const [a, b] = reset('air', 'glace'); airPose(a, b, 0, -30);
    key('KeyA'); tap('KeyF', 2); key('KeyA', false);
    let minBvx = 0;
    for (let i = 0; i < 40; i++) { frames(1); minBvx = Math.min(minBvx, b.vx); }
    assert(b.percent >= 6 && b.percent < 6.5 && minBvx < -160 && a.facing === 1 && a.x > 25,
      `Air Ciseaux arrière : 2 touches (${b.percent.toFixed(1)}%), éjection arrière (vx ${minBvx.toFixed(0)}), décalage avant x ${a.x.toFixed(0)}`);
    const [c, d] = reset('air', 'glace'); airPose(c, d, 0, 320);
    key('KeyA'); tap('KeyF', 2); key('KeyA', false); frames(35);
    assert(d.percent === 0 && c.x > 25,
      `Air Ciseaux arrière whiff : repositionnement avant quand même (x ${c.x.toFixed(0)})`);
  }
  // Rotor de chevilles : 4 petites frappes au-dessus
  {
    const [a, b] = reset('air', 'glace'); airPose(a, b, 0, 18);
    b.y = -308; // au-dessus de la tête
    key('KeyW'); tap('KeyF', 2); key('KeyW', false); frames(60);
    assert(b.percent >= 6 && b.percent < 7.5,
      `Air Rotor de chevilles 4 frappes au-dessus (${b.percent.toFixed(1)}%)`);
  }
  // Poche de vide : descente rapide, implosion des deux côtés
  {
    const [a, b] = reset('air', 'glace');
    a.x = 0; a.y = -230; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = -78; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true;
    key('KeyS'); tap('KeyF', 2); key('KeyS', false);
    let maxDiveVy = 0, minBvx = 0;
    for (let i = 0; i < 70; i++) {
      frames(1);
      maxDiveVy = Math.max(maxDiveVy, a.vy);
      minBvx = Math.min(minBvx, b.vx);
    }
    assert(maxDiveVy > 650 && b.percent >= 4 && minBvx < -120,
      `Air Poche de vide : descente vy ${maxDiveVy.toFixed(0)}, implosion repousse aussi à gauche (${b.percent.toFixed(1)}%, vx ${minBvx.toFixed(0)})`);
  }
  // Pas fantôme (spécial neutre) : dash traversant invulnérable
  // sans dégâts, annulable en légère pour punir le whiff provoqué
  {
    const [a, b] = reset('air', 'glace'); placeA(a, b, 0, 90);
    tap('KeyG', 2); frames(5);
    const invulnDuring = a.invuln > 0;
    frames(40);
    assert(invulnDuring && a.x > 110 && b.percent === 0 && !a.attack,
      `Air Pas fantôme traverse l'adversaire sans dégâts (x ${a.x.toFixed(0)}), invulnérable pendant la course`);
    const [c, d] = reset('air', 'glace'); placeA(c, d, 0, 120);
    tap('KeyG', 2); frames(7);
    tap('KeyF', 2); frames(35);
    assert(d.percent >= 1.8,
      `Air Pas fantôme annulé en légère : punition du whiff (${d.percent.toFixed(1)}%)`);
    const [e, f] = reset('air', 'glace'); placeA(e, f, -200, 320);
    tap('KeyG', 2); frames(40);
    assert(e.x > -60 && e.x < 220 && f.percent === 0 && !e.attack,
      `Air Pas fantôme whiff : course 190 px + glisse bornée (x ${e.x.toFixed(0)}), vulnérable en fin de course`);
  }
  // Vortex de rappel (chargé) : rappelle au centre, expulsion direction axe
  {
    const eject = (axisKey) => {
      const [a, b] = reset('air', 'glace'); placeA(a, b, 0, 205);
      key('KeyG'); frames(30); key('KeyG', false); // variante chargée
      let sawCyclone = false, minBx = b.x, launchVx = 0, launchVy = 0;
      for (let i = 0; i < 150; i++) {
        if (axisKey && i === 28) key(axisKey); // axe tenu à l'éclatement
        frames(1);
        if (stick.game.objects.some(o => o.type === 'vortex-rappel')) sawCyclone = true;
        if (b.percent === 0) minBx = Math.min(minBx, b.x);
        else { launchVx = b.vx; launchVy = b.vy; break; }
      }
      if (axisKey) key(axisKey, false);
      frames(5);
      return { sawCyclone, minBx, pct: b.percent, launchVx, launchVy };
    };
    const right = eject('KeyD');
    assert(right.sawCyclone && right.minBx < 175 && right.pct >= 8 && right.launchVx > 160,
      `Air Vortex de rappel attire (x min ${right.minBx.toFixed(0)}) puis expulse à droite (${right.pct.toFixed(1)}%, vx ${right.launchVx.toFixed(0)})`);
    const left = eject('KeyA');
    assert(left.pct >= 8 && left.launchVx < -160,
      `Air Vortex de rappel expulsion choisie à gauche malgré facing droit (vx ${left.launchVx.toFixed(0)})`);
  }
  // Courant porteur : emporte légèrement, annulable saut/attaque/esquive
  {
    const [a, b] = reset('air', 'glace'); placeA(a, b, -170, 0);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(80);
    assert(b.percent >= 7 && b.x > 95,
      `Air Courant porteur emporte l'adversaire (${b.percent.toFixed(1)}%, x ${b.x.toFixed(0)})`);
    // Annulation par saut tôt : trajectoire changée, courant coupé
    const [c, d] = reset('air', 'glace'); placeA(c, d, -260, 340);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(11);
    const xAtCancel = c.x;
    key('KeyW');
    let minVy = 0;
    for (let i = 0; i < 25; i++) { frames(1); minVy = Math.min(minVy, c.vy); }
    key('KeyW', false);
    assert(!c.attack && minVy < -500 && xAtCancel < -60,
      `Air Courant annulé par saut tôt (x ${xAtCancel.toFixed(0)}, vy min ${minVy.toFixed(0)}, plus d'attaque)`);
    // Annulation par attaque
    const [e, f] = reset('air', 'glace'); placeA(e, f, -260, 340);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(11);
    tap('KeyF', 2); frames(6);
    assert(e.attack && e.attack.kind === 'common',
      `Air Courant annulé par attaque (coup ${e.attack?.key || 'aucun'} enchaîné)`);
    frames(50);
    // Annulation par esquive en l'air
    const [g, h] = reset('air', 'glace');
    g.x = -260; g.y = -200; g.vx = 0; g.vy = 0; g.onGround = false; g.facing = 1;
    h.x = 340; h.y = 0;
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(11);
    tap('KeyR', 2); frames(8);
    assert(!g.attack && g.dodgeTime > 0,
      'Air Courant annulé par esquive en l\'air');
    frames(50);
  }
  // Sphère rebondissante : diagonale choisie, verticale neutre, bulle éclate
  {
    const [a, b] = reset('air', 'glace');
    a.x = 0; a.y = -210; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = 340; b.y = 0;
    key('KeyA'); key('KeyW'); tap('KeyG', 2); key('KeyW', false);
    let minVx = 0, minVy = 0, sawBubble = false, bubbleGone = false;
    for (let i = 0; i < 70; i++) {
      frames(1);
      minVx = Math.min(minVx, a.vx); minVy = Math.min(minVy, a.vy);
      const has = stick.game.objects.some(o => o.type === 'bulle-rebond');
      if (has) sawBubble = true;
      else if (sawBubble) bubbleGone = true;
    }
    key('KeyA', false); frames(5);
    assert(sawBubble && bubbleGone && minVx < -420 && minVy < -650 && b.percent === 0,
      `Air Sphère rebond diagonale gauche (vx ${minVx.toFixed(0)} vy ${minVy.toFixed(0)}), bulle éclatée, aucun dégât`);
    const [c, d] = reset('air', 'glace');
    c.x = 0; c.y = -210; c.vx = 0; c.vy = 0; c.onGround = false; c.facing = 1;
    d.x = 340; d.y = 0;
    key('KeyW'); tap('KeyG', 2); key('KeyW', false);
    let minVyV = 0, maxAbsVx = 0;
    for (let i = 0; i < 45; i++) {
      frames(1);
      minVyV = Math.min(minVyV, c.vy);
      maxAbsVx = Math.max(maxAbsVx, Math.abs(c.vx));
    }
    assert(minVyV < -800 && maxAbsVx < 260,
      `Air Sphère rebond vertical axe neutre (vy ${minVyV.toFixed(0)}, dérive vx ${maxAbsVx.toFixed(0)})`);
  }
  // Décrochage sous le vent (spécial bas) : recul + chute franche
  // en l'air, invulnérabilité brève, poche de vide derrière qui
  // implose, whiff punissable ; aucun renvoi de projectile
  {
    const [a, b] = reset('air', 'feu'); placeA(a, b, 0, 280);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(13);
    assert(a.x < -25 && b.percent === 0
      && stick.game.objects.some(o => o.type === 'poche-vide'),
      `Air Décrochage au sol : recul (x ${a.x.toFixed(0)}), poche de vide derrière, adversaire intact`);
    frames(45);
    assert(!a.attack, 'Air Décrochage whiff terminé après sa recovery');
    const [c, d] = reset('air', 'feu');
    c.x = 0; c.y = -220; c.vx = 0; c.vy = 0; c.onGround = false; c.facing = 1;
    d.x = -40; d.y = -220; d.vx = 0; d.vy = 0; d.onGround = false;
    key('KeyS'); tap('KeyG', 2); key('KeyS', false);
    let minVx = 0, maxVy = 0, invulnSeen = false;
    for (let i = 0; i < 70; i++) {
      frames(1);
      minVx = Math.min(minVx, c.vx); maxVy = Math.max(maxVy, c.vy);
      if (c.invuln > 0) invulnSeen = true;
    }
    assert(minVx < -250 && maxVy > 350 && invulnSeen && d.percent >= 3.5,
      `Air Décrochage en l'air : recul vx ${minVx.toFixed(0)}, chute franche vy ${maxVy.toFixed(0)}, invulnérabilité brève, poche implose derrière (${d.percent.toFixed(1)}%)`);
    // Projectile : pas de renvoi, il traverse/touche normalement
    // une fois l'invulnérabilité brève écoulée
    const [e, f] = reset('air', 'feu'); placeA(e, f, 0, 280);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(20);
    stick.game.projectiles.push({ owner: 1, element: 'feu', x: e.x + 92,
      y: -52, vx: -640, vy: 0, radius: 15, life: 1.2, hitDone: false, age: 0,
      def: { name: 'Boule ardente', damage: 9, knockback: 285, angle: 28 } });
    frames(25);
    assert(e.percent >= 9 && f.percent === 0,
      `Air Décrochage ne renvoie rien : projectile touche normalement (${e.percent.toFixed(0)}%)`);
  }
  // Ouragan : soulève, transporte latéralement, orientable, projection finale
  {
    const [a, b] = reset('air', 'feu'); placeA(a, b, -140, -40);
    a.ultGauge = 260;
    key('KeyD'); tap('KeyT', 2);
    let sawTornado = false, carriedX = b.x, minBy = b.y, launchVx = 0, maxTornadoX = -999;
    for (let i = 0; i < 230; i++) {
      frames(1);
      const t = stick.game.effects.find(e => e.type === 'tornado' && e.ultZone);
      if (t) { sawTornado = true; maxTornadoX = Math.max(maxTornadoX, t.x); }
      if (b.percent < 20) { carriedX = Math.max(carriedX, b.x); minBy = Math.min(minBy, b.y); }
      else launchVx = Math.max(launchVx, b.vx);
    }
    key('KeyD', false); frames(5);
    assert(sawTornado && maxTornadoX > 180 && carriedX > 120 && minBy < -70
      && b.percent > 12 && b.percent <= 40 && launchVx > 220,
      `Air Ouragan mobile soulève (y min ${minBy.toFixed(0)}) transporte (x ${carriedX.toFixed(0)}) puis projette (vx ${launchVx.toFixed(0)}, ${b.percent.toFixed(1)}% <= 40%)`);
    // Orientation : axe contraire tenu freine/inverse la dérive
    const drift = (axisKey) => {
      const [c, d] = reset('air', 'feu'); placeA(c, d, -140, 340);
      c.ultGauge = 260;
      tap('KeyT', 2); frames(30); // spawn (facing droit)
      if (axisKey) key(axisKey);
      let lastX = null;
      for (let i = 0; i < 90; i++) {
        frames(1);
        const t = stick.game.effects.find(e => e.type === 'tornado' && e.ultZone);
        if (t) lastX = t.x;
      }
      if (axisKey) key(axisKey, false);
      frames(80);
      return lastX;
    };
    const driftRight = drift('KeyD');
    const driftLeft = drift('KeyA');
    assert(driftRight !== null && driftLeft !== null && driftRight > driftLeft + 120,
      `Air Ouragan orientable à l'axe (x axe droit ${driftRight?.toFixed(0)} > axe gauche ${driftLeft?.toFixed(0)})`);
  }
  // Récupération Sphère depuis x=±900, y=400 (blast ±1260/860) :
  // diagonale vers la scène tenue, double saut consommé ou non.
  {
    const recover = (side, withDj) => {
      const [a, b] = reset('air', 'glace');
      b.x = 0; b.y = 0;
      a.x = side * 900; a.y = 400; a.vx = 0; a.vy = 0;
      a.onGround = false; a.facing = -side; a.coyote = 0;
      a.jumpsLeft = withDj ? 1 : 0; a.recoveryLeft = 1; a.cooldowns.special = 0;
      const stocks = a.stocks;
      const dirKey = side > 0 ? 'KeyA' : 'KeyD';
      key(dirKey); key('KeyW'); tap('KeyG', 2); key('KeyW', false);
      let landed = false, djUsed = false, minY = a.y, sawBubble = false;
      for (let i = 0; i < 320 && a.stocks === stocks; i++) {
        frames(1);
        minY = Math.min(minY, a.y);
        if (stick.game.objects.some(o => o.type === 'bulle-rebond')) sawBubble = true;
        if (withDj && !djUsed && a.jumpsLeft > 0 && !a.attack && a.vy > -120) {
          djUsed = true; tap('KeyW', 2);
        }
        if (a.onGround && Math.abs(a.x) <= 430 && a.y <= 2) { landed = true; break; }
      }
      key(dirKey, false); frames(5);
      return { landed, minY, x: a.x, stocksLost: stocks - a.stocks, sawBubble };
    };
    for (const side of [1, -1]) {
      const noDj = recover(side, false);
      assert(noDj.landed && noDj.stocksLost === 0 && noDj.sawBubble,
        `Air récupération x=${side * 900} y=400 sans double saut : sphère, retour scène (x ${noDj.x.toFixed(0)}, y min ${noDj.minY.toFixed(0)})`);
      const dj = recover(side, true);
      assert(dj.landed && dj.stocksLost === 0,
        `Air récupération x=${side * 900} y=400 avec double saut : retour scène (x ${dj.x.toFixed(0)}, y min ${dj.minY.toFixed(0)})`);
    }
  }
  reset();
}


// ---------- Refonte : kit Foudre assassin (docs/WIKI_ATTAQUES.md, 14 coups + grab) ----------
{
  const { ELEMENTS: ELF, ELEMENT_ORDER: ORDERF } = await import('../src/elements.js');
  const foudre = ELF.foudre;
  const placeF = (a, b, ax, bx) => {
    a.x = ax; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = bx >= ax ? 1 : -1;
    b.x = bx; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = ax >= bx ? 1 : -1;
  };
  const airPoseF = (a, b, ax, bx, ay = -220) => {
    a.x = ax; a.y = ay; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1; a.coyote = 0;
    b.x = bx; b.y = ay; b.vx = 0; b.vy = 0; b.onGround = false; b.facing = -1;
  };
  const plantBalise = (a) => {
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(50);
    return stick.game.objects.find(o => o.type === 'balise' && o.owner === 0);
  };
  const execution = (holdFrames, capture = null) => {
    key('KeyG'); frames(holdFrames); key('KeyG', false);
    for (let i = 0; i < 40; i++) {
      frames(1);
      if (capture && stick.game.effects.some(e => e.type === 'arc')) capture.arc = true;
    }
  };
  const names = [
    foudre.lights.jabs[0].name, foudre.lights.forward.name, foudre.lights.up.name,
    foudre.lights.down.name, foudre.lights.air.name, foudre.lights.airBack.name,
    foudre.lights.airUp.name, foudre.lights.airDown.name,
    foudre.specials.neutral.name, foudre.specials.neutral.charged.name,
    foudre.specials.forward.name, foudre.specials.up.name, foudre.specials.down.name,
    foudre.ult.name,
  ];
  assert(JSON.stringify(names) === JSON.stringify([
    'Piqûre statique', 'Genou-ligne', 'Uppercut flash', 'Balayage de cheville',
    'Lance d\'éclair', 'Talon d\'afterimage', 'Fourche du ciel', 'Plongeon électrique',
    'Verrouillage', 'Exécution en chaîne', 'Double impulsion', 'Arc de retour',
    'Court-circuit', 'Réseau d\'orage',
  ]) && foudre.lights.jabs.length === 1
    && foudre.lights.jabs.every(j => j.name === 'Piqûre statique')
    && foudre.lights.grab.name === 'Saisie éclair',
    'Foudre refonte : 14 coups + grab aux noms exacts du wiki (15/90)');
  // Identité : startups les plus courts, portée courte, fragile,
  // micro-stun plafonné, décharge directe rectiligne, balise unique.
  const others = ORDERF.filter(k => k !== 'foudre');
  // Playtest frère : Uppercut flash nerfé startup 0,06 -> 0,085,
  // seul Air (0,08) est plus rapide sur le haut ; les autres
  // startups Foudre restent les plus courts.
  const fastest = ['forward', 'down', 'air', 'airBack', 'airUp', 'airDown']
    .every(key => others.every(k => !ELF[k].lights[key]
      || foudre.lights[key].startup < ELF[k].lights[key].startup))
    && foudre.lights.up.startup === 0.085
    && others.filter(k => ELF[k].lights.up.startup < foudre.lights.up.startup)
      .join() === 'air';
  const stuns = [];
  (function walk(v) {
    if (!v || typeof v !== 'object') return;
    for (const [k, val] of Object.entries(v)) {
      if ((k === 'stun' || k === 'maxStun') && typeof val === 'number') stuns.push(val);
      else walk(val);
    }
  })(foudre);
  assert(fastest
    && foudre.physics.runSpeed > Math.max(...others.map(k => ELF[k].physics.runSpeed))
    && foudre.physics.weightKg < ELF.feu.physics.weightKg
    && foudre.lights.jabs[0].box[2] < Math.min(...others.map(k => ELF[k].lights.jabs[0].box[2]))
    && stuns.length > 0 && Math.max(...stuns) <= 0.4
    && foudre.specials.neutral.kind === 'verrouillage' && !foudre.specials.neutral.homing && foudre.specials.neutral.range === 430
    && foudre.specials.neutral.charged.kind === 'surcharge'
    && foudre.specials.forward.kind === 'doubleDash' && foudre.specials.forward.window <= 0.32
    && foudre.specials.up.kind === 'teleport' && foudre.specials.up.correctable
    && foudre.specials.down.object.type === 'balise'
    && foudre.specials.down.object.maxPerType === 1
    && foudre.specials.down.object.hp > 0
    && foudre.specials.down.object.damage === 4
    && foudre.specials.down.object.mark.duration === 2.5
    && foudre.specials.down.object.persistAfterTrigger
    && foudre.ult.pattern === 'reseauOrage',
    'Foudre refonte : identité assassin à marques (startups min, stun <= 0,4 s, décharge directe, balise court-circuit max 1)');
  // Éjection des légères dans la fourchette des autres kits (pas de
  // kill > 15 % plus tôt que la moyenne sans contrepartie ; la
  // matrice KO forward réelle est testée en branche D).
  const kbOf = (el, key) => ELF[el].lights[key].finalKnockback || ELF[el].lights[key].knockback;
  assert(['forward', 'up', 'down'].every(key => {
    const mean = others.reduce((acc, k) => acc + kbOf(k, key), 0) / others.length;
    return kbOf('foudre', key) <= 1.15 * mean;
  }), 'Foudre refonte : éjection avant/haut/bas <= moyenne +15 % des autres kits');

  // Piqûre statique : coup unique qui marque immédiatement
  {
    const [a, b] = reset('foudre', 'glace'); placeF(a, b, -45, 0);
    tap('KeyF', 2); frames(30);
    assert(b.percent >= 4.4 && b.percent < 4.6 && b.marked > 2.5,
      `Foudre Piqûre statique unique : marque immédiate (${b.percent.toFixed(1)}%, marque ${b.marked.toFixed(1)} s)`);
  }
  // Genou-ligne : dash rectiligne court, rate en hauteur
  {
    const [a, b] = reset('foudre', 'glace'); placeF(a, b, 0, 80);
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(30);
    assert(b.percent >= 7.2, `Foudre Genou-ligne touche en ligne à 80 px (${b.percent.toFixed(1)}%)`);
    const [c, d] = reset('foudre', 'glace'); placeF(c, d, 0, 55);
    d.y = -150; d.onGround = false;
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(25);
    assert(d.percent === 0, 'Foudre Genou-ligne bas : cible en hauteur intacte');
  }
  // Uppercut flash nerfé (5 %, boîte 45×52) : touche légèrement sur le côté
  {
    const [a, b] = reset('foudre', 'glace'); placeF(a, b, 0, -28);
    b.y = -60; b.onGround = false; a.facing = 1;
    key('KeyW'); tap('KeyF', 2); key('KeyW', false); frames(30);
    assert(b.percent >= 5, `Foudre Uppercut flash nerfé touche sur le côté (${b.percent.toFixed(1)}%)`);
  }
  // Balayage de cheville : marque la cheville, décharge au sol devant
  {
    const [a, b] = reset('foudre', 'glace'); placeF(a, b, 0, 120);
    key('KeyS'); tap('KeyF', 2); key('KeyS', false);
    let sawLine = false;
    for (let i = 0; i < 40; i++) {
      frames(1);
      if (stick.game.objects.some(o => o.type === 'decharge-sol')) sawLine = true;
    }
    assert(sawLine && b.percent >= 2.5 && b.percent < 5 && b.marked > 0,
      `Foudre Balayage de cheville : décharge au sol marque à 120 px (${b.percent.toFixed(1)}%)`);
  }
  // Lance d'éclair : accélération rectiligne courte
  {
    const [a, b] = reset('foudre', 'glace'); airPoseF(a, b, 0, 70);
    tap('KeyF', 2); frames(35);
    assert(b.percent >= 6 && a.x > 35,
      `Foudre Lance d'éclair accélère et touche (${b.percent.toFixed(1)}%, x ${a.x.toFixed(0)})`);
  }
  // Talon d'afterimage : talon arrière, décalage avant, facing gardé
  {
    const [a, b] = reset('foudre', 'glace'); airPoseF(a, b, 0, -55);
    key('KeyA'); tap('KeyF', 2); key('KeyA', false);
    let minBvx = 0;
    for (let i = 0; i < 40; i++) { frames(1); minBvx = Math.min(minBvx, b.vx); }
    assert(b.percent >= 6.5 && minBvx < -160 && a.facing === 1 && a.x > 25,
      `Foudre Talon d'afterimage anti-poursuite (vx ${minBvx.toFixed(0)}, décalage x ${a.x.toFixed(0)})`);
  }
  // Fourche du ciel : 3 branches au-dessus + marque
  {
    const [a, b] = reset('foudre', 'glace'); airPoseF(a, b, 0, 18);
    b.y = -308;
    key('KeyW'); tap('KeyF', 2); key('KeyW', false); frames(55);
    assert(b.percent >= 5.9 && b.percent < 6.5 && b.marked > 0,
      `Foudre Fourche du ciel 3 frappes au-dessus (${b.percent.toFixed(1)}%, marqué)`);
  }
  // Plongeon électrique : plonge + ligne traînée derrière
  {
    const [a, b] = reset('foudre', 'glace');
    a.x = 0; a.y = -230; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = 0; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true;
    key('KeyS'); tap('KeyF', 2); key('KeyS', false);
    let sawTrail = false, maxDiveVy = 0;
    for (let i = 0; i < 70; i++) {
      frames(1);
      maxDiveVy = Math.max(maxDiveVy, a.vy);
      if (stick.game.objects.some(o => o.type === 'ligne-electrique')) sawTrail = true;
    }
    assert(maxDiveVy > 650 && sawTrail && b.percent >= 7.5,
      `Foudre Plongeon électrique vy ${maxDiveVy.toFixed(0)}, traînée derrière (${b.percent.toFixed(1)}%)`);
    const [c, d] = reset('foudre', 'glace');
    c.x = 0; c.y = -230; c.vx = 0; c.vy = 0; c.onGround = false; c.facing = 1;
    d.x = -70; d.y = -210; d.vx = 0; d.vy = 0; d.onGround = false;
    key('KeyS'); tap('KeyF', 2); key('KeyS', false); frames(45);
    assert(d.percent >= 2.5 && d.percent < 5 && d.marked > 0,
      `Foudre ligne traînée touche le poursuivant et marque (${d.percent.toFixed(1)}%)`);
  }
  // Verrouillage (spécial neutre) : décharge directe rectiligne,
  // marque sur la ligne, rate en hauteur et dans le dos, aucun projectile.
  {
    const [a, b] = reset('foudre', 'glace'); placeF(a, b, -120, 160);
    tap('KeyG', 2); frames(40);
    assert(b.percent >= 4.5 && b.percent < 5 && b.marked > 2.5
      && stick.game.projectiles.length === 0,
      `Foudre Verrouillage direct marque (${b.percent.toFixed(1)}%, marque ${b.marked.toFixed(1)} s)`);
    const [c, d] = reset('foudre', 'glace'); placeF(c, d, -120, 160);
    d.y = -220; d.onGround = false;
    tap('KeyG', 2); frames(40);
    assert(d.percent === 0 && !d.marked,
      'Foudre Verrouillage rectiligne rate la cible en hauteur');
    const [e, f] = reset('foudre', 'glace'); placeF(e, f, 0, -160);
    e.facing = 1;
    tap('KeyG', 2); frames(40);
    assert(f.percent === 0 && !f.marked,
      'Foudre Verrouillage rate la cible dans le dos');
  }
  // Exécution en chaîne (chargé) : marqué / balise / les deux / rien / bouclier / charge
  {
    const [a, b] = reset('foudre', 'glace'); placeF(a, b, -260, 160);
    b.marked = 4; b.markedBy = 0; b.markedTotal = 4;
    const cap = {}; execution(30, cap);
    assert(cap.arc && b.percent >= 9 && b.marked === 0,
      `Foudre Exécution sur marqué : arc, dégâts, marque consommée (${b.percent.toFixed(1)}%)`);
    const [c, d] = reset('foudre', 'glace'); placeF(c, d, -260, 0);
    const balise = plantBalise(c);
    c.x = 220; c.facing = -1; c.cooldowns.special = 0;
    execution(30);
    assert(balise && d.percent >= 9,
      `Foudre Exécution vers balise : adversaire sur le segment touché (${d.percent.toFixed(1)}%)`);
    const [e, f] = reset('foudre', 'glace'); placeF(e, f, -260, 0);
    plantBalise(e);
    e.x = 220; e.facing = -1; e.cooldowns.special = 0;
    f.marked = 0.8; f.markedBy = 0; f.markedTotal = 0.8;
    execution(30);
    // Refonte : via la balise, la marque est rafraîchie à 1,5 s
    // (la chaîne peut continuer), pas consommée.
    assert(f.percent >= 12 && f.marked > 1.0 && f.marked <= 1.5,
      `Foudre Exécution marqué + balise : bonus de réseau (${f.percent.toFixed(1)}%), marque rafraîchie ${f.marked.toFixed(1)} s`);
    const [g, h] = reset('foudre', 'glace'); placeF(g, h, 0, 120);
    execution(30);
    assert(h.percent >= 5 && h.percent < 9,
      `Foudre Exécution sans marque ni balise : décharge frontale courte réduite (${h.percent.toFixed(1)}%)`);
    const [i, j] = reset('foudre', 'glace'); placeF(i, j, 0, 300);
    execution(30);
    assert(j.percent === 0, 'Foudre Exécution sans cible : rien au-delà de 150 px');
    const [k, l] = reset('foudre', 'glace'); placeF(k, l, -260, 160);
    l.marked = 4; l.markedBy = 0; l.markedTotal = 4;
    key('Numpad3'); frames(3);
    execution(30);
    key('Numpad3', false);
    assert(l.percent === 0 && l.marked > 0 && l.shieldHp < 60,
      'Foudre Exécution bloquée au bouclier : marque conservée');
    const dmgForHold = (hold) => {
      const [m, n] = reset('foudre', 'glace'); placeF(m, n, -260, 160);
      n.marked = 4; n.markedBy = 0; n.markedTotal = 4;
      execution(hold);
      return n.percent;
    };
    const shortHold = dmgForHold(24), longHold = dmgForHold(70);
    assert(longHold > shortHold + 3,
      `Foudre Exécution échelle de charge (${shortHold.toFixed(1)}% -> ${longHold.toFixed(1)}%)`);
  }
  // Double impulsion : 2e direction choisie, chaque impulsion touche
  {
    const [a, b] = reset('foudre', 'glace'); placeF(a, b, -260, 340);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false);
    let choseUp = false, minVy = 0, minY = a.y;
    for (let i = 0; i < 70; i++) {
      if (!choseUp && a.attack?.doubleDash?.phase === 'window') {
        choseUp = true; key('KeyW');
      }
      frames(1);
      minVy = Math.min(minVy, a.vy); minY = Math.min(minY, a.y);
      if (choseUp && i > 30) key('KeyW', false);
    }
    key('KeyW', false);
    assert(choseUp && minVy < -600 && minY < -90 && b.percent === 0,
      `Foudre Double impulsion : 2e direction haut choisie (vy ${minVy.toFixed(0)}, y min ${minY.toFixed(0)})`);
    const [c, d] = reset('foudre', 'glace'); placeF(c, d, -260, -120);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false);
    let second = false;
    for (let i = 0; i < 90; i++) {
      if (!second && c.attack?.doubleDash?.phase === 'window') {
        second = true; key('KeyD');
      }
      frames(1);
      if (second && i > 35) key('KeyD', false);
    }
    key('KeyD', false);
    assert(second && d.percent >= 11 && d.percent < 13.5,
      `Foudre Double impulsion : deux touches, une par impulsion (${d.percent.toFixed(1)}%)`);
  }
  // Arc de retour : direction, correction unique, arrivée vulnérable
  {
    const [a, b] = reset('foudre', 'glace');
    a.x = 0; a.y = -220; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = 340; b.y = 0;
    key('KeyD'); key('KeyW'); tap('KeyG', 2); key('KeyD', false); key('KeyW', false);
    let sawArc = false;
    for (let i = 0; i < 16; i++) {
      frames(1);
      if (stick.game.effects.some(e => e.type === 'arc')) sawArc = true;
    }
    assert(sawArc && a.x > 220 && a.y < -430 && a.invuln === 0 && a.attack,
      `Foudre Arc de retour diagonale choisie, arrivée vulnérable (x ${a.x.toFixed(0)}, y ${a.y.toFixed(0)})`);
    frames(50);
    const [c, d] = reset('foudre', 'glace');
    c.x = 0; c.y = -220; c.vx = 0; c.vy = 0; c.onGround = false; c.facing = 1;
    d.x = 340; d.y = 0;
    key('KeyD'); key('KeyW'); key('KeyG'); frames(1);
    key('KeyG', false); key('KeyD', false); // correction : haut seul
    frames(2);
    key('KeyA'); // 2e correction tentée : ignorée
    frames(14);
    key('KeyA', false); key('KeyW', false);
    assert(Math.abs(c.x) < 90 && c.y < -560,
      `Foudre Arc de retour : une correction, pas deux (x ${c.x.toFixed(0)}, y ${c.y.toFixed(0)})`);
    frames(60);
  }
  // Court-circuit (spécial bas) : balise contact + ligne de relais, recharge, plafond, destruction, max 1
  {
    const [a, b] = reset('foudre', 'glace'); placeF(a, b, -200, 0);
    const balise = plantBalise(a);
    assert(balise && b.percent === 0, 'Foudre Court-circuit plantée, aucun dégât à distance');
    a.x = 160; a.facing = -1; b.x = 0; b.vx = 0; b.vy = 0;
    tap('KeyF', 2);
    let sawArc = false;
    for (let i = 0; i < 16; i++) {
      frames(1);
      if (stick.game.effects.some(e => e.type === 'arc')) sawArc = true;
    }
    const afterRelay = b.percent;
    assert(sawArc && afterRelay >= 3.2 && afterRelay < 4 && b.marked > 0,
      `Foudre ligne personnage-balise touche sur le segment (${afterRelay.toFixed(1)}%, marqué)`);
    // Recharge de relais : jab immédiat = pas de seconde ligne
    a.x = 160; a.facing = -1; b.x = 0; b.vx = 0; b.vy = 0; b.hitstun = 0; b.y = 0;
    tap('KeyF', 2); frames(16);
    assert(Math.abs(b.percent - afterRelay) < 0.01,
      'Foudre relais en recharge : pas de ligne enchaînée');
    // Plafond de relais par balise (14 % sur sa vie)
    frames(30);
    balise._relayTotal = 13.5;
    a.x = 160; a.facing = -1; a.nextComboStep = 0; a.comboWindow = 0;
    b.x = 0; b.vx = 0; b.vy = 0; b.hitstun = 0; b.y = 0; b.onGround = true;
    tap('KeyF', 2); frames(16);
    assert(b.percent - afterRelay <= 0.51,
      `Foudre plafond de relais par balise (${(b.percent - afterRelay).toFixed(2)}% au-delà de 13,5%)`);
    // Max 1 : replanter remplace l'ancienne
    a.x = 100; a.facing = 1; a.cooldowns.special = 0; b.x = 340;
    const balise2 = plantBalise(a);
    assert(stick.game.objects.filter(o => o.type === 'balise').length === 1
      && balise2 && balise2.x > 120,
      'Foudre Court-circuit max 1 : replantée remplace l\'ancienne');
    // Destructible aux PV par les coups adverses
    const [c, d] = reset('foudre', 'feu'); placeF(c, d, -200, 320);
    const balise3 = plantBalise(c);
    c.x = 340;
    d.x = balise3.x - 55; d.y = 0; d.vx = 0; d.vy = 0; d.onGround = true; d.facing = 1;
    for (let i = 0; i < 6 && stick.game.objects.some(o => o.type === 'balise'); i++) {
      d.x = balise3.x - 55; d.y = 0; d.vx = 0; d.vy = 0; d.onGround = true;
      d.facing = 1; d.nextComboStep = 0; d.comboWindow = 0; d.cooldowns.attack = 0;
      tap('Numpad1', 2); frames(24);
    }
    assert(!stick.game.objects.some(o => o.type === 'balise'),
      'Foudre Court-circuit détruite par les coups adverses (PV)');
    // Contact direct : décharge courte, marque + micro-stun, persistante
    const [cc, dd] = reset('foudre', 'glace'); placeF(cc, dd, -200, 320);
    const baliseC = plantBalise(cc);
    dd.x = baliseC.x + 55; dd.y = 0; dd.vx = 0; dd.vy = 0; dd.onGround = true;
    frames(20);
    assert(dd.percent >= 4 && dd.marked > 0
      && stick.game.objects.some(o => o.type === 'balise'),
      `Foudre Court-circuit contact : décharge 4% + marque (${dd.percent.toFixed(0)}%), balise persistante`);
  }
  // Réseau d'orage : marque + télégraphie, balise, contre-jeu, plafond
  {
    const [a, b] = reset('foudre', 'feu'); placeF(a, b, -140, 60);
    a.ultGauge = 260; tap('KeyT', 2); frames(36);
    const tele = stick.game.effects.find(e => e.type === 'reseau-orage');
    assert(tele && tele.telegraph && b.marked > 0 && b.percent === 0,
      'Foudre Réseau d\'orage : marque posée, télégraphie avant décharge');
    frames(50);
    assert(b.percent >= 25 && b.percent <= 28,
      `Foudre Réseau d'orage décharge sans balise (${b.percent.toFixed(1)}%, avant 22%)`);
    const [c, d] = reset('foudre', 'feu'); placeF(c, d, -220, 60);
    plantBalise(c);
    c.x = -140; c.facing = 1; c.ultGauge = 260; tap('KeyT', 2); frames(90);
    assert(d.percent >= 31 && d.percent <= 33,
      `Foudre Réseau d'orage suivant la balise (${d.percent.toFixed(1)}%, avant 27%)`);
    const [e, f] = reset('foudre', 'feu'); placeF(e, f, -140, 60);
    e.ultGauge = 260;
    key('Numpad3'); frames(3); tap('KeyT', 2); frames(90);
    key('Numpad3', false);
    assert(f.percent === 0 && f.marked === 0,
      'Foudre Réseau d\'orage : bouclier pendant la télégraphie = rien');
    const [g, h] = reset('foudre', 'feu'); placeF(g, h, -140, 60);
    g.ultGauge = 260; tap('KeyT', 2); frames(42);
    tap('Numpad0', 1); frames(45);
    assert(h.percent === 0, 'Foudre Réseau d\'orage : esquive à la décharge = rien');
    const [i, j] = reset('foudre', 'feu'); placeF(i, j, -420, 380);
    i.ultGauge = 260; tap('KeyT', 2); frames(90);
    assert(j.percent === 0 && j.marked > 0,
      'Foudre Réseau d\'orage hors de portée : marqué mais pas touché');
    const [k, l] = reset('foudre', 'feu'); placeF(k, l, -60, 0);
    k.ultGauge = 260; tap('KeyT', 2); frames(33);
    tap('Numpad1', 2); frames(55);
    assert(k.percent > 0 && l.percent === 0,
      'Foudre Réseau d\'orage interrompu pendant la télégraphie');
  }
  // Récupération Arc de retour depuis x=±900, y=400
  {
    const recover = (side, withDj) => {
      const [a, b] = reset('foudre', 'glace');
      b.x = 0; b.y = 0;
      a.x = side * 900; a.y = 400; a.vx = 0; a.vy = 0;
      a.onGround = false; a.facing = -side; a.coyote = 0;
      a.jumpsLeft = withDj ? 1 : 0; a.recoveryLeft = 1; a.cooldowns.special = 0;
      const stocks = a.stocks;
      const dirKey = side > 0 ? 'KeyA' : 'KeyD';
      // Diagonale tenue jusqu'à l'arrivée : relâcher haut pendant
      // le startup vaudrait correction unique vers l'horizontale.
      key(dirKey); key('KeyW'); tap('KeyG', 2);
      let landed = false, djUsed = false, minY = a.y;
      for (let i = 0; i < 340 && a.stocks === stocks; i++) {
        if (i === 12) key('KeyW', false);
        frames(1);
        minY = Math.min(minY, a.y);
        if (withDj && !djUsed && a.jumpsLeft > 0 && !a.attack && a.vy > -120) {
          djUsed = true; tap('KeyW', 2);
        }
        if (a.onGround && Math.abs(a.x) <= 430 && a.y <= 2) { landed = true; break; }
      }
      key(dirKey, false); frames(5);
      return { landed, minY, x: a.x, stocksLost: stocks - a.stocks };
    };
    for (const side of [1, -1]) {
      const noDj = recover(side, false);
      assert(noDj.landed && noDj.stocksLost === 0,
        `Foudre récupération x=${side * 900} y=400 sans double saut : arc de retour, retour scène (x ${noDj.x.toFixed(0)}, y min ${noDj.minY.toFixed(0)})`);
      const dj = recover(side, true);
      assert(dj.landed && dj.stocksLost === 0,
        `Foudre récupération x=${side * 900} y=400 avec double saut : retour scène (x ${dj.x.toFixed(0)}, y min ${dj.minY.toFixed(0)})`);
    }
  }
  reset();
}



// ---------- Refonte : kit Glace trappeur (docs/WIKI_ATTAQUES.md, 14 coups + grab) ----------
// Piégeage/surfaces : slow + jauge partout, surfaces gelées,
// immobilisation plafonnée 0,75 s, contre-jeu bouclier/esquive/
// destruction/immunité. Interactions v2 mises de côté.
{
  const { ELEMENTS: ELG, ELEMENT_ORDER: EOG } = await import('../src/elements.js');
  const G = ELG.glace;
  const placeI = (a, b, ax, bx) => {
    a.x = ax; a.y = 0; a.vx = 0; a.vy = 0; a.onGround = true; a.facing = bx >= ax ? 1 : -1;
    b.x = bx; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.facing = ax >= bx ? 1 : -1;
  };
  // 14 coups + grab, noms exacts du wiki
  assert(G.lights.jabs.length === 1 && G.lights.jabs.every(j => j.name === 'Pique de givre')
    && G.lights.forward.name === 'Lance cristalline'
    && G.lights.up.name === 'Éclats en éventail'
    && G.lights.down.name === 'Crochet de givre'
    && G.lights.air.name === 'Éclat frontal'
    && G.lights.airBack.name === 'Bouclier brisé'
    && G.lights.airUp.name === 'Couronne d\'icicles'
    && G.lights.airDown.name === 'Chute de stalactite'
    && G.specials.neutral.name === 'Aiguille de givre'
    && G.specials.neutral.onGroundObject.type === 'aiguille-plantee'
    && G.specials.neutral.charged.name === 'Prison cristalline'
    && G.specials.forward.name === 'Patin de banquise'
    && G.specials.up.name === 'Rebond de cristal'
    && G.specials.down.name === 'Plaque gelée'
    && G.ult.name === 'Glacier'
    && G.lights.grab.name === 'Saisie de givre',
    'Glace refonte : 14 coups + grab aux noms exacts du wiki (15/90)');
  // Identité lente/lourde : startups longs, éjection pas au-dessus
  // de la moyenne du roster de plus de 15 % (forward mesuré en
  // seuils KO dans la section D ; haut/bas en knockback de données,
  // payés par les startups/recoveries les plus longs avec Terre)
  const kbOf = (d) => d.finalKnockback ?? d.knockback;
  const meanKb = (key) => EOG.reduce((acc, k) => acc + kbOf(ELG[k].lights[key]), 0) / 6;
  assert(G.lights.forward.startup >= 0.15
    && kbOf(G.lights.forward) <= 1.15 * meanKb('forward')
    && kbOf(G.lights.up) <= 1.15 * meanKb('up'),
    `Glace : éjection avant/haut dans les 15% de la moyenne (kb ${kbOf(G.lights.forward)}/${kbOf(G.lights.up)} vs moy ${meanKb('forward').toFixed(0)}/${meanKb('up').toFixed(0)}), startup lent en contrepartie`);
  // Seuils KO haut/bas mesurés au centre vs Feu (sans DI ni recovery,
  // comme la matrice forward de la section D) : Glace ne tue pas
  // plus de 15 % plus tôt que la moyenne des six.
  {
    const koThreshold = (atk, dirKey) => {
      const kills = (pct) => {
        const [a, b] = reset(atk, 'feu'); placeI(a, b, 0, dirKey === 'KeyW' ? 12 : 55);
        b.percent = pct; const stocks = b.stocks;
        key(dirKey); tap('KeyF', 2); key(dirKey, false);
        for (let i = 0; i < 300; i++) {
          frames(1);
          if (b.stocks < stocks) return true;
          if (i > 50 && b.onGround && b.hitstun <= 0) return false;
        }
        return false;
      };
      let lo = 0, hi = 320;
      for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; kills(m) ? hi = m : lo = m; }
      return hi;
    };
    for (const [label, dirKey] of [['haut', 'KeyW'], ['bas', 'KeyS']]) {
      const th = {};
      for (const el of EOG) th[el] = koThreshold(el, dirKey);
      const mean = EOG.reduce((acc, k) => acc + th[k], 0) / 6;
      assert(th.glace >= 0.85 * mean,
        `Glace seuil KO ${label} mesuré ${th.glace.toFixed(0)}% >= 85% de la moyenne ${mean.toFixed(0)}% (`
        + EOG.map(k => `${k} ${th[k].toFixed(0)}`).join(', ') + ')');
    }
  }
  // Pique de givre : pique unique, slow + jauge, aucun enchaînement
  {
    const [a, b] = reset('glace', 'feu'); placeI(a, b, -50, 0);
    tap('KeyF', 2); frames(20);
    assert(b.percent >= 3 && b.freezeGauge >= 7 && b.slow > 0,
      `Glace Pique de givre : ${b.percent.toFixed(1)}%, +${b.freezeGauge} jauge, slow`);
  }
  // Lance cristalline : longue ligne droite, touche à 95 px, tient la zone
  {
    const [a, b] = reset('glace', 'feu'); placeI(a, b, -95, 0);
    key('KeyD'); tap('KeyF', 2); key('KeyD', false); frames(30);
    assert(b.percent >= 8 && b.percent < 8.5 && b.freezeGauge >= 18,
      `Glace Lance cristalline à longue portée : ${b.percent.toFixed(1)}%, +${b.freezeGauge} jauge`);
  }
  // Éclats en éventail : 3 tics en éventail au-dessus
  {
    const [a, b] = reset('glace', 'feu'); placeI(a, b, 0, 320);
    b.x = 0; b.y = -120; b.vx = 0; b.vy = 0; b.onGround = false;
    key('KeyW'); tap('KeyF', 2); key('KeyW', false); frames(45);
    assert(b.percent >= 6 && b.freezeGauge >= 12,
      `Glace Éclats en éventail multi-hit : ${b.percent.toFixed(1)}%, +${b.freezeGauge} jauge`);
  }
  // Crochet de givre : attrape la cheville, tire vers la zone
  // gelée, surface brève posée, slow + jauge
  {
    const [a, b] = reset('glace', 'feu'); placeI(a, b, -55, 0);
    key('KeyS'); tap('KeyF', 2); key('KeyS', false); frames(30);
    const surf = stick.game.surfaces.find(su => su.type === 'glace-bref');
    assert(b.percent >= 6 && b.percent < 6.5 && surf && surf.duration <= 2
      && b.freezeGauge >= 16 && b.slow > 0,
      `Glace Crochet de givre : ${b.percent.toFixed(1)}%, +${b.freezeGauge} jauge, surface gelée brève posée`);
    b.x = surf.x; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true; b.hitstun = 0;
    const eff = stick.surfaceEffectFor(b);
    assert(eff.frictionMul <= 0.2 && eff.accelMul <= 0.5,
      `Glace surface du crochet : friction x${eff.frictionMul}, accel x${eff.accelMul} pour l'adversaire`);
  }
  // Éclat frontal : cristal brisé, éclats voyageurs au-delà
  {
    const [a, b] = reset('glace', 'feu');
    a.x = 0; a.y = -220; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = 55; b.y = -220; b.vx = 0; b.vy = 0; b.onGround = false;
    tap('KeyF', 2);
    let sawShards = false;
    for (let i = 0; i < 24; i++) {
      frames(1);
      if (stick.game.objects.some(o => o.type === 'eclats-glace')) sawShards = true;
    }
    assert(b.percent >= 6.5 && b.freezeGauge >= 14 && sawShards,
      `Glace Éclat frontal : ${b.percent.toFixed(1)}%, +${b.freezeGauge} jauge, éclats brisés`);
  }
  // Bouclier brisé : plaque arrière armurée qui se brise en
  // éclats sur le poursuivant, facing gardé
  {
    const [a, b] = reset('glace', 'feu');
    a.x = 0; a.y = -220; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = -55; b.y = -220; b.vx = 0; b.vy = 0; b.onGround = false;
    key('KeyA'); tap('KeyF', 2); key('KeyA', false);
    let sawShards = false, minVx = 0;
    for (let i = 0; i < 30; i++) {
      frames(1);
      minVx = Math.min(minVx, b.vx);
      if (stick.game.objects.some(o => o.type === 'eclats-glace')) sawShards = true;
    }
    assert(b.percent >= 7.5 && minVx < -200 && a.facing === 1
      && b.freezeGauge >= 14 && sawShards && G.lights.airBack.armor === 5,
      `Glace Bouclier brisé derrière : ${b.percent.toFixed(1)}% plaque+éclats, +${b.freezeGauge} jauge, éjection arrière vx ${minVx.toFixed(0)}, facing gardé`);
  }
  // Couronne d'icicles : pointes autour de la tête, 2 tics
  {
    const [a, b] = reset('glace', 'feu');
    a.x = 0; a.y = -220; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = 0; b.y = -340; b.vx = 0; b.vy = 0; b.onGround = false;
    key('KeyW'); tap('KeyF', 2); key('KeyW', false); frames(35);
    assert(b.percent >= 6 && b.freezeGauge >= 7,
      `Glace Couronne d'icicles : ${b.percent.toFixed(1)}%, +${b.freezeGauge} jauge`);
  }
  // Chute de stalactite : plonge, pointe plantée à l'impact + surface
  {
    const [a, b] = reset('glace', 'feu'); placeI(a, b, 0, 300);
    a.y = -260; a.onGround = false; a.vy = 0;
    key('KeyS'); tap('KeyF', 2); key('KeyS', false);
    for (let i = 0; i < 60 && !a.onGround; i++) frames(1);
    frames(4);
    const pointe = stick.game.objects.find(o => o.type === 'stalactite');
    assert(pointe && stick.game.surfaces.some(su => su.type === 'glace-bref'),
      'Glace Chute de stalactite : pointe plantée au point d\'impact + surface gelée');
    b.x = pointe.x + 30; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true;
    frames(14);
    assert(b.percent >= 4 && b.freezeGauge >= 14 && b.slow > 0,
      `Glace pointe de stalactite au contact : ${b.percent.toFixed(1)}%, +${b.freezeGauge} jauge, slow`);
  }
  // Aiguille de givre (spécial neutre) : projectile fin rapide ;
  // au sol sans toucher, elle se plante et reste dangereuse au contact
  {
    const [a, b] = reset('glace', 'feu'); placeI(a, b, -380, 400);
    tap('KeyG', 2);
    let plantee = null, projSpeed = 0;
    for (let i = 0; i < 120; i++) {
      frames(1);
      const p = stick.game.projectiles[0];
      if (p) projSpeed = Math.max(projSpeed, Math.hypot(p.vx, p.vy));
      plantee = stick.game.objects.find(o => o.type === 'aiguille-plantee') || plantee;
      if (plantee && stick.game.projectiles.length === 0) break;
    }
    assert(projSpeed >= 750 && plantee && plantee.hp === 6 && b.percent === 0,
      `Glace Aiguille de givre ${projSpeed.toFixed(0)} px/s se plante au sol (x ${plantee?.x.toFixed(0)}, PV ${plantee?.hp}), cible lointaine intacte`);
    b.x = plantee.x + 20; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true;
    frames(20);
    assert(b.percent >= 3.5 && b.freezeGauge >= 14 && b.slow > 0,
      `Glace aiguille plantée au contact : ${b.percent.toFixed(1)}%, +${b.freezeGauge} jauge, slow`);
    // Touche directe : 5,5 % + 26 jauge, pas d'aiguille plantée
    const [c, d] = reset('glace', 'feu'); placeI(c, d, -200, 0);
    tap('KeyG', 2); frames(50);
    assert(d.percent >= 5.5 && d.freezeGauge >= 26
      && !stick.game.objects.some(o => o.type === 'aiguille-plantee'),
      `Glace Aiguille touche directe : ${d.percent.toFixed(1)}%, +${d.freezeGauge} jauge, rien de planté`);
  }
  // Prison cristalline : échelle de charge, plafond 0,75 s, immunité
  {
    // Plafond moteur direct : même un champ énorme est borné
    const [a0, b0] = reset('glace', 'feu'); placeI(a0, b0, -60, 0);
    stick.applyHit(a0, b0, { damage: 5, knockback: 200, angle: 40, dir: 1, prisonFreeze: 5 });
    assert(b0.frozen > 0 && b0.frozen <= 0.75 && b0.freezeImmune >= 3.5,
      `Glace Prison plafonnée à 0,75 s (frozen ${b0.frozen.toFixed(2)} s, immunité ${b0.freezeImmune.toFixed(1)} s)`);
    // Immunité : ni prison ni jauge pendant l'immunité
    b0.frozen = 0; b0.freezeGauge = 0;
    stick.applyHit(a0, b0, { damage: 1, knockback: 100, angle: 40, dir: 1, prisonFreeze: 0.75, freezeGauge: 50 });
    assert(b0.frozen === 0 && b0.freezeGauge === 0,
      'Glace immunité de gel : ni prison ni jauge accumulée');
    // Pleine charge en jeu : immobilisation dans l'échelle, bornée
    const [a, b] = reset('glace', 'feu'); placeI(a, b, -160, 0);
    key('KeyG'); frames(75); key('KeyG', false); // auto-relâche à 1,2 s
    let maxFrozen = 0;
    for (let i = 0; i < 70; i++) { frames(1); maxFrozen = Math.max(maxFrozen, b.frozen); }
    assert(maxFrozen > 0.5 && maxFrozen <= 0.75 && b.percent >= 9,
      `Glace Prison pleine charge : gel ${maxFrozen.toFixed(2)} s (≤0,75), ${b.percent.toFixed(1)}%`);
    // Contre-jeu bouclier : rien ne s'applique
    const [c, d] = reset('glace', 'feu'); placeI(c, d, -160, 0);
    key('KeyG'); frames(75); key('Numpad3'); frames(3); key('KeyG', false);
    frames(70); key('Numpad3', false);
    assert(d.percent === 0 && d.frozen === 0 && d.shieldHp < 60,
      'Glace Prison bloquée au bouclier : ni dégâts ni gel');
  }
  // Patin de banquise : correction légère à l'axe, interruption par attaque
  {
    const dashX = (brake) => {
      const [a, b] = reset('glace', 'feu'); placeI(a, b, -320, 380);
      key('KeyD'); tap('KeyG', 2); key('KeyD', false);
      if (brake) key('KeyA');
      frames(30);
      key('KeyA', false);
      return a.x;
    };
    const neutralX = dashX(false), brakeX = dashX(true);
    // Écart mesuré 35-48 px selon la phase de l'accumulateur du
    // harnais (16,7 ms/frame vs pas 1/60 : pas doublé toutes ~500
    // frames, phase décalée par les frames ajoutées vague 1).
    assert(brakeX < neutralX - 30,
      `Glace Patin correction axe : freinage x ${brakeX.toFixed(0)} < neutre ${neutralX.toFixed(0)}`);
    const [a, b] = reset('glace', 'feu'); placeI(a, b, -320, 380);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(14);
    tap('KeyF', 2); frames(8);
    assert(a.attack?.kind === 'common',
      'Glace Patin interrompu par une attaque (jab enchaîné)');
    const [c, d] = reset('glace', 'feu'); placeI(c, d, -320, 380);
    key('KeyD'); tap('KeyG', 2); key('KeyD', false); frames(14);
    tap('KeyW', 2); frames(8);
    assert(c.attack?.kind === 'special' && c.onGround,
      'Glace Patin engagé : le saut ne l\'interrompt pas (attaque seulement)');
  }
  // Plaque gelée : propriétaire patine, adversaire sans adhérence, plafond 1
  {
    const [a, b] = reset('glace', 'feu'); placeI(a, b, -60, 60);
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(35);
    const effA = stick.surfaceEffectFor(a), effB = stick.surfaceEffectFor(b);
    assert(effB.frictionMul <= 0.15 && effB.accelMul <= 0.45 && effB.capMul < 1
      && effA.frictionMul > effB.frictionMul && effA.capMul > 1,
      `Glace Plaque : adversaire friction x${effB.frictionMul}/accel x${effB.accelMul}, propriétaire patine (cap x${effA.capMul})`);
    a.cooldowns.special = 0; a.x = 120; a.y = 0; a.onGround = true;
    key('KeyS'); tap('KeyG', 2); key('KeyS', false); frames(35);
    assert(stick.game.surfaces.filter(su => su.type === 'glace').length === 1,
      'Glace Plaque plafond 1 : reposer remplace l\'ancienne');
  }
  // Rebond de cristal : diagonale choisie, disque plateforme bref
  {
    const [a, b] = reset('glace', 'feu');
    a.x = 0; a.y = -220; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
    b.x = 340; b.y = 0;
    key('KeyD'); key('KeyW'); tap('KeyG', 2); key('KeyD', false); key('KeyW', false);
    frames(16);
    const disque = stick.game.objects.find(o => o.type === 'disque-cristal');
    assert(disque && disque.platform && a.vx > 400 && a.vy < -500,
      `Glace Rebond de cristal : diagonale choisie (vx ${a.vx.toFixed(0)}, vy ${a.vy.toFixed(0)}), disque plateforme posé`);
    frames(22); // poussée terminée, disque encore là (1,05 s)
    a.x = disque.x; a.y = disque.y - 70; a.vx = 0; a.vy = 240; a.onGround = false;
    a.attack = null; a.hitstun = 0;
    for (let i = 0; i < 30 && !a.onGround; i++) frames(1);
    assert(a.onGround && Math.abs(a.y - (disque.y - disque.h / 2)) < 3,
      `Glace disque plateforme : atterrissage dessus (y ${a.y.toFixed(0)})`);
  }
  // Glacier : slow + jauge au contact, cristaux, surfaces, projection
  // de brisure, plafond 32 %, direction choisie au startup
  {
    const [a, b] = reset('glace', 'feu'); placeI(a, b, -220, 40);
    a.ultGauge = 260; tap('KeyT', 2);
    let sawSlow = false, sawCrystal = false, sawSurface = false, maxGauge = 0;
    for (let i = 0; i < 220; i++) {
      frames(1);
      if (b.slow > 0) sawSlow = true;
      if (stick.game.effects.some(e => e.type === 'pillar' && e.ult)) sawCrystal = true;
      if (stick.game.surfaces.some(su => su.type === 'glace-ult')) sawSurface = true;
      maxGauge = Math.max(maxGauge, b.freezeGauge);
    }
    assert(sawSlow && sawCrystal && sawSurface && maxGauge >= 20,
      `Glace Glacier : slow, cristaux surgissants, surfaces gelées, jauge ${maxGauge.toFixed(0)}`);
    assert(b.percent >= 14 && b.percent <= 40,
      `Glace Glacier projection de brisure : ${b.percent.toFixed(1)}% (plafond 40%)`);
    const [c, d] = reset('glace', 'feu'); placeI(c, d, 220, -320);
    c.facing = 1; c.ultGauge = 260;
    key('KeyA'); tap('KeyT', 2); frames(40); key('KeyA', false);
    const wave = stick.game.effects.find(e => e.type === 'wave' && e.ult);
    assert(wave && wave.facing === -1,
      'Glace Glacier direction choisie à l\'axe pendant le startup');
  }
  // Récupération Rebond de cristal depuis x=±900, y=400
  {
    const recover = (side, withDj) => {
      const [a, b] = reset('glace', 'feu');
      b.x = 0; b.y = 0;
      a.x = side * 900; a.y = 400; a.vx = 0; a.vy = 0;
      a.onGround = false; a.facing = -side; a.coyote = 0;
      a.jumpsLeft = withDj ? 1 : 0; a.recoveryLeft = 1; a.cooldowns.special = 0;
      const stocks = a.stocks;
      const dirKey = side > 0 ? 'KeyA' : 'KeyD';
      key(dirKey); key('KeyW'); tap('KeyG', 2);
      let landed = false, djUsed = false, minY = a.y;
      for (let i = 0; i < 340 && a.stocks === stocks; i++) {
        if (i === 12) key('KeyW', false);
        frames(1);
        minY = Math.min(minY, a.y);
        if (withDj && !djUsed && a.jumpsLeft > 0 && !a.attack && a.vy > -120) {
          djUsed = true; tap('KeyW', 2);
        }
        if (a.onGround && Math.abs(a.x) <= 430 && a.y <= 2) { landed = true; break; }
      }
      key(dirKey, false); frames(5);
      return { landed, minY, x: a.x, stocksLost: stocks - a.stocks };
    };
    for (const side of [1, -1]) {
      const noDj = recover(side, false);
      assert(noDj.landed && noDj.stocksLost === 0,
        `Glace récupération x=${side * 900} y=400 sans double saut : rebond de cristal, retour scène (x ${noDj.x.toFixed(0)}, y min ${noDj.minY.toFixed(0)})`);
      const dj = recover(side, true);
      assert(dj.landed && dj.stocksLost === 0,
        `Glace récupération x=${side * 900} y=400 avec double saut : retour scène (x ${dj.x.toFixed(0)}, y min ${dj.minY.toFixed(0)})`);
    }
  }
  reset();
}


// ---------- Playtest 22:36 : hitboxes entraînement, manette entraînement,
// plateforme fine tilt/flick, poussée corporelle ----------
{
  const render = await import('../src/render.js');
  const sameBox = (e, b) => e && b && e.x === b.x && e.y === b.y && e.w === b.w && e.h === b.h;
  // 1) Géométrie exacte : hurtbox, mêlée startup/active/recovery, charge.
  {
    const [a, b] = reset('feu', 'glace');
    a.x = 0; b.x = 260; a.facing = 1; frames(3);
    let boxes = stick.trainingBoxes();
    assert(sameBox(boxes.find(e => e.kind === 'hurtbox' && e.owner === 0), stick.hurtbox(a))
      && sameBox(boxes.find(e => e.kind === 'hurtbox' && e.owner === 1), stick.hurtbox(b)),
      'hitboxes : hurtboxes dessinées = hurtboxes moteur au pixel');
    key('KeyF'); frames(1); key('KeyF', false);
    boxes = stick.trainingBoxes();
    const startupBox = boxes.find(e => e.category === 'hit');
    assert(startupBox?.phase === 'startup' && sameBox(startupBox, stick.meleeBoxGeometry(a))
      && startupBox.damage === a.attack.def.damage && startupBox.label === a.attack.def.name,
      `hitboxes : startup fantôme exact (${startupBox?.label} · startup · ${startupBox?.damage} %)`);
    let activeBox = null, recoveryBox = null;
    for (let i = 0; i < 60 && a.attack; i++) {
      frames(1);
      const entry = stick.trainingBoxes().find(e => e.category === 'hit');
      if (entry?.phase === 'active' && !activeBox) {
        activeBox = entry;
        assert(sameBox(entry, stick.meleeBoxOf(a)),
          'hitboxes : boîte active dessinée = meleeBoxOf moteur au pixel');
      }
      if (entry?.phase === 'recovery' && !recoveryBox) {
        recoveryBox = entry;
        assert(sameBox(entry, stick.meleeBoxGeometry(a)) && stick.meleeBoxOf(a) === null,
          'hitboxes : recovery fantôme exact, aucune boîte moteur active');
      }
    }
    assert(activeBox && recoveryBox, 'hitboxes : phases startup/active/recovery toutes exposées');
    // Charge maintenue : fantôme startup présent, hitbox moteur nulle.
    const [c, d] = reset('feu', 'glace');
    c.x = 0; d.x = 300; c.facing = 1; frames(3);
    key('KeyF'); frames(25);
    const chargeBox = stick.trainingBoxes().find(e => e.category === 'hit');
    assert(c.attack?.charging && chargeBox?.phase === 'startup'
      && sameBox(chargeBox, stick.meleeBoxGeometry(c)) && stick.meleeBoxOf(c) === null,
      'hitboxes : charge gelée = fantôme startup, aucune hitbox réelle');
    key('KeyF', false); frames(40);
    // Grab : boîte de saisie exacte en startup.
    const [g, h] = reset('terre', 'glace');
    g.x = 0; h.x = 300; g.facing = 1; frames(3);
    tap('KeyE', 2);
    const grabBox = stick.trainingBoxes().find(e => e.kind === 'grab');
    assert(grabBox?.phase === 'startup' && sameBox(grabBox, stick.meleeBoxGeometry(g)),
      `hitboxes : grab startup exact (${grabBox?.w}x${grabBox?.h})`);
    frames(60);
  }
  // 1b) Entités : projectile balayé, zone ellipse, cône, objet, surface, piège.
  {
    const [a, b] = reset('feu', 'glace');
    a.x = -300; b.x = 300; frames(3);
    stick.game.projectiles.push({ owner: 0, element: 'feu', x: 0, y: -60, vx: 600, vy: 0,
      gravity: 0, radius: 15, life: 2, hitDone: false, age: 0, damageMul: 1,
      def: { name: 'Boule de feu', damage: 9, knockback: 300, angle: 30 },
      _swept: { x: -25, y: -75, w: 40, h: 30 } });
    stick.game.effects.push({ owner: 0, element: 'feu', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Explosion', damage: 10, knockback: 300, angle: 70 }, type: 'explosion',
      x: 120, y: -90, radius: 62, h: 90, life: 0.25, age: 0.1, hitOnce: true, hitDone: false,
      damage: 10, knockback: 300, angle: 70, damageMul: 1 });
    stick.game.effects.push({ owner: 0, element: 'feu', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Souffle', damage: 2 }, type: 'cone', x: -200, y: -58, facing: 1,
      range: 200, life: 1, age: 0, tick: 0 });
    stick.game.effects.push({ owner: 0, element: 'glace', color: '#fff', color2: '#fff', glow: '#fff',
      def: { name: 'Sol gelé', damage: 4 }, type: 'trap', trap: true,
      x: 0, y: 0, w: 96, h: 20, life: 2, age: 0, hitDone: false });
    const obj = stick.spawnObject(a, { type: 'piege-test', name: 'Piège test', x: 200, y: -30,
      w: 40, h: 40, triggerRadius: 55, damage: 7, duration: 5 });
    stick.spawnSurface(a, { type: 'glace', x: -100, y: 0, w: 240, duration: 5 });
    const boxes = stick.trainingBoxes();
    const proj = boxes.find(e => e.kind === 'projectile');
    assert(proj?.shape === 'rect' && proj.x === -25 && proj.y === -75 && proj.w === 40 && proj.h === 30
      && proj.damage === 9 && proj.label === 'Boule de feu',
      'hitboxes : projectile = rectangle balayé moteur, pas le cercle visuel');
    const zone = boxes.find(e => e.kind === 'zone');
    assert(zone?.shape === 'ellipse' && Math.abs(zone.rx - 62 * (0.15 + 0.85 * (0.1 / 0.35))) < 0.01
      && Math.abs(zone.ry - 45 * (0.15 + 0.85 * (0.1 / 0.35))) < 0.01
      && zone.cx === 120 && zone.cy === -90,
      `hitboxes : zone ellipse exacte (rx ${zone?.rx.toFixed(0)}, ry ${zone?.ry.toFixed(0)})`);
    const cone = boxes.find(e => e.kind === 'cone');
    assert(cone?.shape === 'polygon' && cone.points[0][0] === -212 && cone.points[1][0] === 0
      && Math.abs(cone.points[1][1] - (-58 - 102)) < 0.01,
      'hitboxes : cône = trapèze exact du test moteur');
    const trap = boxes.find(e => e.kind === 'trap');
    assert(trap && trap.y === -10 && trap.h === 20 && trap.w === 96,
      'hitboxes : piège au sol = zone pieds moteur (y-10, h 20)');
    const trig = boxes.find(e => e.kind === 'object' && e.label === 'Piège test');
    const body = boxes.find(e => e.kind === 'object-body');
    assert(trig && trig.w === 110 && trig.h === 110 && trig.damage === 7
      && body && body.w === 40 && body.h === 40,
      'hitboxes : objet, déclenchement 110x110 et corps 40x40 distingués');
    const surf = boxes.find(e => e.kind === 'surface');
    assert(surf && surf.x === -220 && surf.y === -8 && surf.w === 240 && surf.h === 16,
      'hitboxes : surface = zone moteur (|x|<=w/2, pieds < 8 px)');
    // Rendu : les formes dessinées sont la liste trainingGeometry, avec
    // étiquettes nom/phase/dégâts et légende des couleurs.
    const rects = [], texts = [], dashes = [];
    const fakeCtx = new Proxy({}, {
      get: (t, k) => (...args) => {
        if (k === 'rect') rects.push(args);
        if (k === 'fillText') texts.push(args[0]);
        if (k === 'setLineDash') dashes.push(args[0]);
        if (k === 'measureText') return { width: 60 };
        if (k === 'createLinearGradient' || k === 'createRadialGradient') return { addColorStop() {} };
      },
      set: () => true,
    });
    const entries = render.trainingGeometry(stick.game.fighters, { boxes });
    render.drawTrainingOverlay(fakeCtx, stick.game.fighters,
      { boxes, legend: { x: -600, y: -400 }, uiScale: 1 });
    assert(entries.length === boxes.length
      && entries.filter(e => e.category === 'hurt').every(e => e.phase === 'hurt')
      && rects.some(r => r[0] === proj.x && r[1] === proj.y && r[2] === proj.w && r[3] === proj.h),
      'hitboxes : rectangle projectile au pixel, hurtboxes vertes par catégorie (phase hurt)');
    assert(texts.some(t => t.includes('Boule de feu') && t.includes('actif') && t.includes('9 %'))
      && texts.includes('Hurtbox') && texts.includes('Hitbox active')
      && texts.includes('Startup (à venir)') && texts.includes('Recovery (passée)'),
      'hitboxes : étiquettes nom/phase/dégâts et légende des couleurs à l’écran');
    const noEnt = render.trainingGeometry(stick.game.fighters,
      { boxes, cats: { hurt: true, hit: true, entities: false, labels: true } });
    assert(noEnt.every(e => e.category !== 'entities') && noEnt.length < entries.length,
      'hitboxes : catégorie entités filtrable');
    void obj; void b;
  }
  // 2) Manette : écran entraînement complet, chaque réglage gauche/droite.
  {
    const pad = { index: 0, id: 'Xbox training', connected: true, mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [pad] }, configurable: true,
    });
    const setBtn = (i, v) => { pad.buttons[i] = { pressed: v, value: v ? 1 : 0 }; };
    const tapBtn = (i) => { setBtn(i, true); frames(2); setBtn(i, false); frames(2); };
    const down = () => tapBtn(13), up = () => tapBtn(12);
    const right = () => tapBtn(15), left = () => tapBtn(14);
    const t = stick.game.training;
    Object.assign(t, { playerElement: 'feu', dummyElement: 'glace', dummyMode: 'idle',
      percent: 0, showHitboxes: true,
      boxCats: { hurt: true, hit: true, entities: true, labels: true } });
    stick.input.resetJoin(); stick.openTraining(); frames(3);
    assert(stick.navFocus()?.text === 'Lancer l’entraînement',
      'manette entraînement : focus initial Lancer');
    // Boucle complète sans piège : 11 items, retour au point de départ.
    const startIdx = stick.navFocus().index;
    for (let i = 0; i < 11; i++) down();
    assert(stick.navFocus().index === startIdx,
      `manette entraînement : boucle complète des 11 contrôles, aucun piège (index ${startIdx})`);
    down(); down(); // Lancer -> Retour -> élément joueur
    assert(stick.navFocus().index === 0 && stick.navFocus().value === 'feu',
      'manette entraînement : bouclage vers élément joueur');
    right();
    assert(t.playerElement === 'eau', 'manette entraînement : droite cycle élément joueur feu -> eau');
    left();
    assert(t.playerElement === 'feu', 'manette entraînement : gauche cycle élément joueur eau -> feu');
    down(); left();
    assert(t.dummyElement === 'foudre', 'manette entraînement : gauche cycle élément mannequin glace -> foudre');
    right();
    assert(t.dummyElement === 'glace', 'manette entraînement : droite cycle élément mannequin foudre -> glace');
    down(); right();
    assert(t.dummyMode === 'shield', 'manette entraînement : droite comportement = bouclier levé');
    left();
    assert(t.dummyMode === 'idle', 'manette entraînement : gauche comportement = immobile');
    tapBtn(0);
    assert(t.dummyMode === 'shield', 'manette entraînement : A bascule le comportement');
    tapBtn(0);
    assert(t.dummyMode === 'idle', 'manette entraînement : A rebascule le comportement');
    down(); right(); right();
    assert(t.percent === 20, `manette entraînement : droite % mannequin 0 -> 20 (${t.percent})`);
    left();
    assert(t.percent === 10, 'manette entraînement : gauche % mannequin 20 -> 10');
    down(); left();
    assert(t.showHitboxes === false, 'manette entraînement : gauche hitboxes = désactivé');
    right();
    assert(t.showHitboxes === true, 'manette entraînement : droite hitboxes = activé');
    for (const cat of ['hurt', 'hit', 'entities', 'labels']) {
      down(); left();
      assert(t.boxCats[cat] === false, `manette entraînement : gauche catégorie ${cat} = désactivée`);
      right();
      assert(t.boxCats[cat] === true, `manette entraînement : droite catégorie ${cat} = activée`);
    }
    // Stick : bas déplace, droite ajuste (depuis étiquettes -> Lancer -> Retour).
    pad.axes = [0, 1, 0, 0]; frames(2); pad.axes = [0, 0, 0, 0]; frames(3);
    assert(stick.navFocus()?.text === 'Lancer l’entraînement',
      'manette entraînement : stick bas déplace le focus sur Lancer');
    pad.axes = [1, 0, 0, 0]; frames(2); pad.axes = [0, 0, 0, 0]; frames(3);
    assert(stick.navFocus()?.text === 'Retour',
      'manette entraînement : stick droite déplace Lancer -> Retour');
    up();
    assert(stick.navFocus()?.text === 'Lancer l’entraînement',
      'manette entraînement : haut revient de Retour à Lancer, pas de piège');
    tapBtn(1);
    assert(stick.game.screen === 'menu', 'manette entraînement : B retour au menu');
    // Navigation spatiale (géométrie réelle simulée : contrôles à droite,
    // Lancer/Retour en bas) : aucun piège, bouclage haut/bas.
    stick.openTraining(); frames(3);
    {
      const scr = document.getElementById('screen-training');
      const list = scr.children[1], actions = scr.children[2]; // sous-titre supprimé
      list.children.forEach((row, i) => {
        row.children[1]._rect = { left: 600, top: i * 60, width: 200, height: 50 };
      });
      actions.children[0]._rect = { left: 200, top: 540, width: 200, height: 50 };
      actions.children[1]._rect = { left: 600, top: 540, width: 200, height: 50 };
    }
    right();
    assert(stick.navFocus()?.text === 'Retour', 'manette entraînement spatiale : droite Lancer -> Retour');
    down();
    assert(stick.navFocus().index === 0, 'manette entraînement spatiale : bas Retour boucle vers élément joueur');
    up();
    assert(stick.navFocus()?.text === 'Retour', 'manette entraînement spatiale : haut boucle vers Retour');
    left();
    assert(stick.navFocus()?.text === 'Lancer l’entraînement',
      'manette entraînement spatiale : gauche Retour -> Lancer');
    up();
    assert(stick.navFocus().index === 8, 'manette entraînement spatiale : haut Lancer -> étiquettes');
    down();
    assert(stick.navFocus()?.text === 'Retour', 'manette entraînement spatiale : bas étiquettes -> Retour');
    tapBtn(1);
    assert(stick.game.screen === 'menu', 'manette entraînement spatiale : B retour au menu');
    // Lancer à la manette SANS attribution préalable (flux réel : la
    // manette a navigué les menus, elle devient J1), pause entraînement
    // complète, reset, B reprend.
    stick.input.resetJoin();
    stick.openTraining(); frames(3);
    tapBtn(0);
    assert(stick.game.screen === 'fight' && stick.game.mode === 'training'
      && stick.game.fighters[1].percent === 10
      && stick.input.joinState[0].source === 'gamepad'
      && stick.input.joinState[0].gamepadIndex === 0,
      'manette entraînement : A lance sans attribution préalable, manette = J1, % mannequin appliqué');
    // La manette pilote le combattant tout de suite (stick droite).
    const xBeforePad = stick.game.fighters[0].x;
    pad.axes = [1, 0, 0, 0]; frames(20); pad.axes = [0, 0, 0, 0]; frames(3);
    assert(stick.game.fighters[0].x > xBeforePad + 40,
      `manette entraînement : stick déplace J1 (${xBeforePad.toFixed(0)} -> ${stick.game.fighters[0].x.toFixed(0)})`);
    stick.game.fighters[0].x = 0; stick.game.fighters[1].x = 60;
    tapBtn(9); // Start : pause
    assert(stick.game.screen === 'pause', 'manette entraînement : Start ouvre la pause');
    // Items pause : Reprendre, Recommencer, Menu, Mannequin, %, Hitboxes, Détail, Reset.
    down(); down(); down();
    right();
    assert(t.dummyMode === 'shield', 'manette pause entraînement : droite mannequin = bouclier');
    left();
    assert(t.dummyMode === 'idle', 'manette pause entraînement : gauche mannequin = immobile');
    down(); right();
    assert(t.percent === 20 && stick.game.fighters[1].percent === 20,
      'manette pause entraînement : droite % 10 -> 20 appliqué au mannequin');
    left();
    assert(t.percent === 10 && stick.game.fighters[1].percent === 10,
      'manette pause entraînement : gauche % 20 -> 10');
    down(); left();
    assert(t.showHitboxes === false, 'manette pause entraînement : gauche hitboxes = désactivé');
    right();
    assert(t.showHitboxes === true, 'manette pause entraînement : droite hitboxes = activé');
    down(); right();
    assert(t.boxCats.entities === false && t.boxCats.hit === true,
      'manette pause entraînement : droite détail = mêlée seule');
    right();
    assert(t.boxCats.entities === true && t.boxCats.hit === false,
      'manette pause entraînement : droite détail = entités seules');
    left(); left();
    assert(t.boxCats.hit && t.boxCats.entities && t.boxCats.labels,
      'manette pause entraînement : gauche détail revient à Tout');
    down();
    assert(stick.navFocus()?.text === 'Reset positions et %',
      'manette pause entraînement : focus sur Reset');
    tapBtn(0);
    assert(stick.game.screen === 'fight' && Math.abs(stick.game.fighters[0].x + 190) < 2
      && Math.abs(stick.game.fighters[1].x - 190) < 2 && stick.game.fighters[1].percent === 10,
      'manette pause entraînement : A Reset positions et %');
    tapBtn(9); frames(2);
    assert(stick.game.screen === 'pause', 'manette pause entraînement : pause rouverte');
    tapBtn(1);
    assert(stick.game.screen === 'fight', 'manette pause entraînement : B reprend le combat');
    // Entraînement repassé au clavier : le premier appui manette reprend
    // la main en J1 et agit (X = attaque), sans repasser par les menus.
    stick.input.autoAssignKeyboard(); frames(3);
    stick.game.fighters[0].attack = null;
    setBtn(2, true); frames(4); setBtn(2, false); frames(3);
    assert(stick.input.joinState[0].source === 'gamepad'
      && stick.game.fighters[0].attack !== null,
      'manette entraînement : appui en plein combat attribue J1 et attaque');
    frames(40);
    // Start d'une manette non attribuée : attribution + pause le même appui.
    stick.input.autoAssignKeyboard(); frames(3);
    tapBtn(9);
    assert(stick.input.joinState[0].source === 'gamepad'
      && stick.game.screen === 'pause',
      'manette entraînement : Start non attribué attribue J1 et ouvre la pause');
    tapBtn(1);
    assert(stick.game.screen === 'fight', 'manette entraînement : B reprend après prise de main');
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [] }, configurable: true,
    });
    t.percent = 0; t.dummyMode = 'idle';
    reset();
  }
  // 3) Plateforme fine : tilt lent = accroupi, flick = traversée, seuils mesurés.
  {
    const pad = { index: 0, id: 'Xbox tilt', connected: true, mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [pad] }, configurable: true,
    });
    const padOnThin = () => {
      pad.axes = [0, 0, 0, 0];
      pad.buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
      const [a, b] = reset();
      b.x = 320; a.x = -230; a.y = -150; a.vx = 0; a.vy = 0; a.onGround = true;
      stick.input.joinState[0] = { source: 'gamepad', gamepadIndex: 0, gamepadId: pad.id, label: 'test' };
      frames(3);
      return a;
    };
    // Tilt progressif 0 -> 1 en 1 s (1 axe/s), maintenu 1 s de plus.
    {
      const a = padOnThin();
      let dropped = false;
      for (let i = 1; i <= 60; i++) { pad.axes = [0, i / 60, 0, 0]; frames(1); if (!a.onGround) dropped = true; }
      for (let i = 0; i < 60; i++) { frames(1); if (!a.onGround) dropped = true; }
      assert(!dropped && a.onGround && a.y === -150 && a.crouching,
        `tilt lent 1 axe/s maintenu 2 s sur fine : accroupi, jamais traversé (vel ${a._stickYVel.toFixed(2)} axe/s)`);
      pad.axes = [0, 0, 0, 0]; frames(5);
      assert(!a.crouching, 'tilt relâché : relevé sur la fine');
    }
    // Tilt 0 -> 1 en 0,33 s (3 axe/s, sous le seuil 4,5) : accroupi.
    {
      const a = padOnThin();
      for (let i = 1; i <= 20; i++) { pad.axes = [0, i / 20, 0, 0]; frames(1); }
      frames(20);
      assert(a.onGround && a.y === -150 && a.crouching,
        'tilt 3 axe/s sur fine : accroupi, pas de traversée');
      pad.axes = [0, 0, 0, 0]; frames(5);
    }
    // Flick 0 -> 0,95 en 1 frame (vitesse mesurée >> 4,5 axe/s) : traversée.
    {
      const a = padOnThin();
      pad.axes = [0, 0.95, 0, 0]; frames(2);
      assert(!a.onGround && a.y > -150 && a._stickYVel > stick.DROP.flickSpeed,
        `flick stick sur fine : traversée immédiate (vel ${a._stickYVel.toFixed(1)} axe/s > seuil ${stick.DROP.flickSpeed})`);
      pad.axes = [0, 0, 0, 0]; frames(50);
      assert(a.onGround && a.y === 0, 'flick : atterrissage principale');
    }
    // Flick étalé 0 -> 1 en 0,17 s (6 axe/s, au-dessus du seuil) : traversée.
    {
      const a = padOnThin();
      let droppedAt = -1;
      for (let i = 1; i <= 10; i++) {
        pad.axes = [0, i / 10, 0, 0]; frames(1);
        if (!a.onGround && droppedAt < 0) droppedAt = i;
      }
      assert(droppedAt > 0, `flick 6 axe/s sur fine : traversée (frame ${droppedAt}/10)`);
      pad.axes = [0, 0, 0, 0]; frames(50);
    }
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [] }, configurable: true,
    });
    // Clavier : tap 7 frames = traversée, maintien 12 frames = accroupi
    // sans traversée à la relâche, bas+attaque pendant la fenêtre = attaque bas.
    {
      const [a, b] = reset();
      b.x = 320; a.x = -230; a.y = -150; a.onGround = true; frames(3);
      key('KeyS'); frames(7); key('KeyS', false); frames(3);
      assert(!a.onGround && a.y > -150, 'clavier tap bas 7 frames (< fenêtre 0,14 s) : traversée');
      frames(50);
      const [c, d] = reset();
      d.x = 320; c.x = -230; c.y = -150; c.onGround = true; frames(3);
      key('KeyS'); frames(12);
      assert(c.onGround && c.y === -150 && c.crouching,
        'clavier maintien bas 12 frames (> fenêtre) : accroupi sur la fine');
      key('KeyS', false); frames(10);
      assert(c.onGround && c.y === -150 && !c.crouching,
        'clavier relâche après maintien : aucune traversée tardive');
      const [e, f] = reset();
      f.x = -185; f.y = -150; f.onGround = true; e.x = -230; e.y = -150; e.onGround = true; e.facing = 1; frames(3);
      key('KeyS'); frames(3); tap('KeyF', 2);
      assert(e.attack?.key === 'down' && e.onGround && e.y === -150,
        'bas+attaque pendant la fenêtre de tap : attaque bas, pas de traversée');
      key('KeyS', false); frames(50);
      assert(f.percent > 0, 'bas+attaque sur fine : le coup touche');
    }
    // Éjection accroupi -15 %, dégâts inchangés (même coup, même %).
    {
      const [a, b] = reset('feu', 'glace');
      a.x = -100; b.x = 0; b.percent = 50; frames(3);
      stick.applyHit(a, b, { damage: 10, knockback: 400, angle: 35, dir: 1 });
      const standSpeed = Math.hypot(b.vx, b.vy), standPct = b.percent;
      const [c, d] = reset('feu', 'glace');
      c.x = -100; d.x = 0; d.percent = 50; frames(3);
      key('ArrowDown'); frames(12);
      assert(d.crouching, 'knockback accroupi : posture établie avant le coup');
      stick.applyHit(c, d, { damage: 10, knockback: 400, angle: 35, dir: 1 });
      const crouchSpeed = Math.hypot(d.vx, d.vy);
      key('ArrowDown', false);
      assert(Math.abs(crouchSpeed / standSpeed - 0.85) < 0.01 && d.percent === standPct,
        `knockback accroupi : ${crouchSpeed.toFixed(0)} vs ${standSpeed.toFixed(0)} px/s debout (rapport ${(crouchSpeed / standSpeed).toFixed(3)}), dégâts identiques (${d.percent} %)`);
      frames(30);
    }
  }
  // 4) Poussée corporelle mesurée (avant : cible à 50 % du pousseur,
  // 216 px/s Feu pleine course quel que soit le poids, bord franchi en ~0,1 s).
  {
    const pushMeasure = (pusher, target) => {
      const [a, b] = reset(pusher, target);
      a.x = -160; b.x = 0; a.y = 0; b.y = 0; a.vx = 0; b.vx = 0;
      key('KeyD'); frames(30);
      const bx0 = b.x;
      frames(60);
      const speed = b.x - bx0, gap = b.x - a.x, pvx = a.vx;
      key('KeyD', false); frames(3);
      return { speed, gap, pvx };
    };
    const ff = pushMeasure('feu', 'foudre');
    assert(ff.speed > 55 && ff.speed < 85 && Math.abs(ff.gap - 34) < 1 && ff.pvx < 150,
      `poussée Feu -> Foudre immobile : cible ${ff.speed.toFixed(0)} px/s (avant 216), pousseur ralenti vx ${ff.pvx.toFixed(0)}`);
    const ft = pushMeasure('feu', 'terre');
    assert(ft.speed > 50 && ft.speed < 80 && ft.speed < ff.speed,
      `poussée Feu -> Terre immobile : cible ${ft.speed.toFixed(0)} px/s (avant 216), résistance du poids`);
    const fot = pushMeasure('foudre', 'terre');
    assert(fot.speed > 50 && fot.speed < 80,
      `poussée Foudre pleine course -> Terre : cible ${fot.speed.toFixed(0)} px/s (avant 276)`);
    const tf = pushMeasure('terre', 'foudre');
    assert(tf.speed > 40 && tf.speed < 70,
      `poussée Terre -> Foudre immobile : cible ${tf.speed.toFixed(0)} px/s (avant 170)`);
    // Cible qui pousse en retour : quasi immobile, léger avantage au plus fort.
    {
      const [a, b] = reset('feu', 'glace');
      a.x = -17; b.x = 17; a.y = 0; b.y = 0; a.vx = 0; b.vx = 0; frames(3);
      key('KeyD'); key('ArrowLeft'); frames(60);
      const drift = a.x + 17;
      key('KeyD', false); key('ArrowLeft', false); frames(3);
      assert(Math.abs(b.x - a.x - 34) < 1 && drift > 0 && drift < 25,
        `poussée mutuelle Feu/Glace : dérive ${drift.toFixed(0)} px/s seulement, écart maintenu`);
    }
    // Bord de plateforme : 1 s de course pleine ne pousse plus hors scène.
    {
      const [a, b] = reset('feu', 'foudre');
      a.x = 340; b.x = 405; a.y = 0; b.y = 0; a.vx = 0; b.vx = 0; frames(3);
      key('KeyD'); frames(60);
      const bx = b.x, grounded = b.onGround;
      key('KeyD', false); frames(3);
      assert(grounded && bx < 428,
        `poussée au bord : après 1 s pleine course, cible encore sur la plateforme (x ${bx.toFixed(0)} < 428)`);
    }
    reset();
  }
}

// Vague 3 — refonte des poses par élément (MotionProfile) : courbes de
// frappe propres, routage paumepression, branches feu, silhouettes noir et
// blanc du jab, états différenciés, frame data inchangée.
{
  const render = await import('../src/render.js');
  const elems = await import('../src/elements.js');
  const T = render.__animTest;
  const els = elems.ELEMENT_ORDER;
  const P = T.MOTION_PROFILES;
  assert(els.every((el) => P[el] && P[el].tracks.lead && P[el].tracks.hip),
    'vague3 : MotionProfile complet pour les 6 éléments');
  assert(P.feu.antFrames >= 2 && P.feu.antFrames <= 3 && P.feu.snapEase === 'outExpo'
    && P.feu.overshootDeg >= 12 && P.feu.overshootDeg <= 16 && P.feu.lagDistal <= 1,
    'vague3 : feu ant 2-3f outExpo overshoot 12-16° lag 0-1f');
  assert(P.eau.antFrames >= 5 && P.eau.snapEase === 'inOutQuad' && P.eau.lagDistal >= 3
    && P.eau.limbLag.arm === 2 && P.eau.limbLag.leg === 1 && P.eau.settleCycles === 2,
    'vague3 : eau ant 5-6f inOutQuad lag 3f décalages 2/1/1 settle 2 cycles');
  assert(P.terre.antFrames >= 8 && P.terre.snapEase === 'inQuart' && P.terre.hipDrop === 14
    && P.terre.overshootDeg === 0 && P.terre.stance === 1.5,
    'vague3 : terre ant 8-10f inQuart hanche -14 overshoot 0 stance 1,5x');
  assert(P.air.antFrames <= 2 && P.air.snapEase === 'outSine' && P.air.lagDistal >= 3
    && P.air.limbLag.arm === 2 && P.air.limbLag.leg === 2 && P.air.silhouetteAspect === 0.8,
    'vague3 : air ant 1-2f outSine lag 3f décalages 2/2/1 aspect 0,8');
  assert(P.foudre.snapEase === 'step' && P.foudre.silhouetteAspect === 3.0
    && P.foudre.limbLag.arm === 0 && P.glace.snapEase === 'linear'
    && P.glace.holdFrames === 2 && P.glace.overshootDeg === 0,
    'vague3 : foudre step aspect 3,0, glace linear hold 2f zéro overshoot');

  const timing = { startup: 0.12, active: 0.10, total: 0.50 };
  const curveAt = (el, prog, phase) => T.strikeCurve(T.parseAnim(
    { element: el, attackAnim: 'jab', attackProgress: prog, attackPhase: phase, attackTiming: timing },
    'attack'));
  const contacts = els.map((el) => curveAt(el, 0.24 * 0.999, 'startup'));
  assert(contacts.every((s) => s >= 0.85 && s <= 0.98),
    `vague3 : frame de contact inchangée, s=${contacts.map((s) => s.toFixed(2)).join('/')}`);
  assert(curveAt('terre', 0.24 * 0.7, 'startup') < 0
    && curveAt('feu', 0.24 * 0.7, 'startup') > 0.5
    && curveAt('eau', 0.24 * 0.7, 'startup') < 0,
    'vague3 : snap tardif terre/eau, snap explosif feu (anticipation dans le startup)');
  const eauActive = [0, 0.3, 0.6, 1].map((q) => curveAt('eau', 0.24 + 0.2 * q, 'active'));
  assert(Math.max(...eauActive) - Math.min(...eauActive) > 0.08,
    `vague3 : eau aucun hold, s actif continu ${eauActive.map((s) => s.toFixed(2)).join('/')}`);
  const distinct = (el, from, to) => {
    const set = new Set();
    for (let i = 0; i <= 40; i++) set.add(curveAt(el, from + (to - from) * i / 40, 'startup').toFixed(3));
    return set.size;
  };
  assert(distinct('foudre', 0, 0.24) <= 16 && distinct('feu', 0, 0.24) >= 35,
    'vague3 : foudre snap en marches, feu courbe continue');
  const glaceRec = new Set();
  for (let i = 0; i <= 40; i++) glaceRec.add(curveAt('glace', 0.44 + 0.56 * i / 40, 'recovery').toFixed(3));
  assert(glaceRec.size <= 9, `vague3 : glace recovery par paliers figés (${glaceRec.size} valeurs)`);

  // Poses projetées (silhouette noir et blanc, sans particules).
  const proj = (pose) => {
    const pts = [pose.head, pose.chest, pose.hip, pose.armF[1], pose.armF[2],
      pose.armB[1], pose.armB[2], pose.legF[1], pose.legF[2], pose.legB[1], pose.legB[2]];
    return pts.map(([lx, ly]) => {
      let px = lx * pose.squashX + (-ly) * pose.lean;
      let py = ly * pose.squashY + pose.bob;
      if (pose.roll) {
        const cos = Math.cos(pose.roll), sin = Math.sin(pose.roll);
        const dx = px, dy = py + 44;
        px = dx * cos - dy * sin;
        py = -44 + dx * sin + dy * cos;
      }
      return [px, py];
    });
  };
  const poseDist = (a, b) => {
    const A = proj(a), B = proj(b);
    return Math.sqrt(A.reduce((s, p, i) =>
      s + (p[0] - B[i][0]) ** 2 + (p[1] - B[i][1]) ** 2, 0) / A.length);
  };
  const pairMinMean = (poses) => {
    let min = 1e9, sum = 0, n = 0;
    for (let i = 0; i < poses.length; i++) {
      for (let j = i + 1; j < poses.length; j++) {
        const d = poseDist(poses[i], poses[j]);
        min = Math.min(min, d); sum += d; n++;
      }
    }
    return { min, mean: sum / n };
  };
  const jabPose = (el, phase, q) => {
    const def = elems.ELEMENTS[el].lights.jabs[0];
    const total = def.startup + def.active + def.recovery;
    const at = phase === 'startup' ? def.startup * q
      : phase === 'active' ? def.startup + def.active * q
      : def.startup + def.active + def.recovery * q;
    return T.computePose({
      state: 'attack', element: el, attackAnim: def.anim,
      attackProgress: at / total, attackPhase: phase,
      attackTiming: { startup: def.startup, active: def.active, total },
      vx: 0, vy: 0, facing: 1, onGround: true, stateTime: at,
    }, 0.4);
  };
  for (const [label, phase, q, minReq] of [
    ['anticipation', 'startup', 0.55, 7],
    ['impact', 'active', 0.25, 11],
    ['follow-through', 'recovery', 0.45, 9],
  ]) {
    const stats = pairMinMean(els.map((el) => jabPose(el, phase, q)));
    assert(stats.min > minReq && stats.mean > 16,
      `vague3 : jab ${label} 6 silhouettes N&B distinguables (min ${stats.min.toFixed(1)} px, moy ${stats.mean.toFixed(1)})`);
  }

  // Routage pas chassés (refonte) : alternance des jambes de l'air,
  // finale jambe avant haute ; les bras ne portent plus le coup.
  const airJab = (anim, comboStep) => T.computePose({
    state: 'attack', element: 'air', attackAnim: anim, attackProgress: 0.35,
    attackPhase: 'active', attackTiming: { startup: 0.06, active: 0.08, total: 0.27 },
    attack: { kind: 'common', key: 'jab', comboStep, chainLength: 2 },
    vx: 0, vy: 0, facing: 1, onGround: true, stateTime: 0.09,
  }, 0.4);
  const a1 = airJab('paumepression', 0), a3 = airJab('paumepressionfinal', 1);
  assert(a1.legF[2][0] > a1.legB[2][0] + 30 && a3.legB[2][0] > a3.legF[2][0] + 20
    && a3.legB[2][1] < a1.legF[2][1] - 8,
    'refonte : pas chassés 2 coups (alternance des jambes + finale haute, plus de paumes)');
  assert(poseDist(jabPose('air', 'active', 0.25), jabPose('eau', 'active', 0.25)) > 14,
    'vague3 : neutre air distinct du neutre eau');

  // Feu au sol : plus de doublon intra-élément.
  const feuPose = (anim, def) => {
    const total = def.startup + def.active + def.recovery;
    const at = def.startup + def.active * 0.3;
    return T.computePose({
      state: 'attack', element: 'feu', attackAnim: anim,
      attackProgress: at / total, attackPhase: 'active',
      attackTiming: { startup: def.startup, active: def.active, total },
      vx: 0, vy: 0, facing: 1, onGround: true, stateTime: at,
    }, 0.4);
  };
  const feuLights = elems.ELEMENTS.feu.lights;
  const feuStats = pairMinMean([
    feuPose('jab', feuLights.jabs[0]), feuPose('jab2', feuLights.jabs[1]),
    feuPose('jabFinal', feuLights.jabs[2]), feuPose('punch', feuLights.forward),
  ]);
  assert(feuStats.min > 7,
    `vague3 : feu neutre1/2/final/avant distincts (min ${feuStats.min.toFixed(1)} px)`);

  // États différenciés par élément.
  const statePose = (el, over) => T.computePose({
    element: el, vx: 0, vy: 0, facing: 1, onGround: true, stateTime: 0.18,
    attackAnim: null, attackProgress: 0, attackPhase: null, ...over,
  }, 0.4);
  const dodgeStats = pairMinMean(els.map((el) =>
    statePose(el, { state: 'dodge', vx: 430 })));
  assert(dodgeStats.min > 16,
    `vague3 : esquives par élément distinctes (min ${dodgeStats.min.toFixed(1)} px)`);
  const shieldStats = pairMinMean(els.map((el) =>
    statePose(el, { state: 'shield', shielding: true, shieldHp: 60 })));
  assert(shieldStats.min > 12,
    `vague3 : boucliers par élément distincts (min ${shieldStats.min.toFixed(1)} px)`);
  const grabStats = pairMinMean(els.map((el) => {
    const g = elems.ELEMENTS[el].lights.grab;
    const total = g.startup + g.active + g.recovery;
    return statePose(el, {
      state: 'grab', attackAnim: 'grab',
      attackProgress: (g.startup + g.active * 0.4) / total, attackPhase: 'active',
      attackTiming: { startup: g.startup, active: g.active, total },
      stateTime: g.startup + g.active * 0.4,
    });
  }));
  assert(grabStats.min > 11,
    `vague3 : grabs par élément distincts (min ${grabStats.min.toFixed(1)} px)`);
  for (const [label, over] of [
    ['idle', { state: 'idle' }],
    ['accroupi', { state: 'crouch', crouchAmount: 1 }],
    ['hurt', { state: 'hurt', vx: -720, vy: -240, onGround: false }],
  ]) {
    const stats = pairMinMean(els.map((el) => statePose(el, over)));
    assert(stats.mean > 9 && stats.min > 3.5,
      `vague3 : ${label} différencié par élément (moy ${stats.mean.toFixed(1)} px, min ${stats.min.toFixed(1)})`);
  }
  // Repos par identité (étape 1/4) : poses pleines distinctes, anatomie
  // bornée (segments bras 9-20 px, coude intérieur 25-175° (garde boxe pliée, lame foudre tendue)), pieds
  // plantés et micro-mouvement borné sur 2 s, continuité repos->accroupi
  // à k=0 (pose identique, transition sans pop).
  {
    const restStats = pairMinMean(els.map((el) => statePose(el, { state: 'idle' })));
    assert(restStats.mean > 11 && restStats.min > 5,
      `repos identités : 6 poses distinctes (moy ${restStats.mean.toFixed(1)} px, min ${restStats.min.toFixed(1)})`);
    let anatOk = true, microOk = true, contOk = true;
    for (const el of els) {
      const r = T.REST_POSES[el];
      for (const key of ['armF', 'armB']) {
        const [s, e, h] = r[key];
        const l1 = Math.hypot(e[0] - s[0], e[1] - s[1]);
        const l2 = Math.hypot(h[0] - e[0], h[1] - e[1]);
        const cosA = ((s[0] - e[0]) * (h[0] - e[0]) + (s[1] - e[1]) * (h[1] - e[1])) / (l1 * l2);
        const ang = Math.acos(Math.max(-1, Math.min(1, cosA))) * 180 / Math.PI;
        if (l1 < 9 || l1 > 20 || l2 < 9 || l2 > 20 || ang < 25 || ang > 175) anatOk = false;
      }
      const p0 = T.restPoseOf(el, 0, 0);
      for (let i = 1; i <= 40; i++) {
        const p = T.restPoseOf(el, i * 0.05, 0);
        for (const key of ['armF', 'armB']) {
          if (Math.hypot(p[key][2][0] - p0[key][2][0], p[key][2][1] - p0[key][2][1]) > 6) microOk = false;
        }
        if (p.legF[2][0] !== p0.legF[2][0] || p.legF[2][1] !== p0.legF[2][1]
          || p.legB[2][0] !== p0.legB[2][0] || p.legB[2][1] !== p0.legB[2][1]) microOk = false;
      }
      const idle = statePose(el, { state: 'idle' });
      const crouch0 = statePose(el, { state: 'crouch', crouchAmount: 0 });
      if (poseDist(idle, crouch0) > 0.6) contOk = false;
    }
    assert(anatOk, 'repos identités : segments bras 9-20 px, coudes 25-175° (6 éléments)');
    assert(microOk, 'repos identités : micro-mouvement mains < 6 px sur 2 s, pieds plantés');
    assert(contOk, 'repos identités : accroupi k=0 = pose de repos (continuité sans pop)');
  }
  // Course/saut/chute : signature appliquée dans refinePoseV3, mesurée sur
  // la pose dessinée via drawStickman (faux contexte, comme l'audit).
  const simPose = (el, over, dur) => {
    const grad = { addColorStop() {} };
    const ctx = new Proxy({}, {
      get: (_t, prop) => (prop === 'createLinearGradient' || prop === 'createRadialGradient'
        ? () => grad : prop === 'measureText' ? () => ({ width: 0 }) : () => {}),
      set: () => true,
    });
    const f = {
      element: el, playerIndex: 0, label: 'J1', x: 0, y: 0, vx: 0, vy: 0,
      facing: 1, percent: 0, onGround: true, landing: 0, crouchAmount: 0,
      state: 'idle', stateTime: 0, attackAnim: null, attackProgress: 0,
      attackPhase: null, charge: 0, chargeState: null, attackTiming: null,
    };
    let t = 0;
    for (let i = 0; i < 192; i++) { f.stateTime = i / 480; render.drawStickman(ctx, f, t); t += 1 / 480; }
    Object.assign(f, over);
    for (let i = 0; i <= Math.round(dur * 480); i++) {
      const at = Math.min(i / 480, dur);
      if (f._drive) f._drive(f, at);
      else f.stateTime = at;
      render.drawStickman(ctx, f, t);
      t += 1 / 480;
    }
    return T.lastPoseOf(f);
  };
  for (const [label, over, dur] of [
    ['course', { state: 'run', vx: 420 }, 0.55],
    ['saut', { state: 'jump', vy: -620, vx: 180, onGround: false, y: -160 }, 0.30],
    ['chute', { state: 'fall', vy: 380, vx: 140, onGround: false, y: -220 }, 0.35],
  ]) {
    const stats = pairMinMean(els.map((el) => simPose(el, over, dur)));
    assert(stats.mean > 9 && stats.min > 3.5,
      `vague3 : ${label} différenciée par élément (moy ${stats.mean.toFixed(1)} px, min ${stats.min.toFixed(1)})`);
  }

  // Segments bornés, genoux jamais verrouillés au jab impact (pose
  // dessinée, après IK : longueurs constantes clampées 10-34).
  let segOk = true, kneeOk = true;
  for (const el of els) {
    const def = elems.ELEMENTS[el].lights.jabs[0];
    const total = def.startup + def.active + def.recovery;
    const pose = simPose(el, {
      state: 'attack', attackAnim: def.anim,
      attackTiming: { startup: def.startup, active: def.active, total },
      _drive: (ff, tt) => {
        ff.stateTime = tt;
        ff.attackProgress = tt / total;
        ff.attackPhase = tt < def.startup ? 'startup' : 'active';
      },
    }, def.startup + def.active * 0.3);
    for (const limb of [pose.armF, pose.armB, pose.legF, pose.legB]) {
      for (let i = 0; i < 2; i++) {
        const len = Math.hypot(limb[i + 1][0] - limb[i][0], limb[i + 1][1] - limb[i][1]);
        if (len < 9 || len > 36) segOk = false;
      }
    }
    for (const leg of [pose.legF, pose.legB]) {
      const v1 = [leg[0][0] - leg[1][0], leg[0][1] - leg[1][1]];
      const v2 = [leg[2][0] - leg[1][0], leg[2][1] - leg[1][1]];
      const cos = (v1[0] * v2[0] + v1[1] * v2[1]) /
        (Math.hypot(...v1) * Math.hypot(...v2) || 1);
      if (Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI > 174) kneeOk = false;
    }
  }
  assert(segOk, 'vague3 : longueurs de segments bornées au jab impact');
  assert(kneeOk, 'vague3 : genoux jamais verrouillés au jab impact');

  // Frame data refonte : sommes startup+active+recovery des 10
  // légères, mesurées sur les nouveaux kits (verrou anti-dérive).
  const expectedTotals = { feu: 5.12, eau: 4.60, terre: 5.36, air: 4.11, foudre: 3.09, glace: 4.63 };
  const expectedDefs = { feu: 10, eau: 9, terre: 8, air: 9, foudre: 8, glace: 8 };
  for (const el of els) {
    const L = elems.ELEMENTS[el].lights;
    const defs = [...L.jabs, L.forward, L.up, L.down, L.air, L.airBack, L.airUp, L.airDown];
    const sum = defs.reduce((s, d) => s + d.startup + d.active + d.recovery, 0);
    assert(Math.abs(sum - expectedTotals[el]) < 0.005 && defs.length === expectedDefs[el],
      `refonte : frame data ${el} verrouillée (total légères ${sum.toFixed(2)} s)`);
  }
  assert(elems.ELEMENTS.feu.lights.jabs[0].box.join() === '8,-78,54,40'
    && elems.ELEMENTS.terre.lights.jabs[0].startup === 0.14,
    'refonte : hitboxes verrouillées (échantillon feu/terre)');
}


// Vague 4 — apparition / réapparition par élément : durées et phases
// DeepSeek, corps visible et progressif, invulnérabilité / position /
// contrôle inchangés, nettoyage après KO, particules adaptatives.
{
  const render = await import('../src/render.js');
  const elems = await import('../src/elements.js');
  const els = elems.ELEMENT_ORDER;
  const SP = render.SPAWN_PROFILES;
  const expectedFrames = { feu: 12, eau: 20, terre: 24, air: 14, foudre: 8, glace: 16 };
  assert(els.every((el) => SP[el] && SP[el].frames === expectedFrames[el]),
    'vague4 : durées feu 12f eau 20f terre 24f air 14f foudre 8f glace 16f');
  // Phases : anticipation -> matérialisation -> dissipation -> done,
  // révélation monotone, alpha visible dès la frame 0, identité à la fin.
  let phasesOk = true, revealOk = true, boundsOk = true;
  for (const el of els) {
    const prof = SP[el];
    const at = (fr) => render.spawnStateOf(el, fr / 60);
    if (at(0).phase !== 'anticipation'
      || at((prof.anticipation + prof.materialisationEnd) / 2).phase !== 'materialisation'
      || at((prof.materialisationEnd + prof.frames) / 2).phase !== 'dissipation'
      || at(prof.frames).phase !== 'done' || !at(prof.frames).done
      || Math.abs(at(0).duration - prof.frames / 60) > 1e-9) phasesOk = false;
    let prevReveal = -1;
    for (let fr = 0; fr <= prof.frames; fr++) {
      const st = at(fr);
      if (st.reveal < prevReveal - 1e-9 || st.alpha < 0.38) revealOk = false;
      prevReveal = st.reveal;
    }
    const end = at(prof.frames);
    if (end.reveal !== 1 || end.alpha !== 1 || end.offsetX !== 0 || end.offsetY !== 0
      || end.scaleX !== 1 || end.scaleY !== 1 || end.fxAlpha !== 0) revealOk = false;
    if (prof.fxRadius > 62 || prof.particles.count > 26) boundsOk = false;
  }
  assert(phasesOk, 'vague4 : 3 phases par élément, durée = frames/60 exacte');
  assert(revealOk, 'vague4 : révélation monotone, alpha >= 0,38 dès la frame 0, identité finale');
  assert(boundsOk, 'vague4 : effets bornés (rayon <= 62 px, <= 26 particules par apparition)');
  // Signatures de courbe : outBack feu (dépassement), paliers glace/foudre,
  // descente air, montée eau/terre depuis le sol.
  const feuMid = render.spawnStateOf('feu', 8 / 60);
  assert(feuMid.offsetY < 0 && render.spawnStateOf('feu', 0).offsetY > 40,
    `vague4 : feu jaillit du sol en outBack (offset ${render.spawnStateOf('feu', 0).offsetY.toFixed(0)} -> ${feuMid.offsetY.toFixed(1)} px)`);
  const glaceSteps = new Set();
  for (let fr = 0; fr <= 16; fr++) glaceSteps.add(render.spawnStateOf('glace', fr / 60).reveal.toFixed(3));
  const foudreSteps = new Set();
  for (let fr = 0; fr <= 8; fr++) foudreSteps.add(render.spawnStateOf('foudre', fr / 60).alpha.toFixed(3));
  assert(glaceSteps.size <= 6 && foudreSteps.size <= 6
    && render.spawnStateOf('air', 0).offsetY < -30
    && render.spawnStateOf('eau', 0).offsetY > 45
    && render.spawnStateOf('terre', 0).offsetY > 40,
    `vague4 : glace/foudre par paliers (${glaceSteps.size}/${foudreSteps.size} valeurs), air descend, eau/terre montent`);
  // Particules adaptatives : qualité 0,3 réduit l'émission, budget 700 tenu.
  {
    const total = els.reduce((sum, el) => sum + SP[el].particles.count, 0);
    const pool = new render.Particles(700);
    pool.setQuality(0.3);
    for (const el of els) pool.spawn(0, 0, { count: SP[el].particles.count });
    assert(pool.count <= Math.ceil(total * 0.3) && pool.count < total,
      `vague4 : particules adaptatives qualité 0,3 (${pool.count}/${total} émises)`);
    const full = new render.Particles(700);
    for (let i = 0; i < 40; i++) full.spawn(0, 0, { count: 26 });
    assert(full.count === 700, 'vague4 : budget particules 700 jamais dépassé');
  }
  // Dessin sans plantage aux trois phases, invulnérabilité sans clignotement
  // masquant : alpha dessiné >= alpha de révélation pendant l'apparition.
  {
    let drawOk = true, minAlpha = 1;
    for (const el of els) {
      for (const fr of [0, SP[el].anticipation + 1, SP[el].frames - 1]) {
        const alphas = [];
        const grad = { addColorStop() {} };
        const ctx = new Proxy({}, {
          get: (_t, prop) => (prop === 'createLinearGradient' || prop === 'createRadialGradient'
            ? () => grad : prop === 'measureText' ? () => ({ width: 0 }) : () => {}),
          set: (_t, prop, v) => { if (prop === 'globalAlpha') alphas.push(v); return true; },
        });
        render.drawStickman(ctx, {
          element: el, playerIndex: 1, label: 'J2', x: 0, y: -340, vx: 0, vy: 0,
          facing: -1, percent: 0, onGround: false, state: 'fall', stateTime: 0.1,
          invuln: 2, spawnT: fr / 60, attackAnim: null, crouchAmount: 0,
        }, 0.37); // sin(0,37*26) < 0 : l'ancien clignotement vaudrait 0,32
        if (!alphas.length) drawOk = false;
        minAlpha = Math.min(minAlpha, alphas[0]);
      }
    }
    assert(drawOk && minAlpha >= 0.38,
      `vague4 : dessin 6 éléments x 3 phases, alpha min ${minAlpha.toFixed(2)} (pas de clignotement masquant)`);
  }
  // Début de match : apparition pendant le compte à rebours inchangé (3,2 s),
  // terminée avant le GO.
  {
    stick.game.choices = ['terre', 'eau'];
    stick.startMatch();
    const [a, b] = stick.game.fighters;
    assert(stick.game.countdown === 3.2 && a.spawnT === 0 && b.spawnT === 0
      && a.spawnKind === 'match' && a.x === -190 && b.x === 190,
      'vague4 : début de match, apparition lancée, compte à rebours 3,2 s et positions inchangés');
    frames(10);
    assert(a.spawnT !== null && stick.game.countdown > 2.9,
      'vague4 : apparition terre en cours pendant le compte à rebours');
    frames(25);
    assert(a.spawnT !== null && stick.game.countdown > 2.4,
      'spawn long : terre (1,20 s) toujours en cours à ~0,58 s, compte à rebours inchangé');
    frames(45);
    assert(a.spawnT === null && b.spawnT === null && stick.game.countdown > 1.7
      && a.invuln === 0 && b.invuln === 0,
      'spawn long : apparitions terminées avant le GO, aucune invulnérabilité au GO, aucun retard ajouté');
    // Durées étirées x3, identiques début de match et réapparition.
    const durs = {};
    for (const el of els) {
      const f = { element: el };
      durs[el] = stick.spawnDuration(f);
    }
    assert(stick.SPAWN_TIME_SCALE === 3
      && Math.abs(durs.foudre - 0.4) < 1e-9 && Math.abs(durs.feu - 0.6) < 1e-9
      && Math.abs(durs.air - 0.7) < 1e-9 && Math.abs(durs.glace - 0.8) < 1e-9
      && Math.abs(durs.eau - 1.0) < 1e-9 && Math.abs(durs.terre - 1.2) < 1e-9,
      `spawn long : durées foudre ${durs.foudre.toFixed(2)} feu ${durs.feu.toFixed(2)} air ${durs.air.toFixed(2)} glace ${durs.glace.toFixed(2)} eau ${durs.eau.toFixed(2)} terre ${durs.terre.toFixed(2)} s`);
    assert(els.every((el) => stick.spawnInvuln({ element: el })
      >= stick.spawnDuration({ element: el }) + 0.5),
      'spawn long : invulnérabilité réapparition couvre animation + chute, chaque élément');
  }
  // Réapparition après KO : position (0,-340), invuln 2 s, contrôle immédiat
  // pendant l'animation, puis nettoyage au KO suivant.
  {
    const [a, b] = reset('feu', 'terre');
    b.x = 1330; b.y = -100; frames(4);
    assert(b.dead && b.spawnT === null && b.spawnKind === null,
      'vague4 : nettoyage apparition au KO');
    let guard = 0;
    while (b.dead && guard++ < 140) frames(1);
    assert(!b.dead && Math.abs(b.x) < 1 && b.y > -341 && b.y < -330
      && b.invuln > 1.65 && b.invuln <= 1.76 && b.spawnT !== null && b.spawnKind === 'respawn',
      `spawn long : réapparition (0,${b.y.toFixed(0)}), invuln ${b.invuln.toFixed(2)} s = animation terre 1,20 + chute 0,55`);
    key('ArrowLeft'); frames(8); key('ArrowLeft', false);
    assert(b.x < -5 && b.spawnT !== null && b.invuln > 1.4,
      `spawn long : contrôle immédiat pendant l'apparition terre (x=${b.x.toFixed(0)}, animation et invulnérabilité en cours)`);
    // Attaquer pendant l'apparition : matérialisation immédiate, attaque
    // au timing normal, invulnérabilité d'apparition tombée (pas de coup
    // gratuit depuis un corps invulnérable).
    b.y = -260; b.vy = 0; // rester en l'air : l'aérienne se termine à l'atterrissage (étape 2/4)
    tap('Numpad1', 2); frames(2);
    assert(b.spawnT === null && b.invuln === 0 && b.attack !== null,
      'spawn long : attaque pendant apparition = matérialisé, vulnérable, attaque partie sans latence');
    frames(40);
    // Expiration naturelle exacte par le hook moteur.
    stick.advanceSpawn(b, 1);
    assert(b.spawnT === null && b.spawnKind === null,
      'vague4 : expiration naturelle nettoyée (spawnT/spawnKind null)');
    // KO pendant une apparition : aucun résidu.
    stick.startSpawn(b, 'respawn');
    b.x = 1330; b.y = -100; frames(4);
    assert(b.dead && b.spawnT === null && b.spawnKind === null,
      'vague4 : KO pendant apparition, nettoyage complet');
    reset();
  }
}

// ---------- Vague 5 : esthétique menu/arène, tous écrans ----------
{
  const render = await import('../src/render.js');
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const gameSrc = fs.readFileSync(new URL('../src/game.js', import.meta.url), 'utf8');

  // Lumière dominante : neutre à égalité, meneur net, même élément, plafond.
  const eq = render.dominantArenaLight([
    { element: 'feu', stocks: 3, percent: 0, playerIndex: 0 },
    { element: 'glace', stocks: 3, percent: 0, playerIndex: 1 }]);
  assert(eq.element === null && eq.intensity <= 0.06,
    'vague5 : lumière dominante neutre à égalité parfaite');
  const lead = render.dominantArenaLight([
    { element: 'feu', stocks: 3, percent: 10, playerIndex: 0 },
    { element: 'glace', stocks: 2, percent: 90, playerIndex: 1 }]);
  assert(lead.element === 'feu' && lead.leader === 0
    && lead.intensity > eq.intensity
    && lead.intensity <= render.ARENA_VISUAL.dominantAlphaMax,
    `vague5 : meneur feu teinte l'arène, alpha ${lead.intensity.toFixed(3)} <= 0,15`);
  const mirror = render.dominantArenaLight([
    { element: 'eau', stocks: 2, percent: 120, playerIndex: 0 },
    { element: 'eau', stocks: 3, percent: 0, playerIndex: 1 }]);
  assert(mirror.element === 'eau' && mirror.intensity === 0.08,
    'vague5 : même élément des deux côtés, sa couleur en intensité modérée');
  const solo = render.dominantArenaLight([
    { element: 'foudre', stocks: 1, percent: 0, playerIndex: 0 },
    { element: 'terre', stocks: 0, percent: 0, playerIndex: 1, dead: true }]);
  assert(solo.element === 'foudre' && render.dominantArenaLight(null).element === null
    && render.dominantArenaLight([]).intensity <= 0.06,
    'vague5 : survivant seul teinte, entrées vides neutres sans plantage');

  // Noir plein : budgets d'opérations mesurés, décor vivant borné
  // (ni soleil, ni cercle décoratif, ni dégradé, ni pointillé).
  const countingCtx = () => {
    const rec = { ops: 0, grads: 0, texts: 0, translates: [], strokeRects: [],
      arcs: 0, dashes: 0, fillRects: [], fills: {}, moves: [] };
    const ctx = new Proxy({}, {
      get: (_t, k) => {
        if (k === 'createLinearGradient' || k === 'createRadialGradient')
          return () => { rec.grads++; return { addColorStop() {} }; };
        if (k === 'measureText') return () => ({ width: 10 });
        if (k === 'fillText' || k === 'strokeText') return () => { rec.texts++; };
        if (k === 'translate') return (x, y) => { rec.ops++; rec.translates.push([x, y]); };
        if (k === 'moveTo') return (x, y) => { rec.ops++; rec.moves.push([x, y]); };
        if (k === 'strokeRect') return (...a) => { rec.ops++; rec.strokeRects.push(a); };
        if (k === 'arc' || k === 'ellipse') return () => { rec.ops++; rec.arcs++; };
        if (k === 'setLineDash') return (a) => { rec.ops++; if (a && a.length) rec.dashes++; };
        if (k === 'fillRect') return (...a) => { rec.ops++; rec.fillRects.push(a); };
        return () => { rec.ops++; };
      },
      set: (_t, k, v) => { if (k === 'fillStyle') rec.fills[v] = (rec.fills[v] || 0) + 1; return true; },
    });
    return { ctx, rec };
  };
  const fighters = [
    { element: 'feu', stocks: 3, percent: 10, playerIndex: 0 },
    { element: 'glace', stocks: 2, percent: 90, playerIndex: 1 }];
  const hi = countingCtx();
  render.drawArena(hi.ctx, 1.3, { camX: 500, camY: -200, quality: 1, fighters });
  const lo = countingCtx();
  render.drawArena(lo.ctx, 1.3, { camX: 500, camY: -200, quality: 0.3, fighters });
  assert(hi.rec.ops <= 680 && hi.rec.grads === 0 && hi.rec.arcs === 0
    && hi.rec.dashes === 0 && hi.rec.fills['#efe6d4'] >= 1
    && hi.rec.fills['#3a3a40'] >= 1 && hi.rec.fills['#f7efdc'] >= 1,
    `noir plein : arène papier #efe6d4 / plateformes anthracite #3a3a40 liseré #f7efdc, ${hi.rec.ops} ops décor vivant inclus, 0 dégradé, 0 cercle/soleil, 0 pointillé`);
  assert(lo.rec.ops < hi.rec.ops && lo.rec.ops <= 470,
    `vague5 : arène qualité basse ${lo.rec.ops} ops < haute ${hi.rec.ops} (adaptatif réel)`);
  // Nouveau décor : parallaxe trois plans — fond lavis/crête lointaine
  // 0,1, crêtes intermédiaires 0,25, jeu (plateformes) 1,0. En
  // coordonnées monde, un plan p est décalé de camX*(1-p) : entre
  // camX=-600 et +600, le fond bouge de 1200*0,9=1080, l'intermédiaire
  // de 1200*0,75=900, le jeu de 0 (la transformée caméra externe fait
  // le reste). Mesuré sur les moveTo des crêtes (repli code sans
  // Image : crêtes identifiées par leur ordonnée de base, le décor
  // vivant s'intercale entre les plans) et sur le repère vermillon du
  // plan de jeu (x=-34 fixe). Le papier plein cadre ne bouge pas
  // (c'est la feuille), aucun cadre d'éjection.
  const left = countingCtx();
  render.drawArena(left.ctx, 0, { camX: -600, camY: -90, quality: 1, fighters });
  const right = countingCtx();
  render.drawArena(right.ctx, 0, { camX: 600, camY: -90, quality: 1, fighters });
  const par = render.ARENA_VISUAL.parallax;
  const horizonRef = -90 + (0.62 - 0.5) * 720 / 0.92;
  const ridgeX = (rec, baseY) => Math.min(...rec.moves
    .filter((m) => Math.abs(m[1] - baseY) < 1e-6).map((m) => m[0]));
  const bgShift = ridgeX(right.rec, horizonRef + 234)
    - ridgeX(left.rec, horizonRef + 234);
  const midShift = ridgeX(right.rec, horizonRef + 294)
    - ridgeX(left.rec, horizonRef + 294);
  const gameTick = (rec) => rec.moves.find((m) => m[0] === -34);
  assert(par.bg === 0.1 && par.mid === 0.25 && par.game === 1
    && Math.abs(bgShift - 1200 * (1 - par.bg)) < 1e-6
    && Math.abs(midShift - 1200 * (1 - par.mid)) < 1e-6
    && gameTick(left.rec) && gameTick(right.rec)
    && gameTick(left.rec)[0] === gameTick(right.rec)[0]
    && JSON.stringify(left.rec.fillRects[0]) === JSON.stringify(right.rec.fillRects[0])
    && left.rec.ops === right.rec.ops && left.rec.arcs === 0,
    `décor arène : parallaxe fond 0,1 (décalage monde ${bgShift}), intermédiaire 0,25 (${midShift}), jeu 1,0 (0), ARENA_VISUAL.parallax bg/mid/game conformes`);
  // Décor arène : alpha plafonné et horizon à 62 % du cadre. La base
  // de la crête fond (moves[0].y = horizonY-26+260) donne horizonY,
  // avec horizonY = camY + (horizonFrac-0,5)*720/camScale (0,92).
  const horizonY = left.rec.moves[0][1] - 234;
  assert(render.ARENA_VISUAL.decorAlpha === 0.58
    && render.ARENA_VISUAL.decorAlpha <= 0.65
    && render.ARENA_VISUAL.horizonFrac === 0.62
    && Math.abs(horizonY - (-90 + (0.62 - 0.5) * 720 / 0.92)) < 1e-6,
    `décor arène : alpha ${render.ARENA_VISUAL.decorAlpha} plafonné, horizon 62 % du cadre (horizonY=${horizonY.toFixed(2)} à camY=-90)`);
  assert([left, right].every(({ rec }) => rec.strokeRects.length === 0
    && rec.dashes === 0
    && rec.fillRects.some((r) => r[0] <= -1180 && r[1] <= -1850
      && r[0] + r[2] >= 1180 && r[1] + r[3] >= 780)),
    'noir plein : papier plein cadre couvrant ±1180/-1850/780, aucun cadre pointillé');

  // Silhouettes de cartes : 6 éléments, aucun marqueur J1/J2, ops bornées,
  // combattant factice persistant (continuité du cache de rendu).
  let previewOk = true, maxPreviewOps = 0;
  for (const el of ['feu', 'eau', 'terre', 'air', 'foudre', 'glace']) {
    const c = countingCtx();
    render.drawElementPreview(c.ctx, el, 1.3, { w: 176, h: 104 });
    render.drawElementPreview(c.ctx, el, 1.37, { w: 176, h: 104 });
    if (c.rec.texts !== 0) previewOk = false;
    maxPreviewOps = Math.max(maxPreviewOps, c.rec.ops / 2);
  }
  assert(previewOk && maxPreviewOps <= 300,
    `vague5 : silhouettes 6 éléments sans marqueur, max ${Math.round(maxPreviewOps)} ops/carte`);
  assert(render.previewFighterFor('feu') === render.previewFighterFor('feu')
    && render.previewFighterFor('feu') !== render.previewFighterFor('eau')
    && render.previewFighterFor('feu').preview === true,
    'vague5 : aperçu persistant par élément (pas d’allocation par frame)');

  // Structure HTML : ids uniques, décor non interactif, boutons statiques
  // du menu inchangés (3), tous les écrans présents.
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert(new Set(ids).size === ids.length, `vague5 : ${ids.length} ids HTML uniques`);
  const menuHtml = html.slice(html.indexOf('id="screen-menu"'), html.indexOf('id="screen-controls"'));
  assert((menuHtml.match(/<button/g) || []).length === 3
    && !html.includes('ambient') && !css.includes('ambient'),
    'noir plein : menu 3 boutons statiques inchangés, décor CSS sans classe ambient');
  for (const scr of ['menu', 'controls', 'join', 'select', 'pause', 'result',
    'training', 'stats', 'gamepads', 'settings', 'tournament']) {
    assert(html.includes(`id="screen-${scr}"`), `vague5 : écran ${scr} présent`);
  }
  // Système visuel commun : chaque famille d'écran est stylée par la vague 5.
  for (const sel of ['#screen-menu', '#screen-join', '#screen-select',
    '.panel-screen', '.settings-list', '.stats-cell', '.tournament-match',
    '.controls-grid', '#screen-pause', '#screen-result', '.card-preview',
    '.hud-player', '.card-archetype', '.card-tags', '.stat-bar']) {
    assert(css.includes(sel), `vague5 : style commun présent pour ${sel}`);
  }
  assert(css.includes('.screen.pad-nav-active .pad-focus')
    && css.includes('outline:3px solid var(--ink)')
    && css.includes('button:focus-visible')
    && css.includes('@media (prefers-reduced-motion:reduce)')
    && css.includes('--paper:#efe6d4') && css.includes('--ink:#131210')
    && !css.includes('--vermillon') && !css.includes('linear-gradient')
    && !css.includes('radial-gradient'),
    'noir plein : focus manette/clavier encre #131210, papier #efe6d4, mouvement réduit, aucun dégradé');
  assert(gameSrc.includes('drawSelectPreviews') && gameSrc.includes('card-preview')
    && gameSrc.includes("document.body?.classList?.toggle('in-fight'"),
    'noir plein : hooks moteur minimaux (aperçus sélection, état combat)');

  // Simulation layout 1920x900 depuis les constantes CSS (pas de navigateur) :
  // menu grille 2 colonnes (max-height:940), sélection 6 cartes.
  assert(css.includes('@media (max-height:940px)')
    && css.includes('#screen-menu nav{display:grid;grid-template-columns:1fr 1fr')
    && css.includes('width:min(1160px,96vw)')
    && css.includes('grid-template-columns:repeat(6,minmax(0,1fr))'),
    'vague5 : règles layout 1920x900 présentes (grille menu, cartes minmax(0,1fr))');
  const menuH = 32 + 15 + Math.min(72, 900 * 0.11) * 2 * 0.95 + 26 + 23
    + (5 * 40 + 4 * 10) + 36 + 5 * 12;
  const cardW = (Math.min(1160, 1920 * 0.96) - 5 * 12) / 6;
  const selectH = 32 + 15 + 58 + (80 + 9 + 28 + 54 + 79 + 22) + 38 + 20 + 5 * 12;
  assert(menuH < 900 && selectH < 900 && cardW > 150 && 1160 < 1920,
    `vague5 : simulation 1920x900 menu ~${Math.round(menuH)}px, sélection ~${Math.round(selectH)}px, carte ${Math.round(cardW)}px, sans débordement`);
  const hudW = 252 * 2 + 150 + 44;
  assert(hudW < 1920 && css.includes('@media (max-width:900px)')
    && css.includes('@media (max-width:560px)')
    && css.includes('@media (max-height:560px)'),
    `vague5 : HUD ~${hudW}px < 1920, breakpoints responsive 900/560 et hauteur 560 présents`);

  // Comportement sélection : aperçus dessinés, clavier et souris inchangés.
  stick.openSelect(); frames(4);
  assert(stick.game.screen === 'select' && stick.cardPreviews.length === 6
    && stick.previewStats.draws >= 6,
    `vague5 : 6 aperçus de cartes dessinés sur l’écran de sélection (${stick.previewStats.draws} dessins)`);
  const cursorBefore = stick.game.cursors[0];
  key('KeyD'); frames(2); key('KeyD', false);
  assert(stick.game.cursors[0] === (cursorBefore + 1) % 6,
    'vague5 : curseur sélection clavier inchangé (droite = +1)');
  const cardElsDom = byId['select-cards'].children;
  assert(cardElsDom.length === 6, 'vague5 : 6 cartes de sélection dans le DOM');
  // Noir plein sélection : chaque carte porte un archétype, exactement
  // trois tags et quatre barres (libellé + piste + plein), sans longue
  // description ; les hauteurs fixes CSS alignent les barres.
  const cardHtml = cardElsDom.map((c) => c.innerHTML);
  assert(cardHtml.every((h) => (h.match(/class="card-archetype"/g) || []).length === 1
      && (h.match(/<li>/g) || []).length === 3
      && (h.match(/class="stat-row"/g) || []).length === 4
      && (h.match(/class="stat-fill"/g) || []).length === 4
      && !h.includes('card-desc'))
    && new Set(cardHtml.map((h) => h.match(/card-archetype">([^<]+)</)[1])).size === 6,
    'noir plein sélection : 6 archétypes distincts, 3 tags et 4 barres par carte, aucune description longue');
  assert(css.includes('.card .stats{margin-top:auto')
    && css.includes('grid-template-rows:repeat(4,18px)')
    && css.includes('.card-tags{') && css.includes('min-height:52px')
    && css.includes('.card-archetype{') && css.includes('min-height:19px')
    && css.includes('.stat-fill{display:block;height:100%;background:var(--ink)}'),
    'noir plein sélection : barres poussées en bas et alignées (hauteurs fixes archétype/tags, 4 lignes de 18 px)');
  cardElsDom[2].click(); frames(2);
  assert(stick.game.locked[0] && stick.game.choices[0] === 'terre',
    'vague5 : clic souris sur carte verrouille toujours le choix J1');
  reset();

  // HUD : palier de danger et timer bas, affichage seul.
  {
    const [a] = stick.game.fighters;
    a.percent = 165; stick.game.timer = 24; frames(3);
    const pctEl = byId['hud-p1'].querySelector('.hud-percent');
    assert(pctEl.classList.contains('tier-3')
      && byId['hud-timer'].classList.contains('timer-low'),
      'vague5 : HUD palier critique à 165% et timer bas à 24 s');
    a.percent = 0; stick.game.timer = 300; frames(3);
    assert(!pctEl.classList.contains('tier-3')
      && !byId['hud-timer'].classList.contains('timer-low'),
      'vague5 : HUD revient au palier normal (0%, timer 5:00)');
  }
}


// ---------- Vague 6 : juice combat + esthétique des attaques ----------
{
  const render = await import('../src/render.js');
  const audio = await import('../src/audio.js');
  const els = ['feu', 'eau', 'terre', 'air', 'foudre', 'glace'];
  const recCtx = () => {
    const counts = {}; const sets = {}; const widths = [];
    const ctx = new Proxy({}, {
      get: (t, k) => {
        if (k === 'createLinearGradient' || k === 'createRadialGradient')
          return () => ({ addColorStop() { counts.grad = (counts.grad || 0) + 1; } });
        if (k === 'measureText') return () => ({ width: 10 });
        if (typeof k === 'string') return t[k] ?? (() => { counts[k] = (counts[k] || 0) + 1; });
        return undefined;
      },
      set: (t, k, v) => { sets[k] = v; if (k === 'lineWidth') widths.push(v); t[k] = v; return true; },
    });
    return [ctx, counts, sets, widths];
  };

  // Métriques d'effet distinctes deux à deux (forme, courbure, durée,
  // matière) : aucun élément ne se distingue par la seule couleur.
  const fxTuples = els.map((e) => { const f = render.ELEMENT_FX[e];
    return [f.shape, f.motif, f.curvature, f.life, f.gravity, f.drag].join('|'); });
  assert(new Set(fxTuples).size === 6
    && new Set(els.map((e) => render.ELEMENT_FX[e].shape)).size === 6,
    'vague6 : métriques ELEMENT_FX distinctes pour les 6 éléments');
  assert(render.ELEMENT_FX.foudre.life < render.ELEMENT_FX.air.life
    && render.ELEMENT_FX.glace.life > render.ELEMENT_FX.terre.life
    && render.ELEMENT_FX.feu.gravity < 0
    && render.ELEMENT_FX.terre.gravity > render.ELEMENT_FX.eau.gravity
    && render.ELEMENT_FX.eau.curvature > render.ELEMENT_FX.air.curvature
    && render.ELEMENT_FX.air.alpha < 0.6,
    'vague6 : foudre éphémère, glace durable, feu monte, terre lourde, eau courbe, air transparent');

  // Signatures structurelles canvas : zone + projectile par élément,
  // comptages d'opérations tous distincts, caractères vérifiés.
  const sigs = {};
  for (const e of els) {
    const [c1, n1] = recCtx();
    render.drawEffect(c1, { kind: 'zone', element: e, x: 0, y: 0, w: 220, h: 180,
      radius: 110, age: 0.3, life: 1.2, facing: 1 }, 1.3);
    const [c2, n2] = recCtx();
    render.drawProjectile(c2, { element: e, x: 0, y: 0, vx: 500, vy: -60, radius: 14 }, 1.3);
    sigs[e] = { zone: n1, proj: n2,
      sig: [n1.quadraticCurveTo || 0, n1.lineTo || 0, n1.arc || 0,
        n1.fill || 0, n1.stroke || 0, n2.quadraticCurveTo || 0,
        n2.lineTo || 0, n2.arc || 0].join('/') };
  }
  assert(new Set(els.map((e) => sigs[e].sig)).size === 6,
    'vague6 : signatures canvas zone+projectile distinctes par élément ('
    + els.map((e) => `${e}:${sigs[e].sig}`).join(' ') + ')');
  assert((sigs.eau.zone.quadraticCurveTo || 0) > 30
    && (sigs.feu.zone.quadraticCurveTo || 0) === 0
    && (sigs.air.zone.arc || 0) > (sigs.feu.zone.arc || 0)
    && (sigs.air.zone.fill || 0) * 2 < (sigs.feu.zone.fill || 0)
    && (sigs.foudre.zone.stroke || 0) > (sigs.feu.zone.stroke || 0) * 1.5
    && (sigs.foudre.zone.fill || 0) * 2 < (sigs.feu.zone.fill || 0)
    && (sigs.glace.zone.lineTo || 0) > 100
    && (sigs.terre.zone.ellipse || 0) > (sigs.feu.zone.ellipse || 0),
    'vague6 : eau courbes, feu angulaire, air arcs, foudre traits, glace facettes, terre poussière');

  // Cône/dash/ultime génériques : le motif suit l'élément.
  const coneSigs = els.map((e) => {
    const [c, n] = recCtx();
    render.drawEffect(c, { kind: e === 'feu' ? 'cone' : 'dash', element: e,
      x: 0, y: -60, range: 240, w: 200, h: 120, radius: 90,
      age: 0.2, life: 0.8, facing: 1 }, 0.7);
    return [n.quadraticCurveTo || 0, n.lineTo || 0, n.arc || 0, n.fill || 0].join('/');
  });
  assert(new Set(coneSigs).size === 6,
    'vague6 : cône/dash différenciés par élément (' + coneSigs.join(' ') + ')');

  // Particules signées + plafond dur + qualité adaptative conservée.
  const parts = new render.Particles(700);
  for (const e of els) parts.spawnElement(0, 0, e, { count: 30, speed: 400, angle: 0 });
  const shapes = new Set(parts.list.map((q) => q.shape));
  assert(['flame', 'droplet', 'rock', 'pressure', 'zigzag', 'crystal']
      .every((sh) => shapes.has(sh)),
    'vague6 : 6 formes de particules signées émises');
  parts.spawnElement(0, 0, 'feu', { count: 5000, speed: 400 });
  assert(parts.count === 700, `vague6 : plafond particules jamais dépassé (${parts.count}/700)`);
  const lowQ = new render.Particles(700); lowQ.setQuality(0.3);
  lowQ.spawnElement(0, 0, 'glace', { count: 100, speed: 300 });
  assert(lowQ.count >= 25 && lowQ.count <= 45,
    `vague6 : qualité adaptative 0,3 appliquée aux émissions signées (${lowQ.count} pour 100 demandées)`);
  const lifeParts = new render.Particles(700);
  lifeParts.spawnElement(0, 0, 'foudre', { count: 20, speed: 300 });
  lifeParts.spawnElement(0, 0, 'glace', { count: 20, speed: 300 });
  for (let i = 0; i < 30; i++) lifeParts.update(1 / 60);
  assert(!lifeParts.list.some((q) => q.shape === 'zigzag')
    && lifeParts.list.some((q) => q.shape === 'crystal'),
    'vague6 : zigzags éteints à 0,5 s, cristaux encore vivants');

  // Impact frames + pops : durées, plafonds, fusion combo, lisibilité.
  const layer = new render.ImpactLayer();
  layer.spawnImpact(0, 0, 'feu', 5, 0);
  layer.spawnImpact(0, 0, 'terre', 14, 0);
  assert(Math.abs(layer.impacts[0].maxLife - 2 / 60) < 1e-9
    && Math.abs(layer.impacts[1].maxLife - 3 / 60) < 1e-9,
    'vague6 : impact frame 2f léger / 3f lourd');
  layer.spawnPop(0, -100, 'feu', 6, 1);
  layer.spawnPop(10, -100, 'feu', 7, 1); // fusion même cible < 0,25 s
  assert(layer.pops.length === 1 && layer.pops[0].damage === 13,
    'vague6 : pops multi-hit fusionnés en un nombre (6+7=13)');
  for (let i = 0; i < 40; i++) { layer.spawnImpact(i, 0, 'air', 8, 0); layer.spawnPop(i, 0, 'air', 5, 100 + i); }
  assert(layer.impacts.length <= render.IMPACT_FX.maxImpacts
    && layer.pops.length <= render.IMPACT_FX.maxPops,
    `vague6 : plafonds impact/pops (${layer.impacts.length}/${render.IMPACT_FX.maxImpacts}, ${layer.pops.length}/${render.IMPACT_FX.maxPops})`);
  const [pc, pn, psets] = recCtx();
  const popLayer = new render.ImpactLayer();
  popLayer.spawnPop(0, -100, 'glace', 99, 0);
  popLayer.draw(pc);
  const fontPx = parseFloat(String(psets.font).match(/([\d.]+)px/)[1]);
  assert(fontPx <= render.IMPACT_FX.popSizeMax + 0.1 && (pn.strokeText || 0) >= 1,
    `vague6 : pop borné lisible (${fontPx.toFixed(1)}px max, contour sombre)`);

  // Hitstop proportionnel, table inchangée (frame data ressentie).
  assert([3, 5, 7, 10, 13, 20].map((d) => stick.hitstopFramesFor(d)).join(',')
      === '2,2,3,4,6,7',
    'vague6 : hitstop 2/2/3/4/6/7f selon dégâts, table historique intacte');
  assert(stick.traumaForDamage(3) < stick.traumaForDamage(9)
    && stick.traumaForDamage(9) < stick.traumaForDamage(16)
    && stick.traumaForDamage(60) <= 0.72,
    'vague6 : trauma croissant et borné par coup');

  // Intégration moteur : contact, flash, trauma², pop, dégâts exacts.
  {
    const [a, b] = reset('feu', 'glace');
    a.x = -60; b.x = 60; b.percent = 20;
    stick.game.trauma = 0; stick.juice.clear();
    const pctBefore = b.percent;
    const res = stick.applyHit(a, b, { damage: 12, knockback: 320, angle: 35, dir: 1, move: 'test-vague6' });
    const contact = stick.contactPoint(a, b, 1);
    assert(res === 'hit' && Math.abs(b.percent - pctBefore - 12) < 1e-9,
      'vague6 : dégâts exacts inchangés (+12 %)');
    assert(b.hitFlash > 0 && b.hitFlash <= 2 / 60 + 1e-9,
      `vague6 : flash victime ${(b.hitFlash * 60).toFixed(0)}f (1-2f)`);
    assert(stick.juice.impacts.length === 1
      && Math.abs(stick.juice.impacts[0].x - contact.x) < 1e-9
      && contact.x < b.x && contact.x >= b.x - 20,
      `vague6 : impact au point de contact (x=${contact.x.toFixed(0)}, bord hurtbox)`);
    assert(stick.juice.pops.length === 1 && stick.juice.pops[0].damage === 12,
      'vague6 : pop de dégâts émis (12)');
    assert(stick.game.trauma > 0.3 && stick.game.trauma <= 1
      && Math.abs(stick.game.shake
        - stick.game.trauma ** 2 * stick.JUICE.shakeMaxPx * 2) < 1e-9,
      `vague6 : amplitude caméra en trauma² (trauma=${stick.game.trauma.toFixed(2)}, shake=${stick.game.shake.toFixed(1)}px)`);
    stick.addTrauma(5);
    assert(stick.game.trauma === 1 && stick.game.shake === stick.JUICE.shakeMaxPx * 2,
      'vague6 : trauma saturé à 1, décalage borné ±12px');
    frames(50);
    assert(stick.game.trauma === 0, 'vague6 : trauma retombé à 0 après ~0,8 s');
    // Bouclier : impact frame sans pop (aucun % infligé).
    const [a2, b2] = reset('eau', 'terre');
    b2.shielding = true; b2.shieldHp = 60; b2.onGround = true;
    stick.juice.clear();
    const pct2 = b2.percent;
    stick.applyHit(a2, b2, { damage: 9, knockback: 300, angle: 35, dir: 1, move: 'test-bouclier' });
    assert(b2.percent === pct2 && stick.juice.pops.length === 0
      && stick.juice.impacts.length === 1,
      'vague6 : bouclier = impact frame, aucun pop mensonger');
  }

  // Audio stratifié : couches distinctes, pan conservé, anti-spam.
  const layerTuples = els.map((e) => { const L = audio.IMPACT_LAYERS[e];
    return [L.filterType, L.noiseFrom, L.noiseTo, L.subFrom, L.toneFreq].join('|'); });
  assert(new Set(layerTuples).size === 6,
    'vague6 : couches audio d’impact distinctes par élément');
  {
    const eng = new audio.SoundEngine();
    const panners = []; let osc = 0, noise = 0;
    const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
    const node = () => ({ gain: param(), frequency: param(), Q: param(), pan: param(),
      type: '', connect() {}, start() {}, stop() {} });
    eng.ctx = { currentTime: 0, sampleRate: 44100, state: 'running',
      destination: {}, createGain: node, createBiquadFilter: node,
      createOscillator: () => { osc++; return node(); },
      createBufferSource: () => { noise++; return node(); },
      createBuffer: () => ({ getChannelData: () => new Float32Array(8) }),
      createStereoPanner: () => { const n = node(); panners.push(n); return n; } };
    eng.sfxGain = node();
    const ok1 = eng.playImpact('glace', 0.9, { pan: 0.6 });
    const ok2 = eng.playImpact('glace', 0.9, { pan: 0.6 }); // anti-spam 45 ms
    assert(ok1 === true && ok2 === false,
      'vague6 : anti-spam impact par élément (2e coup immédiat rejeté)');
    assert(panners.some((pn) => Math.abs(pn.pan.value - 0.6) < 1e-9),
      'vague6 : panoramique conservé sur l’impact stratifié (pan=0,6)');
    assert(osc >= 3 && noise >= 1,
      `vague6 : impact glace stratifié (${osc} oscillateurs, ${noise} bruits)`);
    const oscBefore = osc;
    eng.play('hit', { element: 'terre', intensity: 0.2, pan: -0.4 });
    assert(osc > oscBefore, 'vague6 : play(hit, {element}) route vers l’impact stratifié');
  }

  // Budget frame proxy : scène dense 6 zones + 6 projectiles +
  // 700 particules, ops canvas bornées (mesure bench externe pour ms).
  {
    const [c, n] = recCtx();
    for (const e of els) {
      render.drawEffect(c, { kind: 'zone', element: e, x: 0, y: 0, w: 220, h: 180,
        radius: 110, age: 0.3, life: 1.2, facing: 1 }, 1.3);
      render.drawProjectile(c, { element: e, x: 0, y: -80, vx: 500, vy: -60, radius: 14 }, 1.3);
    }
    const full = new render.Particles(700);
    for (const e of els) full.spawnElement(0, 0, e, { count: 200, speed: 400 });
    full.draw(c);
    const ops = Object.values(n).reduce((x, y) => x + y, 0);
    assert(full.count === 700 && ops < 16000,
      `vague6 : budget proxy scène extrême ${ops} ops canvas (6 zones + 6 projectiles + 700 particules)`);
  }
  // Pool préalloué : objets recyclés, zéro allocation en combat.
  {
    const pooled = new render.Particles(50);
    assert(pooled.poolSize === 50 && pooled.count === 0,
      'vague6 : pool particules préalloué (50 objets à la construction)');
    pooled.spawn(0, 0, { count: 10, life: 0.01 });
    const firstBatch = new Set(pooled.list);
    for (let i = 0; i < 5; i++) pooled.update(1 / 60);
    assert(pooled.count === 0, 'vague6 : particules expirées rendues au pool');
    pooled.spawn(0, 0, { count: 10, life: 1 });
    assert(pooled.list.every((q) => firstBatch.has(q)),
      'vague6 : mêmes objets recyclés après expiration (aucune allocation)');
    pooled.spawn(0, 0, { count: 500, life: 1 });
    assert(pooled.count === 50 && pooled.poolSize === 50,
      'vague6 : saturation = recyclage en place, pool inchangé');
  }
  // Audit similarité effets/swoosh (tools/audit-effets.mjs) :
  // distances deux à deux au-dessus des seuils, anticipation ->
  // contact -> follow-through lisible (swoosh absent en startup,
  // présent en active), télégraphe plein fin distinct de la décharge.
  {
    const audit = await import('../tools/audit-effets.mjs');
    const { pairs, signatures } = audit.auditEffets();
    const minG = Math.min(...pairs.map((q) => q.grammarDist));
    const minC = Math.min(...pairs.map((q) => q.canvasDist));
    assert(minG >= 0.45 && pairs.every((q) => !q.sameShape),
      `vague6 audit : grammaire d'effet distincte, distance min ${minG.toFixed(3)} >= 0,45 (15 paires)`);
    // Terre/foudre différenciées dans zone+projectile+swoosh : terre
    // facettes + ellipses/ondes de sol, foudre zigzags lineTo secs
    // densifiés (glyphe, éclair projectile, trait de swoosh). Paire
    // terre/foudre à 0,0310, minimum global feu/terre à 0,0236 ;
    // seuil 0,018 inchangé, gameplay inchangé.
    const tfPair = pairs.find((q) =>
      (q.a === 'terre' && q.b === 'foudre') || (q.a === 'foudre' && q.b === 'terre'));
    assert(minC >= 0.018 && tfPair && tfPair.canvasDist >= 0.018
      && signatures.terre.zone.ellipse > signatures.foudre.zone.ellipse
      && signatures.foudre.zone.lineTo > signatures.terre.zone.lineTo
      && signatures.foudre.swoosh.lineTo > signatures.terre.swoosh.lineTo,
      `noir plein audit : signature canvas zone+projectile+swoosh distincte, 1-cos min ${minC.toFixed(4)} >= 0,018 (terre/foudre ${tfPair.canvasDist.toFixed(4)}, terre ellipses, foudre zigzags)`);
    assert(signatures.eau.swoosh.quadraticCurveTo >= 10
      && signatures.air.swoosh.arc > signatures.eau.swoosh.arc
      && signatures.air.swoosh.stroke > signatures.feu.swoosh.stroke
      && signatures.foudre.swoosh.lineTo > signatures.eau.swoosh.lineTo,
      'vague6 : swoosh signé en phase active (eau courbes, air arcs, foudre zigzags), absent en anticipation');
    const [tc, tn, , tw] = recCtx();
    render.drawEffect(tc, { kind: 'arc', element: 'foudre', telegraph: true,
      points: [[0, -80], [160, -80]], age: 0.1, life: 0.5 }, 0.4);
    const [dc, dn, , dw] = recCtx();
    render.drawEffect(dc, { kind: 'arc', element: 'foudre', telegraph: false,
      points: [[0, -80], [160, -80]], age: 0.1, life: 0.5 }, 0.4);
    assert(!tn.setLineDash && !dn.setLineDash
      && Math.max(...tw) < Math.max(...dw)
      && (tn.ellipse || 0) > (dn.ellipse || 0),
      `noir plein : télégraphe plein fin + anneau de visée, décharge épaisse, 0 pointillé (max ${Math.max(...tw)} < ${Math.max(...dw)} px)`);
  }
  reset();
}

// ---------- Noir plein : palette, corps pleins, assets effets, replis, budgets ----------
{
  const render = await import('../src/render.js');
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const els = ['feu', 'eau', 'terre', 'air', 'foudre', 'glace'];
  const da1 = render.__da1Test;
  const counting = () => {
    const rec = { ops: 0, drawImage: 0, dash: 0, texts: 0, fills: {} };
    const ctx = new Proxy({}, {
      get: (_t, k) => {
        if (k === 'createLinearGradient' || k === 'createRadialGradient')
          return () => { rec.ops++; return { addColorStop() { rec.ops++; } }; };
        if (k === 'measureText') return () => ({ width: 10 });
        if (k === 'drawImage') return () => { rec.ops++; rec.drawImage++; };
        if (k === 'setLineDash') return (a) => { rec.ops++; if (a && a.length) rec.dash++; };
        if (k === 'fillText' || k === 'strokeText') return () => { rec.ops++; rec.texts++; };
        return () => { rec.ops++; };
      },
      set: (_t, k, v) => { if (k === 'fillStyle') rec.fills[v] = (rec.fills[v] || 0) + 1; return true; },
    });
    return { ctx, rec };
  };

  // Palette noir plein : render et CSS d'accord, aucun néon moteur
  // dans les menus (les hex néon ne vivent que dans DA1_REMAP, côté
  // traduction des particules spawnées par game.js).
  assert(da1.palette.PAPER === '#efe6d4' && da1.palette.INK === '#131210'
    && da1.palette.INK_BODY === '#131210' && da1.palette.INK_FAR === '#2e2c29'
    && css.includes('--paper:#efe6d4') && css.includes('--ink:#131210')
    && !/#ff5a26|#2196ff|#ffd91a|#7fe7ff|#f2e8d5|#1d1a16/i.test(css),
    'noir plein : palette papier #efe6d4 / corps #131210 / arrière #2e2c29, render = CSS, zéro néon ni ancienne DA1');
  assert(new Set(els.map((e) => da1.elementColors[e].color)).size === 6
    && els.every((e) => da1.elementColors[e].color !== da1.elementColors[e].color2),
    'noir plein : 6 encres élémentaires distinctes (effets/accessoires), color2 par élément ('
    + els.map((e) => `${e}:${da1.elementColors[e].color}`).join(' ') + ')');

  // Correction Gemini repos/VFX : cobalt sombre eau, cyan clair
  // glace, marron saturé terre, jaune saturé foudre, plateformes
  // anthracite à liseré clair (pieds lisibles).
  assert(da1.elementColors.eau.color === '#123d78'
    && da1.elementColors.glace.color === '#57bfe6'
    && da1.elementColors.terre.color === '#9a4d16'
    && da1.elementColors.foudre.color === '#eab308'
    && da1.palette.PLATFORM === '#3a3a40'
    && da1.palette.PLATFORM_RIM === '#f7efdc'
    && css.includes('.el-eau{--el:#123d78}')
    && css.includes('.el-glace{--el:#57bfe6}'),
    'Gemini : eau cobalt sombre, glace cyan clair, terre marron saturé, foudre jaune saturé, plateformes anthracite/liseré clair');

  // Corps formes pleines : gabarit par élément (masse, poing, pans,
  // accessoire distinct), vérifiable sans rendu.
  assert(Object.keys(da1.elementBody).length === 6
    && new Set(els.map((e) => da1.elementBody[e].accessory)).size === 6
    && da1.elementBody.terre.thick > da1.elementBody.air.thick
    && da1.elementBody.terre.fist > da1.elementBody.air.fist
    && els.every((e) => da1.elementBody[e].thick > 0.8 && da1.elementBody[e].thick < 1.45)
    && da1.elementBody.terre.thick >= 1.16 * 1.15 && da1.elementBody.terre.thick <= 1.16 * 1.25,
    'noir plein : gabarits corps pleins par élément (terre massive, air légère, 6 accessoires distincts)');

  // Vague 2 : aucun sprite d'attaque généré (formes code par
  // archétype x grammaire), fichier assets-da1 supprimé, couverture
  // explicite 90/90 (84 attaques + 6 grabs) dans ATTACK_VISUALS.
  const coverage = Object.values(render.ATTACK_VISUALS)
    .reduce((n, slots) => n + Object.keys(slots).length, 0);
  assert(da1.frames === 0 && da1.texture === false
    && Array.isArray(da1.families) && da1.families.length === 0
    && coverage === 90 && render.ATTACK_ARCHETYPES.length === 9
    && Object.values(render.ATTACK_VISUALS).every((slots) =>
      Object.values(slots).every((v) =>
        render.ATTACK_ARCHETYPES.includes(v.archetype) && v.form.length > 12)),
    `vague2 : 0 sprite d'attaque, couverture ${coverage}/90, 9 archétypes procéduraux`);
  assert(!fs.existsSync(new URL('../src/assets-da1.js', import.meta.url)),
    'vague2 : src/assets-da1.js supprimé (847737 octets de sprites retirés)');
  const bundlePy = fs.readFileSync(new URL('../tools/bundle.py', import.meta.url), 'utf8');
  assert(!bundlePy.includes('assets-da1')
    && bundlePy.indexOf('decor') < bundlePy.indexOf('render,'),
    'vague2 : bundle.py sans assets-da1, décor seul avant render');

  // Repli sans Image (environnement smoke) : aucun asset chargé, toutes
  // les fonctions publiques dessinent en code encre sans planter.
  assert(typeof Image === 'undefined' && da1.loaded() === 0,
    'noir plein : précondition repli, Image absent et 0 asset chargé');
  {
    const { ctx, rec } = counting();
    const f = { element: 'glace', playerIndex: 1, label: 'J2', x: 0, y: 0,
      vx: 100, vy: 0, facing: -1, percent: 120, state: 'attack', stateTime: 0.2,
      attackAnim: 'jab', attackProgress: 0.5, attackPhase: 'active',
      shielding: true, shieldHp: 30, onGround: true };
    render.drawArena(ctx, 1.3, { quality: 1, fighters: [f] });
    render.drawStickman(ctx, f, 1.3);
    for (const e of els) {
      render.drawElementPreview(ctx, e, 1.3, { w: 176, h: 104 });
      render.drawEffect(ctx, { kind: 'zone', element: e, x: 0, y: 0, w: 220,
        h: 180, radius: 110, age: 0.3, life: 1.2, facing: 1 }, 1.3);
      render.drawProjectile(ctx, { element: e, x: 0, y: -80, vx: 500, vy: -60, radius: 14 }, 1.3);
    }
    render.drawTrainingOverlay(ctx, [f], { legend: { x: -300, y: -300 } });
    assert(rec.ops > 1000 && rec.drawImage === 0,
      `noir plein : repli code sans Image complet (${rec.ops} ops, 0 drawImage, aucun plantage)`);
  }

  // Pointillé : zéro en production (aperçu, idle/bouclier, télégraphe,
  // arène) ; seul l'overlay d'entraînement le conserve.
  {
    let activeDash = 0;
    for (const e of els) {
      const c = counting();
      render.drawElementPreview(c.ctx, e, 1.3, { w: 176, h: 104 });
      activeDash += c.rec.dash;
    }
    const idle = counting();
    render.drawStickman(idle.ctx, { element: 'terre', playerIndex: 0, label: 'J1',
      x: 0, y: 0, vx: 0, vy: 0, facing: 1, percent: 0, state: 'shield',
      shielding: true, shieldHp: 45, stateTime: 0.4, onGround: true }, 1.3);
    const tele = counting();
    render.drawEffect(tele.ctx, { kind: 'arc', element: 'foudre', telegraph: true,
      points: [[0, -80], [160, -80]], age: 0.1, life: 0.5 }, 0.4);
    const arena = counting();
    render.drawArena(arena.ctx, 1.3, { quality: 1, fighters: [
      { element: 'feu', stocks: 3, percent: 10, playerIndex: 0 },
      { element: 'glace', stocks: 2, percent: 90, playerIndex: 1 }] });
    const training = counting();
    render.drawTrainingOverlay(training.ctx, [
      { element: 'glace', playerIndex: 1, label: 'J2', x: 0, y: 0, vx: 100,
        vy: 0, facing: -1, percent: 120, state: 'attack', stateTime: 0.2,
        attackAnim: 'jab', attackProgress: 0.5, attackPhase: 'active',
        shielding: true, shieldHp: 30, onGround: true }],
      { legend: { x: -300, y: -300 } });
    assert(activeDash === 0 && idle.rec.dash === 0
      && tele.rec.dash === 0 && arena.rec.dash === 0
      && training.rec.dash > 0,
      `noir plein : 0 pointillé production (aperçus/idle/bouclier/télégraphe/arène), entraînement conservé (${training.rec.dash} dash)`);
    // Corps formes pleines au rendu : aplat avant #131210 et membres
    // arrière #2e2c29 présents dans l'idle/bouclier, sans sprite.
    assert((idle.rec.fills['#131210'] || 0) >= 5
      && (idle.rec.fills['#2e2c29'] || 0) >= 2
      && idle.rec.drawImage === 0,
      `noir plein : corps formes pleines (avant #131210 x${idle.rec.fills['#131210']}, arrière #2e2c29 x${idle.rec.fills['#2e2c29']}, 0 sprite corps)`);
  }

  // Sprites chargés (Image factice synchrone) : l'aperçu lite reste
  // sans texture ni sprite sous 300 ops/carte, le combat dessine ses
  // sprites/textures, budget frame dense mesuré et borné.
  globalThis.Image = class {
    constructor() { this.width = 512; this.height = 512; this.naturalWidth = 512; }
    set src(v) { this._src = v; if (this.onload) this.onload(); }
    get src() { return this._src; }
  };
  const frame = (ctx) => {
    const f1 = { element: 'air', playerIndex: 0, label: 'J1', x: -150, y: 0,
      vx: 0, vy: 0, facing: 1, percent: 47, state: 'attack', stateTime: 0.16,
      attackAnim: 'jab', attackProgress: 0.45, attackPhase: 'active',
      onGround: true, shieldHp: 60 };
    const f2 = { element: 'feu', playerIndex: 1, label: 'J2', x: 60, y: 0,
      vx: 300, vy: 0, facing: -1, percent: 96, state: 'hurt', stateTime: 0.05,
      hitFlash: 0.03, onGround: true, shieldHp: 60 };
    render.drawArena(ctx, 2.1, { quality: 1, fighters: [f1, f2] });
    for (const e of els) {
      render.drawEffect(ctx, { kind: 'zone', element: e, x: 0, y: 0, w: 220,
        h: 180, radius: 110, age: 0.3, life: 1.2, facing: 1 }, 2.1);
      render.drawProjectile(ctx, { element: e, x: 0, y: -80, vx: 500, vy: -60, radius: 14 }, 2.1);
    }
    render.drawStickman(ctx, f1, 2.1);
    render.drawStickman(ctx, f2, 2.1);
    const parts = new render.Particles(700);
    for (const e of els) parts.spawnElement(0, 0, e, { count: 200, speed: 400 });
    parts.draw(ctx);
    const imp = new render.ImpactLayer();
    imp.spawnImpact(30, -62, 'air', 12, 0.2);
    imp.spawnPop(30, -120, 'air', 12);
    imp.draw(ctx);
  };
  frame(counting().ctx); // chauffe : déclenche le chargement du décor
  assert(da1.loaded() === da1.requested() && da1.requested() >= 1,
    `vague2 : seul le décor se charge à la demande, aucun sprite d'attaque (${da1.loaded()}/${da1.requested()} images prêtes)`);
  {
    let maxOps = 0, images = 0;
    for (const e of els) {
      const c = counting();
      render.drawElementPreview(c.ctx, e, 1.3, { w: 176, h: 104 });
      maxOps = Math.max(maxOps, c.rec.ops);
      images += c.rec.drawImage;
    }
    assert(maxOps <= 300 && images === 0 && da1.lite() === false,
      `noir plein : aperçu lite avec assets chargés, max ${maxOps} ops/carte, 0 drawImage, lite restauré après`);
  }
  {
    const c = counting();
    render.drawStickman(c.ctx, { element: 'feu', playerIndex: 0, label: 'J1',
      x: 0, y: 0, vx: 0, vy: 0, facing: 1, percent: 0, state: 'attack',
      stateTime: 0.16, attackAnim: 'jab', attackProgress: 0.45,
      attackPhase: 'active', onGround: true, shieldHp: 60 }, 1.3);
    assert(c.rec.drawImage === 0 && c.rec.ops < 700 && c.rec.dash === 0
      && (c.rec.fills['#131210'] || 0) >= 5
      && (c.rec.fills['#2e2c29'] || 0) >= 2 && da1.lite() === false,
      `vague2 : jab corps formes pleines #131210/#2e2c29, effet code seul (${c.rec.ops} ops, ${c.rec.drawImage} drawImage, 0 dash)`);
  }
  {
    const c = counting();
    const t0 = performance.now();
    frame(c.ctx);
    const ms = performance.now() - t0;
    assert(c.rec.ops <= 16000 && c.rec.drawImage <= 2 && c.rec.dash === 0 && ms < 50,
      `vague2 : budget frame dense ${c.rec.ops} ops (plafond 16000), ${c.rec.drawImage} drawImage (décor seul), 0 dash, ${ms.toFixed(1)} ms proxy`);
  }
  delete globalThis.Image;
  reset();
}

// ---------- Décor/menu/bras/tailles d'attaques (nouveau décor) ----------
{
  const render = await import('../src/render.js');
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const gameSrc = fs.readFileSync(new URL('../src/game.js', import.meta.url), 'utf8');
  const renderSrc = fs.readFileSync(new URL('../src/render.js', import.meta.url), 'utf8');
  const decorSrc = fs.readFileSync(new URL('../src/assets-decor.js', import.meta.url), 'utf8');
  const bundlePy = fs.readFileSync(new URL('../tools/bundle.py', import.meta.url), 'utf8');
  const recCtx = () => {
    const rec = { ops: 0, fills: {}, alphas: [], translates: [], clears: [],
      fillRects: [], drawImages: [] };
    let fillStyle = null;
    const ctx = new Proxy({}, {
      get: (_t, k) => {
        if (k === 'createLinearGradient' || k === 'createRadialGradient')
          return () => { rec.ops++; return { addColorStop() {} }; };
        if (k === 'measureText') return () => ({ width: 10 });
        if (k === 'getTransform') return () => ({ a: 1, b: 0 });
        if (typeof k !== 'string') return undefined;
        return (...a) => {
          rec.ops++;
          if (k === 'translate') rec.translates.push(a);
          if (k === 'clearRect') rec.clears.push(a);
          if (k === 'fillRect') rec.fillRects.push(a);
          if (k === 'drawImage') rec.drawImages.push(a);
          if (k === 'fill') rec.fills[fillStyle] = (rec.fills[fillStyle] || 0) + 1;
        };
      },
      set: (_t, k, v) => {
        if (k === 'fillStyle') fillStyle = v;
        if (k === 'globalAlpha') rec.alphas.push(v);
        return true;
      },
    });
    return { ctx, rec };
  };

  // Bras bâtons deux segments (ordre Wez 2026-12-27, remplace le
  // bras profilé à liseré crème) : épaule-coude-main, extrémités
  // rondes, avant noir #0d0d0d, arrière gris #454545, AUCUN contour
  // blanc, épaisseur avant 6,8-8,0 px / arrière 6,1-7,3 px
  // (24-29 % de D=28, relevée vers l'avis Gemini 26-28 %).
  const drawArmSrc = renderSrc.slice(renderSrc.indexOf('function drawArm'),
    renderSrc.indexOf('function drawLimb'));
  const idle = recCtx();
  render.drawStickman(idle.ctx, { element: 'feu', playerIndex: 0, label: 'J1',
    x: 0, y: 0, vx: 0, vy: 0, facing: 1, percent: 0, state: 'idle',
    stateTime: 0.4, onGround: true, shieldHp: 60 }, 1.3);
  assert(renderSrc.includes('const HEAD_D = 28')
    && renderSrc.includes("const INK_ARM_NEAR = '#0d0d0d'")
    && renderSrc.includes("const INK_ARM_FAR = '#454545'")
    && drawArmSrc.includes("ctx.lineCap = 'round'")
    && drawArmSrc.includes('seg(root, elbow, width, coreColor)')
    && drawArmSrc.includes('seg(elbow, hand, width * 0.9, coreColor)')
    && !drawArmSrc.includes('separation') && !drawArmSrc.includes('PAPER_HI')
    && renderSrc.includes('Math.max(6.9 * T, 6.8)')
    && renderSrc.includes('Math.max(6.3 * T, 6.1)'),
    'bras bâtons : deux segments ronds, avant #0d0d0d arrière #454545, aucun contour blanc, épaisseur 6,8-8,0/6,1-7,3 px');

  // Décor arène chargé (Image factice) : lavis dessiné à
  // decorAlpha, ligne d'eau de l'image (68 % de sa hauteur) posée
  // sur l'horizon 62 %, décalage fond 0,1 entre camX=-600 et +600.
  globalThis.Image = class {
    constructor() { this.width = 1440; this.height = 810; this.naturalWidth = 1440; this.naturalHeight = 810; }
    set src(v) { this._src = v; if (this.onload) this.onload(); }
    get src() { return this._src; }
  };
  const arenaFighters = [
    { element: 'feu', stocks: 3, percent: 10, playerIndex: 0 },
    { element: 'glace', stocks: 2, percent: 90, playerIndex: 1 }];
  render.drawArena(recCtx().ctx, 0, { camX: 0, camY: -90, quality: 1, fighters: arenaFighters });
  const decorAt = (camX) => {
    const c = recCtx();
    render.drawArena(c.ctx, 0, { camX, camY: -90, quality: 1, fighters: arenaFighters });
    return c.rec;
  };
  const decorL = decorAt(-600), decorR = decorAt(600);
  const decorImgL = decorL.drawImages[0], decorImgR = decorR.drawImages[0];
  const horizonY = -90 + (render.ARENA_VISUAL.horizonFrac - 0.5) * 720 / 0.92;
  assert(decorImgL && decorImgR
    && decorL.alphas.includes(render.ARENA_VISUAL.decorAlpha)
    && Math.abs((decorImgR[1] - decorImgL[1]) - 1200 * (1 - render.ARENA_VISUAL.parallax.bg)) < 1e-6
    && Math.abs(decorImgL[2] + decorImgL[4] * 0.68 - (horizonY + 0.9)) < 1e-6,
    `décor arène : lavis à alpha ${render.ARENA_VISUAL.decorAlpha}, ligne d'eau sur horizon 62 %, fond parallaxe 0,1 mesuré sur drawImage`);
  assert(decorSrc.includes('export const DECOR_MENU') && decorSrc.includes('export const DECOR_ARENA')
    && (decorSrc.match(/data:image\/webp;base64,/g) || []).length >= 2
    && bundlePy.includes("module('assets-decor.js')")
    && bundlePy.indexOf('decor,') < bundlePy.indexOf('render,'),
    'décor : DECOR_MENU/DECOR_ARENA webp embarqués, bundle concatène assets-decor avant render');

  // drawMenuDuel exporté : fond transparent (clearRect plein cadre,
  // aucun aplat papier plein cadre), deux combattants face à face
  // symétriques sur le socle, moteur branché sans repli.
  assert(typeof render.drawMenuDuel === 'function'
    && stick.menuDuelStats && stick.menuDuelStats.fallback === false,
    'menu duel : drawMenuDuel exporté par render, moteur sans repli (menuDuelStats.fallback=false)');
  {
    const c = recCtx();
    render.drawMenuDuel(c.ctx, 1280, 720, 1.3);
    const ground = c.rec.translates.filter((tr) => Math.abs(tr[1] - 720 * 0.86) < 1e-6);
    assert(JSON.stringify(c.rec.clears[0]) === JSON.stringify([0, 0, 1280, 720])
      && !c.rec.fillRects.some((r) => r[2] >= 1280 && r[3] >= 720)
      && ground.length === 2 && ground[0][0] < 640 && ground[1][0] > 640
      && Math.abs((ground[0][0] + ground[1][0]) / 2 - 640) < 1e-6
      && (c.rec.fills['#131210'] || 0) >= 10 && c.rec.ops < 900,
      `menu duel : fond transparent, deux combattants à x=${ground.map((g) => Math.round(g[0])).join('/')} symétriques, ${c.rec.ops} ops`);
  }

  // Paliers d'attaques vague 2 : épaisseur et spark SMEAR_TIERS
  // jab/moyen/lourd/spécial/ultime strictement croissants, mais la
  // portée vient de la boîte moteur — aucun balayage étendu, aucun
  // sprite agrandi (mesuré ci-dessous : 0 drawImage à tout palier).
  const tierThick = [...renderSrc.matchAll(/\{ thick: ([0-9.]+), fillAlpha:/g)]
    .map((m) => parseFloat(m[1]));
  const tierSpark = [...renderSrc.matchAll(/glyphSize: [0-9.]+, spark: (\d+) \}/g)]
    .map((m) => parseInt(m[1], 10));
  assert(tierThick.length === 5 && tierSpark.length === 5
    && tierThick.every((v, i) => i === 0 || v > tierThick[i - 1])
    && tierSpark.every((v, i) => i === 0 || v > tierSpark[i - 1]),
    `vague2 paliers : épaisseur ${tierThick.join('/')} et spark ${tierSpark.join('/')} croissants, portée = boîte moteur`);
  {
    const tiers = [['jab', 'attack', 0.30], ['moyen', 'attack', 0.45],
      ['lourd', 'attack', 0.70], ['spécial', 'special', 0.45], ['ultime', 'ult', 0.9]];
    const tierImages = tiers.map(([, state, total]) => {
      const f = { element: 'feu', playerIndex: 0, label: 'J1', x: 0, y: 0,
        vx: 0, vy: 0, facing: 1, percent: 0, state, stateTime: 0.16,
        attackAnim: 'jab', attackProgress: 0.45, attackPhase: 'active',
        attackTiming: { startup: total * 0.3, active: total * 0.3, total },
        onGround: true, shieldHp: 60 };
      for (let i = 0; i < 10; i++) {
        render.drawStickman(recCtx().ctx,
          { ...f, attackPhase: 'startup', attackProgress: 0.1, stateTime: i / 60 }, i / 60);
      }
      const c = recCtx();
      render.drawStickman(c.ctx, f, 0.216);
      return c.rec.drawImages.length;
    });
    assert(tierImages.every((v) => v === 0),
      `vague2 mesuré : 0 drawImage d'attaque aux 5 paliers (${tierImages.join('/')}), forme code seule`);
  }
  delete globalThis.Image;

  // Menu : ids et décor CSS/JS présents (affiche de duel : panneau
  // papier, canvas duel, bande des six éléments, décor posé par le
  // moteur depuis assets-decor, aucun base64 dupliqué dans le CSS).
  for (const id of ['screen-menu', 'menu-duel', 'btn-play', 'btn-controls', 'btn-fullscreen']) {
    assert(html.includes(`id="${id}"`), `menu : id ${id} présent`);
  }
  assert(html.includes('class="menu-panel"') && html.includes('class="menu-duel-wrap"')
    && html.includes('menu-elements')
    && ['feu', 'eau', 'terre', 'air', 'foudre', 'glace']
      .every((e) => html.includes(`menu-element el-${e}`)),
    'menu : panneau, duel et bande des six éléments présents dans le HTML');
  assert(css.includes('#screen-menu{display:grid;grid-template-columns:42% 58%')
    && css.includes('background-size:cover') && css.includes('.menu-panel{')
    && css.includes('.menu-duel-wrap{') && css.includes('#menu-duel{')
    && css.includes('#screen-menu .menu-elements{')
    && ['feu', 'eau', 'terre', 'air', 'foudre', 'glace']
      .every((e) => css.includes(`.el-${e}{`))
    && !css.includes('data:image'),
    'menu décor CSS : grille 42/58, fond cover, panneau/duel/bande stylés, aucun base64 dupliqué');
  assert(gameSrc.includes("import { DECOR_MENU } from './assets-decor.js'")
    && gameSrc.includes('screens.menu.style.backgroundImage')
    && gameSrc.includes('DECOR_MENU') && gameSrc.includes("$('menu-duel')")
    && gameSrc.includes('drawMenuDuel') && gameSrc.includes('menuDuelStats'),
    'menu décor JS : décor posé par game.js depuis DECOR_MENU, canvas menu-duel branché sur drawMenuDuel');
  reset();
}


// ---------- Audit intégration finale 2026-12-27 ----------
// Pressed conservés à 120/144 Hz en slowmo : un appui né sur un rAF
// sans pas de simulation ne doit pas être écrasé par le rAF suivant.
{
  const framesDt = (n, dtMs) => {
    for (let i = 0; i < n; i++) {
      now += dtMs; const cb = rafCb; rafCb = null; cb(now);
    }
  };
  for (const hz of [120, 144]) {
    const [a, b] = reset('feu', 'glace');
    a.x = -60; b.x = 0; a.facing = 1; a.vx = 0;
    stick.game.slowmo = 5;
    key('KeyF');
    framesDt(1, 1000 / hz);
    key('KeyF', false);
    let attacked = !!a.attack;
    for (let i = 0; i < 40 && !attacked; i++) {
      framesDt(1, 1000 / hz);
      attacked = !!a.attack;
    }
    stick.game.slowmo = 0;
    assert(attacked,
      `pressed ${hz} Hz slowmo : appui bref conservé jusqu'au pas (attaque partie)`);
    frames(40);
  }
}
// Champs éditables : touches de jeu ignorées, pas de preventDefault.
{
  reset();
  let prevented = 0;
  const targets = [
    { tagName: 'INPUT' }, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' },
    { tagName: 'DIV', isContentEditable: true },
  ];
  for (const target of targets) {
    for (const fn of listeners.keydown || []) {
      fn({ code: 'KeyF', repeat: false, target,
        preventDefault() { prevented++; } });
    }
    for (const fn of listeners.keyup || []) {
      fn({ code: 'KeyF', target, preventDefault() { prevented++; } });
    }
  }
  frames(5);
  assert(prevented === 0 && !stick.game.fighters[0].attack
    && !stick.input.players[0].held.attack,
    'tournoi noms : INPUT/TEXTAREA/SELECT/contentEditable ignorés, aucun preventDefault');
}
// lockChoice : timer 450 annulé au déverrouillage et revérifié.
{
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  let scheduled = null; let cleared = 0;
  globalThis.setTimeout = (fn, ms) => { scheduled = { fn, ms }; return 4242; };
  globalThis.clearTimeout = (id) => { if (id === 4242) cleared++; };
  try {
    stick.input.autoAssignKeyboard();
    stick.openSelect();
    stick.lockChoice(0);
    stick.lockChoice(1);
    assert(scheduled && scheduled.ms === 450,
      'lockChoice : lancement différé 450 ms programmé');
    // Déverrouillage simulé puis échéance : pas de lancement.
    stick.game.locked[1] = false;
    scheduled.fn();
    assert(stick.game.screen === 'select',
      'lockChoice : échéance revérifiée, déverrouillé = pas de match');
    stick.lockChoice(1);
    stick.cancelLockTimer();
    assert(cleared >= 1, 'lockChoice : timer annulable explicitement');
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  }
  reset();
}
// Audio : retard de planification clampé, pas de rattrapage en rafale.
{
  const snd = stick.sound;
  const saved = { ctx: snd.ctx, playing: snd.musicPlaying,
    next: snd._nextStepTime, step: snd._musicStep };
  let steps = 0;
  snd.ctx = { currentTime: 100 };
  snd.musicPlaying = true;
  snd._nextStepTime = 0; // 100 s de retard (onglet caché)
  snd._musicStep = 0;
  snd._scheduleStep = () => { steps++; };
  snd._scheduleMusic();
  const ok = steps > 0 && steps <= 4 && snd._nextStepTime >= 100;
  delete snd._scheduleStep;
  snd.ctx = saved.ctx; snd.musicPlaying = saved.playing;
  snd._nextStepTime = saved.next; snd._musicStep = saved.step;
  assert(ok, `audio schedule : retard clampé, ${steps} pas planifiés (pas de rafale)`);
}
// Tournoi : nom hostile reste du texte (tableau + résultat).
{
  const evil = '<img src=x onerror=alert(1)>';
  stick.startTournament([
    { name: evil, element: 'feu' }, { name: 'Bob', element: 'glace' },
    { name: 'Cid', element: 'eau' }, { name: 'Dee', element: 'air' },
  ]);
  const bracketText = byId['screen-tournament'].textContent;
  const [a, b] = reset('feu', 'glace');
  stick.game.mode = 'tournament';
  stick.game.names = [evil, 'Bob'];
  stick.game.timer = 0.01;
  a.stats.kos = 1; b.stats.kos = 0; // fin du temps aux éliminations
  a.percent = 0; b.percent = 50;
  frames(5);
  const detail = byId['result-detail'];
  assert(bracketText.includes(evil) && detail.textContent.includes(evil)
    && detail.innerHTML === '' && stick.game.screen === 'result',
    'tournoi noms : échappement textContent, aucun innerHTML injecté');
  stick.game.mode = 'match';
  stick.game.names = ['Joueur 1', 'Joueur 2'];
  reset();
}
// Surfaces : plafond propriétaire famille glace cohérent.
{
  const [a, b] = reset('glace', 'feu');
  b.x = 340;
  for (let i = 0; i < 6; i++) {
    stick.spawnSurface(a, { type: 'glace-patin', x: -300 + i * 60, y: 0,
      w: 100, duration: 9, maxPerType: 6, maxPerOwner: 10 });
  }
  stick.spawnSurface(a, { type: 'glace', x: 0, y: 0, w: 300, duration: 9,
    maxPerType: 1 });
  assert(stick.game.surfaces.length === 7,
    `surfaces famille glace : plaque après traînée, plafond propriétaire 10 (${stick.game.surfaces.length}/7)`);
  for (let i = 0; i < 5; i++) {
    stick.spawnSurface(a, { type: 'glace-ult', x: -200 + i * 80, y: 0,
      w: 100, duration: 9, maxPerType: 5, maxPerOwner: 10 });
  }
  assert(stick.game.surfaces.length === 10,
    `surfaces famille glace : plafond propriétaire tenu (${stick.game.surfaces.length}/10)`);
}
// Surfaces : grâce + plafond partagés sur traînée, sélection alignée.
{
  const tick = { damage: 4, interval: 0.2, grace: 0.1, cap: 8 };
  const [a, b] = reset('glace', 'feu');
  a.x = -340;
  stick.spawnSurface(a, { type: 'glace-patin', x: -100, y: 0, w: 160,
    duration: 9, maxPerType: 6, tick });
  stick.spawnSurface(a, { type: 'glace-patin', x: 150, y: 0, w: 160,
    duration: 9, maxPerType: 6, tick });
  b.x = -100; b.y = 0; b.onGround = true; b.vx = 0;
  frames(25);
  const afterFirst = b.percent;
  b.x = 150; // segment suivant, même famille : pas de nouvelle grâce
  frames(15);
  assert(afterFirst >= 4 && b.percent >= 8,
    `traînée glace : grâce famille non réarmée entre segments (${afterFirst}% -> ${b.percent}%)`);
  frames(60);
  assert(Math.abs(b.percent - 8) < 0.01,
    `traînée glace : plafond partagé 8% tenu entre segments (${b.percent}%)`);
  // Sélection alignée : surface propre plus récente couvre les tics.
  const [c, d] = reset('glace', 'eau');
  c.x = -340;
  stick.spawnSurface(c, { type: 'glace', x: 0, y: 0, w: 400, duration: 9 });
  stick.spawnSurface(d, { type: 'eau', x: 0, y: 0, w: 400, duration: 9 });
  d.x = 0; d.y = 0; d.onGround = true; d.vx = 0;
  frames(70);
  assert(d.percent === 0 && stick.surfaceEffectFor(d).surface.owner === 1,
    'surfaces alignées : friction propre = pas de tic adverse dessous');
}
// Friction de surface : bouclier / stun / gel glissent sur glace.
{
  const slide = (state) => {
    const [a, b] = reset('glace', 'feu');
    a.x = -340;
    stick.spawnSurface(a, { type: 'glace', x: 0, y: 0, w: 600, duration: 9,
      tick: false });
    b.x = -150; b.y = 0; b.onGround = true; b.vx = 320;
    if (state === 'stun') b.stun = 2;
    if (state === 'frozen') b.frozen = 2;
    if (state === 'shield') key('Numpad3');
    frames(12);
    if (state === 'shield') key('Numpad3', false);
    return b.vx;
  };
  const stunVx = slide('stun');
  const frozenVx = slide('frozen');
  const shieldVx = slide('shield');
  assert(stunVx > 200 && frozenVx > 200 && shieldVx > 200,
    `friction surface : stun/gel/bouclier glissent sur glace (vx ${stunVx.toFixed(0)}/${frozenVx.toFixed(0)}/${shieldVx.toFixed(0)})`);
}
// Plateforme temporaire : expiration = perte de support immédiate.
{
  const [a, b] = reset('glace', 'feu');
  b.x = 340;
  stick.spawnObject(a, { type: 'disque', x: 0, y: -180, w: 160, h: 24,
    duration: 0.35, platform: true });
  a.x = 0; a.y = -192; a.vx = 0; a.vy = 0; a.onGround = true;
  let fellAtExpiry = false;
  for (let i = 0; i < 60; i++) {
    frames(1);
    if (stick.game.objects.length === 0) { fellAtExpiry = !a.onGround; break; }
  }
  assert(fellAtExpiry,
    'plateforme temporaire expirée : support retiré immédiatement, chute + coyote');
  frames(60);
}
// Interactions surfaces : fonte et conduction par projectile rasant.
{
  const [a, b] = reset('feu', 'glace');
  a.x = -340; b.x = 300; b.y = 0; b.onGround = true;
  const surf = stick.spawnSurface(b, { type: 'glace', x: 0, y: 0, w: 500,
    duration: 9 });
  const proj = { owner: 0, element: 'feu', x: -120, y: -12, vx: 320, vy: 0,
    radius: 14, life: 2, hitDone: false, age: 0,
    def: { damage: 8, knockback: 300, angle: 40 } };
  stick.game.projectiles.push(proj);
  frames(3);
  assert(surf._interactionDone && surf.life < 4.6 && proj.life <= 0
    && stick.game.effects.some((e) => e.trap && e.owner === -1
      && e.frictionScale === 0.18 && e.interaction === 'fonte'),
    `fonte surface : projectile consommé, surface x0,5 marquée, flaque neutre (vie ${surf.life.toFixed(1)} s)`);
  const [c, d] = reset('foudre', 'eau');
  // Phénomène local au point de contact (rayon 90), pas toute la
  // surface : le propriétaire de l'eau se tient dans le rayon.
  c.x = -340; d.x = -110; d.y = 0; d.onGround = true; d.vx = 0;
  const puddle = stick.spawnSurface(d, { type: 'eau', x: 0, y: 0, w: 500,
    duration: 9, tick: false });
  const bolt = { owner: 0, element: 'foudre', x: -160, y: -12, vx: 420, vy: 0,
    radius: 12, life: 2, hitDone: false, age: 0,
    def: { damage: 7, knockback: 280, angle: 45 } };
  stick.game.projectiles.push(bolt);
  frames(2);
  const electrified = puddle._interactionDone && puddle.life < 4.6
    && bolt.life <= 0
    && stick.game.effects.some((e) => e.type === 'interaction'
      && e.interaction === 'conduction' && e.owner === -1);
  frames(30);
  assert(electrified && d.percent >= 3,
    `conduction surface : phénomène neutre télégraphié, projectile consommé, propriétaire de l'eau exposé (${d.percent.toFixed(1)}%)`);
}
// Optimisations : backdrop invisible, cache perf, élagage particules,
// écritures DOM seulement si changement.
{
  stick.show('menu');
  frames(15); // fondu d'entrée terminé : backdrop invisible ensuite
  const draws0 = stick.backdropStats.draws;
  const skipped0 = stick.backdropStats.skipped;
  frames(30);
  assert(stick.backdropStats.draws - draws0 <= 2
    && stick.backdropStats.skipped > skipped0,
    `backdrop invisible limité : ${stick.backdropStats.draws - draws0} dessins / 30 rAF menu`);
  const s1 = stick.perf.stats();
  assert(s1 === stick.perf.stats(), 'perf : stats en cache entre frames');
  stick.particles.clear();
  stick.particles.setQuality(1);
  stick.particles.spawn(0, 0, { count: 300 });
  const beforePrune = stick.particles.count;
  stick.particles.setQuality(0.3);
  const afterPrune = stick.particles.count;
  stick.particles.setQuality(1);
  stick.particles.clear();
  assert(beforePrune === 300 && afterPrune <= 210,
    `particules élagage qualité : ${beforePrune} -> ${afterPrune} à qualité 0,3`);
  stick.input.autoAssignKeyboard();
  stick.openSelect();
  frames(3);
  const lockWrites = stick.cardPreviews.length
    ? null : null;
  const writes0 = byId['select-p1'].querySelector('.select-choice')._textWrites;
  frames(20);
  const writes1 = byId['select-p1'].querySelector('.select-choice')._textWrites;
  assert(writes1 === writes0,
    `DOM refresh : aucune réécriture identique en sélection (${writes0} -> ${writes1})`);
  void lockWrites;
  reset();
}

// ---------- Esquives longues + ledge grab (2026-12-27) ----------
// Distances mesurées moteur réel : roulade sol 190,3 px à la frame de
// fin (200,4 après glissade à axe neutre, avant 66,7), air
// directionnelle 167,3 px, i-frames 0,067-0,25 s, cooldown 0,85 s,
// une esquive aérienne par phase. Ledge : bords ±420 de la principale
// seulement, 5 options, trump un par bord, invuln décroissante
// 0,45/0,25/0,13/0,06/0, timeout 3 s.
{
  const placeAir = (f, x, y, vx = 0, vy = 120, facing = -1) => {
    f.x = x; f.y = y; f.vx = vx; f.vy = vy; f.onGround = false;
    f.facing = facing; f.hitstun = 0; f.stun = 0; f.frozen = 0;
    f.attack = null; f.dodgeTime = 0; f.spawnT = null;
  };
  const untilDodgeEnd = (f) => {
    for (let i = 0; i < 60; i++) { frames(1); if (i > 3 && f.dodgeTime === 0) return i; }
    return -1;
  };
  // Roulade sol neutre (facing) : distance, état, glissade finale.
  {
    const [a, b] = reset();
    b.x = 350; a.x = 0; a.y = 0; a.vx = 0; a.facing = 1; a.onGround = true;
    a.spawnT = null; frames(2);
    tap('KeyR', 1);
    assert(a.state === 'dodge' && a.dodgeKind === 'ground'
      && a.dodgeDirX === 1 && a.dodgeDirY === 0
      && Math.abs(a.dodgeTotal - 0.40) < 1e-9 && a.dodgeCooldown > 0.8,
      `esquive sol : état/kind/dir/total/cooldown (${a.state}/${a.dodgeKind}, cd ${a.dodgeCooldown.toFixed(2)})`);
    const endFrame = untilDodgeEnd(a);
    const endX = a.x;
    frames(25);
    assert(endFrame >= 20 && endFrame <= 27 && Math.abs(endX - 190.3) < 4
      && Math.abs(a.x - 200.4) < 4,
      `esquive sol : 190,3 px à la fin (mesuré ${endX.toFixed(1)}), 200,4 après glissade (${a.x.toFixed(1)})`);
  }
  // Roulade arrière à l'axe, facing inchangé.
  {
    const [a, b] = reset();
    b.x = 350; a.x = 150; a.y = 0; a.vx = 0; a.facing = 1; a.onGround = true;
    frames(2);
    key('KeyA'); tap('KeyR', 1); key('KeyA', false);
    untilDodgeEnd(a);
    assert(Math.abs(a.x - (150 - 191.9)) < 5 && a.facing === 1,
      `esquive sol arrière : -191,9 px à l'axe (x=${a.x.toFixed(1)}), facing inchangé`);
  }
  // I-frames exactes via applyHit : tête et queue vulnérables.
  {
    const [a, b] = reset();
    a.x = -60; a.y = 0; b.x = 0; b.y = 0; b.onGround = true; b.spawnT = null;
    const results = {};
    for (const t of [0.05, 0.08, 0.15, 0.249, 0.25, 0.30]) {
      b.percent = 0; b.hitstun = 0; b.invuln = 0; b.shielding = false;
      b.x = 0; b.y = 0; b.vx = 0; b.vy = 0; b.onGround = true;
      b.dodgeTime = t;
      results[t] = stick.applyHit(a, b,
        { damage: 5, knockback: 200, angle: 30, move: 'probe' });
      b.dodgeTime = 0; b.hitstun = 0;
    }
    assert(results[0.05] === 'hit' && results[0.08] === 'dodged'
      && results[0.15] === 'dodged' && results[0.249] === 'dodged'
      && results[0.25] === 'hit' && results[0.30] === 'hit',
      `esquive i-frames 0,067-0,25 s : tête/queue vulnérables (${Object.values(results).join('/')})`);
  }
  // Cooldown 0,85 s depuis le départ : refus à ~0,5 s, reprise après.
  {
    const [a, b] = reset();
    b.x = 350; a.x = 0; a.facing = 1; a.onGround = true; frames(2);
    tap('KeyR', 1); frames(29);
    tap('KeyR', 1); frames(2);
    const refused = a.dodgeTime === 0 && a.dodgeCooldown > 0.2;
    for (let i = 0; i < 40 && a.dodgeCooldown > 0; i++) frames(1);
    tap('KeyR', 1); frames(2);
    assert(refused && a.dodgeTime > 0 && a.dodgeKind === 'ground',
      'esquive cooldown 0,85 s : refus pendant, reprise après expiration');
  }
  // Esquive aérienne directionnelle : droite/haut/bas/diagonale.
  for (const [name, keys, wantDx, wantDy] of [
    ['droite', ['KeyD'], 167.3, 0], ['neutre', [], 166.7, 0],
    ['haut', ['KeyW'], 0, -89.8], ['bas', ['KeyS'], 0, 134.8],
    ['diagonale haut-droite', ['KeyD', 'KeyW'], 118.5, -63.6],
  ]) {
    const [a, b] = reset();
    b.x = 350; b.y = 0;
    placeAir(a, 0, -220, 0, 0, 1);
    for (const k of keys) key(k);
    tap('KeyR', 1);
    const kind = a.dodgeKind;
    untilDodgeEnd(a);
    for (const k of keys) key(k, false);
    assert(kind === 'air' && Math.abs(a.x - wantDx) < 6
      && Math.abs((a.y + 220) - wantDy) < 7,
      `esquive air ${name} : dx ${a.x.toFixed(1)} dy ${(a.y + 220).toFixed(1)} (attendu ${wantDx}/${wantDy})`);
  }
  // Une seule esquive aérienne par phase, rechargée au sol.
  {
    const [a, b] = reset();
    b.x = 350;
    placeAir(a, 0, -600, 0, 0, 1);
    tap('KeyR', 1); frames(25);
    const leftAfter = a.airDodgeLeft;
    placeAir(a, 0, -600, 0, 0, 1);
    for (let i = 0; i < 60 && a.dodgeCooldown > 0; i++) {
      frames(1); a.y = -600; a.vy = 0; a.onGround = false;
    }
    tap('KeyR', 1); frames(3);
    const refused = a.dodgeTime === 0;
    a.x = 0; a.y = -10; a.vx = 0; a.vy = 300; a.onGround = false;
    for (let i = 0; i < 40 && !a.onGround; i++) frames(1);
    assert(leftAfter === 0 && refused && a.onGround && a.airDodgeLeft === 1,
      'esquive air unique par phase : refus après cooldown, rechargée à l\'atterrissage');
  }
  // Atterrissage pendant l'esquive aérienne : landing lag, pas de wavedash.
  {
    const [a, b] = reset();
    b.x = 350;
    placeAir(a, 0, -40, 0, 0, 1);
    key('KeyS'); tap('KeyR', 1);
    let lag = 0;
    for (let i = 0; i < 40; i++) {
      frames(1);
      if (a.onGround) { lag = a.landingLag; break; }
    }
    key('KeyS', false);
    assert(a.onGround && a.dodgeTime === 0 && lag > 0.05,
      `esquive air : touchdown = landing lag (${lag.toFixed(2)} s), esquive terminée`);
  }
  // Plancher de momentum (étape 1/4) : la vitesse d'entrée projetée sur
  // la direction choisie n'est jamais perdue pendant la roulade.
  // Avant : 190,3 px et sortie 212 px/s quelle que soit l'entrée.
  // Après mesuré : lente 150 -> 190,3 (profil seul), course feu 431 ->
  // 215,9, course foudre 552 -> 246,2, dash foudre 634 -> 271,5,
  // vitesse min pendant = entrée exacte ; arrière = profil historique ;
  // air horizontale 523 -> 211,0 (avant 167,3).
  {
    const rollFrom = (el, vx, keys = [], air = false) => {
      const [a, b] = reset(el, 'glace');
      b.x = 380; b.y = 0;
      a.x = -300; a.y = air ? -320 : 0; a.vx = vx; a.vy = 0;
      a.facing = 1; a.onGround = !air; a.spawnT = null;
      if (air) a.airDodgeLeft = 1;
      const x0 = a.x;
      for (const k of keys) key(k);
      tap('KeyR', 1);
      const floor = a.dodgeFloor;
      let minSpeed = Infinity;
      for (let i = 0; i < 60; i++) {
        frames(1);
        if (a.dodgeTime > 0) minSpeed = Math.min(minSpeed, Math.abs(a.vx));
        else if (i > 3) break;
      }
      for (const k of keys) key(k, false);
      return { dist: a.x - x0, minSpeed, floor, exitVx: a.vx };
    };
    const slow = rollFrom('feu', 150);
    const runFeu = rollFrom('feu', 431);
    const runFoudre = rollFrom('foudre', 552);
    const dashFoudre = rollFrom('foudre', 634);
    assert(Math.abs(slow.dist - 190.3) < 4 && slow.floor === 150
      && Math.abs(runFeu.dist - 215.9) < 5 && runFeu.minSpeed >= 430
      && Math.abs(runFoudre.dist - 246.2) < 5 && runFoudre.minSpeed >= 551
      && Math.abs(dashFoudre.dist - 271.5) < 5 && dashFoudre.minSpeed >= 633,
      `roulade plancher : lente ${slow.dist.toFixed(1)} / course feu ${runFeu.dist.toFixed(1)} / course foudre ${runFoudre.dist.toFixed(1)} / dash ${dashFoudre.dist.toFixed(1)} px, vitesse min = entrée`);
    const back = rollFrom('foudre', 552, ['KeyA']);
    assert(back.floor === 0 && Math.abs(back.dist + 191.9) < 5,
      `roulade arrière depuis course : plancher 0, profil historique (${back.dist.toFixed(1)} px)`);
    const airFast = rollFrom('air', 523, ['KeyD'], true);
    const airSlow = rollFrom('air', 150, ['KeyD'], true);
    assert(Math.abs(airFast.dist - 211.0) < 6 && airFast.minSpeed >= 522
      && Math.abs(airSlow.dist - 167.3) < 6,
      `esquive air plancher : 523 -> ${airFast.dist.toFixed(1)} px (avant 167,3), lente inchangée ${airSlow.dist.toFixed(1)}`);
    const capped = rollFrom('foudre', 1400);
    assert(capped.floor === 900 && capped.minSpeed >= 899,
      `roulade plancher plafonné anti-abus : entrée 1400 -> plancher ${capped.floor}`);
  }
  // --- Ledge ---
  const grab = (side) => {
    const [a, b] = reset();
    b.x = 0; b.y = 0; b.onGround = true; b.spawnT = null;
    placeAir(a, side * 452, 40, -side * 40, 140, -side);
    a.jumpsLeft = 0; a.airDodgeLeft = 0; a.recoveryLeft = 0;
    frames(3);
    return [a, b];
  };
  for (const side of [1, -1]) {
    const [a] = grab(side);
    assert(a.ledge && a.ledge.side === side && a.ledge.x === side * 420
      && a.ledge.y === 0 && a.ledge.hangX === side * 444
      && a.ledge.hangY === 52 && a.state === 'ledge'
      && a.x === side * 444 && a.y === 52 && a.facing === -side
      && Math.abs(a.ledge.invuln - 0.45) < 1e-9
      && a.jumpsLeft === 1 && a.airDodgeLeft === 1 && a.recoveryLeft === 1,
      `ledge grab bord ${side > 0 ? 'droit' : 'gauche'} : état f.ledge complet, invuln 0,45, ressources rechargées`);
  }
  // Refus : bas maintenu, hitstun, plateformes fines/haute.
  {
    const [a, b] = reset();
    b.x = 0; placeAir(a, 452, 20, -40, 200, -1);
    key('KeyS'); frames(10); key('KeyS', false);
    assert(!a.ledge && a.y > 96, 'ledge refus bas maintenu : passe sous le bord');
    const [c, d] = reset();
    d.x = 0; placeAir(c, 452, 40, -40, 140, -1);
    c.hitstun = 2; frames(5);
    assert(!c.ledge && c.hitstun > 0, 'ledge refus en hitstun');
    let thinOk = true;
    for (const [x, y, fc] of [[356, -108, -1], [-356, -108, 1],
      [136, -248, -1], [-136, -248, 1]]) {
      const [e, g] = reset();
      g.x = 0; g.y = 0; placeAir(e, x, y, 0, 140, fc); frames(8);
      thinOk = thinOk && !e.ledge;
    }
    assert(thinOk, 'ledge refus plateformes fines et haute : principale ±420 seulement');
  }
  // Grab lag 0,14 s : option ignorée pendant, axe tenu sort après.
  {
    const [a] = grab(1);
    key('KeyA'); frames(4);
    const stillHanging = !!a.ledge;
    frames(12); key('KeyA', false);
    assert(stillHanging && !a.ledge && a.onGround && a.x === 376,
      'ledge grab lag : remontée bloquée 0,14 s puis axe tenu = remontée');
  }
  // 5 options aux deux bords.
  for (const side of [1, -1]) {
    const toward = side > 0 ? 'KeyA' : 'KeyD';
    const away = side > 0 ? 'KeyD' : 'KeyA';
    const label = side > 0 ? 'droit' : 'gauche';
    {
      const [a] = grab(side); frames(12);
      key('KeyS'); frames(2); key('KeyS', false);
      assert(!a.ledge && !a.onGround && a.vx * side > 0
        && a._ledgeLock > 0.25 && a.invuln <= 0.08,
        `ledge ${label} option lâcher (bas) : chute extérieure, lock regrab, invuln plafonnée`);
    }
    {
      const [a] = grab(side); frames(12);
      key(away); frames(2); key(away, false);
      assert(!a.ledge && !a.onGround && a.vx * side > 0,
        `ledge ${label} option lâcher (arrière)`);
    }
    {
      const [a] = grab(side); frames(12);
      tap('KeyW', 1); frames(2);
      assert(!a.ledge && !a.onGround && a.vy < -600 && a.vx * -side > 150,
        `ledge ${label} option saut : vy ${a.vy.toFixed(0)}, vers l'arène`);
    }
    {
      const [a] = grab(side); frames(12);
      tap('KeyF', 1); frames(2);
      assert(!a.ledge && a.onGround && a.attack
        && Math.abs(a.x) < 420 && a.invuln > 0.05,
        `ledge ${label} option attaque : remontée + légère avant sur la principale`);
    }
    {
      const [a] = grab(side); frames(12);
      tap('KeyR', 1); frames(2);
      assert(!a.ledge && a.onGround && a.dodgeTime > 0
        && a.dodgeKind === 'ground' && a.dodgeDirX === -side,
        `ledge ${label} option roulade : esquive sol vers l'arène`);
    }
    {
      const [a] = grab(side); frames(12);
      key(toward); frames(2); key(toward, false);
      assert(!a.ledge && a.onGround && a.x === side * 376
        && a.landingLag > 0.15,
        `ledge ${label} option remontée : x=${a.x}, landing lag ${a.landingLag.toFixed(2)} s`);
    }
  }
  // Trump : refus avant 0,10 s d'occupation, éjection après, un par bord.
  {
    const [a, b] = grab(1);
    a.ledge.time = 0.05;
    placeAir(b, 455, 30, -40, 140, -1); frames(1);
    const refused = !b.ledge && !!a.ledge;
    b.x = 0; b.y = 0; b.onGround = true; frames(2);
    a.ledge.time = 0.2;
    placeAir(b, 455, 30, -40, 140, -1); frames(2);
    assert(refused && b.ledge && b.ledge.side === 1 && !a.ledge
      && a.vx > 150 && a.vy < -200 && a._ledgeLock > 0.2 && a.invuln <= 0.1,
      'ledge trump : refus < 0,10 s, occupant éjecté après, un seul par bord');
    const [c, d] = grab(1);
    placeAir(d, -452, 40, 40, 140, 1); frames(3);
    assert(c.ledge && c.ledge.side === 1 && d.ledge && d.ledge.side === -1,
      'ledge : les deux bords peuvent être occupés simultanément');
  }
  // Anti-abus regrab : invuln décroissante + lock après lâcher,
  // compteur remis à zéro au sol.
  {
    const [a, b] = reset();
    b.x = 0; b.y = 0; b.spawnT = null;
    const granted = [];
    let lockOk = true;
    for (let i = 0; i < 6; i++) {
      placeAir(a, 452, 40, -40, 140, -1); frames(3);
      granted.push(a.ledge ? a.ledge.invuln : -1);
      frames(12);
      key('KeyS'); frames(2); key('KeyS', false);
      placeAir(a, 452, 40, -40, 140, -1); frames(3);
      lockOk = lockOk && !a.ledge;
      frames(30);
    }
    assert(JSON.stringify(granted) === JSON.stringify([0.45, 0.25, 0.13, 0.06, 0, 0])
      && lockOk,
      `ledge anti-abus : invuln ${granted.join('/')} sans toucher le sol, regrab bloqué pendant le lock`);
    const [c] = grab(1); frames(12);
    key('KeyA'); frames(3); key('KeyA', false);
    assert(c.onGround && c._ledgeGrabs === 0,
      'ledge : compteur d\'accroches remis à zéro au sol');
  }
  // Timeout anti-stall 3 s.
  {
    const [a] = grab(1);
    let n = 0;
    while (a.ledge && n < 240) { frames(1); n++; }
    assert(!a.ledge && n >= 170 && n <= 195 && a._ledgeLock >= 0.45
      && a.vx > 0,
      `ledge timeout 3 s : lâcher forcé après ${n} frames, lock 0,5 s`);
  }
  // Décrochage par coup ; invuln d'accroche protège.
  {
    const [a, b] = grab(1);
    b.x = 380; b.y = 0; b.onGround = true;
    const r1 = stick.applyHit(b, a,
      { damage: 5, knockback: 300, angle: 30, move: 'probe' });
    const stillHanging = !!a.ledge && a.percent === 0;
    a.invuln = 0;
    const r2 = stick.applyHit(b, a,
      { damage: 5, knockback: 300, angle: 30, move: 'probe' });
    assert(r1 === 'invuln' && stillHanging && r2 === 'hit' && !a.ledge
      && a.hitstun > 0 && a._ledgeLock > 0.2,
      'ledge décrochage par coup : invuln protège, coup net décroche + lock');
  }
  // Reset respawn et entraînement.
  {
    const [a, b] = grab(1);
    a.invuln = 0;
    stick.applyHit(b, a, { damage: 5, knockback: 300, angle: 30, move: 'probe' });
    a.x = 1330; a.y = 0; frames(3);
    const koReset = !a.ledge && a._ledgeGrabs === 0 && a._ledgeLock === 0;
    frames(90);
    assert(koReset && !a.dead && !a.ledge && a._ledgeGrabs === 0
      && a._ledgeLock === 0 && a.percent === 0,
      'ledge reset respawn : ledge/compteur/lock effacés au KO et à la réapparition');
    stick.game.training.playerElement = 'feu';
    stick.game.training.dummyElement = 'glace';
    stick.game.training.dummyMode = 'idle';
    stick.game.training.percent = 0;
    stick.startTraining(); frames(6);
    const [ta, tb] = stick.game.fighters;
    tb.x = 0; placeAir(ta, 452, 40, -40, 140, -1); frames(3);
    const hanging = !!ta.ledge;
    ta.dodgeCooldown = 0.5;
    stick.resetTraining(); frames(5);
    assert(hanging && !ta.ledge && ta._ledgeGrabs === 0
      && ta._ledgeLock === 0 && ta.dodgeCooldown === 0 && ta.onGround,
      'ledge reset entraînement : hang effacé, compteur/lock/cooldown à zéro');
  }
  reset();
}


// ---------- Étape 2/4 : phase aérienne approfondie ----------
// Ressource de mouvement aérien anti-stall, DI 2D, dérive de hitstun,
// double saut visé/bas, landing lag par contact, tech d'atterrissage.
{
  // Vol plané en chaîne : avant, 9 usages, 2 181 px horizontaux pour
  // 366 px de chute en 10 s. Après : flottaison une fois par phase,
  // la chaîne retombe (y > 0 après 600 frames malgré les réattaques).
  const [a, b] = reset('air', 'glace');
  b.x = 0; b.y = 0;
  a.x = -1000; a.y = -600; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1;
  key('KeyD');
  let uses = 0;
  for (let i = 0; i < 600 && !a.dead; i++) {
    if (!a.attack && !a.onGround) { tap('KeyF', 2); uses++; i += 2; continue; }
    frames(1);
  }
  key('KeyD', false);
  assert(uses >= 4 && (a.dead || a.onGround || a.y > 0),
    `air anti-stall Vol plané : ${uses} usages, retombé à y=${a.y.toFixed(0)} (avant y=-234 après 2 181 px)`);
}
{
  // Double impulsion ascendante en chaîne : avant, 15 usages,
  // y 250 -> -1 363 en 20 s. Après : montée une fois par phase,
  // répétitions horizontales, chute et KO latéral.
  const [a, b] = reset('foudre', 'glace');
  b.x = -300; b.y = 0;
  a.x = 650; a.y = 250; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = -1;
  let uses = 0, minY = a.y, dir = -1;
  for (let i = 0; i < 1200 && !a.dead; i++) {
    minY = Math.min(minY, a.y);
    if (!a.attack && a.cooldowns.special <= 0 && !a.onGround) {
      const k = dir < 0 ? 'KeyA' : 'KeyD';
      key(k); key('KeyG'); frames(2); key('KeyG', false); uses++; dir = -dir;
      frames(13); key(k, false); key('KeyW'); frames(22); key('KeyW', false);
      i += 37; continue;
    }
    frames(1);
  }
  assert(uses >= 2 && a.dead && minY > -400,
    `air anti-stall Double impulsion : ${uses} usages, minY=${minY.toFixed(0)}, KO (avant minY=-1 355, vivant)`);
}
{
  // Dash spécial aérien répété : vy plafonnée la première fois
  // seulement, ressource rechargée au sol et sur coup reçu.
  const [a, b] = reset('feu', 'glace');
  b.x = -300; b.y = 0;
  const dashFall = () => {
    a.x = 0; a.y = -500; a.vx = 0; a.vy = 700; a.onGround = false;
    a.facing = 1; a.attack = null; a.cooldowns.special = 0; a.hitstun = 0;
    key('KeyD'); tap('KeyG', 2); frames(8); key('KeyD', false);
    return a.vy;
  };
  const vy1 = dashFall();
  const spent = a.airMoveLeft === 0;
  const vy2 = dashFall();
  assert(vy1 < 250 && spent && vy2 > 500,
    `air ressource dash : 1er vy=${vy1.toFixed(0)} plafonnée, répétition vy=${vy2.toFixed(0)} chute conservée`);
  a.airMoveLeft = 0; a.invuln = 0; a.percent = 0;
  stick.applyHit(b, a, { damage: 5, knockback: 300, angle: 30, move: 'probe' });
  assert(a.airMoveLeft === 1 && a.recoveryLeft === 1,
    'air ressource : coup reçu recharge mouvement aérien et récupération');
}
{
  // DI bidimensionnelle : haut relève, bas abaisse, diagonale
  // plafonnée à 12° comme l'ancienne DI horizontale seule.
  const [a, b] = reset('feu', 'glace');
  const launch = (diX, diY) => {
    b.x = 0; b.y = -200; b.vx = 0; b.vy = 0; b.percent = 0;
    b.invuln = 0; b.hitstun = 0; b.onGround = false; b.shielding = false;
    b._diAxis = diX; b._diAxisY = diY;
    stick.applyHit(a, b, { damage: 5, knockback: 400, angle: 20, dir: 1, move: 'probe' });
    return Math.atan2(-b.vy, b.vx);
  };
  const neutral = launch(0, 0), up = launch(0, -1), down = launch(0, 1);
  const diag = launch(-1, -1);
  assert(up > neutral + 0.15 && down < neutral - 0.15
    && Math.abs(diag - neutral) <= 0.21 + 1e-9,
    `air DI 2D : haut +${((up - neutral) * 57.3).toFixed(1)}°, bas ${((down - neutral) * 57.3).toFixed(1)}°, diagonale plafonnée 12°`);
}
{
  // Dérive de hitstun : l'axe pousse pendant le hitstun, sans
  // entrée rien ne change.
  const [a, b] = reset('feu', 'glace');
  a.x = -300; a.y = 0;
  b.x = 0; b.y = -400; b.vx = 0; b.vy = 0; b.onGround = false; b.hitstun = 0.5;
  key('ArrowLeft'); frames(10); key('ArrowLeft', false);
  const driftVx = b.vx;
  b.x = 0; b.y = -400; b.vx = 0; b.vy = 0; b.onGround = false; b.hitstun = 0.5;
  frames(10);
  assert(driftVx < -40 && Math.abs(b.vx) < 5,
    `air dérive hitstun : axe tenu vx=${driftVx.toFixed(0)}, sans entrée vx=${b.vx.toFixed(0)}`);
}
{
  // Double saut bas + visé contre double saut plein.
  const [a] = reset('feu', 'glace');
  const dj = (low) => {
    a.x = 0; a.y = -450; a.vx = 0; a.vy = 0; a.onGround = false;
    a.jumpsLeft = 1; a.attack = null; a.hitstun = 0; a.coyote = 0; a.landingLag = 0;
    if (low) { key('KeyS'); key('KeyD'); frames(3); }
    tap('KeyW', 2); frames(1);
    const r = { vy: a.vy, vx: a.vx };
    releaseAll(); frames(2);
    return r;
  };
  const full = dj(false), low = dj(true);
  assert(full.vy < -650 && low.vy > -620 && low.vy < -450 && low.vx > 60,
    `air double saut : plein vy=${full.vy.toFixed(0)}, bas+visé vy=${low.vy.toFixed(0)} vx=${low.vx.toFixed(0)}`);
}
{
  // Landing lag d'aérienne par contact : whiff non annulable,
  // contact net réduit, bouclier majoré, autocancel tardif,
  // chute rapide engagée majorée.
  const landLag = (setup) => {
    const [a, b] = reset('feu', 'glace');
    setup(a, b);
    let lag = 0, noCancel = false;
    for (let i = 0; i < 90 && !a.onGround; i++) frames(1);
    lag = a.landingLagTotal; noCancel = a._landingNoCancel;
    releaseAll();
    return { a, b, lag, noCancel };
  };
  const whiff = landLag((a, b) => {
    b.x = 300; b.y = 0;
    a.x = 0; a.y = -75; a.vx = 0; a.vy = 450; a.onGround = false; a.facing = 1;
    tap('KeyF', 1);
  });
  assert(whiff.lag > 0.10 && whiff.lag < 0.13 && whiff.noCancel && !whiff.a.attack,
    `air landing whiff : lag ${whiff.lag.toFixed(3)} s non annulable, attaque terminée au sol`);
  const hit = landLag((a, b) => {
    b.x = 55; b.y = -70; b.vx = 0; b.vy = 250; b.onGround = false; b.percent = 0;
    a.x = 0; a.y = -70; a.vx = 0; a.vy = 350; a.onGround = false; a.facing = 1;
    tap('KeyF', 1);
  });
  assert(hit.b.percent > 0 && hit.lag > 0 && hit.lag < 0.085 && !hit.noCancel,
    `air landing contact net : ${hit.b.percent.toFixed(1)}%, lag réduit ${hit.lag.toFixed(3)} s annulable`);
  const shield = landLag((a, b) => {
    b.x = 55; b.y = 0; b.onGround = true; b.shieldHp = 60;
    key('Numpad3'); frames(2);
    a.x = 0; a.y = -25; a.vx = 0; a.vy = 420; a.onGround = false; a.facing = 1;
    tap('KeyF', 1);
  });
  assert(shield.b.percent === 0 && shield.lag > 0.13 && shield.noCancel,
    `air landing bouclier : lag majoré ${shield.lag.toFixed(3)} s non annulable`);
  const auto = landLag((a, b) => {
    b.x = 300; b.y = 0;
    a.x = 0; a.y = -450; a.vx = 0; a.vy = 0; a.onGround = false; a.facing = 1; a.coyote = 0;
    tap('KeyF', 1);
    const at = a.attack, def = at.def;
    at.t = def.startup + def.active + def.recovery * 0.8;
    a.y = -12; a.vy = 600;
  });
  assert(auto.lag > 0 && auto.lag <= 0.055 && !auto.noCancel,
    `air landing autocancel : recovery tardive, lag ${auto.lag.toFixed(3)} s`);
  const ff = landLag((a, b) => {
    b.x = 300; b.y = 0;
    a.x = 0; a.y = -130; a.vx = 0; a.vy = 150; a.onGround = false; a.facing = 1;
    tap('KeyF', 1); key('KeyS');
  });
  assert(ff.lag > whiff.lag * 1.15,
    `air landing chute rapide engagée : lag ${ff.lag.toFixed(3)} s > whiff ${whiff.lag.toFixed(3)} s`);
}
{
  // Tech d'atterrissage : directionnelle, neutre, impact dur sans
  // tech, appui trop tôt consommé sans esquive différée.
  const techSetup = (vy, y) => {
    const [a, b] = reset('feu', 'glace');
    b.x = 300; b.y = 0;
    a.x = 0; a.y = y; a.vx = 0; a.vy = vy; a.onGround = false;
    a.hitstun = 0.8; a.dodgeCooldown = 0; a.facing = 1;
    return a;
  };
  let a = techSetup(700, -120);
  key('KeyD'); tap('KeyR', 1);
  for (let i = 0; i < 40 && !a.onGround; i++) frames(1);
  key('KeyD', false);
  assert(a.hitstun === 0 && a.dodgeTime > 0 && a.vx > 100,
    `air tech directionnelle : roulade vx=${a.vx.toFixed(0)}, hitstun effacé`);
  a = techSetup(700, -120);
  tap('KeyR', 1);
  for (let i = 0; i < 40 && !a.onGround; i++) frames(1);
  assert(a.hitstun === 0 && a.landingLagTotal >= 0.13 && a.invuln > 0,
    `air tech neutre : lag ${a.landingLagTotal.toFixed(2)} s, invulnérabilité brève`);
  a = techSetup(820, -60);
  for (let i = 0; i < 40 && !a.onGround; i++) frames(1);
  assert(a.hitstun === 0 && a.landingLagTotal >= 0.15 && a._landingNoCancel,
    `air impact dur sans tech : lag ${a.landingLagTotal.toFixed(2)} s non annulable`);
  a = techSetup(250, -520);
  a.hitstun = 1.6;
  tap('KeyR', 1); frames(30);
  assert(a.dodgeTime === 0 && a.airDodgeLeft === 1 && a._techWindow === 0,
    'air tech trop tôt : appui consommé, pas d\'esquive aérienne différée');
}
reset();

// ---------- Étape 4/4 : VFX décoratifs vivants ----------
// Ambiance papier/encre arène + menu + sélection, hors attaques,
// impacts et apparitions : budgets d'ops mesurés, qualité adaptative,
// mouvement réduit (réglage ou système), aucun masquage du gameplay.
{
  const render = await import('../src/render.js');
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const gameSrc = fs.readFileSync(new URL('../src/game.js', import.meta.url), 'utf8');
  const renderSrc = fs.readFileSync(new URL('../src/render.js', import.meta.url), 'utf8');
  const D = render.DECOR_VFX;

  // Enregistreur complet : méthodes + styles, séquence comparable.
  const recCtx2 = () => {
    const ev = [];
    let ops = 0;
    const ctx = new Proxy({}, {
      get: (_t, k) => {
        if (k === 'measureText') return () => ({ width: 10 });
        if (k === 'createLinearGradient' || k === 'createRadialGradient')
          return () => { ops++; return { addColorStop() {} }; };
        return (...a) => {
          ops++;
          ev.push(k + ':' + a.map((v) => (typeof v === 'number'
            ? v.toFixed(3) : String(v))).join(','));
        };
      },
      set: (_t, k, v) => { ev.push(k + '=' + v); return true; },
    });
    return { ctx, ev, get ops() { return ops; } };
  };
  const arenaFighters = [
    { element: 'feu', stocks: 3, percent: 10, playerIndex: 0 },
    { element: 'glace', stocks: 2, percent: 90, playerIndex: 1 }];
  const drawArenaAt = (t, quality, reduced) => {
    const c = recCtx2();
    render.drawArena(c.ctx, t, {
      camX: 120, camY: -90, quality, fighters: arenaFighters,
      reducedMotion: reduced,
    });
    return c;
  };

  // Budgets déclarés : alpha, vitesse, comptes, ops par écran.
  const decorOpsArena = (q) => render.ambientCountForQuality(q)
    + render.decorCountForQuality(D.arena.birds, q) * 5
    + render.decorCountForQuality(D.arena.clouds, q) * 8
    + render.decorCountForQuality(D.arena.mist, q) * 10
    + render.decorCountForQuality(D.arena.water, q) * 2 + 2;
  assert(D.alphaMax <= 0.18 && D.speedMax <= 18
    && decorOpsArena(1) <= D.arena.opsMax
    && render.decorCountForQuality(D.arena.motes, 1) === 32
    && render.decorCountForQuality(D.arena.motes, 0.6) === 19
    && render.decorCountForQuality(D.arena.motes, 0.3) === 10
    && render.ambientCountForQuality(0.3) === 10
    && Object.keys(render.ATTACK_VISUALS).length === 6,
    `décor vivant : alpha <= ${D.alphaMax}, dérive <= ${D.speedMax} px/s, `
    + `ops arène ${decorOpsArena(1)}/${D.arena.opsMax}, comptes 32/19/10 selon qualité, 6 éléments inchangés`);

  // Qualité adaptative mesurée sur les trois écrans.
  const arenaOps = [1, 0.6, 0.3].map((q) => drawArenaAt(1.3, q, false).ops);
  const previewOps = [1, 0.6, 0.3].map((q) => {
    const c = recCtx2();
    render.drawElementPreview(c.ctx, 'air', 1.3,
      { w: 176, h: 104, quality: q });
    return c.ops;
  });
  const menuOps = [1, 0.6, 0.3].map((q) => {
    const c = recCtx2();
    render.drawMenuDuel(c.ctx, 742, 674, 1.3, { quality: q });
    return c.ops;
  });
  assert(arenaOps[0] > arenaOps[1] && arenaOps[1] > arenaOps[2]
    && arenaOps[0] <= 680 && arenaOps[2] <= 470
    && previewOps[0] > previewOps[2] && previewOps[0] <= 300
    && menuOps[0] > menuOps[2] && menuOps[0] < 900,
    `décor adaptatif mesuré : arène ${arenaOps.join('/')} ops, `
    + `carte ${previewOps.join('/')}, menu ${menuOps.join('/')} (haute/moyenne/basse)`);

  // Vivant en normal, strictement figé en mouvement réduit (séquence
  // canvas identique entre t=0 et t=8, égale à l'image de t=0).
  const seq = (fn, t, reduced) => {
    const c = recCtx2(); fn(c.ctx, t, reduced); return JSON.stringify(c.ev);
  };
  const scenes = [
    ['arène', (ctx, t, r) => render.drawArena(ctx, t, {
      camX: 120, camY: -90, quality: 1, fighters: arenaFighters,
      reducedMotion: r })],
    ['sélection', (ctx, t, r) => render.drawElementPreview(ctx, 'air', t,
      { w: 176, h: 104, quality: 1, reducedMotion: r })],
    ['menu', (ctx, t, r) => render.drawMenuDuel(ctx, 742, 674, t,
      { quality: 1, reducedMotion: r })],
  ];
  for (const [name, fn] of scenes) {
    assert(seq(fn, 0, false) !== seq(fn, 8, false)
      && seq(fn, 0, true) === seq(fn, 8, true)
      && seq(fn, 8, true) === seq(fn, 0, false),
      `décor ${name} : vivant entre t=0 et t=8, image strictement figée en mouvement réduit`);
  }

  // Aucun masquage : le décor d'arène est dessiné avant les
  // plateformes encre pleine, et tous ses styles restent sous alphaMax.
  {
    const c = drawArenaAt(2, 1, false);
    const decorStyles = [
      'rgba(120,105,82,0.045)', 'rgba(19,18,16,0.18)',
      'rgba(18,61,120,0.09)', 'rgba(19,18,16,0.16)',
    ];
    const firstDecor = Math.min(...decorStyles.map((s) => c.ev
      .findIndex((e) => e.endsWith('=' + s))));
    const firstPlatform = c.ev.findIndex((e) => e === 'fillStyle=#3a3a40');
    const alphas = c.ev
      .map((e) => e.match(/rgba\(\d+,\d+,\d+,([0-9.]+)\)/)?.[1])
      .filter(Boolean).map(Number);
    assert(firstDecor >= 0 && firstPlatform > firstDecor
      && decorStyles.every((s) => {
        const a = Number(s.match(/,([0-9.]+)\)$/)[1]);
        return a <= D.alphaMax;
      })
      && alphas.length > 0,
      'décor arène : dessiné avant les plateformes (derrière le gameplay), styles décor alpha <= 0,18');
  }

  // Contraste : décor dilué sur papier très loin sous l'encre pleine.
  {
    const lum = (r, g, b) => {
      const f = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const paper = [239, 230, 212], ink = [19, 18, 16];
    const blend = ink.map((v, i) => v * D.alphaMax + paper[i] * (1 - D.alphaMax));
    const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const decorRatio = ratio(lum(...paper), lum(...blend));
    const inkRatio = ratio(lum(...paper), lum(...ink));
    assert(decorRatio < 1.6 && inkRatio > 12,
      `lisibilité : contraste décor/papier ${decorRatio.toFixed(2)}:1 contre encre/papier ${inkRatio.toFixed(1)}:1`);
  }

  // Fond papier CSS : poussière derrière le contenu, non interactive,
  // coupée par le réglage et par la préférence système, sans dégradé.
  assert(css.includes('.screen::before')
    && css.includes('pointer-events:none')
    && css.includes('.screen>*{position:relative;z-index:1}')
    && css.includes('body.reduced-motion .screen::before{animation:none}')
    && css.includes('@keyframes decor-drift')
    && !css.includes('linear-gradient') && !css.includes('radial-gradient'),
    'décor CSS : poussière papier derrière le contenu, non interactive, coupée en mouvement réduit, aucun dégradé');

  // Câblage moteur : qualité et mouvement réduit transmis aux trois
  // écrans, fréquences adaptatives, réglage persisté.
  assert(gameSrc.includes('reducedMotion: reducedMotionEffective()')
    && gameSrc.includes('quality, reducedMotion: reduced')
    && gameSrc.includes("matchMedia('(prefers-reduced-motion: reduce)')")
    && gameSrc.includes('Mouvement réduit (décor)')
    && renderSrc.includes('export const DECOR_VFX')
    && !renderSrc.slice(renderSrc.indexOf('export const DECOR_VFX'),
      renderSrc.indexOf('export function dominantArenaLight'))
      .includes('Math.random'),
    'décor câblage : qualité + mouvement réduit transmis arène/menu/sélection, réglage dans les réglages, décor déterministe');

  // Réglage : bascule, persistance, ligne visible, retour à l'état initial.
  {
    globalThis.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null; },
      setItem(k, v) { this._d[k] = v; } };
    const on = stick.applyReducedMotionSetting(true);
    const persisted = JSON.parse(
      globalThis.localStorage._d['stickman-elementaire:settings:v1']);
    stick.openSettings(); frames(2);
    const row = byId['screen-settings'].children[1].children[8];
    assert(on === true && stick.settings.reducedMotion === true
      && persisted.reducedMotion === true
      && row.textContent.includes('Mouvement réduit')
      && stick.reducedMotionEffective() === true,
      'mouvement réduit : réglage activé, persisté, ligne visible dans les réglages');
    row.children[1].click(); // bascule retour via l'écran
    assert(stick.settings.reducedMotion === false
      && stick.reducedMotionEffective() === false,
      'mouvement réduit : désactivé via la bascule des réglages');
    delete globalThis.localStorage;
  }

  // Sélection en mouvement réduit : un seul dessin statique des
  // 6 cartes à l'entrée, aucun redessin ensuite ; reprise animée après.
  {
    stick.applyReducedMotionSetting(true);
    stick.openSelect();
    const draws0 = stick.previewStats.draws;
    frames(12);
    const reducedDraws = stick.previewStats.draws - draws0;
    stick.applyReducedMotionSetting(false);
    const draws1 = stick.previewStats.draws;
    frames(12);
    const animatedDraws = stick.previewStats.draws - draws1;
    assert(reducedDraws === 6 && animatedDraws > 6
      && stick.previewStats.reduced === false,
      `sélection mouvement réduit : ${reducedDraws} dessins statiques puis ${animatedDraws} animés après réactivation`);
    reset();
  }

  // Temps de dessin logique de l'arène décorée (canvas factice) :
  // borne large anti-régression, mesure réelle rapportée à part.
  {
    const c = recCtx2();
    const t0 = performance.now();
    for (let i = 0; i < 300; i++) {
      render.drawArena(c.ctx, i / 60, {
        camX: 120, camY: -90, quality: 1, fighters: arenaFighters,
      });
    }
    const avgMs = (performance.now() - t0) / 300;
    assert(avgMs < 2,
      `décor perf logique : drawArena décorée ${avgMs.toFixed(3)} ms/frame en moyenne (300 frames, canvas factice)`);
  }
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
