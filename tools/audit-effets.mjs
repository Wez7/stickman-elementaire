// audit-effets.mjs — Audit de similarité des EFFETS et SWOOSH entre
// les 6 éléments (vague 6, extension de audit-similarite.mjs qui ne
// mesure que le geste corporel). Lecture seule.
//
// Méthode, deux espaces de métriques :
// 1. Grammaire d'effet (ELEMENT_FX) : vecteur normalisé
//    [courbure, durée/0,85, gravité/920, drag/4,2, dispersion/1,3,
//     taille/7,5, vitesse/1,45, alpha] + forme/motif catégoriels.
//    Distance euclidienne deux à deux ; seuil : >= 0,45 = grammaire
//    distincte (deux éléments ne diffèrent jamais que par la couleur).
// 2. Signature canvas structurelle : comptages d'opérations
//    (quadraticCurveTo, lineTo, arc, ellipse, fill, stroke, moveTo,
//    closePath) sur zone + projectile + swoosh isolé (delta
//    active - startup de drawStickman, même anim 'jab' pour tous :
//    ce qui reste = swoosh signé + smear + halo d'impact).
//    Vecteur normalisé L2, distance = 1 - cosinus ; seuil >= 0,02.
//
// Usage : node tools/audit-effets.mjs [--json]
import { ELEMENT_FX, FX_ELEMENTS, drawEffect, drawProjectile, drawStickman }
  from '../src/render.js';

function recCtx() {
  const counts = {};
  const ctx = new Proxy({}, {
    get: (t, k) => {
      if (k === 'createLinearGradient' || k === 'createRadialGradient')
        return () => ({ addColorStop() { counts.grad = (counts.grad || 0) + 1; } });
      if (k === 'measureText') return () => ({ width: 10 });
      if (typeof k === 'string') return t[k] ?? (() => { counts[k] = (counts[k] || 0) + 1; });
      return undefined;
    },
    set: (t, k, v) => { t[k] = v; return true; },
  });
  return [ctx, counts];
}

const OPS = ['quadraticCurveTo', 'lineTo', 'arc', 'ellipse', 'fill', 'stroke', 'moveTo', 'closePath'];
const vecOf = (counts) => OPS.map((k) => counts[k] || 0);

function swooshDelta(element) {
  const f = {
    element, playerIndex: 0, label: 'J1', x: 0, y: 0, vx: 0, vy: 0,
    facing: 1, percent: 0, onGround: true, landing: 0, crouchAmount: 0,
    state: 'attack', stateTime: 0, attackAnim: 'jab', attackProgress: 0,
    attackPhase: 'startup', charge: 0, chargeState: null,
    attackTiming: { startup: 0.1, active: 0.12, total: 0.5 },
  };
  let [ctx] = recCtx();
  for (let i = 0; i < 10; i++) { f.stateTime = i / 60; drawStickman(ctx, f, i / 60); }
  f.attackPhase = 'startup'; f.attackProgress = 0.1; f.stateTime = 0.05;
  let c0; [ctx, c0] = recCtx(); drawStickman(ctx, f, 0.2);
  f.attackPhase = 'active'; f.attackProgress = 0.32; f.stateTime = 0.16;
  let c1; [ctx, c1] = recCtx(); drawStickman(ctx, f, 0.216);
  const d = {};
  for (const k of OPS) d[k] = Math.max(0, (c1[k] || 0) - (c0[k] || 0));
  return d;
}

export function fxMetricVector(element) {
  const f = ELEMENT_FX[element];
  return [f.curvature, f.life / 0.85, f.gravity / 920, f.drag / 4.2,
    f.spread / 1.3, f.size / 7.5, f.speedMul / 1.45, f.alpha];
}

export function canvasSignature(element) {
  const [c1, zone] = recCtx();
  drawEffect(c1, { kind: 'zone', element, x: 0, y: 0, w: 220, h: 180,
    radius: 110, age: 0.3, life: 1.2, facing: 1 }, 1.3);
  const [c2, proj] = recCtx();
  drawProjectile(c2, { element, x: 0, y: 0, vx: 500, vy: -60, radius: 14 }, 1.3);
  const swoosh = swooshDelta(element);
  const sum = {};
  for (const k of OPS) sum[k] = (zone[k] || 0) + (proj[k] || 0) + (swoosh[k] || 0);
  return { zone, proj, swoosh, vector: vecOf(sum) };
}

const euclid = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const cosineDist = (a, b) => {
  const dot = a.reduce((s, v, i) => s + v * b[i], 0);
  const na = Math.hypot(...a), nb = Math.hypot(...b);
  return 1 - dot / (na * nb || 1);
};

export function auditEffets() {
  const metrics = {}, signatures = {};
  for (const e of FX_ELEMENTS) {
    metrics[e] = fxMetricVector(e);
    signatures[e] = canvasSignature(e);
  }
  const pairs = [];
  for (let i = 0; i < FX_ELEMENTS.length; i++) {
    for (let j = i + 1; j < FX_ELEMENTS.length; j++) {
      const a = FX_ELEMENTS[i], b = FX_ELEMENTS[j];
      pairs.push({
        a, b,
        grammarDist: euclid(metrics[a], metrics[b]),
        canvasDist: cosineDist(signatures[a].vector, signatures[b].vector),
        sameShape: ELEMENT_FX[a].shape === ELEMENT_FX[b].shape,
      });
    }
  }
  pairs.sort((x, y) => x.grammarDist - y.grammarDist);
  return { metrics, signatures, pairs };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { signatures, pairs } = auditEffets();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ pairs,
      signatures: Object.fromEntries(FX_ELEMENTS.map((e) => [e, signatures[e].vector])) }, null, 2));
  } else {
    console.log('Audit effets/swoosh vague 6 — distances deux à deux');
    console.log('(grammaire >= 0,45 et canvas 1-cos >= 0,02 = distinct)');
    for (const p of pairs) {
      console.log(`${p.a.padEnd(7)} ${p.b.padEnd(7)} grammaire=${p.grammarDist.toFixed(3)}`
        + ` canvas=${p.canvasDist.toFixed(4)} formeIdentique=${p.sameShape}`);
    }
    const minG = Math.min(...pairs.map((p) => p.grammarDist));
    const minC = Math.min(...pairs.map((p) => p.canvasDist));
    console.log(`Minimum grammaire=${minG.toFixed(3)} (paire ${pairs[0].a}/${pairs[0].b})`
      + ` ; minimum canvas=${minC.toFixed(4)}`);
  }
}
