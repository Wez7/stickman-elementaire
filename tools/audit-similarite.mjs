// audit-similarite.mjs — Audit de similarité des animations d'attaques
// normales (légères) entre les 6 éléments. Lecture seule : ne modifie ni
// src/render.js ni src/game.js, n'écrit aucun fichier.
//
// Méthode
// -------
// Chaque attaque légère (neutre 1/2/final, avant, haut, bas au sol ;
// aériennes avant/arrière/haut/bas) est simulée frame par frame via
// drawStickman avec un faux contexte Canvas, à 480 Hz, après 0,40 s
// d'idle (sol) ou de chute (air) pour inclure les blends d'entrée,
// l'IK de refinePoseV3, l'ancrage de pied, la respiration et le ressort
// de tête — c'est-à-dire la pose réellement dessinée, pas la pose brute
// de computePose. La pose capturée (__animTest.lastPoseOf) est ensuite
// projetée par la transformation visible de drawStickman
// (squashX/squashY, lean, bob, roll autour de (0,-44)), facing = +1,
// position monde figée à l'origine : on mesure le geste, pas le lunge.
//
// Timing normalisé : startup, active et recovery sont chacun
// rééchantillonnés sur 21 points ((i+0,5)/21 de la phase), donc chaque
// phase pèse 1/3 de la distance quelle que soit sa durée réelle. Les
// durées réelles sont rapportées à part (écart de tempo).
//
// Distance entre deux attaques du même type : RMS pondérée (px) des
// écarts de position de 11 points (tête, torse, bassin, coudes, mains,
// genoux, pieds) sur les 63 échantillons. Poids : mains/pieds 1,0 ;
// tête/torse/bassin 0,8 ; coudes/genoux 0,6. Un terme d'angles
// (torse, bras avant/arrière, jambes avant/arrière : RMS des écarts
// d'angle de segment, convertie en px équivalents à 1 px = 2°) est
// rapporté séparément et combiné à 25 % dans la distance totale.
//
// Seuils (explicites, calibrés sur la taille du personnage ~95 px) :
//   RMS totale <= 8 px  et RMS active <= 10 px  -> quasi-copie
//   RMS totale <= 12 px                          -> même famille gestuelle
//   RMS totale >= 20 px                          -> geste distinct
// Score de similarité affiché : S = 100 * exp(-(RMS/16)^2), donc
// RMS 8 -> 78, RMS 12 -> 57, RMS 16 -> 37, RMS 24 -> 11.
//
// Hors périmètre : swoosh, cristaux de glace, aura, particules et
// accessoires dorsaux (ils différencient la silhouette sans changer le
// geste corporel mesuré ici).
//
// Usage : node tools/audit-similarite.mjs [--md] [--json]
//   (défaut) rapport texte complet ; --md : matrices Markdown seules ;
//   --json : données brutes (matrices, paires, métriques par attaque).

import { ELEMENTS, ELEMENT_ORDER } from '../src/elements.js';
import { drawStickman, __animTest } from '../src/render.js';

const DT = 1 / 480;
// --preroll=SECONDES : sensibilité au pré-roll (respiration, phase
// d'orbite absolue de gravats time*11). Défaut 0,40 s.
const prerollArg = process.argv.find((a) => a.startsWith('--preroll='));
const PREROLL = prerollArg ? Number(prerollArg.split('=')[1]) : 0.40;
const SAMPLES_PER_PHASE = 21;

const TYPES = [
  { key: 'neutre1', label: 'Neutre 1 (jab 1)', ground: true, def: (L) => L.jabs[0] },
  { key: 'neutre2', label: 'Neutre 2 (jab 2)', ground: true, def: (L) => L.jabs[1] },
  { key: 'neutreFinal', label: 'Neutre final (jab 3)', ground: true, def: (L) => L.jabs[2] },
  { key: 'avant', label: 'Avant (sol)', ground: true, def: (L) => L.forward },
  { key: 'haut', label: 'Haut (sol)', ground: true, def: (L) => L.up },
  { key: 'bas', label: 'Bas (sol)', ground: true, def: (L) => L.down },
  { key: 'airAvant', label: 'Aérienne avant', ground: false, def: (L) => L.air },
  { key: 'airArriere', label: 'Aérienne arrière', ground: false, def: (L) => L.airBack },
  { key: 'airHaut', label: 'Aérienne haut', ground: false, def: (L) => L.airUp },
  { key: 'airBas', label: 'Aérienne bas', ground: false, def: (L) => L.airDown },
];

// Faux contexte Canvas : toutes les méthodes sont des no-op, les
// dégradés renvoient un objet à addColorStop no-op.
function fakeCtx() {
  const grad = { addColorStop() {} };
  return new Proxy({}, {
    get(_t, prop) {
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
        return () => grad;
      }
      if (prop === 'measureText') return () => ({ width: 0 });
      return () => {};
    },
    set() { return true; },
  });
}

// Transformation locale -> visible, copie de toWorld dans drawStickman
// (facing +1, origine monde 0,0).
function toVisible(pose, [lx, ly]) {
  let px = lx * pose.squashX + (-ly) * pose.lean;
  let py = ly * pose.squashY + pose.bob;
  if (pose.roll) {
    const cy = -44;
    const cos = Math.cos(pose.roll);
    const sin = Math.sin(pose.roll);
    const dx = px;
    const dy = py - cy;
    px = dx * cos - dy * sin;
    py = cy + dx * sin + dy * cos;
  }
  return [px, py];
}

const POINTS = [
  ['head', (p) => p.head, 0.8],
  ['chest', (p) => p.chest, 0.8],
  ['hip', (p) => p.hip, 0.8],
  ['elbowF', (p) => p.armF[1], 0.6],
  ['handF', (p) => p.armF[2], 1.0],
  ['elbowB', (p) => p.armB[1], 0.6],
  ['handB', (p) => p.armB[2], 1.0],
  ['kneeF', (p) => p.legF[1], 0.6],
  ['footF', (p) => p.legF[2], 1.0],
  ['kneeB', (p) => p.legB[1], 0.6],
  ['footB', (p) => p.legB[2], 1.0],
];

// Angles de segment (degrés, 0 = vers l'avant horizontal, -90 = haut).
function segAngle(a, b) {
  return Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
}
function angleDiff(a, b) {
  let d = a - b;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

function simulate(element, type, def) {
  const ctx = fakeCtx();
  const total = def.startup + def.active + def.recovery;
  const f = {
    element, playerIndex: 0, label: 'J1', x: 0, y: 0, vx: 0,
    vy: type.ground ? 0 : 100, facing: 1, percent: 0,
    onGround: type.ground, landing: 0, crouchAmount: 0,
    state: type.ground ? 'idle' : 'fall', stateTime: 0,
    attackAnim: null, attackProgress: 0, attackPhase: null,
    charge: 0, chargeState: null, attackTiming: null,
  };
  let t = 0;
  const preFrames = Math.round(PREROLL / DT);
  for (let i = 0; i < preFrames; i++) {
    f.stateTime = i * DT;
    drawStickman(ctx, f, t);
    t += DT;
  }
  f.state = 'attack';
  f.attackAnim = def.anim;
  f.attackTiming = { startup: def.startup, active: def.active, total };
  const frames = [];
  const nFrames = Math.ceil(total / DT) + 1;
  for (let i = 0; i < nFrames; i++) {
    const at = Math.min(i * DT, total);
    f.stateTime = at;
    f.attackProgress = total > 0 ? at / total : 1;
    f.attackPhase = at < def.startup ? 'startup'
      : at < def.startup + def.active ? 'active' : 'recovery';
    drawStickman(ctx, f, t);
    const pose = __animTest.lastPoseOf(f);
    const pts = {};
    for (const [name, get] of POINTS) pts[name] = toVisible(pose, get(pose));
    // Racines pour les angles de segment.
    pts.shoulderF = toVisible(pose, pose.armF[0]);
    pts.shoulderB = toVisible(pose, pose.armB[0]);
    pts.hipF = toVisible(pose, pose.legF[0]);
    pts.hipB = toVisible(pose, pose.legB[0]);
    frames.push({ t: at, pts, roll: pose.roll || 0, lean: pose.lean || 0 });
    t += DT;
  }
  return { frames, total };
}

// Rééchantillonne par phase : 21 points par phase, interpolation
// linéaire sur les frames simulées.
function resample(sim, def) {
  const bounds = [
    [0, def.startup],
    [def.startup, def.startup + def.active],
    [def.startup + def.active, sim.total],
  ];
  const out = [];
  const { frames } = sim;
  let fi = 0;
  for (let phase = 0; phase < 3; phase++) {
    const [a, b] = bounds[phase];
    for (let i = 0; i < SAMPLES_PER_PHASE; i++) {
      const tt = a + (b - a) * (i + 0.5) / SAMPLES_PER_PHASE;
      while (fi < frames.length - 2 && frames[fi + 1].t < tt) fi++;
      const f0 = frames[fi];
      const f1 = frames[Math.min(fi + 1, frames.length - 1)];
      const span = f1.t - f0.t;
      const k = span > 0 ? Math.min(1, Math.max(0, (tt - f0.t) / span)) : 0;
      const pts = {};
      for (const name of Object.keys(f0.pts)) {
        pts[name] = [
          f0.pts[name][0] + (f1.pts[name][0] - f0.pts[name][0]) * k,
          f0.pts[name][1] + (f1.pts[name][1] - f0.pts[name][1]) * k,
        ];
      }
      out.push({ phase, t: tt, pts });
    }
  }
  return out;
}

function sampleAngles(pts) {
  return [
    segAngle(pts.hip, pts.chest),          // torse
    segAngle(pts.shoulderF, pts.elbowF),   // bras avant haut
    segAngle(pts.elbowF, pts.handF),       // avant-bras avant
    segAngle(pts.shoulderB, pts.elbowB),
    segAngle(pts.elbowB, pts.handB),
    segAngle(pts.hipF, pts.kneeF),         // cuisse avant
    segAngle(pts.kneeF, pts.footF),        // tibia avant
    segAngle(pts.hipB, pts.kneeB),
    segAngle(pts.kneeB, pts.footB),
  ];
}

// Distance entre deux trajectoires rééchantillonnées (même type).
function distance(A, B) {
  const weightSum = POINTS.reduce((s, p) => s + p[2], 0);
  let sum = 0, n = 0;
  const phaseSum = [0, 0, 0], phaseN = [0, 0, 0];
  let angSum = 0, angN = 0;
  const perPoint = {};
  for (const [name] of POINTS) perPoint[name] = { sum: 0, n: 0 };
  for (let i = 0; i < A.length; i++) {
    const pa = A[i].pts, pb = B[i].pts;
    for (const [name, , w] of POINTS) {
      const d2 = (pa[name][0] - pb[name][0]) ** 2 + (pa[name][1] - pb[name][1]) ** 2;
      sum += w * d2; n += w;
      phaseSum[A[i].phase] += w * d2; phaseN[A[i].phase] += w;
      perPoint[name].sum += d2; perPoint[name].n += 1;
    }
    const aa = sampleAngles(pa), ab = sampleAngles(pb);
    for (let j = 0; j < aa.length; j++) {
      angSum += angleDiff(aa[j], ab[j]) ** 2; angN += 1;
    }
  }
  const rmsPos = Math.sqrt(sum / n);
  const rmsAngDeg = Math.sqrt(angSum / angN);
  const rms = Math.sqrt(0.75 * rmsPos ** 2 + 0.25 * (rmsAngDeg / 2) ** 2);
  return {
    rms, rmsPos, rmsAngDeg,
    phaseRms: phaseSum.map((s, i) => Math.sqrt(s / phaseN[i])),
    perPointRms: Object.fromEntries(
      Object.entries(perPoint).map(([k, v]) => [k, Math.sqrt(v.sum / v.n)])),
    score: 100 * Math.exp(-((rms / 16) ** 2)),
  };
}

// Métriques gestuelles d'une attaque (amplitudes, angles, forme).
function gestureMetrics(samples, def, total) {
  const limbs = ['handF', 'handB', 'footF', 'footB'];
  const path = {}, chord = {}, bbox = {};
  for (const limb of limbs) {
    let len = 0;
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (let i = 0; i < samples.length; i++) {
      const [x, y] = samples[i].pts[limb];
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      if (i > 0) {
        const [px, py] = samples[i - 1].pts[limb];
        len += Math.hypot(x - px, y - py);
      }
    }
    path[limb] = len;
    const a = samples[0].pts[limb];
    // Corde startup+active : du départ au pic (dernier échantillon actif).
    const peak = samples[SAMPLES_PER_PHASE * 2 - 1].pts[limb];
    chord[limb] = Math.hypot(peak[0] - a[0], peak[1] - a[1]);
    bbox[limb] = { w: maxX - minX, h: maxY - minY };
  }
  // Membre meneur : plus grande corde départ -> pic (fin d'active),
  // pas le plus long trajet (le blend d'entrée gonfle les gardes).
  const lead = limbs.reduce((best, l) => (chord[l] > chord[best] ? l : best), limbs[0]);
  // Linéarité du membre meneur sur startup+active : corde / trajet.
  let leadPathSA = 0;
  for (let i = 1; i < SAMPLES_PER_PHASE * 2; i++) {
    const [x, y] = samples[i].pts[lead];
    const [px, py] = samples[i - 1].pts[lead];
    leadPathSA += Math.hypot(x - px, y - py);
  }
  const linearity = leadPathSA > 0 ? Math.min(1, chord[lead] / leadPathSA) : 1;
  const torsoAngles = samples.map((s) => {
    const dx = s.pts.chest[0] - s.pts.hip[0];
    const dy = -(s.pts.chest[1] - s.pts.hip[1]);
    return Math.atan2(dx, dy) * 180 / Math.PI; // 0 = vertical, + = penché avant
  });
  const hipYs = samples.map((s) => s.pts.hip[1]);
  const headTravel = (() => {
    let len = 0;
    for (let i = 1; i < samples.length; i++) {
      len += Math.hypot(
        samples[i].pts.head[0] - samples[i - 1].pts.head[0],
        samples[i].pts.head[1] - samples[i - 1].pts.head[1]);
    }
    return len;
  })();
  const peakSample = samples[SAMPLES_PER_PHASE * 2 - 1].pts;
  const leadPeak = peakSample[lead];
  const leadRoot = lead.startsWith('hand')
    ? peakSample[lead === 'handF' ? 'shoulderF' : 'shoulderB']
    : peakSample[lead === 'footF' ? 'hipF' : 'hipB'];
  return {
    total,
    startup: def.startup, active: def.active, recovery: def.recovery,
    frac: [def.startup / total, def.active / total, def.recovery / total],
    lead, leadPath: path[lead], leadChord: chord[lead], linearity,
    leadPeak: [Math.round(leadPeak[0]), Math.round(leadPeak[1])],
    leadPeakAngle: Math.round(segAngle(leadRoot, leadPeak)),
    handPaths: [Math.round(path.handF), Math.round(path.handB)],
    footPaths: [Math.round(path.footF), Math.round(path.footB)],
    torsoAngleRange: [Math.round(Math.min(...torsoAngles)), Math.round(Math.max(...torsoAngles))],
    hipYRange: [Math.round(Math.min(...hipYs)), Math.round(Math.max(...hipYs))],
    headTravel: Math.round(headTravel),
    bboxLead: { w: Math.round(bbox[lead].w), h: Math.round(bbox[lead].h) },
  };
}

// --- Collecte -------------------------------------------------------------
const data = {}; // data[typeKey][element] = {def, samples, metrics}
for (const type of TYPES) {
  data[type.key] = {};
  for (const el of ELEMENT_ORDER) {
    const def = type.def(ELEMENTS[el].lights);
    const sim = simulate(el, type, def);
    const samples = resample(sim, def);
    data[type.key][el] = {
      def, samples, metrics: gestureMetrics(samples, def, sim.total),
    };
  }
}

const pairs = []; // toutes paires, tous types
const matrices = {};
for (const type of TYPES) {
  matrices[type.key] = {};
  for (const a of ELEMENT_ORDER) {
    matrices[type.key][a] = {};
    for (const b of ELEMENT_ORDER) {
      if (a === b) { matrices[type.key][a][b] = { rms: 0, score: 100 }; continue; }
      const d = distance(data[type.key][a].samples, data[type.key][b].samples);
      matrices[type.key][a][b] = d;
      if (ELEMENT_ORDER.indexOf(a) < ELEMENT_ORDER.indexOf(b)) {
        const ma = data[type.key][a].metrics, mb = data[type.key][b].metrics;
        pairs.push({
          type: type.key, typeLabel: type.label, a, b, ...d,
          animA: data[type.key][a].def.anim, animB: data[type.key][b].def.anim,
          nameA: data[type.key][a].def.name, nameB: data[type.key][b].def.name,
          totalA: ma.total, totalB: mb.total,
          tempoRatio: Math.max(ma.total, mb.total) / Math.min(ma.total, mb.total),
        });
      }
    }
  }
}
pairs.sort((x, y) => x.rms - y.rms);

const quasi = pairs.filter((p) => p.rms <= 8 && p.phaseRms[1] <= 10);
const family = pairs.filter((p) => p.rms > 8 && p.rms <= 12);

// Agrégats par élément (langage gestuel mesuré, 10 attaques).
const aggregates = {};
for (const el of ELEMENT_ORDER) {
  const ms = TYPES.map((t) => data[t.key][el].metrics);
  const mean = (fn) => ms.reduce((s, m) => s + fn(m), 0) / ms.length;
  aggregates[el] = {
    meanTotal: mean((m) => m.total),
    meanLinearity: mean((m) => m.linearity),
    meanLeadPath: mean((m) => m.leadPath),
    meanHipY: mean((m) => (m.hipYRange[0] + m.hipYRange[1]) / 2),
    meanTorsoLeanMax: mean((m) => m.torsoAngleRange[1]),
    meanHeadTravel: mean((m) => m.headTravel),
    twoHandShare: mean((m) => Math.min(...m.handPaths) / Math.max(1, Math.max(...m.handPaths))),
    footLeadCount: ms.filter((m) => m.lead.startsWith('foot')).length,
  };
}

// --- Sorties --------------------------------------------------------------
const fmt = (x, d = 1) => x.toFixed(d).replace('.', ',');
const mode = process.argv.includes('--json') ? 'json'
  : process.argv.includes('--md') ? 'md' : 'text';

if (mode === 'json') {
  console.log(JSON.stringify({
    matrices: Object.fromEntries(Object.entries(matrices).map(([t, m]) => [t,
      Object.fromEntries(Object.entries(m).map(([a, row]) => [a,
        Object.fromEntries(Object.entries(row).map(([b, d]) => [b,
          { rms: +d.rms.toFixed(2), score: Math.round(d.score) }]))]))])),
    pairs: pairs.map((p) => ({
      type: p.type, a: p.a, b: p.b, rms: +p.rms.toFixed(2),
      phaseRms: p.phaseRms.map((x) => +x.toFixed(2)),
      rmsAngDeg: +p.rmsAngDeg.toFixed(1), score: Math.round(p.score),
      totalA: p.totalA, totalB: p.totalB, tempoRatio: +p.tempoRatio.toFixed(2),
      perPointRms: Object.fromEntries(Object.entries(p.perPointRms)
        .map(([k, v]) => [k, +v.toFixed(1)])),
    })),
    metrics: Object.fromEntries(TYPES.map((t) => [t.key,
      Object.fromEntries(ELEMENT_ORDER.map((el) => [el, {
        anim: data[t.key][el].def.anim, name: data[t.key][el].def.name,
        ...data[t.key][el].metrics,
      }]))])),
    aggregates,
  }, null, 1));
  process.exit(0);
}

function matrixMd(type) {
  const lines = [];
  lines.push(`### ${type.label} — RMS px (score)`);
  lines.push('');
  lines.push(`| | ${ELEMENT_ORDER.join(' | ')} |`);
  lines.push(`|---|${ELEMENT_ORDER.map(() => '---').join('|')}|`);
  for (const a of ELEMENT_ORDER) {
    const cells = ELEMENT_ORDER.map((b) => a === b ? '—'
      : `${fmt(matrices[type.key][a][b].rms)} (${Math.round(matrices[type.key][a][b].score)})`);
    lines.push(`| **${a}** | ${cells.join(' | ')} |`);
  }
  lines.push('');
  return lines.join('\n');
}

if (mode === 'md') {
  for (const type of TYPES) console.log(matrixMd(type));
  process.exit(0);
}

console.log('=== MATRICES RMS px (score 0-100) ===\n');
for (const type of TYPES) console.log(matrixMd(type));

console.log(`=== QUASI-COPIES (RMS <= 8 et active <= 10) : ${quasi.length} / ${pairs.length} paires ===`);
for (const p of quasi) {
  console.log(`${p.typeLabel} | ${p.a} (${p.animA}) ~ ${p.b} (${p.animB}) | RMS ${fmt(p.rms)} px | phases S/A/R ${p.phaseRms.map((x) => fmt(x)).join('/')} | angles ${fmt(p.rmsAngDeg, 0)}° | score ${Math.round(p.score)} | totaux ${fmt(p.totalA, 2)}s/${fmt(p.totalB, 2)}s (x${fmt(p.tempoRatio, 2)})`);
}
console.log(`\n=== MÊME FAMILLE (8 < RMS <= 12) : ${family.length} paires ===`);
for (const p of family) {
  console.log(`${p.typeLabel} | ${p.a} (${p.animA}) ~ ${p.b} (${p.animB}) | RMS ${fmt(p.rms)} px | phases ${p.phaseRms.map((x) => fmt(x)).join('/')} | score ${Math.round(p.score)} | tempo x${fmt(p.tempoRatio, 2)}`);
}

console.log('\n=== 25 PAIRES LES PLUS SIMILAIRES ===');
for (const p of pairs.slice(0, 25)) {
  console.log(`${fmt(p.rms)} px (score ${Math.round(p.score)}) | ${p.typeLabel} | ${p.a}/${p.b} | S/A/R ${p.phaseRms.map((x) => fmt(x)).join('/')} | tempo x${fmt(p.tempoRatio, 2)}`);
}
console.log('\n=== 10 PAIRES LES PLUS DISTINCTES ===');
for (const p of [...pairs].sort((x, y) => y.rms - x.rms).slice(0, 10)) {
  console.log(`${fmt(p.rms)} px (score ${Math.round(p.score)}) | ${p.typeLabel} | ${p.a}/${p.b}`);
}

console.log('\n=== RMS MOYENNE PAR TYPE (15 paires) ===');
for (const type of TYPES) {
  const ps = pairs.filter((p) => p.type === type.key);
  const mean = ps.reduce((s, p) => s + p.rms, 0) / ps.length;
  const min = ps[0];
  console.log(`${type.label} : moyenne ${fmt(mean)} px, min ${fmt(min.rms)} (${min.a}/${min.b}), quasi-copies ${ps.filter((p) => p.rms <= 8 && p.phaseRms[1] <= 10).length}, famille ${ps.filter((p) => p.rms > 8 && p.rms <= 12).length}`);
}

console.log('\n=== RMS MOYENNE PAR PAIRE D\'ÉLÉMENTS (10 types) ===');
const elemPairs = [];
for (let i = 0; i < ELEMENT_ORDER.length; i++) {
  for (let j = i + 1; j < ELEMENT_ORDER.length; j++) {
    const a = ELEMENT_ORDER[i], b = ELEMENT_ORDER[j];
    const ps = pairs.filter((p) => p.a === a && p.b === b);
    elemPairs.push({ a, b, mean: ps.reduce((s, p) => s + p.rms, 0) / ps.length,
      quasi: ps.filter((p) => p.rms <= 8 && p.phaseRms[1] <= 10).length });
  }
}
for (const ep of elemPairs.sort((x, y) => x.mean - y.mean)) {
  console.log(`${ep.a}/${ep.b} : ${fmt(ep.mean)} px, ${ep.quasi} quasi-copie(s)`);
}

console.log('\n=== MÉTRIQUES PAR ATTAQUE ===');
for (const type of TYPES) {
  console.log(`-- ${type.label}`);
  for (const el of ELEMENT_ORDER) {
    const m = data[type.key][el].metrics;
    console.log(`${el} ${data[type.key][el].def.anim} | total ${fmt(m.total, 2)}s (S/A/R ${fmt(m.startup, 2)}/${fmt(m.active, 2)}/${fmt(m.recovery, 2)}) | meneur ${m.lead} trajet ${Math.round(m.leadPath)}px corde ${Math.round(m.leadChord)} linéarité ${fmt(m.linearity, 2)} pic (${m.leadPeak[0]},${m.leadPeak[1]}) angle ${m.leadPeakAngle}° | mains ${m.handPaths.join('/')} pieds ${m.footPaths.join('/')} | torse ${m.torsoAngleRange[0]}..${m.torsoAngleRange[1]}° | hanche y ${m.hipYRange[0]}..${m.hipYRange[1]} | tête ${m.headTravel}px`);
  }
}

// Doublons intra-élément : neutre 1/2/final et avant partagent-ils le
// même geste au sein d'un élément ? (même distance, phases normalisées)
console.log('\n=== DOUBLONS INTRA-ÉLÉMENT (neutre1/2/final, avant) ===');
const intraTypes = ['neutre1', 'neutre2', 'neutreFinal', 'avant'];
for (const el of ELEMENT_ORDER) {
  const cells = [];
  for (let i = 0; i < intraTypes.length; i++) {
    for (let j = i + 1; j < intraTypes.length; j++) {
      const d = distance(data[intraTypes[i]][el].samples, data[intraTypes[j]][el].samples);
      cells.push(`${intraTypes[i]}~${intraTypes[j]} ${fmt(d.rms)}`);
    }
  }
  console.log(`${el} : ${cells.join(' | ')}`);
}

console.log('\n=== AGRÉGATS PAR ÉLÉMENT (moyennes 10 attaques) ===');
for (const el of ELEMENT_ORDER) {
  const g = aggregates[el];
  console.log(`${el} | total moy ${fmt(g.meanTotal, 2)}s | linéarité ${fmt(g.meanLinearity, 2)} | trajet meneur ${Math.round(g.meanLeadPath)}px | hanche y moy ${fmt(g.meanHipY, 0)} | inclinaison torse max moy ${fmt(g.meanTorsoLeanMax, 0)}° | trajet tête ${Math.round(g.meanHeadTravel)}px | symétrie mains ${fmt(g.twoHandShare, 2)} | meneur pied ${g.footLeadCount}/10`);
}
