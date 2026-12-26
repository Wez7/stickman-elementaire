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
// 600 frames de combat chaotique sans plantage
const codes = ['KeyA', 'KeyD', 'KeyW', 'KeyF', 'KeyG', 'KeyH', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Numpad1', 'Numpad2'];
for (let i = 0; i < 600; i++) {
  if (i % 17 === 0) { const c = codes[(i / 17 | 0) % codes.length]; key(c); setTimeout(() => key(c, false), 0); key(c, false); }
  frames(1);
}
assert(stick.game.fighters.every(f => Number.isFinite(f.x) && Number.isFinite(f.y) && Number.isFinite(f.percent)),
  '600 frames chaotiques sans NaN ni plantage');
console.log('SMOKE TEST COMPLET : OK');
