// render.js — Rendu Canvas 2D, noir plein sur papier (généralisation
// validée par Wez, prototype propositions/prototype-noir-plein.html,
// limites docs/DOCUMENTATION_DA.md). Coordonnées monde : origine au
// centre de l'arène, y vers le bas (voir docs/CONTRACT.md).
// Corps : formes pleines fuselées continues #131210, membres arrière
// #2e2c29, bras au profil effilé cinq points (0,26→0,30 D) à liseré
// crème de séparation, œil crème, bandeau frontal à nœud et pans
// rubans Verlet, gabarit/accessoire/gestuelle par élément. Zéro
// texture interne, zéro reflet, zéro pointillé en production.
// Arène : lavis généré DECOR_ARENA en parallaxe 0,1, crêtes code
// 0,25, plateformes biseautées à surface crème exacte. Attaques :
// budget 1v1 doublé, cinq couches (anticipation, forme, traînée,
// spark orienté, débris), sprites postérisés deux tons cerclés
// d'encre, grandes surfaces diluées à pic bref. Aucune frame data,
// hitbox ni équilibrage touchés : seule la couche dessin change.
import { DA1_SPRITES, DA1_TEXTURE } from './assets-da1.js';
import { DECOR_ARENA } from './assets-decor.js';

const TAU = Math.PI * 2;

// Palette DA1 par élément : encres pigmentaires sur papier crème.
// Elle prime sur les couleurs moteur (néon) dans colorsOf : la couleur
// dit l'élément, dans la matière encre. color2 = encre diluée / accent.
const ELEMENT_COLORS = {
  feu:    { color: '#c93419', color2: '#e07840', glow: '#c93419' },
  eau:    { color: '#274156', color2: '#4a7a96', glow: '#274156' },
  terre:  { color: '#8c5a2b', color2: '#b98a52', glow: '#8c5a2b' },
  air:    { color: '#1f7a6d', color2: '#4aa892', glow: '#1f7a6d' },
  foudre: { color: '#b8860b', color2: '#e0b84a', glow: '#b8860b' },
  glace:  { color: '#3d7ea6', color2: '#9cc8de', glow: '#3d7ea6' },
};
const DEFAULT_COLORS = { color: '#131210', color2: '#8a7f6a', glow: '#131210' };

// Matière noir plein (prototype validé).
const INK = '#131210';        // noir plein (corps avant, plateformes)
const INK_BODY = '#131210';   // corps avant : aplat, aucune texture
const INK_FAR = '#2e2c29';    // membres arrière, charbon
const PAPER = '#efe6d4';      // papier uni
const PAPER_HI = '#faf5ea';   // crème (œil, ligne supérieure, flash)
const CREAM = PAPER_HI;
const VERM = '#c93419';       // accent unique, J2
const GOLD = '#c99700';       // accent J1 / marqueurs seulement
const INDIGO = '#274156';     // eau / ralenti

// Gabarit par élément : épaisseur relative, rayon de poing, longueur
// des pans du bandeau, accessoire. La hauteur et les appuis ne bougent
// pas (hurtbox lisible) ; l'identité passe par la masse, l'accessoire
// et la gestuelle (MOTION_PROFILES + signatures d'état).
const ELEMENT_BODY = {
  feu:    { thick: 0.96, fist: 6.8, tail: 1.05, accessory: 'flames' },
  eau:    { thick: 0.94, fist: 6.4, tail: 1.18, accessory: 'fin' },
  terre:  { thick: 1.16, fist: 8.2, tail: 0.72, accessory: 'pads' },
  air:    { thick: 0.88, fist: 6.0, tail: 1.28, accessory: 'wings' },
  foudre: { thick: 0.92, fist: 6.5, tail: 0.95, accessory: 'bolt' },
  glace:  { thick: 1.02, fist: 7.0, tail: 0.82, accessory: 'crystals' },
};
const DEFAULT_BODY = { thick: 1, fist: 6, tail: 1, accessory: null };
function bodyOf(element) { return ELEMENT_BODY[element] || DEFAULT_BODY; }

// Distinction J1 / J2 indépendante de l'élément : J1 encre pleine,
// J2 vermillon (anneau double plein, jamais pointillé : pointillé = futur).
const PLAYER_ACCENTS = ['#8a6d00', VERM];

// Remappage des couleurs moteur connues (particules spawnées par game.js
// avec les hex néon) vers les encres DA1, au moment du dessin.
const DA1_REMAP = {
  '#ff5a26': '#c93419', '#ffb347': '#e07840', '#2196ff': '#274156',
  '#7fe7ff': '#4a7a96', '#b07a45': '#8c5a2b', '#d9b380': '#b98a52',
  '#c8ffe8': '#4aa892', '#6fe3b5': '#1f7a6d', '#ffd91a': '#b8860b',
  '#fff3a0': '#e0b84a', '#7fd4ff': '#3d7ea6', '#dff6ff': '#9cc8de',
  '#e2e8f0': '#131210', '#38bdf8': '#274156', '#facc15': '#b8860b',
  '#bae6fd': '#9cc8de', CREAM: '#faf5ea',
};
function inkColor(color) {
  if (typeof color === 'string') return DA1_REMAP[color.toLowerCase()] || color;
  return color;
}

// Géométrie de l'arène (contrat).
const MAIN = { left: -420, right: 420, top: 0 };
const THIN_PLATFORMS = [
  { x: -330, y: -150, w: 200 },
  { x: 130, y: -150, w: 200 },
  { x: -110, y: -300, w: 220 },
];
// Aligné sur le BLAST moteur (src/game.js) : le cadre pointillé de
// drawArena marque les vraies limites d'éjection.
const BLAST = { left: -1180, right: 1180, top: -1850, bottom: 780 };

// ---------------------------------------------------------------------------
// Petits utilitaires
// ---------------------------------------------------------------------------

function num(v, def) {
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
}
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
function lerp(a, b, t) {
  return a + (b - a) * t;
}
// Pseudo-aléatoire déterministe (étoiles, poussière) : stable d'une frame à l'autre.
function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function parseHex(color) {
  if (typeof color !== 'string') return null;
  const m = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}
function rgba(color, alpha) {
  const a = clamp(alpha, 0, 1);
  const c = parseHex(color);
  if (c) return `rgba(${c.r},${c.g},${c.b},${a})`;
  // Chaînes rgb()/rgba() (ex. glow de elements.js) : on réécrit l'alpha.
  if (typeof color === 'string') {
    const m = color.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (m) return `rgba(${m[1]},${m[2]},${m[3]},${a})`;
    return color;
  }
  return `rgba(255,250,240,${a})`;
}
function mix(colorA, colorB, t) {
  const a = parseHex(colorA);
  const b = parseHex(colorB);
  if (!a || !b) return colorA;
  const r = Math.round(lerp(a.r, b.r, t));
  const g = Math.round(lerp(a.g, b.g, t));
  const bl = Math.round(lerp(a.b, b.b, t));
  return `rgb(${r},${g},${bl})`;
}

// Couleurs d'un objet du jeu : palette DA1 de l'élément si connu (les
// hex néon du moteur sont traduits en encres), sinon couleurs fournies
// remappées, sinon repli encre.
function colorsOf(obj) {
  const base = (obj && ELEMENT_COLORS[obj.element]) || null;
  if (base) return base;
  if (!obj) return DEFAULT_COLORS;
  return {
    color: inkColor(obj.color) || DEFAULT_COLORS.color,
    color2: inkColor(obj.color2) || DEFAULT_COLORS.color2,
    glow: inkColor(obj.glow || obj.color) || DEFAULT_COLORS.glow,
  };
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Assets sprites, chargement paresseux, replis code deux tons.
// typeof-guard : le bundle monofichier (tools/bundle.py) retire les
// imports ; sans le module assets concaténé, tout retombe en code encre
// au lieu de planter. En module, les data URI se décodent en tâche de
// fond ; tant qu'une image n'est pas prête, drawSprite rend false et
// l'appelant dessine son repli code (jamais de trou visuel).
// ---------------------------------------------------------------------------
const DA1_SPRITE_DATA = typeof DA1_SPRITES !== 'undefined' ? DA1_SPRITES : {};
const DA1_TEXTURE_DATA = typeof DA1_TEXTURE !== 'undefined' ? DA1_TEXTURE : null;
// Décor d'arène généré (lavis sumi-e déjà fondu papier 45 %, luminance
// min 147) : même typeof-guard, le bundle inclut assets-decor avant
// render ; sans lui, drawArena retombe sur les plans code seuls.
const DECOR_ARENA_DATA = typeof DECOR_ARENA !== 'undefined' ? DECOR_ARENA : null;
const da1Images = new Map();
// Mode lite aperçu (cartes de sélection, 6 aperçus à 30 Hz) : silhouette
// noir plein conservée (membres fuselés, crête, dos, bandeau), zéro sprite. Posé uniquement par drawElementPreview, restauré en
// finally : le combat n'est jamais en lite. Budget : <= 300 ops/carte
// (asserté vague5 + DA1 dans tests/smoke.mjs, avec et sans Image).
let DA1_LITE = false;
function da1Image(src) {
  if (!src || typeof Image === 'undefined') return null;
  let rec = da1Images.get(src);
  if (!rec) {
    rec = { img: new Image(), ready: false, failed: false };
    rec.img.onload = () => { rec.ready = true; };
    rec.img.onerror = () => { rec.failed = true; };
    rec.img.src = src;
    da1Images.set(src, rec);
  }
  return rec.ready && rec.img.naturalWidth > 0 ? rec.img : null;
}
// Famille sprite par élément (forme dominante = hitbox, voir drawEffect).
const DA1_FAMILY = {
  feu: 'explosion', eau: 'vague', terre: 'rocher',
  air: 'slash', foudre: 'eclair', glace: 'cristal',
};
// Ton dominant par famille quand l'appelant ne précise pas ses couleurs.
const FAMILY_TONES = {
  explosion: ['#c93419', '#e07840'], vague: ['#274156', '#4a7a96'],
  rocher: ['#8c5a2b', '#b98a52'], slash: ['#1f7a6d', '#4aa892'],
  eclair: ['#b8860b', '#e0b84a'], cristal: ['#3d7ea6', '#9cc8de'],
  impact: ['#131210', '#c93419'], tornade: ['#1f7a6d', '#4aa892'],
};
// Frame tenue selon la progression : 0 naissance, 1 plein, 2 dissipation.
// Timing discontinu : pas d'interpolation entre frames, seuils nets.
function da1Frame(progress) {
  if (progress === null || progress === undefined) return 1;
  return progress < 0.22 ? 0 : progress < 0.72 ? 1 : 2;
}
// Postérisation deux tons + silhouette d'encre, calculées une fois par
// (image, tons) puis mises en cache : les zones claires du sprite
// deviennent transparentes (le combattant reste visible au travers),
// les zones moyennes prennent color2, les zones denses color. La
// silhouette sert de cerclage : dessinée décalée en noir plein sous le
// sprite, elle borde la forme sans contour vectoriel. Sans document
// (tests Node) ou en cas d'échec, repli sur le sprite brut en multiply
// à alpha plafonné.
const posterCache = new WeakMap();
function posterized(img, tone, tone2) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  let byTone = posterCache.get(img);
  if (!byTone) { byTone = new Map(); posterCache.set(img, byTone); }
  const key = `${tone}|${tone2}`;
  if (byTone.has(key)) return byTone.get(key);
  let rec = null;
  try {
    const scale = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(2, Math.round(img.naturalWidth * scale));
    const h = Math.max(2, Math.round(img.naturalHeight * scale));
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0, w, h);
    const data = cx.getImageData(0, 0, w, h);
    const px = data.data;
    const dark = parseHex(tone) || { r: 19, g: 18, b: 16 };
    const mid = parseHex(tone2) || dark;
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3];
      if (a < 8) { px[i + 3] = 0; continue; }
      const lum = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) / 255;
      if (lum > 0.93) { px[i + 3] = 0; continue; }
      const c = lum > 0.60 ? mid : dark;
      px[i] = c.r; px[i + 1] = c.g; px[i + 2] = c.b;
      px[i + 3] = Math.round(a * (lum > 0.60 ? 0.82 : 0.96));
    }
    cx.putImageData(data, 0, 0);
    const sil = document.createElement('canvas');
    sil.width = w; sil.height = h;
    const sx = sil.getContext('2d');
    sx.drawImage(cv, 0, 0);
    sx.globalCompositeOperation = 'source-in';
    sx.fillStyle = INK;
    sx.fillRect(0, 0, w, h);
    rec = { img: cv, sil };
  } catch {
    rec = null;
  }
  byTone.set(key, rec);
  return rec;
}
// Dessine un sprite postérisé deux tons cerclé d'encre, centré sur son
// ancre (cx, cy), largeur w. opts : alpha (plafonné à 0,88, relevé
// prudemment pour le budget 1v1 : les zones claires postérisées sont
// transparentes et les grandes surfaces restent diluées à l'appel),
// capW (largeur max), tone/tone2,
// rot, flip, squashY, outline (défaut vrai). Rend false si non chargé
// (repli code à l'appelant).
function drawSprite(ctx, family, frame, cx, cy, w, opts = {}) {
  if (DA1_LITE) return false; // aperçu : repli code seul, aucun drawImage
  const frames = DA1_SPRITE_DATA[family];
  if (!frames || !frames.length) return false;
  const fr = frames[clamp(Math.floor(num(frame, 1)), 0, frames.length - 1)];
  const img = da1Image(fr[0]);
  if (!img) return false;
  const width = Math.min(num(w, 0), num(opts.capW, Infinity));
  if (!(width > 0)) return false;
  const h = width * fr[1];
  const tones = FAMILY_TONES[family] || [INK, VERM];
  const post = posterized(img, opts.tone || tones[0], opts.tone2 || tones[1]);
  ctx.save();
  ctx.globalAlpha *= clamp(opts.alpha === undefined ? 0.75 : opts.alpha, 0, 0.88);
  ctx.translate(cx, cy);
  if (opts.rot) ctx.rotate(opts.rot);
  if (opts.flip) ctx.scale(-1, 1);
  if (opts.squashY) ctx.scale(1, opts.squashY);
  const dx = -fr[2] * width, dy = -fr[3] * h;
  if (post) {
    if (opts.outline !== false) {
      const o = clamp(width * 0.014, 1.4, 3.2);
      ctx.globalAlpha *= 0.92;
      for (const [ox, oy] of [[o, 0], [-o, 0], [0, o], [0, -o]]) {
        ctx.drawImage(post.sil, dx + ox, dy + oy, width, h);
      }
      ctx.globalAlpha /= 0.92;
    }
    ctx.drawImage(post.img, dx, dy, width, h);
  } else {
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(img, dx, dy, width, h);
  }
  ctx.restore();
  return true;
}
export const __da1Test = {
  families: Object.keys(DA1_SPRITE_DATA),
  frames: Object.values(DA1_SPRITE_DATA).reduce((n, f) => n + f.length, 0),
  texture: !!DA1_TEXTURE_DATA,
  loaded: () => [...da1Images.values()].filter((r) => r.ready).length,
  requested: () => da1Images.size,
  lite: () => DA1_LITE,
  palette: Object.freeze({ PAPER, PAPER_HI, INK, INK_BODY, INK_FAR, VERM, GOLD, INDIGO }),
  elementColors: Object.freeze(Object.fromEntries(
    Object.entries(ELEMENT_COLORS).map(([k, v]) => [k, Object.freeze({ ...v })]))),
  // Noir plein : gabarits par élément, vérifiables sans rendu.
  elementBody: Object.freeze(Object.fromEntries(
    Object.entries(ELEMENT_BODY).map(([k, v]) => [k, Object.freeze({ ...v })]))),
};

// ---------------------------------------------------------------------------
// Formes pleines fuselées (prototype noir plein) : chaque membre est
// UNE forme continue à largeur variable, effilement 20-30 % vers
// l'extrémité, pincement avant/après l'articulation pour la rendre
// perceptible sans boule. Aucune texture, aucun reflet.
// ---------------------------------------------------------------------------

// Chemin fuselé : pts = axe, widths = largeurs pleines par point.
// Bords en quadratiques lissées, extrémités fermées en pointe douce.
function solidPath(ctx, pts, widths) {
  const n = pts.length;
  if (n < 2) return;
  const left = [], right = [];
  for (let i = 0; i < n; i++) {
    let dx, dy;
    if (i === 0) { dx = pts[1][0] - pts[0][0]; dy = pts[1][1] - pts[0][1]; }
    else if (i === n - 1) { dx = pts[n - 1][0] - pts[n - 2][0]; dy = pts[n - 1][1] - pts[n - 2][1]; }
    else {
      const ax = pts[i][0] - pts[i - 1][0], ay = pts[i][1] - pts[i - 1][1];
      const bx = pts[i + 1][0] - pts[i][0], by = pts[i + 1][1] - pts[i][1];
      const la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1;
      dx = ax / la + bx / lb; dy = ay / la + by / lb;
    }
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l, ny = dx / l;
    const w = widths[i] / 2;
    left.push([pts[i][0] + nx * w, pts[i][1] + ny * w]);
    right.push([pts[i][0] - nx * w, pts[i][1] - ny * w]);
  }
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (let i = 1; i < n; i++) {
    ctx.quadraticCurveTo(left[i - 1][0], left[i - 1][1],
      (left[i - 1][0] + left[i][0]) / 2, (left[i - 1][1] + left[i][1]) / 2);
  }
  ctx.lineTo(left[n - 1][0], left[n - 1][1]);
  {
    const dx = pts[n - 1][0] - pts[n - 2][0], dy = pts[n - 1][1] - pts[n - 2][1];
    const l = Math.hypot(dx, dy) || 1;
    ctx.quadraticCurveTo(
      pts[n - 1][0] + (dx / l) * widths[n - 1] * 0.42,
      pts[n - 1][1] + (dy / l) * widths[n - 1] * 0.42,
      right[n - 1][0], right[n - 1][1]);
  }
  for (let i = n - 2; i >= 0; i--) {
    ctx.quadraticCurveTo(right[i + 1][0], right[i + 1][1],
      (right[i + 1][0] + right[i][0]) / 2, (right[i + 1][1] + right[i][1]) / 2);
  }
  ctx.lineTo(right[0][0], right[0][1]);
  {
    const dx = pts[0][0] - pts[1][0], dy = pts[0][1] - pts[1][1];
    const l = Math.hypot(dx, dy) || 1;
    ctx.quadraticCurveTo(
      pts[0][0] + (dx / l) * widths[0] * 0.42,
      pts[0][1] + (dy / l) * widths[0] * 0.42,
      left[0][0], left[0][1]);
  }
  ctx.closePath();
}
// Membre plein : 3 points (racine, articulation, extrémité) deviennent
// un profil 5 points pincé à 0,86 autour de l'articulation.
function solidLimb(ctx, pts, widths, color, edge) {
  let P = pts, W = widths;
  if (pts.length === 3) {
    P = [pts[0],
      [lerp(pts[0][0], pts[1][0], 0.78), lerp(pts[0][1], pts[1][1], 0.78)],
      pts[1],
      [lerp(pts[1][0], pts[2][0], 0.22), lerp(pts[1][1], pts[2][1], 0.22)],
      pts[2]];
    W = [widths[0], widths[1] * 0.86, widths[1], widths[1] * 0.86, widths[2]];
  }
  solidPath(ctx, P, W);
  ctx.fillStyle = color;
  ctx.fill();
  if (edge) {
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}
// Segment plein effilé (signature historique : demi-épaisseurs w1/w2).
// seed/tex ignorés : plus de texture, plus d'irrégularité de bord.
function inkSegment(ctx, x1, y1, x2, y2, w1, w2, color) {
  solidPath(ctx, [[x1, y1], [x2, y2]], [w1 * 2, Math.max(0.6, w2 * 2)]);
  ctx.fillStyle = color;
  ctx.fill();
}
// Disque plein (tête, poing, nœud). seed/tex ignorés.
function inkDisc(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}
// ---------------------------------------------------------------------------
// Vague 6 — identité d'effet par élément (juice + esthétique des attaques).
// Chaque élément a une forme, une courbure, une matière (gravité/drag),
// une durée de vie et un mouvement propres : deux éléments ne se
// distinguent jamais par la seule couleur. Métriques exportées et
// vérifiées distinctes deux à deux dans tests/smoke.mjs.
//   feu    flammes angulaires + braises qui montent (gravité négative)
//   eau    rubans courbes + gouttes qui retombent (courbure forte)
//   terre  éclats de roche lourds + poussière (gravité forte, drag faible)
//   air    arcs de pression transparents, éphémères, freinés net
//   foudre zigzags + afterimages, vie la plus courte, drag maximal
//   glace  cristaux facettés + givre, vie la plus longue, chute lente
// ---------------------------------------------------------------------------
export const ELEMENT_FX = Object.freeze({
  feu:    Object.freeze({ shape: 'flame',    motif: 'flames',   curvature: 0.15, life: 0.42, gravity: -280, drag: 2.2, spread: 0.75, size: 5.2, speedMul: 1.05, alpha: 0.95 }),
  eau:    Object.freeze({ shape: 'droplet',  motif: 'ribbons',  curvature: 0.95, life: 0.55, gravity: 540,  drag: 0.7, spread: 1.05, size: 4.6, speedMul: 0.92, alpha: 0.9 }),
  terre:  Object.freeze({ shape: 'rock',     motif: 'shards',   curvature: 0.05, life: 0.72, gravity: 920,  drag: 0.35, spread: 0.9, size: 5.6, speedMul: 0.85, alpha: 1 }),
  air:    Object.freeze({ shape: 'pressure', motif: 'pressure', curvature: 0.8,  life: 0.34, gravity: 0,    drag: 3.2, spread: 0.55, size: 7.5, speedMul: 1.25, alpha: 0.5 }),
  foudre: Object.freeze({ shape: 'zigzag',   motif: 'zigzag',   curvature: 0.0,  life: 0.18, gravity: 0,    drag: 4.2, spread: 1.3, size: 6.4, speedMul: 1.45, alpha: 1 }),
  glace:  Object.freeze({ shape: 'crystal',  motif: 'crystals', curvature: 0.1,  life: 0.85, gravity: 300,  drag: 0.9, spread: 0.85, size: 5.0, speedMul: 0.8, alpha: 0.92 }),
});
export const FX_ELEMENTS = Object.freeze(Object.keys(ELEMENT_FX));

// Glyphe élémentaire unitaire centré en (x, y), orienté par angle (rad),
// taille s. Une seule silhouette par élément, réutilisée par les
// particules, les traînées de projectile, le bord du swoosh et les
// motifs de zone : la forme reste reconnaissable à toutes les échelles.
function drawElementGlyph(ctx, element, x, y, s, angle, cols, alpha, seed = 0) {
  const a = clamp(alpha, 0, 1);
  if (a <= 0.01 || s <= 0) return;
  // Transformée manuelle (pas de save/translate/rotate/restore) :
  // les glyphes partent par centaines en particules, le budget
  // frame proxy est mesuré dans tests/smoke.mjs (vague 6).
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const px = (lx, ly) => x + (lx * cos - ly * sin) * s;
  const py = (lx, ly) => y + (lx * sin + ly * cos) * s;
  const poly = (pts) => {
    ctx.beginPath();
    pts.forEach(([lx, ly], i) => {
      if (i === 0) ctx.moveTo(px(lx, ly), py(lx, ly));
      else ctx.lineTo(px(lx, ly), py(lx, ly));
    });
    ctx.closePath();
  };
  // Cerclage d'encre commun : glyphe deux tons bordé, lisible sur
  // papier comme sur un corps noir.
  const edge = () => {
    ctx.strokeStyle = rgba(INK, a * 0.75);
    ctx.lineWidth = Math.max(0.8, s * 0.14);
    ctx.stroke();
  };
  if (element === 'feu') {
    // Flamme angulaire : pointe décalée, arêtes droites uniquement.
    ctx.fillStyle = rgba(cols.color, a);
    poly([[1.5, 0], [0.1, -0.62], [-0.55, -0.2], [-1.15, 0], [-0.4, 0.42], [0.35, 0.55]]);
    ctx.fill();
    edge();
    ctx.fillStyle = rgba(cols.color2, a * 0.9);
    poly([[0.95, 0], [-0.1, -0.3], [-0.55, 0.12], [0.1, 0.28]]);
    ctx.fill();
    // Braise détachée derrière la flamme.
    ctx.fillStyle = rgba(cols.color2, a * 0.85);
    ctx.beginPath();
    ctx.arc(px(-1.45, 0.25), py(-1.45, 0.25), Math.max(0.7, s * 0.16), 0, TAU);
    ctx.fill();
  } else if (element === 'eau') {
    // Goutte / ruban courbe : quadratiques uniquement, reflet décalé.
    ctx.fillStyle = rgba(cols.color, a * 0.92);
    ctx.beginPath();
    ctx.moveTo(px(1.35, 0), py(1.35, 0));
    ctx.quadraticCurveTo(px(0.2, -0.95), py(0.2, -0.95), px(-0.85, -0.4), py(-0.85, -0.4));
    ctx.quadraticCurveTo(px(-1.25, 0), py(-1.25, 0), px(-0.85, 0.4), py(-0.85, 0.4));
    ctx.quadraticCurveTo(px(0.2, 0.95), py(0.2, 0.95), px(1.35, 0), py(1.35, 0));
    ctx.fill();
    edge();
    ctx.fillStyle = rgba(CREAM, a * 0.9);
    ctx.beginPath();
    ctx.arc(px(0.35, -0.32), py(0.35, -0.32), Math.max(0.7, s * 0.18), 0, TAU);
    ctx.fill();
  } else if (element === 'terre') {
    // Éclat de roche : polygone irrégulier déterministe, facette sombre.
    ctx.fillStyle = rgba(mix(cols.color, INK, 0.35), a);
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const aa = (i / 6) * TAU;
      const rad = 0.62 + hash(seed * 31 + i * 83) * 0.55;
      pts.push([Math.cos(aa) * rad, Math.sin(aa) * rad]);
    }
    poly(pts);
    ctx.fill();
    edge();
    ctx.strokeStyle = rgba(cols.color2, a * 0.85);
    ctx.lineWidth = Math.max(0.8, s * 0.16);
    line(ctx, px(-0.45, -0.15), py(-0.45, -0.15), px(0.35, 0.3), py(0.35, 0.3));
  } else if (element === 'air') {
    // Arc de pression : croissant transparent, jamais de remplissage plein.
    ctx.strokeStyle = rgba(cols.color2, a);
    ctx.lineWidth = Math.max(1.2, s * 0.34);
    ctx.beginPath();
    ctx.arc(px(-0.55, 0), py(-0.55, 0), s * 1.15, angle - 1.05, angle + 1.05);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color, a * 0.55);
    ctx.lineWidth = Math.max(2, s * 0.62);
    ctx.beginPath();
    ctx.arc(px(-0.8, 0), py(-0.8, 0), s * 1.0, angle - 0.8, angle + 0.8);
    ctx.stroke();
  } else if (element === 'foudre') {
    // Zigzag sec + afterimage décalée (copie fantôme derrière) :
    // cinq segments droits par copie, aucun remplissage ni courbe —
    // la signature foudre est du lineTo pur, à l'opposé des ellipses
    // et facettes pleines de la terre.
    for (const [off, al, wdt] of [[-0.55, a * 0.35, 0.5], [0, a, 0.3]]) {
      ctx.strokeStyle = rgba(off ? cols.color : cols.color2, al);
      ctx.lineWidth = Math.max(1, s * wdt);
      ctx.beginPath();
      ctx.moveTo(px(off - 1.3, 0), py(off - 1.3, 0));
      for (let i = 1; i <= 5; i++) {
        const lx = off - 1.3 + (i / 5) * 2.6;
        const ly = i === 5 ? 0 : (hash(seed * 17 + i * 41) - 0.5) * 1.5;
        ctx.lineTo(px(lx, ly), py(lx, ly));
      }
      ctx.stroke();
    }
  } else if (element === 'glace') {
    // Cristal facetté : losange allongé + arête centrale blanche.
    ctx.fillStyle = rgba(cols.color, a * 0.92);
    ctx.strokeStyle = rgba(INK, a * 0.8);
    ctx.lineWidth = Math.max(0.8, s * 0.15);
    poly([[1.6, 0], [0.15, -0.55], [-1.05, -0.24], [-0.65, 0], [-1.05, 0.24], [0.15, 0.55]]);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = rgba(INK, a * 0.55);
    ctx.lineWidth = Math.max(0.7, s * 0.12);
    line(ctx, px(1.35, 0), py(1.35, 0), px(-0.6, 0), py(-0.6, 0));
    // Facettes : arêtes de la pointe vers les coins de base.
    ctx.strokeStyle = rgba(cols.color2, a * 0.75);
    line(ctx, px(1.6, 0), py(1.6, 0), px(0.15, -0.55), py(0.15, -0.55));
    line(ctx, px(1.6, 0), py(1.6, 0), px(0.15, 0.55), py(0.15, 0.55));
    line(ctx, px(0.15, -0.55), py(0.15, -0.55), px(0.15, 0.55), py(0.15, 0.55));
  } else {
    ctx.fillStyle = rgba(cols.color, a);
    ctx.beginPath();
    ctx.arc(x, y, s * 0.7, 0, TAU);
    ctx.fill();
  }
}

// Motif de zone par élément : silhouette d'effet unique, bornée à
// 12 glyphes, alpha plafonné pour ne jamais masquer hitbox ni
// personnage (les zones se dessinent sous les combattants de toute
// façon). (x, y) = centre, w/h = emprise moteur de la zone.
function drawElementMotif(ctx, element, x, y, w, h, cols, t, alpha = 1) {
  const fx = ELEMENT_FX[element];
  if (!fx) return;
  const a = clamp(alpha, 0, 1) * 0.38;
  const n = 7;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  for (let i = 0; i < n; i++) {
    const frac = (i + 0.5) / n;
    const gx = x + (frac - 0.5) * Math.min(w, 460) * 0.86;
    const seed = i * 7 + 3;
    if (element === 'feu') {
      const fh = (16 + hash(seed) * 22) * (0.8 + 0.3 * Math.sin(t * 15 + i * 2.1));
      drawElementGlyph(ctx, element, gx, y + h * 0.32 - fh * 0.4, fh * 0.55,
        -Math.PI / 2 + Math.sin(t * 11 + i) * 0.18, cols, a, seed);
    } else if (element === 'eau') {
      const gy = y + Math.sin(t * 3.2 + frac * 9) * h * 0.16;
      drawElementGlyph(ctx, element, gx, gy, 9 + hash(seed) * 5,
        Math.cos(t * 3.2 + frac * 9) * 0.35, cols, a * 0.9, seed);
      // Ruban courbe reliant les gouttes.
      ctx.strokeStyle = rgba(cols.color2, a * 0.4);
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(gx - 18, gy + 8);
      ctx.quadraticCurveTo(gx, gy - 6, gx + 18, gy + 8);
      ctx.stroke();
    } else if (element === 'terre') {
      const gy = y + h * 0.36 - hash(seed) * 10;
      drawElementGlyph(ctx, element, gx, gy, 8 + hash(seed * 3) * 7,
        hash(seed * 5) * TAU, cols, a, seed);
      // Ondes de sol : anneau elliptique plein fin et nappe de
      // poussière elliptique diluée autour de chaque éclat — la
      // signature terre est l'ellipse au sol, jamais le zigzag.
      const groundY = y + h * 0.42;
      const waveR = 20 + hash(seed) * 14;
      ctx.fillStyle = rgba(cols.color2, a * 0.16);
      ctx.beginPath();
      ctx.ellipse(gx + 10, groundY, waveR, 6, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(cols.color, a * 0.55);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(gx + 10, groundY, waveR * 0.72, 4.2, 0, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = rgba(cols.color, a * 0.10);
      ctx.beginPath();
      ctx.ellipse(gx + 10, groundY, waveR * 1.35, 8.5, 0, 0, TAU);
      ctx.fill();
    } else if (element === 'air') {
      const gy = y + (hash(seed) - 0.5) * h * 0.55 + Math.sin(t * 6 + i * 1.7) * 5;
      drawElementGlyph(ctx, element, gx, gy, 13 + hash(seed) * 8, 0, cols, a * 0.75, seed);
    } else if (element === 'foudre') {
      const gy = y + (hash(seed) - 0.5) * h * 0.5;
      const flick = hash(Math.floor(t * 24) * 13 + i) > 0.35 ? 1 : 0.25;
      drawElementGlyph(ctx, element, gx, gy, 11 + hash(seed) * 6,
        Math.PI / 2 + (hash(seed * 7) - 0.5) * 0.7, cols, a * flick, seed + Math.floor(t * 24));
    } else if (element === 'glace') {
      const gy = y + h * 0.3 - hash(seed) * h * 0.35;
      drawElementGlyph(ctx, element, gx, gy, 8 + hash(seed) * 7,
        -Math.PI / 2 + (hash(seed * 9) - 0.5) * 0.8, cols, a, seed);
      // Givre : croix fine au sol.
      ctx.strokeStyle = rgba(CREAM, a * 0.55);
      ctx.lineWidth = 1.3;
      const s = 5 + hash(seed * 11) * 5;
      line(ctx, gx - s, y + h * 0.42, gx + s, y + h * 0.42);
      line(ctx, gx, y + h * 0.42 - s * 0.6, gx, y + h * 0.42 + s * 0.6);
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Particules
// ---------------------------------------------------------------------------

export class Particles {
  // Pool préalloué (alignement technique vague 6) : max objets créés
  // une fois à la construction, recyclés via la pile libre — zéro
  // allocation par spawn en combat, plafond structurel (list ne peut
  // pas dépasser le pool). Échelle adaptative : setQuality (0,3..1).
  constructor(max = 700) {
    this.max = max;
    this.list = [];
    this.pool = Array.from({ length: max }, () => ({
      x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 3,
      color: CREAM, gravity: 0, drag: 1.6, shape: 'circle',
      shrink: true, glow: true, rot: 0, vr: 0,
    }));
    this._free = [...this.pool];
    this.quality = 1;
    this._qualityCarry = 0;
    this._overwrite = 0;
  }

  get count() {
    return this.list.length;
  }
  get poolSize() {
    return this.pool.length;
  }

  clear() {
    for (const p of this.list) this._free.push(p);
    this.list.length = 0;
    this._qualityCarry = 0;
  }

  // Qualité adaptative : scale est borné à [0,3 ; 1]. Le reste fractionnaire
  // est reporté d'un spawn à l'autre, donc même les émissions d'une seule
  // particule respectent le taux demandé sur la durée.
  setQuality(scale) {
    this.quality = clamp(num(scale, 1), 0.3, 1);
    if (this.quality >= 1) this._qualityCarry = 0;
    return this.quality;
  }

  // spawn(x, y, opts) — opts : count, color, color2, speed, angle, spread,
  // vx, vy, life, size, gravity, drag, shape ('circle'|'spark'|'shard'|
  // 'ring'|'smoke'), shrink, glow.
  spawn(x, y, opts = {}) {
    const requested = Math.max(1, Math.floor(num(opts.count, 1)));
    this._qualityCarry += requested * this.quality;
    const count = Math.floor(this._qualityCarry + 1e-9);
    this._qualityCarry = Math.max(0, this._qualityCarry - count);
    if (count <= 0) return;
    const baseAngle = num(opts.angle, -Math.PI / 2);
    const spread = num(opts.spread, TAU);
    for (let i = 0; i < count; i++) {
      // Plafond dur structurel : à saturation on recycle la plus
      // ancienne en place (curseur tournant, O(1), aucune allocation).
      let p;
      if (this._free.length) {
        p = this._free.pop();
        this.list.push(p);
      } else {
        this._overwrite = (this._overwrite + 1) % this.max;
        p = this.list[this._overwrite];
      }
      const a = baseAngle + (Math.random() - 0.5) * spread;
      const sp = num(opts.speed, 120) * (0.35 + Math.random() * 0.85);
      const life = num(opts.life, 0.6) * (0.6 + Math.random() * 0.8);
      p.x = x; p.y = y;
      p.vx = num(opts.vx, 0) + Math.cos(a) * sp;
      p.vy = num(opts.vy, 0) + Math.sin(a) * sp;
      p.life = life;
      p.maxLife = life;
      p.size = num(opts.size, 3.5) * (0.6 + Math.random() * 0.9);
      p.color = opts.color2 && Math.random() < 0.45 ? opts.color2 : (opts.color || CREAM);
      p.gravity = num(opts.gravity, 0);
      p.drag = num(opts.drag, 1.6);
      p.shape = opts.shape || 'circle';
      p.shrink = opts.shrink !== false;
      p.glow = opts.glow !== false;
      p.rot = Math.random() * TAU;
      p.vr = (Math.random() - 0.5) * 14;
    }
  }

  burst(x, y, color, n = 24, speed = 280) {
    this.spawn(x, y, { count: n, color, speed, life: 0.55, size: 3.6, shape: 'spark' });
    this.spawn(x, y, { count: Math.ceil(n / 2), color, speed: speed * 0.45, life: 0.8, size: 4.5, shape: 'circle' });
  }

  // Vague 6 — émission signée par élément : forme, matière, durée et
  // dispersion viennent d'ELEMENT_FX. Passe par spawn() donc qualité
  // adaptative et plafond s'appliquent exactement comme avant.
  // opts : count, angle, speed, vx, vy, sizeMul, lifeMul.
  spawnElement(x, y, element, opts = {}) {
    const fx = ELEMENT_FX[element];
    if (!fx) { this.burst(x, y, opts.color || CREAM, opts.count || 12, opts.speed || 280); return; }
    const cols = ELEMENT_COLORS[element];
    this.spawn(x, y, {
      count: opts.count || 10,
      color: cols.color, color2: cols.color2,
      shape: fx.shape,
      angle: opts.angle, spread: opts.spread ?? fx.spread,
      speed: (opts.speed || 300) * fx.speedMul,
      vx: opts.vx, vy: opts.vy,
      life: fx.life * (opts.lifeMul || 1),
      size: fx.size * (opts.sizeMul || 1),
      gravity: fx.gravity, drag: fx.drag,
      glow: element !== 'terre',
    });
    // Matière secondaire : braises (feu), poussière (terre), givre (glace).
    if (element === 'feu' || element === 'terre' || element === 'glace') {
      this.spawn(x, y, {
        count: Math.ceil((opts.count || 10) / 3),
        color: element === 'terre' ? cols.color2 : cols.color2,
        shape: element === 'terre' ? 'smoke' : 'circle',
        angle: opts.angle, spread: (opts.spread ?? fx.spread) * 1.3,
        speed: (opts.speed || 300) * 0.38,
        vx: opts.vx, vy: opts.vy,
        life: fx.life * 1.7, size: element === 'terre' ? 9 : 2.6,
        gravity: element === 'feu' ? -170 : element === 'glace' ? 60 : -30,
        drag: 1.8,
      });
    }
  }

  burstElement(x, y, element, n = 18, speed = 320, angle) {
    this.spawnElement(x, y, element, { count: n, speed, angle });
  }

  update(dt) {
    const step = clamp(num(dt, 0), 0, 0.05);
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life -= step;
      if (p.life <= 0) {
        list[i] = list[list.length - 1];
        list.pop();
        this._free.push(p); // retour au pool préalloué
        continue;
      }
      const dragF = Math.exp(-p.drag * step);
      p.vx *= dragF;
      p.vy = p.vy * dragF + p.gravity * step;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.rot += p.vr * step;
    }
  }

  draw(ctx) {
    if (!ctx || this.list.length === 0) return;
    ctx.save();
    ctx.lineCap = 'round';
    // Éclats deux tons en multiply sur papier, fumée = encre diluée
    // en source-over. Aucune passe additive (fond clair).
    for (const pass of ['glow', 'smoke']) {
      ctx.globalCompositeOperation = pass === 'glow' ? 'multiply' : 'source-over';
      for (const p of this.list) {
        const isSmoke = p.shape === 'smoke';
        if ((pass === 'smoke') !== isSmoke) continue;
        const t = clamp(p.life / p.maxLife, 0, 1);
        const fade = t < 0.7 ? t / 0.7 : 1;
        const size = p.shrink ? p.size * (0.35 + 0.65 * t) : p.size;
        // Vague 6 : formes signées par élément, orientées par la vitesse
        // (la flamme monte, la goutte suit sa chute, le cristal tourne).
        const glyphEl = { flame: 'feu', droplet: 'eau', rock: 'terre',
          pressure: 'air', zigzag: 'foudre', crystal: 'glace' }[p.shape];
        if (glyphEl) {
          const sp = Math.hypot(p.vx, p.vy);
          const ang = p.shape === 'rock' || p.shape === 'crystal'
            ? p.rot
            : sp > 24 ? Math.atan2(p.vy, p.vx) : -Math.PI / 2;
          const cols = { color: inkColor(p.color), color2: PAPER, glow: inkColor(p.color) };
          drawElementGlyph(ctx, glyphEl, p.x, p.y, size,
            ang, cols, ELEMENT_FX[glyphEl].alpha * fade, Math.floor(p.rot * 10));
        } else if (p.shape === 'spark') {
          ctx.strokeStyle = rgba(inkColor(p.color), 0.9 * fade);
          ctx.lineWidth = Math.max(1, size * 0.55);
          line(ctx, p.x, p.y, p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        } else if (p.shape === 'shard') {
          ctx.fillStyle = rgba(inkColor(p.color), 0.95 * fade);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.beginPath();
          ctx.moveTo(size * 1.4, 0);
          ctx.lineTo(-size, size * 0.7);
          ctx.lineTo(-size * 0.5, -size * 0.8);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else if (p.shape === 'ring') {
          const r = size * (1 + (1 - t) * 4);
          ctx.strokeStyle = rgba(inkColor(p.color), 0.8 * fade);
          ctx.lineWidth = Math.max(1, 3 * t);
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, TAU);
          ctx.stroke();
        } else if (isSmoke) {
          ctx.fillStyle = rgba(inkColor(p.color), 0.16 * fade);
          ctx.beginPath();
          ctx.arc(p.x, p.y, size * (1.6 - t * 0.6), 0, TAU);
          ctx.fill();
        } else {
          ctx.fillStyle = rgba(inkColor(p.color), 0.92 * fade);
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(0.6, size), 0, TAU);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Vague 6 — couche d'impact : impact frames au point de contact +
// nombres de dégâts (pops). Purement visuelle, aucun effet simulation.
// - Impact frame : éclair radial + cœur blanc, 2 frames (3 si dégâts
//   >= 11), figée pendant le hitstop comme le reste de l'image (le
//   moteur n'avance cette couche que hors hitstop).
// - Pop : nombre entier, monte et s'estompe en 0,65 s, taille bornée
//   15..25 px, contour sombre lisible sur fond clair comme sombre.
//   Les coups répétés sur la même cible à moins de 0,25 s fusionnent
//   (somme) : un combo multi-hit reste un seul nombre lisible.
// Plafonds durs : 24 impacts, 12 pops — les plus anciens sautent.
// ---------------------------------------------------------------------------
export const IMPACT_FX = Object.freeze({
  maxImpacts: 24, maxPops: 12, popLife: 0.65, popMergeWindow: 0.25,
  popRise: 52, popSizeMin: 15, popSizeMax: 25,
});
export class ImpactLayer {
  constructor() { this.impacts = []; this.pops = []; }
  clear() { this.impacts.length = 0; this.pops.length = 0; }
  get count() { return this.impacts.length + this.pops.length; }

  // damage pilote taille/durée, angle = direction d'éjection (rad).
  spawnImpact(x, y, element, damage = 6, angle = 0) {
    const dmg = clamp(num(damage, 6), 0, 40);
    const frames = dmg >= 11 ? 3 : 2;
    this.impacts.push({
      x, y, element: ELEMENT_FX[element] ? element : 'feu',
      damage: dmg, angle: num(angle, 0),
      life: frames / 60, maxLife: frames / 60,
      r: clamp(16 + dmg * 2.1, 18, 52),
      seed: Math.random() * 100,
    });
    if (this.impacts.length > IMPACT_FX.maxImpacts) this.impacts.shift();
  }

  spawnPop(x, y, element, damage = 6, key = null) {
    const dmg = Math.round(clamp(num(damage, 0), 0, 99));
    if (dmg <= 0) return;
    if (key !== null) {
      const recent = this.pops.find((p) => p.key === key
        && p.maxLife - p.life < IMPACT_FX.popMergeWindow);
      if (recent) {
        recent.damage = Math.min(99, recent.damage + dmg);
        recent.x = x; recent.y = y;
        recent.life = Math.max(recent.life, recent.maxLife * 0.8);
        return;
      }
    }
    this.pops.push({
      x, y, key, damage: dmg,
      element: ELEMENT_FX[element] ? element : 'feu',
      life: IMPACT_FX.popLife, maxLife: IMPACT_FX.popLife,
      drift: (Math.random() - 0.5) * 26,
    });
    if (this.pops.length > IMPACT_FX.maxPops) this.pops.shift();
  }

  update(dt) {
    const step = clamp(num(dt, 0), 0, 0.05);
    for (const list of [this.impacts, this.pops]) {
      for (let i = list.length - 1; i >= 0; i--) {
        list[i].life -= step;
        if (list[i].life <= 0) { list[i] = list[list.length - 1]; list.pop(); }
      }
    }
  }

  draw(ctx) {
    if (!ctx) return;
    ctx.save();
    ctx.lineCap = 'round';
    // Impact frames : sprite postérisé cerclé orienté par
    // l'éjection + glyphe élémentaire au centre. Repli code : rayons
    // d'encre élémentaires. 2-3 frames tenues, aucun fondu interpolé.
    for (const im of this.impacts) {
      const cols = ELEMENT_COLORS[im.element];
      const k = clamp(im.life / im.maxLife, 0, 1); // 1 -> 0
      const frame = k > 0.66 ? 0 : k > 0.33 ? 1 : 2;
      const size = im.r * (3.6 + frame * 0.8);
      const drawn = drawSprite(ctx, 'impact', frame, im.x, im.y, size,
        { alpha: 0.62, capW: 168, rot: im.angle * 0.35, flip: Math.cos(im.angle) < 0,
          tone: cols.color, tone2: cols.color2 });
      if (!drawn) {
        ctx.globalCompositeOperation = 'multiply';
        ctx.strokeStyle = rgba(INK, 0.9 * k);
        ctx.lineWidth = 2.6;
        for (let i = 0; i < 8; i++) {
          const a = im.angle + (i / 8) * TAU + hash(im.seed + i) * 0.3;
          const r0 = im.r * 0.30;
          const r1 = im.r * (0.85 + hash(im.seed * 3 + i) * 0.55);
          line(ctx, im.x + Math.cos(a) * r0, im.y + Math.sin(a) * r0,
            im.x + Math.cos(a) * r1, im.y + Math.sin(a) * r1);
        }
        ctx.globalCompositeOperation = 'source-over';
      }
      // Étincelle prototype centrée sur le contact : étoile élément,
      // cœur crème, diamètre selon les dégâts. Contact lisible même
      // quand le sprite n'est pas chargé.
      for (const [rr, col] of [[im.r * 0.62, cols.color], [im.r * 0.34, CREAM]]) {
        ctx.fillStyle = rgba(col, 0.95);
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * TAU + im.angle + 0.3;
          const rad = i % 2 === 0 ? rr : rr * 0.38;
          const px = im.x + Math.cos(a) * rad;
          const py = im.y + Math.sin(a) * rad * 0.88;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        if (col !== CREAM) {
          ctx.strokeStyle = rgba(INK, 0.8);
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      }
      drawElementGlyph(ctx, im.element, im.x, im.y, im.r * 0.30,
        im.angle, cols, 0.95, Math.floor(im.seed));
    }
    // Pops : nombre encre élémentaire, halo crème, serif.
    ctx.globalCompositeOperation = 'source-over';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of this.pops) {
      const age = p.maxLife - p.life;
      const k = clamp(p.life / p.maxLife, 0, 1);
      const alpha = k < 0.4 ? k / 0.4 : 1;
      const popIn = age < 0.09 ? 0.7 + 0.3 * easeOutBack(age / 0.09) : 1;
      const size = clamp(IMPACT_FX.popSizeMin + p.damage * 0.55,
        IMPACT_FX.popSizeMin, IMPACT_FX.popSizeMax) * popIn;
      const px = p.x + p.drift * (age / p.maxLife);
      const py = p.y - IMPACT_FX.popRise * easeOutCubic(age / p.maxLife);
      ctx.font = `700 ${size.toFixed(1)}px Georgia, 'Times New Roman', serif`;
      ctx.lineWidth = Math.max(3, size * 0.22);
      ctx.strokeStyle = rgba(PAPER, 0.92 * alpha);
      ctx.strokeText(String(p.damage), px, py);
      ctx.fillStyle = rgba(ELEMENT_COLORS[p.element].color, alpha);
      ctx.fillText(String(p.damage), px, py);
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Arène
// ---------------------------------------------------------------------------

// Budgets visuels de l'arène : papier + lavis généré en fond
// (parallaxe 0,1), silhouette code intermédiaire (0,25), jeu (1,0),
// horizon à 62 % du cadre, contraste décor plafonné (image déjà
// fondue papier 45 %, dessinée à globalAlpha 0,58 : opacité effective
// ~20 %), aucun dégradé, aucun élément décor noir pur.
export const ARENA_VISUAL = Object.freeze({
  parallax: Object.freeze({ bg: 0.1, far: 0.1, mid: 0.25, game: 1, stars: 0.05, ring: 0.14, shards: 0.26, mist: 0.32 }),
  decorAlpha: 0.58,
  horizonFrac: 0.62,
  ambientMax: 40,        // motes d'ambiance à qualité 1
  starsMax: 80,
  shardsMax: 10,
  dominantAlphaMax: 0.15,
  gradientMax: 14,       // dégradés créés par drawArena (plateformes incluses)
});

export function ambientCountForQuality(quality) {
  const q = clamp(num(quality, 1), 0.3, 1);
  return Math.round(ARENA_VISUAL.ambientMax * q);
}

// Élément dominant = qui mène le match (vies, puis % subi, puis jauge
// d'ultime). Pure, sans effet de bord. Marge faible = lumière neutre
// faible ; même élément des deux côtés = sa couleur, intensité modérée.
// Intensité = alpha maximal du halo, toujours <= dominantAlphaMax.
export function dominantArenaLight(fighters) {
  const neutral = { element: null, color: '#5b7fc4', color2: '#9fc2ff', intensity: 0.05, margin: 0, leader: -1 };
  if (!Array.isArray(fighters) || fighters.length < 2) return neutral;
  const alive = fighters.filter((f) => f && !f.dead && ELEMENT_COLORS[f.element]);
  if (alive.length < 2) {
    if (alive.length === 1) {
      const c = colorsOf(alive[0]);
      return { element: alive[0].element, color: c.color, color2: c.color2,
        intensity: 0.10, margin: 120, leader: alive[0].playerIndex ?? 0 };
    }
    return neutral;
  }
  const [a, b] = alive;
  if (a.element === b.element) {
    const c = colorsOf(a);
    return { element: a.element, color: c.color, color2: c.color2,
      intensity: 0.08, margin: 0, leader: -1 };
  }
  const score = (f) => num(f.stocks, 3) * 120
    - Math.min(Math.max(num(f.percent, 0), 0), 200) * 0.55
    + clamp(num(f.ultGauge, 0) / 260, 0, 1) * 18;
  const margin = score(a) - score(b);
  if (Math.abs(margin) <= 12) return { ...neutral, margin };
  const lead = margin > 0 ? a : b;
  const c = colorsOf(lead);
  return {
    element: lead.element, color: c.color, color2: c.color2,
    intensity: clamp(0.05 + Math.abs(margin) / 1600, 0.05, ARENA_VISUAL.dominantAlphaMax),
    margin, leader: lead.playerIndex ?? (margin > 0 ? 0 : 1),
  };
}

// Crête seedée d'un plan de fond : polygone plat très pâle, sommets
// irréguliers déterministes (hash), base sous l'horizon. Aucun arc,
// aucun noir : le contraste du décor reste plafonné loin sous celui
// des combattants. centerX = centre monde du plan (parallaxe déjà
// appliquée par l'appelant), baseY = ligne d'horizon du plan.
function drawRidge(ctx, centerX, baseY, span, amp, seed, style) {
  const n = 26;
  ctx.fillStyle = style;
  ctx.beginPath();
  ctx.moveTo(centerX - span / 2, baseY + 260);
  for (let i = 0; i <= n; i++) {
    const fx = centerX - span / 2 + (i / n) * span;
    const edge = Math.sin((i / n) * Math.PI); // crêtes plus basses aux bords
    const peak = (0.35 + hash(seed + i * 17) * 0.85)
      * (0.55 + 0.45 * Math.sin(i * 0.9 + seed));
    ctx.lineTo(fx, baseY - amp * edge * Math.max(0.12, peak));
  }
  ctx.lineTo(centerX + span / 2, baseY + 260);
  ctx.closePath();
  ctx.fill();
}

export function drawArena(ctx, time = 0, opts = {}) {
  if (!ctx) return;
  const quality = clamp(num(opts.quality, 1), 0.3, 1);
  const light = opts.light || dominantArenaLight(opts.fighters);
  // Caméra lue défensivement : game.js passe camX/camY (combat et
  // fond de menu) ; camScale/scale/zoom optionnels si un appelant les
  // fournit un jour, repli 0,92 (échelle du fond de menu / caméra
  // proche). Le ctx arrive déjà translaté -cam et scalé : un plan de
  // parallaxe p se dessine décalé de cam*(1-p) en coordonnées monde
  // pour ne bouger que de p fois la caméra à l'écran.
  const camX = num(opts.camX, num(opts.cameraX, 0));
  const camY = num(opts.camY, num(opts.cameraY, -90));
  const camScale = clamp(num(opts.camScale, num(opts.scale, num(opts.zoom, 0.92))), 0.2, 1.4);
  // Horizon à 62 % de la hauteur cadre (720 px logiques) : en monde,
  // camY + (0,62-0,5)*720/scale. À camY=-90, scale 0,92 : ~+4, la
  // ligne d'eau du lavis tombe juste sous la plateforme principale.
  const horizonY = camY + (ARENA_VISUAL.horizonFrac - 0.5) * 720 / camScale;
  ctx.save();

  // Papier plein cadre (couvre les limites ±1180/-1850/780) : c'est
  // la feuille, elle ne bouge pas avec la caméra.
  ctx.fillStyle = PAPER;
  ctx.fillRect(-1500, -2100, 3000, 3050);

  // Plan fond (parallaxe 0,1) : lavis généré DECOR_ARENA, déjà fondu
  // papier 45 %, dessiné à 0,58 par-dessus le papier (opacité
  // effective ~20 %, luminance min relevée : aucun noir pur décor).
  // Largeur calée pour garder temple/torii aux bords du cadre au zoom
  // de combat et couvrir le cadre au dézoom ; la ligne d'eau de
  // l'image (~68 % de sa hauteur) est posée sur l'horizon 62 %.
  // Repli code si l'image n'est pas chargée : crête lointaine pâle.
  const bgX = camX * (1 - ARENA_VISUAL.parallax.bg);
  const bgY = camY * (1 - ARENA_VISUAL.parallax.bg);
  const decorImg = DECOR_ARENA_DATA ? da1Image(DECOR_ARENA_DATA) : null;
  if (decorImg) {
    const imgW = clamp(1650 / camScale, 1850, 4300);
    const aspect = decorImg.naturalHeight / Math.max(1, decorImg.naturalWidth);
    const imgH = imgW * (Number.isFinite(aspect) && aspect > 0 ? aspect : 9 / 16);
    ctx.save();
    ctx.globalAlpha = ARENA_VISUAL.decorAlpha;
    ctx.drawImage(decorImg,
      bgX - imgW / 2,
      horizonY - imgH * 0.68 + (bgY - camY) * 0.1,
      imgW, imgH);
    ctx.restore();
  } else {
    drawRidge(ctx, bgX, horizonY - 26, 3400, 190, 41, 'rgba(138,127,106,0.13)');
    drawRidge(ctx, bgX * 1.02, horizonY - 6, 3000, 120, 97, 'rgba(138,127,106,0.10)');
  }

  // Plan intermédiaire (parallaxe 0,25) : silhouette code de crêtes
  // seedées très pâles devant le lavis, derrière le jeu. Deux crêtes
  // décalées, alpha <= 0,16 : profondeur sans concurrence.
  const midX = camX * (1 - ARENA_VISUAL.parallax.mid);
  drawRidge(ctx, midX, horizonY + 34, 3000, 96, 211, 'rgba(120,105,82,0.15)');
  drawRidge(ctx, midX * 0.98 + 140, horizonY + 74, 2800, 58, 307, 'rgba(120,105,82,0.11)');

  // Brume d'horizon : deux filets papier qui fondent la base des
  // crêtes dans la feuille, aucun trait qui se lise plateforme.
  ctx.strokeStyle = 'rgba(250,245,234,0.5)';
  ctx.lineWidth = 10;
  line(ctx, midX - 1500, horizonY + 40, midX + 1500, horizonY + 40);
  ctx.strokeStyle = 'rgba(138,127,106,0.20)';
  ctx.lineWidth = 2;
  line(ctx, midX - 1100, horizonY + 58, midX + 1100, horizonY + 58);
  ctx.strokeStyle = rgba(VERM, 0.5);
  ctx.lineWidth = 3;
  line(ctx, -34, horizonY + 58, 34, horizonY + 58);

  // Grain de la feuille, discret, fixe (pas de parallaxe : c'est le
  // papier, pas le décor). Réduit pour financer les plans de fond
  // dans le budget d'ops de l'arène.
  {
    const nDots = Math.round(64 * quality);
    ctx.fillStyle = 'rgba(90,75,55,0.10)';
    for (let i = 0; i < nDots; i++) {
      ctx.fillRect(-1250 + hash(i * 3 + 1) * 2500, -1000 + hash(i * 3 + 2) * 1800, 1.4, 1.4);
    }
    const nFib = Math.round(14 * quality);
    ctx.strokeStyle = 'rgba(138,127,106,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < nFib; i++) {
      const fx = -1250 + hash(i * 7 + 3) * 2500;
      const fy = -1000 + hash(i * 7 + 4) * 1800;
      const a = hash(i * 7 + 5) * Math.PI;
      const l = 6 + hash(i * 7 + 6) * 18;
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + Math.cos(a) * l, fy + Math.sin(a) * l);
    }
    ctx.stroke();
  }

  // Plateformes du plan de jeu (parallaxe 1,0) : biseau, bord
  // supérieur crème = surface moteur exacte, dessous irrégulier
  // seedé. La lumière dominante ne teinte que le filet sous le
  // dessus : information, pas décor.
  for (const p of THIN_PLATFORMS) drawThinPlatform(ctx, p, light);
  drawMainPlatform(ctx, light);

  ctx.restore();
}

// Dessous irrégulier seedé d'une plateforme : de (x1,yTop) à (x2,yTop)
// en passant par des points de profondeur depthAt(frac) + bruit hash,
// extrémités relevées (biseau). Déterministe : même roche chaque frame.
function platformUnderside(ctx, x1, x2, yTop, depthAt, seed, steps) {
  for (let i = 1; i < steps; i++) {
    const frac = i / steps;
    const px = lerp(x1, x2, frac);
    const jitter = (hash(seed + i * 29) - 0.5) * 7;
    ctx.lineTo(px, yTop + Math.max(3, depthAt(frac) + jitter));
  }
}

// Plateforme fine : lame noire biseautée, dessus crème dont le bord
// supérieur est exactement la surface moteur (y), dessous rocheux
// irrégulier seedé, extrémités effilées relevées.
function drawThinPlatform(ctx, p, light) {
  const { x, y, w } = p;
  const seed = Math.round(x * 3 + y);
  ctx.save();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(x, y + 3);
  ctx.lineTo(x + w, y + 3);
  ctx.lineTo(x + w - 14, y + 9);
  platformUnderside(ctx, x + w - 14, x + 14, y + 3,
    (frac) => 9 + Math.sin(frac * Math.PI) * 7, seed, 7);
  ctx.lineTo(x + 14, y + 9);
  ctx.closePath();
  ctx.fill();
  // Strate claire dans la masse, suit le dessous.
  ctx.strokeStyle = 'rgba(250,245,234,0.22)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x + 18, y + 8);
  ctx.quadraticCurveTo(x + w / 2, y + 15, x + w - 18, y + 8);
  ctx.stroke();
  // Dessus crème : bord supérieur = surface moteur exacte.
  ctx.fillStyle = CREAM;
  ctx.fillRect(x, y, w, 3);
  if (light && light.element) {
    ctx.fillStyle = rgba(light.color, clamp(light.intensity * 2.2, 0, 0.4));
    ctx.fillRect(x, y + 3, w, 2);
  }
  ctx.restore();
}

// Île principale : dessus crème sur toute la largeur moteur (bord
// supérieur = surface exacte), flancs biseautés, dessous rocheux
// irrégulier seedé jusqu'à la quille centrale, strates pâles, accent
// vermillon unique à la pointe.
function drawMainPlatform(ctx, light) {
  ctx.save();
  const { left, right, top } = MAIN;
  const keelY = top + 66;
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(left, top + 3.5);
  ctx.lineTo(right, top + 3.5);
  ctx.lineTo(right - 46, top + 18);
  // Dessous droit -> quille : profondeur croissante vers le centre,
  // encoches seedées.
  platformUnderside(ctx, right - 46, 0, top + 3.5,
    (frac) => 14 + frac * frac * 46, 733, 9);
  ctx.lineTo(0, keelY);
  platformUnderside(ctx, 0, left + 46, top + 3.5,
    (frac) => 60 - frac * frac * 46, 911, 9);
  ctx.lineTo(left + 46, top + 18);
  ctx.closePath();
  ctx.fill();
  // Strates papier dans la masse, parallèles au dessous.
  for (const [off, alpha] of [[13, 0.20], [26, 0.13]]) {
    ctx.strokeStyle = `rgba(250,245,234,${alpha})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(left + 76, top + off);
    ctx.quadraticCurveTo(0, top + off + 22, right - 76, top + off);
    ctx.stroke();
  }
  // Dessus crème plat : bord supérieur = surface moteur exacte.
  ctx.fillStyle = CREAM;
  ctx.fillRect(left, top, right - left, 3.5);
  if (light && light.element) {
    ctx.fillStyle = rgba(light.color, clamp(light.intensity * 2.2, 0, 0.4));
    ctx.fillRect(left, top + 3.5, right - left, 2.2);
  }
  // Marques d'encre aux extrémités : le bord se lit sans halo.
  ctx.fillStyle = INK;
  for (const cx of [left + 3, right - 3]) {
    ctx.beginPath();
    ctx.moveTo(cx, top - 8);
    ctx.lineTo(cx + (cx < 0 ? 11 : -11), top - 1);
    ctx.lineTo(cx, top + 5);
    ctx.closePath();
    ctx.fill();
  }
  // Accent vermillon unique, pointe de quille.
  ctx.fillStyle = VERM;
  ctx.beginPath();
  ctx.moveTo(0, keelY);
  ctx.lineTo(6, keelY - 13);
  ctx.lineTo(-6, keelY - 13);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Stickman
// ---------------------------------------------------------------------------

// attackAnim peut être une chaîne, un objet {kind|type|name, t|progress} ou
// un nombre (progression). Le moteur peut aussi fournir attackProgress,
// attackPhase ('startup'|'active'|'recovery') et charge (0..1) : on les
// utilise quand ils existent, repli complet sur stateTime sinon.
function parseAnim(f, state) {
  const a = f.attackAnim;
  let kind = '';
  let progress = null;
  if (typeof a === 'string') kind = a;
  else if (typeof a === 'number') progress = a;
  else if (a && typeof a === 'object') {
    kind = String(a.kind || a.type || a.name || a.dir || '');
    if (typeof a.progress === 'number') progress = a.progress;
    else if (typeof a.t === 'number') progress = a.t;
  }
  if (typeof f.attackProgress === 'number' && Number.isFinite(f.attackProgress)) {
    progress = f.attackProgress;
  }
  if (progress === null) {
    const dur = state === 'ult' ? 0.9 : state === 'special' ? 0.45 : 0.3;
    progress = clamp(num(f.stateTime, 0) / dur, 0, 1);
  }
  progress = clamp(progress, 0, 1);
  // Bornes réelles du moteur (attackTiming en secondes) : la courbe visuelle
  // suit les phases du gameplay, pas un 30 %/55 % supposé (D6).
  let startFrac = 0.3, endFrac = 0.55;
  const timing = f.attackTiming;
  if (timing && timing.total > 0) {
    startFrac = clamp(timing.startup / timing.total, 0.01, 0.95);
    endFrac = clamp((timing.startup + timing.active) / timing.total, startFrac + 0.01, 1);
  }
  let phase = typeof f.attackPhase === 'string' ? f.attackPhase.toLowerCase() : '';
  if (phase !== 'startup' && phase !== 'active' && phase !== 'recovery') {
    phase = progress < startFrac ? 'startup' : progress < endFrac ? 'active' : 'recovery';
  }
  const charge = typeof f.charge === 'number' && Number.isFinite(f.charge)
    ? clamp(f.charge, 0, 1)
    : (phase === 'startup' ? clamp(progress / startFrac, 0, 1) : 1);
  // Charge maintenue (branche G) : 'charge' | 'full' | 'variant' (spécial
  // neutre au-delà du seuil, variante en préparation), null sinon.
  const chargeState = ['charge', 'full', 'variant'].includes(f.chargeState)
    ? f.chargeState : null;
  // Élément + durées réelles de phase : le MotionProfile (vague 3) pilote
  // anticipation/lags en frames à l'intérieur du startup existant, sans
  // jamais déplacer la frame de contact (bornes moteur inchangées).
  const total = timing && timing.total > 0 ? timing.total
    : state === 'ult' ? 0.9 : state === 'special' ? 0.45 : 0.3;
  return {
    kind: kind.toLowerCase(), progress, phase, charge, chargeState,
    startFrac, endFrac, element: f.element || null, total,
    startupDur: Math.max(0.01, startFrac * total),
    activeDur: Math.max(0.01, (endFrac - startFrac) * total),
    recoveryDur: Math.max(0.01, (1 - endFrac) * total),
  };
}

// Easings d'animation : anticipation lente, frappe explosive, retour amorti.
function easeOutCubic(p) { return 1 - Math.pow(1 - p, 3); }
function smooth01(x) { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); }
// smootherstep : dérivée nulle aux deux bouts, aucune rupture de vitesse
// de pose aux transitions de locomotion.
function smoother01(x) { const t = clamp(x, 0, 1); return t * t * t * (10 - 15 * t + 6 * t * t); }
function easeInCubic(p) { return p * p * p; }
function easeOutBack(p) {
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2);
}

// ---------------------------------------------------------------------------
// Vague 3 — MotionProfile par élément (refonte des poses).
//
// Audit vague 2 (docs/SIMILARITE_ANIMATIONS.md) : 45/150 paires de coups
// normaux quasi-copies, une seule strikeCurve pour 60 attaques. Ici,
// l'archétype de coup (avant/arrière/haut/bas, membre meneur) est multiplié
// par un profil d'élément : triplet timing + easing + overshoot (70 % de la
// lisibilité, paramètres DeepSeek + ChatGPT), keyframe tracks par
// articulation (anticipation / contact / follow-through) échantillonnés avec
// les retards de la chaîne bassin -> torse -> bras -> poignet (lag distal
// Feu/Foudre 0-1 frame, Eau/Air 3-4 frames, décalages membres Eau 2/1/1,
// Air 2/2/1, Foudre/Glace 0), snap vers l'actif, stretch d'extension à
// volume constant, longueurs de segments constantes (offsets propagés
// racine 0,18 / articulation 0,55 / extrémité 1, puis IK), genoux jamais
// verrouillés (clamp IK 0,992 existant), ligne d'action par roll/lean.
//
// Contraintes dures : frame data, hitboxes et équilibrage inchangés ;
// anticipation intégrée au startup existant (aucune latence ajoutée) ;
// frame de contact inchangée (s ≈ 0,88-0,96 à l'ouverture active pour les
// six éléments, pic du membre meneur à ±8 px) ; root visuel séparé du root
// physique (les offsets ne touchent que la pose dessinée, jamais f.x/f.y,
// pieds d'appui pondérés au sol).
// ---------------------------------------------------------------------------

function easeOutExpo(p) { return p >= 1 ? 1 : 1 - Math.pow(2, -10 * p); }
function easeInOutQuad(p) { return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; }
function easeInQuart(p) { return p * p * p * p; }
function easeOutSine(p) { return Math.sin(clamp(p, 0, 1) * Math.PI / 2); }
function easeLinear(p) { return clamp(p, 0, 1); }
const PROFILE_EASES = {
  outExpo: easeOutExpo, inOutQuad: easeInOutQuad, inQuart: easeInQuart,
  outSine: easeOutSine, linear: easeLinear, outCubic: easeOutCubic,
  inCubic: easeInCubic, smooth: smooth01,
};

// Tracks : par articulation, offsets [le long de l'archétype, perpendiculaire]
// (perpendiculaire positive = bas pour un coup avant) aux clés
// anticipation / contact / follow-through. Le zéro est la pose d'archétype.
const MOTION_PROFILES = {
  // Feu : anticipation 2-3 f, outExpo, overshoot 12-16°, silhouette
  // diagonale, lag distal 0-1 f. Chamber bas, frappe qui monte, rechamber sec.
  feu: {
    antFrames: 2.5, windDepth: -0.65, windAt: 0.55, snapEase: 'outExpo',
    contactS: 0.95, peakS: 1.13, settleS: 1.09, recoveryOvershoot: -0.20,
    overshootDeg: 14, lagDistal: 0.5, limbLag: { arm: 0.5, leg: 0.5, head: 0.5 },
    silhouetteAspect: 1.9, squash: [1.03, 0.985], leanMul: 0.55, stance: 1.15, hipDrop: 5,
    rollKeys: [-0.07, 0.13, -0.09], leanKey: 0.03, trackEase: 'outCubic',
    tracks: {
      hip: [[-7, 5], [8, 2], [-5, 4]],
      chest: [[-9, 7], [10, -3], [-7, 5]],
      head: [[-8, 6], [9, -5], [-6, 4]],
      lead: [[-11, 13], [3, -6], [-16, 9]],
      trail: [[4, 10], [-16, 8], [8, -6]],
      footF: [[7, 0], [9, 0], [4, 0]],
      footB: [[-9, 0], [-13, -2], [-7, 0]],
    },
    signature: { hip: [0, 2], chest: [6, 2], head: [8, 1], armF: [5, 3], armB: [-9, 2], legF: [6, 0], legB: [-7, 0], roll: 0.07, lean: 0.06, bob: 2 },
    gait: { amp: 1.05, lift: 1.25, duty: -0.03, asym: 1.1, hipH: 0.5, lean: 0.03, armAmp: 1.2, armBend: 1.15 },
    bandana: { damp: 0.84, grav: 1.0, wind: 1.1 },
  },
  // Eau : anticipation 5-6 f, inOutQuad, trajectoire Bézier en S, lag 3 f,
  // settle 2 cycles, silhouette S, aucun hold (s continue en sinusoïde),
  // recovery en boucle sous le trajet aller (hystérésis).
  eau: {
    antFrames: 5.5, windDepth: -0.28, windAt: 0.70, snapEase: 'inOutQuad',
    contactS: 0.90, peakS: 1.04, settleS: 0.98, recoveryOvershoot: -0.05,
    overshootDeg: 8, lagDistal: 3.5, limbLag: { arm: 2, leg: 1, head: 1 },
    silhouetteAspect: 1.2, squash: [1.01, 0.995], leanMul: 0.8, stance: 1.0, hipDrop: 3,
    rollKeys: [0.06, -0.10, 0.07], leanKey: -0.01, trackEase: 'inOutQuad',
    settleCycles: 2, sCurve: 14,
    tracks: {
      hip: [[-4, 3], [3, -3], [-3, 5]],
      chest: [[-2, -6], [6, 4], [-4, -5]],
      head: [[2, 5], [4, -6], [0, 6]],
      lead: [[-8, 15], [0, -9], [-9, 16]],
      trail: [[8, -12], [-8, 14], [10, -10]],
      footF: [[5, 0], [3, -2], [6, 0]],
      footB: [[-5, 0], [-3, -2], [-6, 0]],
    },
    signature: { hip: [-2, 2], chest: [0, 2], head: [3, 0], armF: [6, -6], armB: [-7, 6], legF: [4, 0], legB: [-4, 0], roll: -0.07, lean: -0.02, bob: 2 },
    gait: { amp: 0.92, lift: 0.85, duty: 0.05, asym: 0.5, hipH: -0.5, lean: -0.02, armAmp: 0.95, armBend: 0.8 },
    bandana: { damp: 0.90, grav: 0.8, wind: 1.25 },
  },
  // Terre : anticipation 8-10 f (plafonnée au startup), inQuart, hanche
  // -14 px en anticipation, overshoot 0, stance 1,5x, triangle bas.
  terre: {
    antFrames: 9, windDepth: -0.72, windAt: 0.85, snapEase: 'inQuart',
    contactS: 0.92, peakS: 1.05, settleS: 1.05, recoveryOvershoot: 0.02,
    overshootDeg: 0, lagDistal: 1.5, limbLag: { arm: 1, leg: 0.5, head: 0.5 },
    silhouetteAspect: 1.6, squash: [1.05, 0.955], leanMul: 0.7, stance: 1.5, hipDrop: 14,
    rollKeys: [0.01, 0.035, 0.01], leanKey: 0.01, trackEase: 'inQuart',
    tracks: {
      hip: [[-3, 11], [3, 8], [-2, 10]],
      chest: [[3, 9], [6, 6], [2, 9]],
      head: [[0, 12], [1, 9], [0, 11]],
      lead: [[-13, -11], [0, 3], [-7, 9]],
      trail: [[-10, 14], [-12, 12], [-6, 14]],
      footF: [[14, 0], [16, 0], [13, 0]],
      footB: [[-15, 0], [-17, 0], [-14, 0]],
    },
    signature: { hip: [0, 3], chest: [2, 2], head: [1, 2], armF: [4, 5], armB: [-8, 5], legF: [7, 0], legB: [-7, 0], roll: 0, lean: 0.01, bob: 2 },
    gait: { amp: 0.82, lift: 0.55, duty: 0.08, asym: 0.7, hipH: -2.5, lean: 0.01, armAmp: 0.6, armBend: 0.7 },
    bandana: { damp: 0.78, grav: 1.35, wind: 0.7 },
  },
  // Air : anticipation 1-2 f, outSine, arc R 28-40, hang, X ouvert,
  // lag distal 3-4 f, aspect silhouette 0,8 (étroit et haut).
  air: {
    antFrames: 1.5, windDepth: -0.30, windAt: 0.35, snapEase: 'outSine',
    contactS: 0.88, peakS: 1.02, settleS: 1.00, recoveryOvershoot: -0.14,
    overshootDeg: 10, lagDistal: 3, limbLag: { arm: 2, leg: 2, head: 1 },
    silhouetteAspect: 0.8, squash: [0.94, 1.05], leanMul: 0.85, stance: 0.9, hipDrop: -8,
    rollKeys: [-0.08, 0.07, -0.11], leanKey: 0.015, trackEase: 'outSine',
    arcR: 34, hang: true,
    tracks: {
      hip: [[-6, -2], [-3, -2], [-7, -1]],
      chest: [[-4, -3], [0, -3], [-5, -2]],
      head: [[-2, -4], [2, -4], [-3, -3]],
      lead: [[-10, -13], [0, -5], [-12, -9]],
      trail: [[-14, -13], [-18, -14], [-10, -16]],
      footF: [[10, -6], [12, -8], [8, -4]],
      footB: [[-12, -4], [-14, -6], [-10, -3]],
    },
    signature: { hip: [-2, -4], chest: [0, -4], head: [1, -5], armF: [8, -10], armB: [-12, -8], legF: [5, -3], legB: [-6, -2], roll: -0.05, lean: 0.02, bob: -4 },
    gait: { amp: 1.0, lift: 1.35, duty: -0.07, asym: 0.9, hipH: 1.8, lean: 0.02, armAmp: 1.1, armBend: 0.9 },
    bandana: { damp: 0.92, grav: 0.55, wind: 1.5 },
  },
  // Foudre : step jitter, afterimages zigzag, snap en marche d'escalier,
  // lag 0, aspect silhouette 3,0 (ligne diagonale allongée).
  foudre: {
    antFrames: 0.5, windDepth: -0.12, windAt: 0.50, snapEase: 'step',
    contactS: 0.96, peakS: 1.08, settleS: 1.08, recoveryOvershoot: -0.08,
    overshootDeg: 12, lagDistal: 0.5, limbLag: { arm: 0, leg: 0, head: 0 },
    silhouetteAspect: 3.0, squash: [1.05, 0.97], leanMul: 0.6, stance: 1.3, hipDrop: 1,
    rollKeys: [0, 0.12, -0.04], leanKey: 0.04, trackEase: 'step', jitter: 1.4,
    tracks: {
      hip: [[-2, 1], [6, -1], [-5, 0]],
      chest: [[-3, 0], [8, -3], [-6, 0]],
      head: [[-2, -1], [9, -4], [-6, -1]],
      lead: [[-5, 0], [2, 0], [-18, 0]],
      trail: [[2, 4], [-20, -6], [6, 2]],
      footF: [[8, 0], [14, 0], [6, 0]],
      footB: [[-10, 0], [-18, -3], [-8, 0]],
    },
    signature: { hip: [4, -2], chest: [7, -3], head: [10, -4], armF: [9, -5], armB: [-12, -1], legF: [8, 0], legB: [-10, 0], roll: 0.02, lean: 0.07, bob: -1 },
    gait: { amp: 1.12, lift: 0.9, duty: -0.06, asym: 1.3, hipH: 0.8, lean: 0.04, armAmp: 1.25, armBend: 0.6 },
    bandana: { damp: 0.80, grav: 0.9, wind: 1.35 },
  },
  // Glace : linear, hold 2 f, ligne pure, zéro arc, lag 0, aucun overshoot,
  // quantification temporelle (paliers figés).
  glace: {
    antFrames: 3, windDepth: -0.45, windAt: 0.60, snapEase: 'linear',
    contactS: 0.94, peakS: 1.06, settleS: 1.06, recoveryOvershoot: 0,
    overshootDeg: 0, lagDistal: 0, limbLag: { arm: 0, leg: 0, head: 0 },
    silhouetteAspect: 1.0, squash: [0.98, 1.015], leanMul: 0.45, stance: 0.75, hipDrop: -4,
    rollKeys: [0, 0.01, 0], leanKey: -0.015, trackEase: 'linear', holdFrames: 2,
    tracks: {
      hip: [[-2, -4], [3, -5], [-2, -4]],
      chest: [[-1, -6], [4, -7], [-1, -6]],
      head: [[0, -7], [4, -8], [0, -7]],
      lead: [[-10, 0], [5, 0], [-14, 0]],
      trail: [[6, -10], [-6, -14], [4, -10]],
      footF: [[-5, 0], [-3, 0], [-5, 0]],
      footB: [[7, 0], [9, 0], [7, 0]],
    },
    signature: { hip: [0, -3], chest: [1, -4], head: [1, -5], armF: [5, -5], armB: [-6, -2], legF: [-2, 0], legB: [3, 0], roll: 0, lean: -0.03, bob: -2 },
    gait: { amp: 1.14, lift: 0.4, duty: 0.11, asym: 0.6, hipH: 1.2, lean: -0.02, armAmp: 0.3, armBend: 0.35 },
    bandana: { damp: 0.74, grav: 1.15, wind: 0.6 },
  },
};
function motionProfileOf(element) {
  return MOTION_PROFILES[element] || null;
}

// Courbe d'un coup par élément : wind-up (anticipation intégrée au startup,
// durée nominale antFrames plafonnée à windAt du startup réel), snap selon
// l'easing du profil jusqu'à contactS à l'ouverture active (frame de
// contact inchangée), comportement actif propre (hold figé glace/foudre,
// sinus continu eau, hang air, settle feu, hold long terre), recovery avec
// overshoot propre. Sans élément connu : courbe historique inchangée.
function strikeCurve(anim) {
  const p = typeof anim === 'number' ? anim : anim.progress;
  const startFrac = typeof anim === 'number' ? 0.3 : (anim.startFrac ?? 0.3);
  const endFrac = typeof anim === 'number' ? 0.55 : (anim.endFrac ?? 0.55);
  const prof = typeof anim === 'number' ? null : motionProfileOf(anim.element);
  if (!prof) {
    if (p < startFrac) {
      const q = clamp(p / startFrac, 0, 1);
      if (q < 0.6) return -0.52 * easeInCubic(q / 0.6) - 0.04 * Math.sin((q / 0.6) * Math.PI);
      return lerp(-0.52, 0.92, easeOutCubic((q - 0.6) / 0.4));
    }
    if (p < endFrac) {
      const q = clamp((p - startFrac) / Math.max(0.01, endFrac - startFrac), 0, 1);
      if (q < 0.35) return lerp(0.92, 1.07, easeOutCubic(q / 0.35));
      return lerp(1.07, 1.08, (q - 0.35) / 0.65);
    }
    const q = clamp((p - endFrac) / Math.max(0.01, 1 - endFrac), 0, 1);
    if (q < 0.55) return lerp(1.08, -0.10, easeOutCubic(q / 0.55));
    return lerp(-0.10, 0, smooth01((q - 0.55) / 0.45));
  }
  const startupDur = Math.max(0.01, anim.startupDur || startFrac * (anim.total || 0.3));
  // Anticipation : antFrames à 60 fps, plafonnée dans le startup existant.
  const windAt = clamp(Math.min(prof.windAt, (prof.antFrames / 60) / startupDur + 0.25), 0.18, 0.88);
  if (p < startFrac) {
    const q = clamp(p / startFrac, 0, 1);
    if (q < windAt) {
      const w = q / windAt;
      const eased = prof.snapEase === 'inQuart' ? easeLinear(w)
        : prof.snapEase === 'linear' ? easeLinear(w)
        : prof.snapEase === 'inOutQuad' ? easeInOutQuad(w)
        : prof.snapEase === 'step' ? Math.round(w * 3) / 3
        : easeInCubic(w);
      return prof.windDepth * eased - 0.03 * Math.sin(w * Math.PI) * Math.abs(prof.windDepth);
    }
    let k = (q - windAt) / Math.max(0.01, 1 - windAt);
    // Glace : palier figé holdFrames avant le snap linéaire.
    if (prof.holdFrames) {
      const holdFrac = clamp((prof.holdFrames / 60) / startupDur / Math.max(0.01, 1 - windAt), 0, 0.6);
      k = clamp((k - holdFrac) / Math.max(0.01, 1 - holdFrac), 0, 1);
    }
    let eased;
    if (prof.snapEase === 'step') {
      // Foudre : trois marches, la dernière pose le contact.
      eased = k >= 0.92 ? 1 : k < 0.35 ? 0.22 : k < 0.7 ? 0.55 : 0.82;
    } else if (prof.snapEase === 'inQuart') {
      eased = Math.pow(k, 2.4); // snap très tardif, masse qui tombe
    } else if (prof.snapEase === 'linear') {
      eased = Math.round(k * 6) / 6; // paliers figés, ligne pure
    } else {
      eased = (PROFILE_EASES[prof.snapEase] || easeOutCubic)(k);
    }
    // Air : hang — l'extension arrive tôt puis flotte jusqu'au contact.
    if (prof.hang) eased = Math.min(1, eased * 1.12);
    return lerp(prof.windDepth, prof.contactS, eased);
  }
  if (p < endFrac) {
    const q = clamp((p - startFrac) / Math.max(0.01, endFrac - startFrac), 0, 1);
    switch (anim.element) {
      case 'eau': // aucun hold : sinusoïde continue, le pic traverse
        return prof.contactS + (prof.peakS - prof.contactS) * Math.sin(q * Math.PI * 0.82)
          + 0.03 * Math.sin(q * Math.PI * 2);
      case 'air': // hang actif : dérive lente vers le pic
        return lerp(prof.contactS, prof.peakS, easeOutSine(q));
      case 'terre': // hold long à pleine extension
        return q < 0.22 ? lerp(prof.contactS, prof.peakS, easeInQuart(q / 0.22) * 0.4 + (q / 0.22) * 0.6)
          : prof.peakS;
      case 'foudre': // figé dès la première frame active
        return prof.peakS;
      case 'glace': // montée linéaire courte puis gel
        return q < 0.3 ? lerp(prof.contactS, prof.peakS, Math.round((q / 0.3) * 3) / 3) : prof.peakS;
      default: // feu : overshoot éclair puis settle
        return q < 0.3 ? lerp(prof.contactS, prof.peakS, easeOutExpo(q / 0.3))
          : lerp(prof.peakS, prof.settleS, smooth01((q - 0.3) / 0.7));
    }
  }
  const q = clamp((p - endFrac) / Math.max(0.01, 1 - endFrac), 0, 1);
  const fromS = anim.element === 'eau' ? prof.settleS : prof.settleS;
  switch (anim.element) {
    case 'eau': { // boucle de retour : descente lente, settle 2 cycles
      const base = lerp(fromS, prof.recoveryOvershoot, easeInOutQuad(clamp(q / 0.72, 0, 1)));
      const settle = Math.sin(q * Math.PI * 2 * (prof.settleCycles || 2)) * 0.045 * (1 - q);
      return q < 0.72 ? base + settle : lerp(base, 0, smooth01((q - 0.72) / 0.28)) + settle;
    }
    case 'terre': // descente sous gravité, aucun overshoot
      return lerp(fromS, 0, Math.pow(q, 1.7));
    case 'air': // retour flottant qui remonte, overshoot évasif
      if (q < 0.62) return lerp(fromS, prof.recoveryOvershoot, easeOutSine(q / 0.62));
      return lerp(prof.recoveryOvershoot, 0, smooth01((q - 0.62) / 0.38));
    case 'foudre': // retour rectiligne par marches
      return fromS * (q >= 1 ? 0 : q < 0.16 ? 1 : q < 0.42 ? 0.62 : q < 0.66 ? 0.3 : q < 0.86 ? 0.08 : 0);
    case 'glace': // recul linéaire à vitesse constante, paliers
      return fromS * (1 - Math.round(clamp(q, 0, 1) * 8) / 8);
    default: // feu : retrait éclair, overshoot marqué, rechamber sec
      if (q < 0.42) return lerp(fromS, prof.recoveryOvershoot, easeOutExpo(q / 0.42));
      return lerp(prof.recoveryOvershoot, 0, smooth01((q - 0.42) / 0.58));
  }
}

// Archétypes de coup : direction du geste + membre meneur. Tout le reste
// (spéciaux, ultimes, grab, throw) retombe sur l'archétype avant ou sur le
// membre le plus éloigné du bassin.
const ARCH_BACK = new Set(['reflux', 'coude', 'ventcontraire', 'retourdarc', 'capedegivre', 'heelback']);
const ARCH_UP = new Set(['boucle', 'eclats', 'spiraleascendante', 'crochettesla',
  'arcstalactites', 'eventail', 'gravats', 'rotoraerien', 'fourcheelectrique',
  'couronneicicles', 'crescent', 'up', 'lasso', 'catapulte', 'sphererebondissante',
  'arcretour', 'rebondcristal', 'reacteur']);
const ARCH_DOWN = new Set(['contrecourant', 'faille', 'talondepressurise',
  'balayageconducteur', 'balayagegivrant', 'down', 'marteau', 'meteorite',
  'plongeonvide', 'plongeonelectrique', 'chutestalactite', 'meteor',
  'piegefaille', 'marelle', 'plaquegelee', 'paratonnerre', 'meche']);
const ARCH_LEAD_LEG = new Set(['knee', 'meteor', 'heelback', 'frappedarc',
  'balayageconducteur', 'balayagegivrant', 'down', 'talondepressurise',
  'plongeonelectrique', 'chutestalactite']);
const ARCH_LEAD_BACK_ARM = new Set(['reflux', 'coude', 'ventcontraire', 'retourdarc', 'capedegivre']);

function archetypeOf(kind) {
  if (ARCH_BACK.has(kind)) return { dir: [-1, 0], name: 'back' };
  if (ARCH_UP.has(kind)) return { dir: [0, -1], name: 'up' };
  if (ARCH_DOWN.has(kind)) return { dir: [0.35, 1], name: 'down' };
  return { dir: [1, 0], name: 'forward' };
}

// Échantillonne un track [ant, contact, follow] à tau (0..3 : startup,
// active, recovery), zéro aux deux bouts. Easing du profil entre clés :
// glace linéaire par paliers, foudre par marches, eau sinusoïdal.
function sampleTrack(keys, tau, prof) {
  const stops = [[0, [0, 0]], [0.62, keys[0]], [1.18, keys[1]], [2.45, keys[2]], [3, [0, 0]]];
  const t = clamp(tau, 0, 3);
  let i = 0;
  while (i < stops.length - 2 && t > stops[i + 1][0]) i++;
  const [t0, v0] = stops[i];
  const [t1, v1] = stops[i + 1];
  let k = clamp((t - t0) / Math.max(0.01, t1 - t0), 0, 1);
  if (prof.trackEase === 'linear') k = Math.round(k * 5) / 5;
  else if (prof.trackEase === 'step') k = k >= 1 ? 1 : Math.floor(k * 4) / 4;
  else if (prof.trackEase === 'inOutQuad') k = easeInOutQuad(k);
  else if (prof.trackEase === 'inQuart') k = k * k * (3 - 2 * k) * 0.4 + Math.pow(k, 2.2) * 0.6;
  else if (prof.trackEase === 'outSine') k = easeOutSine(k);
  else k = easeOutCubic(k);
  return [lerp(v0[0], v1[0], k), lerp(v0[1], v1[1], k)];
}
function sampleScalarKeys(keys, tau, prof) {
  const v = sampleTrack(keys.map((x) => [x, 0]), tau, prof);
  return v[0];
}

// Applique un offset [along, perp] (repère archétype) à un point de pose.
function offsetPoint(pt, off, dir, scale = 1) {
  const px = -dir[1], py = dir[0]; // perpendiculaire (bas pour coup avant)
  pt[0] += (dir[0] * off[0] + px * off[1]) * scale;
  pt[1] += (dir[1] * off[0] + py * off[1]) * scale;
}
// Offset de membre : racine 0,18 / articulation 0,55 / extrémité 1 — les
// longueurs de segments restent constantes à l'IK près, le coude/genou
// suit le geste au lieu de se disloquer.
function offsetLimb(limb, off, dir, scale = 1) {
  offsetPoint(limb[0], off, dir, scale * 0.18);
  offsetPoint(limb[1], off, dir, scale * 0.55);
  offsetPoint(limb[2], off, dir, scale);
}

// Multiplie la pose d'archétype par le MotionProfile de l'élément pendant
// un coup (attaque, spécial, ultime, grab, throw). Root visuel séparé :
// seuls les points dessinés bougent, f.x/f.y et les hitboxes sont intacts.
function applyAttackProfile(pose, f, anim, state) {
  const prof = motionProfileOf(f.element);
  if (!prof) return pose;
  const kind = anim.kind || '';
  const arch = archetypeOf(kind);
  const dir = arch.dir;
  // tau : 0..1 startup, 1..2 active, 2..3 recovery (temps normalisé par
  // phase, comme l'audit ; les durées réelles ne changent pas).
  const q = anim.phase === 'startup'
    ? clamp(anim.progress / Math.max(0.01, anim.startFrac), 0, 1)
    : anim.phase === 'active'
      ? clamp((anim.progress - anim.startFrac) / Math.max(0.01, anim.endFrac - anim.startFrac), 0, 1)
      : clamp((anim.progress - anim.endFrac) / Math.max(0.01, 1 - anim.endFrac), 0, 1);
  const tau = (anim.phase === 'startup' ? 0 : anim.phase === 'active' ? 1 : 2) + q;
  const phaseDur = anim.phase === 'startup' ? anim.startupDur
    : anim.phase === 'active' ? anim.activeDur : anim.recoveryDur;
  // Retard de chaîne en frames -> tau, plafonné pour les coups très courts
  // (le lag reste proportionnel, jamais une latence ajoutée).
  const lagTau = (frames) => Math.min(0.34, (frames / 60) / Math.max(0.03, phaseDur));
  const chargeK = anim.chargeState ? 0.55 : 1; // charge : anticipation tenue
  // Perpendiculaire toujours lue « vers le bas » (signe inversé en
  // archétype arrière), amortie en archétypes haut/bas où elle devient
  // un décalage latéral.
  const perpK = arch.name === 'back' ? -0.85
    : (arch.name === 'up' || arch.name === 'down') ? 0.45 : 0.85;
  const at = (joint, lagFrames) => {
    const off = sampleTrack(prof.tracks[joint], tau - lagTau(lagFrames), prof);
    return [off[0] * 0.85, off[1] * perpK];
  };

  // Membre meneur / secondaire.
  let leadKey = 'armF', trailKey = 'armB';
  if (ARCH_LEAD_LEG.has(kind)) { leadKey = kind === 'heelback' ? 'legB' : 'legF'; trailKey = 'armF'; }
  else if (ARCH_LEAD_BACK_ARM.has(kind)) { leadKey = 'armB'; trailKey = 'armF'; }
  else {
    // Jab alterné, finale deux mains, spéciaux : le membre le plus loin du
    // bassin mène, l'autre est le contrepoids.
    const dF = Math.hypot(pose.armF[2][0] - pose.hip[0], pose.armF[2][1] - pose.hip[1]);
    const dB = Math.hypot(pose.armB[2][0] - pose.hip[0], pose.armB[2][1] - pose.hip[1]);
    if (dB > dF + 6) { leadKey = 'armB'; trailKey = 'armF'; }
  }
  const leadIsLeg = leadKey.startsWith('leg');

  const hipOff = at('hip', prof.limbLag.leg * 0.3);
  const chestOff = at('chest', prof.limbLag.arm * 0.45);
  const headOff = at('head', prof.limbLag.head);
  const leadOff = at('lead', prof.lagDistal);
  const trailOff = at('trail', Math.max(prof.limbLag.arm, prof.lagDistal * 0.7));
  const footFOff = at('footF', prof.limbLag.leg);
  const footBOff = at('footB', prof.limbLag.leg);

  // Eau : boucle S perpendiculaire continue (Bézier), settle oscillant.
  if (prof.sCurve) {
    const wave = Math.sin(tau * Math.PI * 1.6) * prof.sCurve * 0.45 * Math.sin(clamp(tau / 3, 0, 1) * Math.PI);
    leadOff[1] += wave;
    trailOff[1] -= wave * 0.8;
    chestOff[1] += wave * 0.35;
  }
  // Foudre : jitter en marches sur le membre meneur et la tête.
  if (prof.jitter && anim.phase !== 'recovery') {
    const step = Math.floor(tau * 14);
    const j = (hash(step * 31 + (f.playerIndex === 1 ? 7 : 0)) - 0.5) * prof.jitter;
    leadOff[1] += j;
    headOff[1] += j * 0.4;
  }

  offsetPoint(pose.hip, hipOff, dir, chargeK);
  offsetPoint(pose.chest, chestOff, dir, chargeK);
  offsetPoint(pose.head, headOff, dir, chargeK);
  // Racines attachées : épaules suivent le torse, hanches le bassin.
  for (const key of ['armF', 'armB']) offsetPoint(pose[key][0], chestOff, dir, chargeK * 0.82);
  for (const key of ['legF', 'legB']) offsetPoint(pose[key][0], hipOff, dir, chargeK * 0.82);
  offsetLimb(pose[leadKey], leadOff, dir, chargeK);
  if (trailKey !== leadKey) offsetLimb(pose[trailKey], trailOff, dir, chargeK);
  // Pieds : stance du profil (terre 1,5x, glace joints, air ciseaux).
  // Au sol, pas d'enfoncement : l'offset vertical du pied d'appui est
  // plafonné, seul l'écartement horizontal porte la silhouette.
  const grounded = f.onGround === true || Math.abs(num(f.vy, 0)) <= 60;
  const footScale = grounded ? 0.85 : 1;
  if (leadKey !== 'legF' && trailKey !== 'legF') {
    const before = [...pose.legF[2]];
    offsetLimb(pose.legF, footFOff, dir, footScale);
    if (grounded && pose.legF[2][1] > before[1] + 1) pose.legF[2][1] = before[1] + 1;
    if (pose.toeF) { pose.toeF[0] += (pose.legF[2][0] - before[0]); pose.toeF[1] += (pose.legF[2][1] - before[1]); }
    if (pose.heelF) { pose.heelF[0] += (pose.legF[2][0] - before[0]); pose.heelF[1] += (pose.legF[2][1] - before[1]); }
  }
  if (leadKey !== 'legB' && trailKey !== 'legB') {
    const before = [...pose.legB[2]];
    offsetLimb(pose.legB, footBOff, dir, footScale);
    if (grounded && pose.legB[2][1] > before[1] + 1) pose.legB[2][1] = before[1] + 1;
    if (pose.toeB) { pose.toeB[0] += (pose.legB[2][0] - before[0]); pose.toeB[1] += (pose.legB[2][1] - before[1]); }
    if (pose.heelB) { pose.heelB[0] += (pose.legB[2][0] - before[0]); pose.heelB[1] += (pose.legB[2][1] - before[1]); }
  }
  // Accessoires portés par le membre meneur suivent son offset.
  const leadVec = [dir[0] * leadOff[0] - dir[1] * leadOff[1],
    dir[1] * leadOff[0] + dir[0] * leadOff[1]];
  if (pose.crystals) for (const cr of pose.crystals) { cr.x += leadVec[0] * 0.7; cr.y += leadVec[1] * 0.7; }
  if (pose.orb) { pose.orb.x += leadVec[0] * 0.8; pose.orb.y += leadVec[1] * 0.8; }

  // Ligne d'action : roll/lean du profil, snap vers l'actif.
  const rollSign = arch.name === 'back' ? -1 : 1;
  const rollK = (arch.name === 'up' || arch.name === 'down') ? 0.55 : 1;
  pose.roll += sampleScalarKeys(prof.rollKeys, tau - lagTau(prof.limbLag.head * 0.5), prof) * rollSign * rollK * chargeK;
  const ext = clamp(strikeCurve(anim), -0.7, 1.15);
  pose.lean = pose.lean * (prof.leanMul ?? 1)
    + prof.leanKey * clamp(ext, 0, 1) * (arch.name === 'back' ? -1 : 1);
  // Aspect silhouette + stretch d'extension à volume constant.
  const env = Math.min(1, Math.sin(clamp(tau / 3, 0, 1) * Math.PI) * 0.7 + clamp(ext, 0, 1) * 0.5);
  pose.squashX *= 1 + (prof.squash[0] - 1) * env;
  pose.squashY *= 1 + (prof.squash[1] - 1) * env;
  const stretch = 1 + 0.03 * clamp(ext, 0, 1);
  if (Math.abs(dir[0]) >= Math.abs(dir[1])) { pose.squashX *= stretch; pose.squashY /= stretch; }
  else { pose.squashY *= stretch; pose.squashX /= stretch; }
  // Root visuel (séparé du root physique) : porté par le bassin dessiné.
  pose.visualRoot = [hipOff[0] * dir[0] * 0.35, hipOff[1] * 0.35];
  pose.profileTau = tau;
  pose.leadLimb = leadKey;
  return pose;
}

// Signature d'état par élément (idle, accroupi, bouclier, hurt, éjection,
// saisi, mort) : offsets absolus [x, y] + oscillation propre, retards de
// chaîne via des phases décalées par articulation.
function applyStateSignature(pose, f, time, state, scale = 1, opts = {}) {
  const prof = motionProfileOf(f.element);
  if (!prof || scale <= 0) return pose;
  const sig = prof.signature;
  const seed = f.playerIndex === 1 ? 1.7 : 0;
  const rate = { feu: 3.4, eau: 2.1, terre: 1.3, air: 2.6, foudre: 4.2, glace: 1.1 }[f.element] || 2.2;
  const osc = (lagFrames, amp) =>
    Math.sin(time * rate + seed - lagFrames * 0.16) * amp;
  const jitter = prof.jitter && (state === 'idle' || state === 'shield')
    ? (hash(Math.floor(time * 18) * 17 + (f.playerIndex === 1 ? 3 : 0)) - 0.5) * 1.6 : 0;
  const add = (pt, off, lag, amp = 1.1) => {
    pt[0] += (off[0] + osc(lag, amp * 0.6) + jitter * 0.4) * scale;
    pt[1] += (off[1] + osc(lag + 1, amp)) * scale;
  };
  add(pose.hip, sig.hip, 0, 0.7);
  add(pose.chest, sig.chest, prof.limbLag.arm * 0.5);
  add(pose.head, sig.head, prof.limbLag.head);
  const limb = (key, off, lag) => {
    add(pose[key][0], off, lag, 0.5);
    pose[key][1][0] += off[0] * 0.6 * scale;
    pose[key][1][1] += off[1] * 0.6 * scale;
    add(pose[key][2], off, lag + prof.lagDistal * 0.4, 1.4);
  };
  limb('armF', sig.armF, prof.limbLag.arm);
  limb('armB', sig.armB, prof.limbLag.arm + 1);
  // Pieds au sol : écartement horizontal seulement (appuis plantés).
  // Course : pieds ancrés par la démarche, aucun offset de jambe.
  const grounded = f.onGround === true || state === 'idle' || state === 'shield' || state === 'crouch';
  for (const [key, off] of opts.noFeet ? [] : [['legF', sig.legF], ['legB', sig.legB]]) {
    pose[key][0][0] += sig.hip[0] * 0.8 * scale;
    pose[key][0][1] += sig.hip[1] * 0.8 * scale;
    pose[key][1][0] += off[0] * 0.6 * scale;
    pose[key][1][1] += (grounded ? 0 : off[1] * 0.6) * scale;
    const dx = off[0] * scale;
    const dy = grounded ? 0 : off[1] * scale;
    pose[key][2][0] += dx;
    pose[key][2][1] += dy;
    const toeKey = key === 'legF' ? 'toeF' : 'toeB';
    const heelKey = key === 'legF' ? 'heelF' : 'heelB';
    if (pose[toeKey]) { pose[toeKey][0] += dx; pose[toeKey][1] += dy; }
    if (pose[heelKey]) { pose[heelKey][0] += dx; pose[heelKey][1] += dy; }
  }
  pose.roll += sig.roll * scale;
  pose.lean += sig.lean * scale;
  if (!opts.noBob) pose.bob += (sig.bob + osc(0, Math.abs(sig.bob) * 0.35)) * scale;
  if (!opts.noSquash) {
    pose.squashX *= 1 + (prof.squash[0] - 1) * 0.55 * scale;
    pose.squashY *= 1 + (prof.squash[1] - 1) * 0.55 * scale;
  }
  return pose;
}

// Intensité du smear : rien pendant l'anticipation opposée, snap sur
// les dernières frames du startup, plein et tenu pendant toute la
// fenêtre active (aligné hitbox), dissipation sur le premier tiers
// de la recovery (overshoot lisible, pas de traînée tardive).
function swooshAlpha(anim) {
  const startFrac = anim.startFrac ?? 0.3, endFrac = anim.endFrac ?? 0.55;
  const snapAt = startFrac * 0.92;
  if (anim.progress < snapAt) return 0;
  if (anim.progress < startFrac) return clamp((anim.progress - snapAt) / Math.max(0.01, startFrac - snapAt), 0, 1);
  if (anim.progress < endFrac) return 1;
  return clamp(1 - (anim.progress - endFrac) / Math.max(0.01, (1 - endFrac) * 0.38), 0, 1) * 0.8;
}

// Poses accroupies pleines (crouchAmount = 1), distinctes par élément :
// bassin bas (hanche -24..-28 contre -47,5 debout), genoux pliés profonds
// vers l'avant, torse penché, tête relevée regard devant. Centre de tête
// à -42..-43 pour les six éléments : sommet du crâne (rayon 11,5) à
// -53,5..-54,5, aligné sur le sommet de hurtbox accroupie (54 px) sans
// qu'un élément triche plus haut que les autres. Bras au sol (feu, eau,
// terre, foudre) ou gardés (air, glace) selon l'identité. Chevilles à
// -3,5 (semelle à 0), sauf air sur pointes (chevilles -6, talons levés).
const CROUCH_POSES = {
  // Feu : main avant au sol, prêt à bondir, jambe arrière en appui pointe.
  feu: {
    hip: [-4, -26], chest: [9, -36], head: [15, -43], lean: 0.13, squashX: 1.02,
    armF: [[10, -34], [21, -20], [25, -2]],
    armB: [[7, -34], [-2, -24], [-11, -33]],
    legF: [[-2, -26], [18, -17], [12, -3.5]],
    legB: [[-5, -26], [-6, -15], [-19, -3.5]],
    toeB: [-13, 0], heelB: [-20, -4],
  },
  // Eau : bassin le plus bas, deux mains au sol, appuis écartés souples.
  eau: {
    hip: [-2, -24], chest: [7, -33], head: [13, -42], lean: 0.09, squashX: 1.04,
    armF: [[8, -31], [18, -17], [23, -2]],
    armB: [[5, -31], [-4, -16], [-2, -2]],
    legF: [[0, -24], [20, -15], [17, -3.5]],
    legB: [[-3, -24], [-2, -14], [-17, -3.5]],
  },
  // Terre : poings au sol des deux côtés, base très large, massif.
  terre: {
    hip: [0, -25], chest: [6, -35], head: [11, -42.5], lean: 0.07, squashX: 1.07,
    armF: [[7, -33], [17, -18], [21, -2]],
    armB: [[4, -33], [-7, -18], [-14, -2]],
    legF: [[2, -25], [21, -16], [19, -3.5]],
    legB: [[-2, -25], [-4, -15], [-19, -3.5]],
  },
  // Air : sur pointes, bras gardés en ailes, bassin moins bas mais torse
  // penché d'autant pour garder la tête à la même hauteur.
  air: {
    hip: [-2, -28], chest: [8, -37], head: [14, -43], lean: 0.11, squashX: 0.97,
    armF: [[9, -35], [19, -28], [25, -35]],
    armB: [[6, -35], [-5, -27], [-13, -32]],
    legF: [[0, -28], [17, -19], [11, -6]],
    legB: [[-3, -28], [-1, -19], [-15, -6]],
    toeF: [18, 0], heelF: [9, -7], toeB: [-8, 0], heelB: [-17, -7],
  },
  // Foudre : départ de sprinter, main au sol centrée, bras arrière tendu,
  // jambe arrière longue en poussée.
  foudre: {
    hip: [-5, -27], chest: [10, -37], head: [17, -43], lean: 0.16, squashX: 0.99,
    armF: [[11, -35], [18, -19], [21, -2]],
    armB: [[8, -35], [-4, -32], [-15, -37]],
    legF: [[-3, -27], [16, -20], [11, -3.5]],
    legB: [[-6, -27], [-9, -16], [-24, -3.5]],
    toeB: [-18, 0], heelB: [-25, -4],
  },
  // Glace : torse le moins penché, bras gardés croisés, genoux symétriques.
  glace: {
    hip: [-1, -27], chest: [4, -37], head: [8, -43], lean: 0.03, squashX: 1.0,
    armF: [[5, -35], [15, -27], [20, -34]],
    armB: [[3, -35], [9, -23], [14, -25]],
    legF: [[1, -27], [18, -18], [15, -3.5]],
    legB: [[-2, -27], [0, -18], [-15, -3.5]],
  },
};
const CROUCH_DEFAULT = CROUCH_POSES.glace;

// Pose en coordonnées locales : x vers l'avant du personnage, pieds en (0,0),
// y vers le bas (donc valeurs négatives vers le haut). ~92 px de haut.
// Champs bonus : squashX/squashY (déformation autour des pieds), lean
// (cisaillement du haut du corps), swoosh {x,y,r,a0,a1,alpha,width}.
function computePose(f, time) {
  const state = f.state || 'idle';
  const t = num(f.stateTime, 0);
  const vx = num(f.vx, 0);
  const vy = num(f.vy, 0);
  const facing = f.facing < 0 ? -1 : 1;
  const localVx = vx * facing; // >0 : avance dans le sens du regard
  const landing = clamp(num(f.landing, 0), 0, 1);
  const anim = parseAnim(f, state);
  const seed = f.playerIndex === 1 ? 1.7 : 0;

  const pose = {
    bob: 0,
    roll: 0,
    squashX: 1,
    squashY: 1,
    lean: 0,
    hip: [0, -46],
    chest: [2, -71],
    head: [4, -84],
    armF: [[4, -70], [13, -57], [19, -64]],
    armB: [[2, -70], [-9, -56], [-4, -67]],
    legF: [[1, -46], [10, -24], [11, -3.5]],
    legB: [[-1, -46], [-9, -24], [-11, -3.5]],
    // Segment de pied (talon -> pointe) par jambe ; null = défaut
    // déduit de la cheville dans refinePoseV3, la démarche et les
    // coups de pied fournissent l'angle de cheville explicite.
    toeF: null, toeB: null, heelF: null, heelB: null,
    swoosh: null,
    orb: null,
    aura: 0,
    // Accroupissement : k lissé (0 debout, 1 plein) et données de ramper
    // pour refinePoseV3 (segments figés, mains au sol). Null hors crouch.
    crouchK: 0,
    crouch: null,
  };

  // Écrasement d'atterrissage : prioritaire sur les poses au sol.
  const applyLanding = () => {
    if (landing <= 0.01) return;
    const k = Math.sin(clamp(landing, 0, 1) * Math.PI); // pic au milieu
    pose.squashY *= 1 - 0.24 * k;
    pose.squashX *= 1 + 0.20 * k;
    pose.hip[1] += 7 * k;
    pose.chest[1] += 9 * k;
    pose.head[1] += 10 * k;
    pose.armF[2][1] += 7 * k;
    pose.armB[2][1] += 7 * k;
  };

  switch (state) {
    case 'run': {
      const gp = gaitParams(Math.abs(vx));
      const ph = t * Math.PI * gp.cadence + seed;
      const s = Math.sin(ph);
      const c = Math.cos(ph);
      const stride = gp.amplitude;
      pose.bob = -Math.abs(Math.sin(ph)) * 4.6;
      pose.squashY = 1 + Math.sin(ph * 2) * 0.045;
      pose.squashX = 1 - Math.sin(ph * 2) * 0.035;
      pose.lean = 0.03 + 0.30 * smooth01((Math.abs(vx) - 60) / 500);
      pose.hip = [4, -44];
      pose.chest = [11, -68];
      pose.head = [16, -81];
      // Jambes : grande amplitude, genou levé, pied qui griffe le sol.
      pose.legF = [[5, -44], [5 + s * 20 + 8, -23 - Math.max(0, c) * 11], [5 + s * stride, -Math.max(0, -c) * 16]];
      pose.legB = [[3, -44], [3 - s * 20 + 5, -23 - Math.max(0, -c) * 11], [3 - s * stride, -Math.max(0, c) * 16]];
      // Bras strictement opposés aux jambes, coudes pliés façon sprinteur.
      const armAmp = 6 + 14 * smooth01((Math.abs(vx) - 60) / 500);
      pose.armF = [[12, -66], [9 - s * armAmp * 0.55, -52], [16 - s * armAmp, -58 - Math.max(0, s) * 5]];
      pose.armB = [[10, -66], [7 + s * armAmp * 0.55, -52], [14 + s * armAmp, -58 - Math.max(0, -s) * 5]];
      applyLanding();
      break;
    }
    case 'jump': {
      const stretch = clamp(-vy / 850, 0, 0.55);
      pose.squashY = 1 + stretch * 0.34;
      pose.squashX = 1 - stretch * 0.20;
      pose.lean = clamp(localVx / 2600, -0.12, 0.2);
      pose.hip = [0, -49 - stretch * 7];
      pose.chest = [4, -76 - stretch * 7];
      pose.head = [6, -90 - stretch * 7];
      pose.armF = [[5, -74], [16, -88], [23, -101]];
      pose.armB = [[3, -74], [-14, -83], [-22, -90]];
      pose.legF = [[1, -49], [14, -34], [7, -14]];
      pose.legB = [[-1, -49], [-12, -37], [-20, -24]];
      break;
    }
    case 'fall': {
      const sway = Math.sin(time * 7.5 + seed) * 3.5;
      const stretch = clamp(vy / 1100, 0, 0.4);
      pose.squashY = 1 + stretch * 0.22;
      pose.squashX = 1 - stretch * 0.13;
      pose.lean = clamp(localVx / 2400, -0.16, 0.22);
      // Rotation du torse en chute : le corps bascule dans le sens de
      // l'éjection, bornée pour garder la tête lisible.
      pose.roll = clamp(-localVx / 1500, -0.38, 0.38)
        + clamp(vy / 3200, 0, 0.16) * (localVx < 0 ? 1 : -1);
      pose.hip = [0, -47];
      pose.chest = [2, -72];
      pose.head = [4, -85];
      // Bras en directions opposées, jambes écartées (une relevée),
      // pédalage léger seulement.
      const pedal = Math.sin(time * 10 + seed) * 3.5;
      pose.armF = [[4, -70], [18, -83 + sway], [29, -94 + sway]];
      pose.armB = [[2, -70], [-17, -61 - sway], [-28, -49 - sway]];
      pose.legF = [[1, -47], [14, -30 + pedal * 0.4], [24, -15 + pedal]];
      pose.legB = [[-1, -47], [-13, -33 - pedal * 0.4], [-21, -43 - pedal]];
      break;
    }
    case 'attack': {
      // En charge maintenue, la pose reste en anticipation (s gelé) :
      // l'orbe croissante aux mains porte la lecture, pas le membre.
      const charging = !!anim.chargeState;
      const s = charging ? (motionProfileOf(f.element)?.windDepth ?? -0.52) : strikeCurve(anim);
      const kind = anim.kind;
      const airborne = Math.abs(vy) > 60 || kind.includes('air');
      const swA = charging ? 0 : swooshAlpha(anim);
      pose.aura = charging ? 0.35 + 0.65 * anim.charge
        : anim.phase === 'active' ? 0.55 : 0.3;
      // Anticipation : le corps recule et s'écrase ; frappe : il se projette.
      pose.lean = s * 0.16;
      pose.squashY = 1 - Math.max(0, -s) * 0.10 + Math.max(0, s) * 0.03;
      pose.squashX = 1 + Math.max(0, -s) * 0.07;
      const mkSwoosh = (x, y, r, a0, a1, width) =>
        swA > 0.02 ? { x, y, r, a0, a1, alpha: swA, width } : null;
      if (kind === 'paume' || kind === 'paume2' || kind === 'paumefinal') {
        // Paumes fluides (eau) : paume ouverte tendue (pas un poing), bras
        // alternés, finale à deux mains qui pousse (paumefinal). Kinds
        // exacts : paumepression (air) ne doit plus être capturé ici
        // (bug de routage vague 2, branche air morte).
        const alt = kind === 'paume2';
        const fin = kind === 'paumefinal';
        pose.hip = [1 + s * 3, -45];
        pose.chest = [5 + s * 5, -70];
        pose.head = [8 + s * 5, -83];
        // Arc concave continu : la main part bas, remonte en vague vers le
        // pic sans s'arrêter (aucun hold, courbe eau) ; finale : les deux
        // paumes se rejoignent au centre, à ~12 px l'une de l'autre.
        const wave = Math.sin(clamp(s, 0, 1) * Math.PI) * 8;
        const palm = [[7, -68], [15 + s * 26, -58 - s * 8], [22 + s * 50, -52 - s * 14 - wave]];
        const guardP = [[5, -68], [10, -50], [16, -44]];
        pose.armF = fin ? [[7, -68], [16 + s * 24, -62], [22 + s * 50, -60 - s * 8]]
          : !alt ? palm : guardP;
        pose.armB = fin ? [[5, -68], [14 + s * 24, -76], [20 + s * 50, -74 + s * 4]]
          : alt ? palm : guardP;
        pose.legF = airborne ? [[3, -45], [15, -29], [12, -12]] : [[3, -45], [14, -23], [18, 0]];
        pose.legB = airborne ? [[1, -45], [-11, -31], [-17, -16]] : [[1, -45], [-11, -23], [-16, 0]];
        pose.swoosh = mkSwoosh(16, -64, 40, -0.7, 0.55, 9);
      } else if (kind === 'fouet') {
        // Fouet liquide : bras avant tendu loin devant qui claque, bras
        // arrière en contrepoids, torse vrillé dans le ruban.
        pose.hip = [s * 3, -46];
        pose.chest = [4 + s * 6, -71];
        pose.head = [7 + s * 6, -84];
        // Main qui claque en S : décalage vertical sinusoïdal ±10 px.
        pose.armF = [[7, -69], [26 + s * 30, -72 + Math.sin(anim.progress * 9) * 6],
          [40 + s * 52, -66 + Math.sin(anim.progress * 12) * 10]];
        pose.armB = [[5, -69], [-8 - s * 8, -58], [-18 - s * 10, -66]];
        pose.legF = [[2, -46], [14, -24], [17, 0]];
        pose.legB = [[0, -46], [-11, -24], [-16, 0]];
        pose.swoosh = mkSwoosh(30, -68, 58, -0.55, 0.45, 10);
      } else if (kind === 'boucle') {
        // Boucle ascendante : les deux bras dessinent une boucle
        // au-dessus de la tête, corps qui se soulève.
        // Bras déphasés (un bras en retard), boucle complète asymétrique.
        const loop = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 2);
        const loopB = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 2 - 1.9);
        pose.bob = -Math.max(0, s) * 6;
        pose.hip = [s * 2, -46];
        pose.chest = [2 + s * 3, -72];
        pose.head = [3 + s * 3, -85];
        pose.armF = [[3, -70], [18 + loop * 8, -100], [10 + loop * 18, -132]];
        pose.armB = [[1, -70], [-12 + loopB * 8, -96], [-8 + loopB * 18, -118]];
        pose.legF = [[1, -47], [12, -24], [15, 0]];
        pose.legB = [[-1, -47], [-10, -24], [-14, 0]];
        pose.swoosh = mkSwoosh(2, -92, 46, -2.9, -0.2, 11);
      } else if (kind === 'contrecourant') {
        // Contre-courant : accroupi bas, deux mains qui raclent le sol
        // vers l'avant pour lancer la vague basse.
        pose.hip = [-3 + s * 4, -30];
        pose.chest = [5 + s * 5, -46];
        pose.head = [10 + s * 5, -57];
        pose.armF = [[7, -44], [20 + s * 10, -26], [30 + s * 18, -8]];
        pose.armB = [[5, -44], [14 + s * 8, -30], [22 + s * 16, -14]];
        pose.legF = [[-1, -30], [15, -17], [16, -2]];
        pose.legB = [[-4, -30], [-14, -16], [-15, -3]];
        pose.swoosh = mkSwoosh(18, -18, 42, 0.9, -0.2, 10);
      } else if (kind === 'lame') {
        // Lame de marée : grand arc vertical devant, bras en lame courbe.
        pose.hip = [s * 4, -47];
        pose.chest = [5 + s * 6, -72];
        pose.head = [8 + s * 6, -85];
        pose.armF = [[6, -70], [24 + s * 16, -92], [34 + s * 22, -58]];
        pose.armB = [[4, -70], [18 + s * 12, -50], [28 + s * 18, -34]];
        pose.legF = [[1, -47], [14, -31], [10, -13]];
        pose.legB = [[-1, -47], [-12, -33], [-17, -16]];
        pose.swoosh = mkSwoosh(18, -62, 54, -1.5, 0.9, 12);
      } else if (kind === 'reflux') {
        // Reflux : décharge derrière (bras tendu en arrière), torse
        // projeté vers l'avant par le recul de repositionnement.
        pose.hip = [s * 4, -47];
        pose.chest = [7 + s * 7, -71];
        pose.head = [11 + s * 7, -84];
        // Bras arrière en vague S verticale, torse qui roule, jambe avant
        // tendue en contrepoids.
        const waveB = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 2) * 9;
        pose.roll = -0.12 * Math.max(0, s);
        pose.armB = [[4, -69], [-22 - s * 20, -72 + waveB * 0.6], [-38 - s * 28, -60 + waveB]];
        pose.armF = [[8, -69], [18 + s * 6, -54], [26 + s * 8, -48]];
        pose.legF = [[1, -47], [18, -32], [24, -14]];
        pose.legB = [[-1, -47], [-13, -30], [-20, -14]];
        pose.swoosh = mkSwoosh(-20, -62, 48, 2.6, 3.9, 11);
      } else if (kind === 'eventail') {
        // Éventail de gouttes : bras écartés en V vers le haut, jets
        // multiples, tête relevée.
        // Bras ondulants déphasés en opposition, pics asymétriques.
        const fan = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 3) * 7;
        const fanB = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 3 + Math.PI) * 7;
        pose.bob = -Math.max(0, s) * 5;
        pose.hip = [s * 2, -47];
        pose.chest = [2 + s * 3, -73];
        pose.head = [3 + s * 3, -87];
        pose.armF = [[3, -71], [24 + fan, -104], [36 + fan * 1.6, -134]];
        pose.armB = [[1, -71], [-16 + fanB, -90], [-22 + fanB * 1.6, -104]];
        pose.legF = [[1, -47], [16, -34], [20, -18]];
        pose.legB = [[-1, -47], [-15, -36], [-20, -20]];
        pose.swoosh = mkSwoosh(0, -96, 56, -2.7, -0.45, 11);
      } else if (kind === 'marteau') {
        // Marteau liquide : deux bras levés puis masse compacte vers le
        // bas, corps en flèche descendante.
        // Masse compacte, mains jointes au centre, jambes écartées en
        // splash, torse penché 45°.
        pose.roll = 0.45 * Math.max(0, s);
        pose.hip = [0, -52];
        pose.chest = [6 + s * 4, -76];
        pose.head = [10 + s * 4, -88];
        pose.armF = [[8, -74], [16, -54 + s * 14], [14, -34 + s * 20]];
        pose.armB = [[6, -74], [8, -52 + s * 14], [6, -32 + s * 20]];
        pose.legF = [[1, -52], [15, -36], [22, -14]];
        pose.legB = [[-1, -52], [-15, -38], [-22, -16]];
        pose.swoosh = mkSwoosh(12, -40, 40, 0.2, 1.9, 11);
      } else if (kind === 'knee') {
        // Genou comète : genou avant levé haut et projeté, tibia replié
        // sous le genou, torse penché dans la poursuite, bras en garde.
        pose.hip = [-2 + s * 5, -47];
        pose.chest = [3 + s * 6, -72];
        pose.head = [7 + s * 6, -85];
        pose.legF = [[-1, -47], [16 + s * 30, -58 - Math.max(0, s) * 8], [14 + s * 26, -30]];
        pose.legB = [[-3, -47], [-13, -32], [-20, -14]];
        pose.toeF = [pose.legF[2][0] + 2, pose.legF[2][1] + 7];
        pose.heelF = [pose.legF[2][0] - 3, pose.legF[2][1] + 2];
        pose.armF = [[5, -70], [16, -60], [24, -68]];
        pose.armB = [[3, -70], [-8 - s * 6, -58], [-16 - s * 8, -66]];
        pose.swoosh = mkSwoosh(10, -56, 42, -1.15, 0.35, 11);
      } else if (kind === 'heelback') {
        // Talonnade rétropropulsée : jambe tendue loin derrière (talon
        // en arrière), torse projeté vers l'avant par le recul.
        pose.hip = [s * 4, -47];
        pose.chest = [6 + s * 7, -71];
        pose.head = [10 + s * 7, -84];
        pose.legB = [[-2, -47], [-26 - s * 22, -52], [-38 - s * 34, -58]];
        pose.legF = [[1, -47], [13, -31], [9, -13]];
        pose.toeB = [pose.legB[2][0] - 7, pose.legB[2][1] + 2];
        pose.heelB = [pose.legB[2][0] + 2, pose.legB[2][1] - 3];
        pose.armF = [[8, -69], [20 + s * 6, -62], [30 + s * 8, -68]];
        pose.armB = [[6, -69], [16 + s * 5, -76], [26 + s * 7, -74]];
        pose.swoosh = mkSwoosh(-14, -54, 46, 2.45, 3.75, 11);
      } else if (kind === 'crescent') {
        // Croissant de braises : deux bras en arc au-dessus de la tête,
        // balayage circulaire piloté par la progression (deux mouvements).
        const sweep = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 2) * 14;
        pose.bob = -Math.max(0, s) * 6;
        pose.hip = [s * 2, -47];
        pose.chest = [2 + s * 3, -73];
        pose.head = [3 + s * 3, -86];
        pose.armF = [[3, -71], [16 + sweep, -104], [8 + sweep * 1.6, -128]];
        pose.armB = [[1, -71], [-14 + sweep, -102], [-16 + sweep * 1.6, -124]];
        pose.legF = [[1, -47], [13, -31], [8, -13]];
        pose.legB = [[-1, -47], [-12, -33], [-16, -17]];
        pose.swoosh = mkSwoosh(0, -84, 52, -2.75, -0.35, 12);
      } else if (kind === 'meteor') {
        // Plongeon météore : corps en flèche vers le bas, jambe avant
        // tendue sous le bassin, bras relevés en arrière.
        // Genou avant meneur assumé, tibia replié, bras rejetés haut.
        pose.roll = 0.4 * Math.max(0, s);
        pose.hip = [0, -52];
        pose.chest = [5 + s * 4, -76];
        pose.head = [9 + s * 4, -88];
        pose.legF = [[1, -52], [18 + s * 10, -34], [24 + s * 6, -12 + Math.max(0, s) * 8]];
        pose.legB = [[-1, -52], [-9, -36], [-15, -22]];
        pose.toeF = [pose.legF[2][0] + 3, pose.legF[2][1] + 7];
        pose.heelF = [pose.legF[2][0] - 3, pose.legF[2][1] + 2];
        pose.armF = [[7, -74], [18, -90], [24, -104]];
        pose.armB = [[5, -74], [-8, -88], [-16, -100]];
        pose.swoosh = mkSwoosh(6, -30, 38, 0.35, 1.75, 10);
      } else if (kind.startsWith('granit')) {
        // Poings de granit : avant-bras de pierre, coups lourds courts
        // alternés, finale à deux bras qui écrase ; appuis larges, bas.
        const alt = kind === 'granit2';
        const fin = kind === 'granitfinal';
        pose.hip = [1 + s * 3, -42];
        pose.chest = [5 + s * 5, -67];
        pose.head = [7 + s * 4, -80]; // tête rentrée, derrière les poings
        // Trajet horizontal bas (pic ~74,-56), appuis écartés ; finale :
        // écrasement descendant, les deux poings partent haut et finissent
        // bas — trajectoire diagonale unique au neutre.
        const heavy = [[7, -65], [15 + s * 20, -59], [22 + s * 36, -52 - s * 4]];
        const guardG = [[5, -65], [13, -50], [19, -44]];
        pose.armF = fin ? [[7, -65], [16 + s * 20, -74 + s * 12], [24 + s * 38, -78 + s * 26]]
          : !alt ? heavy : guardG;
        pose.armB = fin ? [[5, -65], [14 + s * 20, -80 + s * 12], [22 + s * 36, -84 + s * 24]]
          : alt ? heavy : guardG;
        pose.legF = airborne ? [[2, -42], [14, -28], [11, -12]] : [[2, -42], [16, -21], [20, 0]];
        pose.legB = airborne ? [[0, -42], [-12, -30], [-17, -16]] : [[0, -42], [-14, -21], [-20, 0]];
        pose.swoosh = mkSwoosh(15, -62, 38, -0.8, 0.6, 10);
      } else if (kind === 'schiste') {
        // Épaule de schiste : épaule/plaque devant, torse de profil
        // projeté, tête rentrée derrière la plaque, bras arrière en
        // contrepoids, jambes en charge courte.
        // Épaule meneuse : mains basses en garde, tête derrière la plaque.
        pose.roll = 0.08 * Math.max(0, s);
        pose.hip = [-2 + s * 6, -43];
        pose.chest = [8 + s * 9, -66];
        pose.head = [9 + s * 7, -77];
        pose.armF = [[14 + s * 8, -64], [26 + s * 16, -62], [30 + s * 16, -78]];
        pose.armB = [[8 + s * 6, -64], [-4, -50], [-20 - s * 6, -52]];
        pose.legF = [[0, -45], [16 + s * 6, -24], [20 + s * 8, 0]];
        pose.legB = [[-3, -45], [-14, -26], [-24, -4]];
        pose.swoosh = mkSwoosh(18, -64, 44, -1.0, 0.5, 12);
      } else if (kind === 'eclats') {
        // Éclats ascendants : deux bras qui arrachent le sol et
        // projettent les fragments en éventail vers le haut.
        // Les bras arrachent depuis le sol puis éventail large, hanche
        // basse, pics écartés.
        const fan = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 2) * 7;
        pose.bob = -Math.max(0, s) * 5;
        pose.hip = [s * 2, -43];
        pose.chest = [2 + s * 3, -68];
        pose.head = [3 + s * 3, -81];
        pose.armF = [[3, -66], [16 + fan, -62 - s * 30], [14 + s * 18 + fan * 1.5, -70 - s * 52]];
        pose.armB = [[1, -66], [-14 + fan, -60 - s * 28], [-12 - s * 18 + fan * 1.5, -66 - s * 50]];
        pose.legF = [[1, -43], [16, -22], [20, 0]];
        pose.legB = [[-1, -43], [-15, -22], [-20, 0]];
        pose.swoosh = mkSwoosh(0, -92, 58, -2.8, -0.35, 12);
      } else if (kind === 'faille') {
        // Faille sismique : accroupi, poing qui frappe le sol devant,
        // autre bras en appui, fissure lancée au ras du sol.
        // Hanche à -30, appuis larges, tête rentrée, bras arrière en appui
        // au sol derrière : trois points d'appui visibles.
        pose.hip = [-3 + s * 3, -30];
        pose.chest = [5 + s * 5, -48];
        pose.head = [8 + s * 4, -60];
        pose.armF = [[8, -46], [20 + s * 8, -28], [28 + s * 14, -6 + Math.max(0, -s) * 22]];
        pose.armB = [[6, -46], [-6, -28], [-16, -6]];
        pose.legF = [[-1, -30], [17, -17], [20, -2]];
        pose.legB = [[-4, -30], [-16, -16], [-20, -3]];
        pose.swoosh = mkSwoosh(20, -20, 40, 0.9, -0.2, 10);
      } else if (kind === 'marteauroc') {
        // Marteau de roc : deux bras joints en masse devant, corps
        // penché dans la poussée, lent et lourd.
        // Deux bras joints en masse qui descendent en diagonale, hanche
        // basse, jambes repliées sous la masse.
        pose.roll = 0.22 * Math.max(0, s);
        pose.hip = [-2 + s * 4, -45];
        pose.chest = [5 + s * 7, -69];
        pose.head = [9 + s * 7, -82];
        pose.armF = [[7, -67], [24 + s * 20, -76 + s * 10], [34 + s * 42, -72 + s * 22]];
        pose.armB = [[5, -67], [22 + s * 20, -82 + s * 16], [32 + s * 40, -80 + s * 38]];
        pose.legF = [[0, -45], [11, -30], [6, -18]];
        pose.legB = [[-2, -45], [-11, -32], [-8, -22]];
        pose.swoosh = mkSwoosh(20, -66, 46, -0.9, 0.6, 13);
      } else if (kind === 'coude') {
        // Coude de pierre : rotation, coude renforcé tendu derrière,
        // torse vrillé vers l'avant, garde avant haute.
        // Le coude est le point meneur : avant-bras replié contre le torse
        // (main ~-20 au pic, coude ~-46), rotation marquée, hanche basse.
        pose.hip = [s * 3, -45];
        pose.chest = [10 + s * 8, -70];
        pose.head = [15 + s * 8, -82];
        pose.armB = [[6, -68], [-34 - s * 18, -66], [-16 - s * 6, -56]];
        pose.armF = [[10, -68], [18 + s * 5, -80], [24 + s * 6, -72]];
        pose.legF = [[1, -45], [13, -30], [8, -16]];
        pose.legB = [[-1, -45], [-11, -32], [-15, -20]];
        pose.swoosh = mkSwoosh(-18, -66, 46, 2.5, 3.9, 12);
      } else if (kind === 'gravats') {
        // Gravats orbitaux : bras levés qui font tourner les fragments
        // au-dessus de la tête, corps ramassé sous l'orbite.
        // Orbite synchronisée sur la progression (plus de time*11 absolu),
        // bras en cercle bas autour de la tête, corps ramassé dessous.
        const orb = clamp(anim.progress, 0, 1) * Math.PI * 3;
        pose.bob = -Math.max(0, s) * 4;
        pose.hip = [0, -44];
        pose.chest = [2, -69];
        pose.head = [3, -82];
        pose.armF = [[3, -67], [Math.cos(orb) * 20, -84 + Math.sin(orb) * 12],
          [Math.cos(orb) * 34, -96 + Math.sin(orb) * 22]];
        pose.armB = [[1, -67], [Math.cos(orb + Math.PI) * 20, -84 + Math.sin(orb + Math.PI) * 12],
          [Math.cos(orb + Math.PI) * 34, -96 + Math.sin(orb + Math.PI) * 22]];
        pose.legF = [[1, -44], [13, -29], [9, -14]];
        pose.legB = [[-1, -44], [-12, -31], [-16, -18]];
        pose.swoosh = mkSwoosh(0, -104, 54, -2.9, -0.25, 11);
      } else if (kind === 'meteorite') {
        // Chute de météorite : corps en bloc compact qui plonge,
        // poings joints vers le bas, jambes repliées sous la masse.
        // Bloc compact : genoux repliés haut, poings joints vers le bas,
        // aucun écart de jambes — la masse tombe.
        pose.roll = 0.3 * Math.max(0, s);
        pose.hip = [0, -52];
        pose.chest = [4 + s * 3, -76];
        pose.head = [8 + s * 3, -88];
        pose.armF = [[6, -74], [12, -52 + s * 12], [12, -28 + s * 16]];
        pose.armB = [[4, -74], [6, -50 + s * 12], [6, -26 + s * 16]];
        pose.legF = [[0, -52], [14, -40], [10, -34]];
        pose.legB = [[-2, -52], [-12, -42], [-8, -36]];
        pose.swoosh = mkSwoosh(8, -36, 40, 0.25, 1.85, 12);
      } else if (kind.startsWith('paumepression')) {
        // Paume de pression : paume ouverte tendue, l'autre main en
        // garde ; la poussée finale engage les deux paumes.
        const alt = kind === 'paumepression2';
        const fin = kind === 'paumepressionfinal';
        // Bassin reculé et relevé (hanche -50), paume en arc circulaire
        // évasif par le haut, pic plus court compensé par le swoosh ;
        // finale à deux paumes avec bob, jambes en ciseaux.
        pose.bob = -Math.max(0, s) * (fin ? 3 : 1);
        pose.hip = [-3 + s * 3, -48];
        pose.chest = [3 + s * 5, -72];
        pose.head = [6 + s * 5, -85];
        const palm = [[6, -72], [20 + s * 18, -82], [30 + s * 38, -68 - s * 2]];
        const guardP = [[4, -72], [0, -88], [-12, -80]];
        pose.armF = fin || !alt ? palm : guardP;
        pose.armB = fin ? [[4, -72], [16 + s * 18, -80], [26 + s * 38, -72]]
          : alt ? palm : guardP;
        pose.legF = airborne ? [[0, -50], [15, -34], [14, -16]] : [[0, -50], [15, -28], [18, -4]];
        pose.legB = airborne ? [[-2, -50], [-13, -36], [-18, -20]] : [[-2, -50], [-12, -29], [-16, -8]];
        pose.swoosh = mkSwoosh(20, -66, 44, -0.6, 0.5, 9);
      } else if (kind === 'rafaleconcentree') {
        // Rafale concentrée : deux bras tendus en ligne, corps en
        // flèche horizontale, onde étroite devant les paumes.
        pose.roll = 0.22 * Math.max(0, s);
        pose.hip = [s * 4, -46];
        pose.chest = [8 + s * 7, -68];
        pose.head = [14 + s * 7, -78];
        pose.armF = [[9, -66], [30 + s * 26, -64], [48 + s * 38, -62]];
        pose.armB = [[7, -66], [28 + s * 24, -70], [44 + s * 36, -70]];
        pose.legF = [[1, -46], [13, -24], [17, 0]];
        pose.legB = [[-1, -46], [-12, -26], [-20, -6]];
        pose.swoosh = mkSwoosh(46, -66, 52, -0.35, 0.35, 8);
      } else if (kind === 'spiraleascendante') {
        // Spirale ascendante : bras en vrille au-dessus de la tête,
        // torse tourné, montée sur pointes.
        const loop = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 3);
        pose.bob = -Math.max(0, s) * 10;
        pose.roll = loop * 0.18;
        pose.hip = [s * 2, -48];
        pose.chest = [2 + s * 3, -74];
        pose.head = [3 + s * 3, -87];
        pose.armF = [[3, -72], [16 + loop * 10, -102], [6 + loop * 18, -132]];
        pose.armB = [[1, -72], [-14 + loop * 10, -100], [-8 + loop * 18, -128]];
        pose.legF = [[1, -48], [14, -26], [16, -2]];
        pose.legB = [[-1, -48], [-12, -28], [-15, -10]];
        pose.swoosh = mkSwoosh(0, -96, 48, -2.9, -0.2, 11);
      } else if (kind === 'talondepressurise') {
        // Talon dépressurisé : talon planté au sol devant, bras en
        // ailes rejetées, poche de vide au point d'impact.
        pose.hip = [-3 + s * 3, -34];
        pose.chest = [4 + s * 4, -55];
        pose.head = [9 + s * 4, -67];
        pose.legF = [[-1, -34], [16 + s * 10, -24], [26 + s * 20, -3]];
        pose.legB = [[-4, -34], [-14, -19], [-16, -3]];
        pose.toeF = [pose.legF[2][0] + 5, -1];
        pose.heelF = [pose.legF[2][0] - 3, -4];
        pose.armF = [[6, -53], [18, -66], [28, -58]];
        pose.armB = [[4, -53], [-10, -64], [-20, -56]];
        pose.swoosh = mkSwoosh(30, -16, 40, 0.7, 2.2, 10);
      } else if (kind === 'lamedevent') {
        // Lame de vent : bras avant en arc tranchant, corps vrillé,
        // lame détachée dans le prolongement de la main.
        pose.roll = 0.18 * Math.max(0, s);
        pose.hip = [s * 4, -47];
        pose.chest = [6 + s * 6, -71];
        pose.head = [10 + s * 6, -84];
        pose.armF = [[7, -69], [28 + s * 20, -88], [44 + s * 26, -66]];
        pose.armB = [[5, -69], [-6 - s * 6, -56], [-16 - s * 8, -64]];
        pose.legF = [[1, -47], [14, -31], [10, -13]];
        pose.legB = [[-1, -47], [-13, -33], [-19, -17]];
        pose.swoosh = mkSwoosh(30, -72, 56, -1.5, 0.7, 11);
      } else if (kind === 'ventcontraire') {
        // Vent contraire : pivot, bras arrière en rafale, corps qui
        // se décale vers l'avant (lean avant, jambe avant tendue).
        // Pivot circulaire : bras arrière en arc large qui passe par le
        // haut, bassin décalé en avant, jambes en ciseaux.
        pose.lean = 0.14 * Math.max(0, s);
        pose.hip = [6 + s * 5, -48];
        pose.chest = [9 + s * 6, -72];
        pose.head = [13 + s * 6, -85];
        pose.armB = [[6, -70], [-24 - s * 18, -86], [-38 - s * 22, -78 + s * 14]];
        pose.armF = [[10, -70], [20 + s * 8, -84], [28 + s * 10, -76]];
        pose.legF = [[3, -48], [16, -32], [16, -6]];
        pose.legB = [[1, -48], [-13, -34], [-18, -20]];
        pose.swoosh = mkSwoosh(-30, -66, 52, 2.5, 3.9, 11);
      } else if (kind === 'rotoraerien') {
        // Rotor aérien : bras en pale de rotor au-dessus, rotation
        // rapide, jambes repliées sous le tourbillon.
        const rot = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 5);
        pose.bob = -Math.max(0, s) * 5;
        pose.hip = [s * 2, -47];
        pose.chest = [2 + s * 3, -73];
        pose.head = [3 + s * 3, -86];
        pose.armF = [[3, -71], [24 * rot, -104], [40 * rot, -126]];
        pose.armB = [[1, -71], [-24 * rot, -102], [-38 * rot, -122]];
        pose.legF = [[1, -47], [13, -31], [8, -13]];
        pose.legB = [[-1, -47], [-12, -33], [-16, -17]];
        pose.swoosh = mkSwoosh(0, -100, 58, -2.8, -0.35, 11);
      } else if (kind === 'plongeonvide') {
        // Plongeon sous vide : corps en flèche verticale, bras
        // plaqués, talon en avant vers l'impact.
        // Bras plaqués le long du corps, jambes jointes tendues, flèche
        // verticale : le vide aspire, rien ne frappe vers le bas.
        pose.roll = 0.34 * Math.max(0, s);
        pose.squashY = 1 + Math.max(0, s) * 0.08;
        pose.hip = [0, -54];
        pose.chest = [4 + s * 3, -78];
        pose.head = [8 + s * 3, -90];
        pose.armF = [[6, -76], [14, -52], [16, -30 + s * 4]];
        pose.armB = [[4, -76], [-8, -52], [-12, -28 + s * 4]];
        pose.legF = [[1, -54], [7, -32], [6, -6]];
        pose.legB = [[-1, -54], [1, -33], [1, -8]];
        pose.swoosh = mkSwoosh(6, -30, 42, 0.3, 1.8, 11);
      } else if (kind.startsWith('piqurestatique')) {
        // Piqûre statique : décharges du bout des doigts, bras tendu
        // en pointe, alternance rapide ; la finale engage l'épaule
        // et pose la marque (main ouverte, aura pleine).
        const alt = kind === 'piqurestatique2';
        const fin = kind === 'piqurestatiquefinal';
        pose.hip = [2 + s * 3, -46];
        pose.chest = [7 + s * 6, -71];
        pose.head = [11 + s * 6, -84];
        const point = [[8, -68], [26 + s * 20, -68], [42 + s * 26, -68]];
        const guardP = [[6, -69], [-4, -58], [-14, -64]];
        pose.armF = fin || !alt ? point : guardP;
        pose.armB = fin ? [[6, -69], [18 + s * 18, -58], [30 + s * 26, -54]]
          : alt ? point : guardP;
        if (fin) { pose.hip = [2 + s * 3, -43]; pose.chest = [8 + s * 6, -68]; }
        pose.legF = [[3, -46], [15, -24], [19, 0]];
        pose.legB = [[1, -46], [-12, -25], [-19, -4]];
        pose.swoosh = mkSwoosh(30, -68, 40, -0.45, 0.4, 7);
      } else if (kind === 'frappedarc') {
        // Frappe d'arc : coup de pied rectiligne horizontal, jambe
        // tendue en ligne (pied ~72, boîte 8..76 hauteur 30), torse
        // rejeté en arrière, bras en contrepoids.
        pose.roll = -0.16 * Math.max(0, s);
        pose.hip = [-3 + s * 4, -46];
        pose.chest = [-2 + s * 2, -71];
        pose.head = [1 + s * 2, -84];
        pose.legF = [[-1, -46], [22 + s * 24, -52], [38 + s * 34, -56]];
        pose.legB = [[-3, -46], [-9, -24], [-13, -2]];
        pose.toeF = [pose.legF[2][0] + 8, pose.legF[2][1] + 1];
        pose.heelF = [pose.legF[2][0] - 2, pose.legF[2][1] - 3];
        pose.armF = [[-1, -69], [-12 - s * 6, -56], [-20 - s * 8, -64]];
        pose.armB = [[-3, -69], [10 + s * 4, -58], [18 + s * 5, -50]];
        pose.swoosh = mkSwoosh(34, -54, 44, -0.5, 0.35, 8);
      } else if (kind === 'crochettesla') {
        // Crochet Tesla : crochet ascendant en arc, bras avant qui
        // remonte au-dessus de la tête, bras arrière écarté sur le
        // côté (l'arc touche les côtés, boîte 68 centrée).
        pose.bob = -Math.max(0, s) * 6;
        pose.hip = [s * 2, -45];
        pose.chest = [3 + s * 3, -71];
        pose.head = [5 + s * 3, -84];
        pose.armF = [[5, -69], [20 + s * 8, -96 - s * 18], [12 + s * 6, -122 - s * 22]];
        pose.armB = [[3, -69], [-18 - s * 8, -82], [-30 - s * 10, -70]];
        pose.legF = [[1, -45], [13, -23], [15, -2]];
        pose.legB = [[-1, -45], [-12, -23], [-16, -2]];
        pose.swoosh = mkSwoosh(4, -92, 50, -2.6, -0.3, 10);
      } else if (kind === 'balayageconducteur') {
        // Balayage conducteur : très bas, jambe qui racle le sol en
        // ligne devant, main avant au sol qui conduit la décharge.
        pose.hip = [-4 + s * 4, -27];
        pose.chest = [4 + s * 5, -42];
        pose.head = [10 + s * 5, -53];
        pose.legF = [[-2, -27], [22 + s * 20, -18], [32 + s * 34, -3]];
        pose.legB = [[-5, -27], [-15, -15], [-15, -2]];
        pose.toeF = [pose.legF[2][0] + 7, -1];
        pose.heelF = [pose.legF[2][0] - 2, -3];
        pose.armF = [[6, -40], [20 + s * 8, -24], [30 + s * 12, -5]];
        pose.armB = [[4, -40], [-8 - s * 4, -30], [-16, -20]];
        pose.swoosh = mkSwoosh(28, -14, 42, 0.8, -0.25, 8);
      } else if (kind === 'lancedclair') {
        // Lance d'éclair : corps en flèche horizontale, bras avant
        // tendu en lance dans l'accélération, jambes traînantes.
        pose.roll = 0.42 * Math.max(0, s);
        pose.hip = [s * 5, -47];
        pose.chest = [10 + s * 7, -67];
        pose.head = [18 + s * 7, -74];
        pose.armF = [[11, -65], [32 + s * 18, -64], [50 + s * 22, -63]];
        pose.armB = [[9, -65], [-4 - s * 6, -56], [-16 - s * 8, -62]];
        pose.legF = [[1, -47], [-9, -32], [-22, -20]];
        pose.legB = [[-1, -47], [-13, -37], [-26, -29]];
        pose.swoosh = mkSwoosh(36, -63, 40, -0.4, 0.4, 8);
      } else if (kind === 'retourdarc') {
        // Retour d'arc : rotation, bras arrière tendu en décharge
        // anti-poursuite, torse et jambe avant projetés vers l'avant
        // (décalage propre, facing gardé).
        // Snap rectiligne sans wind-up : bras arrière en ligne y=-66
        // constant, torse figé, retour par le même trajet.
        pose.lean = 0.16 * Math.max(0, s);
        pose.hip = [s * 5, -47];
        pose.chest = [6, -71];
        pose.head = [10, -84];
        pose.armB = [[5, -66], [-26 - s * 20, -66], [-44 - s * 22, -66]];
        pose.armF = [[9, -69], [24, -58], [34, -62]];
        pose.legF = [[1, -47], [17, -30], [16, -8]];
        pose.legB = [[-1, -47], [-14, -34], [-20, -18]];
        pose.swoosh = mkSwoosh(-28, -64, 46, 2.6, 3.8, 9);
      } else if (kind === 'fourcheelectrique') {
        // Fourche électrique : deux bras levés en V comme les
        // branches de l'éclair, jambes écartées en l'air, tête
        // relevée sous la fourche (boîte large au-dessus).
        // V rigide rectiligne, bras verrouillés, snap en crans, aucun
        // balancement sinusoïdal.
        pose.bob = -Math.max(0, s) * 5;
        pose.hip = [s * 2, -47];
        pose.chest = [2 + s * 3, -73];
        pose.head = [3 + s * 3, -86];
        pose.armF = [[3, -71], [24, -104], [38, -136]];
        pose.armB = [[1, -71], [-24, -104], [-38, -136]];
        pose.legF = [[1, -47], [10, -29], [8, -10]];
        pose.legB = [[-1, -47], [-8, -30], [-10, -12]];
        pose.swoosh = mkSwoosh(0, -104, 56, -2.8, -0.35, 10);
      } else if (kind === 'plongeonelectrique') {
        // Plongeon électrique : flèche verticale tête en avant vers
        // le bas, bras rejetés vers le haut (la ligne traînée part
        // derrière), jambe avant tendue dans l'axe de chute.
        pose.roll = 0.38 * Math.max(0, s);
        pose.squashY = 1 + Math.max(0, s) * 0.09;
        pose.hip = [0, -54];
        pose.chest = [5 + s * 4, -78];
        pose.head = [10 + s * 4, -90];
        pose.armF = [[7, -76], [18, -96], [24, -116]];
        pose.armB = [[5, -76], [-10, -94], [-20, -110]];
        pose.legF = [[1, -54], [8, -30], [10, -2 + Math.max(0, s) * 6]];
        pose.legB = [[-1, -54], [-10, -37], [-16, -23]];
        pose.toeF = [pose.legF[2][0] + 3, pose.legF[2][1] + 7];
        pose.heelF = [pose.legF[2][0] - 3, pose.legF[2][1] + 2];
        pose.swoosh = mkSwoosh(6, -32, 40, 0.35, 1.8, 9);
      } else if (kind.startsWith('gantsdegivre')) {
        // Gants de givre : frappes rapides alternées, poings gainés
        // de cristaux courts ; la finale croise les deux gants.
        const alt = kind === 'gantsdegivre2';
        const fin = kind === 'gantsdegivrefinal';
        // Torse droit, trajet polygonal en segments rectilignes, coude
        // verrouillé ; finale gants croisés (main arrière au-dessus).
        pose.hip = [1 + s * 2, -47];
        pose.chest = [4 + s * 3, -72];
        pose.head = [6 + s * 3, -85];
        const strike = [[7, -70], [16 + s * 22, -64], [30 + s * 38, -62]];
        const guardG = [[5, -70], [16, -76], [24, -68]];
        pose.armF = fin ? [[7, -70], [18 + s * 24, -60], [28 + s * 40, -58]]
          : !alt ? strike : guardG;
        pose.armB = fin ? [[5, -70], [16 + s * 22, -78], [26 + s * 38, -74]]
          : alt ? strike : guardG;
        pose.legF = airborne ? [[2, -47], [12, -30], [9, -13]] : [[2, -47], [12, -24], [13, 0]];
        pose.legB = airborne ? [[0, -47], [-9, -31], [-13, -16]] : [[0, -47], [-9, -24], [-11, 0]];
        const hand = (fin || !alt) ? pose.armF[2] : pose.armB[2];
        pose.crystals = [{ x: hand[0], y: hand[1], angle: -4, len: 26, wid: 8 },
          ...(fin ? [{ x: pose.armB[2][0], y: pose.armB[2][1], angle: -10, len: 24, wid: 8 }] : [])];
        pose.swoosh = mkSwoosh(22, -65, 40, -0.6, 0.5, 8);
      } else if (kind === 'pointecristal') {
        // Pointe de cristal : avant-bras tendu en ligne droite, la
        // pointe prolonge le bras jusqu'au bout de la boîte (94) ;
        // torse de profil, autre bras en garde croisée.
        // Estoc rigide, bras verrouillé dès le startup, torse de profil
        // figé ; recovery par recul linéaire sans replier le coude.
        pose.roll = 0.04 * Math.max(0, s);
        pose.hip = [s * 3, -44];
        pose.chest = [3 + s * 4, -70];
        pose.head = [5 + s * 4, -83];
        pose.armF = [[7, -68], [32 + s * 24, -65], [54 + s * 36, -63]];
        pose.armB = [[5, -68], [14, -80], [22, -72]];
        pose.legF = [[2, -44], [16, -23], [21, 0]];
        pose.legB = [[0, -44], [-14, -24], [-20, -3]];
        pose.crystals = [{ x: pose.armF[2][0] - 6, y: pose.armF[2][1], angle: 0, len: 34, wid: 7 }];
        pose.swoosh = mkSwoosh(48, -64, 50, -0.3, 0.3, 7);
      } else if (kind === 'arcstalactites') {
        // Arc de stalactites : bras levés qui sèment les cristaux en
        // arc au-dessus de la tête, pointes vers le haut écartées.
        // V rigide symétrique levé en un seul segment rectiligne, paliers
        // figés (courbe glace), hanche haute, torse droit.
        pose.bob = -Math.max(0, s) * 5;
        pose.hip = [s * 2, -48];
        pose.chest = [2 + s * 2, -74];
        pose.head = [3 + s * 2, -87];
        pose.armF = [[3, -72], [10 + s * 10, -84 - s * 14], [16 + s * 16, -102 - s * 24]];
        pose.armB = [[1, -72], [-8 - s * 10, -84 - s * 14], [-14 - s * 16, -102 - s * 24]];
        pose.legF = [[1, -48], [12, -25], [14, 0]];
        pose.legB = [[-1, -48], [-11, -25], [-14, 0]];
        pose.crystals = [-34, -17, 0, 17, 34].map((ox, i) => ({
          x: ox, y: -118 - (2 - Math.abs(i - 2)) * 9, angle: -90 + ox * 0.7,
          len: 26, wid: 7 }));
        pose.swoosh = mkSwoosh(0, -100, 56, -2.8, -0.35, 10);
      } else if (kind === 'balayagegivrant') {
        // Balayage givrant : très bas, jambe qui racle le sol en
        // ligne, main avant qui gèle la surface devant, cristaux au
        // ras du sol dans le sens du balayage.
        // Jambe tendue verrouillée dès le startup, torse droit (penché
        // ~10°), arrêt figé au pic, main arrière en garde haute.
        pose.hip = [-2 + s * 3, -30];
        pose.chest = [2 + s * 3, -52];
        pose.head = [5 + s * 3, -65];
        pose.legF = [[-1, -30], [24 + s * 18, -16], [36 + s * 32, -3]];
        pose.legB = [[-4, -30], [-13, -16], [-14, -2]];
        pose.toeF = [pose.legF[2][0] + 7, -1];
        pose.heelF = [pose.legF[2][0] - 2, -3];
        pose.armF = [[5, -50], [20 + s * 8, -28], [32 + s * 12, -8]];
        pose.armB = [[3, -50], [-6 - s * 4, -64], [-16, -56]];
        pose.crystals = [18, 40, 62].map((ox) => ({
          x: ox + s * 8, y: -2, angle: -78, len: 17, wid: 6 }));
        pose.swoosh = mkSwoosh(30, -14, 44, 0.85, -0.25, 9);
      } else if (kind === 'eclatfrontal') {
        // Éclat frontal : cristal tenu devant à deux mains, corps en
        // flèche ; la pointe se brise au contact (éclats moteur).
        // Cristal tenu à bout de bras rigides écartés en V horizontal,
        // corps en flèche droite, aucun balancement.
        pose.roll = 0.08 * Math.max(0, s);
        pose.hip = [s * 4, -47];
        pose.chest = [7 + s * 6, -71];
        pose.head = [11 + s * 6, -84];
        pose.armF = [[8, -69], [28 + s * 20, -62], [44 + s * 34, -58]];
        pose.armB = [[6, -69], [24 + s * 20, -78], [40 + s * 34, -76]];
        pose.legF = [[1, -47], [9, -31], [10, -14]];
        pose.legB = [[-1, -47], [3, -32], [4, -18]];
        pose.crystals = [{ x: 40 + s * 26, y: -66, angle: -2, len: 36, wid: 11 },
          { x: 34 + s * 24, y: -54, angle: 24, len: 20, wid: 7 }];
        pose.swoosh = mkSwoosh(36, -64, 46, -0.7, 0.6, 10);
      } else if (kind === 'capedegivre') {
        // Cape de givre : dos tourné, couche de glace déployée
        // derrière en éventail de pointes, torse projeté en avant.
        // Bras arrière rigide déployé en éventail figé vers le haut,
        // torse droit, jambes jointes tendues : la cape porte la silhouette.
        pose.lean = 0.05 * Math.max(0, s);
        pose.hip = [s * 3, -47];
        pose.chest = [4 + s * 3, -72];
        pose.head = [6 + s * 3, -85];
        pose.armB = [[4, -70], [-24 - s * 18, -78], [-42 - s * 24, -88]];
        pose.armF = [[8, -70], [18 + s * 6, -62], [26 + s * 8, -68]];
        pose.legF = [[1, -47], [8, -32], [6, -14]];
        pose.legB = [[-1, -47], [4, -33], [2, -16]];
        pose.crystals = [-38, -30, -22].map((ox, i) => ({
          x: ox - s * 14, y: -88 + i * 20, angle: 168 - i * 22,
          len: 34 - i * 4, wid: 9 }));
        pose.swoosh = mkSwoosh(-28, -66, 50, 2.4, 3.9, 11);
      } else if (kind === 'couronneicicles') {
        // Couronne d'icicles : bras écartés bas, pointes dressées en
        // couronne autour de la tête vers le haut.
        pose.bob = -Math.max(0, s) * 5;
        pose.hip = [s * 2, -47];
        pose.chest = [2 + s * 3, -73];
        pose.head = [3 + s * 3, -86];
        pose.armF = [[3, -71], [24, -84], [38, -72]];
        pose.armB = [[1, -71], [-22, -82], [-36, -70]];
        pose.legF = [[1, -47], [14, -31], [10, -13]];
        pose.legB = [[-1, -47], [-13, -32], [-17, -16]];
        pose.crystals = [-30, -18, -6, 6, 18, 30].map((ox) => ({
          x: 3 + ox, y: -96 - (30 - Math.abs(ox)) * 0.35,
          angle: -90 + ox * 0.9, len: 30, wid: 7 }));
        pose.swoosh = mkSwoosh(0, -104, 58, -2.85, -0.3, 10);
      } else if (kind === 'chutestalactite') {
        // Chute de stalactite : corps en pointe verticale, jambes
        // jointes tendues vers le bas dans l'axe de chute, bras
        // relevés ; la pointe de glace prolonge les pieds.
        pose.squashY = 1 + Math.max(0, s) * 0.08;
        pose.hip = [0, -54];
        pose.chest = [3 + s * 3, -78];
        pose.head = [6 + s * 3, -90];
        pose.armF = [[5, -76], [16, -94], [20, -110]];
        pose.armB = [[3, -76], [-10, -92], [-18, -104]];
        pose.legF = [[1, -54], [6, -32], [7, -8 + Math.max(0, s) * 6]];
        pose.legB = [[-1, -54], [-4, -33], [-3, -12 + Math.max(0, s) * 6]];
        pose.crystals = [{ x: 2, y: -10, angle: 88, len: 34, wid: 9 }];
        pose.swoosh = mkSwoosh(2, -30, 40, 0.3, 1.85, 10);
      } else if (kind === 'jab' || kind === 'jab2' || kind === 'jabfinal' ||
                 kind === 'punch' || kind === 'up' || kind === 'down') {
        // Feu au sol (vague 3, branches dédiées — avant : gabarits
        // génériques, même poing en neutre 1/2/final/avant). Enchaînement
        // incandescent : crochet court ascendant (chamber bas, pic haut,
        // coude sous la main), jab 2 en alternance réelle, finale deux
        // poings décalés en hauteur ; le feu est le seul neutre dont les
        // pics montent. Pics à ±8 px des boîtes moteur.
        if (kind === 'up') {
          // Uppercut embrasé : arc de flamme large, main qui balaie de
          // (20,-60) à (40,-148), bras arrière rejeté bas.
          pose.bob = -Math.max(0, s) * 7 + Math.min(0, s) * 4;
          pose.hip = [s * 2, -47];
          pose.chest = [3 + s * 4, -73];
          pose.head = [5 + s * 4, -86];
          pose.armF = [[5, -71], [12 + s * 14, -66 - s * 34], [18 + s * 20, -72 - s * 66]];
          pose.armB = [[3, -71], [-12, -56], [-20, -64]];
          pose.legF = airborne ? [[1, -47], [13, -31], [8, -13]] : [[1, -47], [13, -24], [16, 0]];
          pose.legB = airborne ? [[-1, -47], [-12, -33], [-16, -17]] : [[-1, -47], [-11, -24], [-15, 0]];
          pose.swoosh = mkSwoosh(14, -84, 48, -0.2, -2.1, 11);
        } else if (kind === 'down') {
          // Balayage de braises : arc large genou plié puis snap du tibia,
          // torse penché 40°, main avant qui balaie en sens inverse au ras
          // du sol.
          pose.hip = [-3 + s * 4, -29];
          pose.chest = [8 + s * 6, -45];
          pose.head = [14 + s * 6, -56];
          pose.legF = [[-1, -29], [20 + s * 20, -20], [28 + s * 38, -3]];
          pose.legB = [[-4, -29], [-15, -16], [-15, -3]];
          pose.toeF = [pose.legF[2][0] + 7, -1];
          pose.heelF = [pose.legF[2][0] - 2, -3];
          pose.armF = [[10, -43], [2 - s * 6, -30], [-10 - s * 8, -16]];
          pose.armB = [[8, -43], [18 + s * 8, -28], [28 + s * 12, -10]];
          pose.swoosh = mkSwoosh(16, -16, 46, 1.0, -0.15, 11);
        } else if (kind === 'punch') {
          // Poing de fournaise : direct explosif, fente profonde, bras
          // arrière rejeté, pic ~(88,-72).
          pose.hip = [2 + s * 5, -46];
          pose.chest = [8 + s * 7, -70];
          pose.head = [12 + s * 7, -83];
          pose.armF = [[10, -68], [20 + s * 26, -62 - s * 4], [32 + s * 42, -66 - s * 6]];
          pose.armB = [[8, -68], [-8 - s * 8, -56], [-18 - s * 10, -64]];
          pose.legF = [[3, -46], [15, -24], [20, 0]];
          pose.legB = [[1, -46], [-12, -25], [-18, -2]];
          pose.swoosh = mkSwoosh(30, -66, 46, -0.8, 0.55, 11);
        } else {
          const alt = kind === 'jab2';
          const fin = kind === 'jabfinal';
          pose.hip = [2 + s * 4, -46];
          pose.chest = [7 + s * 6, -70];
          pose.head = [11 + s * 6, -83];
          const hook = [[9, -68], [16 + s * 24, -52 - s * 10], [30 + s * 40, -62 - s * 12]];
          const guardF = [[7, -68], [12, -50], [18, -56]];
          pose.armF = fin ? [[9, -68], [18 + s * 24, -56 - s * 10], [30 + s * 40, -64 - s * 12]]
            : !alt ? hook : guardF;
          pose.armB = fin ? [[7, -68], [16 + s * 22, -44 - s * 6], [28 + s * 38, -50 - s * 7]]
            : alt ? hook : guardF;
          pose.legF = airborne ? [[3, -46], [14, -29], [11, -12]] : [[3, -46], [14, -24], [17, 0]];
          pose.legB = airborne ? [[1, -46], [-11, -31], [-16, -16]] : [[1, -46], [-10, -24], [-14, 0]];
          pose.swoosh = mkSwoosh(24, -66, 42, -1.0, 0.5, 10);
        }
      } else if (kind.includes('up')) {
        pose.bob = -Math.max(0, s) * 7 + Math.min(0, s) * 4;
        pose.hip = [s * 2, -47];
        pose.chest = [2 + s * 3, -73 - Math.max(0, s) * 3];
        pose.head = [3 + s * 3, -86 - Math.max(0, s) * 3];
        pose.armF = [[3, -71], [11 + s * 6, -72 - s * 34], [12 + s * 7, -68 - s * 68]]; // main ~-141 à pleine extension, boîte -150
        pose.armB = [[1, -71], [-10 - s * 3, -57], [-5, -44]];
        pose.legF = airborne ? [[1, -47], [13, -31], [8, -13]] : [[1, -47], [12, -24], [15, 0]];
        pose.legB = airborne ? [[-1, -47], [-12, -33], [-16, -17]] : [[-1, -47], [-10, -24], [-14, 0]];
        pose.swoosh = mkSwoosh(9, -80, 40, -0.25, -2.05, 9);
      } else if (kind.includes('down') || kind.includes('forward') ||
                 kind.includes('strong') || kind.includes('kick')) {
        // Coup de pied : chamber (genou monte, pied replié sous le
        // genou) -> snap (le tibia se déplie d'un coup, pied en
        // retard sur le genou puis fouet) -> impact hold -> rechamber
        // (le pied se replie genou encore haut) -> repose. Jamais de
        // pendule jambe droite qui balance d'avant en arrière.
        const kickLeg = (guard, chamber, ext) => {
          const mix = (a, b, kKnee, kFoot) => [
            [lerp(a[0][0], b[0][0], kKnee), lerp(a[0][1], b[0][1], kKnee)],
            [lerp(a[1][0], b[1][0], kFoot), lerp(a[1][1], b[1][1], kFoot)],
          ];
          if (charging) return chamber;
          if (anim.phase === 'startup') {
            const q = clamp(anim.progress / Math.max(0.01, anim.startFrac), 0, 1);
            if (q < 0.6) { const k = smooth01(q / 0.6); return mix(guard, chamber, k, k); }
            const snap = easeOutCubic((q - 0.6) / 0.4);
            return mix(chamber, ext(0.92), snap, Math.pow(snap, 1.6));
          }
          if (anim.phase === 'active') return ext(s);
          const q = clamp((anim.progress - anim.endFrac) /
            Math.max(0.01, 1 - anim.endFrac), 0, 1);
          if (q < 0.55) {
            // Rechamber : le pied se replie d'abord, le genou reste
            // haut plus longtemps avant de redescendre.
            return mix(ext(1.08), chamber,
              smooth01(q / 0.55 * 0.9), smooth01(q / 0.55));
          }
          const k = smooth01((q - 0.55) / 0.45);
          return mix(chamber, guard, k, k);
        };
        // Pointe tendue dans l'axe du tibia (chamber : pointe vers le
        // bas, extension : pointe en avant dans le coup).
        const pointedToe = (knee, foot) => {
          if (foot[1] > -8) { // balayage au sol : pointe à plat, jamais sous le sol
            pose.toeF = [foot[0] + 7, Math.min(0, foot[1] + 2)];
            pose.heelF = [foot[0] - 2, Math.min(0, foot[1] + 2)];
            return;
          }
          const dx = foot[0] - knee[0], dy = foot[1] - knee[1];
          const len = Math.hypot(dx, dy) || 1;
          pose.toeF = [foot[0] + dx / len * 7, foot[1] + dy / len * 7];
          pose.heelF = [foot[0] - dx / len * 2, foot[1] - dy / len * 2];
        };
        if (kind.includes('down') && airborne) {
          pose.hip = [0, -53];
          pose.chest = [2, -77];
          pose.head = [4, -90];
          pose.squashY = 1 + Math.max(0, s) * 0.10;
          const [knee, foot] = kickLeg(
            [[6, -29], [7, -2]], [[13, -42], [1, -26]],
            (e) => [[6 + e * 3, -29], [7 + e * 4, -2 + e * 16]]);
          pose.legF = [[1, -53], knee, foot];
          pose.legB = [[-1, -53], [-11, -39], [-15, -25]];
          pointedToe(knee, foot);
          pose.armF = [[3, -75], [16, -84], [24, -95]];
          pose.armB = [[1, -75], [-14, -82], [-22, -90]];
          pose.swoosh = mkSwoosh(5, -28, 36, 0.45, 1.85, 9);
        } else if (kind.includes('down')) {
          // Balayage plié bas (tête -54, sommet -65,5) : depuis l'accroupi
          // (tête -43) le corps se déplie à peine en frappant, depuis
          // debout il descend dans le coup pendant le startup (blend
          // allongé pour ce coup, voir blendDurationFor).
          pose.hip = [-3 + s * 4, -28 - Math.max(0, -s) * 2];
          pose.chest = [5 + s * 5, -43];
          pose.head = [10 + s * 5, -54];
          const [knee, foot] = kickLeg(
            [[14, -16], [15, -2]], [[12, -26], [-4, -16]],
            (e) => [[14 + e * 24, -16], [15 + e * 52, -2]]); // pied ~71, boîte avant 66
          pose.legF = [[-1, -28], knee, foot];
          // Jambe d'appui plantée, genou plié : le poids est dessus.
          pose.legB = [[-4, -28], [-15, -16], [-14, -3]];
          pointedToe(knee, foot);
          pose.armF = [[6, -41], [16 + s * 4, -30], [23 + s * 5, -18]];
          pose.armB = [[4, -41], [-9 - s * 3, -32], [-17, -24]];
          pose.swoosh = mkSwoosh(7, -16, 44, 1.0, -0.1, 10);
        } else {
          pose.hip = [-3 + s * 5, -46];
          pose.chest = [-2 + s * 4, -71];
          pose.head = [0 + s * 4, -84];
          const [knee, foot] = kickLeg(
            [[7, -43], [11, -40]], [[16, -55], [12, -35]],
            (e) => [[7 + e * 32, -43 - e * 6], [11 + e * 62, -40 - e * 9]]); // pied ~78, boîte avant 72
          pose.legF = [[-2, -46], knee, foot];
          // Jambe d'appui plantée sous le bassin, genou jamais verrouillé.
          pose.legB = [[-4, -46], [-8, -25], [-13, -3]];
          pointedToe(knee, foot);
          pose.armF = [[-1, -69], [-9 - s * 8, -55], [-16 - s * 10, -64]];
          pose.armB = [[-3, -69], [8 + s * 3, -56], [16 + s * 4, -49]];
          pose.swoosh = mkSwoosh(7, -46, 50, -0.95, 0.45, 11);
        }
      } else {
        const alt = kind.includes('2'); // 'jab' contient un b : pas d'alternance fantôme
        pose.hip = [2 + s * 3, -46];
        pose.chest = [6 + s * 5, -71];
        pose.head = [9 + s * 5, -84];
        const punch = [[7, -69], [15 + s * 26, -67], [22 + s * 52, -68]]; // poing ~78, boîte avant 72
        const guard = [[5, -69], [10, -54], [15, -59]];
        pose.armF = alt ? guard : punch;
        pose.armB = alt ? punch : guard;
        pose.legF = airborne ? [[3, -46], [14, -29], [10, -12]] : [[3, -46], [13, -24], [16, 0]];
        pose.legB = airborne ? [[1, -46], [-10, -31], [-15, -16]] : [[1, -46], [-9, -24], [-13, 0]];
        pose.swoosh = mkSwoosh(13, -68, 36, -0.85, 0.65, 8);
      }
      if (charging) {
        // Orbe au membre qui frappera : poing (jab/haut), pied
        // (avant/bas au sol). Tremblement croissant vers la pleine charge.
        const end = kind === 'coude' || kind === 'retourdarc'
          || kind === 'capedegivre' ? pose.armB[2]
          : kind === 'frappedarc' || kind === 'balayageconducteur'
            || kind === 'plongeonelectrique' ? pose.legF[2]
          : kind === 'heelback' ? pose.legB[2]
          : (kind === 'knee' || kind === 'meteor') ? pose.legF[2]
          : kind.includes('up') || kind === 'crescent'
            || (!kind.includes('down') && !kind.includes('forward'))
            ? pose.armF[2] : pose.legF[2];
        const tremble = anim.charge > 0.85 ? (anim.charge - 0.85) / 0.15 : 0;
        pose.orb = {
          x: end[0] + 5 + Math.sin(time * 47) * 2.2 * tremble,
          y: end[1] + Math.cos(time * 53) * 2.2 * tremble,
          r: 4 + 15 * easeOutCubic(anim.charge),
          charge: anim.charge,
          variant: anim.chargeState === 'variant',
          full: anim.chargeState === 'full' || tremble > 0.6,
        };
        pose.squashY *= 1 - anim.charge * 0.05;
        pose.squashX *= 1 + anim.charge * 0.04;
      }
      // Wind-up : torse tordu en arrière contre le bassin (épaules
      // reculées, bassin avancé), la torsion se relâche dans la
      // frappe — la ligne d'action se courbe puis se tend.
      const wind = clamp(-s / 0.52, 0, 1);
      if (wind > 0) {
        pose.chest[0] -= wind * 3.5;
        pose.head[0] -= wind * 2;
        pose.hip[0] += wind * 1.5;
        pose.lean -= wind * 0.03;
      }
      applyLanding();
      break;
    }
    case 'special': {
      const charge = anim.charge;
      const released = anim.phase !== 'startup';
      const thrust = released ? strikeCurve(anim)
        : (motionProfileOf(f.element)?.windDepth ?? -0.45) * easeInCubic(charge);
      pose.aura = 0.5 + 0.5 * charge;
      pose.lean = thrust * 0.13;
      pose.squashY = 1 - charge * 0.07 + Math.max(0, thrust) * 0.04;
      pose.squashX = 1 + charge * 0.05;
      let hand;
      if (anim.kind === 'rocher') {
        // Rocher lancé : deux mains qui arrachent le bloc au sol puis
        // le projettent en cloche, corps qui se déplie.
        pose.hip = [-2 + thrust * 3, -42];
        pose.chest = [5 + thrust * 6, -66];
        pose.head = [9 + thrust * 6, -79];
        hand = [26 + thrust * 10, -84 - thrust * 8];
        pose.armF = [[7, -64], [18 + thrust * 5, -74], hand];
        pose.armB = [[5, -64], [16 + thrust * 5, -58], [24 + thrust * 10, -66]];
        pose.legF = [[0, -42], [15, -22], [19, 0]];
        pose.legB = [[-3, -42], [-14, -23], [-20, 0]];
      } else if (anim.kind === 'fortification') {
        // Fortification : enraciné, appuis très larges, poings au sol
        // des deux côtés, torse ramassé sous la pierre compactée ;
        // à la relâche, le corps se redresse dans l'onde de choc.
        const up2 = Math.max(0, thrust);
        pose.squashX = 1.1;
        pose.squashY = 0.92 + up2 * 0.1;
        pose.hip = [0, -36 - up2 * 8];
        pose.chest = [3, -58 - up2 * 12];
        pose.head = [5, -70 - up2 * 13];
        hand = [26 + up2 * 8, -4 - up2 * 30];
        pose.armF = [[6, -56 - up2 * 10], [18, -34 - up2 * 16], hand];
        pose.armB = [[4, -56 - up2 * 10], [-12, -34 - up2 * 16], [-24 - up2 * 8, -4 - up2 * 30]];
        pose.legF = [[1, -36 - up2 * 8], [19, -19], [22, 0]];
        pose.legB = [[-1, -36 - up2 * 8], [-17, -19], [-22, 0]];
        if (released && swooshAlpha(anim) > 0.02) {
          pose.swoosh = { x: 0, y: -16, r: 52, a0: 0.1, a1: Math.PI - 0.1, alpha: swooshAlpha(anim), width: 12 };
        }
      } else if (anim.kind === 'rouleau') {
        // Rouleau de granit : corps en boule compacte qui roule,
        // membres repliés, rotation continue pendant l'actif.
        pose.roll = released ? (time * 9) % TAU : -0.4 * charge;
        pose.squashX = 1.06;
        pose.squashY = 0.94;
        pose.hip = [0, -40];
        pose.chest = [8, -58];
        pose.head = [16, -64];
        hand = [24, -44];
        pose.armF = [[9, -56], [20, -48], hand];
        pose.armB = [[7, -56], [2, -42], [-8, -34]];
        pose.legF = [[1, -40], [14, -28], [8, -14]];
        pose.legB = [[-1, -40], [-10, -30], [-18, -20]];
        if (released && swooshAlpha(anim) > 0.02) {
          pose.swoosh = { x: 2, y: -42, r: 46, a0: -0.6, a1: 2.4, alpha: swooshAlpha(anim), width: 11 };
        }
      } else if (anim.kind === 'catapulte') {
        // Catapulte tectonique : accroupi sur la plaque pendant le
        // startup, puis corps étiré en diagonale, jambes tendues vers
        // la plaque qui reste derrière.
        const ext = Math.max(0, thrust);
        pose.roll = -0.32 * ext;
        pose.squashY = 0.9 + ext * 0.24;
        pose.hip = [ext * 4, -38 - ext * 12];
        pose.chest = [4 + ext * 6, -60 - ext * 15];
        pose.head = [7 + ext * 7, -72 - ext * 16];
        hand = [20 + ext * 10, -84 - ext * 22];
        pose.armF = [[6, -58 - ext * 13], [16 + ext * 6, -76 - ext * 16], hand];
        pose.armB = [[4, -58 - ext * 13], [-8, -72 - ext * 14], [-16, -60 - ext * 20]];
        pose.legF = [[1, -38 - ext * 12], [12, -20 - ext * 6], [16, -4 - ext * 2]];
        pose.legB = [[-1, -38 - ext * 12], [-10, -20 - ext * 6], [-16, -5 - ext * 2]];
      } else if (anim.kind === 'piegefaille') {
        // Piège de faille : accroupi bas, main qui trace la fissure
        // discrète au sol devant, regard vers la fissure.
        pose.hip = [-3, -33];
        pose.chest = [6 + thrust * 4, -52];
        pose.head = [12 + thrust * 4, -63];
        hand = [34 + thrust * 6, -5];
        pose.armF = [[8, -50], [24 + thrust * 3, -28], hand];
        pose.armB = [[6, -50], [0, -36], [-8, -44]];
        pose.legF = [[-1, -33], [16, -18], [16, -2]];
        pose.legB = [[-4, -33], [-15, -18], [-19, -3]];
      } else if (anim.kind === 'goutte') {
        // Goutte lourde : deux mains qui portent la sphère puis la
        // lancent en cloche.
        pose.hip = [1 + thrust * 3, -46];
        pose.chest = [6 + thrust * 5, -71];
        pose.head = [9 + thrust * 5, -84];
        hand = [24 + thrust * 10, -72 - thrust * 6];
        pose.armF = [[7, -69], [16 + thrust * 5, -62], hand];
        pose.armB = [[5, -69], [14 + thrust * 5, -78], [22 + thrust * 10, -80]];
        pose.legF = [[2, -46], [13, -24], [16, 0]];
        pose.legB = [[0, -46], [-11, -24], [-16, 0]];
      } else if (anim.kind === 'trombe') {
        // Trombe spiralée : bras en spirale autour d'un axe, torse vrillé.
        const spin = Math.sin(time * 10) * 8;
        pose.hip = [0, -46];
        pose.chest = [3, -72];
        pose.head = [5, -85];
        hand = [26 + spin, -78];
        pose.armF = [[6, -70], [20 + spin, -92], hand];
        pose.armB = [[4, -70], [-14 - spin, -54], [-24 - spin, -70]];
        pose.legF = [[1, -46], [13, -24], [16, 0]];
        pose.legB = [[-1, -46], [-11, -24], [-16, 0]];
      } else if (anim.kind === 'surf') {
        // Surf : debout de profil sur la vague, genoux souples, bras en
        // balancier, buste penché dans la glisse.
        pose.roll = 0.14 * Math.max(0, thrust);
        pose.bob = Math.sin(time * 9) * 2.4;
        pose.hip = [thrust * 3, -44];
        pose.chest = [7 + thrust * 5, -68];
        pose.head = [12 + thrust * 5, -81];
        hand = [30 + thrust * 6, -58];
        pose.armF = [[9, -66], [20 + thrust * 4, -54], hand];
        pose.armB = [[7, -66], [-8, -78], [-22, -72]];
        pose.legF = [[1, -44], [16, -26], [20, -6]];
        pose.legB = [[-2, -44], [-8, -27], [-18, -8]];
        if (released && swooshAlpha(anim) > 0.02) {
          pose.swoosh = { x: 4, y: -10, r: 44, a0: 0.15, a1: 1.5, alpha: swooshAlpha(anim), width: 10 };
        }
      } else if (anim.kind === 'lasso') {
        // Lasso de courant : bras avant levé en diagonale qui lance le
        // fouet, corps étiré vers l'ancre.
        pose.squashY = 1.08;
        pose.hip = [0, -49];
        pose.chest = [4, -75];
        pose.head = [7, -88];
        hand = [30, -104];
        pose.armF = [[6, -73], [20, -92], hand];
        pose.armB = [[4, -73], [-10, -84], [-18, -72]];
        pose.legF = [[1, -49], [12, -31], [9, -13]];
        pose.legB = [[-1, -49], [-12, -33], [-17, -17]];
      } else if (anim.kind === 'marelle') {
        // Marelle liquide : accroupi, paumes plaquées au sol qui
        // étalent la flaque.
        pose.hip = [-2, -34];
        pose.chest = [7 + thrust * 4, -54];
        pose.head = [12 + thrust * 4, -66];
        hand = [32 + thrust * 6, -6];
        pose.armF = [[9, -52], [24 + thrust * 3, -28], hand];
        pose.armB = [[7, -52], [16 + thrust * 3, -30], [26 + thrust * 5, -8]];
        pose.legF = [[0, -34], [17, -19], [15, 0]];
        pose.legB = [[-3, -34], [-13, -18], [-19, 0]];
      } else if (anim.kind === 'souffle') {
        // Souffle du dragon : appuis braqués, tête reculée, deux bras
        // tendus devant qui portent le cône.
        pose.hip = [-3, -45];
        pose.chest = [2 + thrust * 3, -70];
        pose.head = [-1 + thrust * 2, -84];
        hand = [30 + thrust * 6, -64];
        pose.armF = [[5, -68], [18 + thrust * 3, -60], hand];
        pose.armB = [[3, -68], [16 + thrust * 3, -74], [28 + thrust * 6, -72]];
        pose.legF = [[0, -45], [15, -23], [19, 0]];
        pose.legB = [[-4, -45], [-15, -24], [-21, 0]];
      } else if (anim.kind === 'belier') {
        // Bélier pyrotechnique : corps en flèche horizontale, tête en
        // avant, bras rejetés en arrière par la propulsion.
        pose.roll = 0.5 * Math.max(0, thrust);
        pose.hip = [thrust * 4, -47];
        pose.chest = [10 + thrust * 8, -66];
        pose.head = [19 + thrust * 9, -72];
        hand = [-22 - thrust * 8, -58];
        pose.armF = [[11, -64], [-4 - thrust * 6, -54], hand];
        pose.armB = [[9, -64], [-6 - thrust * 6, -72], [-20 - thrust * 8, -76]];
        pose.legF = [[1, -47], [-10, -32], [-24, -20]];
        pose.legB = [[-1, -47], [-14, -38], [-28, -30]];
      } else if (anim.kind === 'reacteur') {
        // Réacteur inversé : corps étiré vertical, jambes tendues vers
        // le bas (le souffle part sous les pieds), bras relevés.
        pose.squashY = 1.12;
        pose.hip = [0, -50];
        pose.chest = [2, -76];
        pose.head = [4, -90];
        hand = [16, -108];
        pose.armF = [[4, -74], [14, -92], hand];
        pose.armB = [[2, -74], [-12, -90], [-18, -104]];
        pose.legF = [[1, -50], [6, -28], [7, -4]];
        pose.legB = [[-1, -50], [-6, -28], [-7, -5]];
      } else if (anim.kind === 'meche') {
        // Mèche incendiaire : accroupi, main avant posée au sol devant.
        pose.hip = [-2, -34];
        pose.chest = [7 + thrust * 4, -54];
        pose.head = [12 + thrust * 4, -66];
        hand = [30 + thrust * 5, -8];
        pose.armF = [[9, -52], [22 + thrust * 3, -32], hand];
        pose.armB = [[7, -52], [2, -38], [-6, -46]];
        pose.legF = [[0, -34], [17, -19], [15, 0]];
        pose.legB = [[-3, -34], [-13, -18], [-19, 0]];
      } else if (anim.kind === 'bullepression') {
        // Bulle de pression : deux paumes qui gonflent la sphère
        // devant, corps en retrait léger.
        pose.hip = [-2 + thrust * 2, -45];
        pose.chest = [4 + thrust * 4, -69];
        pose.head = [7 + thrust * 4, -82];
        hand = [30 + thrust * 8, -64];
        pose.armF = [[6, -67], [20 + thrust * 5, -56], hand];
        pose.armB = [[4, -67], [18 + thrust * 5, -76], [28 + thrust * 8, -72]];
        pose.legF = [[1, -45], [13, -23], [16, 0]];
        pose.legB = [[-2, -45], [-12, -23], [-17, 0]];
      } else if (anim.kind === 'cycloneaspirant') {
        // Cyclone aspirant : bras en spirale large autour de l'axe,
        // torse vrillé, appuis ancrés pendant l'aspiration.
        const spin = Math.sin(time * 11) * 10;
        pose.squashX = 1.04;
        pose.hip = [0, -44];
        pose.chest = [3, -70];
        pose.head = [5, -83];
        hand = [30 + spin, -84];
        pose.armF = [[6, -68], [24 + spin, -98], hand];
        pose.armB = [[4, -68], [-18 - spin, -48], [-28 - spin, -66]];
        pose.legF = [[1, -44], [15, -22], [19, 0]];
        pose.legB = [[-1, -44], [-14, -22], [-20, 0]];
        if (released && swooshAlpha(anim) > 0.02) {
          pose.swoosh = { x: 6, y: -62, r: 56, a0: -2.6, a1: 0.6, alpha: swooshAlpha(anim), width: 11 };
        }
      } else if (anim.kind === 'courantporteur') {
        // Courant porteur : corps en glissade horizontale, bras en
        // ailes, jambes traînantes dans le courant.
        pose.roll = 0.38 * Math.max(0, thrust);
        pose.bob = Math.sin(time * 10) * 2;
        pose.hip = [thrust * 4, -46];
        pose.chest = [9 + thrust * 7, -66];
        pose.head = [17 + thrust * 8, -73];
        hand = [34 + thrust * 8, -54];
        pose.armF = [[10, -64], [24 + thrust * 6, -52], hand];
        pose.armB = [[8, -64], [-8, -78], [-24, -72]];
        pose.legF = [[1, -46], [-8, -30], [-22, -18]];
        pose.legB = [[-1, -46], [-13, -36], [-27, -28]];
        if (released && swooshAlpha(anim) > 0.02) {
          pose.swoosh = { x: -6, y: -44, r: 50, a0: 2.6, a1: 4.2, alpha: swooshAlpha(anim), width: 10 };
        }
      } else if (anim.kind === 'sphererebondissante') {
        // Sphère rebondissante : accroupi sur la bulle puis corps
        // étiré en diagonale, jambes tendues vers la bulle éclatée.
        const ext = Math.max(0, thrust);
        pose.roll = -0.3 * ext;
        pose.squashY = 0.88 + ext * 0.26;
        pose.hip = [ext * 4, -36 - ext * 14];
        pose.chest = [4 + ext * 6, -58 - ext * 16];
        pose.head = [7 + ext * 7, -70 - ext * 17];
        hand = [18 + ext * 12, -82 - ext * 24];
        pose.armF = [[6, -56 - ext * 14], [15 + ext * 7, -74 - ext * 18], hand];
        pose.armB = [[4, -56 - ext * 14], [-9, -70 - ext * 14], [-17, -58 - ext * 22]];
        pose.legF = [[1, -36 - ext * 14], [11, -18 - ext * 7], [14, -3 - ext * 3]];
        pose.legB = [[-1, -36 - ext * 14], [-10, -18 - ext * 7], [-15, -4 - ext * 3]];
      } else if (anim.kind === 'deviationcirculaire') {
        // Déviation circulaire : bras en moulinet circulaire devant,
        // posture de parade brève, appuis légers sur pointes.
        const circ = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 2);
        pose.hip = [0, -46];
        pose.chest = [4, -71];
        pose.head = [7, -84];
        hand = [30 + circ * 8, -66 - Math.cos(clamp(anim.progress, 0, 1) * Math.PI * 2) * 16];
        pose.armF = [[6, -69], [22 + circ * 6, -84], hand];
        pose.armB = [[4, -69], [16 - circ * 6, -52], [26 - circ * 8, -58]];
        pose.legF = [[1, -46], [13, -23], [15, -3]];
        pose.legB = [[-1, -46], [-12, -23], [-16, -3]];
        if (released && swooshAlpha(anim) > 0.02) {
          pose.swoosh = { x: 14, y: -64, r: 46, a0: -2.4, a1: 1.2, alpha: swooshAlpha(anim), width: 10 };
        }
      } else if (anim.kind === 'eclatgrele') {
        // Éclat de grêle : main avant qui lance le cristal en cloche,
        // corps en retrait, regard vers la trajectoire rebondissante.
        pose.hip = [-2 + thrust * 3, -46];
        pose.chest = [5 + thrust * 5, -71];
        pose.head = [9 + thrust * 5, -84];
        hand = [28 + thrust * 12, -80 - thrust * 10];
        pose.armF = [[7, -69], [18 + thrust * 6, -84], hand];
        pose.armB = [[5, -69], [-6, -56], [-15, -64]];
        pose.legF = [[2, -46], [13, -24], [16, 0]];
        pose.legB = [[0, -46], [-11, -24], [-17, -2]];
        pose.crystals = [{ x: hand[0], y: hand[1], angle: -24, len: 24, wid: 8 }];
      } else if (anim.kind === 'prisoncristalline') {
        // Prison cristalline : deux mains qui portent le gros
        // cristal-cage, appuis braqués sous son poids ; l'orbe de
        // charge dit si la prison est prête (variante).
        pose.squashX = 1.05;
        pose.hip = [-3 + thrust * 2, -44];
        pose.chest = [4 + thrust * 4, -69];
        pose.head = [8 + thrust * 4, -82];
        hand = [30 + thrust * 10, -66];
        pose.armF = [[6, -67], [20 + thrust * 5, -56], hand];
        pose.armB = [[4, -67], [18 + thrust * 5, -78], [28 + thrust * 10, -76]];
        pose.legF = [[1, -44], [15, -23], [19, 0]];
        pose.legB = [[-2, -44], [-13, -23], [-20, -2]];
        pose.crystals = [{ x: hand[0] + 4, y: -71, angle: -6, len: 30, wid: 13 },
          { x: hand[0] + 2, y: -84, angle: -52, len: 20, wid: 8 },
          { x: hand[0] + 2, y: -58, angle: 40, len: 20, wid: 8 }];
      } else if (anim.kind === 'patinbanquise') {
        // Patin de banquise : glissade basse de profil, jambe avant
        // tendue lame au sol, jambe arrière en poussée, bras en
        // balancier de patineur, glace sous les pieds.
        pose.roll = 0.16 * Math.max(0, thrust);
        pose.hip = [thrust * 3, -40];
        pose.chest = [8 + thrust * 6, -64];
        pose.head = [14 + thrust * 6, -77];
        hand = [34 + thrust * 8, -52];
        pose.armF = [[10, -62], [24 + thrust * 5, -52], hand];
        pose.armB = [[8, -62], [-10, -74], [-26, -68]];
        pose.legF = [[1, -40], [18, -22], [26, -4]];
        pose.legB = [[-2, -40], [-14, -24], [-26, -10]];
        pose.toeF = [34, -3];
        pose.heelF = [22, -5];
        if (released && swooshAlpha(anim) > 0.02) {
          pose.swoosh = { x: -8, y: -12, r: 52, a0: 2.7, a1: 4.0, alpha: swooshAlpha(anim), width: 9 };
        }
      } else if (anim.kind === 'rebondcristal') {
        // Rebond de cristal : talon qui brise le disque sous les
        // pieds, corps étiré en diagonale, jambe de frappe tendue
        // vers le disque qui reste derrière.
        const ext = Math.max(0, thrust);
        pose.roll = -0.3 * ext;
        pose.squashY = 0.88 + ext * 0.26;
        pose.hip = [ext * 4, -37 - ext * 13];
        pose.chest = [4 + ext * 6, -59 - ext * 15];
        pose.head = [7 + ext * 7, -71 - ext * 16];
        hand = [18 + ext * 12, -82 - ext * 22];
        pose.armF = [[6, -57 - ext * 13], [15 + ext * 7, -75 - ext * 17], hand];
        pose.armB = [[4, -57 - ext * 13], [-9, -71 - ext * 13], [-17, -59 - ext * 20]];
        pose.legF = [[1, -37 - ext * 13], [8, -18 - ext * 6], [10, -3 - ext * 2]];
        pose.legB = [[-1, -37 - ext * 13], [-11, -19 - ext * 6], [-17, -6 - ext * 3]];
        pose.crystals = [{ x: -14, y: -6, angle: 150, len: 20, wid: 7 },
          { x: 16, y: -4, angle: 30, len: 18, wid: 7 }];
      } else if (anim.kind === 'plaquegelee') {
        // Plaque gelée : accroupi, deux paumes plaquées au sol qui
        // étalent la plaque rectangulaire, cristaux affleurants.
        pose.hip = [-2, -34];
        pose.chest = [7 + thrust * 4, -54];
        pose.head = [12 + thrust * 4, -66];
        hand = [34 + thrust * 6, -6];
        pose.armF = [[9, -52], [24 + thrust * 3, -28], hand];
        pose.armB = [[7, -52], [14 + thrust * 3, -30], [24 + thrust * 5, -8]];
        pose.legF = [[0, -34], [17, -19], [15, 0]];
        pose.legB = [[-3, -34], [-13, -18], [-19, 0]];
        pose.crystals = [6, 30, 54].map((ox) => ({
          x: ox, y: -2, angle: -80, len: 15, wid: 6 }));
      } else if (anim.kind === 'etincelletraqueuse') {
        // Étincelle traqueuse : paume avant ouverte vers le haut qui
        // porte la sphère, corps en retrait, prêt à la laisser partir.
        pose.hip = [-2 + thrust * 2, -45];
        pose.chest = [4 + thrust * 4, -69];
        pose.head = [8 + thrust * 4, -82];
        hand = [30 + thrust * 8, -72];
        pose.armF = [[6, -67], [20 + thrust * 5, -62], hand];
        pose.armB = [[4, -67], [-8, -56], [-16, -64]];
        pose.legF = [[1, -45], [13, -23], [16, 0]];
        pose.legB = [[-2, -45], [-12, -23], [-17, 0]];
      } else if (anim.kind === 'surcharge') {
        // Surcharge : appuis braqués, deux mains en griffes tendues
        // vers la cible de l'arc, torse ramassé sous la tension ;
        // l'orbe de charge grossit entre les mains (télégraphe).
        pose.squashX = 1.06;
        pose.hip = [-3, -42];
        pose.chest = [4 + thrust * 5, -66];
        pose.head = [8 + thrust * 5, -79];
        hand = [34 + thrust * 8, -66];
        pose.armF = [[6, -64], [22 + thrust * 5, -58], hand];
        pose.armB = [[4, -64], [20 + thrust * 5, -76], [32 + thrust * 8, -74]];
        pose.legF = [[0, -42], [16, -21], [20, 0]];
        pose.legB = [[-3, -42], [-15, -22], [-21, 0]];
        if (released && swooshAlpha(anim) > 0.02) {
          pose.swoosh = { x: 30, y: -68, r: 46, a0: -0.7, a1: 0.7, alpha: swooshAlpha(anim), width: 9 };
        }
      } else if (anim.kind === 'doubleimpulsion') {
        // Double impulsion : flèche horizontale tendue, un bras en
        // pointe devant, jambes traînantes ; la fenêtre de choix se
        // lit au corps suspendu entre les deux impulsions.
        pose.roll = 0.46 * Math.max(0, thrust);
        pose.hip = [thrust * 4, -47];
        pose.chest = [11 + thrust * 8, -66];
        pose.head = [20 + thrust * 8, -72];
        hand = [38 + thrust * 10, -64];
        pose.armF = [[12, -64], [26 + thrust * 7, -64], hand];
        pose.armB = [[10, -64], [-4 - thrust * 6, -54], [-18 - thrust * 8, -60]];
        pose.legF = [[1, -47], [-10, -32], [-24, -20]];
        pose.legB = [[-1, -47], [-14, -38], [-28, -30]];
        if (released && swooshAlpha(anim) > 0.02) {
          pose.swoosh = { x: -8, y: -48, r: 50, a0: 2.7, a1: 4.1, alpha: swooshAlpha(anim), width: 9 };
        }
      } else if (anim.kind === 'arcretour') {
        // Arc de retour : corps replié, bras croisés, genoux tuckés
        // pendant la disparition ; réapparition dans la même pose
        // ramassée, vulnérable le temps de se déplier.
        pose.squashY = 0.9;
        pose.squashX = 0.94;
        pose.hip = [0, -42];
        pose.chest = [3, -64];
        pose.head = [6, -76];
        hand = [16, -58];
        pose.armF = [[5, -62], [16, -54], hand];
        pose.armB = [[3, -62], [12, -70], [20, -64]];
        pose.legF = [[1, -42], [14, -30], [8, -14]];
        pose.legB = [[-1, -42], [-8, -28], [-14, -12]];
      } else if (anim.kind === 'paratonnerre') {
        // Paratonnerre : accroupi, main avant qui plante la balise
        // au sol devant, regard vers la pointe, bras arrière en
        // contrepoids prêt à repartir.
        pose.hip = [-3, -33];
        pose.chest = [6 + thrust * 4, -52];
        pose.head = [12 + thrust * 4, -63];
        hand = [36 + thrust * 5, -10];
        pose.armF = [[8, -50], [24 + thrust * 3, -30], hand];
        pose.armB = [[6, -50], [-6, -40], [-16, -48]];
        pose.legF = [[-1, -33], [16, -18], [16, -2]];
        pose.legB = [[-4, -33], [-15, -18], [-19, -3]];
      } else if (anim.kind.includes('up')) {
        pose.hip = [0, -48];
        pose.chest = [2, -75];
        pose.head = [4, -88];
        hand = [8, -102 - charge * 4];
        pose.armF = [[3, -73], [10, -90], hand];
        pose.armB = [[1, -73], [-6, -90], [3, -100]];
        pose.legF = [[1, -48], [12, -31], [8, -13]];
        pose.legB = [[-1, -48], [-12, -33], [-16, -17]];
      } else if (anim.kind.includes('down')) {
        pose.hip = [0, -39 - charge * 3];
        pose.chest = [4 + thrust * 4, -62];
        pose.head = [7 + thrust * 4, -74];
        hand = [17 + thrust * 5, -24];
        pose.armF = [[5, -60], [15, -42], hand];
        pose.armB = [[3, -60], [6, -40], [12, -25]];
        pose.legF = [[1, -39], [14, -20], [17, 0]];
        pose.legB = [[-1, -39], [-13, -20], [-17, 0]];
      } else {
        pose.hip = [1 + thrust * 3, -46];
        pose.chest = [6 + thrust * 5, -71];
        pose.head = [9 + thrust * 5, -84];
        hand = [25 + thrust * 8, -66];
        pose.armF = [[7, -69], [16 + thrust * 4, -59], hand];
        pose.armB = [[5, -69], [13 + thrust * 4, -75], [23 + thrust * 8, -71]];
        pose.legF = [[2, -46], [13, -24], [16, 0]];
        pose.legB = [[0, -46], [-11, -24], [-16, 0]];
        if (released && swooshAlpha(anim) > 0.02) {
          pose.swoosh = { x: 16, y: -67, r: 34, a0: -0.8, a1: 0.6, alpha: swooshAlpha(anim), width: 8 };
        }
      }
      // Orbe : grossit avec la charge, tremble à l'approche de la pleine
      // charge, part au tir. Variante neutre prête : orbe plus grosse,
      // anneaux et pointes doublés au dessin (voir pose.orb.variant).
      const variant = anim.chargeState === 'variant';
      const tremble = !released && charge > 0.85 ? (charge - 0.85) / 0.15 : 0;
      const orbR = released
        ? Math.max(2.5, 15 * (1 - clamp((anim.progress - anim.startFrac) / Math.max(0.01, anim.endFrac - anim.startFrac), 0, 1)))
        : (4 + 13 * easeOutCubic(charge)) * (variant ? 1.3 : 1);
      pose.orb = {
        x: hand[0] + 6 + Math.sin(time * 47) * 2.2 * tremble,
        y: hand[1] + Math.cos(time * 53) * 2.2 * tremble,
        r: orbR,
        charge,
        variant,
        full: anim.chargeState === 'full' || tremble > 0.6,
      };
      applyLanding();
      break;
    }
    case 'grab': {
      // Attrapage différencié par élément (vague 3), propriétés inchangées :
      // même fenêtre active, mains à ~90 % de l'extension dès l'ouverture
      // (boîte +4..+60). Feu main incandescente (un bras), eau lasso
      // (boucle au-dessus), terre main roc (deux bras bas lourds), air
      // aspiration (bras écartés en X), foudre arc saisissant (pointe
      // rectiligne), glace main givre (deux bras rigides parallèles).
      const p = anim.progress;
      const reach = strikeCurve(anim) * 0.95;
      const settle = p > anim.endFrac ? 1 - clamp((p - anim.endFrac) / Math.max(0.01, 1 - anim.endFrac), 0, 1) * 0.16 : 1;
      const r = reach * settle;
      pose.fx = 'grab';
      pose.aura = 0.22 + Math.max(0, r) * 0.28;
      switch (f.element) {
        case 'feu':
          pose.roll = 0.15 * Math.max(0, r);
          pose.lean = 0.06 + r * 0.18;
          pose.hip = [r * 4, -44];
          pose.chest = [7 + r * 7, -68];
          pose.head = [12 + r * 7, -81];
          pose.armF = [[9 + r * 6, -66], [20 + r * 16, -60], [30 + r * 32, -64]];
          pose.armB = [[7 + r * 6, -66], [4, -50], [10, -44]];
          pose.legF = [[3, -44], [15 + Math.max(0, r) * 4, -23], [20 + Math.max(0, r) * 5, 0]];
          pose.legB = [[1, -44], [-12, -24], [-19, -2]];
          break;
        case 'eau': {
          const loop = Math.sin(clamp(p, 0, 1) * Math.PI) * 10;
          pose.lean = 0.02 + r * 0.12;
          pose.hip = [r * 3, -44];
          pose.chest = [5 + r * 6, -69];
          pose.head = [8 + r * 6, -82];
          pose.armF = [[7 + r * 5, -67], [16 + r * 14, -88 - loop * 0.4], [26 + r * 34, -70 - loop * 0.3]];
          pose.armB = [[5 + r * 5, -67], [10 + r * 10, -50], [18 + r * 22, -46]];
          pose.legF = [[2, -44], [14, -23], [18, 0]];
          pose.legB = [[0, -44], [-12, -23], [-17, 0]];
          break;
        }
        case 'terre':
          pose.squashX = 1.08;
          pose.lean = 0.04 + r * 0.12;
          pose.hip = [r * 3, -40];
          pose.chest = [6 + r * 6, -63];
          pose.head = [9 + r * 5, -75];
          pose.armF = [[8 + r * 6, -61], [18 + r * 16, -52], [24 + r * 36, -50]];
          pose.armB = [[6 + r * 6, -61], [15 + r * 15, -66], [22 + r * 34, -62]];
          pose.legF = [[2, -40], [17, -20], [21, 0]];
          pose.legB = [[-1, -40], [-15, -20], [-21, 0]];
          break;
        case 'air':
          pose.bob = -4 * Math.max(0, r);
          pose.lean = -0.02 + r * 0.08;
          pose.hip = [-4 + r * 3, -48];
          pose.chest = [2 + r * 5, -72];
          pose.head = [5 + r * 5, -85];
          pose.armF = [[4 + r * 5, -70], [18 + r * 12, -90], [28 + r * 32, -76]];
          pose.armB = [[2 + r * 5, -70], [14 + r * 12, -52], [24 + r * 30, -58]];
          pose.legF = [[0, -48], [15, -27], [18, -4]];
          pose.legB = [[-2, -48], [-12, -28], [-16, -8]];
          break;
        case 'foudre':
          pose.lean = 0.08 + r * 0.16;
          pose.hip = [r * 4, -45];
          pose.chest = [8 + r * 7, -69];
          pose.head = [13 + r * 7, -82];
          pose.armF = [[10 + r * 6, -67], [24 + r * 16, -67], [34 + r * 28, -67]];
          pose.armB = [[8 + r * 6, -67], [-4 - r * 6, -56], [-15 - r * 8, -64]];
          pose.legF = [[3, -45], [15 + Math.max(0, r) * 4, -23], [20 + Math.max(0, r) * 5, 0]];
          pose.legB = [[1, -45], [-13, -24], [-20, -4]];
          break;
        case 'glace':
          pose.lean = 0.01 + r * 0.07;
          pose.hip = [r * 2, -46];
          pose.chest = [4 + r * 5, -71];
          pose.head = [6 + r * 5, -84];
          pose.armF = [[6 + r * 5, -69], [18 + r * 16, -67], [26 + r * 34, -66]];
          pose.armB = [[4 + r * 5, -69], [16 + r * 16, -74], [24 + r * 34, -74]];
          pose.legF = [[2, -46], [12, -24], [14, 0]];
          pose.legB = [[0, -46], [-10, -24], [-12, 0]];
          break;
        default:
          pose.lean = 0.05 + r * 0.17;
          pose.hip = [r * 3, -45];
          pose.chest = [5 + r * 7, -70];
          pose.head = [8 + r * 7, -83];
          pose.armF = [[6 + r * 6, -68], [18 + r * 18, -66], [27 + r * 34, -65]];
          pose.armB = [[4 + r * 6, -68], [15 + r * 17, -73], [24 + r * 33, -72]];
          pose.legF = [[2, -45], [13 + Math.max(0, r) * 4, -23], [17 + Math.max(0, r) * 5, 0]];
          pose.legB = [[0, -45], [-12, -23], [-18, 0]];
          break;
      }
      pose.squashY = 1 - Math.max(0, -r) * 0.08;
      pose.squashX *= 1 + Math.max(0, -r) * 0.05;
      applyLanding();
      break;
    }
    case 'grabbed': {
      // Saisi : buste tiré en arrière, bras qui cherchent une prise et
      // jambes qui battent alternativement. Le temps global évite que
      // l'animation se fige si stateTime n'est pas alimenté par le moteur.
      const kick = Math.sin(time * 19 + seed * 3);
      const struggle = Math.sin(time * 13.5 + seed);
      pose.bob = -3 + Math.abs(kick) * 1.8;
      pose.lean = -0.14 + struggle * 0.035;
      pose.squashY = 1.035;
      pose.squashX = 0.97;
      pose.hip = [-2, -49];
      pose.chest = [-6 + struggle * 1.5, -74];
      pose.head = [-10 + struggle * 2, -87];
      pose.armF = [[-5, -72], [8, -86 + struggle * 5], [19, -78 + struggle * 8]];
      pose.armB = [[-7, -72], [-20, -84 - struggle * 5], [-28, -69 - struggle * 7]];
      pose.legF = [[-1, -49], [12 + kick * 5, -34 - Math.max(0, kick) * 7], [18 + kick * 8, -15 - Math.max(0, kick) * 9]];
      pose.legB = [[-3, -49], [-13 - kick * 5, -35 - Math.max(0, -kick) * 7], [-19 - kick * 8, -16 - Math.max(0, -kick) * 9]];
      pose.aura = 0.18;
      break;
    }
    case 'throw': {
      // Projection : armement du haut du corps, poussée explosive des deux
      // bras, puis follow-through. Le swoosh suit la trajectoire des mains.
      const s = strikeCurve(anim);
      const thrust = Math.max(0, s);
      pose.lean = s * 0.24;
      pose.squashY = 1 - Math.max(0, -s) * 0.09 + thrust * 0.025;
      pose.squashX = 1 + Math.max(0, -s) * 0.06;
      pose.hip = [s * 4, -46];
      pose.chest = [4 + s * 9, -71 - thrust * 2];
      pose.head = [7 + s * 9, -84 - thrust * 2];
      pose.armF = [[5 + s * 8, -69], [16 + s * 16, -67 - thrust * 5], [24 + s * 27, -64 - thrust * 8]];
      pose.armB = [[3 + s * 8, -69], [12 + s * 15, -75 - thrust * 4], [20 + s * 26, -73 - thrust * 7]];
      pose.legF = [[2, -46], [13 + thrust * 5, -23], [17 + thrust * 7, 0]];
      pose.legB = [[0, -46], [-12, -23], [-18 - Math.max(0, -s) * 3, 0]];
      pose.aura = 0.35 + thrust * 0.4;
      if (swooshAlpha(anim) > 0.02) {
        pose.swoosh = {
          x: 18, y: -67, r: 48, a0: -1.15, a1: 0.55,
          alpha: swooshAlpha(anim), width: 10,
        };
      }
      applyLanding();
      break;
    }
    case 'hurt': {
      // Pose orientée par la vélocité d'éjection : le corps suit la trajectoire.
      const speed = Math.hypot(vx, vy);
      const flailAmp = clamp(speed / 130, 2, 11);
      const flail = Math.sin(t * 27 + seed) * flailAmp;
      const back = clamp(-localVx / 260, -1.4, 1.4); // éjecté en arrière : torse renversé
      // Overlapping de la réaction : la tête part dès la frame
      // suivante, le torse suit, puis le bassin, les pieds restent
      // plantés en dernier (le poids les retient) avant d'être
      // traînés. Chaque segment a son retard propre.
      const kHead = smooth01(t / 0.035);
      const kChest = smooth01((t - 0.03) / 0.07);
      const kHip = smooth01((t - 0.06) / 0.08);
      const kLeg = smooth01((t - 0.095) / 0.09);
      const mixPt = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
      const mixLimb = (a, b, k) => a.map((p, i) => mixPt(p, b[i], k));
      pose.lean = clamp(-localVx / 1500, -0.42, 0.42) * kChest;
      pose.roll = clamp(Math.atan2(vy, Math.abs(vx) + 160) * 0.35, -0.4, 0.4) * (localVx < 0 ? 1 : -1) * clamp(speed / 700, 0, 1) * kHip;
      pose.squashY = 1 + clamp(speed / 4200, 0, 0.16) * kChest;
      pose.squashX = 1 - clamp(speed / 5600, 0, 0.12) * kChest;
      pose.hip = mixPt([0, -47.5], [-2 - back * 3, -45], kHip);
      pose.chest = mixPt([3, -72], [-9 - back * 7, -69 + clamp(vy / 90, -5, 7)], kChest);
      pose.head = mixPt([5, -85], [-15 - back * 9, -80 + clamp(vy / 80, -6, 8)], kHead);
      pose.armF = mixLimb([[4, -70], [13, -57], [19, -64]],
        [[-8, -67], [3, -84 + flail], [14, -91 + flail * 1.3]], kChest);
      pose.armB = mixLimb([[2, -70], [-9, -56], [-4, -67]],
        [[-10, -67], [-24, -79 - flail], [-31, -63 - flail]], kChest);
      pose.legF = mixLimb([[1, -47.5], [10, -26], [11, -3.5]],
        [[-1, -45], [10, -29 + flail * 0.5], [4, -11 + flail * 0.7]], kLeg);
      pose.legB = mixLimb([[-1, -47.5], [-9, -26], [-11, -3.5]],
        [[-3, -45], [-15, -31 - flail * 0.5], [-21, -14 - flail * 0.7]], kLeg);
      break;
    }
    case 'shield': {
      // Bouclier différencié par élément (vague 3), propriétés inchangées :
      // feu dôme de flammes (garde basse croisée), eau bulle (bras en
      // cercle), terre mur de pierre (appuis plantés, mains au sol), air
      // sphère de vent (bras écartés), foudre champ statique (bras en V),
      // glace dôme cristal (bras croisés hauts rigides). La forme du
      // bouclier est dessinée dans drawStickman selon l'élément.
      const breathe = Math.sin(time * 4.2 + seed) * 1.4;
      pose.fx = 'shield';
      switch (f.element) {
        case 'feu':
          pose.squashY = 0.92; pose.squashX = 1.06;
          pose.hip = [0, -36];
          pose.chest = [7, -58 + breathe * 0.5];
          pose.head = [11, -70 + breathe * 0.5];
          pose.armF = [[9, -56], [20, -46], [24, -60]];
          pose.armB = [[7, -56], [16, -66], [22, -52]];
          pose.legF = [[1, -36], [15, -18], [19, 0]];
          pose.legB = [[-1, -36], [-13, -18], [-18, -2]];
          break;
        case 'eau':
          pose.squashY = 0.96; pose.squashX = 1.03;
          pose.bob = breathe * 0.8;
          pose.hip = [0, -40];
          pose.chest = [4, -64 + breathe * 0.6];
          pose.head = [6, -76 + breathe * 0.6];
          pose.armF = [[6, -62], [20, -78], [24, -62]];
          pose.armB = [[4, -62], [-12, -78], [-16, -60]];
          pose.legF = [[1, -40], [14, -20], [17, 0]];
          pose.legB = [[-1, -40], [-13, -20], [-16, 0]];
          break;
        case 'terre':
          pose.squashY = 0.90; pose.squashX = 1.12;
          pose.hip = [0, -34];
          pose.chest = [5, -55];
          pose.head = [8, -67];
          pose.armF = [[7, -53], [18, -34], [24, -6]];
          pose.armB = [[5, -53], [-8, -34], [-16, -6]];
          pose.legF = [[1, -34], [17, -17], [21, 0]];
          pose.legB = [[-1, -34], [-16, -17], [-21, 0]];
          break;
        case 'air':
          pose.squashY = 1.0; pose.squashX = 0.96;
          pose.bob = -3 + breathe;
          pose.hip = [-2, -42];
          pose.chest = [2, -67 + breathe * 0.5];
          pose.head = [4, -80 + breathe * 0.5];
          pose.armF = [[4, -65], [20, -80], [30, -70]];
          pose.armB = [[2, -65], [-16, -78], [-26, -66]];
          pose.legF = [[0, -42], [14, -22], [17, -3]];
          pose.legB = [[-2, -42], [-12, -23], [-16, -6]];
          break;
        case 'foudre':
          pose.squashY = 0.95; pose.squashX = 1.04;
          pose.hip = [2, -38];
          pose.chest = [7, -62];
          pose.head = [11, -74];
          pose.armF = [[9, -60], [22, -78], [28, -94]];
          pose.armB = [[7, -60], [-8, -76], [-18, -90]];
          pose.legF = [[3, -38], [16, -19], [20, 0]];
          pose.legB = [[1, -38], [-14, -20], [-20, -3]];
          break;
        case 'glace':
          pose.squashY = 0.97; pose.squashX = 1.0;
          pose.hip = [0, -40];
          pose.chest = [3, -64];
          pose.head = [5, -77];
          pose.armF = [[5, -62], [18, -74], [24, -64]];
          pose.armB = [[3, -62], [14, -56], [22, -72]];
          pose.legF = [[1, -40], [12, -20], [14, 0]];
          pose.legB = [[-1, -40], [-10, -20], [-12, 0]];
          break;
        default:
          pose.squashY = 0.94 + breathe * 0.008;
          pose.squashX = 1.05;
          pose.hip = [0, -38];
          pose.chest = [5, -61 + breathe * 0.5];
          pose.head = [8, -73 + breathe * 0.5];
          pose.armF = [[6, -59], [17, -51], [19, -67]];
          pose.armB = [[4, -59], [13, -71], [18, -55]];
          pose.legF = [[1, -38], [14, -19], [17, 0]];
          pose.legB = [[-1, -38], [-13, -19], [-17, 0]];
          break;
      }
      applyLanding();
      break;
    }
    case 'dodge': {
      // Esquive différenciée par élément (vague 3), propriétés inchangées
      // (0,36 s, i-frames moteur) : feu roulade explosive, eau glissade
      // liquide allongée, terre roulade rocheuse compacte, air vrille,
      // foudre dash électrique rectiligne, glace patinage bas.
      const p = clamp(t / 0.36, 0, 1);
      const dir = localVx < -40 ? -1 : 1;
      const arc = Math.sin(p * Math.PI);
      pose.fx = 'dodge';
      pose.aura = 0.4;
      switch (f.element) {
        case 'feu':
          pose.roll = dir * easeOutCubic(p) * TAU;
          pose.squashY = 1 - arc * 0.16;
          pose.squashX = 1 + arc * 0.12;
          pose.hip = [0, -38];
          pose.chest = [9, -57];
          pose.head = [15, -65];
          pose.armF = [[11, -55], [19, -42], [11, -30]];
          pose.armB = [[9, -55], [-3, -45], [-9, -32]];
          pose.legF = [[1, -38], [16, -26], [7, -12]];
          pose.legB = [[-1, -38], [-11, -26], [-16, -11]];
          break;
        case 'eau':
          pose.roll = dir * arc * 0.35;
          pose.squashY = 1 - arc * 0.20;
          pose.squashX = 1 + arc * 0.20;
          pose.hip = [dir * 4, -30];
          pose.chest = [dir * 14, -44];
          pose.head = [dir * 22, -52];
          pose.armF = [[dir * 16, -42], [dir * 4, -34], [-dir * 10, -30]];
          pose.armB = [[dir * 14, -42], [dir * 2, -50], [-dir * 12, -48]];
          pose.legF = [[dir * 5, -30], [-dir * 6, -20], [-dir * 20, -8]];
          pose.legB = [[dir * 3, -30], [-dir * 10, -24], [-dir * 24, -14]];
          break;
        case 'terre':
          pose.roll = dir * (p * 0.7 + easeOutCubic(p) * 0.3) * TAU;
          pose.squashY = 0.92;
          pose.squashX = 1.10;
          pose.hip = [0, -36];
          pose.chest = [7, -53];
          pose.head = [13, -60];
          pose.armF = [[9, -51], [17, -40], [9, -28]];
          pose.armB = [[7, -51], [-2, -42], [-8, -30]];
          pose.legF = [[1, -36], [14, -25], [6, -13]];
          pose.legB = [[-1, -36], [-10, -25], [-14, -12]];
          break;
        case 'air':
          pose.roll = dir * easeOutSine(p) * TAU * 1.5;
          pose.bob = -14 * arc;
          pose.squashY = 1 + arc * 0.06;
          pose.squashX = 1 - arc * 0.05;
          pose.hip = [0, -44];
          pose.chest = [4, -68];
          pose.head = [7, -81];
          pose.armF = [[6, -66], [22, -82], [32, -70]];
          pose.armB = [[4, -66], [-16, -80], [-28, -66]];
          pose.legF = [[1, -44], [15, -30], [18, -12]];
          pose.legB = [[-1, -44], [-14, -31], [-18, -15]];
          break;
        case 'foudre':
          pose.roll = dir * arc * 0.22;
          pose.lean = dir * 0.34 * arc + 0.1;
          pose.squashX = 1 + arc * 0.10;
          pose.squashY = 1 - arc * 0.06;
          pose.hip = [dir * 2, -42];
          pose.chest = [dir * 14, -62];
          pose.head = [dir * 22, -72];
          pose.armF = [[dir * 16, -60], [dir * 4, -50], [-dir * 10, -56]];
          pose.armB = [[dir * 14, -60], [dir * 2, -70], [-dir * 12, -72]];
          pose.legF = [[dir * 3, -42], [dir * 18, -28], [dir * 24, -10]];
          pose.legB = [[dir * 1, -42], [-dir * 12, -30], [-dir * 24, -20]];
          break;
        case 'glace':
          pose.roll = dir * arc * 0.08;
          pose.lean = dir * 0.16 * arc;
          pose.squashY = 1 - arc * 0.08;
          pose.hip = [0, -34];
          pose.chest = [6, -56];
          pose.head = [10, -68];
          pose.armF = [[8, -54], [22, -64], [30, -56]];
          pose.armB = [[6, -54], [-10, -62], [-20, -54]];
          pose.legF = [[1, -34], [14, -20], [18, -2]];
          pose.legB = [[-1, -34], [-14, -24], [-26, -10]];
          break;
        default:
          pose.roll = easeOutCubic(p) * TAU;
          pose.squashY = 1 - arc * 0.14;
          pose.squashX = 1 + arc * 0.10;
          pose.hip = [0, -39];
          pose.chest = [8, -59];
          pose.head = [13, -67];
          pose.armF = [[9, -57], [17, -45], [10, -32]];
          pose.armB = [[7, -57], [-4, -47], [-9, -34]];
          pose.legF = [[1, -39], [15, -27], [6, -13]];
          pose.legB = [[-1, -39], [-11, -27], [-15, -12]];
          break;
      }
      break;
    }
    case 'ult': {
      if (f.element === 'feu' && Math.hypot(vx, vy) > 600) {
        // Phénix en vol : corps en comète horizontale, bras en ailes
        // rejetées, jambes traînantes, incliné selon la trajectoire.
        pose.roll = clamp(Math.atan2(vy, Math.abs(vx) + 200), -0.7, 0.7)
          * (localVx < 0 ? -1 : 1);
        pose.hip = [0, -50];
        pose.chest = [14, -62];
        pose.head = [26, -66];
        pose.armF = [[15, -60], [2, -86], [-20, -96]];
        pose.armB = [[13, -60], [-2, -40], [-22, -34]];
        pose.legF = [[1, -50], [-14, -42], [-30, -38]];
        pose.legB = [[-1, -50], [-16, -54], [-32, -56]];
        pose.aura = 1;
        break;
      }
      if (anim.kind === 'rupture') {
        // Rupture tectonique : poings qui frappent le sol, corps
        // ramassé, sol fracturé autour ; tremblement pendant les plaques.
        const p3 = anim.progress;
        const slam = Math.sin(clamp(p3, 0, 1) * Math.PI);
        const tremble2 = Math.sin(time * 43) * 1.6 * slam;
        pose.squashX = 1.09;
        pose.squashY = 0.93;
        pose.hip = [tremble2, -38];
        pose.chest = [6 + tremble2, -60];
        pose.head = [11 + tremble2, -72];
        pose.armF = [[8, -58], [20, -34], [28, -6]];
        pose.armB = [[6, -58], [-10, -36], [-20, -8]];
        pose.legF = [[0, -38], [17, -20], [20, -2]];
        pose.legB = [[-2, -38], [-16, -20], [-21, -2]];
        pose.aura = 1;
        pose.orb = { x: 4, y: -14, r: 6 + 13 * slam, charge: slam };
        break;
      }
      if (anim.kind === 'ouragan') {
        // Ouragan : bras en spirale qui entretiennent le cyclone,
        // corps soulevé et vrillé, orientation lue sur l'axe.
        const p3 = anim.progress;
        const lift = Math.sin(clamp(p3, 0, 1) * Math.PI);
        const spin = Math.sin(time * 12) * 9;
        pose.bob = -9 * lift;
        pose.roll = spin * 0.012;
        pose.hip = [lift * 2, -49];
        pose.chest = [3 + lift * 4, -74];
        pose.head = [5 + lift * 4, -87];
        pose.armF = [[5, -72], [24 + spin, -98], [34 + spin, -82]];
        pose.armB = [[3, -72], [-18 - spin, -54], [-28 - spin, -72]];
        pose.legF = [[1, -49], [12, -30], [9, -12]];
        pose.legB = [[-1, -49], [-12, -32], [-16, -15]];
        pose.aura = 1;
        pose.swoosh = { x: 4, y: -70, r: 62, a0: -2.7, a1: 0.8, alpha: 0.8, width: 12 };
        break;
      }
      if (anim.kind === 'razdemaree') {
        // Raz-de-marée : bras levés qui soulèvent la vague puis la
        // poussent dans la direction choisie.
        const p2 = anim.progress;
        const lift = Math.sin(clamp(p2, 0, 1) * Math.PI);
        pose.bob = -8 * lift;
        pose.hip = [lift * 3, -48];
        pose.chest = [3 + lift * 6, -74];
        pose.head = [5 + lift * 6, -87];
        pose.armF = [[5, -72], [20, -96 - lift * 8], [30 + lift * 10, -112]];
        pose.armB = [[3, -72], [-12, -94 - lift * 8], [-20 + lift * 8, -108]];
        pose.legF = [[1, -48], [13, -26], [16, -2]];
        pose.legB = [[-1, -48], [-11, -26], [-16, -2]];
        pose.aura = 1;
        break;
      }
      if (anim.kind === 'glacier') {
        // Glacier : bras levés qui arrachent la vague du sol puis la
        // poussent devant, appuis larges, cristaux dressés autour.
        const p5 = anim.progress;
        const lift = Math.sin(clamp(p5, 0, 1) * Math.PI);
        pose.bob = -6 * lift;
        pose.hip = [lift * 3, -45];
        pose.chest = [4 + lift * 7, -70];
        pose.head = [7 + lift * 7, -83];
        pose.armF = [[6, -68], [22, -94 - lift * 6], [34 + lift * 12, -84]];
        pose.armB = [[4, -68], [-14, -92 - lift * 6], [-24 + lift * 10, -80]];
        pose.legF = [[1, -45], [16, -23], [20, -1]];
        pose.legB = [[-2, -45], [-15, -23], [-21, -1]];
        pose.aura = 1;
        pose.crystals = [-36, -20, 24, 42].map((ox, i) => ({
          x: ox, y: -2, angle: -82 + (i - 1.5) * 10, len: 30, wid: 9 }));
        pose.swoosh = { x: 18, y: -40, r: 62, a0: -1.2, a1: 0.9, alpha: 0.8, width: 12 };
        break;
      }
      if (anim.kind === 'reseauorage') {
        // Réseau d'orage : bras levés en V qui tiennent le réseau,
        // appuis larges, tête relevée ; tremblement pendant la
        // télégraphie, orbe au-dessus des mains.
        const p4 = anim.progress;
        const lift = Math.sin(clamp(p4, 0, 1) * Math.PI);
        const tremble3 = Math.sin(time * 41) * 1.8 * lift;
        pose.bob = -7 * lift;
        pose.hip = [tremble3 * 0.4, -46];
        pose.chest = [3, -72];
        pose.head = [5, -85];
        pose.armF = [[5, -70], [24 + tremble3, -100], [34 + tremble3, -126]];
        pose.armB = [[3, -70], [-20 - tremble3, -98], [-32 - tremble3, -122]];
        pose.legF = [[1, -46], [16, -23], [20, -1]];
        pose.legB = [[-1, -46], [-15, -23], [-20, -1]];
        pose.aura = 1;
        pose.orb = { x: 2, y: -128, r: 7 + 15 * lift, charge: lift };
        break;
      }
      const p = anim.progress;
      const rise = Math.sin(clamp(p, 0, 1) * Math.PI);
      pose.bob = -10 * rise + Math.sin(time * 9) * 1.8;
      pose.squashY = 1 + rise * 0.08;
      pose.hip = [0, -50];
      pose.chest = [1, -77];
      pose.head = [2, -91];
      const tremble = Math.sin(time * 39) * 1.6 * rise;
      pose.armF = [[2, -75], [17, -92], [25 + tremble, -110]];
      pose.armB = [[0, -75], [-16, -92], [-24 - tremble, -109]];
      pose.legF = [[1, -50], [7, -27], [6, -5]];
      pose.legB = [[-1, -50], [-7, -27], [-6, -6]];
      pose.aura = 1;
      pose.orb = { x: 0, y: -114, r: 8 + 17 * easeOutCubic(rise), charge: rise };
      break;
    }
    case 'dead': {
      pose.roll = -easeOutCubic(clamp(t / 0.55, 0, 1)) * 1.4;
      pose.hip = [0, -44];
      pose.chest = [-4, -68];
      pose.head = [-8, -80];
      pose.armF = [[-3, -66], [6, -52], [14, -44]];
      pose.armB = [[-5, -66], [-16, -54], [-22, -42]];
      pose.legF = [[1, -44], [10, -26], [13, -8]];
      pose.legB = [[-1, -44], [-10, -28], [-15, -10]];
      break;
    }
    case 'crouch': {
      // Piloté par crouchAmount moteur (entrée 0,08 s / sortie 0,05 s),
      // lissé en smootherstep : dérivée nulle aux deux bouts, descente et
      // relevé sans pop ni rupture de vitesse, sommet de tête synchrone
      // du sommet de hurtbox qui s'interpole sur le même montant. Base =
      // pose idle (micro-mouvements compris) pour entrer sans saut depuis
      // l'arrêt ; depuis la course, le blend de poses couvre le freinage.
      const rawAmt = typeof f.crouchAmount === 'number' && Number.isFinite(f.crouchAmount)
        ? clamp(f.crouchAmount, 0, 1) : 1;
      // Easing léger (35 % smootherstep) : un smootherstep pur sur
      // 0,08 s concentre 42 % du trajet sur la frame centrale à 60 fps
      // (saut de tête mesuré 17 px/frame) ; ici pic ~12 px/frame et
      // tête synchrone de la hurtbox, interpolée linéairement.
      const k = rawAmt + (smoother01(rawAmt) - rawAmt) * 0.35;
      const tgt = CROUCH_POSES[f.element] || CROUCH_DEFAULT;
      const breathe = Math.sin(time * 2.3 + seed);
      const shift = Math.sin(time * 0.9 + seed) * 2.6;
      const guard = Math.sin(time * 3.1 + seed * 2) * 2.2;
      const base = {
        hip: [shift * 0.5, -47.5],
        chest: [3 + shift * 0.7, -72 + breathe * 0.9],
        head: [5 + shift * 0.8 + Math.sin(time * 1.4 + seed) * 1.6, -85 + breathe * 0.9],
        armF: [[4 + shift * 0.7, -70], [13, -57 + guard * 0.5], [19 + guard * 0.4, -64 + guard]],
        armB: [[2 + shift * 0.7, -70], [-9, -56 - guard * 0.5], [-4 - guard * 0.4, -67 - guard]],
        legF: [[1 + shift * 0.4, -47.5], [10, -26], [11, -3.5]],
        legB: [[-1 + shift * 0.4, -47.5], [-9, -26], [-11, -3.5]],
        toeF: [17, 0], heelF: [7.5, 0], toeB: [-5, 0], heelB: [-14.5, 0],
      };
      // Semelle cible par défaut : à plat sous la cheville, pointe avant.
      const soleOf = (ankle) => ({
        toe: [ankle[0] + 6, Math.min(0, ankle[1] + 3.5)],
        heel: [ankle[0] - 3.5, Math.min(0, ankle[1] + 3.5)],
      });
      const soleF = soleOf(tgt.legF[2]);
      const soleB = soleOf(tgt.legB[2]);
      const target = {
        ...tgt,
        toeF: tgt.toeF || soleF.toe, heelF: tgt.heelF || soleF.heel,
        toeB: tgt.toeB || soleB.toe, heelB: tgt.heelB || soleB.heel,
      };
      const mixPtC = (a, b) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
      const mixLimbC = (a, b) => a.map((p, i) => mixPtC(p, b[i]));
      pose.bob = lerp(breathe * 1.7, 0, k);
      pose.squashY = lerp(1 + breathe * 0.018, 1, k);
      pose.squashX = lerp(1 - breathe * 0.012, tgt.squashX, k);
      pose.lean = lerp(shift * 0.008, tgt.lean, k);
      pose.hip = mixPtC(base.hip, target.hip);
      pose.chest = mixPtC(base.chest, target.chest);
      pose.head = mixPtC(base.head, target.head);
      pose.armF = mixLimbC(base.armF, target.armF);
      pose.armB = mixLimbC(base.armB, target.armB);
      pose.legF = mixLimbC(base.legF, target.legF);
      pose.legB = mixLimbC(base.legB, target.legB);
      pose.toeF = mixPtC(base.toeF, target.toeF);
      pose.heelF = mixPtC(base.heelF, target.heelF);
      pose.toeB = mixPtC(base.toeB, target.toeB);
      pose.heelB = mixPtC(base.heelB, target.heelB);
      pose.crouchK = k;
      // Données de ramper : longueurs de segments de la pose pleine
      // (figées, la jambe ne change pas de taille en rampant) et mains
      // au sol à faire shuffler en opposition des pieds.
      const segOf = (limb) => [
        Math.hypot(limb[1][0] - limb[0][0], limb[1][1] - limb[0][1]),
        Math.hypot(limb[2][0] - limb[1][0], limb[2][1] - limb[1][1]),
      ];
      pose.crouch = {
        k,
        segF: segOf(target.legF), segB: segOf(target.legB),
        segArmF: segOf(target.armF), segArmB: segOf(target.armB),
        groundF: target.armF[2][1] >= -6,
        groundB: target.armB[2][1] >= -6,
      };
      break;
    }
    case 'idle':
    default: {
      // Respiration, transfert de poids lent, micro-mouvements de garde.
      const breathe = Math.sin(time * 2.3 + seed);
      const shift = Math.sin(time * 0.9 + seed) * 2.6;
      const guard = Math.sin(time * 3.1 + seed * 2) * 2.2;
      const headTilt = Math.sin(time * 1.4 + seed) * 1.6;
      pose.bob = breathe * 1.7;
      pose.squashY = 1 + breathe * 0.018;
      pose.squashX = 1 - breathe * 0.012;
      pose.lean = shift * 0.008;
      // Bassin relevé, chevilles au-dessus de la semelle : genoux
      // souplement pliés des deux côtés, jamais verrouillés ni en
      // squat asymétrique (avant : 28° / 62°).
      pose.hip = [shift * 0.5, -47.5];
      pose.chest = [3 + shift * 0.7, -72 + breathe * 0.9];
      pose.head = [5 + shift * 0.8 + headTilt, -85 + breathe * 0.9];
      // Garde noir plein : pieds écartés ~0,8 D, genoux fléchis,
      // poings à hauteurs différentes, bras arrière visible, espaces
      // négatifs conservés malgré l'épaisseur pleine.
      pose.armF = [[4 + shift * 0.7, -70], [13, -57 + guard * 0.5], [19 + guard * 0.4, -64 + guard]];
      pose.armB = [[2 + shift * 0.7, -70], [-9, -56 - guard * 0.5], [-4 - guard * 0.4, -67 - guard]];
      pose.legF = [[1 + shift * 0.4, -47.5], [10, -26], [11, -3.5]];
      pose.legB = [[-1 + shift * 0.4, -47.5], [-9, -26], [-11, -3.5]];
      applyLanding();
      break;
    }
  }
  applyElementPosture(pose, f, time, pose.crouchK);
  // Vague 3 : multiplication par le MotionProfile de l'élément. Coups :
  // keyframe tracks + lags ; états : signature propre. Course/saut/chute
  // sont traités dans refinePoseV3 (la démarche y écrase la pose brute).
  if (state === 'attack' || state === 'special' || state === 'ult' ||
      state === 'grab' || state === 'throw') {
    applyAttackProfile(pose, f, anim, state);
  } else if (state === 'idle' || state === 'shield') {
    applyStateSignature(pose, f, time, state, state === 'shield' ? 1.15 : 1);
  } else if (state === 'hurt') {
    const speedK = clamp(Math.hypot(vx, vy) / 700, 0.35, 1.35);
    applyStateSignature(pose, f, time, state, speedK);
  } else if (state === 'grabbed') {
    applyStateSignature(pose, f, time, state, 0.9);
  } else if (state === 'crouch') {
    // Accroupi : signature amortie, tête alignée sur la hurtbox 54 px.
    const sigPose = { ...pose, hip: [...pose.hip], chest: [...pose.chest], head: [...pose.head] };
    applyStateSignature(pose, f, time, state, 0.32 * pose.crouchK);
    pose.head[1] = sigPose.head[1];
    pose.chest[1] = sigPose.chest[1];
  } else if (state === 'dead') {
    applyStateSignature(pose, f, time, state, 0.5);
  }
  return pose;
}

// Fantôme plein fuselé (smear, esquive, traînée) : même forme que le
// membre, jamais un trait fin qui trahit la couche code.
function drawGhostLimb(ctx, pts, color, width) {
  const n = pts.length;
  const widths = pts.map((_, i) => width * lerp(1, 0.7, n > 1 ? i / (n - 1) : 0));
  solidLimb(ctx, pts, widths, color);
}
// Membre noir plein : UNE forme fuselée continue, largeur pleine
// `width` à la racine, effilement `taper` (0,69 jambes / 0,72 bras :
// 28-31 % comme le prototype), pincement d'articulation intégré.
// opts : taper, speed (amincissement léger en frappe, jamais fin),
// fist + fistR (poing rond), foot {toe, heel} (pied identifiable
// talon->pointe dans la continuité du tibia), edge (cerclage flash).
// Profil d'épaisseur du bras en fractions du diamètre de tête
// (D = 28 px) : épaule 0,26, biceps 0,24, coude pincé 0,17,
// avant-bras 0,20, poignet 0,13, poing fuselé intégré 0,30.
// L'effilement et le pincement du coude portent la lecture en
// silhouette pleine ; le poing est la terminaison fuselée du membre,
// plus un disque séparé. Multiplié par le gabarit d'élément (thick)
// et par le facteur poing propre à l'élément.
const HEAD_D = 28;
const ARM_PROFILE = [0.26, 0.24, 0.17, 0.20, 0.13, 0.30];
function drawArm(ctx, pts, coreColor, width, opts = {}) {
  const [root, elbow, hand] = pts;
  const thick = width / 9.4; // width arrive à 9,4*thick (appel historique)
  const speedThin = clamp(1 - (opts.speed || 0) * 0.004, 0.88, 1);
  // Épaisseur écran minimale compensée au dézoom : sous ~0,53 de
  // zoom l'épaule passerait sous 4 px écran ; on épaissit le profil
  // (plafond 1,9x pour ne pas gonfler le bras au zoom blast 0,25).
  const screenScale = num(opts.screenScale, 1);
  const zoomComp = screenScale > 0 && screenScale < 0.53
    ? clamp(4 / (ARM_PROFILE[0] * HEAD_D * thick * screenScale), 1, 1.9)
    : 1;
  const fistD = (opts.fistR ? opts.fistR * 2 : ARM_PROFILE[5] * HEAD_D * thick);
  const dirX = hand[0] - elbow[0], dirY = hand[1] - elbow[1];
  const dirL = Math.hypot(dirX, dirY) || 1;
  const fistC = [hand[0] + (dirX / dirL) * fistD * 0.34,
    hand[1] + (dirY / dirL) * fistD * 0.34];
  const P = [
    root,
    [lerp(root[0], elbow[0], 0.48), lerp(root[1], elbow[1], 0.48)],
    elbow,
    [lerp(elbow[0], hand[0], 0.42), lerp(elbow[1], hand[1], 0.42)],
    [lerp(elbow[0], hand[0], 0.84), lerp(elbow[1], hand[1], 0.84)],
    fistC,
  ];
  const W = ARM_PROFILE.map((frac, i) => {
    if (i === 5) return fistD * Math.min(zoomComp, 1.35);
    const thin = (i === 1 || i === 3) ? speedThin : 1;
    return frac * HEAD_D * thick * thin * zoomComp;
  });
  // Ligne crème de séparation : le bras avant qui croise le torse est
  // d'abord dessiné en crème élargi de 3,4 px (1,7 px par bord, dans
  // la fourchette 1,5-2 px), puis en encre par-dessus : le liseré
  // papier détache le bras de la masse noire du torse sans contour
  // vectoriel. Du biceps au poing (l'épaule reste fondue au torse).
  if (opts.separation && !opts.edge) {
    solidPath(ctx, P.slice(1), W.slice(1).map((w) => w + 3.4));
    ctx.fillStyle = PAPER_HI;
    ctx.fill();
  }
  solidPath(ctx, P, W);
  ctx.fillStyle = coreColor;
  ctx.fill();
  if (opts.edge) {
    ctx.strokeStyle = opts.edge;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}
function drawLimb(ctx, pts, coreColor, width, opts = {}) {
  if (opts.arm && pts.length === 3) {
    drawArm(ctx, pts, coreColor, width, opts);
    return;
  }
  const taper = opts.taper ?? 0.72;
  const speedThin = clamp(1 - (opts.speed || 0) * 0.004, 0.84, 1);
  const n = pts.length;
  const widths = pts.map((_, i) => {
    const k = n > 1 ? i / (n - 1) : 0;
    return width * lerp(1, taper, k) * (i > 0 ? speedThin : 1);
  });
  solidLimb(ctx, pts, widths, coreColor, opts.edge);
  const end = pts[n - 1];
  if (opts.fist) {
    const r = opts.fistR || width * 0.72;
    inkDisc(ctx, end[0], end[1], r, coreColor);
    if (opts.edge) {
      ctx.strokeStyle = opts.edge;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(end[0], end[1], r, 0, TAU);
      ctx.stroke();
    }
  } else if (opts.foot && opts.foot.toe && opts.foot.heel) {
    const ankleW = widths[n - 1];
    solidLimb(ctx, [opts.foot.heel, end, opts.foot.toe],
      [ankleW * 0.92, ankleW, ankleW * 0.58], coreColor, opts.edge);
  }
}
// Smear croissant effilé du prototype : de l'extrémité précédente à
// l'extrémité actuelle du membre meneur, pointe au contact, ventre
// crème, bord d'encre. Dessiné derrière le corps.
function drawTipCrescent(ctx, from, to, bulge, cols, alpha) {
  const mx = (from[0] + to[0]) / 2, my = (from[1] + to[1]) / 2;
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const l = Math.hypot(dx, dy) || 1;
  const px = -dy / l, py = dx / l;
  const crescent = (k, shrink) => {
    const f = [lerp(from[0], to[0], shrink), lerp(from[1], to[1], shrink)];
    const tt = [lerp(from[0], to[0], 1 - shrink * 0.4), lerp(from[1], to[1], 1 - shrink * 0.4)];
    ctx.beginPath();
    ctx.moveTo(f[0], f[1]);
    ctx.quadraticCurveTo(mx + px * bulge * k, my + py * bulge * k, tt[0], tt[1]);
    ctx.quadraticCurveTo(mx - px * bulge * 0.35 * k, my - py * bulge * 0.35 * k, f[0], f[1]);
    ctx.closePath();
  };
  ctx.save();
  crescent(1, 0);
  ctx.fillStyle = rgba(cols.color, clamp(alpha, 0, 1) * 0.42);
  ctx.fill();
  ctx.strokeStyle = rgba(INK, clamp(alpha, 0, 1) * 0.85);
  ctx.lineWidth = 2.2;
  ctx.stroke();
  crescent(0.55, 0.16);
  ctx.fillStyle = rgba(CREAM, clamp(alpha, 0, 1) * 0.85);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Animations v3 : IK deux segments, démarche ancrée, respiration continue,
// inertie de tête, colonne vertébrale courbe.
// ---------------------------------------------------------------------------

const distPt = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

// Cinématique inverse deux segments (loi des cosinus). Le pôle indique de
// quel côté l'articulation doit plier : genou vers l'avant (+x local),
// coude vers le bas-arrière. La cible hors de portée est ramenée sur le
// cercle de portée maximale : le membre se tend sans jamais se disloquer.
function solveIK(root, target, len1, len2, pole, maxReach = 0.97, prevMid = null) {
  const dx = target[0] - root[0];
  const dy = target[1] - root[1];
  const rawD = Math.hypot(dx, dy) || 0.0001;
  // Clamp de portée : le genou/coude garde toujours une flexion
  // (jamais verrouillé), plus de pop quand le membre se tend. 0,97
  // par défaut (flexion min ~28°) ; les jambes passent 0,992
  // (flexion min ~14°) pour pouvoir se tendre quasi droites au
  // contact sans jamais se verrouiller.
  const d = clamp(rawD, Math.abs(len1 - len2) + 0.01, (len1 + len2) * maxReach);
  const ux = dx / rawD;
  const uy = dy / rawD;
  const end = [root[0] + ux * d, root[1] + uy * d];
  const a = (len1 * len1 - len2 * len2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, len1 * len1 - a * a));
  // Perpendiculaire à l'axe racine→cible, orientée vers le pôle.
  // Coude stable : le pôle seul inverse brutalement le coude quand
  // la main traverse l'axe de l'épaule (balancement de course, main
  // haute) ; avec l'articulation précédente fournie, on garde le
  // côté le plus proche d'elle (continuité), le pôle ne décide qu'à
  // froid ou après téléportation (précédent trop loin).
  let px = -uy;
  let py = ux;
  const poleDot = px * pole[0] + py * pole[1];
  const prevUsable = prevMid && h > 0.5
    && Math.hypot(prevMid[0] - root[0], prevMid[1] - root[1]) < 45;
  if (prevUsable) {
    const candA = [root[0] + ux * a + px * h, root[1] + uy * a + py * h];
    const candB = [root[0] + ux * a - px * h, root[1] + uy * a - py * h];
    const dA = Math.hypot(candA[0] - prevMid[0], candA[1] - prevMid[1]);
    const dB = Math.hypot(candB[0] - prevMid[0], candB[1] - prevMid[1]);
    if (dB < dA) { px = -px; py = -py; }
  } else if (poleDot < 0) { px = -px; py = -py; }
  const mid = [root[0] + ux * a + px * h, root[1] + uy * a + py * h];
  return [root, mid, end];
}

// Applique l'IK à un membre de pose [racine, articulation, extrémité].
// Longueurs dérivées de la pose (bornées) sauf si forcées (jambes de course,
// où l'ancrage du pied exige une portée constante).
function ikLimb(limb, pole, forcedLen, maxReach, prevMid = null) {
  const len1 = forcedLen || clamp(distPt(limb[0], limb[1]), 10, 34);
  const len2 = forcedLen || clamp(distPt(limb[1], limb[2]), 10, 34);
  return solveIK(limb[0], limb[2], len1, len2, pole, maxReach, prevMid);
}

// Longueur constante d'un segment de jambe en locomotion (cuisse =
// tibia). Avant : dimensionnée sur l'amplitude, elle passait de
// 26,4 px en marche à 30,5 px en dash — la jambe s'allongeait avec
// la vitesse et restait pliée à 45-86° en appui (squat permanent).
// 23,4 px constants + bassin relevé : le genou se tend au contact,
// plie en charge (down), se retend au passing et à la poussée.
const GAIT_LEG_SEG = 23.4;

// Paramètres de démarche selon la vitesse réelle (px/s), démarche
// humaine en 4 poses par pas (contact / down / passing / up) :
// - amplitude A (demi-foulée du point de référence de semelle) de
//   ~14,6 px en marche lente à 27,2 px en dash ;
// - asymétrie avant/arrière : la pose avant raccourcit avec la
//   vitesse (pied posé sous le bassin en course, pas de talon loin
//   devant qui freine) pendant que l'extension arrière grandit
//   (poussée) : front/back = 14,1/15,0 en marche, 21,8/32,6 en dash ;
// - duty factor D de ~0,50 (double appui bref, marche) à ~0,30
//   (longue phase aérienne deux pieds décollés, dash) ;
// - levée du pied de 6,8 px (marche, juste au-dessus du sol) à
//   30,9 px (dash, talon replié haut derrière : flexion genou
//   d'oscillation ~72° en marche, ~145° en dash).
// Longueur de pas = A/D, cadence = v·D/A (2,0 pas/s à 60 px/s,
// ~5,3 à 300, ~6,8 en dash à 620).
function gaitParams(speed) {
  const v = Math.abs(num(speed, 0));
  const runK = smooth01((v - 140) / 360); // 0 marche -> 1 course/dash
  const amplitude = clamp(13.2 + 0.0227 * v, 14.5, 27.2);
  const asym = lerp(0.03, 0.20, runK);
  const duty = 0.28 + 0.28 * Math.exp(-v / 230);
  const lift = clamp(4.2 + 0.043 * v, 6.5, 31);
  const stepLength = amplitude / duty;
  return {
    amplitude, asym, duty, lift, stepLength,
    front: amplitude * (1 - asym),
    back: amplitude * (1 + asym),
    cadence: v / stepLength,
    speedK: smooth01((v - 60) / 500),
    runK,
  };
}

// Hauteur du bassin sur un pas (phase φ, contact pied avant à φ=0,
// contact pied arrière à φ=π : deux montées/descentes par cycle).
// Marche (4 poses) : contact mi-hauteur, down au plus bas (pied à
// plat, genou ~44°), passing au plus haut (jambe d'appui longue,
// jambe libre pliée qui croise — sans cette montée, glissement),
// up mi-haut en poussée. Course : plus bas en absorption après le
// contact, plus haut en phase aérienne. Profil sans dimension
// [-1..1], interpolé marche -> course par runK.
function gaitPelvis(phase, runK) {
  const s = ((phase / Math.PI) % 1 + 1) % 1; // 0 contact, 1 contact suivant
  const keys = [0, 0.25, 0.5, 0.75, 1];
  const walk = [-0.35, -1, 1, 0.45, -0.35];
  let i = 0;
  while (i < 3 && s > keys[i + 1]) i++;
  const q = (s - keys[i]) / (keys[i + 1] - keys[i]);
  const w = lerp(walk[i], walk[i + 1], 0.5 - 0.5 * Math.cos(Math.PI * q));
  const r = -Math.cos(TAU * (s - 0.32)); // min absorption, max vol
  return lerp(w, r, clamp(runK, 0, 1));
}

// Pied de démarche. Renvoie [refX, refY, appui, chevilleX, chevilleY,
// pointeX, pointeY, talonX, talonY, anglePointe°] dans le repère du
// bassin (x avant, y bas, sol à 0). ref = point de référence de la
// semelle : en appui il recule linéairement de +front à -back, donc
// si la phase avance à dφ/dt = π·D·vx_local/A sa vitesse vaut
// exactement -vx_local : semelle fixe dans le monde, aucun
// glissement (les offsets talon/pointe en contact sont constants,
// la cheville roule par-dessus : talon d'abord pointe relevée en
// marche, pied à plat au down, talon qui se lève, pointe qui pousse
// au décollage ; en course pose quasi à plat sous le bassin).
// Oscillation : cubique d'Hermite de -back à +front dont la dérivée
// aux extrémités vaut celle de l'appui (rétraction réelle avant la
// pose), levée en cosinus surélevé asymétrique — pic au milieu en
// marche, tôt (34 %) en course pour replier le talon haut derrière
// avant de ramener le genou en avant. Pointe tombante en
// oscillation, relevée avant le contact en marche.
function gaitFoot(phase, amplitude, lift, duty = 0.5, asym = 0, runK = 0) {
  const d = clamp(num(duty, 0.5), 0.25, 0.65);
  const rk = clamp(num(runK, 0), 0, 1);
  const front = amplitude * (1 - asym);
  const back = amplitude * (1 + asym);
  const span = front + back; // = 2A, course de la semelle en appui
  const heelH = lerp(4.5, 2.4, rk); // hauteur cheville au contact
  const flatH = lerp(4.2, 3.2, rk); // pied à plat
  const toeH = lerp(7.5, 10.5, rk); // cheville haute sur la pointe
  const toeUp = lerp(28, 8, rk); // pointe relevée au contact (marche)
  const toeDown = lerp(38, 52, rk); // pointe qui pousse au décollage
  const u = ((phase / TAU) % 1 + 1) % 1;
  if (u < d) {
    const q = u / d;
    const ref = front - span * q;
    const ankleX = ref + lerp(-1, 2, smooth01((q - 0.05) / 0.9));
    let ankleY;
    if (q < 0.18) ankleY = -lerp(heelH, flatH, smooth01(q / 0.18));
    else if (q < 0.62) ankleY = -flatH;
    else ankleY = -lerp(flatH, toeH, smooth01((q - 0.62) / 0.38));
    // Talon : planté (offset constant) jusqu'à la levée du talon,
    // puis libre. Pointe : descend au sol, plantée, pousse.
    const heelK = smooth01((q - 0.62) / 0.38);
    const heel = [ref - 3 + 4 * heelK, -5.5 * heelK];
    const toeK = smooth01(q / 0.18);
    const toe = [ref + lerp(lerp(6.5, 5.5, rk), 5, toeK), lerp(-flatH * lerp(1, 0.35, rk), 0, toeK)];
    const toeAng = q < 0.18 ? lerp(toeUp, 0, toeK)
      : q < 0.62 ? 0 : -toeDown * heelK;
    return [ref, 0, true, ankleX, ankleY, toe[0], toe[1], heel[0], heel[1], toeAng];
  }
  const w = (u - d) / (1 - d);
  const m = Math.min(span / d * (1 - d), span * 1.2);
  const w2 = w * w, w3 = w2 * w;
  const ref = (2 * w3 - 3 * w2 + 1) * (-back) + (w3 - 2 * w2 + w) * (-m)
    + (-2 * w3 + 3 * w2) * front + (w3 - w2) * (-m);
  const wp = lerp(0.5, 0.34, rk); // pic de levée
  const bump = w < wp
    ? (1 - Math.cos(Math.PI * w / wp)) / 2
    : (1 + Math.cos(Math.PI * (w - wp) / (1 - wp))) / 2;
  const ankleX = ref + lerp(2, -1, smooth01(w));
  const ankleY = -lerp(toeH, heelH, w) - lift * bump;
  const toeAng = lerp(-toeDown, toeUp, smooth01(w))
    + Math.sin(Math.PI * w) * lerp(-6, -18, rk); // pointe tombante
  const rad = toeAng * Math.PI / 180;
  const cx = ankleX, cy = ankleY + 3;
  let heel = [cx - 4.5 * Math.cos(rad), cy + 4.5 * Math.sin(rad)];
  let toe = [cx + 4.5 * Math.cos(rad), cy - 4.5 * Math.sin(rad)];
  // Raccords décollage/contact : la semelle part de sa pose de
  // poussée et arrive en pose de contact, sans saut de segment.
  const blendPt = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
  if (w < 0.18) {
    const k = smooth01(w / 0.18);
    heel = blendPt([ref + 1, -5.5], heel, k);
    toe = blendPt([ref + 5, 0], toe, k);
  } else if (w > 0.82) {
    const k = smooth01((w - 0.82) / 0.18);
    heel = blendPt(heel, [ref - 3, 0], k);
    toe = blendPt(toe, [ref + lerp(6.5, 5.5, rk), -flatH * lerp(1, 0.35, rk)], k);
  }
  return [ref, ankleY + flatH, false, ankleX, ankleY,
    toe[0], toe[1], heel[0], heel[1], toeAng];
}

// Bras en contre-balancement synchronisé sur la phase de foulée : à
// φ=0 le pied avant se pose devant, le bras avant est derrière ;
// cos(φ) pilote les deux bras en opposition exacte des jambes.
// Amplitude et flexion du coude croissent avec la vitesse (marche :
// balancement faible bras bas ; dash : coudes pliés façon sprinteur).
function counterSwingArms(pose, phase, speedK, element) {
  // Style de balancement par élément (vague 3) : feu pompe fort, eau
  // ondule, terre bras bas lourds, air ailes ouvertes, foudre bras tendus
  // qui claquent, glace bras quasi figés (glissade).
  const gait = (motionProfileOf(element) || {}).gait || { armAmp: 1, armBend: 1 };
  const amp = (6 + 14 * speedK) * gait.armAmp;
  const bend = speedK * gait.armBend;
  const c = Math.cos(phase);
  const wave = element === 'eau' ? Math.sin(phase) * 4
    : element === 'air' ? -6 - Math.abs(Math.sin(phase)) * 3
    : element === 'terre' ? 5 : 0;
  // Attaches asymétriques : épaule avant avancée et haute, épaule
  // arrière reculée et basse — les deux bras ne naissent pas du même
  // point, la silhouette garde deux lignes distinctes.
  const shF = [pose.chest[0] + 2.2, pose.chest[1] + 2.4];
  const shB = [pose.chest[0] - 2.2, pose.chest[1] + 4.4];
  return {
    armF: [shF,
      [shF[0] - amp * 0.55 * c - 8, shF[1] + 15 - bend * 4 + wave * 0.5],
      [shF[0] - amp * c + 7, shF[1] + 6 - bend * 7 + wave]],
    armB: [shB,
      [shB[0] + amp * 0.55 * c - 8, shB[1] + 15 - bend * 4 - wave * 0.5],
      [shB[0] + amp * c + 7, shB[1] + 10 - bend * 7 - wave]],
  };
}

// Colonne en courbe : bassin → torse → cou échantillonnés sur deux
// quadratiques de Bézier dont le point de contrôle dévie selon le lean et
// la vitesse — le dos se cambre/s'arrondit au lieu d'un segment droit.
function spinePoints(pose, localVx) {
  const curve = clamp(pose.lean * 26 + localVx * 0.014, -15, 15);
  const quad = (p0, pc, p1, tt) => {
    const a = (1 - tt) * (1 - tt);
    const b = 2 * (1 - tt) * tt;
    const c = tt * tt;
    return [a * p0[0] + b * pc[0] + c * p1[0], a * p0[1] + b * pc[1] + c * p1[1]];
  };
  const midTorso = [(pose.hip[0] + pose.chest[0]) / 2 + curve,
    (pose.hip[1] + pose.chest[1]) / 2];
  const midNeck = [(pose.chest[0] + pose.head[0]) / 2 + curve * 0.45,
    (pose.chest[1] + pose.head[1]) / 2];
  return [
    pose.hip,
    quad(pose.hip, midTorso, pose.chest, 0.36),
    quad(pose.hip, midTorso, pose.chest, 0.72),
    pose.chest,
    quad(pose.chest, midNeck, pose.head, 0.55),
  ];
}

// Rythme respiratoire par élément (rad/s) : la phase vit dans le cache et
// s'intègre avec dt, jamais remise à zéro au changement d'état.
const BREATH_RATE = { feu: 2.9, eau: 2.0, terre: 1.6, air: 2.4, foudre: 3.3, glace: 1.8 };

// Espaces négatifs forcés bras/torse (garde et course) : la main
// cible, puis le coude après IK, sont repoussés hors de l'axe du
// torse jusqu'à un écart de surface d'au moins 0,12 D (3,4 px)
// entre le bord du torse et le bord du bras. Sans cela les bras
// collés au torse disparaissent en silhouette pleine. Purement
// visuel : cibles de pose seulement, gameplay inchangé.
function armClearancePush(pose, pt, sideSign, thick, maxPush) {
  const A = pose.hip, B = pose.chest;
  const abx = B[0] - A[0], aby = B[1] - A[1];
  const abLen2 = abx * abx + aby * aby || 1;
  const k = clamp(((pt[0] - A[0]) * abx + (pt[1] - A[1]) * aby) / abLen2, 0, 1);
  const cx = A[0] + abx * k, cy = A[1] + aby * k;
  let dx = pt[0] - cx, dy = pt[1] - cy;
  let dist = Math.hypot(dx, dy);
  // Demi-largeur torse (~7,2*thick) + demi-bras (~3) + écart 0,12 D.
  const minDist = 7.2 * thick + 5.2 + 0.12 * HEAD_D; // +2,2 de marge (IK/blend reperdent ~2 px)
  if (dist >= minDist) return pt;
  if (dist < 0.01) { dx = sideSign; dy = 0.25; dist = Math.hypot(dx, dy); }
  // Direction biaisée vers le côté du bras : quand le point traverse
  // l'axe du torse, le point repoussé ne bascule pas d'un bord à
  // l'autre en une frame.
  let ux = dx / dist + sideSign * 0.85;
  let uy = dy / dist;
  const ul = Math.hypot(ux, uy) || 1;
  ux /= ul; uy /= ul;
  const push = Math.min(minDist - dist, maxPush);
  return [pt[0] + ux * push, pt[1] + uy * push];
}

// Raffinement v3 d'une pose brute : démarche proportionnelle à la
// vitesse et ancrée en appui, phase de foulée continue à travers
// saut/chute/atterrissage, inclinaison selon l'accélération, bras en
// contre-balancement de phase, respiration continue, IK quatre membres.
function refinePoseV3(pose, f, cache, dt) {
  const state = f.state || 'idle';
  const facing = f.facing < 0 ? -1 : 1;
  const vx = num(f.vx, 0);
  const localVx = vx * facing;
  const landing = clamp(num(f.landing, 0), 0, 1);

  // Accélération horizontale mesurée (monde, puis projetée sur le regard :
  // un retournement ne crée pas de pic fictif), lissée τ=0,07 s. Le
  // dash (vx instantanée) et le freinage/skid produisent un sursaut
  // d'inclinaison qui retombe, en plus de l'inclinaison de vitesse.
  if (cache.prevVxGait !== null && dt > 0) {
    const raw = clamp((vx - cache.prevVxGait) / dt * facing, -6000, 6000);
    cache.accelSmooth += (raw - cache.accelSmooth) * (1 - Math.exp(-dt / 0.07));
  } else if (dt > 0) {
    cache.accelSmooth = 0;
  }
  if (dt > 0 || cache.prevVxGait === null) cache.prevVxGait = vx;
  const accelLean = 0.15 * Math.tanh(cache.accelSmooth / 2400);
  cache.accelLean = accelLean;

  const loco = state === 'run' || state === 'jump' || state === 'fall';
  const gp = gaitParams(Math.abs(localVx));
  // Démarche par élément (vague 3) : amplitude, levée, duty factor et
  // asymétrie propres. L'ancrage du pied d'appui reste exact : la formule
  // de phase utilise les mêmes paramètres lissés du cache.
  const gaitProf = (motionProfileOf(f.element) || {}).gait;
  if (gaitProf) {
    gp.amplitude = clamp(gp.amplitude * gaitProf.amp, 11, 30);
    gp.lift = clamp(gp.lift * gaitProf.lift, 3, 36);
    gp.duty = clamp(gp.duty + gaitProf.duty, 0.26, 0.62);
    gp.asym = clamp(gp.asym * gaitProf.asym, 0.01, 0.3);
  }

  // Paramètres de démarche lissés (τ=0,10 s au sol) : l'amplitude suit la
  // vitesse sans saut quand elle change vite (dash, freinage). Reprise à
  // froid (phase nulle) : calage direct sur la vitesse du moment.
  if (cache.gaitAmp === null || cache.runPhase === null ||
      cache.gaitAsym == null || cache.gaitRunK == null) {
    cache.gaitAmp = gp.amplitude;
    cache.gaitDuty = gp.duty;
    cache.gaitLift = gp.lift;
    cache.gaitAsym = gp.asym;
    cache.gaitRunK = gp.runK;
  }
  const prevAmp = cache.gaitAmp;
  const prevDuty = cache.gaitDuty;
  const prevAsym = cache.gaitAsym;
  if (dt > 0 && (loco || state === 'idle' || state === 'crouch')) {
    const k = 1 - Math.exp(-dt / (state === 'run' ? 0.10 : 0.16));
    cache.gaitAmp += (gp.amplitude - cache.gaitAmp) * k;
    cache.gaitDuty += (gp.duty - cache.gaitDuty) * k;
    cache.gaitLift += (gp.lift - cache.gaitLift) * k;
    cache.gaitAsym += (gp.asym - cache.gaitAsym) * k;
    cache.gaitRunK += (gp.runK - cache.gaitRunK) * k;
  }
  const ampRate = dt > 0 ? (cache.gaitAmp - prevAmp) / dt : 0;
  const dutyRate = dt > 0 ? (cache.gaitDuty - prevDuty) / dt : 0;
  const asymRate = dt > 0 ? (cache.gaitAsym - prevAsym) / dt : 0;
  const amp = cache.gaitAmp;
  const duty = cache.gaitDuty;
  const asym = cache.gaitAsym;
  const runK = cache.gaitRunK;

  if (loco) {
    // Phase jamais remise à zéro entre course/saut/chute. À froid, la
    // phase initiale épouse la pose idle ±14 px : en marche uB≈0,5
    // (pied arrière en fin d'appui à -A, pied avant qui se pose à +A),
    // en dash uB=0,75·D (appui arrière, pied avant en oscillation
    // proche de sa pose) pour partir sans pop depuis l'arrêt.
    if (cache.runPhase === null) {
      cache.runPhase = TAU * lerp(0.5, duty * 0.75, gp.speedK) - Math.PI;
    }
    const speedK = gp.speedK;

    // Ancrage exact du pied d'appui même quand A, D et la hanche varient
    // pendant l'appui : dφ/dt corrige leurs dérivées pour le pied en
    // appui principal (le plus proche du milieu d'appui en double appui).
    let hipX = pose.hip[0];
    if (state === 'run') hipX = lerp(1, 4, speedK);
    const hipRate = (dt > 0 && cache.prevHipX !== null && state === 'run')
      ? (hipX - cache.prevHipX) / dt : 0;
    cache.prevHipX = state === 'run' ? hipX : null;

    if (dt > 0) {
      if (state === 'run') {
        const frac = (ph) => ((ph / TAU) % 1 + 1) % 1;
        let corr = hipRate;
        let best = null;
        for (const u of [frac(cache.runPhase), frac(cache.runPhase + Math.PI)]) {
          if (u < duty && (best === null || Math.abs(u - duty / 2) < Math.abs(best - duty / 2))) {
            best = u;
          }
        }
        if (best !== null) {
          // ref = A·(1 - asym - 2q) : dérivées partielles en A, D, asym.
          const qStance = best / duty;
          corr += ampRate * (1 - asym - 2 * qStance)
            + 2 * qStance * amp * dutyRate / duty
            - amp * asymRate;
        }
        cache.runPhase += dt * Math.PI * duty / amp * (localVx + corr);
      } else {
        // En l'air la foulée continue au ralenti (×0,62) dans le sens du
        // déplacement : à l'atterrissage, le pas reprend où il en était
        // par rapport à la distance parcourue, sans rupture de phase.
        // Saut quasi vertical : pédalage lent résiduel.
        const airRate = Math.abs(localVx) >= 30
          ? Math.PI * duty / amp * localVx * 0.62
          : 2.0 * (localVx < 0 ? -1 : 1);
        cache.runPhase += dt * airRate;
      }
    }
    const phase = cache.runPhase;
    const footF = gaitFoot(phase, amp, cache.gaitLift, duty, asym, runK);
    const footB = gaitFoot(phase + Math.PI, amp, cache.gaitLift, duty, asym, runK);

    if (state === 'run') {
      cache.airK += (0 - cache.airK) * (dt > 0 ? 1 - Math.exp(-dt / 0.07) : 0);
      // Posture marche droite -> sprint penché selon la vitesse,
      // plus le sursaut d'accélération. Hauteur du bassin selon les
      // 4 poses (gaitPelvis : bas au down/absorption, haut au
      // passing/vol, deux fois par cycle), portée par
      // hanche/torse/tête uniquement : pose.bob annulé et squash à 1,
      // sinon le pied d'appui flotterait/glisserait. Le cisaillement
      // lean est compensé sur cheville/talon/pointe pour que la
      // semelle en appui reste exactement ancrée au monde.
      const baseH = lerp(49, 43.4, speedK) + (gaitProf ? gaitProf.hipH : 0);
      const bobAmp = lerp(1.4, 2.4, runK);
      const pelvisOff = bobAmp * gaitPelvis(phase, runK);
      const hipH = baseH + pelvisOff;
      pose.hip = [hipX, -hipH];
      // Contre-rotation épaules/bassin : le torse pivote à l'opposé
      // des hanches, la tête reste au-dessus du pied porteur.
      const counter = Math.cos(phase);
      pose.chest = [lerp(3, 7, speedK) - counter * (0.8 + 1.2 * runK),
        lerp(-72, -69.5, speedK) - pelvisOff * 0.9];
      pose.head = [lerp(5, 10, speedK) - counter * 0.5,
        lerp(-85, -82, speedK) - pelvisOff * 0.85];
      pose.bob = 0;
      pose.squashX = 1;
      pose.squashY = 1;
      pose.lean = clamp(lerp(0.03, 0.31, speedK) + accelLean + (gaitProf ? gaitProf.lean : 0), -0.18, 0.44);
      // Pivot du bassin : les racines de hanche avancent/reculent et
      // montent/descendent en opposition (rotation transverse +
      // chute latérale du côté oscillant), amplitude croissante
      // avec la vitesse. La cheville cible ne bouge pas : l'ancrage
      // de la semelle est préservé, seule la géométrie du genou vit.
      const pivotX = 1 + 1.4 * runK;
      const pivotY = 0.7 + 0.9 * runK;
      const rootF = [hipX + 1 + pivotX * counter,
        -hipH + pivotY * Math.sin(phase - 0.4)];
      const rootB = [hipX - 1 - pivotX * counter,
        -hipH - pivotY * Math.sin(phase - 0.4)];
      const place = (foot) => {
        const lx = (x, y) => hipX + x - (-y) * pose.lean;
        return {
          ankle: [lx(foot[3], foot[4]), foot[4]],
          toe: [lx(foot[5], foot[6]), foot[6]],
          heel: [lx(foot[7], foot[8]), foot[8]],
        };
      };
      const pF = place(footF), pB = place(footB);
      pose.legF = ikLimb([rootF, [0, 0], pF.ankle], [1, 0.15], GAIT_LEG_SEG, 0.992);
      pose.legB = ikLimb([rootB, [0, 0], pB.ankle], [1, 0.15], GAIT_LEG_SEG, 0.992);
      pose.toeF = pF.toe; pose.heelF = pF.heel;
      pose.toeB = pB.toe; pose.heelB = pB.heel;
      const arms = counterSwingArms(pose, phase, speedK, f.element);
      pose.armF = arms.armF;
      pose.armB = arms.armB;
    } else {
      // Saut/chute : la pose aérienne de computePose est mélangée depuis
      // la pose de foulée (airK lissé, τ=0,09 s). Au décollage airK≈0 :
      // les jambes partent exactement de la foulée. En chute proche du
      // sol, airK retombe : les jambes se réalignent sur la foulée avant
      // le contact, l'atterrissage ne crée pas de pop de pose.
      let airTarget = state === 'jump' ? 0.8 : 0.55;
      if (state === 'fall') {
        const plat = platformBelow(num(f.x, 0), num(f.y, 0));
        const height = plat ? plat.height : 999;
        if (num(f.vy, 0) > 200 && height < 120) airTarget = 0.12;
        else if (height < 60) airTarget = 0.25;
      }
      if (dt > 0) cache.airK += (airTarget - cache.airK) * (1 - Math.exp(-dt / (state === 'jump' ? 0.13 : 0.09)));
      const k = smoother01(cache.airK);
      const airBase = 8 * k;
      // Même longueur de segment qu'au sol : la jambe ne change pas
      // de taille au décollage ni à l'atterrissage.
      const gaitLegF = [pose.hip[0] + footF[3], footF[4] * (1 - 0.4 * k) - airBase];
      const gaitLegB = [pose.hip[0] + footB[3], footB[4] * (1 - 0.4 * k) - airBase];
      pose.legF = ikLimb([[pose.hip[0] + 1, pose.hip[1]], [0, 0],
        lerpPt(gaitLegF, pose.legF[2], k)], [1, 0.15], GAIT_LEG_SEG, 0.992);
      pose.legB = ikLimb([[pose.hip[0] - 1, pose.hip[1]], [0, 0],
        lerpPt(gaitLegB, pose.legB[2], k)], [1, 0.15], GAIT_LEG_SEG, 0.992);
      // Pointe/talon : continuité depuis la foulée, pointe tendue
      // vers le bas en pleine phase aérienne.
      const airFoot = (foot, leg) => {
        const toeG = [pose.hip[0] + foot[5], foot[6] * (1 - 0.4 * k) - airBase];
        const heelG = [pose.hip[0] + foot[7], foot[8] * (1 - 0.4 * k) - airBase];
        return {
          toe: lerpPt(toeG, [leg[2][0] + 5, leg[2][1] + 4], k),
          heel: lerpPt(heelG, [leg[2][0] - 2.5, leg[2][1] + 1], k),
        };
      };
      const aF = airFoot(footF, pose.legF), aB = airFoot(footB, pose.legB);
      pose.toeF = aF.toe; pose.heelF = aF.heel;
      pose.toeB = aB.toe; pose.heelB = aB.heel;
      const arms = counterSwingArms(pose, phase, speedK, f.element);
      pose.armF = lerpLimb(arms.armF, pose.armF, k);
      pose.armB = lerpLimb(arms.armB, pose.armB, k);
      pose.lean = clamp(pose.lean + accelLean * 0.75, -0.3, 0.45);
    }
    // Signature d'élément en locomotion (vague 3) : course sans toucher
    // aux pieds ancrés ni au bob/squash, saut/chute pleine (X ouvert air,
    // bloc terre, ligne foudre, rigidité glace...).
    if (state === 'run') {
      applyStateSignature(pose, f, cache.breathPhase * 0.45, state, 0.65,
        { noFeet: true, noBob: true, noSquash: true });
    } else {
      applyStateSignature(pose, f, cache.breathPhase * 0.45, state, 1.05);
    }
  } else {
    cache.prevHipX = null;
    // Phase conservée à travers attaque/spécial/garde/idle bref (reprise
    // de course continue), réinitialisée après un idle prolongé ou une
    // réaction qui casse la locomotion.
    if (state === 'idle') {
      cache.idleTime += dt;
      if (cache.idleTime > 0.35) cache.runPhase = null;
    } else {
      cache.idleTime = 0;
    }
    if (state === 'hurt' || state === 'dead' || state === 'dodge' ||
        state === 'grabbed' || state === 'throw' || state === 'ult') {
      cache.runPhase = null;
      cache.airK = 0;
    }
    if ((state === 'idle' || state === 'shield') && dt > 0) {
      cache.airK += (0 - cache.airK) * (1 - Math.exp(-dt / 0.07));
    }
    if (state === 'idle' || state === 'shield') {
      pose.lean = clamp(pose.lean + accelLean * 0.55, -0.25, 0.35);
    }
    // Atterrissage en idle : l'écrasement horizontal ferait glisser les
    // pieds, l'écrasement vertical + chute de hanche portent la lecture.
    if (state === 'idle' && landing > 0.01) pose.squashX = 1;
    // Ramper accroupi (55 px/s max moteur) : phase intégrée dans le cache
    // comme la foulée, jamais remise à zéro. Pied en appui (62 % du
    // cycle) : sa position locale recule exactement à -vx, semelle fixe
    // dans le monde ; pied en oscillation : retour en smootherstep,
    // levée 4,5 px. Amplitude lissée par la vitesse (crawlK, τ=0,07 s) :
    // départ et arrêt sans pop, les pieds reviennent à leur appui de pose.
    // Mains au sol : shuffle en opposition du pied du même côté.
    // Segments figés sur la pose pleine (interpolés depuis debout pendant
    // la descente) : la jambe ne change pas de taille en rampant.
    if (state === 'crouch' && pose.crouch) {
      const ck = pose.crouch.k;
      const crawlTarget = clamp(Math.abs(localVx) / 55, 0, 1) * ck;
      if (dt > 0) {
        cache.crawlK += (crawlTarget - cache.crawlK) * (1 - Math.exp(-dt / 0.07));
        cache.crawlPhase += dt * Math.PI * 0.62 * localVx / 8.5;
      }
      const ampC = 8.5 * cache.crawlK;
      const shuffle = (phase, amp, liftAmp) => {
        const u = ((phase / TAU) % 1 + 1) % 1;
        if (u < 0.62) return [amp * (1 - 2 * u / 0.62), 0];
        const w = (u - 0.62) / 0.38;
        return [amp * (-1 + 2 * smoother01(w)), liftAmp * Math.sin(Math.PI * w)];
      };
      const segMix = (stand, full) => [
        lerp(stand[0], full[0], ck), lerp(stand[1], full[1], ck),
      ];
      // Appuis recentrés sous le bassin pendant le ramper : les chevilles
      // de pose pleine (arrière à -19..-24) sont en butée de portée IK
      // aux extrêmes du shuffle, la semelle glissait (mesuré 0,4 px/frame).
      const crawlLeg = (legKey, toeKey, heelKey, phase, segFull, centerX) => {
        const [off, lift] = shuffle(phase, ampC, 4.5 * cache.crawlK);
        const baseX = pose[legKey][2][0];
        const ankleX = lerp(baseX, centerX, cache.crawlK) + off;
        const ankle = [ankleX, pose[legKey][2][1] - lift];
        const seg = segMix([23.3, 22.6], segFull);
        pose[legKey] = solveIK(pose[legKey][0], ankle, seg[0], seg[1], [1, 0.15], 0.992);
        const dx = ankleX - baseX;
        if (pose[toeKey]) pose[toeKey] = [pose[toeKey][0] + dx, pose[toeKey][1] - lift];
        if (pose[heelKey]) pose[heelKey] = [pose[heelKey][0] + dx, pose[heelKey][1] - lift];
      };
      crawlLeg('legF', 'toeF', 'heelF', cache.crawlPhase, pose.crouch.segF, 13);
      crawlLeg('legB', 'toeB', 'heelB', cache.crawlPhase + Math.PI, pose.crouch.segB, -12.5);
      const crawlArm = (armKey, phase, segFull, centerOff) => {
        const [off, lift] = shuffle(phase, ampC * 0.62, 3 * cache.crawlK);
        const baseX = pose[armKey][2][0];
        const handX = lerp(baseX, pose[armKey][0][0] + centerOff, cache.crawlK) + off;
        const hand = [handX, pose[armKey][2][1] - lift];
        const seg = segMix([17, 13], segFull);
        pose[armKey] = solveIK(pose[armKey][0], hand, seg[0], seg[1], [-0.45, 1], 0.97);
      };
      if (pose.crouch.groundF) crawlArm('armF', cache.crawlPhase + Math.PI, pose.crouch.segArmF, 9);
      if (pose.crouch.groundB) crawlArm('armB', cache.crawlPhase, pose.crouch.segArmB, -9);
      // Balancement du bassin et du torse au rythme des appuis.
      const swayC = Math.sin(cache.crawlPhase * 2) * cache.crawlK;
      pose.hip[1] += swayC * 0.6;
      pose.chest[1] += swayC * 0.7;
      pose.head[1] += swayC * 0.6;
      pose.chest[0] += Math.cos(cache.crawlPhase) * 0.8 * cache.crawlK;
    } else if (dt > 0) {
      cache.crawlK += (0 - cache.crawlK) * (1 - Math.exp(-dt / 0.07));
    }
    // Genoux jamais verrouillés (portée 0,992) mais capables de se
    // tendre quasi droits : snap de coup de pied, jambe d'appui.
    pose.legF = ikLimb(pose.legF, [1, 0.15], null, 0.992);
    pose.legB = ikLimb(pose.legB, [1, 0.15], null, 0.992);
  }

  // Respiration/micro-balancement continus entre états (après la
  // locomotion : elle s'ajoute à la posture de foulée sans la déplacer).
  cache.breathPhase += dt * (BREATH_RATE[f.element] || 2.2);
  const calm = state === 'hurt' || state === 'dead' || state === 'dodge' || state === 'ult';
  if (!calm) {
    const ampBr = (state === 'attack' || state === 'special' || state === 'run') ? 0.35
      : state === 'crouch' ? 0.4 : 1; // accroupi : tête alignée hurtbox, mains au sol
    const br = Math.sin(cache.breathPhase + seedPhase(f));
    const sway = Math.sin(cache.breathPhase * 0.47 + seedPhase(f)) * 0.8 * ampBr;
    pose.chest[1] += br * 0.9 * ampBr;
    pose.chest[0] += sway * 0.6;
    pose.head[1] += br * 1.1 * ampBr;
    pose.head[0] += sway;
    pose.armF[2][1] += br * 1.4 * ampBr;
    pose.armB[2][1] -= br * 1.4 * ampBr;
  }

  // Regard : la tête s'oriente légèrement vers la direction de
  // déplacement et d'attaque, offset borné (±4 px), en plus du ressort
  // de tête appliqué ensuite sur la pose mélangée.
  {
    const anim = parseAnim(f, state);
    let gx = clamp(localVx / 900, -1, 1) * 3.2;
    let gy = clamp(num(f.vy, 0) / 1500, -1, 1) * 1.8;
    if (state === 'attack' || state === 'special' || state === 'grab' || state === 'throw') {
      gx += 2.4;
      if (anim.kind.includes('up')) gy -= 2.2;
      else if (anim.kind.includes('down')) gy += 2.0;
    }
    pose.gaze = [clamp(gx, -4, 4), clamp(gy, -3, 3)];
    pose.head[0] += pose.gaze[0];
    pose.head[1] += pose.gaze[1];
  }

  // Segment de pied par défaut (états sans angle de cheville
  // explicite) : semelle à plat sous la cheville, pointe en avant.
  for (const [leg, toeKey, heelKey] of [['legF', 'toeF', 'heelF'], ['legB', 'toeB', 'heelB']]) {
    const ankle = pose[leg][2];
    const soleY = Math.min(0, ankle[1] + 3.5);
    if (!pose[toeKey]) pose[toeKey] = [ankle[0] + 6, soleY];
    if (!pose[heelKey]) pose[heelKey] = [ankle[0] - 3.5, soleY];
  }

  // Bras : coude vers le bas-arrière, main sur la cible de la pose
  // (arc d'attaque, garde, charge, contre-balancement…) sans dépasser
  // la portée du bras. Attaches asymétriques (avant avancée/haute,
  // arrière reculée/basse), espaces négatifs forcés en garde et en
  // course, coude stabilisé par hystérésis sur la pose précédente.
  if (state !== 'dodge' && state !== 'dead') {
    const thick = bodyOf(f.element).thick;
    pose.armF[0] = [pose.armF[0][0] + 1.3, pose.armF[0][1] + 0.5];
    pose.armB[0] = [pose.armB[0][0] - 1.3, pose.armB[0][1] + 1.9];
    const guardOrRun = state === 'idle' || state === 'run';
    if (guardOrRun) {
      pose.armF[2] = armClearancePush(pose, pose.armF[2], 1, thick, 13);
      pose.armB[2] = armClearancePush(pose, pose.armB[2], -1, thick, 13);
    }
    const prevF = cache.lastPose && cache.lastPose.armF ? cache.lastPose.armF[1] : null;
    const prevB = cache.lastPose && cache.lastPose.armB ? cache.lastPose.armB[1] : null;
    if (guardOrRun) {
      // Longueurs de segments bornées en garde/course : dérivées
      // librement de la pose, elles gonflaient quand la cible main
      // était repoussée (espace négatif) et le coude partait loin
      // de l'axe en sautant d'une frame à l'autre. En attaque,
      // l'étirement du membre reste libre (emprise du coup).
      const boundedArm = (limb, prev) => solveIK(limb[0], limb[2],
        clamp(distPt(limb[0], limb[1]), 12, 19),
        clamp(distPt(limb[1], limb[2]), 10, 17),
        [-0.45, 1], 0.97, prev);
      pose.armF = boundedArm(pose.armF, prevF);
      pose.armB = boundedArm(pose.armB, prevB);
      // Coude stable : déplacement borné par frame en garde/course
      // (la cible main du contre-balancement traverse l'axe de
      // l'épaule et l'IK y amplifie le coude). Lissage dans le cache,
      // réinitialisé si l'écart est trop grand (transition d'état).
      if (!cache.elbowSmooth) cache.elbowSmooth = { armF: null, armB: null };
      for (const key of ['armF', 'armB']) {
        const prev = cache.elbowSmooth[key];
        const elbow = pose[key][1];
        if (prev && dt > 0) {
          const maxStep = 2.5 + 110 * dt;
          const dx = elbow[0] - prev[0], dy = elbow[1] - prev[1];
          const len = Math.hypot(dx, dy);
          if (len > maxStep) {
            pose[key][1] = [prev[0] + dx / len * maxStep,
              prev[1] + dy / len * maxStep];
          }
        }
      }
      pose.armF[1] = armClearancePush(pose, pose.armF[1], 1, thick, 11);
      pose.armB[1] = armClearancePush(pose, pose.armB[1], -1, thick, 11);
      cache.elbowSmooth.armF = [...pose.armF[1]];
      cache.elbowSmooth.armB = [...pose.armB[1]];
      pose.armF[2] = armClearancePush(pose, pose.armF[2], 1, thick, 10);
      pose.armB[2] = armClearancePush(pose, pose.armB[2], -1, thick, 10);
    } else {
      pose.armF = ikLimb(pose.armF, [-0.45, 1], null, 0.97, prevF);
      pose.armB = ikLimb(pose.armB, [-0.45, 1], null, 0.97, prevB);
    }
  }
  return pose;
}

// Tête sur ressort amorti : retard et léger overshoot vers la cible de la
// pose. k=170, ζ=0,68 (sous-amorti), intégration semi-implicite en
// sous-pas, écart borné pour que le cou ne se détache jamais visuellement.
function springHead(pose, cache, dt, stiff = false) {
  const target = pose.head;
  if (!cache.headPos || dt <= 0) {
    cache.headPos = [target[0], target[1]];
    cache.headVel = [0, 0];
    return pose;
  }
  // Suivi exact pendant les transitions d'accroupissement : la tête
  // parcourt ~42 px en 0,05-0,08 s, tout ressort la laisserait flotter
  // puis dépasser sous la hurtbox (mesuré : retard 8 px, dépassement
  // 5 px). La pose elle-même est eased, la tête reste solidaire du corps
  // le temps de la transition, puis le ressort reprend sans écart.
  if (stiff) {
    cache.headPos = [target[0], target[1]];
    cache.headVel = [0, 0];
    return pose;
  }
  const k = 170;
  const c = 2 * 0.68 * Math.sqrt(k);
  let remaining = Math.min(dt, 1 / 20);
  while (remaining > 0) {
    const h = Math.min(remaining, 1 / 240);
    const ax = k * (target[0] - cache.headPos[0]) - c * cache.headVel[0];
    const ay = k * (target[1] - cache.headPos[1]) - c * cache.headVel[1];
    cache.headVel[0] += ax * h;
    cache.headVel[1] += ay * h;
    cache.headPos[0] += cache.headVel[0] * h;
    cache.headPos[1] += cache.headVel[1] * h;
    remaining -= h;
  }
  const off = [cache.headPos[0] - target[0], cache.headPos[1] - target[1]];
  const offLen = Math.hypot(off[0], off[1]);
  if (offLen > 9) {
    cache.headPos = [target[0] + off[0] / offLen * 9, target[1] + off[1] / offLen * 9];
  }
  pose.head = [cache.headPos[0], cache.headPos[1]];
  return pose;
}

// Crochets de test numérique (IK, démarche, colonne) : purs, sans effet de bord.
export const __animTest = {
  solveIK, gaitFoot, gaitParams, gaitPelvis, spinePoints, blendDurationFor, strikeCurve, parseAnim, computePose,
  BLAST, CROUCH_POSES, MOTION_PROFILES, motionProfileOf, archetypeOf,
  gaitStateOf: (f) => {
    const c = renderCache.get(f);
    return c ? {
      phase: c.runPhase, amplitude: c.gaitAmp, duty: c.gaitDuty, lift: c.gaitLift,
      asym: c.gaitAsym, runK: c.gaitRunK,
      airK: c.airK, accelLean: c.accelLean, accelSmooth: c.accelSmooth,
      crawlPhase: c.crawlPhase, crawlK: c.crawlK,
    } : null;
  },
  lastPoseOf: (f) => {
    const c = renderCache.get(f);
    return c && c.lastPose ? JSON.parse(JSON.stringify(c.lastPose)) : null;
  },
  footAnchorOf: (f) => {
    const c = renderCache.get(f);
    return c && c.footAnchor
      ? { leg: c.footAnchor.leg, world: [...c.footAnchor.world], lastFootWorld: c.lastFootWorld && [...c.lastFootWorld] }
      : null;
  },
};

function seedPhase(f) { return f && f.playerIndex === 1 ? 1.7 : 0; }

// ---------------------------------------------------------------------------
// Animations v2 : transitions, silhouettes, statuts, bandeau, ombre, KO
// ---------------------------------------------------------------------------

// Cache de rendu par combattant (blend de poses + physique du bandeau).
// WeakMap : aucun état de gameplay n'est touché, rien à nettoyer.
const renderCache = new WeakMap();
function cacheOf(f) {
  let c = renderCache.get(f);
  if (!c) {
    c = {
      state: null, fromPose: null, blendStart: 0, blendDur: 0.08,
      lastPose: null, lastTime: null, tails: null,
      prevVx: 0, prevVy: 0,
      // v3 : phase de démarche intégrée, respiration continue, ressort de tête.
      runPhase: null, breathPhase: 0, headPos: null, headVel: [0, 0],
      prevX: null, prevY: null,
      // v3 passe 2 : phase d'attaque, ancre de pied, membres précédents (smear).
      phase: null, footAnchor: null, lastFootWorld: null, prevLimbs: null,
      // fluidité mouvement : démarche lissée, accélération, blend ancré.
      gaitAmp: null, gaitDuty: null, gaitLift: null, gaitAsym: null, gaitRunK: null,
      airK: 0, idleTime: 0,
      // accroupissement : phase de ramper intégrée + amplitude lissée.
      crawlPhase: 0, crawlK: 0,
      prevVxGait: null, prevHipX: null, accelSmooth: 0, accelLean: 0,
      blendFromState: null, blendX: 0, blendY: 0, blendAnchorLeg: 'legB',
      lastDrawX: null, lastDrawY: null,
    };
    renderCache.set(f, c);
  }
  return c;
}

const lerpPt = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
const lerpLimb = (a, b, k) => a.map((p, i) => lerpPt(p, b[i], k));
// Mélange deux poses. Swoosh et orbe viennent toujours de la pose cible :
// la frappe n'est jamais retardée par la transition du corps.
function blendPose(a, b, k, legK) {
  if (!a || k >= 1) return b;
  return {
    bob: lerp(a.bob, b.bob, k),
    roll: lerp(a.roll, b.roll, k),
    squashX: lerp(a.squashX, b.squashX, k),
    squashY: lerp(a.squashY, b.squashY, k),
    lean: lerp(a.lean, b.lean, k),
    hip: lerpPt(a.hip, b.hip, k),
    chest: lerpPt(a.chest, b.chest, k),
    head: lerpPt(a.head, b.head, k),
    armF: lerpLimb(a.armF, b.armF, k),
    armB: lerpLimb(a.armB, b.armB, k),
    legF: lerpLimb(a.legF, b.legF, legK ? legK.legF : k),
    legB: lerpLimb(a.legB, b.legB, legK ? legK.legB : k),
    toeF: a.toeF && b.toeF ? lerpPt(a.toeF, b.toeF, legK ? legK.legF : k) : (b.toeF || a.toeF),
    toeB: a.toeB && b.toeB ? lerpPt(a.toeB, b.toeB, legK ? legK.legB : k) : (b.toeB || a.toeB),
    heelF: a.heelF && b.heelF ? lerpPt(a.heelF, b.heelF, legK ? legK.legF : k) : (b.heelF || a.heelF),
    heelB: a.heelB && b.heelB ? lerpPt(a.heelB, b.heelB, legK ? legK.legB : k) : (b.heelB || a.heelB),
    swoosh: b.swoosh,
    orb: b.orb,
    crystals: b.crystals,
    fx: b.fx,
    visualRoot: b.visualRoot,
    leadLimb: b.leadLimb,
    profileTau: b.profileTau,
    aura: lerp(a.aura, b.aura, k),
    gaze: b.gaze ? lerpPt(a.gaze || [0, 0], b.gaze, k) : (a.gaze || [0, 0]),
  };
}

// Durée de blend différenciée selon la transition (revues externes) :
// idle↔course 0,07 s, vers saut/chute 0,04 s, startup d'attaque 0,03 s
// max (la frappe n'est jamais retardée), recovery 0,10 s (sortie
// d'attaque ou entrée en phase recovery), hurt 0,05 s. Les réactions
// dead/dodge/grabbed/throw restent immédiates (gérées par l'appelant).
function blendDurationFor(from, to, fromPhase, toPhase, kind = '') {
  const atk = (s) => s === 'attack' || s === 'special' || s === 'ult' || s === 'grab';
  if (to === 'hurt') return 0.05;
  if (atk(to) && toPhase === 'startup') {
    // Attaque bas au sol : le corps descend dans le balayage plié (ou se
    // déplie depuis l'accroupi), blend étalé sur le startup (0,10 s min
    // moteur) sans jamais déborder sur la fenêtre active.
    if (String(kind).includes('down') &&
        (from === 'idle' || from === 'run' || from === 'crouch' || from === 'shield')) {
      return 0.10;
    }
    return 0.03;
  }
  if (atk(to) && toPhase === 'active' && fromPhase === 'startup') return 0;
  if (atk(to) && toPhase === 'recovery') return 0.10;
  // Accroupissement : crouchAmount moteur pilote déjà la descente depuis
  // l'arrêt (blend 0, sinon double lissage et tête en retard sur la
  // hurtbox) ; depuis la course/chute, blend sur le freinage/atterrissage.
  // Relevé : blend sur la durée de sortie moteur (0,05 s) ou un peu plus
  // vers la course, pied ancré (blend locomotion).
  if (to === 'crouch') {
    if (from === 'run' || from === 'fall' || from === 'jump') return 0.08;
    if (from === 'idle' || from === 'shield' || from === null) return 0;
    return 0.10;
  }
  if (from === 'crouch') {
    if (to === 'idle' || to === 'shield') return 0.07;
    if (to === 'run') return 0.08;
    return 0.07;
  }
  if (atk(from) && !atk(to)) return 0.10; // recovery vers idle/course…
  // Locomotion : blends plus longs en smootherstep (dérivée nulle aux
  // bouts) + pieds de la pose source ancrés au monde pendant le blend,
  // la phase de foulée étant par ailleurs continue (refinePoseV3).
  if (from === 'jump' && to === 'fall') return 0.12;
  if (from === 'run' && (to === 'jump' || to === 'fall')) return 0.11;
  if (from === 'fall' && (to === 'run' || to === 'idle')) return 0.08;
  if (to === 'jump' || to === 'fall') return 0.06;
  if (from === 'idle' && to === 'run') return 0.12;
  if (from === 'run' && to === 'idle') return 0.09;
  if (to === 'shield' || to === 'grab') return 0.05;
  return 0.07;
}

// Ancrage de pied : pendant une attaque au sol ou un atterrissage, le
// pied d'appui est verrouillé en coordonnées monde ; la hanche s'adapte
// via l'IK de la jambe. Décrochage propre quand l'écart entre le pied
// de la pose et l'ancre dépasse 14 px (le pied fait alors un pas et se
// replante). Évite le glissement du pied d'appui pendant les lunges et
// l'écrasement d'atterrissage.
const FOOT_ANCHOR_MAX_GAP = 14;
function poseWorldOf(pose, x, y, facing, pt) {
  const px = pt[0] * pose.squashX + (-pt[1]) * pose.lean;
  const py = pt[1] * pose.squashY + pose.bob;
  return [x + px * facing, y + py];
}
function poseLocalOf(pose, x, y, facing, w) {
  const px = (w[0] - x) / facing;
  const py = w[1] - y - pose.bob;
  const ly = py / (pose.squashY || 1);
  const lx = (px - (-ly) * pose.lean) / (pose.squashX || 1);
  return [lx, ly];
}
function applyFootAnchor(pose, f, cache, x, y, facing, state) {
  const grounded = f.onGround === true || clamp(num(f.landing, 0), 0, 1) > 0.01;
  const eligible = grounded && !pose.roll &&
    (state === 'attack' || state === 'special' || state === 'grab' ||
     state === 'throw' || state === 'shield' || state === 'idle');
  if (!eligible) {
    cache.footAnchor = null;
    cache.lastFootWorld = null;
    return pose;
  }
  if (!cache.footAnchor) {
    // Pied d'appui : le plus bas (y local le plus grand), arrière à égalité.
    const leg = pose.legB[2][1] >= pose.legF[2][1] - 6 ? 'legB' : 'legF';
    cache.footAnchor = { leg, world: poseWorldOf(pose, x, y, facing, pose[leg][2]) };
  }
  const anchor = cache.footAnchor;
  const footWorld = poseWorldOf(pose, x, y, facing, pose[anchor.leg][2]);
  const gap = Math.hypot(footWorld[0] - anchor.world[0], footWorld[1] - anchor.world[1]);
  if (gap > FOOT_ANCHOR_MAX_GAP) {
    // Décrochage : le pied se replante à sa position actuelle (un pas).
    anchor.world = footWorld;
    cache.lastFootWorld = footWorld;
    return pose;
  }
  const desired = poseLocalOf(pose, x, y, facing, anchor.world);
  // La hanche suit légèrement l'ancre, l'IK fait le reste.
  const shiftX = clamp((desired[0] - pose[anchor.leg][2][0]) * 0.22, -3, 3);
  pose.hip[0] += shiftX;
  pose.chest[0] += shiftX * 0.6;
  const root = [pose[anchor.leg][0][0] + shiftX, pose[anchor.leg][0][1]];
  const prevAnkle = pose[anchor.leg][2];
  // Segment dimensionné sur la hauteur de hanche : jambe d'appui
  // pliée sous le poids debout comme accroupi, sans squat profond.
  const anchorSeg = clamp(0.52 * Math.abs(root[1]), 19, GAIT_LEG_SEG);
  pose[anchor.leg] = ikLimb([root, [0, 0], desired], [1, 0.15], anchorSeg, 0.992);
  // La semelle suit la cheville ancrée (pied planté = poids).
  const dAnkle = [pose[anchor.leg][2][0] - prevAnkle[0],
    pose[anchor.leg][2][1] - prevAnkle[1]];
  for (const key of anchor.leg === 'legF' ? ['toeF', 'heelF'] : ['toeB', 'heelB']) {
    if (pose[key]) pose[key] = [pose[key][0] + dAnkle[0], pose[key][1] + dAnkle[1]];
  }
  cache.lastFootWorld = poseWorldOf(pose, x, y, facing, pose[anchor.leg][2]);
  return pose;
}

// Posture signature par élément : lisible même en miroir et sans la couleur.
// Accroupi (crouchK > 0), les offsets verticaux sont amortis : la tête
// doit rester alignée sur le sommet de hurtbox 54 px et les appuis au
// sol, l'identité passe alors par la pose accroupie elle-même.
function applyElementPosture(pose, f, time, crouchK = 0) {
  const vK = 1 - clamp(crouchK, 0, 1) * 0.85;
  switch (f.element) {
    case 'feu': // penché en avant, agressif, garde haute vive
      pose.lean += 0.05; pose.chest[0] += 3; pose.head[0] += 2;
      break;
    case 'eau': // souple, ondulation lente
      pose.bob += Math.sin(time * 2.6 + seedPhase(f)) * 1.1 * vK;
      pose.lean -= 0.012;
      break;
    case 'terre': // massif, bas sur les appuis, garde basse ancrée
      pose.squashX *= 1.07; pose.hip[1] += 3 * vK; pose.chest[1] += 2 * vK;
      pose.lean -= 0.02;
      break;
    case 'air': // léger, presque en lévitation, garde ouverte
      pose.squashX *= 0.93; pose.bob -= 2.2 * vK; pose.lean += 0.025;
      break;
    case 'foudre': // tendu, prêt à partir
      pose.lean += 0.022; pose.head[0] += 1.5;
      break;
    case 'glace': // droit, haut, impassible, garde symétrique
      pose.lean -= 0.03; pose.head[1] -= 2 * vK; pose.chest[1] -= 1.5 * vK;
      break;
    default:
      break;
  }
  return pose;
}

// Accessoire dorsal (derrière le corps) : formes pleines deux tons
// cerclées d'encre, jamais de lavis translucide qui masque le corps.
// aile d'air, nageoire d'eau, plaque de terre ; feu/foudre/glace
// portent leur identité en crête.
function drawElementBack(ctx, element, chest, facing, cols, t) {
  ctx.save();
  ctx.lineJoin = 'round';
  const bx = chest[0] - facing * 5;
  const by = chest[1] + 2;
  const outlined = (fill) => {
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.8);
    ctx.lineWidth = 1.8;
    ctx.stroke();
  };
  if (element === 'air') {
    for (let i = 0; i < 3; i++) {
      const flap = Math.sin(t * 7 + i * 0.9) * 4;
      ctx.beginPath();
      ctx.moveTo(bx, by + i * 5);
      ctx.quadraticCurveTo(bx - facing * (16 + i * 2), by - 10 + i * 7 + flap,
        bx - facing * (27 - i * 4), by + 1 + i * 8 + flap);
      ctx.quadraticCurveTo(bx - facing * 11, by + 7 + i * 5, bx, by + 6 + i * 5);
      ctx.closePath();
      outlined(cols.color);
    }
  } else if (element === 'eau') {
    ctx.beginPath();
    ctx.moveTo(bx, by - 13);
    ctx.quadraticCurveTo(bx - facing * 17, by - 5 + Math.sin(t * 5) * 3, bx - facing * 15, by + 11);
    ctx.quadraticCurveTo(bx - facing * 6, by + 6, bx, by + 14);
    ctx.closePath();
    outlined(cols.color);
    ctx.strokeStyle = cols.color2;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(bx - facing * 3, by - 8);
    ctx.quadraticCurveTo(bx - facing * 12, by, bx - facing * 10, by + 9);
    ctx.stroke();
  } else if (element === 'terre') {
    ctx.beginPath();
    ctx.moveTo(bx + facing * 4, by - 14);
    ctx.lineTo(bx - facing * 12, by - 20);
    ctx.lineTo(bx - facing * 17, by - 2);
    ctx.lineTo(bx - facing * 10, by + 16);
    ctx.lineTo(bx + facing * 5, by + 12);
    ctx.closePath();
    outlined(INK);
    ctx.strokeStyle = cols.color;
    ctx.lineWidth = 2;
    line(ctx, bx - facing * 10, by - 12, bx - facing * 4, by + 8);
  }
  ctx.restore();
}

// Crête de tête par élément (devant le disque de tête, sous le bandeau
// frontal) : aplats deux tons cerclés, silhouette lisible en miroir.
function drawElementCrest(ctx, element, head, facing, cols, t) {
  ctx.save();
  ctx.translate(head[0], head[1]); ctx.scale(0.72, 0.72); ctx.translate(-head[0], -head[1]);
  ctx.lineJoin = 'round';
  const hx = head[0];
  const hy = head[1] - 11;
  const outlined = (fill) => {
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.85);
    ctx.lineWidth = 2;
    ctx.stroke();
  };
  if (element === 'feu') {
    for (let i = -1; i <= 1; i++) {
      const sway = Math.sin(t * 11 + i * 2.1) * 2.4;
      const h = 14 - Math.abs(i) * 3.5;
      ctx.beginPath();
      ctx.moveTo(hx + i * 6 - 4.4, hy + 2);
      ctx.quadraticCurveTo(hx + i * 6 + sway - facing * 2, hy - h * 0.6,
        hx + i * 6 + sway - facing * 5, hy - h);
      ctx.quadraticCurveTo(hx + i * 6 + 4.4, hy - h * 0.35, hx + i * 6 + 4.4, hy + 2);
      ctx.closePath();
      outlined(i === 0 ? cols.color2 : cols.color);
    }
  } else if (element === 'glace') {
    for (const [dx, h, tilt] of [[-7, 13, -0.35], [0, 19, 0], [7, 14, 0.35]]) {
      ctx.beginPath();
      ctx.moveTo(hx + dx - 3.6, hy + 2);
      ctx.lineTo(hx + dx + tilt * h, hy - h);
      ctx.lineTo(hx + dx + 3.6, hy + 2);
      ctx.closePath();
      outlined(dx === 0 ? cols.color2 : cols.color);
    }
  } else if (element === 'foudre') {
    ctx.beginPath();
    ctx.moveTo(hx + facing * 3, hy - 21);
    ctx.lineTo(hx - facing * 6, hy - 7);
    ctx.lineTo(hx - facing * 1, hy - 7);
    ctx.lineTo(hx - facing * 5, hy + 3);
    ctx.lineTo(hx + facing * 7, hy - 10);
    ctx.lineTo(hx + facing * 2, hy - 10);
    ctx.closePath();
    outlined(cols.color2);
  } else if (element === 'air') {
    // Plumes pleines effilées vers l'arrière.
    for (let i = 0; i < 2; i++) {
      const sway = Math.sin(t * 6 + i * 1.7) * 2.6;
      solidLimb(ctx,
        [[hx - facing * 2, hy + 1],
         [hx - facing * (9 + i * 4), hy - 9 - i * 3 + sway],
         [hx - facing * (18 + i * 6), hy - 5 - i * 6 + sway]],
        [5.5, 4.4, 1.6], i ? cols.color : cols.color2, rgba(INK, 0.7));
    }
  } else if (element === 'eau') {
    const bobY = Math.sin(t * 4.4) * 1.8;
    ctx.beginPath();
    ctx.moveTo(hx, hy - 17 + bobY);
    ctx.quadraticCurveTo(hx + 6.4, hy - 7 + bobY, hx + 5.4, hy - 2 + bobY);
    ctx.quadraticCurveTo(hx + 4.4, hy + 3.4 + bobY, hx, hy + 3.4 + bobY);
    ctx.quadraticCurveTo(hx - 4.4, hy + 3.4 + bobY, hx - 5.4, hy - 2 + bobY);
    ctx.quadraticCurveTo(hx - 6.4, hy - 7 + bobY, hx, hy - 17 + bobY);
    ctx.closePath();
    outlined(cols.color2);
    ctx.fillStyle = CREAM;
    ctx.beginPath();
    ctx.arc(hx - 1.8, hy - 4 + bobY, 1.7, 0, TAU);
    ctx.fill();
  } else if (element === 'terre') {
    ctx.beginPath();
    ctx.moveTo(hx - 10, hy + 3);
    ctx.lineTo(hx - 7, hy - 6);
    ctx.lineTo(hx - 1, hy - 9.5);
    ctx.lineTo(hx + 6, hy - 7);
    ctx.lineTo(hx + 10, hy + 3);
    ctx.closePath();
    outlined(mix(cols.color, INK, 0.2));
  }
  ctx.restore();
}

// Épaulières de terre (seul élément à porter une armure visible) :
// masses noires pleines bordées de la couleur élément.
function drawElementShoulders(ctx, element, chest, facing, cols) {
  if (element !== 'terre') return;
  ctx.save();
  ctx.lineJoin = 'round';
  for (const s of [1, -1]) {
    const cx = chest[0] + facing * s * 6;
    const cy = chest[1] - 2;
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy + 4);
    ctx.lineTo(cx - 5, cy - 5);
    ctx.lineTo(cx + 3, cy - 7.5);
    ctx.lineTo(cx + 8.5, cy - 1);
    ctx.lineTo(cx + 6, cy + 5);
    ctx.closePath();
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.strokeStyle = cols.color;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
  ctx.restore();
}

// Forme de traînée d'éjection par élément, au point (gx, gy).
function drawTrailShape(ctx, element, gx, gy, ux, uy, size, cols, alpha, t, i) {
  ctx.save();
  ctx.translate(gx, gy);
  ctx.rotate(Math.atan2(uy, ux));
  if (element === 'feu') {
    ctx.fillStyle = rgba(cols.color, alpha);
    ctx.beginPath();
    ctx.moveTo(size * 1.1, 0);
    ctx.quadraticCurveTo(-size * 0.4, -size * 0.85, -size * 1.7, Math.sin(t * 17 + i * 2.3) * size * 0.3);
    ctx.quadraticCurveTo(-size * 0.4, size * 0.85, size * 1.1, 0);
    ctx.fill();
  } else if (element === 'eau') {
    ctx.strokeStyle = rgba(cols.color2, alpha + 0.15);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.72, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = rgba(cols.color, alpha * 0.6);
    ctx.beginPath();
    ctx.arc(size * 0.2, -size * 0.2, size * 0.2, 0, TAU);
    ctx.fill();
  } else if (element === 'terre') {
    ctx.rotate(i * 0.7 + t * 3);
    ctx.fillStyle = rgba(cols.color, alpha + 0.1);
    ctx.fillRect(-size * 0.62, -size * 0.62, size * 1.24, size * 1.24);
  } else if (element === 'air') {
    ctx.strokeStyle = rgba(cols.color2, alpha + 0.2);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(-size * 0.3, 0, size * 1.05, -1.15, 1.15);
    ctx.stroke();
  } else if (element === 'foudre') {
    ctx.strokeStyle = rgba(cols.color2, alpha + 0.25);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-size * 1.5, size * 0.5);
    ctx.lineTo(-size * 0.4, -size * 0.55);
    ctx.lineTo(size * 0.25, size * 0.1);
    ctx.lineTo(size * 1.5, -size * 0.5);
    ctx.stroke();
  } else if (element === 'glace') {
    ctx.fillStyle = rgba(cols.color, alpha + 0.12);
    ctx.beginPath();
    ctx.moveTo(size * 1.25, 0);
    ctx.lineTo(0, -size * 0.62);
    ctx.lineTo(-size * 1.25, 0);
    ctx.lineTo(0, size * 0.62);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// Valeur de statut : nombre de secondes restantes ou booléen.
function statusValue(f, ...keys) {
  for (const k of keys) {
    const v = f[k];
    if (v === true) return 1;
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
  }
  return 0;
}

// Traînée du ralenti : silhouettes bleutées en retard + gouttes qui tombent.
function drawSlowTrail(ctx, f, hip, head, facing, t) {
  const vx = num(f.vx, 0);
  const dir = Math.abs(vx) > 30 ? Math.sign(vx) : facing;
  ctx.save();
  for (let i = 3; i >= 1; i--) {
    const off = -dir * i * 13;
    ctx.strokeStyle = `rgba(39,65,86,${0.34 - i * 0.07})`;
    ctx.lineWidth = 6.5 - i * 1.1;
    line(ctx, hip[0] + off, hip[1], head[0] + off, head[1]);
    ctx.beginPath();
    ctx.arc(head[0] + off, head[1], 11 - i * 1.4, 0, TAU);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(39,65,86,0.85)';
  for (let i = 0; i < 7; i++) {
    const phase = (t * 0.9 + hash(i * 211)) % 1;
    const dx = hip[0] + (hash(i * 223) - 0.5) * 46 - dir * phase * 16;
    const dy = head[1] - 6 + phase * 82;
    ctx.beginPath();
    ctx.moveTo(dx, dy - 5);
    ctx.quadraticCurveTo(dx + 3.2, dy + 2, dx, dy + 4.6);
    ctx.quadraticCurveTo(dx - 3.2, dy + 2, dx, dy - 5);
    ctx.fill();
  }
  ctx.restore();
}

// Statuts sur le corps, dessinés après le personnage : brûlure, gel, étourdissement.
function drawStatusOverlay(ctx, f, x, y, head, t, burn, frozen, stun) {
  if (burn > 0) {
    const k = clamp(burn / 1.6, 0.35, 1);
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 8; i++) {
      const fx = x + (i % 2 ? -17 : 17) + Math.sin(t * 13 + i * 2.4) * 5;
      const fy = y - 6 - hash(i * 79) * 66;
      const fh = (13 + 9 * Math.sin(t * 19 + i * 3.1)) * k;
      ctx.fillStyle = rgba(i % 2 ? '#e07840' : '#c73e1d', 0.85 * k);
      ctx.beginPath();
      ctx.moveTo(fx - 5.5, fy);
      ctx.quadraticCurveTo(fx + Math.sin(t * 15 + i) * 3, fy - fh, fx + 5.5, fy);
      ctx.closePath();
      ctx.fill();
    }
    // Braises qui montent.
    ctx.fillStyle = 'rgba(224,120,64,0.9)';
    for (let i = 0; i < 9; i++) {
      const phase = (t * (0.8 + hash(i * 227) * 0.7) + hash(i * 229)) % 1;
      const ex = x + (hash(i * 233) - 0.5) * 44 + Math.sin(t * 9 + i * 2.7) * 5;
      const ey = y - 8 - phase * 104;
      ctx.globalAlpha = (1 - phase) * k;
      ctx.beginPath();
      ctx.arc(ex, ey, 1.6 + hash(i * 239) * 2.2, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  if (frozen > 0) {
    ctx.save();
    // Bloc de glace facetté autour du corps.
    const pts = [
      [x - 24, y + 2], [x - 29, y - 44], [x - 19, y - 92], [x - 6, y - 112],
      [x + 10, y - 108], [x + 24, y - 84], [x + 29, y - 38], [x + 22, y + 2],
    ];
    const grad = rgba('#3d7ea6', 0.29); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.strokeStyle = 'rgba(39,65,86,0.75)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Facettes + fissures qui s'étendent avec le temps.
    ctx.strokeStyle = rgba(CREAM, 0.65);
    ctx.lineWidth = 1.4;
    line(ctx, x - 19, y - 92, x - 2, y - 52);
    line(ctx, x - 2, y - 52, x - 14, y - 16);
    line(ctx, x + 10, y - 108, x + 4, y - 60);
    line(ctx, x + 4, y - 60, x + 17, y - 24);
    line(ctx, x - 2, y - 52, x + 4, y - 60);
    const crackK = clamp(1 - frozen / 1.2, 0.15, 1);
    ctx.strokeStyle = 'rgba(19,18,16,0.6)';
    ctx.lineWidth = 1.6;
    line(ctx, x - 8, y - 100, x - 8 + 20 * crackK, y - 100 + 34 * crackK);
    line(ctx, x + 14, y - 78, x + 14 - 18 * crackK, y - 78 + 28 * crackK);
    // Éclats de givre au sommet.
    ctx.fillStyle = rgba('#9cc8de', 0.95);
    for (let i = 0; i < 5; i++) {
      const sx = x - 16 + i * 8;
      const sh = 7 + hash(i * 241) * 9;
      ctx.beginPath();
      ctx.moveTo(sx - 3.4, y - 104);
      ctx.lineTo(sx, y - 104 - sh);
      ctx.lineTo(sx + 3.4, y - 104);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  if (num(f.wet, 0) > 0) {
    // Mouillé : gouttelettes bleues qui tombent du corps.
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 9; i++) {
      const phase = (t * (0.9 + hash(i * 251) * 0.6) + hash(i * 257)) % 1;
      const dx = x + (hash(i * 263) - 0.5) * 40;
      const dy = y - 92 + phase * 92;
      ctx.fillStyle = `rgba(39,65,86,${0.85 * (1 - phase)})`;
      ctx.beginPath();
      ctx.ellipse(dx, dy, 2.2, 3.6, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  if (num(f.marked, 0) > 0) {
    // Marqué : anneau électrique jaune + étincelles autour du torse.
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = 'rgba(184,134,11,0.95)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(x, y - 52, 30, 44, 0, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(184,134,11,0.95)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const a = t * 3.2 + i * (TAU / 4);
      const sx = x + Math.cos(a) * 30;
      const sy = y - 52 + Math.sin(a) * 44;
      line(ctx, sx, sy, sx + (hash(Math.floor(t * 24) + i * 31) - 0.5) * 16,
        sy + (hash(Math.floor(t * 24) + i * 37) - 0.5) * 16);
    }
    ctx.restore();
  }
  if (stun > 0) {
    // Étoiles qui tournent autour de la tête.
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 4; i++) {
      const a = t * 4.6 + (i / 4) * TAU;
      const sx = head[0] + Math.cos(a) * 21;
      const sy = head[1] - 13 + Math.sin(a) * 6.5;
      const s = 4.6 + Math.sin(t * 9 + i * 2.2) * 1.1;
      ctx.fillStyle = 'rgba(201,151,0,0.95)';
      ctx.beginPath();
      ctx.moveTo(sx, sy - s);
      ctx.lineTo(sx + s * 0.3, sy - s * 0.3);
      ctx.lineTo(sx + s, sy);
      ctx.lineTo(sx + s * 0.3, sy + s * 0.3);
      ctx.lineTo(sx, sy + s);
      ctx.lineTo(sx - s * 0.3, sy + s * 0.3);
      ctx.lineTo(sx - s, sy);
      ctx.lineTo(sx - s * 0.3, sy - s * 0.3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

// Plateforme la plus proche sous les pieds (pour l'ombre portée).
function platformBelow(x, y) {
  let best = null;
  const consider = (left, right, top) => {
    if (x < left - 6 || x > right + 6) return;
    if (top < y - 4) return; // plateforme au-dessus des pieds : ignorée
    if (!best || top < best.top) best = { top, height: Math.max(0, top - y) };
  };
  consider(MAIN.left, MAIN.right, MAIN.top);
  for (const p of THIN_PLATFORMS) consider(p.x, p.x + p.w, p.y);
  return best;
}

function drawDynamicShadow(ctx, x, y, alpha) {
  const plat = platformBelow(x, y);
  if (!plat) return;
  const k = clamp(plat.height / 430, 0, 1);
  const rx = lerp(31, 12, k);
  const a = alpha * lerp(0.46, 0.07, k);
  if (a < 0.015) return;
  const sx = x + plat.height * 0.07; // lumière légèrement décalée
  ctx.save();
  for (const [scale, mul] of [[1.35, 0.45], [1, 0.75], [0.68, 1]]) {
    ctx.fillStyle = `rgba(19,18,16,${a * mul})`;
    ctx.beginPath();
    ctx.ellipse(sx, plat.top + 6, rx * scale, rx * 0.24 * scale, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// Bandeau : nœud arrière, deux pans rubans simulés en Verlet
// (gravité, vent relatif, inertie). Longueurs 1,08 D et 0,78 D
// (écart ~28 %, D = diamètre de tête 28 px) multipliées par le
// gabarit d'élément : pans longs feu/air/eau, courts terre/glace.
const TAIL_LENGTHS = [30, 21.5];
function tailSegLens(element) {
  const k = bodyOf(element).tail;
  return TAIL_LENGTHS.map((len) => (len * k) / 4);
}
function resetTails(cache, head, facing, element) {
  const segLens = tailSegLens(element);
  const ax = head[0] - facing * 12.5;
  const ay = head[1] - 4.5;
  cache.tails = segLens.map((seg, ti) => [0, 1, 2, 3, 4].map((i) => ({
    x: ax - facing * i * seg * 0.92,
    y: ay + i * i * 1.5 + ti * 2,
    px: ax - facing * i * seg * 0.92,
    py: ay + i * i * 1.5 + ti * 2,
  })));
}
function updateAndDrawBandana(ctx, cache, f, head, facing, accent, dt) {
  const knot = [head[0] - facing * 12.5, head[1] - 4.5];
  const anchors = [knot, knot];
  const segLens = tailSegLens(f.element);
  if (!cache.tails) resetTails(cache, head, facing, f.element);
  const anchorDist = Math.hypot(cache.tails[0][0].x - knot[0], cache.tails[0][0].y - knot[1]);
  if (anchorDist > 150) resetTails(cache, head, facing, f.element); // téléportation / réapparition

  const vx = num(f.vx, 0);
  const vy = num(f.vy, 0);
  // Secondary motion par élément : eau/air flottants et retardés, terre/
  // glace lourds et raides, feu vif, foudre claquant.
  const tail = (motionProfileOf(f.element) || {}).bandana
    || { damp: 0.86, grav: 1, wind: 1 };
  if (dt > 0.0005) {
    const h = clamp(dt, 0, 0.033);
    const axFighter = clamp((vx - cache.prevVx) / h, -4200, 4200);
    const ayFighter = clamp((vy - cache.prevVy) / h, -4200, 4200);
    const steps = 2;
    const sh = h / steps;
    for (let s = 0; s < steps; s++) {
      cache.tails.forEach((tailPts, ti) => {
        tailPts[0].x = anchors[ti][0];
        tailPts[0].y = anchors[ti][1];
        tailPts[0].px = tailPts[0].x;
        tailPts[0].py = tailPts[0].y;
        for (let i = 1; i < tailPts.length; i++) {
          const pt = tailPts[i];
          const velX = (pt.x - pt.px) * tail.damp;
          const velY = (pt.y - pt.py) * tail.damp;
          pt.px = pt.x;
          pt.py = pt.y;
          const accX = -axFighter * 0.42 - vx * 2.1 * tail.wind - facing * 1350 * tail.wind;
          const accY = 640 * tail.grav - ayFighter * 0.35 - vy * 0.55;
          pt.x += velX + accX * sh * sh;
          pt.y += velY + accY * sh * sh;
        }
        // Contraintes de longueur : segment propre à chaque pan.
        for (let iter = 0; iter < 3; iter++) {
          tailPts[0].x = anchors[ti][0];
          tailPts[0].y = anchors[ti][1];
          for (let i = 1; i < tailPts.length; i++) {
            const a = tailPts[i - 1];
            const b = tailPts[i];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            const d = Math.hypot(dx, dy) || 0.0001;
            const diff = (d - segLens[ti]) / d;
            b.x -= dx * diff;
            b.y -= dy * diff;
          }
        }
      });
    }
  }
  cache.prevVx = vx;
  cache.prevVy = vy;

  // Pans rubans pleins effilés couleur élément (largeurs du prototype
  // 5,0 -> 1,3), dessinés derrière le corps et la tête.
  ctx.save();
  cache.tails.forEach((tailPts) => {
    const pts = tailPts.map((pt) => [pt.x, pt.y]);
    solidPath(ctx, pts, [5.2, 4.9, 4.0, 2.7, 1.3]);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.55);
    ctx.lineWidth = 1.2;
    ctx.stroke();
  });
  ctx.restore();
}

// Flash + anneau d'onde au KO.
function drawKoFlash(ctx, center, stateTime, cols) {
  const p = clamp(stateTime / 0.55, 0, 1);
  if (p >= 1) return;
  ctx.save();
  drawSprite(ctx, 'impact', da1Frame(p), center[0], center[1],
    110 + p * 90, { alpha: 0.65 * (1 - p * 0.55), capW: 200,
      tone: cols.color, tone2: cols.color2 });
  const flashA = (1 - p) * 0.85;
  ctx.fillStyle = rgba(CREAM, flashA * 0.55);
  ctx.beginPath();
  ctx.arc(center[0], center[1], 34 + p * 70, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(cols.color, flashA);
  ctx.lineWidth = 3;
  ctx.stroke();
  for (const [rMul, w, aMul] of [[1, 6, 0.95], [0.68, 3.4, 0.7]]) {
    ctx.strokeStyle = rgba(cols.color2, (1 - p) * aMul);
    ctx.lineWidth = w * (1 - p) + 1;
    ctx.beginPath();
    ctx.ellipse(center[0], center[1], (24 + p * 168) * rMul, (24 + p * 168) * rMul * 0.72, 0, 0, TAU);
    ctx.stroke();
  }
  // Éclats en croix.
  ctx.strokeStyle = `rgba(19,18,16,${(1 - p) * 0.9})`;
  ctx.lineWidth = 3.2 * (1 - p) + 0.8;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.39;
    const r0 = 18 + p * 60;
    const r1 = r0 + 44 * (1 - p * 0.5);
    line(ctx,
      center[0] + Math.cos(a) * r0, center[1] + Math.sin(a) * r0,
      center[0] + Math.cos(a) * r1, center[1] + Math.sin(a) * r1);
  }
  ctx.restore();
}

// Indicateur de DI : f.diAngle est l'angle monde corrigé en radians
// (y vers le bas, comme le reste du rendu), f.diTime le temps d'affichage
// restant en secondes. Il ne paraît que pendant le hitstun.
function drawDiIndicator(ctx, f, center, cols, accent) {
  if (!Number.isFinite(f.diAngle) || !Number.isFinite(f.diTime) ||
      f.diTime <= 0 || !(num(f.hitstun, 0) > 0)) return;
  const fade = clamp(f.diTime / 0.35, 0, 1);
  const a = f.diAngle;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const px = -uy;
  const py = ux;
  const start = 50;
  const end = 94;
  const sx = center[0] + ux * start;
  const sy = center[1] + uy * start;
  const ex = center[0] + ux * end;
  const ey = center[1] + uy * end;
  ctx.save();
  ctx.globalAlpha = fade * clamp(num(ctx.globalAlpha, 1), 0, 1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Halo sombre puis cœur blanc : visible sur l'arène comme sur les effets.
  for (const [style, width] of [
    ['rgba(250,245,234,0.92)', 9],
    [rgba(cols.color, 0.95), 5.4],
    ['rgba(19,18,16,0.96)', 2.4],
  ]) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    line(ctx, sx, sy, ex, ey);
  }
  // Pointe triangulaire pleine, bordée de la couleur du joueur.
  const headLen = 19;
  const headHalf = 10;
  const bx = ex - ux * headLen;
  const by = ey - uy * headLen;
  ctx.beginPath();
  ctx.moveTo(ex + ux * 5, ey + uy * 5);
  ctx.lineTo(bx + px * headHalf, by + py * headHalf);
  ctx.lineTo(bx - px * headHalf, by - py * headHalf);
  ctx.closePath();
  ctx.fillStyle = 'rgba(19,18,16,0.96)';
  ctx.fill();
  ctx.strokeStyle = rgba(accent, 0.95);
  ctx.lineWidth = 2.2;
  ctx.stroke();
  // Deux graduations perpendiculaires : on lit un vecteur, pas un projectile.
  ctx.strokeStyle = rgba(cols.color2, 0.82);
  ctx.lineWidth = 2.4;
  for (const d of [58, 70]) {
    const cx = center[0] + ux * d;
    const cy = center[1] + uy * d;
    line(ctx, cx - px * 6, cy - py * 6, cx + px * 6, cy + py * 6);
  }
  ctx.restore();
}

// Bouclier par élément (vague 3) : feu dôme de flammes, eau bulle, terre
// mur de pierre, air sphère de vent, foudre champ statique zigzag, glace
// dôme cristal facetté. Même rayon moteur (shieldHp), seule la forme change.
function drawShieldShape(ctx, element, center, r, facing, cols, t) {
  ctx.save();
  ctx.lineJoin = 'round';
  // Sprite postérisé de la famille derrière la
  // frontière pleine (rayon moteur inchangé, forme = fonction).
  const fam = DA1_FAMILY[element];
  if (fam) {
    drawSprite(ctx, fam, 0, center[0], center[1], r * 1.7,
      { alpha: 0.34, flip: facing < 0, tone: cols.color, tone2: cols.color2 });
  }
  ctx.strokeStyle = rgba(INK, 0.55);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(center[0], center[1], r, 0, TAU);
  ctx.stroke();
  // Remplissage plat deux tons : le bouclier borde le corps, il ne
  // le voile pas (alpha de fond <= 0,14).
  const fillGrad = (a0) => rgba(cols.color, Math.min(0.14, a0 + 0.06));
  if (element === 'terre') {
    // Mur de pierre devant le corps : blocs empilés, fissures.
    const wx = center[0] + facing * r * 0.72;
    const w = r * 0.52, h = r * 1.9;
    ctx.fillStyle = rgba(cols.color, 0.55);
    ctx.strokeStyle = rgba(INK, 0.7);
    ctx.lineWidth = 2.6;
    for (let row = 0; row < 4; row++) {
      const y0 = center[1] - h / 2 + row * h / 4;
      const off = row % 2 ? w * 0.14 : -w * 0.06;
      ctx.beginPath();
      ctx.rect(wx - w / 2 + off, y0, w, h / 4 - 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.strokeStyle = rgba(cols.color2, 0.5);
    ctx.lineWidth = 1.6;
    line(ctx, wx - w * 0.2, center[1] - h * 0.3, wx + w * 0.1, center[1]);
    line(ctx, wx + w * 0.1, center[1], wx - w * 0.15, center[1] + h * 0.32);
    // Halo arrière discret pour garder la lecture de bulle.
    ctx.strokeStyle = rgba(cols.color, 0.28);
    ctx.beginPath();
    ctx.arc(center[0], center[1], r * 0.92, 0, TAU);
    ctx.stroke();
  } else if (element === 'glace') {
    // Dôme cristal : polygone facetté + pointes.
    ctx.fillStyle = fillGrad(0.05, 0.30);
    ctx.strokeStyle = rgba(cols.color2, 0.9);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    const n = 9;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU - Math.PI / 2;
      const rr2 = r * (i % 2 ? 0.94 : 1.04);
      const px = center[0] + Math.cos(a) * rr2;
      const py = center[1] + Math.sin(a) * rr2;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = rgba(CREAM, 0.55);
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i - 2) * 0.55;
      line(ctx, center[0] + Math.cos(a) * r * 0.35, center[1] + Math.sin(a) * r * 0.35,
        center[0] + Math.cos(a) * r * 1.12, center[1] + Math.sin(a) * r * 1.12);
    }
  } else if (element === 'foudre') {
    // Champ statique : anneau zigzag qui crépite (pas temporel discret).
    const step = Math.floor(t * 16);
    ctx.fillStyle = fillGrad(0.04, 0.22);
    ctx.beginPath();
    ctx.arc(center[0], center[1], r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, 0.95);
    ctx.lineWidth = 2.6;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    const n = 18;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU;
      const rr2 = r * (0.92 + hash(step * 41 + i * 7) * 0.2);
      const px = center[0] + Math.cos(a) * rr2;
      const py = center[1] + Math.sin(a) * rr2;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.shadowBlur = 0;
  } else if (element === 'feu') {
    // Dôme de flammes : cercle + langues de feu sur le haut et les côtés.
    ctx.fillStyle = fillGrad(0.06, 0.30);
    ctx.beginPath();
    ctx.arc(center[0], center[1], r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, 0.85);
    ctx.lineWidth = 2.6;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(center[0], center[1], r, 0, TAU);
    ctx.stroke();
    ctx.shadowBlur = 0;
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.08 + i * 0.105) + Math.PI; // moitié haute
      const flick = 0.75 + 0.45 * Math.sin(t * 13 + i * 2.3);
      const bx = center[0] + Math.cos(a) * r;
      const by = center[1] + Math.sin(a) * r;
      const tx = center[0] + Math.cos(a - 0.12) * r * (1 + 0.34 * flick);
      const ty = center[1] + Math.sin(a - 0.12) * r * (1 + 0.34 * flick) - 6 * flick;
      ctx.fillStyle = rgba(i % 2 ? cols.color : cols.color2, 0.75);
      ctx.beginPath();
      ctx.moveTo(bx - 7, by);
      ctx.quadraticCurveTo(bx, by - 10 * flick, tx, ty);
      ctx.quadraticCurveTo(bx + 7, by - 4, bx + 7, by);
      ctx.closePath();
      ctx.fill();
    }
  } else if (element === 'eau') {
    // Bulle : cercle qui ondule, reflet, petites bulles qui remontent.
    const wob = Math.sin(t * 5.2) * 2.4;
    ctx.fillStyle = fillGrad(0.05, 0.26);
    ctx.beginPath();
    ctx.ellipse(center[0], center[1], r + wob, r - wob * 0.7, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, 0.9);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(center[0], center[1], r + wob, r - wob * 0.7, 0, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(250,245,234,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(center[0], center[1], r * 0.78, Math.PI * 1.05, Math.PI * 1.45);
    ctx.stroke();
    ctx.fillStyle = rgba(cols.color2, 0.7);
    for (let i = 0; i < 5; i++) {
      const bx = center[0] + (hash(i * 53) - 0.5) * r * 1.1;
      const by = center[1] + r * 0.55 - ((t * 26 + i * 17) % (r * 1.1));
      ctx.beginPath();
      ctx.arc(bx, by, 2 + hash(i * 59) * 2.6, 0, TAU);
      ctx.fill();
    }
  } else if (element === 'air') {
    // Sphère de vent : arcs en spirale qui tournent autour du corps.
    ctx.fillStyle = fillGrad(0.04, 0.20);
    ctx.beginPath();
    ctx.arc(center[0], center[1], r, 0, TAU);
    ctx.fill();
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = rgba(i ? cols.color : cols.color2, 0.85 - i * 0.18);
      ctx.lineWidth = 3 - i * 0.6;
      ctx.beginPath();
      const a0 = t * 3.4 + i * TAU / 3;
      ctx.arc(center[0], center[1], r * (0.98 - i * 0.14), a0, a0 + Math.PI * 1.25);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = fillGrad(0.05, 0.30);
    ctx.beginPath();
    ctx.arc(center[0], center[1], r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, 0.85);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(center[0], center[1], r, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color, 0.45);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * TAU + t * 0.8;
      const px = center[0] + Math.cos(a) * r * 0.86;
      const py = center[1] + Math.sin(a) * r * 0.86;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// Main de grab par élément, dessinée à la main meneuse (monde).
function drawGrabFx(ctx, element, hand, facing, cols, t, active) {
  ctx.save();
  ctx.lineJoin = 'round';
  const fam = DA1_FAMILY[element];
  if (fam) {
    drawSprite(ctx, fam, active ? 1 : 0, hand[0] + facing * 16, hand[1],
      active ? 118 : 88, { alpha: active ? 0.68 : 0.52, flip: facing < 0,
        tone: cols.color, tone2: cols.color2 });
  }
  ctx.globalCompositeOperation = 'multiply';
  const a = active ? 0.95 : 0.6;
  if (element === 'feu') {
    for (let i = 0; i < 5; i++) {
      const flick = 0.7 + 0.5 * Math.sin(t * 17 + i * 2.1);
      const ang = (i - 2) * 0.42;
      const len = (20 + i % 2 * 9) * flick;
      ctx.fillStyle = rgba(i % 2 ? cols.color : cols.color2, a * 0.8);
      ctx.beginPath();
      ctx.moveTo(hand[0] - facing * 4, hand[1] + 6);
      ctx.quadraticCurveTo(hand[0] + facing * len * 0.5, hand[1] + Math.sin(ang) * len - 8,
        hand[0] + facing * len, hand[1] + Math.sin(ang) * len * 1.2);
      ctx.quadraticCurveTo(hand[0] + facing * len * 0.4, hand[1] + 8, hand[0] - facing * 4, hand[1] + 6);
      ctx.closePath();
      ctx.fill();
    }
  } else if (element === 'eau') {
    ctx.strokeStyle = rgba(cols.color2, a);
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.ellipse(hand[0] + facing * 12, hand[1] - 14, 20, 13, facing * 0.4, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color, a * 0.8);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(hand[0] + facing * 12, hand[1] - 14, 13, 8, facing * 0.4 + t * 2, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = rgba(cols.color2, a);
    for (let i = 0; i < 5; i++) {
      const ang = t * 4 + i * TAU / 5;
      ctx.beginPath();
      ctx.arc(hand[0] + facing * 12 + Math.cos(ang) * 21, hand[1] - 14 + Math.sin(ang) * 13, 2.2, 0, TAU);
      ctx.fill();
    }
  } else if (element === 'terre') {
    ctx.fillStyle = rgba(cols.color, a * 0.9);
    ctx.strokeStyle = rgba(cols.color2, a);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    const pts = [[-8, -10], [6, -14], [16, -4], [13, 9], [-2, 13], [-12, 4]];
    pts.forEach(([dx, dy], i) => {
      const px = hand[0] + facing * dx, py = hand[1] + dy;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    line(ctx, hand[0] - facing * 6, hand[1] - 8, hand[0] + facing * 8, hand[1] + 6);
  } else if (element === 'air') {
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = rgba(i ? cols.color : cols.color2, a - i * 0.2);
      ctx.lineWidth = 2.8 - i * 0.6;
      ctx.beginPath();
      const a0 = -t * 7 + i * TAU / 3;
      ctx.arc(hand[0] + facing * 14, hand[1], 24 - i * 6, a0, a0 + Math.PI * 1.3);
      ctx.stroke();
    }
  } else if (element === 'foudre') {
    const step = Math.floor(t * 20);
    ctx.strokeStyle = rgba(cols.color2, a);
    ctx.lineWidth = 3;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(hand[0], hand[1]);
    for (let i = 1; i <= 4; i++) {
      ctx.lineTo(hand[0] + facing * i * 11,
        hand[1] + (hash(step * 29 + i * 11) - 0.5) * 20);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  } else if (element === 'glace') {
    for (let i = 0; i < 4; i++) {
      const ang = (i - 1.5) * 0.5;
      const len = 24 - Math.abs(i - 1.5) * 5;
      const tip = [hand[0] + facing * Math.cos(ang) * len, hand[1] + Math.sin(ang) * len];
      ctx.fillStyle = rgba(cols.color, a * 0.85);
      ctx.strokeStyle = rgba(cols.color2, a);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(hand[0], hand[1] - 6);
      ctx.lineTo(tip[0], tip[1]);
      ctx.lineTo(hand[0], hand[1] + 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

// Traînée d'esquive par élément, derrière le corps (monde).
function drawDodgeFx(ctx, element, center, groundY, dirX, cols, t, p) {
  ctx.save();
  ctx.lineJoin = 'round';
  const fade = Math.sin(clamp(p, 0, 1) * Math.PI);
  const fam = DA1_FAMILY[element];
  if (fam) {
    drawSprite(ctx, fam, da1Frame(p), center[0] - dirX * 40, center[1],
      104, { alpha: 0.42 * fade, flip: dirX < 0,
        tone: cols.color, tone2: cols.color2 });
  }
  if (element === 'feu') {
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 14; i++) {
      const back = (i / 14) * 95 * p + hash(i * 37) * 12;
      const px = center[0] - dirX * back;
      const py = center[1] + (hash(i * 41) - 0.5) * 62 - back * 0.12;
      ctx.fillStyle = rgba(i % 2 ? cols.color : cols.color2, fade * (0.85 - i / 18));
      ctx.beginPath();
      ctx.arc(px, py, 3.4 - i * 0.16, 0, TAU);
      ctx.fill();
    }
  } else if (element === 'eau') {
    ctx.strokeStyle = rgba(cols.color, fade * 0.55);
    ctx.lineWidth = 9;
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const px = center[0] - dirX * i * 13;
      const py = center[1] + 18 + Math.sin(i * 1.1 - t * 9) * 7;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color2, fade * 0.7);
    ctx.lineWidth = 3;
    ctx.stroke();
  } else if (element === 'terre') {
    for (let i = 0; i < 7; i++) {
      const back = i * 15 + hash(i * 43) * 8;
      const px = center[0] - dirX * back;
      const py = groundY - 4 - hash(i * 47) * 16 * fade;
      const s = 6 - i * 0.55;
      ctx.fillStyle = rgba(cols.color, fade * (0.9 - i * 0.09));
      ctx.beginPath();
      ctx.moveTo(px - s, py);
      ctx.lineTo(px, py - s * 1.3);
      ctx.lineTo(px + s, py - s * 0.4);
      ctx.lineTo(px + s * 0.5, py + 2);
      ctx.closePath();
      ctx.fill();
    }
  } else if (element === 'air') {
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = rgba(i ? cols.color : cols.color2, fade * (0.8 - i * 0.2));
      ctx.lineWidth = 3 - i * 0.7;
      ctx.beginPath();
      const a0 = t * 9 + i * TAU / 3;
      ctx.arc(center[0], center[1], 46 - i * 9, a0, a0 + Math.PI * 1.2);
      ctx.stroke();
    }
  } else if (element === 'foudre') {
    // Afterimages zigzag : silhouettes décalées par marches + arcs.
    const step = Math.floor(t * 18);
    ctx.strokeStyle = rgba(cols.color2, fade * 0.9);
    ctx.lineWidth = 2.6;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      let px = center[0] - dirX * (18 + k * 26);
      let py = center[1] - 26 + k * 18;
      ctx.moveTo(px, py);
      for (let i = 1; i <= 4; i++) {
        px -= dirX * 13;
        py += (hash(step * 31 + k * 13 + i * 7) - 0.5) * 22;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  } else if (element === 'glace') {
    // Trace de patinage : bande de glace au sol + éclats.
    ctx.fillStyle = rgba(cols.color, fade * 0.4);
    ctx.beginPath();
    ctx.ellipse(center[0] - dirX * 46, groundY + 3, 58, 6, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, fade * 0.85);
    ctx.lineWidth = 2;
    line(ctx, center[0] - dirX * 100, groundY + 2, center[0] + dirX * 8, groundY + 2);
    for (let i = 0; i < 6; i++) {
      const px = center[0] - dirX * (12 + i * 16);
      ctx.fillStyle = rgba(cols.color2, fade * (0.9 - i * 0.11));
      ctx.beginPath();
      ctx.moveTo(px - 4, groundY + 2);
      ctx.lineTo(px, groundY - 9 - hash(i * 61) * 7);
      ctx.lineTo(px + 4, groundY + 2);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Vague 4 — Apparition / réapparition par élément.
//
// Durées DeepSeek, en frames à 60 fps : feu 12 (jaillit du sol, outBack,
// explosion de braises montantes), eau 20 (monte d'une flaque, colonne /
// tourbillon liquide), terre 24 (fissure, blocs qui jaillissent puis se
// reforment), air 14 (tourbillon descendant), foudre 8 (éclair vertical,
// flash, matérialisation par arcs), glace 16 (cristallisation par paliers
// puis brisure). Trois phases par élément : anticipation (le terrain /
// le ciel annonce), matérialisation (le corps devient entier, visible dès
// la première frame : alpha >= 0,38 et tête toujours dégagée), dissipation
// (l'effet se résorbe, corps déjà complet).
//
// Purement visuel : le moteur pose f.spawnT = 0 au début du match (pendant
// le compte à rebours existant) et à la réapparition (invulnérabilité de
// 2 s, position et timings inchangés), puis l'avance du dt de simulation.
// Aucun retard de contrôle : le combattant agit pendant l'animation, les
// offsets ne touchent que la pose dessinée (jamais f.x / f.y / hitbox),
// le marqueur joueur reste à la vraie position. Effets bornés (rayon
// <= 62 px, éclair fin) pour ne pas masquer le gameplay ; les particules
// d'émission passent par Particles.spawn, donc qualité adaptative et
// budget de 700 respectés (26 max par apparition).
// ---------------------------------------------------------------------------

export const SPAWN_PROFILES = {
  feu: {
    frames: 12, anticipation: 2, materialisationEnd: 9, fxRadius: 58,
    particles: { count: 26, shape: 'spark', speed: 200, life: 0.55, size: 3.6,
      gravity: -280, drag: 1.1, angle: -Math.PI / 2, spread: 0.75, dy: -4 },
  },
  eau: {
    frames: 20, anticipation: 4, materialisationEnd: 16, fxRadius: 54,
    particles: { count: 22, shape: 'circle', speed: 155, life: 0.7, size: 4,
      gravity: 520, drag: 0.7, angle: -Math.PI / 2, spread: 0.95, dy: -2 },
  },
  terre: {
    frames: 24, anticipation: 6, materialisationEnd: 18, fxRadius: 62,
    particles: { count: 20, shape: 'shard', speed: 235, life: 0.6, size: 5,
      gravity: 640, drag: 0.5, angle: -Math.PI / 2, spread: 1.15, dy: -4 },
  },
  air: {
    frames: 14, anticipation: 3, materialisationEnd: 10, fxRadius: 56,
    particles: { count: 18, shape: 'circle', speed: 125, life: 0.5, size: 3.6,
      gravity: -70, drag: 1.4, angle: Math.PI / 2, spread: 1.5, dy: -96 },
  },
  foudre: {
    frames: 8, anticipation: 1, materialisationEnd: 5, fxRadius: 40,
    particles: { count: 18, shape: 'spark', speed: 310, life: 0.32, size: 3.4,
      gravity: 0, drag: 2.2, angle: -Math.PI / 2, spread: TAU, dy: -46 },
  },
  glace: {
    frames: 16, anticipation: 3, materialisationEnd: 12, fxRadius: 56,
    particles: { count: 20, shape: 'shard', speed: 215, life: 0.55, size: 4.4,
      gravity: 390, drag: 0.8, angle: -Math.PI / 2, spread: TAU, dy: -42 },
  },
};

// État d'apparition à spawnT secondes : phase, progression, révélation du
// corps (monotone, 1 dès la fin de matérialisation), alpha, offset et
// échelle de la pose dessinée. Fonction pure, testée numériquement.
export function spawnStateOf(element, spawnT, seed = 0) {
  const prof = SPAWN_PROFILES[element];
  if (!prof || typeof spawnT !== 'number' || !Number.isFinite(spawnT) || spawnT < 0) return null;
  const duration = prof.frames / 60;
  const frame = spawnT * 60;
  const progress = clamp(spawnT / duration, 0, 1);
  const done = spawnT >= duration;
  const phase = done ? 'done'
    : frame < prof.anticipation ? 'anticipation'
    : frame < prof.materialisationEnd ? 'materialisation' : 'dissipation';
  const seg = (a, b) => clamp((frame - a) / Math.max(0.01, b - a), 0, 1);
  const q = seg(prof.anticipation, prof.materialisationEnd);
  let reveal = 1, alpha = 1, offsetX = 0, offsetY = 0, scaleX = 1, scaleY = 1;
  if (!done) {
    switch (element) {
      case 'feu': { // jaillit du sol : outBack, dépassement vers le haut
        const e = easeOutBack(q);
        reveal = 0.25 + 0.75 * clamp(e, 0, 1);
        alpha = 0.6 + 0.4 * seg(0, prof.materialisationEnd);
        offsetY = 46 * (1 - e);
        scaleX = 1.08 - 0.08 * q;
        scaleY = 0.82 + 0.18 * clamp(e, 0, 1.08);
        break;
      }
      case 'eau': { // monte de la flaque, colonne qui s'étire puis se pose
        const e = smooth01(q);
        reveal = 0.2 + 0.8 * e;
        alpha = 0.55 + 0.45 * e;
        offsetY = 52 * (1 - e);
        offsetX = Math.sin(q * TAU) * 4 * (1 - q);
        scaleX = 1.06 - 0.06 * e;
        scaleY = 0.88 + 0.12 * e + 0.08 * Math.sin(q * Math.PI);
        break;
      }
      case 'terre': { // montée par à-coups, blocs qui portent le corps
        const stepped = q >= 1 ? 1 : Math.floor(q * 4) / 4;
        const e = 0.65 * stepped + 0.35 * smooth01(q);
        reveal = 0.2 + 0.8 * e;
        alpha = 0.6 + 0.4 * q;
        offsetY = 48 * (1 - e);
        offsetX = (hash(Math.floor(frame) * 29 + seed * 7) - 0.5) * 3
          * (1 - seg(0, prof.anticipation));
        scaleX = 1.1 - 0.1 * q;
        scaleY = 0.84 + 0.16 * q;
        break;
      }
      case 'air': { // descend en spirale dans le tourbillon
        const e = easeOutSine(q);
        reveal = 0.3 + 0.7 * e;
        alpha = 0.42 + 0.58 * e;
        offsetY = -36 * (1 - e);
        offsetX = Math.sin(q * TAU * 1.5) * 14 * (1 - q);
        scaleX = 0.92 + 0.08 * e;
        scaleY = 0.94 + 0.06 * e;
        break;
      }
      case 'foudre': { // flash puis matérialisation par arcs, en marches
        const steps = q >= 1 ? 1 : Math.floor(q * 4) / 4;
        reveal = 0.35 + 0.65 * steps;
        alpha = 0.38 + 0.62 * steps;
        offsetX = (hash(Math.floor(frame) * 17 + seed * 11) - 0.5) * 8 * (1 - q);
        offsetY = -8 * (1 - q);
        scaleX = 1.12 - 0.12 * q;
        scaleY = 0.94 + 0.06 * q;
        break;
      }
      case 'glace': { // cristallisation par paliers figés
        const steps = q >= 1 ? 1 : Math.floor(q * 4) / 4;
        reveal = 0.3 + 0.7 * steps;
        alpha = 0.5 + 0.5 * steps;
        offsetY = 18 * (1 - steps);
        scaleX = 0.84 + 0.16 * steps;
        scaleY = 0.84 + 0.16 * steps;
        break;
      }
      default:
        break;
    }
  }
  // L'effet est présent dès la première frame puis se résorbe en dissipation.
  const fxAlpha = done ? 0
    : (0.4 + 0.6 * clamp(progress / 0.12, 0, 1)) * clamp((1 - progress) / 0.28, 0, 1);
  return {
    element, frames: prof.frames, duration, progress, phase, done,
    reveal, alpha, offsetX, offsetY, scaleX, scaleY, fxAlpha,
  };
}

// Effets d'apparition, en deux couches : 'back' derrière le corps
// (colonne, tourbillon, éclair, fissure), 'front' devant les jambes
// (base qui masque l'émergence, arcs sur le corps, brisure). Ancrage aux
// pieds réels (x, y) : au sol au début du match, au point de réapparition
// en l'air ensuite, sans jamais suggérer une plateforme solide.
function drawSpawnFx(ctx, f, cols, t, spawn, layer) {
  if (!spawn || spawn.done || spawn.fxAlpha <= 0.01) return;
  const x = num(f.x, 0), y = num(f.y, 0);
  const p = spawn.progress;
  const seed = f.playerIndex === 1 ? 31 : 0;
  const prof = SPAWN_PROFILES[spawn.element];
  const q = clamp((p * prof.frames - prof.anticipation)
    / Math.max(1, prof.materialisationEnd - prof.anticipation), 0, 1);
  const diss = clamp((p * prof.frames - prof.materialisationEnd)
    / Math.max(1, prof.frames - prof.materialisationEnd), 0, 1);
  ctx.save();
  ctx.globalAlpha = spawn.fxAlpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (layer === 'back') {
    const fam = DA1_FAMILY[spawn.element];
    if (fam) {
      drawSprite(ctx, fam, da1Frame(p), x, y - 44, 112,
        { alpha: 0.45 * spawn.fxAlpha, tone: cols.color, tone2: cols.color2 });
      ctx.globalAlpha = spawn.fxAlpha;
    }
    if (spawn.phase === 'anticipation') {
      // Anticipation sans pointillé : ellipse pleine fine élément.
      ctx.strokeStyle = rgba(cols.color, 0.65);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, y - 46, 30, 48, 0, 0, TAU);
      ctx.stroke();
    }
    // Anneau de base commun : repère lisible du point d'apparition.
    ctx.strokeStyle = rgba(cols.color, 0.55 * (1 - diss * 0.6));
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(x, y + 3, 18 + 40 * easeOutCubic(p), 5 + 8 * easeOutCubic(p), 0, 0, TAU);
    ctx.stroke();
  }

  switch (spawn.element) {
    case 'feu': {
      if (layer === 'back') {
        ctx.globalCompositeOperation = 'multiply';
        // Monticule incandescent + langues de flamme qui montent.
        const grad = rgba(cols.color, 0.38); // aplat deux tons
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(x, y - 8, 56, 34, 0, 0, TAU);
        ctx.fill();
        for (let i = 0; i < 5; i++) {
          const bx = x + (i - 2) * 13 + (hash(i * 13 + seed) - 0.5) * 8;
          const hgt = (34 + hash(i * 17 + seed) * 44) * (0.35 + 0.65 * q) * (1 - diss * 0.55);
          const sway = Math.sin(t * 11 + i * 1.9) * 6;
          ctx.fillStyle = rgba(i % 2 ? cols.color : cols.color2, 0.5);
          ctx.beginPath();
          ctx.moveTo(bx - 8, y + 2);
          ctx.quadraticCurveTo(bx - 5, y - hgt * 0.6, bx + sway, y - hgt);
          ctx.quadraticCurveTo(bx + 6, y - hgt * 0.55, bx + 8, y + 2);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        // Braises montantes déterministes + base qui couvre l'émergence.
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = rgba(cols.color, 0.34 * (1 - diss));
        ctx.beginPath();
        ctx.ellipse(x, y + 1, 34 - 10 * diss, 9 - 3 * diss, 0, 0, TAU);
        ctx.fill();
        for (let i = 0; i < 12; i++) {
          const cyc = (p * 1.6 + hash(i * 23 + seed)) % 1;
          const ex = x + (hash(i * 29 + seed) - 0.5) * 64 + Math.sin(cyc * 5 + i) * 5;
          const ey = y - cyc * (58 + hash(i * 31 + seed) * 46);
          ctx.fillStyle = rgba(i % 3 ? cols.color2 : CREAM, 0.9 * (1 - cyc));
          ctx.beginPath();
          ctx.arc(ex, ey, 2.6 - cyc * 1.4, 0, TAU);
          ctx.fill();
        }
        if (diss > 0) { // souffle de l'explosion finale, borné
          ctx.strokeStyle = rgba(cols.color2, 0.6 * (1 - diss));
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(x, y - 16, 26 + diss * 32, 12 + diss * 20, 0, 0, TAU);
          ctx.stroke();
        }
      }
      break;
    }
    case 'eau': {
      if (layer === 'back') {
        // Flaque qui s'étend, puis colonne liquide ondulante.
        const puddleR = 16 + 38 * easeOutCubic(clamp(p * 2.2, 0, 1));
        ctx.fillStyle = rgba(cols.color, 0.34);
        ctx.beginPath();
        ctx.ellipse(x, y + 3, puddleR, puddleR * 0.2, 0, 0, TAU);
        ctx.fill();
        const colH = 92 * spawn.reveal;
        if (colH > 6) {
          ctx.fillStyle = rgba(cols.color, 0.30);
          ctx.beginPath();
          ctx.moveTo(x - 19, y + 2);
          for (let i = 1; i <= 4; i++) {
            const yy = y + 2 - (colH * i) / 4;
            ctx.quadraticCurveTo(x - 19 + Math.sin(t * 6 + i * 1.7) * 6,
              yy + colH / 8, x - 15 + Math.sin(t * 6 + i * 1.7 + 1) * 5, yy);
          }
          ctx.lineTo(x + 15, y + 2 - colH);
          for (let i = 3; i >= 0; i--) {
            const yy = y + 2 - (colH * i) / 4;
            ctx.quadraticCurveTo(x + 19 + Math.cos(t * 6 + i * 1.7) * 6,
              yy - colH / 8, x + 16, yy);
          }
          ctx.closePath();
          ctx.fill();
          // Tourbillon : arcs hélicoïdaux autour de la colonne.
          ctx.strokeStyle = rgba(cols.color2, 0.75);
          ctx.lineWidth = 2.6;
          for (let i = 0; i < 4; i++) {
            const yy = y - 8 - i * (colH / 4.2);
            const a0 = t * 7 + i * 1.9;
            ctx.beginPath();
            ctx.ellipse(x, yy, 23 - i * 2, 6.5, 0, a0, a0 + Math.PI * 1.25);
            ctx.stroke();
          }
        }
      } else {
        // Gouttes qui retombent + ondulations de la flaque.
        ctx.strokeStyle = rgba(cols.color2, 0.65 * (1 - diss * 0.5));
        ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          const rr2 = 14 + ((p * 2 + i / 3) % 1) * 40;
          ctx.beginPath();
          ctx.ellipse(x, y + 3, rr2, rr2 * 0.2, 0, 0, TAU);
          ctx.stroke();
        }
        ctx.fillStyle = rgba(cols.color2, 0.85);
        for (let i = 0; i < 10; i++) {
          const cyc = (p * 1.3 + hash(i * 37 + seed)) % 1;
          const dx = (hash(i * 41 + seed) - 0.5) * 58;
          const dy = -Math.sin(cyc * Math.PI) * (44 + hash(i * 43 + seed) * 42);
          ctx.beginPath();
          ctx.arc(x + dx, y + dy, 2.4, 0, TAU);
          ctx.fill();
        }
      }
      break;
    }
    case 'terre': {
      // Blocs : jaillissent en matérialisation, se reforment (retombent
      // et se resserrent vers la base) en dissipation.
      const rise = q < 1 ? easeOutCubic(q) : 1 - diss * diss;
      const drawBlock = (i, front) => {
        const side = i % 2 ? 1 : -1;
        const dist = (16 + hash(i * 47 + seed) * 34) * (front ? 0.72 : 1);
        const bx = x + side * dist * (1 - diss * 0.35);
        const lift = (14 + hash(i * 53 + seed) * 40) * rise
          * (0.55 + 0.45 * hash(i * 59 + seed));
        const s = (front ? 8 : 11) + hash(i * 61 + seed) * 7;
        const rot = side * (0.25 + hash(i * 67 + seed) * 0.5) * rise;
        ctx.save();
        ctx.translate(bx, y - lift);
        ctx.rotate(rot);
        ctx.fillStyle = rgba(front ? cols.color2 : cols.color, front ? 0.88 : 0.82);
        ctx.strokeStyle = 'rgba(12,10,8,0.55)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-s, 2);
        ctx.lineTo(-s * 0.45, -s * 0.95);
        ctx.lineTo(s * 0.55, -s * 1.15);
        ctx.lineTo(s, -s * 0.2);
        ctx.lineTo(s * 0.6, 3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      };
      if (layer === 'back') {
        // Fissure radiale qui s'ouvre pendant l'anticipation.
        const crack = clamp(p * prof.frames / prof.anticipation, 0, 1);
        ctx.strokeStyle = rgba(cols.color2, 0.8);
        ctx.lineWidth = 2.2;
        for (let i = 0; i < 6; i++) {
          const dir = i % 2 ? 1 : -1;
          const len = (22 + hash(i * 71 + seed) * 36) * crack;
          let px = x, py = y + 2;
          ctx.beginPath();
          ctx.moveTo(px, py);
          for (let sIdx = 1; sIdx <= 3; sIdx++) {
            px += dir * (len / 3);
            py += (hash(i * 73 + sIdx + seed) - 0.5) * 7;
            ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
        for (let i = 0; i < 6; i++) drawBlock(i, false);
      } else {
        for (let i = 6; i < 9; i++) drawBlock(i, true);
        // Poussière basse, jamais devant le torse.
        ctx.fillStyle = rgba(cols.color2, 0.16);
        for (let i = 0; i < 6; i++) {
          const dx = (hash(i * 79 + seed) - 0.5) * 92;
          ctx.beginPath();
          ctx.ellipse(x + dx, y - 4 - hash(i * 83 + seed) * 12,
            13 + hash(i * 89 + seed) * 10, 5.5, 0, 0, TAU);
          ctx.fill();
        }
      }
      break;
    }
    case 'air': {
      if (layer === 'back') {
        // Tourbillon descendant : anneaux qui descendent et s'élargissent.
        const topY = y - 168 + 118 * easeOutCubic(clamp(p * 1.5, 0, 1));
        for (let i = 0; i < 6; i++) {
          const k = i / 5;
          const yy = topY + k * 118;
          const rr2 = 12 + k * 40;
          const a0 = t * 10 + i * 1.35;
          ctx.strokeStyle = rgba(i % 2 ? cols.color : cols.color2, 0.34 + k * 0.4);
          ctx.lineWidth = 2 + k * 2.2;
          ctx.beginPath();
          ctx.ellipse(x, yy, rr2, rr2 * 0.24, 0, a0, a0 + Math.PI * 1.45);
          ctx.stroke();
        }
      } else {
        // Spirale autour du corps + anneaux qui s'élargissent en dissipation.
        ctx.strokeStyle = rgba(cols.color2, 0.8);
        ctx.lineWidth = 2.6;
        for (let i = 0; i < 3; i++) {
          const yy = y - 16 - i * 30 - diss * 10;
          const rr2 = 30 + i * 6 + diss * 26;
          const a0 = -t * 11 + i * 2.1;
          ctx.beginPath();
          ctx.ellipse(x, yy, rr2, rr2 * 0.26, 0, a0, a0 + Math.PI * 1.3);
          ctx.stroke();
        }
        ctx.strokeStyle = rgba(cols.color, 0.55);
        ctx.lineWidth = 2;
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * TAU + t * 6;
          const r0 = 34 + diss * 18;
          line(ctx, x + Math.cos(a) * r0, y - 46 + Math.sin(a) * 34,
            x + Math.cos(a + 0.5) * (r0 + 12), y - 46 + Math.sin(a + 0.5) * 40);
        }
      }
      break;
    }
    case 'foudre': {
      const step = Math.floor(p * prof.frames);
      if (layer === 'back') {
        // Éclair vertical fin, flash bref et borné (jamais plein écran).
        ctx.globalCompositeOperation = 'multiply';
        if (spawn.phase === 'anticipation' || q < 0.3) {
          const grad = rgba(cols.color, 0.15); // aplat deux tons
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(x, y - 46, 74, 0, TAU);
          ctx.fill();
        }
        const boltA = spawn.phase === 'anticipation' ? 0.95 : 0.85 * (1 - diss);
        ctx.strokeStyle = rgba(CREAM, boltA);
        ctx.lineWidth = 3.4;
        ctx.shadowColor = cols.glow;
        ctx.shadowBlur = 0;
        ctx.beginPath();
        let px = x + (hash(step * 13 + seed) - 0.5) * 14;
        ctx.moveTo(px, y - 196);
        for (let i = 1; i <= 6; i++) {
          px = x + (hash(step * 17 + i * 7 + seed) - 0.5) * 30 * (1 - i / 9);
          ctx.lineTo(px, y - 196 + (196 * i) / 6);
        }
        ctx.stroke();
        ctx.strokeStyle = rgba(cols.color, boltA * 0.8);
        ctx.lineWidth = 6.5;
        ctx.stroke();
        ctx.shadowBlur = 0;
      } else {
        // Arcs de matérialisation sur le corps, redessinés à chaque marche.
        ctx.globalCompositeOperation = 'multiply';
        ctx.strokeStyle = rgba(cols.color2, 0.92);
        ctx.lineWidth = 2.3;
        ctx.shadowColor = cols.glow;
        ctx.shadowBlur = 0;
        for (let i = 0; i < 5; i++) {
          const y0 = y - 8 - i * 19;
          let px = x - 24 + hash(step * 19 + i * 3 + seed) * 10;
          ctx.beginPath();
          ctx.moveTo(px, y0);
          for (let sIdx = 1; sIdx <= 3; sIdx++) {
            px += 15 + hash(step * 23 + i * 5 + sIdx + seed) * 8;
            ctx.lineTo(px, y0 + (hash(step * 29 + i + sIdx + seed) - 0.5) * 17);
          }
          ctx.stroke();
        }
        ctx.shadowBlur = 0;
      }
      break;
    }
    case 'glace': {
      const steps = q >= 1 ? 1 : Math.floor(q * 4) / 4;
      const crystal = (bx, hgt, wid, front) => {
        ctx.fillStyle = rgba(cols.color, front ? 0.5 : 0.62);
        ctx.strokeStyle = rgba(cols.color2, 0.95);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(bx - wid, y + 2);
        ctx.lineTo(bx - wid * 0.3, y - hgt * 0.72);
        ctx.lineTo(bx, y - hgt);
        ctx.lineTo(bx + wid * 0.45, y - hgt * 0.6);
        ctx.lineTo(bx + wid, y + 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,250,240,0.85)';
        ctx.lineWidth = 1.2;
        line(ctx, bx, y - hgt, bx, y + 1);
      };
      if (layer === 'back') {
        // Givre au sol puis cristaux qui poussent par paliers.
        ctx.fillStyle = rgba(cols.color, 0.30);
        ctx.beginPath();
        ctx.ellipse(x, y + 3, 20 + 34 * easeOutCubic(p), 7 + 4 * p, 0, 0, TAU);
        ctx.fill();
        for (let i = 0; i < 6; i++) {
          const bx = x + (i - 2.5) * 15 + (hash(i * 97 + seed) - 0.5) * 7;
          const hgt = (30 + hash(i * 101 + seed) * 58) * (0.16 + 0.84 * steps)
            * (1 - diss * 0.72);
          crystal(bx, hgt, 8 + hash(i * 103 + seed) * 5, false);
        }
      } else if (diss <= 0) {
        // Coque cristalline basse devant les jambes, par paliers.
        for (let i = 0; i < 4; i++) {
          const bx = x + (i - 1.5) * 17;
          crystal(bx, (20 + hash(i * 107 + seed) * 24) * (0.2 + 0.8 * steps),
            9, true);
        }
      } else {
        // Brisure : éclats projetés vers l'extérieur, trajectoires figées.
        ctx.fillStyle = rgba(cols.color2, 0.92 * (1 - diss * 0.55));
        for (let i = 0; i < 12; i++) {
          const a = -Math.PI * (0.12 + 0.76 * hash(i * 109 + seed));
          const dist = diss * (42 + hash(i * 113 + seed) * 44);
          const ex = x + Math.cos(a) * dist;
          const ey = y - 26 + Math.sin(a) * dist + diss * diss * 34;
          const s = 7 - diss * 3;
          ctx.save();
          ctx.translate(ex, ey);
          ctx.rotate(a + diss * (i % 2 ? 2.4 : -2.4));
          ctx.beginPath();
          ctx.moveTo(s, 0);
          ctx.lineTo(-s * 0.7, s * 0.55);
          ctx.lineTo(-s * 0.4, -s * 0.6);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
      break;
    }
    default:
      break;
  }
  ctx.restore();
}


// Budget visuel 1v1 doublé : palier du coup lu sur l'état et la
// durée totale réelle du moteur (attackTiming), jamais sur la frame
// data modifiée. 0 jab, 1 moyen, 2 lourd, 3 spécial, 4 ultime.
// Longueurs cibles du smear en hauteurs de personnage (H ~97 px) :
// jab 1,2 H, moyen 1,8 H, lourd ~3,1 H (jusqu'à ~35 % de la largeur
// avec traînée et débris), spécial ~4,4 H, ultime ~7,8 H (~59 % de
// 1280). Le bord externe du croissant reste le rayon du coup
// (emprise hitbox) : la longueur vient du balayage étendu, de
// l'épaisseur, du sprite dilué et des débris, pas d'un rayon faux.
const SMEAR_TIERS = [
  { len: 116, width: 17, spriteAlpha: 0.62, fillAlpha: 0.60, glyphs: 5, glyphSize: 6.5, spark: 24 },
  { len: 175, width: 25, spriteAlpha: 0.58, fillAlpha: 0.56, glyphs: 7, glyphSize: 8.5, spark: 36 },
  { len: 300, width: 40, spriteAlpha: 0.52, fillAlpha: 0.50, glyphs: 9, glyphSize: 11.5, spark: 54 },
  { len: 430, width: 54, spriteAlpha: 0.48, fillAlpha: 0.45, glyphs: 11, glyphSize: 14.5, spark: 74 },
  { len: 760, width: 76, spriteAlpha: 0.44, fillAlpha: 0.40, glyphs: 13, glyphSize: 18, spark: 112 },
];
function attackTierOf(anim, state) {
  if (state === 'ult') return 4;
  if (state === 'special') return 3;
  if (state === 'grab' || state === 'throw') return 1;
  const total = num(anim && anim.total, 0.3);
  return total <= 0.34 ? 0 : total <= 0.50 ? 1 : 2;
}

// Spark d'impact au point de contact, orienté dans le sens du coup
// (pointe longue vers l'avant tangentiel, éclats courts en arrière) :
// étoile facettée deux tons cerclée d'encre, pic bref tenu par
// l'alpha du swoosh (plein en actif, dissipation en recovery).
function drawContactSpark(ctx, cx, cy, angle, size, cols, alpha) {
  const a = clamp(alpha, 0, 1);
  if (a <= 0.03 || size <= 0) return;
  const ux = Math.cos(angle), uy = Math.sin(angle);
  const px = -uy, py = ux;
  const spikes = [
    [1.0, 0.16], [0.42, 0.52], [-0.18, 0.34], [-0.55, 0.10],
    [-0.18, -0.34], [0.42, -0.52],
  ];
  ctx.save();
  ctx.beginPath();
  spikes.forEach(([along, side], i) => {
    const vx = cx + (ux * along + px * side) * size;
    const vy = cy + (uy * along + py * side) * size;
    if (i === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
    const notchA = along * 0.38, notchS = side * 0.38 + (i % 2 ? 0.10 : -0.10);
    ctx.lineTo(cx + (ux * notchA + px * notchS) * size,
      cy + (uy * notchA + py * notchS) * size);
  });
  ctx.closePath();
  ctx.fillStyle = rgba(cols.color, 0.85 * a);
  ctx.fill();
  ctx.strokeStyle = rgba(INK, 0.9 * a);
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + ux * size * 0.62, cy + uy * size * 0.62);
  ctx.lineTo(cx + px * size * 0.20, cy + py * size * 0.20);
  ctx.lineTo(cx - ux * size * 0.30, cy - uy * size * 0.30);
  ctx.lineTo(cx - px * size * 0.20, cy - py * size * 0.20);
  ctx.closePath();
  ctx.fillStyle = rgba(CREAM, 0.95 * a);
  ctx.fill();
  ctx.restore();
}

// Couche 1, anticipation : pendant le startup, glyphes élémentaires
// qui convergent vers la main meneuse en se resserrant avec la
// charge, chevrons orientés vers l'avant. Rien n'est ajouté au
// startup moteur : c'est la lecture du wind-up existant.
function drawAttackAnticipation(ctx, pose, toWorld, facing, cols, element, anim, tier, t) {
  if (!anim || anim.phase !== 'startup') return;
  const lead = pose.leadLimb && pose[pose.leadLimb] ? pose[pose.leadLimb][2] : pose.armF[2];
  const c = toWorld(lead);
  const k = clamp(num(anim.charge, 0.4), 0, 1);
  const tierK = 1 + tier * 0.35;
  const radius = (58 - 26 * k) * tierK;
  const alpha = 0.25 + 0.55 * k;
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + t * (2.2 + tier) * facing;
    drawElementGlyph(ctx, element,
      c[0] + Math.cos(a) * radius, c[1] + Math.sin(a) * radius * 0.82,
      (5 + 5 * k) * tierK, a + Math.PI, cols, alpha * 0.8, i * 19);
  }
  // Chevrons de charge pointés dans le sens du coup, devant la main.
  ctx.strokeStyle = rgba(cols.color, alpha);
  ctx.lineWidth = 2.6 + tier * 0.7;
  ctx.lineCap = 'round';
  for (let i = 0; i < 2; i++) {
    const bx = c[0] + facing * (20 + i * 16) * tierK * (1.25 - 0.45 * k);
    const by = c[1];
    const s = (9 + i * 3) * tierK;
    ctx.beginPath();
    ctx.moveTo(bx - facing * s * 0.7, by - s);
    ctx.lineTo(bx + facing * s * 0.5, by);
    ctx.lineTo(bx - facing * s * 0.7, by + s);
    ctx.stroke();
  }
  ctx.restore();
}

// Smear d'attaque en cinq couches, derrière le corps : forme
// principale (croissant + sprite postérisé), traînée (échos du
// croissant en arrière du balayage), formes dures par élément
// (facettes terre/glace, chevrons Bézier air, zigzag sec foudre,
// sprites explosion/vague feu/eau agrandis), débris de dissipation
// le long de l'arc. Le spark de contact est dessiné après le corps
// (drawAttackSpark). Bord externe du croissant = rayon du coup.
function drawAttackSmear(ctx, pose, toWorld, facing, cols, element, t, tier = 1) {
  const sw = pose.swoosh;
  if (!sw) return;
  const swAlpha = clamp(num(sw.alpha, 0.8), 0, 1);
  if (swAlpha <= 0.02) return;
  const spec = SMEAR_TIERS[clamp(tier, 0, 4)];
  const c = toWorld([sw.x, sw.y]);
  const a0raw = facing > 0 ? sw.a0 : Math.PI - sw.a0;
  const a1raw = facing > 0 ? sw.a1 : Math.PI - sw.a1;
  const anti = (sw.a1 < sw.a0) !== (facing < 0);
  const dir = anti ? -1 : 1;
  let sweep = (a1raw - a0raw) * dir;
  while (sweep < 0) sweep += TAU;
  while (sweep > TAU) sweep -= TAU;
  // Balayage étendu vers la longueur cible du palier : 65 % de
  // l'extension en arrière (traînée), 35 % en avant (follow-through),
  // plafond 3,4 rad pour ne pas enrouler le personnage.
  const targetSweep = clamp(spec.len / Math.max(18, sw.r), sweep, 3.4);
  const extra = Math.max(0, targetSweep - sweep);
  const a0 = a0raw - dir * extra * 0.65;
  const a1 = a1raw + dir * extra * 0.35;
  sweep = targetSweep;
  const midA = (a0 + a1) / 2;
  const swFam = element === 'air' ? 'slash' : (DA1_FAMILY[element] || 'slash');
  // Sprite postérisé deux tons cerclé noir, taille du palier
  // (feu/eau : explosion/vague encore agrandies), alpha dilué
  // décroissant avec la taille : pic bref, jamais un voile durable.
  const spriteW = spec.len * (element === 'feu' || element === 'eau' ? 1.18 : 1);
  drawSprite(ctx, swFam, 1,
    c[0] + Math.cos(midA) * sw.r * 0.72, c[1] + Math.sin(midA) * sw.r * 0.72,
    spriteW, { alpha: spec.spriteAlpha * swAlpha, rot: midA + (anti ? -0.5 : 0.5),
      flip: facing < 0, tone: cols.color, tone2: cols.color2 });
  const width = clamp(Math.max(num(sw.width, 9) * 1.7, spec.width), 10, 84);
  const steps = 16;
  const crescent = (wMul, rOff, angOff = 0) => {
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const a = a0 + angOff + dir * sweep * frac;
      const rr = sw.r + rOff;
      const px = c[0] + Math.cos(a) * rr, py = c[1] + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    for (let i = steps; i >= 0; i--) {
      const frac = i / steps;
      const a = a0 + angOff + dir * sweep * frac;
      const thick = width * wMul * Math.pow(Math.sin(Math.PI * clamp(frac, 0.02, 0.98)), 0.65);
      const rr = Math.max(4, sw.r + rOff - thick);
      ctx.lineTo(c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr);
    }
    ctx.closePath();
  };
  // Couche traînée : échos en arrière du balayage, de plus en plus
  // pâles et rentrés (le second seulement sur les gros paliers).
  crescent(0.72, -width * 0.55, -dir * 0.38);
  ctx.fillStyle = rgba(cols.color2, spec.fillAlpha * 0.38 * swAlpha);
  ctx.fill();
  if (tier >= 2) {
    crescent(0.5, -width * 0.95, -dir * 0.72);
    ctx.fillStyle = rgba(cols.color2, spec.fillAlpha * 0.22 * swAlpha);
    ctx.fill();
  }
  // Forme principale : croissant fuselé, bord externe = rayon coup.
  crescent(1, 0);
  ctx.fillStyle = rgba(cols.color, spec.fillAlpha * swAlpha);
  ctx.fill();
  ctx.strokeStyle = rgba(INK, 0.88 * swAlpha);
  ctx.lineWidth = 2.6;
  ctx.stroke();
  crescent(0.45, -width * 0.32);
  ctx.fillStyle = rgba(CREAM, 0.88 * swAlpha);
  ctx.fill();
  // Formes dures par élément, orientées dans le sens du coup.
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (element === 'terre' || element === 'glace') {
    // Facettes : rayons droits du bord interne au bord externe,
    // polygones d'éclats le long de l'arc, cerclés d'encre.
    ctx.strokeStyle = rgba(INK, 0.65 * swAlpha);
    ctx.lineWidth = 2;
    for (let i = 1; i < 6; i++) {
      const a = a0 + dir * sweep * (i / 6);
      line(ctx,
        c[0] + Math.cos(a) * Math.max(6, sw.r - width * 0.85),
        c[1] + Math.sin(a) * Math.max(6, sw.r - width * 0.85),
        c[0] + Math.cos(a) * sw.r, c[1] + Math.sin(a) * sw.r);
    }
    for (let i = 0; i < 5; i++) {
      const frac = 0.15 + (i / 4) * 0.7;
      const a = a0 + dir * sweep * frac;
      const rr = sw.r - width * 0.3;
      const gx = c[0] + Math.cos(a) * rr, gy = c[1] + Math.sin(a) * rr;
      const s = spec.glyphSize * (0.8 + hash(i * 131) * 0.7);
      const ta = a + dir * Math.PI / 2;
      ctx.fillStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.85 * swAlpha);
      ctx.strokeStyle = rgba(INK, 0.8 * swAlpha);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(gx + Math.cos(ta) * s * 1.5, gy + Math.sin(ta) * s * 1.5);
      ctx.lineTo(gx + Math.cos(a) * s * 0.7, gy + Math.sin(a) * s * 0.7);
      ctx.lineTo(gx - Math.cos(ta) * s * 1.1, gy - Math.sin(ta) * s * 1.1);
      ctx.lineTo(gx - Math.cos(a) * s * 0.6, gy - Math.sin(a) * s * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (element === 'terre') {
      // Ondes de sol le long du balayage : anneaux elliptiques de
      // poussière (alternance trait plein / nappe diluée) que la
      // glace n'a pas — terre = facettes + ellipses, glace =
      // facettes seules, foudre = zigzags secs.
      for (let i = 0; i < 4; i++) {
        const frac = 0.18 + (i / 3) * 0.64;
        const a = a0 + dir * sweep * frac;
        const rr = sw.r - width * 0.55;
        const gx = c[0] + Math.cos(a) * rr, gy = c[1] + Math.sin(a) * rr;
        const s = spec.glyphSize * (1.6 + frac * 1.1);
        ctx.beginPath();
        ctx.ellipse(gx, gy, s, s * 0.34, a + dir * Math.PI / 2, 0, TAU);
        if (i % 2) {
          ctx.fillStyle = rgba(cols.color2, 0.34 * swAlpha);
          ctx.fill();
        } else {
          ctx.strokeStyle = rgba(cols.color, 0.62 * swAlpha);
          ctx.lineWidth = 2.2;
          ctx.stroke();
        }
      }
    }
  } else if (element === 'air') {
    // Chevrons Bézier : arcs de pression emboîtés qui pointent dans
    // le sens du balayage, bord externe sur le rayon du coup.
    for (let i = 0; i < 4; i++) {
      const frac = 0.2 + (i / 3) * 0.62;
      const a = a0 + dir * sweep * frac;
      const rr = sw.r - width * (0.18 + i * 0.16);
      const gx = c[0] + Math.cos(a) * rr, gy = c[1] + Math.sin(a) * rr;
      const ta = a + dir * Math.PI / 2;
      const s = spec.glyphSize * (1.5 - i * 0.22);
      ctx.strokeStyle = rgba(i % 2 ? cols.color : cols.color2, 0.9 * swAlpha);
      ctx.lineWidth = 3.4 - i * 0.5;
      ctx.beginPath();
      ctx.moveTo(gx - Math.cos(ta) * s + Math.cos(a) * s * 0.8,
        gy - Math.sin(ta) * s + Math.sin(a) * s * 0.8);
      ctx.quadraticCurveTo(gx + Math.cos(ta) * s * 0.35, gy + Math.sin(ta) * s * 0.35,
        gx - Math.cos(ta) * s - Math.cos(a) * s * 0.8,
        gy - Math.sin(ta) * s - Math.sin(a) * s * 0.8);
      ctx.stroke();
    }
  } else if (element === 'foudre') {
    // Zigzag sec le long de l'arc : treize segments droits par
    // trait, cerclés noir, régénérés par pas discret, pointe au
    // contact. Aucune ellipse, aucun remplissage : lineTo pur.
    const stepT = Math.floor(t * 24);
    for (const [wdt, style, rrOff] of [
      [5.5, rgba(INK, 0.85 * swAlpha), -width * 0.42],
      [3, rgba(cols.color2, 0.95 * swAlpha), -width * 0.42],
      [2, rgba(cols.color, 0.8 * swAlpha), -width * 0.78],
    ]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = wdt;
      ctx.beginPath();
      const n = 13;
      for (let i = 0; i <= n; i++) {
        const frac = i / n;
        const a = a0 + dir * sweep * frac;
        const jitter = (i === 0 || i === n) ? 0
          : (hash(stepT * 37 + i * 11) - 0.5) * width * 0.55;
        const rr = sw.r + rrOff + jitter;
        const px = c[0] + Math.cos(a) * rr, py = c[1] + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
  // Dissipation : débris glyphes le long de l'arc, plus gros et
  // plus denses vers le contact, éteints vers la traînée.
  for (let i = 0; i < spec.glyphs; i++) {
    const frac = 0.06 + (i / Math.max(1, spec.glyphs - 1)) * 0.88;
    const a = a0 + dir * sweep * frac;
    const rr = sw.r - width * (0.25 + hash(i * 179) * 0.45);
    drawElementGlyph(ctx, element,
      c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr,
      spec.glyphSize * (0.55 + frac * 0.8) + hash(i * 181 + Math.floor(t * 12)) * 3,
      a + dir * Math.PI / 2, cols, (0.35 + 0.6 * frac) * swAlpha, i * 13);
  }
}

// Spark de contact dessiné après le corps, à l'extrémité avant du
// balayage (point de contact), orienté tangentiellement dans le
// sens du coup. Même géométrie étendue que drawAttackSmear.
function drawAttackSpark(ctx, pose, toWorld, facing, cols, tier = 1) {
  const sw = pose.swoosh;
  if (!sw) return;
  const swAlpha = clamp(num(sw.alpha, 0.8), 0, 1);
  if (swAlpha <= 0.05) return;
  const spec = SMEAR_TIERS[clamp(tier, 0, 4)];
  const c = toWorld([sw.x, sw.y]);
  const a0raw = facing > 0 ? sw.a0 : Math.PI - sw.a0;
  const a1raw = facing > 0 ? sw.a1 : Math.PI - sw.a1;
  const anti = (sw.a1 < sw.a0) !== (facing < 0);
  const dir = anti ? -1 : 1;
  let sweep = (a1raw - a0raw) * dir;
  while (sweep < 0) sweep += TAU;
  while (sweep > TAU) sweep -= TAU;
  const extra = Math.max(0, clamp(spec.len / Math.max(18, sw.r), sweep, 3.4) - sweep);
  const aEnd = a1raw + dir * extra * 0.35;
  const tipX = c[0] + Math.cos(aEnd) * sw.r;
  const tipY = c[1] + Math.sin(aEnd) * sw.r;
  drawContactSpark(ctx, tipX, tipY, aEnd + dir * Math.PI / 2,
    spec.spark, cols, swAlpha);
}

export function drawStickman(ctx, f, time = 0) {
  if (!ctx || !f) return;
  const t = num(time, 0);
  const x = num(f.x, 0);
  const y = num(f.y, 0);
  const facing = f.facing < 0 ? -1 : 1;
  const state = f.state || 'idle';
  const stateTime = num(f.stateTime, 0);
  const cols = colorsOf(f);
  // Corde du grappin (lasso) : ruban d'eau ondulant de la main à
  // l'ancre, éclaboussure au point d'accroche. Coordonnées monde.
  if (f.grapple && Number.isFinite(f.grapple.x)) {
    ctx.save();
    ctx.lineCap = 'round';
    const gx = f.grapple.x, gy = f.grapple.y;
    const hx = x + facing * 18, hy = y - 82;
    const mx = (hx + gx) / 2 + Math.sin(t * 7) * 7;
    const my = (hy + gy) / 2 + Math.cos(t * 6) * 5;
    // Corde pleine = active (jamais pointillée), pinceau indigo effilé.
    ctx.strokeStyle = rgba(cols.color, 0.92);
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo(mx, my, gx, gy);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color2, 0.85);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo(mx, my - 3, gx, gy);
    ctx.stroke();
    drawSprite(ctx, 'vague', 0, gx, gy, 54, { alpha: 0.55, flip: gx < hx, tone: cols.color, tone2: cols.color2 });
    ctx.fillStyle = rgba(cols.color2, 0.95);
    for (let i = 0; i < 5; i++) {
      const a = t * 3 + i * (TAU / 5);
      ctx.beginPath();
      ctx.arc(gx + Math.cos(a) * 8, gy + Math.sin(a) * 6, 2.4, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  const isP2 = f.label ? String(f.label).includes('2') : f.playerIndex === 1;
  const accent = PLAYER_ACCENTS[isP2 ? 1 : 0];
  const label = f.label || (isP2 ? 'J2' : 'J1');
  const percent = num(f.percent, 0);

  // Transition douce entre états, durée différenciée selon la transition
  // (blendDurationFor). Réactions immédiates sans blend : dead, dodge,
  // grabbed, throw ; hurt blend court 0,05 s. Le temps qui recule
  // (nouveau match) réinitialise le cache.
  const cache = cacheOf(f);
  let dt = 0;
  if (cache.lastTime !== null) dt = t - cache.lastTime;
  if (dt < 0 || dt > 0.5) {
    cache.state = null;
    cache.phase = null;
    cache.fromPose = null;
    cache.tails = null;
    cache.runPhase = null;
    cache.headPos = null;
    cache.footAnchor = null;
    cache.prevLimbs = null;
    cache.gaitAmp = null; cache.gaitAsym = null; cache.gaitRunK = null;
    cache.airK = 0; cache.idleTime = 0; cache.crawlK = 0;
    cache.prevVxGait = null; cache.prevHipX = null; cache.accelSmooth = 0;
    cache.blendFromState = null;
    dt = 0;
  }
  // Téléportation (réapparition) : la tête et la démarche repartent à neuf,
  // la respiration, elle, reste continue.
  if (cache.prevX !== null && Math.hypot(x - cache.prevX, y - cache.prevY) > 260) {
    cache.headPos = null;
    cache.runPhase = null;
    cache.tails = null;
    cache.footAnchor = null;
    cache.prevLimbs = null;
    cache.gaitAmp = null; cache.gaitAsym = null; cache.gaitRunK = null;
    cache.airK = 0; cache.idleTime = 0; cache.crawlK = 0;
    cache.prevVxGait = null; cache.prevHipX = null; cache.accelSmooth = 0;
    cache.blendFromState = null; cache.fromPose = null;
  }
  cache.prevX = x;
  cache.prevY = y;
  const animNow = parseAnim(f, state);
  const rawPose = refinePoseV3(computePose(f, t), f, cache, dt);
  const instant = (s) => s === 'dead' || s === 'dodge' ||
    s === 'grabbed' || s === 'throw';
  const stateChanged = cache.state !== state;
  const phaseChanged = !stateChanged && cache.phase !== animNow.phase &&
    (state === 'attack' || state === 'special' || state === 'ult' || state === 'grab');
  if (stateChanged || phaseChanged) {
    const dur = blendDurationFor(cache.state, state, cache.phase, animNow.phase, animNow.kind);
    if (cache.lastPose && dur > 0 && !instant(state) && !instant(cache.state)) {
      cache.fromPose = cache.lastPose;
      // La transition a eu lieu pendant l'intervalle écoulé : démarrer
      // le blend à t-dt évite une frame de pose gelée puis un rattrapage
      // en rupture de vitesse (blends courts d'attaque inchangés).
      cache.blendStart = dur >= 0.06 ? t - dt : t;
      cache.blendDur = dur;
      cache.blendFromState = cache.state;
      // Origine du blend = position de la frame précédente (celle de la
      // pose source), pas la position courante déjà déplacée.
      cache.blendX = cache.lastDrawX !== null ? cache.lastDrawX : x;
      cache.blendY = cache.lastDrawY !== null ? cache.lastDrawY : y;
      // Pied à ancrer : celui en appui dans la foulée (le plus proche du
      // milieu d'appui), sinon le prochain à se poser, sinon le plus bas.
      cache.blendAnchorLeg = 'legB';
      if (cache.runPhase !== null && cache.gaitDuty) {
        const fracPh = (ph) => ((ph / TAU) % 1 + 1) % 1;
        const uF = fracPh(cache.runPhase);
        const uB = fracPh(cache.runPhase + Math.PI);
        const stanceF = uF < cache.gaitDuty;
        const stanceB = uB < cache.gaitDuty;
        if (stanceF && stanceB) {
          cache.blendAnchorLeg = Math.abs(uF - cache.gaitDuty / 2) <= Math.abs(uB - cache.gaitDuty / 2) ? 'legF' : 'legB';
        } else if (stanceF || stanceB) {
          cache.blendAnchorLeg = stanceF ? 'legF' : 'legB';
        } else {
          cache.blendAnchorLeg = uF >= uB ? 'legF' : 'legB';
        }
      } else if (cache.lastPose.legF[2][1] > cache.lastPose.legB[2][1] + 0.5) {
        cache.blendAnchorLeg = 'legF';
      }
    } else {
      cache.fromPose = null;
    }
    cache.state = state;
  }
  cache.phase = animNow.phase;
  let pose = rawPose;
  if (cache.fromPose) {
    const k = clamp((t - cache.blendStart) / cache.blendDur, 0, 1);
    const locoStates = ['idle', 'run', 'jump', 'fall', 'crouch'];
    const locoBlend = locoStates.includes(cache.blendFromState) && locoStates.includes(state);
    let fromPose = cache.fromPose;
    // Pied d'appui de la pose source ancré au monde pendant le blend :
    // sans cela la pose source figée en coordonnées locales glisse avec
    // le corps (atterrissage en course, départ, arrêt, décollage). Seul
    // le pied d'appui est ancré, le pied en oscillation reste libre ;
    // genou décalé à moitié, décalage en cap doux tanh (une saturation
    // dure créait une rupture de vitesse mesurée de ~16 px/frame²).
    const anchorable = !['hurt', 'dead', 'dodge', 'grabbed', 'throw', 'ult']
      .includes(cache.blendFromState) && state !== 'hurt';
    if (anchorable) {
      const dxL = 34 * Math.tanh(-(x - cache.blendX) * facing / 34);
      // Ancrage vertical atténué au décollage/atterrissage : l'étirement
      // de pointe de pied reste lisible sans tirer le pied sous le sol.
      const dyScale = (state === 'jump' || state === 'fall' ||
        cache.blendFromState === 'jump' || cache.blendFromState === 'fall') ? 0.5 : 1;
      const dyL = 24 * Math.tanh(-(y - cache.blendY) / 24) * dyScale;
      if (dxL !== 0 || dyL !== 0) {
        const leg = fromPose[cache.blendAnchorLeg];
        const shifted = [
          leg[0],
          [leg[1][0] + dxL * 0.45, leg[1][1] + dyL * 0.45],
          [leg[2][0] + dxL, leg[2][1] + dyL],
        ];
        const toeKey = cache.blendAnchorLeg === 'legF' ? 'toeF' : 'toeB';
        const heelKey = cache.blendAnchorLeg === 'legF' ? 'heelF' : 'heelB';
        fromPose = { ...fromPose, [cache.blendAnchorLeg]: shifted };
        if (fromPose[toeKey]) fromPose[toeKey] = [fromPose[toeKey][0] + dxL, fromPose[toeKey][1] + dyL];
        if (fromPose[heelKey]) fromPose[heelKey] = [fromPose[heelKey][0] + dxL, fromPose[heelKey][1] + dyL];
      }
    }
    // Blends courts et amples (accroupissement, attaque bas) : easing
    // léger, sinon smootherstep/easeOut concentrent le trajet de la tête
    // sur une frame (sauts mesurés 10-23 px/frame).
    const gentleBlend = cache.blendFromState === 'crouch' || state === 'crouch' ||
      (state === 'attack' && animNow.kind.includes('down'));
    const lightEase = (v) => v + (smoother01(v) - v) * 0.35;
    const kEased = gentleBlend ? lightEase(k)
      : locoBlend ? smoother01(k) : easeOutCubic(k);
    // Le pied non ancré rejoint la pose cible plus vite : il doit être
    // sur sa trajectoire de foulée avant de se poser, sinon son point
    // de pose glisse pendant la fin du blend (mesuré 3,2 px/frame en
    // dash). Le pied ancré suit le blend normal.
    let legK = null;
    if (locoBlend) {
      const fastK = gentleBlend ? lightEase(Math.min(1, k * 1.35))
        : smoother01(Math.min(1, k * 1.35));
      legK = cache.blendAnchorLeg === 'legF'
        ? { legF: kEased, legB: fastK }
        : { legF: fastK, legB: kEased };
    }
    pose = blendPose(fromPose, rawPose, kEased, legK);
    if (k >= 1) cache.fromPose = null;
  }
  // Pied d'appui ancré au sol pendant attaque/atterrissage, puis inertie
  // de tête sur la pose mélangée, puis colonne courbe finale.
  applyFootAnchor(pose, f, cache, x, y, facing, state);
  const crouchTransition = (state === 'crouch' &&
      clamp(num(f.crouchAmount, 1), 0, 1) > 0.02) ||
    (cache.blendFromState === 'crouch' && state !== 'crouch' &&
      t - cache.blendStart < cache.blendDur + 0.05);
  springHead(pose, cache, dt, crouchTransition);
  pose.spine = spinePoints(pose, num(f.vx, 0) * facing);

  // Smear frames multi-membres (vague 6) : pendant la phase active
  // uniquement (jamais en startup), fantômes interpolés des DEUX
  // membres les plus rapides — un coup qui engage bras + jambe ou les
  // deux bras laisse deux traînées d'arc, la seconde plus pâle.
  // Borné : 2 membres × 2 fantômes max.
  let smear = null;
  if (cache.prevLimbs && animNow.phase === 'active' &&
      (state === 'attack' || state === 'special' || state === 'throw')) {
    const ranked = ['armF', 'armB', 'legF', 'legB']
      .map((key) => ({
        key,
        sp: Math.hypot(pose[key][2][0] - cache.prevLimbs[key][2][0],
          pose[key][2][1] - cache.prevLimbs[key][2][1]),
      }))
      .sort((a, b) => b.sp - a.sp);
    const limbs = ranked
      .filter((r, i) => r.sp > (i === 0 ? 6 : 9))
      .slice(0, 2)
      .map((r) => ({
        key: r.key,
        prev: cache.prevLimbs[r.key].map((p) => [...p]),
        now: pose[r.key].map((p) => [...p]),
        ghosts: r.sp > 16 ? 2 : 1,
        speed: r.sp,
      }));
    if (limbs.length) smear = { limbs };
  }
  const limbSpeeds = {};
  for (const key of ['armF', 'armB', 'legF', 'legB']) {
    limbSpeeds[key] = cache.prevLimbs
      ? Math.hypot(pose[key][2][0] - cache.prevLimbs[key][2][0],
          pose[key][2][1] - cache.prevLimbs[key][2][1])
      : 0;
  }
  cache.prevLimbs = {
    armF: pose.armF.map((p) => [...p]), armB: pose.armB.map((p) => [...p]),
    legF: pose.legF.map((p) => [...p]), legB: pose.legB.map((p) => [...p]),
  };
  cache.lastPose = pose;
  cache.lastTime = t;
  cache.lastDrawX = x;
  cache.lastDrawY = y;

  const burn = statusValue(f, 'burn', 'burning');
  const slow = statusValue(f, 'slow', 'slowed');
  const frozen = statusValue(f, 'frozen');
  const stun = statusValue(f, 'stun', 'shieldStun');

  // Apparition vague 4 : offset/échelle de la seule pose dessinée.
  // Action immédiate pendant l'apparition (contrôle jamais retardé) :
  // le corps revient presque à sa vraie place pour que la hitbox se lise.
  const spawnRaw = state === 'dead' ? null
    : spawnStateOf(f.element, f.spawnT, f.playerIndex === 1 ? 1 : 0);
  const spawn = spawnRaw && !spawnRaw.done ? spawnRaw : null;
  const spawnK = spawn && ['attack', 'special', 'ult', 'grab', 'throw', 'dodge', 'hurt']
    .includes(state) ? 0.3 : 1;

  // Transformation locale -> monde (miroir selon facing, roulade éventuelle).
  const toWorld = ([lx, ly]) => {
    // Squash & stretch autour des pieds, lean = haut du corps décalé.
    let px = lx * pose.squashX + (-ly) * pose.lean;
    let py = ly * pose.squashY + pose.bob;
    if (spawn) {
      px = px * (1 + (spawn.scaleX - 1) * spawnK) + spawn.offsetX * spawnK;
      py = py * (1 + (spawn.scaleY - 1) * spawnK) + spawn.offsetY * spawnK;
    }
    if (pose.roll) {
      const cx = 0;
      const cy = -44;
      const cos = Math.cos(pose.roll);
      const sin = Math.sin(pose.roll);
      const dx = px - cx;
      const dy = py - cy;
      px = cx + dx * cos - dy * sin;
      py = cy + dx * sin + dy * cos;
    }
    return [x + px * facing, y + py];
  };
  const mapPts = (pts) => pts.map(toWorld);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Clignotement d'invulnérabilité (réapparition) et fondu de mort.
  // Pendant l'apparition, pas de clignotement : la révélation progressive
  // (alpha >= 0,38) et l'effet élémentaire signalent l'invulnérabilité,
  // le clignotement reprend ensuite pour le reste des 2 s inchangées.
  let alpha = 1;
  const invuln = f.invuln === true || (typeof f.invuln === 'number' && f.invuln > 0);
  if (spawn) {
    alpha = spawnK < 1 ? Math.max(spawn.alpha, 0.85) : spawn.alpha;
  } else if (invuln && state !== 'dead') {
    alpha = Math.sin(t * 26) > 0 ? 1 : 0.32;
  }
  if (state === 'dead') alpha = clamp(1 - stateTime / 0.9, 0.12, 1);
  ctx.globalAlpha = alpha;

  const center = toWorld([0, -46]);

  // Ombre portée dynamique sur la plateforme sous les pieds (pas en
  // aperçu carte : le socle est dessiné par drawElementPreview).
  if (!f.preview) drawDynamicShadow(ctx, x, y, alpha);

  // Couche arrière de l'apparition (colonne, tourbillon, éclair, fissure).
  if (spawn) {
    drawSpawnFx(ctx, f, cols, t, spawn, 'back');
    ctx.globalAlpha = alpha;
  }

  // Traînée de lancement : à haut % et forte vélocité, le corps laisse
  // des silhouettes élémentaires derrière lui, d'autant plus longues
  // que l'éjection est violente.
  const speedNow = Math.hypot(num(f.vx, 0), num(f.vy, 0));
  const trailK = clamp((percent - 55) / 110, 0, 1) * clamp(speedNow / 950, 0, 1);
  if ((state === 'hurt' || trailK > 0.25) && speedNow > 420) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    const ux = num(f.vx, 0) / speedNow;
    const uy = num(f.vy, 0) / speedNow;
    const ghosts = 3 + Math.floor(trailK * 4);
    for (let i = ghosts; i >= 1; i--) {
      const d = i * (13 + trailK * 15);
      const gx = center[0] - ux * d;
      const gy = center[1] - uy * d;
      const ga = 0.30 * (1 - i / (ghosts + 1)) * (0.35 + trailK);
      drawGhostLimb(ctx,
        [[gx - uy * 24, gy + ux * 24], [gx, gy], [gx + uy * 28, gy - ux * 28]],
        rgba(cols.color, ga), 9 - i * 0.7);
      ctx.fillStyle = rgba(cols.color2, ga * 0.8);
      ctx.beginPath();
      ctx.arc(gx + uy * 34, gy - ux * 34, Math.max(1.6, 8.5 - i * 0.7), 0, TAU);
      ctx.fill();
      // Forme signature de l'élément dans le sillage.
      drawTrailShape(ctx, f.element, gx, gy, ux, uy,
        Math.max(4, 13 - i * 1.3), cols, ga * 1.5, t, i);
    }
    // Lignes de vitesse.
    ctx.strokeStyle = rgba(INK, 0.30 * trailK + 0.10);
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const off = (hash(i * 163) - 0.5) * 74;
      const len = 42 + trailK * 85;
      const sx = center[0] - uy * off;
      const sy = center[1] + ux * off;
      line(ctx, sx, sy, sx - ux * len, sy - uy * len);
    }
    ctx.restore();
  }

  // Afterimages d'esquive : silhouettes translucides de la pose, décalées
  // en arrière du déplacement, fondues selon l'avancement de la roulade.
  if (state === 'dodge') {
    const dp = clamp(stateTime / 0.36, 0, 1);
    const dirX = Math.abs(num(f.vx, 0)) > 40 ? Math.sign(num(f.vx, 0)) : facing;
    ctx.save();
    for (let i = 3; i >= 1; i--) {
      const off = -dirX * i * 21 * (0.5 + dp);
      ctx.globalAlpha = alpha * 0.17 * (1 - i / 4);
      const ghostColor = rgba(cols.color, 0.85);
      const shift = (pts) => mapPts(pts).map(([px, py]) => [px + off, py + i * 1.5]);
      drawGhostLimb(ctx, shift(pose.legB), ghostColor, 10.5);
      drawGhostLimb(ctx, shift(pose.armB), ghostColor, 7.0);
      drawGhostLimb(ctx, shift(pose.legF), ghostColor, 11);
      drawGhostLimb(ctx, shift(pose.armF), ghostColor, 7.4);
      const gh = shift([pose.head])[0];
      ctx.fillStyle = ghostColor;
      ctx.beginPath();
      ctx.arc(gh[0], gh[1], 13.5, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = alpha;
  }

  // Aura élémentaire (spécial, ultime, esquive, % élevé) : arcs
  // pleins interrompus + glyphes en couronne, derrière le corps.
  // Aucun lavis dégradé : le combattant n'est jamais voilé.
  const dangerAura = percent >= 100 ? clamp((percent - 100) / 120, 0, 0.55) : 0;
  const aura = Math.max(pose.aura, dangerAura);
  if (aura > 0.58) {
    const r = 44 + 20 * aura;
    ctx.save();
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.38 * aura + 0.08);
      ctx.lineWidth = 3 - i * 0.6;
      const a0 = t * (state === 'ult' ? 2.6 : 0.9) * (i % 2 ? -1 : 1) + i * 2.1;
      ctx.beginPath();
      ctx.ellipse(center[0], center[1], r - i * 7, (r - i * 7) * 1.18, 0, a0, a0 + Math.PI * 1.15);
      ctx.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + t * (state === 'ult' ? 2.2 : 0.8);
      drawElementGlyph(ctx, f.element,
        center[0] + Math.cos(a) * r, center[1] + Math.sin(a) * r * 1.18,
        5 + 3 * aura, a + Math.PI / 2, cols, 0.6 * aura + 0.12, i * 13);
    }
    ctx.restore();
  }

  // Anneau au sol / repère joueur : J1 plein encre, J2 double plein
  // vermillon (pointillé réservé au futur, jamais à l'identité).
  // Omis en aperçu carte : le socle encre/or de drawElementPreview
  // porte déjà le repère au sol.
  if (!f.preview) {
  ctx.strokeStyle = rgba(accent, 0.85);
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.ellipse(x, y + 3, 24, 6.5, 0, 0, TAU);
  ctx.stroke();
  if (isP2) {
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(x, y + 3, 30, 8.5, 0, 0, TAU);
    ctx.stroke();
  }
  }

  // Traînée d'esquive.
  if (state === 'dodge') {
    ctx.strokeStyle = rgba(cols.color, 0.4);
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      const off = (i + 1) * 15 * -facing;
      ctx.beginPath();
      ctx.arc(x + off, y - 42, 30 - i * 5, -1.1, 1.1, facing < 0);
      ctx.stroke();
    }
  }

  // Bouclier par élément (vague 3) : dôme de flammes, bulle, mur de
  // pierre, sphère de vent, champ statique, dôme cristal. Rayon moteur
  // inchangé (shieldHp), fissures communes quand il est faible.
  const shielding = f.shielding === true || state === 'shield';
  let shieldR = 0;
  if (shielding) {
    let hp = num(f.shieldHp, 1);
    if (hp > 1) hp /= 60; // shieldHp du moteur : 0..60
    hp = clamp(hp, 0.12, 1);
    shieldR = 34 + 24 * hp + Math.sin(t * 6) * 1.6;
    drawShieldShape(ctx, f.element, center, shieldR, facing, cols, t);
    if (hp < 0.38) {
      ctx.strokeStyle = 'rgba(19,18,16,0.7)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 4; i++) {
        const a = hash(i * 67) * TAU;
        let px = center[0] + Math.cos(a) * shieldR * 0.35;
        let py = center[1] + Math.sin(a) * shieldR * 0.35;
        ctx.beginPath();
        ctx.moveTo(px, py);
        for (let s = 0; s < 3; s++) {
          px += Math.cos(a + (hash(i * 71 + s) - 0.5)) * shieldR * 0.22;
          py += Math.sin(a + (hash(i * 73 + s) - 0.5)) * shieldR * 0.22;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }
  }

  // Corps noir plein : arrière charbon #2e2c29, avant #131210,
  // formes fuselées continues au gabarit de l'élément. Flash victime :
  // silhouette crème cernée d'encre 1-2 frames, pilotée par
  // f.hitFlash (gelé pendant le hitstop, lisible sur l'impact) ;
  // repli hurt < 2/60 s pour les aperçus sans moteur.
  const flash = num(f.hitFlash, 0) > 0
    || (state === 'hurt' && stateTime < 2 / 60);
  const farColor = flash ? PAPER_HI : INK_FAR;
  const nearColor = flash ? PAPER_HI : INK_BODY;
  const torsoColor = flash ? PAPER_HI : INK_BODY;
  const edge = flash ? INK : null;
  const body = bodyOf(f.element);
  const T = body.thick;
  // Poing fuselé intégré : diamètre 0,30 D modulé par le gabarit
  // d'élément (body.fist relatif à 6,8), meneur grossi à l'impact
  // tenu (1,22, sans dépasser l'emprise du coup).
  const fistBoost = animNow.phase === 'active'
    && (state === 'attack' || state === 'special' || state === 'grab') ? 1.22 : 1;
  const fistR = (key) => 0.15 * HEAD_D * (body.fist / 6.8)
    * (pose.leadLimb === key ? fistBoost : 1);
  // Échelle écran courante (zoom caméra ou échelle menu/aperçu) pour
  // compenser l'épaisseur minimale des bras au dézoom. Lecture
  // défensive : les faux contextes de test n'ont pas de transformée.
  let screenScale = 1;
  try {
    const m = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
    if (m && typeof m.a === 'number') screenScale = Math.hypot(m.a, m.b) || 1;
  } catch { screenScale = 1; }
  // Le bras avant croise-t-il le torse ? Distance coude/main à l'axe
  // bassin-poitrine sous ~15,5 px : liseré crème de séparation.
  const armCrossesTorso = (() => {
    const A = pose.hip, B = pose.chest;
    const abx = B[0] - A[0], aby = B[1] - A[1];
    const len2 = abx * abx + aby * aby || 1;
    const distTo = (pt) => {
      const k = clamp(((pt[0] - A[0]) * abx + (pt[1] - A[1]) * aby) / len2, 0, 1);
      return Math.hypot(pt[0] - (A[0] + abx * k), pt[1] - (A[1] + aby * k));
    };
    return Math.min(distTo(pose.armF[1]), distTo(pose.armF[2])) < 15.5;
  })();

  const hip = toWorld(pose.hip);
  const chest = toWorld(pose.chest);
  const head = toWorld(pose.head);
  const headR = 14; // D = 28, hauteur ~97 px

  if (slow > 0) drawSlowTrail(ctx, f, hip, head, facing, t);
  drawElementBack(ctx, f.element, chest, facing, cols, t);
  // Attaque en cinq couches : anticipation (startup), smear derrière
  // le corps au palier 1v1, spark de contact après le corps.
  const atkTier = attackTierOf(animNow, state);
  // Ultime sans swoosh de pose (phénix, rupture, raz-de-marée…) :
  // grand arc générique au palier ultime pendant la phase active,
  // l'effet moteur porte ensuite l'emprise réelle.
  if (state === 'ult' && !pose.swoosh && animNow.phase === 'active') {
    pose.swoosh = { x: 6, y: -62, r: 64, a0: -2.4, a1: 0.9, alpha: 0.85, width: 14 };
  }
  if (state === 'attack' || state === 'special' || state === 'ult') {
    drawAttackAnticipation(ctx, pose, toWorld, facing, cols, f.element, animNow, atkTier, t);
    ctx.globalAlpha = alpha;
  }
  drawAttackSmear(ctx, pose, toWorld, facing, cols, f.element, t, atkTier);
  ctx.globalAlpha = alpha;

  // Smear multi-membres : croissant d'extrémité du membre le plus
  // rapide (pointe au contact actuel) + fantômes pleins des deux
  // membres les plus rapides, phase active seulement.
  if (smear) {
    ctx.save();
    smear.limbs.forEach((limb, li) => {
      if (li === 0) {
        const from = mapPts([limb.prev[2]])[0];
        const to = mapPts([limb.now[2]])[0];
        drawTipCrescent(ctx, from, to,
          clamp(limb.speed * 0.6, 8, 30), cols, 0.95);
      }
      for (let i = limb.ghosts; i >= 1; i--) {
        const k = i / (limb.ghosts + 1);
        const ghost = limb.prev.map((pt, j) => lerpPt(pt, limb.now[j], k));
        ctx.globalAlpha = alpha * (i === limb.ghosts ? 0.20 : 0.32) * (li ? 0.55 : 1);
        drawGhostLimb(ctx, mapPts(ghost), rgba(cols.color, 0.9),
          (limb.key.startsWith('leg') ? 11.4 : 7.4) * T * (li ? 0.9 : 1));
      }
    });
    ctx.restore();
    ctx.globalAlpha = alpha;
  }

  if (state === 'dodge') {
    const dp = clamp(stateTime / 0.36, 0, 1);
    const dirX = Math.abs(num(f.vx, 0)) > 40 ? Math.sign(num(f.vx, 0)) : facing;
    drawDodgeFx(ctx, f.element, center, y, dirX, cols, t, dp);
    ctx.globalAlpha = alpha;
  }

  // Ordre prototype : jambe arrière, bras arrière anthracite franc
  // #2e2c29, torse, pans du bandeau, jambe avant, tête, bras avant
  // noir plein à liseré crème quand il croise le torse. Bras au
  // profil effilé 0,26/0,24/0,17/0,20/0,13/0,30 D (drawArm).
  const footOf = (toeKey, heelKey) => (pose[toeKey] && pose[heelKey]
    ? { toe: toWorld(pose[toeKey]), heel: toWorld(pose[heelKey]) } : null);
  drawLimb(ctx, mapPts(pose.legB), farColor, 11.4 * T,
    { speed: limbSpeeds.legB, taper: 0.68, edge, foot: footOf('toeB', 'heelB') });
  drawLimb(ctx, mapPts(pose.armB), farColor, 9.4 * T,
    { arm: true, speed: limbSpeeds.armB, edge, fistR: fistR('armB') * 0.92, screenScale });
  drawLimb(ctx, mapPts(pose.spine), torsoColor, 12.8 * T,
    { taper: 1.22, edge });
  drawElementShoulders(ctx, f.element, chest, facing, cols);
  // Pans Verlet par-dessus le dos, derrière la tête.
  updateAndDrawBandana(ctx, cache, f, head, facing, cols.color, dt);
  ctx.globalAlpha = alpha;
  drawLimb(ctx, mapPts(pose.legF), nearColor, 11.4 * T,
    { speed: limbSpeeds.legF, taper: 0.68, edge, foot: footOf('toeF', 'heelF') });

  // Tête pleine, squash d'impact borné (prototype : max 12 %).
  const headSquash = flash ? 0.92 : state === 'hurt' ? 0.95 : 1;
  ctx.fillStyle = flash ? PAPER_HI : INK_BODY;
  ctx.beginPath();
  ctx.ellipse(head[0], head[1], headR * headSquash,
    headR * (2 - headSquash) * 0.96, 0, 0, TAU);
  ctx.fill();
  if (flash) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }
  drawElementCrest(ctx, f.element, head, facing, cols, t);
  // Bandeau frontal : bande sur le front, crâne libre au-dessus
  // (pas une casquette), nœud arrière + point accent joueur.
  ctx.strokeStyle = cols.color;
  ctx.lineWidth = 5.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(head[0] - facing * (headR - 1), head[1] - 4.5);
  ctx.quadraticCurveTo(head[0] + facing * 2, head[1] - 9,
    head[0] + facing * (headR - 0.5), head[1] - 2.5);
  ctx.stroke();
  inkDisc(ctx, head[0] - facing * 12.5, head[1] - 4.5, 3.6, cols.color);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(head[0] - facing * 12.5, head[1] - 4.5, 1.3, 0, TAU);
  ctx.fill();

  drawLimb(ctx, mapPts(pose.armF), nearColor, 9.4 * T,
    { arm: true, speed: limbSpeeds.armF, edge, fistR: fistR('armF'),
      separation: armCrossesTorso, screenScale });
  // Spark d'impact au contact, devant le corps, orienté sens du coup.
  drawAttackSpark(ctx, pose, toWorld, facing, cols, atkTier);
  ctx.globalAlpha = alpha;

  // Œil crème ovale vers l'avant ; plissé à l'impact, croix si
  // mort/sonné/touché.
  const eyeX = head[0] + facing * (6.2 + clamp(num(pose.gaze && pose.gaze[0], 0), -4, 4) * 0.3);
  const eyeY = head[1] + 2.6 + clamp(num(pose.gaze && pose.gaze[1], 0), -3, 3) * 0.3;
  if (state === 'dead' || state === 'hurt' || stun > 0) {
    ctx.strokeStyle = flash ? INK : CREAM;
    ctx.lineWidth = 2.4;
    line(ctx, eyeX - 3.2, eyeY - 3.2, eyeX + 3.2, eyeY + 3.2);
    line(ctx, eyeX + 3.2, eyeY - 3.2, eyeX - 3.2, eyeY + 3.2);
  } else {
    const blink = state === 'idle' && ((t + seedPhase(f)) % 3.4) > 3.28;
    const squint = animNow.phase === 'active'
      && (state === 'attack' || state === 'special');
    ctx.fillStyle = flash ? INK : CREAM;
    ctx.beginPath();
    ctx.ellipse(eyeX, eyeY, 2.6, blink ? 0.6 : squint ? 1.1 : 3.4, 0, 0, TAU);
    ctx.fill();
  }

  // Cristaux de Glace portés par la pose (gants, pointe, couronne,
  // cape…) : pointes facettées translucides, arête centrale blanche,
  // orientées en coordonnées locales (angle 0 = avant, -90 = haut).
  if (pose.crystals) {
    ctx.save();
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    for (const cr of pose.crystals) {
      const base = toWorld([cr.x, cr.y]);
      const ang = (cr.angle || 0) * Math.PI / 180;
      const dx = Math.cos(ang) * facing, dy = Math.sin(ang);
      const len = cr.len || 30, wid = cr.wid || 9;
      const tip = [base[0] + dx * len, base[1] + dy * len];
      const px = -dy, py = dx;
      ctx.fillStyle = rgba(cols.color, 0.88);
      ctx.strokeStyle = rgba(INK, 0.8);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(base[0] + px * wid, base[1] + py * wid);
      ctx.lineTo(tip[0], tip[1]);
      ctx.lineTo(base[0] - px * wid, base[1] - py * wid);
      ctx.lineTo(base[0] - dx * len * 0.22, base[1] - dy * len * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = rgba(cols.color2, 0.95);
      ctx.lineWidth = 1.8;
      line(ctx, base[0], base[1], tip[0], tip[1]);
    }
    ctx.restore();
  }

  // Orbe d'énergie (spécial / ultime).
  if (pose.orb) {
    const o = toWorld([pose.orb.x, pose.orb.y]);
    const flick = 1 + Math.sin(t * 31) * 0.13;
    const r = pose.orb.r * flick;
    const fam = DA1_FAMILY[f.element];
    if (fam) drawSprite(ctx, fam, pose.orb.full ? 1 : 0, o[0], o[1],
      r * 4.2, { alpha: 0.62, tone: cols.color, tone2: cols.color2 });
    // Noyau plat deux tons cerclé d'encre, rayon = charge lisible.
    ctx.fillStyle = rgba(cols.color, 0.9);
    ctx.beginPath();
    ctx.arc(o[0], o[1], r * 1.15, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.85);
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = rgba(cols.color2, 0.95);
    ctx.beginPath();
    ctx.arc(o[0], o[1], r * 0.62, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(CREAM, 0.95);
    ctx.beginPath();
    ctx.arc(o[0] - r * 0.2, o[1] - r * 0.22, r * 0.24, 0, TAU);
    ctx.fill();
    // Anneaux de charge qui se resserrent vers l'orbe. Variante neutre :
    // anneau supplémentaire et pointes doublées, lisible de loin.
    const chargeK = clamp(num(pose.orb.charge, 0.6), 0, 1);
    ctx.strokeStyle = rgba(cols.color2, 0.55 * chargeK);
    ctx.lineWidth = pose.orb.variant ? 2.8 : 2;
    for (let i = 0; i < (pose.orb.variant ? 3 : 2); i++) {
      const ringR = r * (2.6 - chargeK * 0.9) + i * 7;
      // Anneau plein interrompu par rotation : charge active, pas futur.
      const a0 = (i ? 1 : -1) * t * 4 + i * 2.1;
      ctx.beginPath();
      ctx.arc(o[0], o[1], ringR, a0, a0 + Math.PI * 1.45);
      ctx.stroke();
    }
    ctx.strokeStyle = rgba(cols.color2, 0.8);
    ctx.lineWidth = 2;
    const spikes = pose.orb.variant ? 10 : 6;
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * TAU - t * 7;
      const tip = pose.orb.variant ? 2.05 : 1.75;
      line(ctx,
        o[0] + Math.cos(a) * r * 1.25, o[1] + Math.sin(a) * r * 1.25,
        o[0] + Math.cos(a) * r * tip, o[1] + Math.sin(a) * r * tip);
    }
    if (pose.orb.variant) {
      // Cœur blanc franc : la variante est prête, ce n'est plus le neutre.
      ctx.fillStyle = rgba(INK, 0.95);
      ctx.beginPath();
      ctx.arc(o[0], o[1], r * 0.42, 0, TAU);
      ctx.fill();
    }
    if (pose.orb.full) {
      // Pleine charge : halo pulsant en plus du tremblement de pose.
      ctx.strokeStyle = rgba(INK, 0.45 + 0.3 * Math.sin(t * 26));
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(o[0], o[1], r * 2.3, 0, TAU);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // Main de grab par élément (incandescente, lasso, roc, aspiration,
  // arc, givre) à la main meneuse.
  if (state === 'grab') {
    drawGrabFx(ctx, f.element, toWorld(pose.armF[2]), facing, cols, t,
      animNow.phase === 'active');
    ctx.globalAlpha = alpha;
  }

  // Statuts sur le corps (burn/slow/frozen/stun du moteur, booléens acceptés).
  drawStatusOverlay(ctx, f, x, y, head, t, burn, frozen, stun);

  // Couche avant de l'apparition (base d'émergence, arcs, brisure),
  // sous le marqueur joueur qui reste à la vraie position.
  if (spawn) {
    drawSpawnFx(ctx, f, cols, t, spawn, 'front');
    ctx.globalAlpha = alpha;
  }

  // KO : flash + anneau d'onde + éclats.
  if (state === 'dead') drawKoFlash(ctx, center, stateTime, cols);

  // Éjection à haut % : anneau de focus qui se resserre sur le combattant
  // (zoom visuel sans toucher à la caméra du moteur).
  if (state !== 'dead' && percent >= 110 && speedNow > 650) {
    const focusK = clamp((percent - 110) / 90, 0, 1) * clamp(speedNow / 1150, 0, 1);
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = rgba(VERM, 0.35 + 0.5 * focusK);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(center[0], center[1], 66 - focusK * 16, 78 - focusK * 18, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // Direction d'éjection corrigée par la DI, au-dessus du corps et des effets.
  if (state !== 'dead' && !f.preview) drawDiIndicator(ctx, f, center, cols, accent);

  // Marqueur joueur au-dessus de la tête : triangle J1, losange J2 + libellé.
  // Toujours opaque, même pendant le clignotement d'invulnérabilité.
  // Supprimé en aperçu carte (silhouette seule).
  if (state !== 'dead' && !f.preview) {
    ctx.globalAlpha = 1;
    const crouchAmtM = smoother01(clamp(num(f.crouchAmount, state === 'crouch' ? 1 : 0), 0, 1));
    const my = y - lerp(108, 74, crouchAmtM) + Math.sin(t * 3.2 + (isP2 ? 1.6 : 0)) * 2.4;
    // Marqueur nu : forme pleine + libellé à halo crème, aucun
    // cartouche qui masque la crête ou le bandeau.
    ctx.fillStyle = accent;
    ctx.strokeStyle = 'rgba(19,18,16,0.9)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    if (isP2) {
      ctx.moveTo(x, my - 8);
      ctx.lineTo(x + 7, my);
      ctx.lineTo(x, my + 8);
      ctx.lineTo(x - 7, my);
    } else {
      ctx.moveTo(x, my + 7);
      ctx.lineTo(x + 8, my - 6);
      ctx.lineTo(x - 8, my - 6);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.font = "700 11px Georgia, 'Times New Roman', serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(250,245,234,0.9)';
    ctx.strokeText(label, x, my - 10);
    ctx.fillStyle = INK;
    ctx.fillText(label, x, my - 10);
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Aperçu élément (cartes de sélection, vague 5)
// ---------------------------------------------------------------------------
// Réutilise drawStickman (garde, gabarit et accessoires par élément)
// sur un combattant factice PERSISTANT par élément : le cache de rendu
// (WeakMap) et le bandeau gardent leur continuité d'une frame à l'autre,
// aucune allocation par frame. preview:true supprime marqueur J1/J2,
// indicateur DI, ombre plateforme et anneau joueur. Mode lite DA1
// (DA1_LITE, posé ici seul) : silhouette encre conservée, zéro texture,
// zéro sprite — 6 cartes à 30 Hz sous 300 ops/carte,
// combat jamais dégradé.
const previewFighters = new Map();
export function previewFighterFor(element) {
  let f = previewFighters.get(element);
  if (!f) {
    const cols = ELEMENT_COLORS[element] || DEFAULT_COLORS;
    f = {
      element, playerIndex: 0, label: '', preview: true,
      color: cols.color, color2: cols.color2, glow: cols.glow,
      x: 0, y: 0, vx: 0, vy: 0, facing: 1, percent: 0,
      onGround: true, state: 'idle', stateTime: 0,
      crouchAmount: 0, invuln: 0, shieldHp: 1, shielding: false,
      attackAnim: null, charge: 0,
    };
    previewFighters.set(element, f);
  }
  return f;
}
const PREVIEW_ORDER = ['feu', 'eau', 'terre', 'air', 'foudre', 'glace'];
export function drawElementPreview(ctx, element, time = 0, opts = {}) {
  if (!ctx) return;
  const w = Math.max(40, num(opts.w, 176));
  const h = Math.max(40, num(opts.h, 104));
  const t = num(time, 0);
  const cols = ELEMENT_COLORS[element] || DEFAULT_COLORS;
  const phase = Math.max(0, PREVIEW_ORDER.indexOf(element)) * 0.9;
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  // Papier uni + plateforme affinée ligne crème, comme l'arène.
  const groundY = h - 13;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(90,75,55,0.10)';
  for (let i = 0; i < 14; i++) {
    ctx.fillRect(hash(i * 3 + 1) * w, hash(i * 3 + 2) * h, 1.3, 1.3);
  }
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(w * 0.18, groundY + 2);
  ctx.lineTo(w * 0.82, groundY + 2);
  ctx.lineTo(w * 0.72, groundY + 11);
  ctx.lineTo(w * 0.28, groundY + 11);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = CREAM;
  ctx.fillRect(w * 0.18, groundY, w * 0.64, 2.6);
  ctx.fillStyle = rgba(cols.color, 0.85);
  ctx.fillRect(w * 0.18, groundY + 2.6, w * 0.64, 1.8);
  ctx.fillStyle = 'rgba(19,18,16,0.22)';
  ctx.beginPath();
  ctx.ellipse(w / 2, groundY + 1, w * 0.20, 4.5, 0, 0, TAU);
  ctx.fill();
  // Pas d'étincelles montantes en lite : éclaboussures réservées au
  // combat, la carte garde papier, lavis, socle et silhouette.
  // Silhouette DA1 lite, échelle contenue dans la carte.
  const scale = Math.min(w / 168, h / 132);
  const f = previewFighterFor(element);
  f.stateTime = t + phase;
  ctx.translate(w / 2, groundY);
  ctx.scale(scale, scale);
  const prevLite = DA1_LITE;
  DA1_LITE = true;
  try {
    drawStickman(ctx, f, t + phase);
  } finally {
    DA1_LITE = prevLite;
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Duel du menu principal : deux vrais combattants du moteur en grand,
// face à face en garde respirante, sur fond transparent (le décor
// menu généré est en CSS derrière le canvas). Réutilise drawStickman
// à grande échelle : gabarits, accessoires, bandeaux Verlet et bras
// profilés sont ceux du combat, aucune silhouette générée divergente.
// Combattants persistants (cache de rendu et bandeau continus).
// opts : left/right (éléments, défaut feu/glace), cycle (rotation des
// paires toutes les 7 s), groundY, centerX, scale, socle (défaut vrai).
// ---------------------------------------------------------------------------
const menuFighters = [null, null];
function menuFighterFor(side, element) {
  let f = menuFighters[side];
  if (!f) {
    f = {
      element, playerIndex: side, label: '', preview: true,
      x: 0, y: 0, vx: 0, vy: 0, facing: side === 0 ? 1 : -1, percent: 0,
      onGround: true, state: 'idle', stateTime: 0,
      crouchAmount: 0, invuln: 0, shieldHp: 1, shielding: false,
      attackAnim: null, charge: 0,
    };
    menuFighters[side] = f;
  }
  const cols = ELEMENT_COLORS[element] || DEFAULT_COLORS;
  f.element = element;
  f.color = cols.color; f.color2 = cols.color2; f.glow = cols.glow;
  f.facing = side === 0 ? 1 : -1;
  f.state = 'idle';
  return f;
}
const MENU_DUEL_PAIRS = [['feu', 'glace'], ['eau', 'terre'], ['air', 'foudre']];
export function drawMenuDuel(ctx, w, h, time = 0, opts = {}) {
  if (!ctx) return;
  const W = Math.max(80, num(w, 1280));
  const H = Math.max(80, num(h, 720));
  const t = num(time, 0);
  let left = opts.left || 'feu';
  let right = opts.right || 'glace';
  if (opts.cycle && !opts.left && !opts.right) {
    const pair = MENU_DUEL_PAIRS[Math.floor(t / 7) % MENU_DUEL_PAIRS.length];
    [left, right] = pair;
  }
  const groundY = num(opts.groundY, H * 0.86);
  const centerX = num(opts.centerX, W / 2);
  // Grande échelle : hauteur combattant ~72 % du cadre visée, bornée
  // par la largeur pour garder les deux gardes face à face sans
  // contact (à 1280x720 : échelle 3,76, hauteur ~365 px, centres à
  // 384 et 896).
  const scale = num(opts.scale, Math.min((H * 0.72) / 100, W / 340));
  const gap = num(opts.gap, Math.min(W * 0.40, 150 * scale));
  ctx.save();
  ctx.clearRect(0, 0, W, H); // fond transparent : décor CSS derrière
  // Socle commun : dalle encre biseautée, dessus crème, dessous
  // irrégulier seedé, accent vermillon central — même système que
  // les plateformes d'arène, à l'échelle du menu.
  if (opts.socle !== false) {
    const half = gap / 2 + 150 * scale / 3.2;
    const x1 = centerX - half, x2 = centerX + half;
    const depth = 26 * scale / 3.2;
    ctx.fillStyle = 'rgba(19,18,16,0.16)';
    ctx.beginPath();
    ctx.ellipse(centerX, groundY + depth * 0.55, half * 0.92, depth * 0.42, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(x1, groundY + 4);
    ctx.lineTo(x2, groundY + 4);
    ctx.lineTo(x2 - half * 0.10, groundY + depth * 0.55);
    platformUnderside(ctx, x2 - half * 0.10, x1 + half * 0.10, groundY + 4,
      (frac) => depth * (0.45 + Math.sin(frac * Math.PI) * 0.75), 1741, 11);
    ctx.lineTo(x1 + half * 0.10, groundY + depth * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(250,245,234,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1 + half * 0.14, groundY + depth * 0.42);
    ctx.quadraticCurveTo(centerX, groundY + depth * 0.95, x2 - half * 0.14, groundY + depth * 0.42);
    ctx.stroke();
    ctx.fillStyle = CREAM;
    ctx.fillRect(x1, groundY, x2 - x1, 4);
    ctx.fillStyle = VERM;
    ctx.beginPath();
    ctx.moveTo(centerX, groundY + depth * 1.18);
    ctx.lineTo(centerX + 7, groundY + depth * 0.72);
    ctx.lineTo(centerX - 7, groundY + depth * 0.72);
    ctx.closePath();
    ctx.fill();
  }
  // Deux gardes respirantes face à face, déphasées pour ne pas
  // respirer en miroir mécanique.
  const sides = [
    { f: menuFighterFor(0, left), x: centerX - gap / 2, phase: 0 },
    { f: menuFighterFor(1, right), x: centerX + gap / 2, phase: 1.9 },
  ];
  for (const side of sides) {
    side.f.stateTime = t + side.phase;
    ctx.save();
    ctx.translate(side.x, groundY);
    ctx.scale(scale, scale);
    drawStickman(ctx, side.f, t + side.phase);
    ctx.restore();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Projectiles
// ---------------------------------------------------------------------------

export function drawProjectile(ctx, p, time = 0) {
  if (!ctx || !p) return;
  const t = num(time, 0);
  const x = num(p.x, 0);
  const y = num(p.y, 0);
  const vx = num(p.vx, 0);
  const vy = num(p.vy, 0);
  const r = clamp(num(p.radius, num(p.size, 12)), 3, 60);
  const cols = colorsOf(p);
  const speed = Math.hypot(vx, vy);
  const angle = speed > 1 ? Math.atan2(vy, vx) : 0;
  const element = p.element || '';

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Traînée derrière le projectile : longueur et densité selon la vitesse,
  // gouttelettes/étincelles déterministes qui s'écartent du sillage.
  if (speed > 30) {
    ctx.globalCompositeOperation = 'multiply';
    const trailN = 7 + Math.floor(clamp(speed / 260, 0, 7));
    const stretch = clamp(speed / 900, 0.4, 1.9);
    for (let i = 1; i <= trailN; i++) {
      const d = i * r * 1.05 * stretch;
      const wob = Math.sin(t * 22 + i * 1.9) * r * 0.22 * (i / trailN);
      // Sillage signé (vague 6) : glyphe de l'élément décroissant
      // plutôt qu'un disque coloré identique pour tous.
      drawElementGlyph(ctx, element,
        x - Math.cos(angle) * d - Math.sin(angle) * wob,
        y - Math.sin(angle) * d + Math.cos(angle) * wob,
        Math.max(2, r * 0.85 * (1 - i * 0.07)), angle, cols,
        0.42 * (1 - i / (trailN + 1)), i * 7 + Math.floor(t * 18));
    }
    // Ligne de cœur du sillage.
    ctx.strokeStyle = rgba(cols.color, 0.45);
    ctx.lineWidth = Math.max(1.6, r * 0.34);
    line(ctx, x, y, x - Math.cos(angle) * r * 5.2 * stretch, y - Math.sin(angle) * r * 5.2 * stretch);
    ctx.globalCompositeOperation = 'source-over';
  }

  ctx.translate(x, y);
  ctx.rotate(angle);
  const stretchK = clamp(speed / 2600, 0, 0.42);
  ctx.scale(1 + stretchK, 1 - stretchK * 0.55);
  // Sprite généré multiply : forme dominante calée sur le rayon moteur
  // (cœur ≈ diamètre hitbox, éclaboussures au-delà), frame tenue qui
  // alterne naissance/plein à pas discret. Repli code dessous.
  const fam = DA1_FAMILY[element];
  if (fam) {
    const frame = Math.floor(t * 9) % 3 === 2 ? 0 : 1;
    // Sprite borné sur le noyau code : à 4,6r l'éruption cristal se
    // lisait détachée de sa trajectoire ; 3,1r garde le cœur lisible.
    drawSprite(ctx, fam, frame, 0, 0, r * (element === 'glace' ? 3.1 : 3.7),
      { alpha: element === 'glace' ? 0.62 : 0.76,
        rot: element === 'foudre' ? Math.PI / 2 : 0,
        tone: cols.color, tone2: cols.color2 });
  }

  if (element === 'terre') {
    // Rocher facetté qui tourne, cerclé d'encre, éclats détachés,
    // dans un anneau elliptique de poussière (onde de sol portée :
    // nappe diluée + trait plein, jamais de zigzag).
    ctx.fillStyle = rgba(cols.color2, 0.30);
    ctx.beginPath();
    ctx.ellipse(0, r * 0.55, r * 1.55, r * 0.52, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color, 0.65);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, r * 0.55, r * 1.18, r * 0.38, 0, 0, TAU);
    ctx.stroke();
    ctx.rotate(t * 4.2);
    ctx.fillStyle = mix(cols.color, INK, 0.35);
    ctx.strokeStyle = rgba(INK, 0.85);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      const rad = r * (0.95 + hash(i * 83) * 0.55);
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color2, 0.75);
    ctx.lineWidth = 2;
    line(ctx, -r * 0.6, -r * 0.25, r * 0.35, r * 0.4);
    line(ctx, -r * 0.2, r * 0.55, r * 0.55, -r * 0.3);
    line(ctx, 0, 0, r * 0.8, r * 0.15);
  } else if (element === 'glace') {
    // Éclat de glace pointu vers l'avant.
    ctx.fillStyle = rgba(cols.color, 0.88);
    ctx.strokeStyle = cols.color2;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(r * 1.7, 0);
    ctx.lineTo(r * 0.2, -r * 0.62);
    ctx.lineTo(-r * 1.15, -r * 0.3);
    ctx.lineTo(-r * 0.75, 0);
    ctx.lineTo(-r * 1.15, r * 0.3);
    ctx.lineTo(r * 0.2, r * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(19,18,16,0.55)';
    line(ctx, r * 1.45, 0, -r * 0.6, 0);
    if (p.def?.prison) {
      // Prison cristalline : cage de pointes autour du noyau,
      // d'autant plus fermée que la charge est forte.
      const cage = clamp(num(p.def.prisonFreeze, 0) / 0.75, 0, 1);
      ctx.fillStyle = rgba(cols.color2, 0.75);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU + t * 2.2;
        const bx = Math.cos(a) * r * 1.05, by = Math.sin(a) * r * 1.05;
        const tx = Math.cos(a) * r * (1.5 + cage * 0.7);
        const ty = Math.sin(a) * r * (1.5 + cage * 0.7);
        ctx.beginPath();
        ctx.moveTo(bx - Math.sin(a) * r * 0.22, by + Math.cos(a) * r * 0.22);
        ctx.lineTo(tx, ty);
        ctx.lineTo(bx + Math.sin(a) * r * 0.22, by - Math.cos(a) * r * 0.22);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (element === 'air') {
    // Lame de vent : croissant translucide + chevrons Bézier
    // pointés dans le sens du trajet, cerclés d'encre diluée.
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 3; i++) {
      const bx = r * (0.9 - i * 0.85);
      const s2 = r * (1.15 - i * 0.22);
      ctx.strokeStyle = rgba(INK, 0.35);
      ctx.lineWidth = 5.5 - i;
      ctx.beginPath();
      ctx.moveTo(bx - s2 * 0.55, -s2);
      ctx.quadraticCurveTo(bx + s2 * 0.75, 0, bx - s2 * 0.55, s2);
      ctx.stroke();
      ctx.strokeStyle = rgba(i ? cols.color : cols.color2, 0.95);
      ctx.lineWidth = 3.4 - i * 0.7;
      ctx.stroke();
    }
    ctx.strokeStyle = rgba(cols.color2, 0.9);
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(-r * 0.4, 0, r * 1.25, -1.15, 1.15);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color, 0.5);
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(-r * 0.55, 0, r * 1.1, -0.95, 0.95);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  } else if (element === 'foudre') {
    // Étincelle traqueuse : sphère électrique avec anneau de visée
    // qui se resserre, par-dessus l'éclair dentelé.
    if (p.def?.homing) {
      ctx.fillStyle = rgba(cols.color2, 0.9);
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.05, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(INK, 0.8);
      ctx.lineWidth = 2;
      ctx.stroke();
      // Anneau de visée plein fin + graduations (aucun pointillé).
      ctx.strokeStyle = rgba(cols.color, 0.9);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.55, 0, TAU);
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const a = t * 3.4 + i * Math.PI / 2;
        line(ctx, Math.cos(a) * r * 1.42, Math.sin(a) * r * 1.42,
          Math.cos(a) * r * 1.72, Math.sin(a) * r * 1.72);
      }
    }
    // Éclair dentelé sec, régénéré par pas discret : neuf segments
    // droits cerclés noir sous le cœur or, pointe devant. Aucune
    // ellipse ni remplissage : lineTo pur, opposé au rocher terre.
    ctx.globalCompositeOperation = 'multiply';
    const boltPts = [];
    for (let i = 0; i <= 9; i++) {
      boltPts.push([-r * 2.1 + (i / 9) * r * 4.2,
        i === 0 || i === 9 ? 0
          : (hash(Math.floor(t * 30) * 7 + i) - 0.5) * r * 1.9]);
    }
    for (const [wdt, style] of [
      [8.5, rgba(INK, 0.8)], [5, rgba(cols.color, 0.55)], [3.2, cols.color2],
    ]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = wdt;
      ctx.beginPath();
      boltPts.forEach(([bx, by], i) => {
        if (i === 0) ctx.moveTo(bx, by); else ctx.lineTo(bx, by);
      });
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (element === 'eau') {
    // Goutte / jet condensé.
    ctx.fillStyle = rgba(cols.color, 0.92);
    ctx.beginPath();
    ctx.moveTo(r * 1.45, 0);
    ctx.quadraticCurveTo(r * 0.3, -r * 0.95, -r * 0.9, -r * 0.45);
    ctx.quadraticCurveTo(-r * 1.35, 0, -r * 0.9, r * 0.45);
    ctx.quadraticCurveTo(r * 0.3, r * 0.95, r * 1.45, 0);
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.8);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = rgba(CREAM, 0.9);
    ctx.beginPath();
    ctx.arc(r * 0.45, -r * 0.34, r * 0.2, 0, TAU);
    ctx.fill();
  } else {
    // Feu et repli générique : orbe incandescente qui palpite.
    const flick = 1 + Math.sin(t * 34 + x * 0.08) * 0.14;
    ctx.fillStyle = rgba(cols.color, 0.92);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.25 * flick, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.85);
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = rgba(cols.color2, 0.95);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68 * flick, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(CREAM, 0.95);
    ctx.beginPath();
    ctx.arc(-r * 0.18, -r * 0.2, r * 0.26, 0, TAU);
    ctx.fill();
    // Langues de flamme vers l'arrière.
    ctx.fillStyle = rgba(cols.color, 0.8);
    for (let i = -1; i <= 1; i++) {
      const len = r * (1.5 + 0.5 * Math.sin(t * 27 + i * 2.2));
      ctx.beginPath();
      ctx.moveTo(-r * 0.5, i * r * 0.5);
      ctx.quadraticCurveTo(-r - len * 0.5, i * r * 0.85, -r - len, i * r * 0.35);
      ctx.quadraticCurveTo(-r - len * 0.4, i * r * 0.1, -r * 0.5, i * r * 0.18);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Effets de zone / piliers / vagues / pièges
// ---------------------------------------------------------------------------

function effectProgress(e) {
  if (typeof e.progress === 'number') return clamp(e.progress, 0, 1);
  const life = num(e.life, num(e.duration, 0));
  const age = num(e.age, num(e.stateTime, num(e.t, 0)));
  if (life > 0) return clamp(age / life, 0, 1);
  return null; // durée inconnue : effet permanent pulsant
}

export function drawEffect(ctx, e, time = 0) {
  if (!ctx || !e) return;
  const t = num(time, 0);
  const x = num(e.x, 0);
  const y = num(e.y, 0);
  const cols = colorsOf(e);
  const kind = String(e.kind || e.type || 'zone').toLowerCase();
  const progress = effectProgress(e);
  // Fondu d'entrée/sortie quand la progression est connue.
  const fade = progress === null ? 1 : clamp(Math.min(progress / 0.12, (1 - progress) / 0.22), 0, 1);
  const grow = progress === null ? 1 : clamp(progress / 0.16, 0, 1);
  const facing = e.facing < 0 ? -1 : 1;
  // Famille sprite de l'élément, frame tenue selon la progression.
  // Forme dominante du sprite = emprise moteur (w/h/radius/range) ;
  // Aucun pointillé en production ; plein = actif, fin pâle = à venir.
  const fam = DA1_FAMILY[e.element];
  const frame = da1Frame(progress);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = fade;

  // Couches communes du budget 1v1, sous la forme principale :
  // anticipation convergente, spark de contact orienté, et pour les
  // ultimes un flash géant de 1-2 frames (impact frame : fond crème
  // inversé + coins d'encre radiaux sur ~59 % de la largeur, sous les
  // combattants dessinés ensuite, donc jamais masquants au-delà du
  // pic). Aucun shadowBlur, ops bornées.
  const fxBaseR = Math.max(30, num(e.radius,
    num(e.w, num(e.width, num(e.range, 200))) / 2));
  const fxAge = num(e.age, progress !== null ? progress * num(e.life, 1) : 999);
  if (e.ult && fxAge <= 0.034) {
    const flashK = 1 - fxAge / 0.034;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(250,245,234,${0.55 * flashK})`;
    ctx.fillRect(x - 1100, y - 800, 2200, 1600);
    ctx.fillStyle = `rgba(19,18,16,${0.15 * flashK})`;
    for (let i = 0; i < 7; i++) {
      const a = (facing > 0 ? 0 : Math.PI) + (i - 3) * 0.34;
      const len = 760;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a - 0.055) * len, y + Math.sin(a - 0.055) * len);
      ctx.lineTo(x + Math.cos(a + 0.055) * len, y + Math.sin(a + 0.055) * len);
      ctx.closePath();
      ctx.fill();
    }
    drawContactSpark(ctx, x + facing * fxBaseR * 0.6, y,
      facing > 0 ? 0 : Math.PI, 150, cols, flashK);
    ctx.restore();
    ctx.globalAlpha = fade;
  } else if (progress !== null && progress < 0.16 && !e.telegraph) {
    // Anticipation : chevrons qui convergent vers le centre de
    // l'effet en se resserrant, orientés vers l'intérieur.
    const k = progress / 0.16;
    ctx.save();
    ctx.strokeStyle = rgba(cols.color, (0.25 + 0.6 * k) * fade);
    ctx.lineWidth = 3.2;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      const rr = fxBaseR * (1.75 - 0.65 * k);
      const cx = x + Math.cos(a) * rr, cy = y + Math.sin(a) * rr * 0.8;
      const s = clamp(fxBaseR * 0.22, 10, 30);
      const ux = -Math.cos(a), uy = -Math.sin(a);
      const px = -uy, py = ux;
      ctx.beginPath();
      ctx.moveTo(cx - ux * s + px * s * 0.8, cy - uy * s + py * s * 0.8);
      ctx.lineTo(cx + ux * s * 0.6, cy + uy * s * 0.6);
      ctx.lineTo(cx - ux * s - px * s * 0.8, cy - uy * s - py * s * 0.8);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (progress !== null && progress >= 0.10 && progress <= 0.42
      && !e.telegraph && kind !== 'arc' && kind !== 'reseau-orage') {
    // Spark de contact au bord avant de l'emprise, orienté facing,
    // pic bref sur le premier tiers de la vie de l'effet.
    const sparkK = Math.sin(((progress - 0.10) / 0.32) * Math.PI);
    const baseKind = kind.includes('pillar') || kind.includes('pilier')
      || kind.includes('geyser') || kind.includes('wave')
      || kind.includes('vague') || kind.includes('tsunami')
      || kind.includes('trap') || kind.includes('piege');
    const sparkY = baseKind ? y - num(e.h, num(e.height, 120)) * 0.45 : y;
    drawContactSpark(ctx, x + facing * fxBaseR * 0.88, sparkY,
      facing > 0 ? 0 : Math.PI,
      clamp(fxBaseR * (e.ult ? 0.95 : 0.58), 26, e.ult ? 190 : 118),
      cols, sparkK * fade);
    ctx.globalAlpha = fade;
  }

  if (kind === 'arc' || kind === 'reseau-orage') {
    // Arc électrique entre points : polyline dentelée régénérée par
    // frame. Télégraphie = trait plein fin pâle + anneau de visée
    // plein (aucun pointillé en production) ; décharge = épais,
    // deux tons cerclés d'encre. Géométrie = géométrie moteur.
    const pts = Array.isArray(e.points) && e.points.length >= 2
      ? e.points : [[x, y], [x + 80, y]];
    const tele = !!e.telegraph;
    const baseW = num(e.width, tele ? 2 : 4);
    const jag = (width, style, alpha) => {
      ctx.globalAlpha = fade * alpha;
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.shadowBlur = 0;
      ctx.beginPath();
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
        const segLen = Math.hypot(x2 - x1, y2 - y1);
        const n = Math.max(2, Math.min(14, Math.round(segLen / 34)));
        const nx = -(y2 - y1) / (segLen || 1), ny = (x2 - x1) / (segLen || 1);
        for (let j = 0; j <= n; j++) {
          const k = j / n;
          const off = (j === 0 || j === n) ? 0
            : (hash(Math.floor(t * 30) * 131 + i * 17 + j * 7) - 0.5)
              * Math.min(30, segLen * 0.14);
          const px = x1 + (x2 - x1) * k + nx * off;
          const py = y1 + (y2 - y1) * k + ny * off;
          if (i === 0 && j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
    };
    ctx.globalCompositeOperation = 'multiply';
    if (tele) {
      jag(baseW + 3, rgba(cols.color, 0.35), 0.7 + 0.3 * Math.sin(t * 18));
      jag(baseW, rgba(cols.color2, 0.95), 0.95);
      // Anneau de visée sur la cible du réseau.
      const [tx, ty] = pts[pts.length - 1];
      ctx.globalAlpha = fade;
      ctx.strokeStyle = rgba(cols.color, 0.9);
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(tx, ty, 34 + Math.sin(t * 16) * 4, 46 + Math.sin(t * 16) * 5, 0, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = rgba(cols.color2, 0.95);
      ctx.beginPath();
      ctx.arc(tx, ty, 3.5, 0, TAU);
      ctx.fill();
    } else {
      const [lx, ly] = pts[pts.length - 1];
      drawSprite(ctx, 'eclair', frame, lx, ly, 176, { alpha: 0.66 * fade, tone: cols.color, tone2: cols.color2 });
      jag(baseW * 2.6, rgba(cols.color, 0.4), 0.85);
      jag(baseW * 1.4, rgba(cols.color2, 0.95), 1);
      jag(Math.max(1.4, baseW * 0.55), rgba(INK, 0.9), 1);
      // Étincelles aux nœuds du réseau.
      for (const [px, py] of pts) {
        ctx.fillStyle = rgba(cols.color2, 0.9);
        ctx.beginPath();
        ctx.arc(px, py, 4.5, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  } else if (kind === 'rupture') {
    // Sol fracturé : fissures rayonnantes au sol sur toute la largeur
    // des plaques, lueur dans les failles, poussière qui monte.
    const w = num(e.w, 775);
    drawSprite(ctx, 'rocher', frame, x, y - 26, w * 0.66,
      { alpha: 0.50 * fade, squashY: 0.42, tone: cols.color, tone2: cols.color2 });
    ctx.fillStyle = rgba(cols.color, 0.30);
    ctx.beginPath();
    ctx.ellipse(x, y + 3, w / 2, 11, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(12,8,4,0.85)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 9; i++) {
      const fx = x - w / 2 + ((i + 0.5) / 9) * w;
      ctx.beginPath();
      ctx.moveTo(fx - 34, y + 2);
      ctx.lineTo(fx - 12, y - 3 - hash(i * 401) * 5);
      ctx.lineTo(fx + 8, y + 3);
      ctx.lineTo(fx + 32, y - 2 - hash(i * 409) * 4);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = rgba(cols.color2, 0.75);
    ctx.lineWidth = 1.8;
    for (let i = 0; i < 9; i++) {
      const fx = x - w / 2 + ((i + 0.5) / 9) * w;
      line(ctx, fx - 30, y + 1, fx + 28, y);
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind === 'cone') {
    // Cône de flammes maintenu : langues de pinceau effilées depuis la
    // bouche du lanceur, portée et demi-hauteur = hitbox moteur exacte
    // (30 + dx·0,36). Aucun aplat géométrique : le lavis reste dilué,
    // les bords sont des traits de pinceau le long des limites.
    const range = num(e.range, num(e.w, 220));
    const halfH = 30 + range * 0.36;
    drawSprite(ctx, fam || 'explosion', frame, x + facing * range * 0.78, y,
      range * 1.02, { alpha: 0.44 * fade, flip: facing < 0, tone: cols.color, tone2: cols.color2 });
    ctx.globalCompositeOperation = 'multiply';
    // Lavis dilué en forme de flamme (pointe effilée, pas de trapèze).
    const grad = rgba(cols.color, 0.30); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x, y - 9);
    ctx.quadraticCurveTo(x + facing * range * 0.5, y - halfH * 0.86,
      x + facing * range * 0.97, y - halfH * 0.52);
    ctx.quadraticCurveTo(x + facing * range * 1.02, y - halfH * 0.12,
      x + facing * range * 0.9, y + halfH * 0.18);
    ctx.quadraticCurveTo(x + facing * range * 0.55, y + halfH * 0.78, x, y + 9);
    ctx.closePath();
    ctx.fill();
    // Langues de pinceau effilées, déterministes, dans l'emprise moteur.
    for (let i = 0; i < 9; i++) {
      const lane = (i / 8 - 0.5) * 1.7; // -0,85..0,85 de la demi-hauteur
      const wob = Math.sin(t * 19 + i * 2.7) * 0.08;
      const tipX = x + facing * range * (0.82 + hash(i * 307) * 0.18);
      const tipY = y + (lane + wob) * halfH * 0.92;
      const midX = x + facing * range * 0.45;
      const midY = y + lane * halfH * 0.55 + Math.sin(t * 23 + i * 1.9) * 5;
      inkSegment(ctx, x + facing * 6, y + lane * 12, midX, midY,
        7.5 - Math.abs(lane) * 3, 5.5 - Math.abs(lane) * 2.2,
        rgba(i % 3 ? cols.color : cols.color2, 0.50 * fade), i * 13 + 5, 0);
      inkSegment(ctx, midX, midY, tipX, tipY,
        5.5 - Math.abs(lane) * 2.2, 0.7,
        rgba(i % 3 ? cols.color : cols.color2, 0.44 * fade), i * 17 + 9, 0);
    }
    // Bords = limites exactes, en trait de pinceau effilé, pas en règle.
    inkSegment(ctx, x, y - 10, x + facing * range, y - halfH * 0.55,
      2.6, 0.8, rgba(INK, 0.55 * fade), 41, 0);
    inkSegment(ctx, x, y + 10, x + facing * range, y + halfH * 0.55,
      2.6, 0.8, rgba(INK, 0.55 * fade), 43, 0);
    // Braises dans le cône.
    for (let i = 0; i < 14; i++) {
      const phase = (t * (1.6 + hash(i * 271)) + hash(i * 277)) % 1;
      const fx = x + facing * phase * range;
      const spread = (30 + phase * range * 0.36) * 0.8;
      const fy = y + (hash(i * 281) - 0.5) * 2 * spread
        + Math.sin(t * 17 + i * 2.4) * 4;
      ctx.fillStyle = rgba(i % 3 ? cols.color : cols.color2, 0.8 * (1 - phase));
      ctx.beginPath();
      ctx.arc(fx, fy, 2.4 + phase * 7, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind === 'phenix') {
    // Comète phénix : orbe incandescente, ailes de flamme latérales,
    // queue de braises opposée à la trajectoire.
    const ang = Math.atan2(num(e.vy, 0), num(e.vx, facing));
    const r = num(e.radius, 56);
    drawSprite(ctx, 'explosion', frame, x, y, r * 3.6,
      { alpha: 0.58 * fade, rot: ang, tone: cols.color, tone2: cols.color2 });
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.globalCompositeOperation = 'multiply';
    const flap = Math.sin(t * 21) * 0.25;
    for (const side of [-1, 1]) {
      ctx.fillStyle = rgba(cols.color, 0.75);
      ctx.beginPath();
      ctx.moveTo(r * 0.2, side * r * 0.3);
      ctx.quadraticCurveTo(-r * 0.7, side * r * (1.5 + flap),
        -r * 1.9, side * r * (1.15 + flap));
      ctx.quadraticCurveTo(-r * 1.1, side * r * 0.55, -r * 0.5, side * r * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = rgba(cols.color2, 0.8);
      ctx.beginPath();
      ctx.moveTo(r * 0.1, side * r * 0.22);
      ctx.quadraticCurveTo(-r * 0.6, side * r * (1.05 + flap),
        -r * 1.35, side * r * (0.8 + flap));
      ctx.quadraticCurveTo(-r * 0.8, side * r * 0.4, -r * 0.4, side * r * 0.15);
      ctx.closePath();
      ctx.fill();
    }
    // Queue de flammes.
    for (let i = -2; i <= 2; i++) {
      const len = r * (2.1 - Math.abs(i) * 0.32)
        * (0.85 + 0.3 * Math.sin(t * 26 + i * 1.9));
      ctx.fillStyle = rgba(i % 2 ? cols.color : cols.color2, 0.65);
      ctx.beginPath();
      ctx.moveTo(-r * 0.4, i * r * 0.28);
      ctx.quadraticCurveTo(-r - len * 0.5, i * r * 0.5, -r - len, i * r * 0.18);
      ctx.quadraticCurveTo(-r - len * 0.4, i * r * 0.05, -r * 0.4, i * r * 0.1);
      ctx.closePath();
      ctx.fill();
    }
    const grad = rgba(cols.color, 0.55); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.05, r * 0.72, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind.includes('pillar') || kind.includes('pilier') || kind.includes('geyser')) {
    // Colonne verticale : (x, y) = base au sol, monte de e.h (défaut 190).
    const h = Math.abs(num(e.h, num(e.height, 190))) * (e.riseTime > 0 ? clamp(num(e.age, 0) / e.riseTime, 0.08, 1) : (0.25 + 0.75 * grow));
    const w = num(e.w, num(e.width, 54));
    const grad = rgba(cols.color, 0.32); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y);
    ctx.lineTo(x - w * 0.34, y - h);
    ctx.quadraticCurveTo(x, y - h - 14 - Math.sin(t * 21) * 5, x + w * 0.34, y - h);
    ctx.lineTo(x + w / 2, y);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    // Filets internes qui montent.
    ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = rgba(cols.color2, 0.65);
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 4; i++) {
      const fx = x + (hash(i * 89) - 0.5) * w * 0.7;
      const phase = (t * 1.7 + hash(i * 97)) % 1;
      const fy = y - phase * h;
      line(ctx, fx, fy + 20, fx + Math.sin(t * 9 + i) * 3, fy);
    }
    ctx.globalCompositeOperation = 'source-over';
    if (fam) drawSprite(ctx, fam, frame, x, y - h * 0.52,
      Math.max(w * 2.5, h * 0.92), { alpha: 0.62 * fade, tone: cols.color, tone2: cols.color2 });
    // Bords verticaux pleins = largeur exacte de la colonne moteur.
    ctx.strokeStyle = rgba(INK, 0.5 * fade);
    ctx.lineWidth = 2.2;
    line(ctx, x - w / 2, y, x - w / 2, y - h);
    line(ctx, x + w / 2, y, x + w / 2, y - h);
    // Socle.
    ctx.fillStyle = rgba(cols.color, 0.5);
    ctx.beginPath();
    ctx.ellipse(x, y + 2, w * 0.78, 8, 0, 0, TAU);
    ctx.fill();
  } else if (kind.includes('wave') || kind.includes('vague') || kind.includes('tsunami')) {
    // Vague : (x, y) = base, crête orientée selon facing.
    const w = num(e.w, num(e.width, 170));
    const h = num(e.h, num(e.height, 105)) * (0.4 + 0.6 * grow);
    drawSprite(ctx, e.element === 'glace' ? 'cristal' : 'vague', frame,
      x, y - h * 0.48, w * 1.62, { alpha: 0.62 * fade, flip: facing < 0, tone: cols.color, tone2: cols.color2 });
    const grad = rgba(cols.color, 0.30); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(x - facing * w * 0.55, y);
    ctx.quadraticCurveTo(x - facing * w * 0.35, y - h * 0.75, x + facing * w * 0.08, y - h);
    ctx.quadraticCurveTo(x + facing * w * 0.48, y - h * 1.04, x + facing * w * 0.42, y - h * 0.62);
    ctx.quadraticCurveTo(x + facing * w * 0.34, y - h * 0.3, x + facing * w * 0.5, y);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    if (e.element === 'glace') {
      // Glacier : crête de pointes de cristal et socle gelé, pas d'écume.
      ctx.fillStyle = rgba(cols.color2, 0.92);
      ctx.strokeStyle = 'rgba(255,250,240,0.85)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 7; i++) {
        const fx = x + facing * (w * 0.42 - i * w * 0.13);
        const fy = y - h * (0.62 + 0.36 * Math.sin((i / 6) * Math.PI));
        const fh = 20 + hash(i * 479) * 20;
        ctx.beginPath();
        ctx.moveTo(fx - 9, fy + 8);
        ctx.lineTo(fx + facing * 5, fy - fh);
        ctx.lineTo(fx + 9, fy + 8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = rgba(cols.color, 0.45);
      ctx.beginPath();
      ctx.ellipse(x, y + 3, w * 0.62, 9, 0, 0, TAU);
      ctx.fill();
    }
    // Écume sur la crête.
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = rgba(cols.color2, 0.9);
    for (let i = 0; i < 9; i++) {
      const fx = x + facing * (w * 0.42 - i * w * 0.075);
      const fy = y - h * (0.66 + 0.34 * Math.sin((i / 8) * Math.PI)) + Math.sin(t * 15 + i * 1.8) * 3.5;
      ctx.beginPath();
      ctx.arc(fx, fy, 4.5 + hash(i * 101) * 4.5, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind.includes('trap') || kind.includes('piege') || kind.includes('sol')) {
    // Piège au sol : nappe élémentaire + pics / flammes animés.
    const w = num(e.w, num(e.width, 150));
    if (fam) drawSprite(ctx, fam, frame, x, y - 12, w * 1.3,
      { alpha: 0.48 * fade, squashY: 0.4, tone: cols.color, tone2: cols.color2 });
    ctx.fillStyle = rgba(cols.color, 0.32);
    ctx.beginPath();
    ctx.ellipse(x, y + 2, w / 2, 10, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, 0.8);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(x, y + 2, w / 2, 10, 0, 0, TAU);
    ctx.stroke();
    ctx.globalCompositeOperation = 'multiply';
    const n = Math.max(4, Math.floor(w / 22));
    for (let i = 0; i < n; i++) {
      const fx = x - w / 2 + ((i + 0.5) / n) * w;
      const fh = (15 + hash(i * 103) * 17) * (0.75 + 0.25 * Math.sin(t * 12 + i * 2.3)) * grow;
      ctx.fillStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.85);
      ctx.beginPath();
      ctx.moveTo(fx - 7, y + 2);
      ctx.quadraticCurveTo(fx, y - fh, fx + 7, y + 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind.includes('tornado') || kind.includes('cyclone') || kind.includes('tourbillon')) {
    // Colonne tourbillonnante : ellipses empilées qui tournent.
    const hFull = Math.abs(num(e.h, num(e.height, 260)));
    const h = hFull * grow;
    const w = num(e.w, num(e.width, num(e.radius, 60) * 2)); // largeur = diamètre de la zone
    const baseY = y + hFull / 2; // y = centre de la zone, colonne centrée dessus
    drawSprite(ctx, 'tornade', frame, x, y, Math.max(w * 1.65, h * 0.78),
      { alpha: 0.62 * fade, flip: facing < 0, tone: cols.color, tone2: cols.color2 });
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 11; i++) {
      const f01 = i / 10;
      const ey = baseY - f01 * h;
      const ew = w * (0.32 + 0.68 * f01) * (0.9 + 0.1 * Math.sin(t * 8 + i));
      ctx.strokeStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.16 + 0.5 * (1 - f01 * 0.55));
      ctx.lineWidth = 5.5 - f01 * 2.5;
      ctx.beginPath();
      ctx.ellipse(x + Math.sin(t * 5 + i * 0.9) * 7 * f01, ey, ew / 2, ew * 0.14, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind.includes('explosion') || kind.includes('ring') || kind.includes('anneau') || kind.includes('seisme') || kind.includes('shock')) {
    // Onde de choc expansée.
    const p = progress === null ? (t % 0.7) / 0.7 : progress;
    const maxR = num(e.radius, num(e.r, 130));
    const r = maxR * (0.15 + 0.85 * p);
    // Sprite réduit, dilué et poussé vers l'avant : la masse rouge ne
    // recouvre plus le combattant au centre, l'anneau code dit le rayon.
    drawSprite(ctx, e.element === 'feu' ? 'explosion' : (fam || 'impact'),
      da1Frame(p), x + facing * maxR * 0.26, y - maxR * 0.08, maxR * 2.2,
      { alpha: 0.48 * fade, flip: facing < 0, tone: cols.color, tone2: cols.color2 });
    ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = rgba(cols.color2, 0.55 * (1 - p));
    ctx.lineWidth = 7 * (1 - p) + 1.5;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = rgba(cols.color, 0.30 * (1 - p));
    ctx.lineWidth = 16 * (1 - p) + 2;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.82, 0, TAU);
    ctx.stroke();
    if (e.fan) {
      // Éventail final du Phénix : cinq langues de flamme en éventail
      // vers l'avant, dans l'ellipse d'explosion moteur.
      for (let i = -2; i <= 2; i++) {
        const a = (facing > 0 ? 0 : Math.PI) + i * 0.42;
        const len = maxR * (0.55 + 0.45 * p) * (1 - Math.abs(i) * 0.14);
        ctx.fillStyle = rgba(i % 2 ? cols.color : cols.color2, 0.75 * (1 - p * 0.6));
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(
          x + Math.cos(a - 0.16) * len * 0.6, y + Math.sin(a - 0.16) * len * 0.6,
          x + Math.cos(a) * len, y + Math.sin(a) * len);
        ctx.quadraticCurveTo(
          x + Math.cos(a + 0.16) * len * 0.6, y + Math.sin(a + 0.16) * len * 0.6,
          x, y);
        ctx.closePath();
        ctx.fill();
      }
    }
    // Éclats radiaux.
    ctx.strokeStyle = rgba(cols.color2, 0.8 * (1 - p));
    ctx.lineWidth = 2.6;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + hash(i * 107) * 0.4;
      line(ctx,
        x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55,
        x + Math.cos(a) * r * (0.95 + hash(i * 109) * 0.3), y + Math.sin(a) * r * (0.95 + hash(i * 109) * 0.3));
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind.includes('beam') || kind.includes('rayon') || kind.includes('laser')) {
    // Rayon horizontal orienté selon facing (ou angle fourni).
    const len = num(e.w, num(e.length, 340)) * grow;
    const thick = num(e.h, num(e.height, 30));
    const ang = typeof e.angle === 'number' ? e.angle : (facing > 0 ? 0 : Math.PI);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.globalCompositeOperation = 'multiply';
    const grad = rgba(cols.color, 0.55); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    rr(ctx, 0, -thick / 2, len, thick, thick / 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(19,18,16,0.85)';
    rr(ctx, 0, -thick * 0.18, len, thick * 0.36, thick * 0.18);
    ctx.fill();
    ctx.restore();
    if (fam) drawSprite(ctx, fam, frame,
      x + Math.cos(ang) * len, y + Math.sin(ang) * len, thick * 4.4,
      { alpha: 0.64 * fade, rot: ang, tone: cols.color, tone2: cols.color2 });
  } else if (kind.includes('slash') || kind.includes('lame')) {
    // Arc de lame.
    const r = num(e.radius, num(e.r, 74));
    const sweep = progress === null ? 0.6 : progress;
    const a0 = -1.25 + sweep * 0.7;
    const a1 = a0 + 1.5;
    drawSprite(ctx, 'slash', da1Frame(sweep), x, y, r * 3.0,
      { alpha: 0.64 * fade, rot: (a0 + a1) / 2 * facing, flip: facing < 0, tone: cols.color, tone2: cols.color2 });
    ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = rgba(cols.color2, 0.9);
    ctx.lineWidth = 7;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(x, y, r, facing > 0 ? a0 : Math.PI - a1, facing > 0 ? a1 : Math.PI - a0, facing < 0);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = rgba(cols.color, 0.45);
    ctx.lineWidth = 15;
    ctx.beginPath();
    ctx.arc(x, y, r - 10, facing > 0 ? a0 : Math.PI - a1, facing > 0 ? a1 : Math.PI - a0);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind.includes('freeze') || kind.includes('gel') || kind.includes('blizzard')) {
    // Zone de gel : voile glacé + cristaux.
    const r = num(e.radius, num(e.r, 150)) * grow;
    const ry = (num(e.h, num(e.height, r * 2)) / 2) * grow; // ellipse = zone moteur
    drawSprite(ctx, 'cristal', frame, x, y, r * 2.5, { alpha: 0.52 * fade, tone: cols.color, tone2: cols.color2 });
    const grad = rgba(cols.color, 0.22); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(x, y, r, ry, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, 0.75);
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const a = hash(i * 113) * TAU;
      const d = hash(i * 127) * r * 0.85;
      const cx = x + Math.cos(a) * d;
      const cy = y + Math.sin(a) * d;
      const s = 5 + hash(i * 131) * 8;
      for (let k = 0; k < 3; k++) {
        const aa = (k / 3) * Math.PI + t * 0.4;
        line(ctx, cx - Math.cos(aa) * s, cy - Math.sin(aa) * s, cx + Math.cos(aa) * s, cy + Math.sin(aa) * s);
      }
    }
  } else if (kind.includes('rain') || kind.includes('pluie')
      || kind.includes('grele') || kind.includes('meteor')
      || kind.includes('strikes')) {
    // Pluie (famille code) : traits d'encre tombants dans la boîte
    // moteur w×h, bords latéraux pleins = emprise, sprite en tête.
    const w = num(e.w, num(e.width, 260));
    const h = num(e.h, num(e.height, 240));
    if (fam) drawSprite(ctx, fam, frame, x, y - h * 0.42, w * 0.95,
      { alpha: 0.56 * fade, tone: cols.color, tone2: cols.color2 });
    ctx.strokeStyle = rgba(INK, 0.45 * fade);
    ctx.lineWidth = 2;
    line(ctx, x - w / 2, y - h / 2, x - w / 2, y + h / 2);
    line(ctx, x + w / 2, y - h / 2, x + w / 2, y + h / 2);
    ctx.globalCompositeOperation = 'multiply';
    const n = Math.max(8, Math.floor(w / 20));
    for (let i = 0; i < n; i++) {
      const phase = (t * (1.5 + hash(i * 401) * 0.9) + hash(i * 409)) % 1;
      const fx = x - w / 2 + ((i + 0.5) / n) * w + (hash(i * 419) - 0.5) * 12;
      const fy = y - h / 2 + phase * h;
      inkSegment(ctx, fx, fy - 20, fx - 4, fy, 2.4, 0.7,
        rgba(cols.color, 0.85 * fade), i * 3 + 1, 0);
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind.includes('dome') || kind.includes('dôme')) {
    // Dôme (famille code) : arc d'encre plein = frontière, sprite
    // famille dilué dedans, base au sol.
    const r = num(e.radius, num(e.r, num(e.w, 220) / 2));
    if (fam) drawSprite(ctx, fam, frame, x, y - r * 0.42, r * 2.2,
      { alpha: 0.50 * fade, tone: cols.color, tone2: cols.color2 });
    ctx.fillStyle = rgba(cols.color, 0.14 * fade);
    ctx.beginPath();
    ctx.arc(x, y, r, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.75 * fade);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, r, Math.PI, 0);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color, 0.8 * fade);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.86, Math.PI, 0);
    ctx.stroke();
    line(ctx, x - r, y, x + r, y);
  } else if (kind.includes('aura')) {
    // Aura (famille code) : lavis multiply + anneau plein interrompu
    // tournant + glyphes orbitaux. Actif = plein.
    const r = num(e.radius, num(e.r, num(e.w, 190) / 2));
    const grad = rgba(cols.color, 0.22); // aplat deux tons
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = rgba(cols.color, 0.85 * fade);
    ctx.lineWidth = 2.6;
    const a0 = t * 2.2;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.92, a0, a0 + Math.PI * 1.5);
    ctx.stroke();
    if (e.element) {
      for (let i = 0; i < 6; i++) {
        const a = t * 1.7 + (i / 6) * TAU;
        drawElementGlyph(ctx, e.element, x + Math.cos(a) * r * 0.78,
          y + Math.sin(a) * r * 0.78, 6.5, a + Math.PI / 2, cols, 0.9 * fade, i * 7);
      }
    }
  } else {
    // Zone générique (zone, dash, teleport, recovery, ult...) :
    // disque élémentaire pulsant, anneau rotatif, étincelles déterministes.
    const r = num(e.radius, num(e.r, num(e.w, 190) / 2)) * (0.35 + 0.65 * grow);
    const ry = (num(e.h, num(e.height, num(e.radius, 95) * 2)) / 2) * (0.35 + 0.65 * grow);
    const pulse = 0.9 + 0.1 * Math.sin(t * 6);
    if (fam) drawSprite(ctx, kind.includes('dash') ? 'slash' : fam, frame,
      x, y, r * 2.7, { alpha: (progress === null ? 0.42 : 0.62) * fade, flip: facing < 0, tone: cols.color, tone2: cols.color2 });
    const grad = rgba(cols.color, 0.26); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(x, y, r * pulse, ry * pulse, 0, 0, TAU);
    ctx.fill();
    // Frontière pleine interrompue tournante = emprise active exacte.
    ctx.strokeStyle = rgba(INK, 0.55);
    ctx.lineWidth = 2.4;
    const ga0 = -t * 1.8;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.96 * pulse, ry * 0.96 * pulse, 0, ga0, ga0 + Math.PI * 1.55);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color, 0.75);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.88 * pulse, ry * 0.88 * pulse, 0, ga0 + Math.PI, ga0 + Math.PI * 2.4);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = rgba(cols.color2, 0.85);
    for (let i = 0; i < 14; i++) {
      const a = hash(i * 137) * TAU + t * (0.5 + hash(i * 139));
      const d = r * (0.25 + 0.7 * hash(i * 149));
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.82, 1.8 + hash(i * 151) * 2.6, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // Motif signature (vague 6) : silhouette d'effet unique par élément
  // par-dessus la forme de zone/cône/dash/ultime, alpha plafonné,
  // sous les combattants — lisible sans masquer hitbox ni personnage.
  // Arc électrique, rupture et phénix ont déjà leur silhouette propre.
  if (e.element && kind !== 'arc' && kind !== 'reseau-orage'
      && kind !== 'rupture' && kind !== 'phenix'
      && !kind.includes('explosion') && !kind.includes('ring')
      && !kind.includes('tornado') && !kind.includes('wave')
      && !kind.includes('vague') && !kind.includes('pillar')
      && !kind.includes('pilier') && !kind.includes('geyser')
      && !(kind === 'cone' && e.element === 'feu')) {
    const mw = num(e.w, num(e.width, num(e.range, num(e.radius, 95) * 2)));
    const mh = num(e.h, num(e.height, num(e.radius, 70) * 1.5));
    const baseKind = kind.includes('pillar') || kind.includes('pilier')
      || kind.includes('geyser') || kind.includes('wave')
      || kind.includes('vague') || kind.includes('tsunami')
      || kind.includes('trap') || kind.includes('piege');
    const mx = kind === 'cone' || kind.includes('beam') || kind.includes('rayon')
      ? x + facing * mw * 0.45 : x;
    drawElementMotif(ctx, e.element, mx, baseKind ? y - mh * 0.42 : y,
      mw, Math.max(50, mh), cols, t, fade);
  }

  // Couche d'impact commune : anneau d'onde qui s'étend à l'apparition,
  // braises/éclats élémentaires qui montent pendant la vie de l'effet.
  if (progress !== null && progress < 0.4) {
    const rp = progress / 0.4;
    const baseR = num(e.radius, num(e.w, num(e.width, 150)) / 2);
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = fade * (1 - rp) * 0.8;
    ctx.strokeStyle = rgba(cols.color2, 0.9);
    ctx.lineWidth = 5 * (1 - rp) + 1.2;
    ctx.beginPath();
    ctx.ellipse(x, y, baseR * (0.35 + rp * 1.15), baseR * (0.35 + rp * 1.15) * 0.42, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const emberBaseY = kind.includes('pillar') || kind.includes('wave') || kind.includes('trap') ? y : y + num(e.radius, 60) * 0.5;
  const emberW = num(e.w, num(e.width, num(e.radius, 90) * 1.6));
  for (let i = 0; i < 12; i++) {
    const phase = (t * (0.55 + hash(i * 181) * 0.7) + hash(i * 191)) % 1;
    const ex = x + (hash(i * 193) - 0.5) * emberW + Math.sin(t * 6 + i * 2.2) * 5;
    const ey = emberBaseY - phase * (70 + hash(i * 197) * 80);
    // Matière signée (vague 6) : glyphe de l'élément plutôt que disque.
    if (e.element && ELEMENT_FX[e.element]) {
      drawElementGlyph(ctx, e.element, ex, ey, 4 + hash(i * 199) * 5.5,
        -Math.PI / 2 + Math.sin(t * 7 + i) * 0.4, cols,
        0.75 * fade * (1 - phase), i * 11);
    } else {
      ctx.fillStyle = rgba(i % 3 ? cols.color : cols.color2, 0.75 * fade * (1 - phase));
      ctx.beginPath();
      ctx.arc(ex, ey, 1.7 + hash(i * 199) * 2.8, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Objets persistants et surfaces de friction (primitives vague 1, rendu
// générique réutilisable par tous les kits : la forme suit le type, la
// couleur suit l'élément propriétaire)
// ---------------------------------------------------------------------------

export function drawObject(ctx, o, time = 0) {
  if (!ctx || !o) return;
  const t = num(time, 0);
  const x = num(o.x, 0), y = num(o.y, 0);
  const w = num(o.w, 48), h = num(o.h, 48);
  const cols = colorsOf(o);
  const type = String(o.type || 'objet').toLowerCase();
  const lifeK = o.duration > 0 ? clamp(num(o.life, o.duration) / o.duration, 0, 1) : 1;
  const armed = num(o.age, 0) >= num(o.armDelay, 0);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = armed ? 1 : 0.45 + 0.3 * Math.sin(t * 16);
  // Fond sprite postérisé pour les objets non-plateformes :
  // la forme code reste la frontière lisible de la boîte moteur.
  if (!o.platform) {
    const fam = DA1_FAMILY[o.element];
    if (fam) drawSprite(ctx, fam, armed ? 1 : 0, x, y,
      Math.max(w, h) * 1.9, { alpha: 0.42 * lifeK, tone: cols.color, tone2: cols.color2 });
  }

  if (o.platform) {
    // Plateforme temporaire : dalle élémentaire, dessus = surface solide.
    const top = y - h / 2;
    if (type.includes('bulle-rebond')) {
      // Bulle de rebond : sphère aplatie translucide sous les pieds,
      // dessus = surface solide moteur, éclate à l'expiration.
      const squash = 1 + Math.sin(t * 14) * 0.05;
      const gradB = rgba(cols.color, 0.55); // aplat deux tons
      ctx.fillStyle = gradB;
      ctx.strokeStyle = rgba(cols.color2, 0.95);
      ctx.lineWidth = 2.4;
      ctx.shadowColor = cols.glow;
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.ellipse(x, y, (w / 2) * squash, (h / 2 + 8) / squash, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(19,18,16,0.65)';
      line(ctx, x - w / 2 + 6, top + 2, x + w / 2 - 6, top + 2);
      ctx.fillStyle = 'rgba(250,245,234,0.9)';
      ctx.beginPath();
      ctx.arc(x - w * 0.24, y - 4, 4.5, 0, TAU);
      ctx.fill();
    } else if (type.includes('disque-cristal')) {
      // Disque de cristal : dalle de glace facettée, dessus plat =
      // surface solide moteur, pointes sous la dalle, fissures
      // quand la durée s'épuise.
      const gradD = rgba(cols.color, 0.55); // aplat deux tons
      ctx.fillStyle = gradD;
      ctx.strokeStyle = rgba(cols.color2, 0.95);
      ctx.lineWidth = 2;
      ctx.shadowColor = cols.glow;
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.moveTo(x - w / 2, top + 3);
      ctx.lineTo(x - w * 0.34, top);
      ctx.lineTo(x + w * 0.36, top);
      ctx.lineTo(x + w / 2, top + 4);
      ctx.lineTo(x + w * 0.3, top + h);
      ctx.lineTo(x + w * 0.08, top + h + 13);
      ctx.lineTo(x - w * 0.12, top + h);
      ctx.lineTo(x - w * 0.34, top + h + 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(19,18,16,0.7)';
      ctx.lineWidth = 2.4;
      line(ctx, x - w * 0.34, top + 1.5, x + w * 0.36, top + 1.5);
      ctx.strokeStyle = 'rgba(20,60,90,0.45)';
      ctx.lineWidth = 1.5;
      line(ctx, x - w * 0.2, top + 3, x - w * 0.08, top + h + 6);
      line(ctx, x + w * 0.18, top + 3, x + w * 0.1, top + h + 8);
      if (lifeK < 0.4) {
        ctx.strokeStyle = 'rgba(10,30,50,0.7)';
        for (let i = 0; i < 4; i++) {
          const fx = x + (hash(i * 457) - 0.5) * w * 0.8;
          line(ctx, fx, top + 3, fx + (hash(i * 461) - 0.5) * 16, top + h - 2);
        }
      }
    } else if (type.includes('plaque-catapulte')) {
      // Plaque triangulaire de catapulte : coin incliné, pointe avant
      // relevée, dessus plat = surface solide moteur.
      const dir = num(o.spec?.dir, 1) >= 0 ? 1 : -1;
      const grad2 = rgba(cols.color, 0.55); // aplat deux tons
      ctx.fillStyle = grad2;
      ctx.shadowColor = cols.glow;
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.moveTo(x - w / 2, top);
      ctx.lineTo(x + w / 2, top);
      ctx.lineTo(x + dir * w * 0.18, top + h + 18);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(19,18,16,0.65)';
      ctx.lineWidth = 2.4;
      line(ctx, x - w / 2 + 3, top + 1.5, x + w / 2 - 3, top + 1.5);
      ctx.strokeStyle = 'rgba(20,12,5,0.55)';
      ctx.lineWidth = 1.6;
      line(ctx, x - w * 0.28, top + 4, x, top + h + 8);
      line(ctx, x + w * 0.3, top + 4, x + dir * w * 0.14, top + h + 10);
    } else if (type.includes('rocher-marche') || type.includes('plaque-rupture')) {
      // Marche de rocher / plaque de rupture : bloc anguleux, dessus
      // plat lisible, facettes et fissures de fin de vie.
      const grad3 = rgba(cols.color, 0.55); // aplat deux tons
      ctx.fillStyle = grad3;
      ctx.shadowColor = cols.glow;
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.moveTo(x - w / 2, top + 3);
      ctx.lineTo(x - w * 0.36, top);
      ctx.lineTo(x + w * 0.38, top);
      ctx.lineTo(x + w / 2, top + 5);
      ctx.lineTo(x + w * 0.42, top + h);
      ctx.lineTo(x - w * 0.4, top + h);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(19,18,16,0.65)';
      ctx.lineWidth = 2.4;
      line(ctx, x - w * 0.36, top + 1.5, x + w * 0.38, top + 1.5);
      ctx.strokeStyle = 'rgba(20,12,5,0.5)';
      ctx.lineWidth = 1.6;
      line(ctx, x - w * 0.2, top + 4, x - w * 0.05, top + h - 3);
      line(ctx, x + w * 0.22, top + 4, x + w * 0.1, top + h - 4);
      if (lifeK < 0.35) {
        ctx.strokeStyle = 'rgba(10,14,24,0.7)';
        for (let i = 0; i < 4; i++) {
          const fx = x + (hash(i * 419) - 0.5) * w * 0.8;
          line(ctx, fx, top + 3, fx + (hash(i * 421) - 0.5) * 18, top + h - 3);
        }
      }
    } else {
    const grad = rgba(cols.color, 0.55); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    rr(ctx, x - w / 2, top, w, h, 6);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(19,18,16,0.65)';
    ctx.lineWidth = 2.4;
    line(ctx, x - w / 2 + 4, top + 2, x + w / 2 - 4, top + 2);
    // Fissures quand la durée s'épuise.
    if (lifeK < 0.35) {
      ctx.strokeStyle = 'rgba(10,14,24,0.65)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 4; i++) {
        const fx = x + (hash(i * 293) - 0.5) * w * 0.8;
        line(ctx, fx, top + 3, fx + (hash(i * 307) - 0.5) * 18, top + h - 3);
      }
    }
    }
  } else if (type.includes('stalactite')) {
    // Pointe de stalactite plantée : grand cristal vertical,
    // pointe en haut, base éclatée au sol, facettes latérales.
    const baseY = y + h / 2;
    const gradS = rgba(cols.color, 0.55); // aplat deux tons
    ctx.fillStyle = gradS;
    ctx.strokeStyle = 'rgba(19,18,16,0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - h / 2);
    ctx.lineTo(x + w * 0.34, baseY - h * 0.3);
    ctx.lineTo(x + w / 2, baseY);
    ctx.lineTo(x - w / 2, baseY);
    ctx.lineTo(x - w * 0.34, baseY - h * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(19,18,16,0.55)';
    line(ctx, x, y - h / 2 + 4, x, baseY - 4);
    ctx.strokeStyle = 'rgba(20,60,90,0.4)';
    line(ctx, x - w * 0.2, baseY - h * 0.45, x - w * 0.34, baseY - 2);
    line(ctx, x + w * 0.2, baseY - h * 0.45, x + w * 0.34, baseY - 2);
  } else if (type.includes('eclats-glace') || type.includes('fragments-grele')) {
    // Éclats / fragments de grêle : gerbe de pointes de glace au
    // sol ou en vol, hauteur selon la durée restante.
    const baseY = y + h / 2;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    const n = 6;
    for (let i = 0; i < n; i++) {
      const fx = x - w / 2 + ((i + 0.5) / n) * w;
      const fh = (14 + hash(i * 463) * 22) * Math.max(0.25, lifeK);
      const lean = (hash(i * 467) - 0.5) * 14;
      ctx.fillStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.9);
      ctx.strokeStyle = 'rgba(19,18,16,0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(fx - 8, baseY);
      ctx.lineTo(fx + lean, baseY - fh);
      ctx.lineTo(fx + 8, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  } else if (type.includes('faille-sismique')) {
    // Fissure qui progresse : trait brisé au ras du sol, éclats de
    // roche soulevés sur son trajet, pointe avant marquée.
    const dir = Math.sign(num(o.vx, 1)) || 1;
    const baseY = y + h / 2;
    ctx.strokeStyle = 'rgba(12,8,4,0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x - dir * w / 2, baseY);
    ctx.lineTo(x - dir * w * 0.22, baseY - 6);
    ctx.lineTo(x + dir * w * 0.08, baseY - 1);
    ctx.lineTo(x + dir * w / 2, baseY - 7);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color2, 0.85);
    ctx.lineWidth = 1.8;
    line(ctx, x - dir * w / 2, baseY - 2, x + dir * w / 2, baseY - 8);
    const n = 5;
    for (let i = 0; i < n; i++) {
      const fx = x - w / 2 + ((i + 0.5) / n) * w;
      const fh = (10 + hash(i * 431) * 14) * lifeK;
      ctx.fillStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.9);
      ctx.beginPath();
      ctx.moveTo(fx - 7, baseY);
      ctx.lineTo(fx + dir * 3, baseY - fh);
      ctx.lineTo(fx + 7, baseY);
      ctx.closePath();
      ctx.fill();
    }
  } else if (type.includes('piege-faille')) {
    // Piège de faille : fissure discrète mais lisible — trait sombre
    // au sol, deux blocs affleurants aux extrémités, lueur faible qui
    // pulse une fois armé. Pas d'anneau de déclenchement affiché.
    const baseY = y + h / 2;
    ctx.globalAlpha = armed ? 0.92 : 0.5;
    ctx.strokeStyle = 'rgba(12,8,4,0.88)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, baseY);
    ctx.lineTo(x - w * 0.24, baseY - 4);
    ctx.lineTo(x + w * 0.06, baseY - 1);
    ctx.lineTo(x + w * 0.3, baseY - 5);
    ctx.lineTo(x + w / 2, baseY - 2);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color2, armed ? 0.55 + 0.3 * Math.sin(t * 5) : 0.3);
    ctx.lineWidth = 1.6;
    line(ctx, x - w / 2 + 4, baseY - 2, x + w / 2 - 4, baseY - 4);
    for (const side of [-1, 1]) {
      const bx = x + side * w * 0.38;
      ctx.fillStyle = rgba(cols.color, 0.92);
      ctx.beginPath();
      ctx.moveTo(bx - 13, baseY);
      ctx.lineTo(bx - 8, baseY - 11);
      ctx.lineTo(bx + 7, baseY - 13);
      ctx.lineTo(bx + 13, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(250,245,234,0.7)';
      ctx.lineWidth = 1.6;
      line(ctx, bx - 8, baseY - 11, bx + 7, baseY - 13);
    }
    ctx.globalAlpha = 1;
  } else if (type.includes('onde-fortification') || type.includes('impact-meteorite')) {
    // Onde de choc au sol : anneau aplati qui s'étend, éclats de
    // roche projetés, pas de sphère générique.
    const tw = num(o.triggerW, w * 2);
    const grow2 = clamp(num(o.age, 0) / 0.22, 0.15, 1);
    ctx.strokeStyle = rgba(cols.color2, 0.9 * lifeK);
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(x, y + h / 2 - 4, (tw / 2) * grow2, 15 * grow2, 0, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color, 0.55 * lifeK);
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.ellipse(x, y + h / 2 - 4, (tw / 2) * grow2 * 0.78, 11 * grow2, 0, 0, TAU);
    ctx.stroke();
    const n = 9;
    for (let i = 0; i < n; i++) {
      const fx = x + (hash(i * 439) - 0.5) * tw * grow2;
      const fh = (12 + hash(i * 443) * 26) * lifeK;
      ctx.fillStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.9 * lifeK);
      ctx.beginPath();
      ctx.moveTo(fx - 6, y + h / 2);
      ctx.lineTo(fx + (hash(i * 449) - 0.5) * 10, y + h / 2 - fh);
      ctx.lineTo(fx + 6, y + h / 2);
      ctx.closePath();
      ctx.fill();
    }
  } else if (type.includes('trainee') || type.includes('trainée')) {
    // Traînée basse éphémère : nappe de flammes au ras du sol.
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = rgba(cols.color, 0.4 * lifeK);
    ctx.beginPath();
    ctx.ellipse(x, y + h / 2 - 2, w / 2, 8, 0, 0, TAU);
    ctx.fill();
    const n = Math.max(4, Math.floor(w / 16));
    for (let i = 0; i < n; i++) {
      const fx = x - w / 2 + ((i + 0.5) / n) * w;
      const fh = (14 + hash(i * 311) * 16)
        * (0.7 + 0.3 * Math.sin(t * 15 + i * 2.1)) * lifeK;
      ctx.fillStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.85 * lifeK);
      ctx.beginPath();
      ctx.moveTo(fx - 6, y + h / 2);
      ctx.quadraticCurveTo(fx + Math.sin(t * 11 + i) * 3, y + h / 2 - fh,
        fx + 6, y + h / 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (type.includes('cyclone-aspirant') || type.includes('poche-vide')) {
    // Cyclone aspirant / poche de vide : colonne tourbillonnante
    // aspirante, anneau de zone en pointillés qui rentre, jauge de
    // fuse avant expulsion/éclatement.
    const r = Math.max(w, h) / 2;
    const triggerR = num(o.triggerRadius, r);
    const tall = type.includes('cyclone') ? 1.5 : 0.8;
    ctx.strokeStyle = rgba(cols.color, 0.32 + 0.12 * Math.sin(t * 7));
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y, triggerR, triggerR * 0.8, 0, 0, TAU);
    ctx.stroke();
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 5; i++) {
      const yy = y + r * tall * 0.75 - i * r * tall * 0.36;
      const rr2 = r * (0.45 + i * 0.17);
      ctx.strokeStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.75);
      ctx.lineWidth = 3 - i * 0.3;
      ctx.beginPath();
      ctx.ellipse(x, yy, rr2, rr2 * 0.34, 0, t * (5 + i) + i, t * (5 + i) + i + 4.2);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    if (o.fuse != null && o.spec?.fuse) {
      const fk = clamp(o.fuse / o.spec.fuse, 0, 1);
      ctx.strokeStyle = fk < 0.25 ? '#c73e1d' : rgba(cols.color2, 0.95);
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(x, y, r + 8, -Math.PI / 2, -Math.PI / 2 + fk * TAU);
      ctx.stroke();
    }
  } else if (type.includes('lame-vent') || type.includes('impact-vide')) {
    // Lame détachée / impact sous vide : croissant de pression ou
    // anneau d'air comprimé au sol, sens du déplacement lisible.
    const dir = Math.sign(num(o.vx, 1)) || 1;
    ctx.globalCompositeOperation = 'multiply';
    if (type.includes('lame')) {
      ctx.strokeStyle = rgba(cols.color2, 0.92 * lifeK);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(x - dir * w * 0.3, y, h * 0.85, dir > 0 ? -1.15 : Math.PI - 1.15, dir > 0 ? 1.15 : Math.PI + 1.15);
      ctx.stroke();
      ctx.strokeStyle = rgba(cols.color, 0.55 * lifeK);
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(x - dir * w * 0.42, y, h * 0.72, dir > 0 ? -0.95 : Math.PI - 0.95, dir > 0 ? 0.95 : Math.PI + 0.95);
      ctx.stroke();
    } else {
      const tw = num(o.triggerW, w * 1.8);
      const grow2 = clamp(num(o.age, 0) / 0.2, 0.15, 1);
      ctx.strokeStyle = rgba(cols.color2, 0.9 * lifeK);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(x, y + h / 2 - 3, (tw / 2) * grow2, 14 * grow2, 0, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = rgba(cols.color, 0.55 * lifeK);
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.ellipse(x, y + h / 2 - 3, (tw / 2) * grow2 * 0.72, 10 * grow2, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (type.includes('trombe')) {
    // Trombe spiralée : sphère de courant en rotation, anneau
    // d'aspiration (triggerRadius), jauge de fuse avant expulsion.
    const r = Math.max(w, h) / 2;
    const triggerR = num(o.triggerRadius, r);
    ctx.strokeStyle = rgba(cols.color, 0.30 + 0.12 * Math.sin(t * 6));
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y, triggerR, triggerR * 0.78, 0, 0, TAU);
    ctx.stroke();
    const grad = rgba(cols.color, 0.55); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(19,18,16,0.6)';
    for (let i = 0; i < 3; i++) {
      ctx.lineWidth = 2.6 - i * 0.5;
      ctx.beginPath();
      ctx.arc(x, y, r * (0.82 - i * 0.24), t * (4 + i) + i * 2.1,
        t * (4 + i) + i * 2.1 + 3.6);
      ctx.stroke();
    }
    if (o.fuse != null && o.spec?.fuse) {
      const fk = clamp(o.fuse / o.spec.fuse, 0, 1);
      ctx.strokeStyle = fk < 0.25 ? '#c73e1d' : rgba(cols.color2, 0.95);
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(x, y, r + 7, -Math.PI / 2, -Math.PI / 2 + fk * TAU);
      ctx.stroke();
    }
  } else if (type.includes('contre-courant') || type.includes('splash')) {
    // Vague basse voyageuse / splash latéral : nappe d'eau au ras du
    // sol, crête écumante dans le sens du déplacement.
    const dir = Math.sign(num(o.vx, 1)) || 1;
    ctx.globalCompositeOperation = 'multiply';
    const grad = rgba(cols.color, 0.55); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y + h / 2);
    ctx.quadraticCurveTo(x - w * 0.1, y - h * 0.9, x + dir * w * 0.42, y - h * 0.55);
    ctx.quadraticCurveTo(x + dir * w * 0.55, y - h * 0.1, x + w / 2, y + h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(250,245,234,0.95)';
    const n = Math.max(4, Math.floor(w / 18));
    for (let i = 0; i < n; i++) {
      const fx = x - w / 2 + ((i + 0.5) / n) * w;
      const fh = 5 + hash(i * 337) * 8 + Math.sin(t * 14 + i * 1.8) * 2.5;
      ctx.beginPath();
      ctx.arc(fx, y - h * 0.42 - fh * 0.4, 2.6, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (type.includes('bulle') || type.includes('bubble')) {
    // Bulle : sphère translucide, reflet, anneau de zone.
    const r = Math.max(w, h) / 2;
    const grad = rgba(cols.color, 0.41); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.strokeStyle = rgba(cols.color2, 0.9);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(250,245,234,0.9)';
    ctx.beginPath();
    ctx.arc(x - r * 0.35, y - r * 0.4, r * 0.16, 0, TAU);
    ctx.fill();
    // Bulle de pression : anneau d'aspiration + jauge avant éclatement.
    const triggerR = num(o.triggerRadius, 0);
    if (triggerR > r) {
      ctx.strokeStyle = rgba(cols.color, 0.30 + 0.12 * Math.sin(t * 7));
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, y, triggerR, triggerR * 0.8, 0, 0, TAU);
      ctx.stroke();
      }
    if (o.fuse != null && o.spec?.fuse) {
      const fk = clamp(o.fuse / o.spec.fuse, 0, 1);
      ctx.strokeStyle = fk < 0.25 ? '#c73e1d' : rgba(cols.color2, 0.95);
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(x, y, r + 6, -Math.PI / 2, -Math.PI / 2 + fk * TAU);
      ctx.stroke();
    }
  } else if (type === 'balise') {
    // Paratonnerre : tige plantée au sol, pointe-orbe qui pulse
    // (pleine quand le relais est prêt, terne pendant sa recharge),
    // anneau de vie au sol, petites décharges vers le sol. La barre
    // de PV générique ci-dessous porte la destructibilité.
    const baseY = y + h / 2;
    const tipY = y - h / 2 + 6;
    const relayReady = t >= num(o._relayReadyAt, 0);
    ctx.strokeStyle = 'rgba(30,24,8,0.92)';
    ctx.lineWidth = 6;
    line(ctx, x, baseY, x, tipY + 8);
    ctx.strokeStyle = rgba(cols.color, 0.9);
    ctx.lineWidth = 2.6;
    line(ctx, x, baseY, x, tipY + 8);
    // Pieds d'ancrage.
    ctx.strokeStyle = rgba(cols.color, 0.75);
    ctx.lineWidth = 3;
    line(ctx, x, baseY - 10, x - 15, baseY);
    line(ctx, x, baseY - 10, x + 15, baseY);
    // Anneau de vie restante au sol.
    ctx.strokeStyle = rgba(cols.color2, 0.8);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(x, baseY + 2, 24, 6, 0, Math.PI * 0.15,
      Math.PI * 0.15 + lifeK * Math.PI * 1.7);
    ctx.stroke();
    // Pointe-orbe.
    ctx.globalCompositeOperation = 'multiply';
    const pulseB = relayReady ? 1 + Math.sin(t * 10) * 0.18 : 0.72;
    const gradB2 = rgba(cols.color, 0.55); // aplat deux tons
    ctx.fillStyle = gradB2;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(x, tipY, 13 * pulseB, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;
    if (relayReady) {
      ctx.strokeStyle = rgba(cols.color2, 0.9);
      ctx.lineWidth = 1.8;
      for (let i = 0; i < 3; i++) {
        const a = t * 5 + i * (TAU / 3);
        line(ctx, x + Math.cos(a) * 12, tipY + Math.sin(a) * 12,
          x + Math.cos(a) * 20, tipY + Math.sin(a) * 20);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (type.includes('ligne-electrique') || type.includes('decharge-sol')) {
    // Ligne électrique éphémère (traînée de plongeon / décharge au
    // sol) : segment dentelé horizontal dans la boîte moteur,
    // fondu avec la vie restante.
    const dirL = num(o.spec?.dir, 1) >= 0 ? 1 : -1;
    ctx.globalCompositeOperation = 'multiply';
    for (const [width, style] of [[7, rgba(cols.color, 0.4 * lifeK)],
        [3.4, rgba(cols.color2, 0.95 * lifeK)],
        [1.6, `rgba(19,18,16,${0.9 * lifeK})`]]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.shadowColor = cols.glow;
      ctx.shadowBlur = 0;
      ctx.beginPath();
      const n = 7;
      for (let j = 0; j <= n; j++) {
        const k = j / n;
        const px = x - w / 2 + k * w;
        const py = y + (j === 0 || j === n ? 0
          : (hash(Math.floor(t * 30) * 97 + j * 13) - 0.5) * h * 0.9);
        if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    void dirL;
    ctx.globalCompositeOperation = 'source-over';
  } else {
    // Braise / piège / rocher : cœur élémentaire pulsant dans
    // la boîte moteur, anneau de déclenchement si fuse/triggerRadius.
    const triggerR = num(o.triggerRadius, 0);
    if (triggerR > 0) {
      ctx.strokeStyle = rgba(cols.color, 0.28 + 0.12 * Math.sin(t * 6));
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, y, triggerR, triggerR * 0.62, 0, 0, TAU);
      ctx.stroke();
      }
    const pulse = 1 + Math.sin(t * 9 + x * 0.05) * 0.1;
    ctx.globalCompositeOperation = 'multiply';
    const grad = rgba(cols.color, 0.55); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.ellipse(x, y, w * 0.62 * pulse, h * 0.72 * pulse, 0, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;
    // Pointes / langues selon le type (piège = pics, mèche = flammes).
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + t * 0.7;
      const len = Math.max(w, h) * (0.42 + 0.16 * Math.sin(t * 13 + i * 2.3));
      ctx.fillStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.8);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a - 0.22) * w * 0.3, y + Math.sin(a - 0.22) * h * 0.3);
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len * 0.8);
      ctx.lineTo(x + Math.cos(a + 0.22) * w * 0.3, y + Math.sin(a + 0.22) * h * 0.3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    // Mèche : jauge de fuse qui se consume autour de la braise.
    if (o.fuse != null && o.spec?.fuse) {
      const fk = clamp(o.fuse / o.spec.fuse, 0, 1);
      ctx.strokeStyle = fk < 0.25 ? '#c73e1d' : rgba(cols.color2, 0.95);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(w, h) * 0.72, -Math.PI / 2,
        -Math.PI / 2 + fk * TAU);
      ctx.stroke();
    }
  }
  // PV destructible : barre au-dessus de l'objet.
  if (o.hp != null && o.maxHp > 0) {
    const bw = Math.max(34, w);
    ctx.fillStyle = 'rgba(250,245,234,0.9)';
    rr(ctx, x - bw / 2, y - h / 2 - 13, bw, 5, 2.5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(19,18,16,0.8)';
    ctx.lineWidth = 1;
    rr(ctx, x - bw / 2, y - h / 2 - 13, bw, 5, 2.5);
    ctx.stroke();
    ctx.fillStyle = cols.color;
    rr(ctx, x - bw / 2 + 1, y - h / 2 - 12,
      (bw - 2) * clamp(o.hp / o.maxHp, 0, 1), 3, 1.5);
    ctx.fill();
  }
  ctx.restore();
}

export function drawSurface(ctx, s, time = 0) {
  if (!ctx || !s) return;
  const t = num(time, 0);
  const x = num(s.x, 0), y = num(s.y, 0), w = num(s.w, 240);
  const cols = colorsOf(s);
  const type = String(s.type || '').toLowerCase();
  const lifeK = s.duration > 0 ? clamp(num(s.life, s.duration) / s.duration, 0, 1) : 1;
  const fade = clamp(Math.min(lifeK / 0.18, 1), 0, 1);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.lineCap = 'round';
  // Nappe au sol : ellipse aplatie, bord lumineux, motifs selon le type.
  const grad = rgba(cols.color, 0.32); // aplat deux tons
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(x, y + 3, w / 2, 9, 0, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  // Frontière pleine = emprise exacte de la surface moteur.
  ctx.strokeStyle = rgba(INK, 0.6);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(x, y + 3, w / 2, 9, 0, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = rgba(cols.color, 0.8);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(x, y + 3, w / 2 - 3, 7, 0, 0, TAU);
  ctx.stroke();
  ctx.globalCompositeOperation = 'multiply';
  const n = Math.max(5, Math.floor(w / 34));
  for (let i = 0; i < n; i++) {
    const fx = x - w / 2 + ((i + 0.5) / n) * w;
    if (type.startsWith('glace')) {
      // Cristaux / éclats de givre.
      ctx.strokeStyle = rgba(cols.color2, 0.85);
      ctx.lineWidth = 1.8;
      const fh = 7 + hash(i * 317) * 8;
      line(ctx, fx - 5, y + 3, fx, y + 3 - fh);
      line(ctx, fx, y + 3 - fh, fx + 5, y + 3);
      line(ctx, fx, y + 3 - fh, fx, y + 3);
    } else if (s.element && ELEMENT_FX[s.element] && s.element !== 'eau'
        && s.element !== 'glace') {
      // Surface signée (vague 6) : flamme, éclat, arc de pression ou
      // zigzag selon l'élément propriétaire, pas une vaguelette colorée.
      drawElementGlyph(ctx, s.element, fx,
        y - 4 - Math.sin(t * 9 + i * 2.3) * 2.5, 6.5 + hash(i * 337) * 3,
        -Math.PI / 2 + Math.sin(t * 7 + i) * 0.25, cols, 0.85, i * 19);
    } else if (type === 'boue') {
      // Bulles de boue qui crèvent lentement.
      const phase = (t * 0.5 + hash(i * 331)) % 1;
      ctx.fillStyle = rgba(cols.color2, 0.7 * (1 - phase));
      ctx.beginPath();
      ctx.arc(fx, y + 2 - phase * 7, 2.5 + phase * 3.5, 0, TAU);
      ctx.fill();
    } else {
      // Eau / générique : arcs seigaiha indigo qui glissent.
      const off = Math.sin(t * 3.4 + i * 1.7) * 6;
      ctx.strokeStyle = rgba(cols.color, 0.85);
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(fx + off, y + 4, 9, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Mode entraînement : overlay hitboxes/hurtboxes
// ---------------------------------------------------------------------------
// Source unique de géométrie : trainingGeometry() normalise les boîtes
// fournies par le moteur (options.boxes, calculées par trainingBoxes()
// dans game.js avec les mêmes fonctions que la simulation) et, à défaut
// de boîtes moteur, les hurtboxes des combattants. drawTrainingOverlay
// ne dessine que cette liste : les rectangles/ellipses/polygones à
// l'écran sont exactement ceux testés. Aucune boîte approximative.
// Couleurs par phase (légende dessinée à l'écran) :
//   hurtbox          vert   plein, remplissage léger
//   hitbox active    rouge  plein, remplissage marqué
//   hitbox startup   orange pointillé, remplissage très léger (à venir)
//   hitbox recovery  bleu   pointillé, remplissage très léger (passée)
//   entité active    jaune  plein (projectile/zone/objet)
//   plateforme/objet cyan   pointillé (solide, corps d'objet)
//   surface          turquoise plein fin (zone de friction)
// Étiquette par boîte : nom du coup, phase, dégâts si connus.
// Catégories filtrables (options.cats) : hurt, hit, entities, labels.

export const TRAINING_PHASE_STYLES = {
  hurt:       { stroke: 'rgba(52,211,153,0.95)',  fill: 'rgba(52,211,153,0.10)',  dash: null,     legend: 'Hurtbox' },
  active:     { stroke: 'rgba(248,113,113,0.98)', fill: 'rgba(248,113,113,0.20)', dash: null,     legend: 'Hitbox active' },
  startup:    { stroke: 'rgba(251,146,60,0.95)',  fill: 'rgba(251,146,60,0.07)',  dash: [7, 5],   legend: 'Startup (à venir)' },
  recovery:   { stroke: 'rgba(96,165,250,0.90)',  fill: 'rgba(96,165,250,0.06)',  dash: [4, 5],   legend: 'Recovery (passée)' },
  entity:     { stroke: 'rgba(251,191,36,0.95)',  fill: 'rgba(251,191,36,0.13)',  dash: null,     legend: 'Entité (projectile/zone/objet)' },
  plateforme: { stroke: 'rgba(34,211,238,0.90)',  fill: 'rgba(34,211,238,0.08)',  dash: [9, 5],   legend: 'Plateforme / corps d’objet' },
  objet:      { stroke: 'rgba(34,211,238,0.90)',  fill: 'rgba(34,211,238,0.08)',  dash: [9, 5],   legend: 'Plateforme / corps d’objet' },
  surface:    { stroke: 'rgba(45,212,191,0.95)',  fill: 'rgba(45,212,191,0.22)',  dash: null,     legend: 'Surface (friction)' },
};
const PHASE_LABELS = {
  hurt: '', active: 'actif', startup: 'startup', recovery: 'recovery',
  plateforme: 'plateforme', objet: 'corps', surface: 'surface',
};

function normalizeTrainingEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const category = raw.category
    || (raw.kind === 'hurtbox' ? 'hurt' : 'entities');
  // Une hurtbox est verte par catégorie, quelle que soit la phase
  // fournie par l'appelant (jamais rose « actif » contre la légende).
  const phase = category === 'hurt' ? 'hurt' : (raw.phase || 'active');
  const entry = {
    category, kind: raw.kind || 'box', phase,
    label: raw.label || '', damage: raw.damage ?? null,
    owner: raw.owner ?? null,
  };
  if (raw.shape === 'polygon' && Array.isArray(raw.points) && raw.points.length >= 3) {
    entry.shape = 'polygon';
    entry.points = raw.points.map((q) => [num(q[0], 0), num(q[1], 0)]);
    const xs = entry.points.map((q) => q[0]), ys = entry.points.map((q) => q[1]);
    entry.x = Math.min(...xs); entry.y = Math.min(...ys);
    entry.w = Math.max(...xs) - entry.x; entry.h = Math.max(...ys) - entry.y;
    return entry;
  }
  if (raw.shape === 'ellipse' || raw.circle) {
    const rx = num(raw.rx, num(raw.radius, num(raw.r,
      Number.isFinite(raw.w) ? raw.w / 2 : NaN)));
    const ry = num(raw.ry, Number.isFinite(raw.h) ? raw.h / 2 : rx);
    const cx = num(raw.cx, num(raw.x, NaN) + (Number.isFinite(rx) ? rx : 0));
    const cy = num(raw.cy, num(raw.y, NaN) + (Number.isFinite(ry) ? ry : 0));
    if (![cx, cy, rx, ry].every(Number.isFinite) || rx <= 0 || ry <= 0) return null;
    return { ...entry, shape: 'ellipse', cx, cy, rx, ry,
      x: cx - rx, y: cy - ry, w: rx * 2, h: ry * 2 };
  }
  const w = num(raw.w, num(raw.width, NaN));
  const h = num(raw.h, num(raw.height, NaN));
  const x = num(raw.x, NaN), y = num(raw.y, NaN);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  return { ...entry, shape: 'rect', x, y, w, h };
}

// Liste exacte des formes dessinées par l'overlay, filtrée par
// catégories. options.boxes = boîtes moteur (trainingBoxes) ; sans
// elles, seules les hurtboxes des combattants sont déduites (hurtW/
// hurtH moteur), jamais de hitbox inventée.
export function trainingGeometry(fighters, options) {
  const opts = options && typeof options === 'object' ? options : {};
  const cats = opts.cats || {};
  const show = (cat) => cats[cat] !== false;
  const out = [];
  if (Array.isArray(opts.boxes)) {
    for (const raw of opts.boxes) {
      const entry = normalizeTrainingEntry(raw);
      if (entry && show(entry.category)) out.push(entry);
    }
    // Boîtes moteur sans hurtboxes (appelant partiel) : compléter depuis
    // les combattants, sans doublon quand le moteur les fournit.
    if (!out.some((e) => e.category === 'hurt') && show('hurt')) {
      const list = Array.isArray(fighters) ? fighters : [fighters];
      list.forEach((f, index) => {
        if (!f || typeof f !== 'object') return;
        const hurtW = Math.max(8, num(f.hurtW, 34));
        const hurtH = Math.max(8, num(f.hurtH, 92));
        const isP2 = (f.playerIndex ?? index) === 1;
        out.push({ category: 'hurt', kind: 'hurtbox', phase: 'hurt',
          label: (isP2 ? 'J2' : 'J1') + ' hurtbox', damage: null,
          owner: f.playerIndex ?? index, shape: 'rect',
          x: num(f.x, 0) - hurtW / 2, y: num(f.y, 0) - hurtH, w: hurtW, h: hurtH });
      });
    }
    return out;
  }
  const list = Array.isArray(fighters) ? fighters : [fighters];
  list.forEach((f, index) => {
    if (!f || typeof f !== 'object' || !show('hurt')) return;
    const hurtW = Math.max(8, num(f.hurtW, 34));
    const hurtH = Math.max(8, num(f.hurtH, 92));
    const isP2 = (f.playerIndex ?? index) === 1;
    out.push({ category: 'hurt', kind: 'hurtbox', phase: 'hurt',
      label: (isP2 ? 'J2' : 'J1') + ' hurtbox', damage: null,
      owner: f.playerIndex ?? index, shape: 'rect',
      x: num(f.x, 0) - hurtW / 2, y: num(f.y, 0) - hurtH, w: hurtW, h: hurtH });
    // Hitbox explicite du moteur si fournie sur le combattant.
    const explicit = f.hitbox || f.attackBox || null;
    if (explicit && show('hit')) {
      const entry = normalizeTrainingEntry({ ...explicit, category: 'hit',
        kind: 'melee', phase: f.attackPhase || 'active',
        label: f.attack?.def?.name || 'coup',
        damage: f.attack?.def?.damage ?? null, owner: f.playerIndex ?? index });
      if (entry) out.push(entry);
    }
  });
  return out;
}

function trainingStyleFor(entry) {
  if (entry.category === 'hurt') return TRAINING_PHASE_STYLES.hurt;
  if (entry.category === 'entities' && entry.phase === 'active') {
    return TRAINING_PHASE_STYLES.entity;
  }
  return TRAINING_PHASE_STYLES[entry.phase] || TRAINING_PHASE_STYLES.active;
}

function drawTrainingEntry(ctx, entry, ui) {
  const style = trainingStyleFor(entry);
  ctx.save();
  ctx.strokeStyle = style.stroke;
  ctx.fillStyle = style.fill;
  ctx.lineWidth = 2 * ui;
  if (style.dash) ctx.setLineDash(style.dash.map((d) => d * ui));
  ctx.beginPath();
  if (entry.shape === 'ellipse') {
    ctx.ellipse(entry.cx, entry.cy, entry.rx, entry.ry, 0, 0, TAU);
  } else if (entry.shape === 'polygon') {
    entry.points.forEach((q, i) => {
      if (i === 0) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]);
    });
    ctx.closePath();
  } else {
    ctx.rect(entry.x, entry.y, entry.w, entry.h);
  }
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);
  // Croix de centre (rectangles et ellipses seulement).
  if (entry.shape !== 'polygon') {
    const cx = entry.x + entry.w / 2, cy = entry.y + entry.h / 2;
    ctx.lineWidth = 1.2 * ui;
    line(ctx, cx - 5 * ui, cy, cx + 5 * ui, cy);
    line(ctx, cx, cy - 5 * ui, cx, cy + 5 * ui);
  }
  ctx.restore();
}

function trainingEntryLabel(entry) {
  const parts = [];
  if (entry.label) parts.push(entry.label);
  const phase = PHASE_LABELS[entry.phase];
  if (phase) parts.push(phase);
  if (typeof entry.damage === 'number' && Number.isFinite(entry.damage)) {
    const dmg = Math.round(entry.damage * 10) / 10;
    parts.push((Number.isInteger(dmg) ? dmg : dmg.toFixed(1)) + ' %');
  }
  return parts.join(' · ');
}

function drawTrainingLabel(ctx, entry, ui, placed = []) {
  const text = trainingEntryLabel(entry);
  if (!text) return;
  const style = trainingStyleFor(entry);
  ctx.save();
  ctx.font = `700 ${11 * ui}px system-ui, sans-serif`;
  const tw = ctx.measureText ? ctx.measureText(text).width : text.length * 6.5 * ui;
  const padX = 5 * ui, h = 16 * ui;
  const w = tw + padX * 2;
  const x = entry.x + entry.w / 2 - w / 2;
  let y = entry.y - h - 3 * ui;
  // Anti-chevauchement : remonter par paliers tant que le rectangle
  // croise une étiquette ou un panneau déjà placé (borné, déterministe).
  for (let guard = 0; guard < 8; guard++) {
    const hit = placed.find((r) => x < r.x + r.w && x + w > r.x
      && y < r.y + r.h && y + h > r.y);
    if (!hit) break;
    y = hit.y - h - 3 * ui;
  }
  placed.push({ x, y, w, h });
  ctx.fillStyle = 'rgba(250,245,234,0.94)';
  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = 1 * ui;
  rr(ctx, x, y, w, h, 4 * ui);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(19,18,16,0.96)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, entry.x + entry.w / 2, y + h / 2 + 0.5 * ui);
  ctx.restore();
}

function drawTrainingLegend(ctx, legend, ui) {
  const rows = [
    TRAINING_PHASE_STYLES.hurt, TRAINING_PHASE_STYLES.active,
    TRAINING_PHASE_STYLES.startup, TRAINING_PHASE_STYLES.recovery,
    TRAINING_PHASE_STYLES.entity, TRAINING_PHASE_STYLES.plateforme,
    TRAINING_PHASE_STYLES.surface,
  ];
  const rowH = 17 * ui, pad = 8 * ui, sw = 18 * ui;
  ctx.save();
  ctx.font = `600 ${11 * ui}px system-ui, sans-serif`;
  const textW = Math.max(...rows.map((r) => (ctx.measureText
    ? ctx.measureText(r.legend).width : r.legend.length * 6.5 * ui)));
  const w = pad * 2 + sw + 7 * ui + textW;
  const h = pad * 2 + rows.length * rowH;
  ctx.fillStyle = 'rgba(250,245,234,0.94)';
  ctx.strokeStyle = 'rgba(19,18,16,0.65)';
  ctx.lineWidth = 1.2 * ui;
  rr(ctx, legend.x, legend.y, w, h, 8 * ui);
  ctx.fill();
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  rows.forEach((style, i) => {
    const y = legend.y + pad + i * rowH;
    ctx.fillStyle = style.fill;
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = 1.8 * ui;
    if (style.dash) ctx.setLineDash(style.dash.map((d) => d * ui));
    ctx.beginPath();
    ctx.rect(legend.x + pad, y + 2 * ui, sw, rowH - 6 * ui);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(19,18,16,0.95)';
    ctx.fillText(style.legend, legend.x + pad + sw + 7 * ui, y + rowH / 2);
  });
  ctx.restore();
}

function drawVelocityVector(ctx, f, accent, ui = 1) {
  const vx = num(f.vx, 0);
  const vy = num(f.vy, 0);
  const speed = Math.hypot(vx, vy);
  const x = num(f.x, 0);
  const y = num(f.y, 0) - 48;
  ctx.save();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(x, y, 3.2 * ui, 0, TAU);
  ctx.fill();
  if (speed >= 8) {
    // Projection sur 0,12 s, plafonnée pour rester lisible à haute vitesse.
    const scale = Math.min(0.12, 190 / speed);
    const ex = x + vx * scale;
    const ey = y + vy * scale;
    const ux = vx / speed;
    const uy = vy / speed;
    ctx.strokeStyle = 'rgba(250,245,234,0.92)';
    ctx.lineWidth = 6 * ui;
    line(ctx, x, y, ex, ey);
    ctx.strokeStyle = '#274156';
    ctx.lineWidth = 3 * ui;
    line(ctx, x, y, ex, ey);
    ctx.fillStyle = '#1d1a16';
    ctx.beginPath();
    ctx.moveTo(ex + ux * 7 * ui, ey + uy * 7 * ui);
    ctx.lineTo(ex - ux * 9 * ui - uy * 6 * ui, ey - uy * 9 * ui + ux * 6 * ui);
    ctx.lineTo(ex - ux * 9 * ui + uy * 6 * ui, ey - uy * 9 * ui - ux * 6 * ui);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  return speed;
}

// Overlay d'entraînement, à dessiner après les combattants, en
// coordonnées monde. options : boxes (géométries moteur, voir
// trainingBoxes), cats { hurt, hit, entities, labels }, uiScale
// (1/zoom caméra : étiquettes et légende à taille écran constante),
// legend { x, y } coin haut-gauche monde de la légende, showVelocity.
export function drawTrainingOverlay(ctx, fighters, options) {
  if (!ctx || !fighters) return;
  const opts = options && typeof options === 'object' ? options : {};
  const cats = opts.cats || {};
  const showLabels = cats.labels !== false && opts.showLabels !== false;
  const showVelocity = opts.showVelocity !== false && opts.showVectors !== false;
  const ui = clamp(num(opts.uiScale, 1), 0.6, 3);
  const list = Array.isArray(fighters) ? fighters : [fighters];
  const entries = trainingGeometry(list, opts);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Hurtboxes d'abord, entités ensuite, mêlée au-dessus : la boîte qui
  // touche reste lisible par-dessus le reste.
  const order = { hurt: 0, entities: 1, hit: 2 };
  const sorted = [...entries].sort((a, b) => (order[a.category] ?? 1) - (order[b.category] ?? 1));
  for (const entry of sorted) drawTrainingEntry(ctx, entry, ui);
  // Rectangles des panneaux combattants réservés d'abord : les
  // étiquettes de boîtes s'empilent au-dessus sans les recouvrir.
  const placed = [];
  if (showLabels) {
    list.forEach((f) => {
      if (!f || typeof f !== 'object') return;
      placed.push({ x: num(f.x, 0) - 86 * ui, y: num(f.y, 0) - 178 * ui,
        w: 172 * ui, h: 42 * ui });
      placed.push({ x: num(f.x, 0) - 19, y: num(f.y, 0) - 148, w: 38, h: 42 });
    });
    for (const entry of sorted) drawTrainingLabel(ctx, entry, ui, placed);
  }

  list.forEach((f, index) => {
    if (!f || typeof f !== 'object') return;
    const x = num(f.x, 0);
    const y = num(f.y, 0);
    const isP2 = f.label ? String(f.label).includes('2') : (f.playerIndex ?? index) === 1;
    const accent = PLAYER_ACCENTS[isP2 ? 1 : 0];
    const label = f.label || (isP2 ? 'J2' : 'J1');
    const cols = colorsOf(f);
    const speed = showVelocity
      ? drawVelocityVector(ctx, f, accent, ui)
      : Math.hypot(num(f.vx, 0), num(f.vy, 0));
    if (!showLabels) return;
    const percent = Math.round(num(f.percent, 0));
    const state = String(f.state || 'idle');
    const element = String(f.element || '').toUpperCase();
    const phase = typeof f.attackPhase === 'string' && f.attackPhase
      ? ` · ${f.attackPhase}` : '';
    const title = `${label}${element ? ` ${element}` : ''} · ${percent}%`;
    const detail = `${state}${phase} · v ${Math.round(speed)} px/s` +
      (num(f.hitstun, 0) > 0 ? ` · hitstun ${num(f.hitstun, 0).toFixed(2)}s` : '');
    ctx.save();
    ctx.font = `800 ${13 * ui}px system-ui, sans-serif`;
    const titleW = ctx.measureText ? ctx.measureText(title).width : title.length * 8 * ui;
    ctx.font = `600 ${10.5 * ui}px system-ui, sans-serif`;
    const detailW = ctx.measureText ? ctx.measureText(detail).width : detail.length * 6.5 * ui;
    const panelW = Math.max(132 * ui, titleW + 16 * ui, detailW + 16 * ui);
    const panelH = 42 * ui;
    const panelX = x - panelW / 2;
    const panelY = y - 178 * ui;
    ctx.fillStyle = 'rgba(250,245,234,0.94)';
    ctx.strokeStyle = rgba(cols.color, 0.72);
    ctx.lineWidth = 1.4 * ui;
    rr(ctx, panelX, panelY, panelW, panelH, 7 * ui);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${13 * ui}px system-ui, sans-serif`;
    ctx.fillStyle = accent;
    ctx.fillText(title, x, panelY + 13 * ui);
    ctx.font = `600 ${10.5 * ui}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(19,18,16,0.92)';
    ctx.fillText(detail, x, panelY + 30 * ui);
    ctx.restore();
  });
  if (opts.legend) drawTrainingLegend(ctx, opts.legend, ui);
  ctx.restore();
}
