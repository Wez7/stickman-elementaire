// audit-silhouettes.mjs — Vague 3 : silhouettes noir et blanc, sans
// particules ni couleur. Mesure les distances RMS (px) entre les poses
// dessinées des 6 éléments : jab aux frames anticipation / impact /
// follow-through, et états idle/course/saut/chute/accroupi/hurt/esquive/
// bouclier/grab. Même capture que tools/audit-similarite.mjs
// (drawStickman + __animTest.lastPoseOf, projection squash/lean/bob/roll).
// Usage : node tools/audit-silhouettes.mjs [--json]

import { ELEMENTS, ELEMENT_ORDER } from '../src/elements.js';
import { drawStickman, __animTest } from '../src/render.js';

const DT = 1 / 480;
function fakeCtx() {
  const grad = { addColorStop() {} };
  return new Proxy({}, {
    get(_t, prop) {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => grad;
      if (prop === 'measureText') return () => ({ width: 0 });
      return () => {};
    },
    set() { return true; },
  });
}
function toVisible(pose, [lx, ly]) {
  let px = lx * pose.squashX + (-ly) * pose.lean;
  let py = ly * pose.squashY + pose.bob;
  if (pose.roll) {
    const cy = -44, cos = Math.cos(pose.roll), sin = Math.sin(pose.roll);
    const dx = px, dy = py - cy;
    px = dx * cos - dy * sin;
    py = cy + dx * sin + dy * cos;
  }
  return [px, py];
}
const POINTS = [
  ['head', (p) => p.head, 0.8], ['chest', (p) => p.chest, 0.8],
  ['hip', (p) => p.hip, 0.8], ['elbowF', (p) => p.armF[1], 0.6],
  ['handF', (p) => p.armF[2], 1.0], ['elbowB', (p) => p.armB[1], 0.6],
  ['handB', (p) => p.armB[2], 1.0], ['kneeF', (p) => p.legF[1], 0.6],
  ['footF', (p) => p.legF[2], 1.0], ['kneeB', (p) => p.legB[1], 0.6],
  ['footB', (p) => p.legB[2], 1.0],
];
function posePoints(pose) {
  return POINTS.map(([name, get, w]) => ({ name, w, pt: toVisible(pose, get(pose)) }));
}
function rms(A, B) {
  let sum = 0, n = 0;
  for (let i = 0; i < A.length; i++) {
    const d2 = (A[i].pt[0] - B[i].pt[0]) ** 2 + (A[i].pt[1] - B[i].pt[1]) ** 2;
    sum += A[i].w * d2; n += A[i].w;
  }
  return Math.sqrt(sum / n);
}
function baseFighter(element, over = {}) {
  return {
    element, playerIndex: 0, label: 'J1', x: 0, y: 0, vx: 0, vy: 0,
    facing: 1, percent: 0, onGround: true, landing: 0, crouchAmount: 0,
    state: 'idle', stateTime: 0, attackAnim: null, attackProgress: 0,
    attackPhase: null, charge: 0, chargeState: null, attackTiming: null,
    shieldHp: 60, shielding: false, ...over,
  };
}
// Simule preroll idle puis l'état cible jusqu'à targetTime, capture la pose.
function capture(element, setup, targetTime, preroll = 0.4) {
  const ctx = fakeCtx();
  const f = baseFighter(element);
  let t = 0;
  for (let i = 0; i < Math.round(preroll / DT); i++) {
    f.stateTime = i * DT;
    drawStickman(ctx, f, t);
    t += DT;
  }
  setup(f);
  const steps = Math.max(1, Math.round(targetTime / DT));
  for (let i = 0; i <= steps; i++) {
    const at = Math.min(i * DT, targetTime);
    if (f._drive) f._drive(at);
    else f.stateTime = at;
    drawStickman(ctx, f, t);
    t += DT;
  }
  return posePoints(__animTest.lastPoseOf(f));
}
function jabCapture(element, phase, q) {
  const def = ELEMENTS[element].lights.jabs[0];
  const total = def.startup + def.active + def.recovery;
  const at = phase === 'startup' ? def.startup * q
    : phase === 'active' ? def.startup + def.active * q
    : def.startup + def.active + def.recovery * q;
  return capture(element, (f) => {
    f.state = 'attack';
    f.attackAnim = def.anim;
    f.attackTiming = { startup: def.startup, active: def.active, total };
    f._drive = (tt) => {
      f.stateTime = tt;
      f.attackProgress = tt / total;
      f.attackPhase = tt < def.startup ? 'startup'
        : tt < def.startup + def.active ? 'active' : 'recovery';
    };
  }, at);
}
const STATES = {
  idle: (el) => capture(el, () => {}, 0.01),
  course: (el) => capture(el, (f) => { f.state = 'run'; f.vx = 420; }, 0.55),
  saut: (el) => capture(el, (f) => {
    f.state = 'jump'; f.vy = -620; f.vx = 180; f.onGround = false; f.y = -160;
  }, 0.30),
  chute: (el) => capture(el, (f) => {
    f.state = 'fall'; f.vy = 380; f.vx = 140; f.onGround = false; f.y = -220;
  }, 0.35),
  accroupi: (el) => capture(el, (f) => { f.state = 'crouch'; f.crouchAmount = 1; }, 0.25),
  hurt: (el) => capture(el, (f) => {
    f.state = 'hurt'; f.vx = -720; f.vy = -240; f.onGround = false; f.y = -120;
  }, 0.14),
  esquive: (el) => capture(el, (f) => { f.state = 'dodge'; f.vx = 430; }, 0.18),
  bouclier: (el) => capture(el, (f) => {
    f.state = 'shield'; f.shielding = true;
  }, 0.25),
  grab: (el) => capture(el, (f) => {
    const g = ELEMENTS[el].lights.grab;
    const total = g.startup + g.active + g.recovery;
    f.state = 'grab';
    f.attackAnim = 'grab';
    f.attackTiming = { startup: g.startup, active: g.active, total };
    f._drive = (tt) => {
      f.stateTime = tt;
      f.attackProgress = tt / total;
      f.attackPhase = tt < g.startup ? 'startup'
        : tt < g.startup + g.active ? 'active' : 'recovery';
    };
  }, ELEMENTS[el].lights.grab.startup + ELEMENTS[el].lights.grab.active * 0.4),
};
function pairStats(poses) {
  const pairs = [];
  for (let i = 0; i < ELEMENT_ORDER.length; i++) {
    for (let j = i + 1; j < ELEMENT_ORDER.length; j++) {
      pairs.push({
        a: ELEMENT_ORDER[i], b: ELEMENT_ORDER[j],
        rms: rms(poses[ELEMENT_ORDER[i]], poses[ELEMENT_ORDER[j]]),
      });
    }
  }
  pairs.sort((x, y) => x.rms - y.rms);
  return {
    min: pairs[0], max: pairs[pairs.length - 1],
    mean: pairs.reduce((s, p) => s + p.rms, 0) / pairs.length,
    pairs,
  };
}
const results = {};
for (const [label, phase, q] of [
  ['jab-anticipation', 'startup', 0.55],
  ['jab-impact', 'active', 0.25],
  ['jab-follow', 'recovery', 0.45],
]) {
  const poses = {};
  for (const el of ELEMENT_ORDER) poses[el] = jabCapture(el, phase, q);
  results[label] = pairStats(poses);
}
for (const [label, fn] of Object.entries(STATES)) {
  const poses = {};
  for (const el of ELEMENT_ORDER) poses[el] = fn(el);
  results[label] = pairStats(poses);
}
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(Object.fromEntries(Object.entries(results).map(
    ([k, v]) => [k, {
      mean: +v.mean.toFixed(2),
      min: { pair: `${v.min.a}/${v.min.b}`, rms: +v.min.rms.toFixed(2) },
      max: { pair: `${v.max.a}/${v.max.b}`, rms: +v.max.rms.toFixed(2) },
      pairs: v.pairs.map((p) => ({ pair: `${p.a}/${p.b}`, rms: +p.rms.toFixed(2) })),
    }])), null, 1));
} else {
  const fmt = (x) => x.toFixed(1).replace('.', ',');
  console.log('=== SILHOUETTES NOIR ET BLANC (RMS px entre poses, 15 paires) ===');
  for (const [label, v] of Object.entries(results)) {
    console.log(`${label} : moyenne ${fmt(v.mean)} px, min ${fmt(v.min.rms)} (${v.min.a}/${v.min.b}), max ${fmt(v.max.rms)} (${v.max.a}/${v.max.b})`);
    console.log(`  paires: ${v.pairs.map((p) => `${p.a}/${p.b} ${fmt(p.rms)}`).join(' | ')}`);
  }
}
