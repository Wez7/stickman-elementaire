// render.js — Rendu Canvas 2D, noir plein sur papier (généralisation
// validée par Wez, prototype propositions/prototype-noir-plein.html,
// limites docs/DOCUMENTATION_DA.md). Coordonnées monde : origine au
// centre de l'arène, y vers le bas (voir docs/CONTRACT.md).
// Corps : formes pleines fuselées continues #131210, jambe arrière
// #2e2c29, bras BÂTONS deux segments épaule-coude-main (avant
// #0d0d0d, arrière gris #454545 validé par Wez), extrémités rondes
// simples, aucun contour blanc, masse bassin, pied semelle
// orientée, œil crème, bandeau frontal à nœud et pans
// rubans Verlet, gabarit/accessoire/gestuelle par élément. Zéro
// texture interne, zéro reflet, zéro pointillé en production.
// Arène : lavis généré DECOR_ARENA en parallaxe 0,1, crêtes code
// 0,25, plateformes biseautées à surface crème exacte. Attaques
// (vague 2, docs/WIKI_ATTAQUES.md) : 9 archétypes procéduraux
// (projectile, arc mêlée, estoc/ligne, zone/sol, nova/aspiration,
// dash voyageur, récupération, ultime, grab) croisés avec les
// 6 grammaires élémentaires (Feu diagonale explosive, Eau rubans S,
// Terre masses facettées au sol, Air chevrons de pression, Foudre
// zigzag sec, Glace facettes droites). Aucune image générée dans le
// rendu d'attaque : forme principale = hitbox, bord dessiné = bord
// dangereux, projectile né à la main avec queue d'historique,
// anticipation dans le startup existant. Aucune frame data, hitbox
// ni équilibrage touchés : seule la couche dessin change.
import { DECOR_ARENA } from './assets-decor.js';

const TAU = Math.PI * 2;

// Palette DA1 par élément : encres pigmentaires sur papier crème.
// Elle prime sur les couleurs moteur (néon) dans colorsOf : la couleur
// dit l'élément, dans la matière encre. color2 = encre diluée / accent.
const ELEMENT_COLORS = {
  feu:    { color: '#c93419', color2: '#e07840', glow: '#c93419' },
  eau:    { color: '#123d78', color2: '#2f6fb4', glow: '#123d78' },
  terre:  { color: '#9a4d16', color2: '#c47a32', glow: '#9a4d16' },
  air:    { color: '#1f7a6d', color2: '#4aa892', glow: '#1f7a6d' },
  foudre: { color: '#eab308', color2: '#ffd91a', glow: '#eab308' },
  glace:  { color: '#57bfe6', color2: '#b9ecff', glow: '#57bfe6' },
};
const DEFAULT_COLORS = { color: '#131210', color2: '#8a7f6a', glow: '#131210' };

// Matière noir plein (prototype validé).
const INK = '#131210';        // noir plein (corps avant, plateformes)
const INK_BODY = '#131210';   // corps avant : aplat, aucune texture
const INK_FAR = '#2e2c29';    // jambe arrière, charbon
const INK_ARM_NEAR = '#0d0d0d'; // bras avant : noir franc, devant le torse
const INK_ARM_FAR = '#454545';  // bras arrière : gris lisible sur torse/aile
const PAPER = '#efe6d4';      // papier uni
const PAPER_HI = '#faf5ea';   // crème (œil, ligne supérieure, flash)
const CREAM = PAPER_HI;
const PLATFORM = '#3a3a40';   // anthracite : pieds noirs détachés de la masse
const PLATFORM_RIM = '#f7efdc'; // liseré clair = surface moteur, appuis lisibles
const VERM = '#c93419';       // accent unique, J2
const GOLD = '#c99700';       // accent J1 / marqueurs seulement
const INDIGO = '#123d78';     // eau / ralenti

// Gabarit par élément : épaisseur relative, rayon de poing, longueur
// des pans du bandeau, accessoire. La hauteur et les appuis ne bougent
// pas (hurtbox lisible) ; l'identité passe par la masse, l'accessoire
// et la gestuelle (MOTION_PROFILES + signatures d'état).
const ELEMENT_BODY = {
  feu:    { thick: 0.96, fist: 6.8, tail: 1.05, accessory: 'flames' },
  eau:    { thick: 0.94, fist: 6.4, tail: 1.18, accessory: 'fin' },
  terre:  { thick: 1.36, fist: 9.6, tail: 0.72, accessory: 'pads' },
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
  '#ff5a26': '#c93419', '#ffb347': '#e07840', '#2196ff': '#123d78',
  '#7fe7ff': '#2f6fb4', '#b07a45': '#9a4d16', '#d9b380': '#c47a32',
  '#c8ffe8': '#4aa892', '#6fe3b5': '#1f7a6d', '#ffd91a': '#eab308',
  '#fff3a0': '#ffd91a', '#7fd4ff': '#57bfe6', '#dff6ff': '#b9ecff',
  '#e2e8f0': '#131210', '#38bdf8': '#123d78', '#facc15': '#eab308',
  '#bae6fd': '#b9ecff', CREAM: '#faf5ea',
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
// Décor d'arène généré (lavis sumi-e déjà fondu papier) : seule image
// restante du rendu, hors attaques. typeof-guard : le bundle
// monofichier (tools/bundle.py) retire les imports ; sans le module
// assets-decor concaténé, drawArena retombe sur les plans code seuls.
// Les sprites d'attaque DA1 ont été supprimés en vague 2 : chaque
// attaque est dessinée en code procédural (archétypes x grammaires,
// voir section « Archétypes d'attaque »), aucune image statique
// agrandie ne porte plus une hitbox.
// ---------------------------------------------------------------------------
const DECOR_ARENA_DATA = typeof DECOR_ARENA !== 'undefined' ? DECOR_ARENA : null;
const decorImages = new Map();
// Mode lite aperçu (cartes de sélection, 6 aperçus à 30 Hz) : silhouette
// noir plein conservée (membres fuselés, crête, dos, bandeau), effets
// d'attaque coupés. Posé uniquement par drawElementPreview, restauré en
// finally : le combat n'est jamais en lite. Budget : <= 300 ops/carte
// (asserté dans tests/smoke.mjs).
let DA1_LITE = false;
function decorImage(src) {
  if (!src || typeof Image === 'undefined') return null;
  let rec = decorImages.get(src);
  if (!rec) {
    rec = { img: new Image(), ready: false, failed: false };
    rec.img.onload = () => { rec.ready = true; };
    rec.img.onerror = () => { rec.failed = true; };
    rec.img.src = src;
    decorImages.set(src, rec);
  }
  return rec.ready && rec.img.naturalWidth > 0 ? rec.img : null;
}
export const __da1Test = {
  // Vague 2 : plus aucun sprite d'attaque ni texture embarqués.
  families: [],
  frames: 0,
  texture: false,
  loaded: () => [...decorImages.values()].filter((r) => r.ready).length,
  requested: () => decorImages.size,
  lite: () => DA1_LITE,
  palette: Object.freeze({ PAPER, PAPER_HI, INK, INK_BODY, INK_FAR, VERM, GOLD, INDIGO, PLATFORM, PLATFORM_RIM }),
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
function solidPath(ctx, pts, widths, capK = 0.42) {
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
      pts[n - 1][0] + (dx / l) * widths[n - 1] * capK,
      pts[n - 1][1] + (dy / l) * widths[n - 1] * capK,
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
      pts[0][0] + (dx / l) * widths[0] * capK,
      pts[0][1] + (dy / l) * widths[0] * capK,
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
// Vague 2 — Archétypes d'attaque procéduraux x grammaires élémentaires.
// Référence : docs/WIKI_ATTAQUES.md (84 attaques + 6 grabs) et
// docs/PLAN_REFONTE_ATTAQUES.md section 2. Neuf archétypes partagés
// (projectile, arc mêlée, estoc/ligne, zone/sol, nova/aspiration,
// dash voyageur, récupération, ultime, grab), six grammaires de forme
// et de mouvement — jamais la couleur seule :
//   feu    diagonale explosive, éclats anguleux vers l'avant, braises
//   eau    courbe en S continue, rubans et gouttes, aucun angle sec
//   terre  masses facettées ancrées au sol, poussière lourde, aucun overshoot
//   air    chevrons et arcs de pression, pousse/aspire sans masse
//   foudre zigzag sec rectiligne, snap en marches, afterimages, zéro courbe
//   glace  facettes triangulaires droites, paliers figés, aucun overshoot
// Règles communes : anticipation dans le startup existant, forme
// principale = hitbox, bord dessiné = bord dangereux, projectile né
// à la main avec queue d'historique opposée au déplacement, aucun
// effet-image statique, rien qui masque durablement les combattants
// (les formes pleines sont brèves ou translucides, le corps est
// dessiné après les effets de zone/projectile par le moteur).
// ---------------------------------------------------------------------------

export const ATTACK_ARCHETYPES = Object.freeze([
  'projectile', 'arc-melee', 'estoc-ligne', 'zone-sol',
  'nova-aspiration', 'dash-voyageur', 'recuperation', 'ultime', 'grab',
]);

// Historique de positions par entité (projectile, effet voyageur,
// combattant en dash/plongeon) : la queue est le trajet réel passé,
// pas une ligne synthétique. État purement visuel, borné en âge et
// en points, réinitialisé si le temps recule ou si l'entité saute
// (téléportation, réapparition, nouvel objet recyclé par les tests).
const fxHistory = new WeakMap();
function trailPoints(obj, x, y, t, maxAge = 0.30) {
  if (!obj || (typeof obj !== 'object' && typeof obj !== 'function')) {
    return [[x, y]];
  }
  let h = fxHistory.get(obj);
  if (!h || t < h.t - 0.001
      || (h.pts.length && Math.hypot(x - h.pts[h.pts.length - 1][0],
        y - h.pts[h.pts.length - 1][1]) > 420)) {
    h = { t, pts: [] };
    fxHistory.set(obj, h);
  }
  h.t = t;
  const last = h.pts[h.pts.length - 1];
  if (!last || Math.hypot(x - last[0], y - last[1]) >= 3 || t - last[2] >= 0.05) {
    h.pts.push([x, y, t]);
  } else {
    last[0] = x; last[1] = y; last[2] = t;
  }
  while (h.pts.length > 2 && t - h.pts[0][2] > maxAge) h.pts.shift();
  if (h.pts.length > 26) h.pts.splice(0, h.pts.length - 26);
  return h.pts;
}

// Bande effilée le long d'un trajet (ancien -> récent) : largeur
// wTail à la queue, wHead à la tête. C'est la queue de projectile /
// traînée de dash : sa longueur visible = vitesse x âge échantillonné.
function ribbonBand(ctx, pts, wHead, wTail, fillStyle) {
  if (!pts || pts.length < 2) return;
  const n = pts.length;
  const left = [], right = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const q = pts[Math.min(n - 1, i + 1)];
    const o = pts[Math.max(0, i - 1)];
    let dx = q[0] - o[0], dy = q[1] - o[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const w = (wTail + (wHead - wTail) * (i / (n - 1))) / 2;
    left.push([p[0] - dy * w, p[1] + dx * w]);
    right.push([p[0] + dy * w, p[1] - dx * w]);
  }
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  left.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
  ctx.fill();
}

// Trait de grammaire le long d'un trajet : même géométrie, six
// écritures. Sert aux queues, arcs, lignes d'estoc, bords de zone.
function grammarPath(ctx, element, pts, cols, alpha, width, t, seed = 0) {
  if (!pts || pts.length < 2 || alpha <= 0.02) return;
  const a = clamp(alpha, 0, 1);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (element === 'eau') {
    // S continu : quadratiques par les milieux, aucun angle sec,
    // second filet décalé qui suit avec retard (lag distal).
    for (const [off, wMul, style] of [
      [width * 0.55, 0.45, rgba(cols.color2, a * 0.65)],
      [0, 1, rgba(cols.color, a)],
    ]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = Math.max(1.2, width * wMul);
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1] + off);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2;
        const my = (pts[i][1] + pts[i + 1][1]) / 2 + off;
        ctx.quadraticCurveTo(pts[i][0], pts[i][1] + off, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last[0], last[1] + off);
      ctx.stroke();
    }
    // Gouttes abandonnées le long du ruban.
    ctx.fillStyle = rgba(cols.color2, a * 0.85);
    for (let i = 1; i < pts.length; i += 2) {
      ctx.beginPath();
      ctx.arc(pts[i][0], pts[i][1] + width * 0.9, Math.max(1.2, width * 0.22), 0, TAU);
      ctx.fill();
    }
  } else if (element === 'foudre') {
    // Zigzag sec : segments droits décalés perpendiculairement par
    // pas discret (snap), cerclé d'encre, afterimage décalée.
    const step = Math.floor(t * 24);
    const jagPts = pts.map((p, i) => {
      if (i === 0 || i === pts.length - 1) return p;
      const q = pts[i + 1], o = pts[i - 1];
      let dx = q[0] - o[0], dy = q[1] - o[1];
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      const off = (hash(step * 37 + seed * 13 + i * 11) - 0.5) * width * 2.4;
      return [p[0] - dy * off, p[1] + dx * off];
    });
    for (const [shift, wMul, style] of [
      [-width * 1.1, 0.5, rgba(cols.color, a * 0.4)],
      [0, 1.5, rgba(INK, a * 0.8)],
      [0, 0.8, rgba(cols.color2, a)],
    ]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = Math.max(1.1, width * wMul);
      ctx.beginPath();
      jagPts.forEach(([px, py], i) => {
        const sx = px + shift * 0.4, sy = py + shift;
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
    }
  } else if (element === 'air') {
    // Chevrons de pression emboîtés, pointés dans le sens du trajet.
    const total = pts.length;
    for (let i = 0; i < total; i++) {
      const p = pts[i];
      const q = pts[Math.min(total - 1, i + 1)];
      const o = pts[Math.max(0, i - 1)];
      let dx = q[0] - o[0], dy = q[1] - o[1];
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      const s = width * (1.5 + (i / Math.max(1, total - 1)) * 1.1);
      ctx.strokeStyle = rgba(i % 2 ? cols.color : cols.color2, a * (0.45 + 0.5 * (i / total)));
      ctx.lineWidth = Math.max(1.4, width * 0.42);
      ctx.beginPath();
      ctx.arc(p[0] - dx * s * 0.55, p[1] - dy * s * 0.55, s,
        Math.atan2(dy, dx) - 1.05, Math.atan2(dy, dx) + 1.05);
      ctx.stroke();
    }
  } else if (element === 'glace') {
    // Ligne droite pure par paliers figés : points quantifiés sur
    // grille, facettes triangulaires nettes en travers, aucun overshoot.
    const qPts = pts.map(([px, py]) => [Math.round(px / 6) * 6, Math.round(py / 6) * 6]);
    ctx.strokeStyle = rgba(cols.color, a);
    ctx.lineWidth = Math.max(1.4, width * 0.7);
    ctx.beginPath();
    qPts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.stroke();
    ctx.fillStyle = rgba(cols.color2, a * 0.9);
    ctx.strokeStyle = rgba(INK, a * 0.65);
    ctx.lineWidth = 1.2;
    for (let i = 1; i < qPts.length; i++) {
      const [px, py] = qPts[i];
      const [ox, oy] = qPts[i - 1];
      let dx = px - ox, dy = py - oy;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      const s = width * (0.9 + hash(seed + i * 7) * 0.5);
      ctx.beginPath();
      ctx.moveTo(px - dy * s, py + dx * s);
      ctx.lineTo(px + dx * s * 1.5, py + dy * s * 1.5);
      ctx.lineTo(px + dy * s, py - dx * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (element === 'terre') {
    // Masse facettée : trait épais droit, blocs polygonaux posés sur
    // le trajet, poussière elliptique lourde en dessous.
    ctx.strokeStyle = rgba(mix(cols.color, INK, 0.3), a);
    ctx.lineWidth = Math.max(2, width * 1.15);
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.stroke();
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i];
      const s = width * (0.75 + hash(seed + i * 17) * 0.6);
      ctx.fillStyle = rgba(i % 2 ? cols.color2 : cols.color, a * 0.92);
      ctx.strokeStyle = rgba(INK, a * 0.7);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(px - s, py + s * 0.55);
      ctx.lineTo(px - s * 0.35, py - s * 0.8);
      ctx.lineTo(px + s * 0.55, py - s * 0.55);
      ctx.lineTo(px + s, py + s * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = rgba(cols.color2, a * 0.30);
      ctx.beginPath();
      ctx.ellipse(px, py + s * 0.95, s * 1.5, s * 0.34, 0, 0, TAU);
      ctx.fill();
    }
  } else {
    // Feu (et repli) : diagonale explosive, segments droits, éclats
    // anguleux qui éclatent vers l'avant du trajet, braises derrière.
    ctx.strokeStyle = rgba(cols.color, a);
    ctx.lineWidth = Math.max(1.6, width * 0.85);
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.stroke();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[Math.min(pts.length - 1, i + 1)];
      const o = pts[Math.max(0, i - 1)];
      let dx = q[0] - o[0], dy = q[1] - o[1];
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      const s = width * (1.1 + hash(seed + i * 19) * 0.8);
      const side = i % 2 ? 1 : -1;
      ctx.fillStyle = rgba(i % 2 ? cols.color2 : cols.color, a * 0.9);
      ctx.beginPath();
      ctx.moveTo(p[0] - dy * side * s * 0.4, p[1] + dx * side * s * 0.4);
      ctx.lineTo(p[0] + dx * s * 1.7 - dy * side * s * 0.9,
        p[1] + dy * s * 1.7 + dx * side * s * 0.9);
      ctx.lineTo(p[0] + dx * s * 0.35, p[1] + dy * s * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = rgba(cols.color2, a * 0.8);
      ctx.beginPath();
      ctx.arc(p[0] - dx * s * 0.8, p[1] - dy * s * 0.8 + s * 0.3,
        Math.max(1, width * 0.2), 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

// Marque de grammaire à une échelle lisible (tête de projectile,
// pointe d'arc, centre de nova, main de grab) : six silhouettes
// distinctes en niveaux de gris, orientées par angle.
function grammarMark(ctx, element, cx, cy, angle, size, cols, alpha, t, seed = 0) {
  const a = clamp(alpha, 0, 1);
  if (a <= 0.02 || size <= 0) return;
  const ux = Math.cos(angle), uy = Math.sin(angle);
  const px = -uy, py = ux;
  const P = (along, side) => [cx + (ux * along + px * side) * size,
    cy + (uy * along + py * side) * size];
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (element === 'eau') {
    // Ruban en S : deux arcs quadratiques opposés + goutte de tête.
    ctx.strokeStyle = rgba(cols.color, a);
    ctx.lineWidth = Math.max(2, size * 0.30);
    ctx.beginPath();
    let p0 = P(-1.25, 0.55), p1 = P(-0.3, -0.85), p2 = P(0.45, 0.35), p3 = P(1.25, -0.25);
    ctx.moveTo(p0[0], p0[1]);
    ctx.quadraticCurveTo(p1[0], p1[1], p2[0], p2[1]);
    ctx.quadraticCurveTo(p3[0], p3[1], P(1.55, 0.1)[0], P(1.55, 0.1)[1]);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color2, a * 0.8);
    ctx.lineWidth = Math.max(1.4, size * 0.16);
    ctx.beginPath();
    p0 = P(-1.1, 0.95); p1 = P(-0.15, -0.45); p2 = P(0.6, 0.7);
    ctx.moveTo(p0[0], p0[1]);
    ctx.quadraticCurveTo(p1[0], p1[1], p2[0], p2[1]);
    ctx.stroke();
    ctx.fillStyle = rgba(cols.color2, a);
    ctx.beginPath();
    const d = P(1.45, -0.35);
    ctx.arc(d[0], d[1], size * 0.22, 0, TAU);
    ctx.fill();
  } else if (element === 'air') {
    // Trois chevrons de pression emboîtés pointés vers l'avant.
    for (let i = 0; i < 3; i++) {
      const back = -0.75 + i * 0.62;
      const s = size * (1.05 - i * 0.2);
      ctx.strokeStyle = rgba(i % 2 ? cols.color : cols.color2, a * (0.55 + i * 0.2));
      ctx.lineWidth = Math.max(1.6, size * 0.17);
      ctx.beginPath();
      const c = P(back, 0);
      ctx.arc(c[0], c[1], s, angle - 1.08, angle + 1.08);
      ctx.stroke();
    }
  } else if (element === 'foudre') {
    // Éclair sec en travers de la marque + afterimage derrière.
    const step = Math.floor(t * 24);
    for (const [shift, style, wMul] of [
      [-0.45, rgba(cols.color, a * 0.4), 0.13],
      [0, rgba(INK, a * 0.85), 0.30],
      [0, rgba(cols.color2, a), 0.17],
    ]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = Math.max(1.2, size * wMul);
      ctx.beginPath();
      for (let i = 0; i <= 5; i++) {
        const along = -1.35 + (i / 5) * 2.9 + shift;
        const side = (i === 0 || i === 5) ? 0
          : (hash(step * 29 + seed * 7 + i * 13) - 0.5) * 1.35;
        const p = P(along, side);
        if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
      }
      ctx.stroke();
    }
  } else if (element === 'glace') {
    // Pointe droite facettée + deux facettes latérales symétriques.
    const spike = (along0, side0, along1, side1, along2, side2, style) => {
      ctx.fillStyle = style;
      ctx.strokeStyle = rgba(INK, a * 0.7);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      const a0 = P(along0, side0), a1 = P(along1, side1), a2 = P(along2, side2);
      ctx.moveTo(a0[0], a0[1]); ctx.lineTo(a1[0], a1[1]); ctx.lineTo(a2[0], a2[1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    spike(-0.7, -0.62, 1.65, 0, -0.7, 0.62, rgba(cols.color, a * 0.92));
    spike(-0.55, -0.5, 0.75, -1.05, -0.95, -0.15, rgba(cols.color2, a * 0.85));
    spike(-0.55, 0.5, 0.75, 1.05, -0.95, 0.15, rgba(cols.color2, a * 0.85));
    ctx.strokeStyle = rgba(CREAM, a * 0.9);
    ctx.lineWidth = Math.max(1.1, size * 0.09);
    const c0 = P(-0.55, 0), c1 = P(1.4, 0);
    line(ctx, c0[0], c0[1], c1[0], c1[1]);
  } else if (element === 'terre') {
    // Masse facettée ancrée + poussière elliptique au sol de la marque.
    ctx.fillStyle = rgba(cols.color2, a * 0.32);
    ctx.beginPath();
    const g = P(0, 0.95);
    ctx.ellipse(g[0], g[1], size * 1.45, size * 0.34, angle, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(mix(cols.color, INK, 0.28), a * 0.96);
    ctx.strokeStyle = rgba(INK, a * 0.8);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    const pts = [[-1.15, 0.75], [-0.75, -0.55], [0.05, -1.0], [0.85, -0.5],
      [1.25, 0.55], [0.45, 0.95], [-0.55, 0.95]];
    pts.forEach(([al, si], i) => {
      const p = P(al, si);
      if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color2, a * 0.85);
    ctx.lineWidth = 1.5;
    const f0 = P(-0.6, -0.3), f1 = P(0.35, 0.35), f2 = P(0.05, -0.95);
    line(ctx, f0[0], f0[1], f1[0], f1[1]);
    line(ctx, f2[0], f2[1], f1[0], f1[1]);
  } else {
    // Feu : trois éclats diagonaux qui éclatent vers l'avant, braises.
    for (let i = -1; i <= 1; i++) {
      const flick = 0.85 + 0.3 * Math.sin(t * 23 + i * 2.2 + seed);
      ctx.fillStyle = rgba(i === 0 ? cols.color : cols.color2, a * 0.92);
      ctx.strokeStyle = rgba(INK, a * 0.55);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      const b0 = P(-0.75, i * 0.5), tip = P(1.55 * flick, i * 0.95),
        b1 = P(-0.35, i * 0.18), notch = P(0.25, i * 0.62);
      ctx.moveTo(b0[0], b0[1]);
      ctx.lineTo(tip[0], tip[1]);
      ctx.lineTo(notch[0], notch[1]);
      ctx.lineTo(b1[0], b1[1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = rgba(cols.color2, a * 0.9);
    for (let i = 0; i < 3; i++) {
      const p = P(-1.15 - hash(seed + i * 7) * 0.5, (hash(seed + i * 11) - 0.5) * 1.1);
      ctx.beginPath();
      ctx.arc(p[0], p[1], Math.max(1.1, size * 0.11), 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

// Vecteurs d'aspiration / d'expulsion (nova) : la direction du
// déplacement imposé se lit sur la forme, par grammaire.
function suctionVectors(ctx, element, cx, cy, r, cols, alpha, t, inward = true) {
  const a = clamp(alpha, 0, 1);
  if (a <= 0.02 || r <= 0) return;
  const n = 6;
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * TAU + t * (inward ? -0.9 : 0.9);
    const r0 = inward ? r : r * 0.45;
    const r1 = inward ? r * 0.45 : r;
    const p0 = [cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0 * 0.86];
    const p1 = [cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1 * 0.86];
    const mid = [(p0[0] + p1[0]) / 2 - Math.sin(ang) * r * 0.16,
      (p0[1] + p1[1]) / 2 + Math.cos(ang) * r * 0.16];
    grammarPath(ctx, element, [p0, mid, p1], cols, a * 0.85,
      clamp(r * 0.055, 2.2, 6), t, i * 3 + 1);
  }
}

// Burst d'impact / climax par grammaire, rayon r = rayon moteur
// quand il existe : les pointes touchent le bord, rien ne dépasse
// durablement (alpha bref piloté par l'appelant).
function grammarBurst(ctx, element, cx, cy, r, cols, alpha, t, seed = 0, dirAngle = null) {
  const a = clamp(alpha, 0, 1);
  if (a <= 0.02 || r <= 0) return;
  const n = element === 'air' ? 8 : 7;
  for (let i = 0; i < n; i++) {
    const ang = dirAngle === null
      ? (i / n) * TAU + hash(seed + i * 7) * 0.35
      : dirAngle + (i / (n - 1) - 0.5) * 2.1;
    const len = r * (0.72 + hash(seed + i * 13) * 0.28);
    grammarMark(ctx, element,
      cx + Math.cos(ang) * len * 0.52, cy + Math.sin(ang) * len * 0.52,
      ang, clamp(len * 0.30, 6, 30), cols, a * 0.9, t, seed + i * 5);
  }
  // Aucun anneau fermé : un cercle complet se lit comme un bouclier.
  // Seules les marques de grammaire pointent vers le bord moteur.
}

// Bord exact d'une boîte moteur (zone/objet/surface) : contour encre
// sur la frontière, filet élémentaire juste dedans. Le bord dessiné
// est le bord dangereux, la progression intérieure dit le temps restant.
function exactBorder(ctx, x, y, w, h, cols, alpha, lifeK = null) {
  // (x, y) = centre de la boîte moteur. Le bord dessiné est le bord
  // dangereux : quatre coins en L sur la frontière exacte + barre de
  // vie sur le bord bas. Aucun rectangle complet décalé (contour
  // fantôme) : la forme de l'objet remplit la boîte, les coins la
  // bornent.
  const a = clamp(alpha, 0, 1);
  if (a <= 0.02 || w <= 0 || h <= 0) return;
  const x0 = x - w / 2, x1 = x + w / 2, y0 = y - h / 2, y1 = y + h / 2;
  const c = clamp(Math.min(w, h) * 0.22, 7, 18);
  ctx.save();
  ctx.strokeStyle = rgba(INK, a * 0.85);
  ctx.lineWidth = 2.6;
  for (const [cx, cy, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1],
      [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * c, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + sy * c);
    ctx.stroke();
  }
  if (lifeK !== null) {
    ctx.fillStyle = rgba(cols.color2, a * 0.95);
    ctx.fillRect(x0, y1 - 4, w * clamp(lifeK, 0, 1), 4);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Refonte ChatGPT — table canonique des 90 actions (6 éléments x 15 slots).
// Le slot vient du moteur (f.attack.key / dirKey / comboStep / variant),
// jamais du seul nom d'anim : si elements.js renomme une attaque, la pose
// et l'effet restent ceux de l'action. Repli par nom d'anim (anciens noms
// et synonymes de la refonte) quand le moteur ne fournit pas le slot
// (captures, tests). Chaque action : id lisible, membre meneur, direction
// d'archétype, pose procédurale, archétype d'effet, forme attendue.
// Identités : Feu boxe + explosions, Eau rubans S en traction, Terre
// masses facettées ancrées, Air acrobatie aux pieds + chevrons, Foudre
// lignes brisées + afterimages, Glace cristaux droits.
// ---------------------------------------------------------------------------
const ACTION_SLOTS = ['jab', 'forward', 'up', 'down', 'air', 'airBack',
  'airUp', 'airDown', 'specialNeutral', 'specialCharged', 'specialForward',
  'specialUp', 'specialDown', 'ult', 'grab'];
// [id, lead, dir, pose, archetype, forme]
const ACTION_DEFS = {
  feu: {
    jab: ['jab-cross-crochet', 'armF', 'forward', 'jab', 'arc-melee', 'boxe : jab droit, cross vrillé, crochet final + petite explosion au poing'],
    forward: ['crochet-plongeant', 'armF', 'forward', 'crochetplongeant', 'arc-melee', 'crochet descendant en diagonale, torse plongé, explosion au contact'],
    up: ['uppercut', 'armF', 'up', 'up', 'arc-melee', 'uppercut vertical, éclats diagonaux au-dessus de la tête'],
    down: ['balayage-pivot', 'legF', 'down', 'down', 'zone-sol', 'balayage pivot ras du sol, traînée de braises mince'],
    air: ['genou', 'legF', 'forward', 'knee', 'arc-melee', 'genou avant projeté, explosion courte devant le genou'],
    airBack: ['talon-retro', 'legB', 'back', 'heelback', 'arc-melee', 'talon arrière, explosion derrière, propulsion avant'],
    airUp: ['double-coude', 'armF', 'up', 'doublecoude', 'arc-melee', 'deux coudes levés en V au-dessus, éclats vers le haut'],
    airDown: ['meteore', 'legF', 'down', 'meteor', 'dash-voyageur', 'plongeon météore, queue diagonale, explosion au sol'],
    specialNeutral: ['boule', 'armF', 'forward', 'boule', 'projectile', 'boule de feu née au poing de boxe, noyau = hitbox'],
    specialCharged: ['souffle-cone', 'armF', 'forward', 'souffle', 'nova-aspiration', 'souffle en cône, bord = portée, jamais sous le sol'],
    specialForward: ['belier-epaule', 'armF', 'forward', 'belier', 'dash-voyageur', 'bélier épaule en avant, afterimages de braises, explosion finale bornée'],
    specialUp: ['reacteur-bas', 'legF', 'up', 'reacteur', 'recuperation', 'réacteur sous les pieds, souffle vers le bas'],
    specialDown: ['contre-garde', 'armF', 'forward', 'contregarde', 'nova-aspiration', 'contre en garde de boxe, avant-bras croisés, explosion de riposte'],
    ult: ['phenix-comete', 'armF', 'forward', 'phenix', 'ultime', 'phénix comète horizontale, ailes de flamme, pas d orbe géante'],
    grab: ['saisie-coude-explosion', 'armF', 'forward', 'grab', 'grab', 'saisie au coude, petite explosion à la main'],
  },
  eau: {
    jab: ['paumes', 'armF', 'forward', 'paume', 'arc-melee', 'paumes alternées, rubans S courts aux mains'],
    forward: ['fouet-attire', 'armF', 'forward', 'fouet', 'estoc-ligne', 'fouet ruban S long, pointe recourbée qui attire'],
    up: ['boucle-s-souleve', 'armF', 'up', 'boucle', 'arc-melee', 'boucle S au-dessus de la tête qui soulève'],
    down: ['crochet-cheville', 'legF', 'down', 'crochetcheville', 'zone-sol', 'crochet de cheville bas, ruban au ras du sol qui tire'],
    air: ['ruban', 'armF', 'forward', 'ruban', 'arc-melee', 'ruban S horizontal devant, traction'],
    airBack: ['reflux-arriere', 'armB', 'back', 'reflux', 'arc-melee', 'reflux : ruban S déchargé derrière'],
    airUp: ['eventail-jets', 'armF', 'up', 'eventail', 'arc-melee', 'éventail de jets courbes vers le haut'],
    airDown: ['marteau-liquide', 'armF', 'down', 'marteau', 'dash-voyageur', 'marteau liquide qui tombe, éclaboussure latérale'],
    specialNeutral: ['lasso', 'armF', 'forward', 'lasso', 'estoc-ligne', 'lasso ruban S lancé, boucle qui accroche et tire'],
    specialCharged: ['noeud-capture', 'armF', 'forward', 'noeudcapture', 'nova-aspiration', 'nœud de ruban qui se resserre, capture'],
    specialForward: ['surf-vague-pieds', 'legF', 'forward', 'surf', 'dash-voyageur', 'surf : vague S sous les pieds'],
    specialUp: ['bulle-flottaison', 'armF', 'up', 'bulleflottaison', 'recuperation', 'bulle de flottaison sous les pieds, remontée'],
    specialDown: ['detournement-nappe-jambes', 'legF', 'down', 'detournement', 'zone-sol', 'nappe détournée au niveau des jambes, bord = emprise'],
    ult: ['raz-de-maree', 'armF', 'forward', 'razdemaree', 'ultime', 'raz-de-marée, crête S, bord avant = boîte voyageuse'],
    grab: ['saisie-ruban-pivot', 'armF', 'forward', 'grab', 'grab', 'saisie ruban S, pivot autour de la cible'],
  },
  terre: {
    jab: ['masse-avant-bras', 'armF', 'forward', 'masseavantbras', 'arc-melee', 'un seul coup lourd d avant-bras facetté, appuis ancrés'],
    forward: ['epaule-plaque', 'armF', 'forward', 'schiste', 'arc-melee', 'épaule plaque facettée devant, tête derrière'],
    up: ['bloc-oblique', 'armF', 'up', 'blocoblique', 'arc-melee', 'bloc oblique soulevé au-dessus, facettes droites'],
    down: ['talon-fissure', 'legF', 'down', 'faille', 'zone-sol', 'talon qui fissure le sol devant, blocs soulevés'],
    air: ['marteau-roc', 'armF', 'forward', 'marteauroc', 'arc-melee', 'marteau de roc : deux bras en masse facettée'],
    airBack: ['coude-rempart-dos', 'armB', 'back', 'coude', 'arc-melee', 'coude rempart dans le dos, plaque derrière'],
    airUp: ['dalle-dessus', 'armF', 'up', 'dalledessus', 'arc-melee', 'dalle portée au-dessus de la tête, bord = boîte'],
    airDown: ['enclume-cratere', 'armF', 'down', 'enclume', 'dash-voyageur', 'enclume compacte qui tombe, cratère à l impact'],
    specialNeutral: ['garde-plaque-avant', 'armF', 'forward', 'gardeplaque', 'nova-aspiration', 'garde plaque facettée devant, ancrage au sol'],
    specialCharged: ['poing-faille-blocs', 'armF', 'down', 'poingfaille', 'zone-sol', 'poing dans la faille, blocs successifs au sol'],
    specialForward: ['rouleau-boule', 'armF', 'forward', 'rouleau', 'dash-voyageur', 'rouleau boule facettée, poussière d historique'],
    specialUp: ['catapulte-plaque', 'legF', 'up', 'catapulte', 'recuperation', 'catapulte : plaque sous les pieds qui projette'],
    specialDown: ['mur', 'armF', 'forward', 'mur', 'zone-sol', 'mur de plaques facettées dressé devant, bord = boîte'],
    ult: ['rupture-plaques', 'armF', 'down', 'rupture', 'ultime', 'rupture : plaques soulevées en séquence au sol'],
    grab: ['saisie-souleve-plaque-sol', 'armF', 'forward', 'grab', 'grab', 'saisie basse qui soulève, plaque de sol sous la cible'],
  },
  air: {
    jab: ['pas-chasses-pieds', 'legF', 'forward', 'paschasses', 'arc-melee', 'pas chassés : coups de pied bas alternés, bras en contrepoids'],
    forward: ['fouette-glisse-pied', 'legF', 'forward', 'fouetteglisse', 'estoc-ligne', 'fouetté glissé du pied, chevrons horizontaux bas'],
    up: ['flip-kick-inverse', 'legF', 'up', 'flipkick', 'arc-melee', 'flip-kick inversé, pied au-dessus de la tête, chevrons'],
    down: ['feinte-rasante-glisse', 'legF', 'down', 'feinterasante', 'zone-sol', 'feinte rasante en glisse, jambe tendue au sol'],
    air: ['vol-plane-horizontal', 'legF', 'forward', 'volplane', 'arc-melee', 'vol plané horizontal, jambes en ciseaux, chevrons'],
    airBack: ['ciseaux-jambes', 'legB', 'back', 'ciseaux', 'arc-melee', 'ciseaux de jambes derrière, chevrons arrière'],
    airUp: ['rotor-jambes-haut', 'legF', 'up', 'rotorjambes', 'arc-melee', 'rotor de jambes au-dessus, chevrons circulaires'],
    airDown: ['poche-vide-pression', 'legF', 'down', 'pochevide', 'dash-voyageur', 'poche vide : pression convergente vers le bas'],
    specialNeutral: ['pas-fantome-silhouette-arriere', 'legF', 'forward', 'pasfantome', 'dash-voyageur', 'pas fantôme : silhouette laissée derrière, chevrons'],
    specialCharged: ['vortex', 'armF', 'forward', 'vortex', 'nova-aspiration', 'vortex de chevrons aspirant, bord = zone'],
    specialForward: ['courant-porteur', 'armF', 'forward', 'courantporteur', 'dash-voyageur', 'courant porteur horizontal, flux de chevrons'],
    specialUp: ['sphere-rebond-pieds', 'legF', 'up', 'sphererebondissante', 'recuperation', 'sphère rebond sous les pieds'],
    specialDown: ['decrochage-glisse-diagonale', 'legF', 'down', 'decrochage', 'dash-voyageur', 'décrochage en glisse diagonale, chevrons obliques'],
    ult: ['ouragan-cyclone', 'armF', 'forward', 'ouragan', 'ultime', 'ouragan cyclone mobile, colonne de chevrons, bord = zone'],
    grab: ['saisie-contourne', 'armF', 'forward', 'grab', 'grab', 'saisie en contournant, pas de côté, chevrons'],
  },
  foudre: {
    jab: ['piqure-doigts-marque', 'armF', 'forward', 'piqurestatique', 'estoc-ligne', 'une piqûre des doigts, ligne brisée courte, marque immédiate'],
    forward: ['genou-ligne', 'legF', 'forward', 'frappedarc', 'estoc-ligne', 'genou en ligne brisée devant, afterimage'],
    up: ['uppercut-flash-vertical-brise', 'armF', 'up', 'uppercutflash', 'arc-melee', 'uppercut flash vertical brisé au-dessus'],
    down: ['balayage-cheville-bas', 'legF', 'down', 'balayageconducteur', 'zone-sol', 'balayage de cheville bas, décharge au sol'],
    air: ['lance-bras-afterimages', 'armF', 'forward', 'lancedclair', 'estoc-ligne', 'lance du bras, afterimages en ligne brisée'],
    airBack: ['talon-afterimage', 'legB', 'back', 'talonafterimage', 'arc-melee', 'talon arrière, afterimage derrière'],
    airUp: ['fourche-branches-haut', 'armF', 'up', 'fourcheelectrique', 'arc-melee', 'fourche : branches brisées vers le haut'],
    airDown: ['plongeon-point', 'legF', 'down', 'plongeonelectrique', 'dash-voyageur', 'plongeon en point, ligne brisée derrière'],
    specialNeutral: ['verrouillage-decharge-doigts', 'armF', 'forward', 'verrouillage', 'estoc-ligne', 'verrouillage : décharge directe des doigts, pas de boule'],
    specialCharged: ['execution-arcs-marques', 'armF', 'forward', 'execution', 'nova-aspiration', 'exécution : arcs brisés vers les marques'],
    specialForward: ['double-impulsion', 'armF', 'forward', 'doubleimpulsion', 'dash-voyageur', 'double impulsion, deux traînées brisées, afterimages'],
    specialUp: ['arc-retour-teleport', 'armF', 'up', 'arcretour', 'recuperation', 'arc retour : téléport en ligne brisée'],
    specialDown: ['court-circuit-balise-ligne', 'armF', 'down', 'paratonnerre', 'zone-sol', 'balise plantée, ligne de court-circuit au sol'],
    ult: ['reseau-orage-lignes-balises', 'armF', 'forward', 'reseauorage', 'ultime', 'réseau d orage : lignes brisées entre balises'],
    grab: ['saisie-decharge', 'armF', 'forward', 'grab', 'grab', 'saisie décharge, ligne brisée main-cible'],
  },
  glace: {
    jab: ['pique-pointe', 'armF', 'forward', 'piquepointe', 'estoc-ligne', 'une pique courte prolongée par une pointe de cristal'],
    forward: ['lance-longue', 'armF', 'forward', 'pointecristal', 'estoc-ligne', 'lance longue de cristal droit, bord = portée'],
    up: ['eclats-eventail-sol', 'armF', 'up', 'eclatseventailsol', 'arc-melee', 'éclats en éventail dressés du sol vers le haut'],
    down: ['crochet-pied-trace', 'legF', 'down', 'balayagegivrant', 'zone-sol', 'crochet du pied bas, trace gelée droite'],
    air: ['eclat-epaule-cristal-brise', 'armF', 'forward', 'eclatepaule', 'arc-melee', 'éclat d épaule, cristal qui se brise au contact'],
    airBack: ['bouclier-plaque-arriere-fracture', 'armB', 'back', 'bouclierplaque', 'arc-melee', 'bouclier plaque derrière, fracture au contact'],
    airUp: ['couronne-icicles', 'armF', 'up', 'couronneicicles', 'arc-melee', 'couronne d icicles droits au-dessus'],
    airDown: ['stalactite-bas', 'legF', 'down', 'chutestalactite', 'dash-voyageur', 'stalactite pointe vers le bas sous les pieds'],
    specialNeutral: ['aiguille-projectile-fin', 'armF', 'forward', 'eclatgrele', 'projectile', 'aiguille projectile fine et droite, noyau = hitbox'],
    specialCharged: ['prison-cage', 'armF', 'forward', 'prisoncristalline', 'projectile', 'prison cage de cristaux droits'],
    specialForward: ['patin-bande-pieds', 'legF', 'forward', 'patinbanquise', 'dash-voyageur', 'patin : bande de glace sous les pieds'],
    specialUp: ['rebond-disque-talon', 'legF', 'up', 'rebondcristal', 'recuperation', 'rebond sur disque de cristal au talon'],
    specialDown: ['plaque-gelee-rectangle-exact', 'armF', 'down', 'plaquegelee', 'zone-sol', 'plaque gelée rectangle exact au sol'],
    ult: ['glacier-vague-sol-cristaux', 'armF', 'forward', 'glacier', 'ultime', 'glacier : vague au sol, cristaux droits surgissants'],
    grab: ['saisie-menotte', 'armF', 'forward', 'grab', 'grab', 'saisie menotte de cristal au poignet'],
  },
};
// Anciens noms d'anim -> slot (repli sans f.attack), par élément.
const ANIM_SLOT = {
  feu: { jab: 'jab', jab2: 'jab', jabfinal: 'jab', punch: 'forward', up: 'up', down: 'down', knee: 'air', heelback: 'airBack', crescent: 'airUp', meteor: 'airDown', souffle: 'specialCharged', belier: 'specialForward', reacteur: 'specialUp', meche: 'specialDown', phenix: 'ult' },
  eau: { paume: 'jab', paume2: 'jab', paumefinal: 'jab', fouet: 'forward', boucle: 'up', contrecourant: 'down', lame: 'air', reflux: 'airBack', eventail: 'airUp', marteau: 'airDown', goutte: 'specialNeutral', trombe: 'specialCharged', surf: 'specialForward', lasso: 'specialNeutral', marelle: 'specialDown', razdemaree: 'ult' },
  terre: { granit: 'jab', granit2: 'jab', granitfinal: 'jab', schiste: 'forward', eclats: 'up', faille: 'down', marteauroc: 'air', coude: 'airBack', gravats: 'airUp', meteorite: 'airDown', rocher: 'specialNeutral', fortification: 'specialCharged', rouleau: 'specialForward', catapulte: 'specialUp', piegefaille: 'specialDown', rupture: 'ult' },
  air: { paumepression: 'jab', paumepression2: 'jab', paumepressionfinal: 'jab', rafaleconcentree: 'forward', spiraleascendante: 'up', talondepressurise: 'down', lamedevent: 'air', ventcontraire: 'airBack', rotoraerien: 'airUp', plongeonvide: 'airDown', bullepression: 'specialNeutral', cycloneaspirant: 'specialCharged', courantporteur: 'specialForward', sphererebondissante: 'specialUp', deviationcirculaire: 'specialDown', ouragan: 'ult' },
  foudre: { piqurestatique: 'jab', piqurestatique2: 'jab', piqurestatiquefinal: 'jab', frappedarc: 'forward', crochettesla: 'up', balayageconducteur: 'down', lancedclair: 'air', retourdarc: 'airBack', fourcheelectrique: 'airUp', plongeonelectrique: 'airDown', etincelletraqueuse: 'specialNeutral', surcharge: 'specialCharged', doubleimpulsion: 'specialForward', arcretour: 'specialUp', paratonnerre: 'specialDown', reseauorage: 'ult' },
  glace: { gantsdegivre: 'jab', gantsdegivre2: 'jab', gantsdegivrefinal: 'jab', pointecristal: 'forward', arcstalactites: 'up', balayagegivrant: 'down', eclatfrontal: 'air', capedegivre: 'airBack', couronneicicles: 'airUp', chutestalactite: 'airDown', eclatgrele: 'specialNeutral', prisoncristalline: 'specialCharged', patinbanquise: 'specialForward', rebondcristal: 'specialUp', plaquegelee: 'specialDown', glacier: 'ult' },
};
function actionOf(element, slot) {
  const d = ACTION_DEFS[element] && ACTION_DEFS[element][slot];
  if (!d) return null;
  return { id: d[0], lead: d[1], dir: d[2], pose: d[3], archetype: d[4], form: d[5], slot };
}
// Slot moteur d'abord, nom d'anim en repli. Retourne aussi le pas de combo.
function slotOf(f, state, kind, chargeState) {
  const at = f && f.attack;
  let slot = null;
  if (state === 'grab') slot = 'grab';
  else if (state === 'ult') slot = 'ult';
  else if (at) {
    const key = at.key || at.dirKey;
    if (key === 'jab') slot = 'jab';
    else if (['forward', 'up', 'down', 'air', 'airBack', 'airUp', 'airDown'].includes(key)) {
      slot = at.kind === 'special'
        ? 'special' + key[0].toUpperCase() + key.slice(1) : key;
    } else if (key === 'neutral') {
      slot = (at.variant || chargeState === 'variant')
        ? 'specialCharged' : 'specialNeutral';
    } else if (key === 'grab') slot = 'grab';
    else if (key === 'ult') slot = 'ult';
  }
  if (!slot && kind) {
    const el = f && f.element;
    slot = (ANIM_SLOT[el] && ANIM_SLOT[el][kind]) || null;
    if (!slot) {
      // Synonymes refonte : le nom de pose canonique désigne son slot.
      for (const sl of ACTION_SLOTS) {
        const a = actionOf(el, sl);
        if (a && (a.pose === kind || a.id.replace(/-/g, '') === kind)) { slot = sl; break; }
      }
    }
    if (!slot && state === 'special') slot = 'specialNeutral';
    if (!slot && state === 'attack') slot = 'jab';
  }
  return slot;
}

// Couverture explicite des 90 actions de la refonte (84 attaques +
// 6 grabs) : archétype + forme attendue, générée depuis ACTION_DEFS.
// Vérifiée contre
// src/elements.js par tools/gen-couverture-attaques.mjs, qui génère
// docs/COUVERTURE_ATTAQUES.md et échoue si une entrée manque ou double.
export const ATTACK_VISUALS = Object.freeze(Object.fromEntries(
  Object.entries(ACTION_DEFS).map(([element, slots]) => [element,
    Object.freeze(Object.fromEntries(ACTION_SLOTS.map((slot) => {
      const a = actionOf(element, slot);
      return [slot, Object.freeze({ archetype: a.archetype, form: a.form })];
    })))])));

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
    const prev = this.quality;
    this.quality = clamp(num(scale, 1), 0.3, 1);
    if (this.quality >= 1) this._qualityCarry = 0;
    // Élagage à la baisse : le stock vivant est ramené au plafond de
    // qualité (max × scale), plus anciennes / plus éteintes d'abord,
    // rendues au pool. Sans ça, 700 particules survivaient à la chute
    // de qualité qui devait justement soulager la frame.
    if (this.quality < prev) {
      const cap = Math.floor(this.max * this.quality);
      if (this.list.length > cap) {
        this.list.sort((a, b) => (a.life / a.maxLife) - (b.life / b.maxLife));
        while (this.list.length > cap) this._free.push(this.list.shift());
      }
    }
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
    // Impact frames : burst de grammaire orienté par l'éjection,
    // rayons d'encre, étoile de contact. 2-3 frames, aucun fondu long.
    for (const im of this.impacts) {
      const cols = ELEMENT_COLORS[im.element];
      const k = clamp(im.life / im.maxLife, 0, 1); // 1 -> 0
      grammarBurst(ctx, im.element, im.x, im.y, im.r * 1.55, cols,
        0.85 * k, im.seed, Math.floor(im.seed), im.angle);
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
      // Étincelle centrée sur le contact : étoile élément, cœur crème,
      // diamètre selon les dégâts.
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
  parallax: Object.freeze({
    bg: 0.1, far: 0.1, mid: 0.25, game: 1,
    clouds: 0.1, birds: 0.14, mist: 0.32, water: 0.32, motes: 0.32,
    stars: 0.05, ring: 0.14, shards: 0.26,
  }),
  decorAlpha: 0.58,
  horizonFrac: 0.62,
  ambientMax: 32,        // poussière de papier à qualité 1 (DECOR_VFX.arena.motes)
  starsMax: 80,
  shardsMax: 10,
  dominantAlphaMax: 0.15,
  gradientMax: 14,       // dégradés créés par drawArena (plateformes incluses)
});

export function ambientCountForQuality(quality) {
  return decorCountForQuality(ARENA_VISUAL.ambientMax, quality);
}

// ---------------------------------------------------------------------------
// VFX décoratifs vivants (étape 4/4) — hors attaques, impacts et
// apparitions : ambiance papier/encre de l'arène, du menu et des
// cartes de sélection. Règles dures, assertées dans tests/smoke.mjs :
// - dessinés AVANT plateformes et combattants (jamais par-dessus le
//   gameplay, aucune hitbox masquée, aucune forme qui se lise comme
//   une zone dangereuse : ni cercle, ni anneau, ni glyphe élémentaire
//   dans l'arène, ni trait long droit qui se lise plateforme) ;
// - alpha plafonné à 0,18 sur papier (contraste décor/papier ~1,4:1
//   contre ~13:1 pour l'encre pleine des combattants) ;
// - dérive lente (<= 18 px/s), déterministe (hash, zéro Math.random,
//   zéro allocation par frame : boucles et chemins groupés) ;
// - nombre d'éléments proportionnel à la qualité adaptative
//   (perf.particleScale : 1 / 0,6 / 0,3), budgets d'ops canvas bornés
//   par écran (opsMax ci-dessous, mesurés par les tests) ;
// - mouvement réduit (opts.reducedMotion) : temps décoratif figé à 0,
//   l'image devient strictement statique, gameplay inchangé.
// ---------------------------------------------------------------------------
export const DECOR_VFX = Object.freeze({
  alphaMax: 0.18,
  speedMax: 18, // px/s, dérive décorative maximale
  arena: Object.freeze({
    motes: 32, birds: 5, clouds: 4, mist: 3, water: 18, opsMax: 160,
  }),
  menu: Object.freeze({ motes: 20, birds: 3, clouds: 1, mist: 1, opsMax: 70 }),
  preview: Object.freeze({ motes: 8, birds: 2, opsMax: 36 }),
});

// Nombre d'éléments décoratifs à qualité donnée : proportionnel,
// jamais zéro tant que max > 0 (le décor s'éclaircit, ne disparaît pas).
export function decorCountForQuality(max, quality) {
  const m = Math.max(0, Math.floor(num(max, 0)));
  if (m === 0) return 0;
  const q = clamp(num(quality, 1), 0.3, 1);
  return Math.max(1, Math.round(m * q));
}

// Temps décoratif effectif : figé à 0 en mouvement réduit.
function decorTime(time, reducedMotion) {
  return reducedMotion ? 0 : num(time, 0);
}
// Position bouclée dans [min, min+span) : dérive continue sans saut.
function wrapRange(v, min, span) {
  const r = (v - min) % span;
  return min + (r < 0 ? r + span : r);
}

// Poussière de papier : micro-éclats d'encre diluée (1,6 à 5 px),
// dérive lente, trois teintes groupées (encre pâle, encre, teinte
// optionnelle). fillRect seul : 1 op par éclat.
function drawPaperMotes(ctx, count, t, x0, x1, y0, y1, seed, tint) {
  if (count <= 0) return;
  const spanX = Math.max(1, x1 - x0), spanY = Math.max(1, y1 - y0);
  const styles = ['rgba(90,75,55,0.13)', 'rgba(19,18,16,0.16)',
    tint ? rgba(tint, 0.15) : 'rgba(138,127,106,0.15)'];
  for (let pass = 0; pass < 3; pass++) {
    ctx.fillStyle = styles[pass];
    for (let i = pass; i < count; i += 3) {
      const driftX = t * (3 + hash(seed + i * 13) * 5);   // 3..8 px/s
      const driftY = -t * (1.5 + hash(seed + i * 17) * 3); // monte doucement
      const x = wrapRange(x0 + hash(seed + i * 3 + 1) * spanX + driftX, x0, spanX);
      const y = wrapRange(y0 + hash(seed + i * 3 + 2) * spanY + driftY
        + Math.sin(t * 0.35 + i * 1.7) * 3, y0, spanY);
      const w = 1.8 + hash(seed + i * 7) * 3.8;
      ctx.fillRect(x, y, w, w > 3.4 ? 1.4 : 1.9);
    }
  }
}

// Oiseaux d'encre lointains : double arc fin, battement lent, traversée
// horizontale bouclée. 5 ops par oiseau, alpha <= alphaMax.
function drawInkBirds(ctx, count, t, centerX, baseY, span, scale, seed) {
  if (count <= 0) return;
  ctx.strokeStyle = 'rgba(19,18,16,0.18)';
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const speed = 7 + hash(seed + i * 11) * 6; // 7..13 px/s
    const x = wrapRange(centerX - span / 2
      + hash(seed + i * 5 + 1) * span + t * speed, centerX - span / 2, span);
    const y = baseY + (hash(seed + i * 5 + 2) - 0.5) * 130 * scale
      + Math.sin(t * 0.5 + i * 2.1) * 5 * scale;
    const s = (9 + hash(seed + i * 7) * 7) * scale; // demi-envergure
    const flap = (0.35 + 0.3 * Math.sin(t * 2.2 + i * 1.9)) * s;
    ctx.beginPath();
    ctx.moveTo(x - s, y);
    ctx.quadraticCurveTo(x - s * 0.45, y - flap, x, y);
    ctx.quadraticCurveTo(x + s * 0.45, y - flap, x + s, y);
    ctx.stroke();
  }
}

// Bandes de nuage en lavis : trois traits de pinceau ondulés et
// décalés par bande (jamais une lentille fermée qui se lirait objet),
// dérive horizontale lente. 8 ops par bande, un seul chemin.
function drawCloudBands(ctx, count, t, centerX, baseY, span, scale, seed) {
  if (count <= 0) return;
  ctx.strokeStyle = 'rgba(120,105,82,0.045)';
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const w = (300 + hash(seed + i * 9) * 380) * scale;
    const x = wrapRange(centerX - span / 2
      + hash(seed + i * 9 + 2) * span + t * (2.5 + i), centerX - span / 2, span);
    const y = baseY + i * 74 * scale + Math.sin(t * 0.11 + i * 2.4) * 4 * scale;
    ctx.lineWidth = (5 + hash(seed + i * 9 + 1) * 4) * scale;
    ctx.beginPath();
    for (let s = 0; s < 3; s++) {
      const len = w * (0.78 - s * 0.18);
      const x0 = x - len / 2 + (hash(seed + i * 13 + s * 7) - 0.5) * 150 * scale;
      const y0 = y + s * 11 * scale;
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(x0 + len * 0.5,
        y0 - (12 + hash(seed + i * 17 + s) * 12) * scale, x0 + len, y0 + 4 * scale);
    }
    ctx.stroke();
  }
}

// Brume d'horizon vivante : segments ondulés interrompus (jamais un
// trait droit continu qui se lirait plateforme), phase lente.
// 10 ops par bande (4 segments groupés en un chemin).
function drawMistBands(ctx, count, t, centerX, baseY, span, scale, seed) {
  if (count <= 0) return;
  ctx.lineCap = 'round';
  for (let b = 0; b < count; b++) {
    const y = baseY + b * 34 * scale;
    ctx.strokeStyle = `rgba(250,245,234,${0.10 - b * 0.02})`;
    ctx.lineWidth = (7 - b * 1.6) * scale;
    ctx.beginPath();
    for (let s = 0; s < 4; s++) {
      const segW = span / 4;
      const x0 = centerX - span / 2 + s * segW
        + Math.sin(t * 0.07 + b * 1.8 + s * 2.6) * 26 * scale;
      const x1 = x0 + segW * (0.52 + hash(seed + b * 7 + s) * 0.2);
      ctx.moveTo(x0, y + Math.sin(t * 0.13 + s * 1.7 + b) * 2.5 * scale);
      ctx.quadraticCurveTo((x0 + x1) / 2,
        y - 5 * scale + Math.sin(t * 0.1 + s) * 2 * scale, x1, y);
    }
    ctx.stroke();
  }
}

// Reflets d'eau sous l'horizon : courts traits d'encre diluée
// interrompus, dérive latérale bouclée. Un seul chemin groupé :
// 2 ops par trait + 2.
function drawWaterLines(ctx, count, t, centerX, baseY, span, scale, seed) {
  if (count <= 0) return;
  ctx.strokeStyle = 'rgba(18,61,120,0.09)';
  ctx.lineWidth = Math.max(1, 2 * scale);
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const row = hash(seed + i * 3 + 1);
    const y = baseY + row * 190 * scale;
    const len = (20 + hash(seed + i * 3 + 2) * 34) * scale;
    const x = wrapRange(centerX - span / 2
      + hash(seed + i * 3) * span + t * (4 + row * 5), centerX - span / 2, span);
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y);
  }
  ctx.stroke();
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
  // Décor vivant (DECOR_VFX) : temps figé en mouvement réduit, nombre
  // d'éléments proportionnel à la qualité, échelle compensée au dézoom
  // pour rester visible sans grossir au zoom proche. Tout est dessiné
  // avant les plateformes, donc derrière le gameplay.
  const tDecor = decorTime(time, opts.reducedMotion);
  const decorScale = clamp(0.92 / camScale, 1, 2.2);
  const decorSpan = Math.max(2050, 1650 / camScale);
  const par = ARENA_VISUAL.parallax;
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
  const decorImg = DECOR_ARENA_DATA ? decorImage(DECOR_ARENA_DATA) : null;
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

  // Ciel vivant (parallaxes 0,1 / 0,14) : bandes de nuage en lavis et
  // oiseaux d'encre lointains, au-dessus de la plateforme haute
  // (base à horizon-330), derrière les crêtes intermédiaires.
  drawCloudBands(ctx, decorCountForQuality(DECOR_VFX.arena.clouds, quality),
    tDecor, camX * (1 - par.clouds), horizonY - 430 * decorScale,
    decorSpan, decorScale, 1201);
  drawInkBirds(ctx, decorCountForQuality(DECOR_VFX.arena.birds, quality),
    tDecor, camX * (1 - par.birds), horizonY - 330 * decorScale,
    decorSpan, decorScale, 1307);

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

  // Eau et air vivants (parallaxe 0,32) : brume ondulée interrompue,
  // reflets courts sous l'horizon, poussière de papier en dérive.
  // Teinte poussière = lumière dominante diluée (information déjà
  // portée par le filet des plateformes, ici alpha 0,13 seulement).
  const nearX = camX * (1 - par.motes);
  drawMistBands(ctx, decorCountForQuality(DECOR_VFX.arena.mist, quality),
    tDecor, nearX, horizonY + 76 * decorScale, decorSpan, decorScale, 1409);
  drawWaterLines(ctx, decorCountForQuality(DECOR_VFX.arena.water, quality),
    tDecor, camX * (1 - par.water), horizonY + 104 * decorScale,
    decorSpan, decorScale, 1511);
  drawPaperMotes(ctx, ambientCountForQuality(quality), tDecor,
    nearX - decorSpan / 2, nearX + decorSpan / 2,
    camY * (1 - par.motes) - 460 * decorScale,
    camY * (1 - par.motes) + 360 * decorScale,
    1607, light && light.element ? light.color : null);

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
  ctx.fillStyle = PLATFORM;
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
  // Liseré clair épais : bord supérieur = surface moteur exacte,
  // pieds noirs lisibles sur l'anthracite même au dézoom.
  ctx.fillStyle = PLATFORM_RIM;
  ctx.fillRect(x, y, w, 4.5);
  if (light && light.element) {
    ctx.fillStyle = rgba(light.color, clamp(light.intensity * 2.2, 0, 0.4));
    ctx.fillRect(x, y + 4.5, w, 2);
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
  ctx.fillStyle = PLATFORM;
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
  // Liseré clair plat : bord supérieur = surface moteur exacte,
  // semelles noires détachées de la masse anthracite.
  ctx.fillStyle = PLATFORM_RIM;
  ctx.fillRect(left, top, right - left, 5.5);
  if (light && light.element) {
    ctx.fillStyle = rgba(light.color, clamp(light.intensity * 2.2, 0, 0.4));
    ctx.fillRect(left, top + 5.5, right - left, 2.2);
  }
  // Marques d'encre aux extrémités : le bord se lit sans halo.
  ctx.fillStyle = PLATFORM;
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
  const kindLc = kind.toLowerCase();
  const slot = slotOf(f, state, kindLc, chargeState);
  const action = slot ? actionOf(f.element, slot) : null;
  const chainLength = f.attack && typeof f.attack.chainLength === 'number'
    ? Math.max(1, f.attack.chainLength) : 3;
  const combo = f.attack && typeof f.attack.comboStep === 'number'
    ? f.attack.comboStep
    : kindLc.endsWith('2') ? 1 : kindLc.includes('final') ? chainLength - 1 : 0;
  // Élément + durées réelles de phase : le MotionProfile (vague 3) pilote
  // anticipation/lags en frames à l'intérieur du startup existant, sans
  // jamais déplacer la frame de contact (bornes moteur inchangées).
  const total = timing && timing.total > 0 ? timing.total
    : state === 'ult' ? 0.9 : state === 'special' ? 0.45 : 0.3;
  return {
    kind: kindLc, slot, action, poseKind: action ? action.pose : kindLc,
    combo, chainLength, progress, phase, charge, chargeState,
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

function archetypeOf(kind, action = null) {
  if (action) {
    if (action.dir === 'back') return { dir: [-1, 0], name: 'back' };
    if (action.dir === 'up') return { dir: [0, -1], name: 'up' };
    if (action.dir === 'down') return { dir: [0.35, 1], name: 'down' };
    return { dir: [1, 0], name: 'forward' };
  }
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
  const kind = anim.poseKind || anim.kind || '';
  const arch = archetypeOf(kind, anim.action);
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
  if (anim.action && anim.action.lead) {
    leadKey = anim.action.lead;
    // Combo neutre pas 2 : le membre opposé mène (cross, pas chassé).
    if (anim.slot === 'jab' && anim.combo === 1) {
      leadKey = leadKey === 'armF' ? 'armB' : leadKey === 'legF' ? 'legB' : leadKey;
    }
    trailKey = leadKey.startsWith('leg') ? 'armF'
      : leadKey === 'armB' ? 'armF' : 'armB';
  }
  else if (ARCH_LEAD_LEG.has(kind)) { leadKey = kind === 'heelback' ? 'legB' : 'legF'; trailKey = 'armF'; }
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
    // Racine amortie : l'offset d'identité déplace coude et main,
    // l'épaule reste attachée au torse (sinon bras arrière détaché
    // en garde, lu comme un moignon gris derrière le dos).
    add(pose[key][0], [off[0] * 0.35, off[1] * 0.35], lag, 0.5);
    pose[key][1][0] += off[0] * 0.6 * scale;
    pose[key][1][1] += off[1] * 0.6 * scale;
    add(pose[key][2], off, lag + prof.lagDistal * 0.4, 1.4);
  };
  // En course, la signature bras est amortie (opts.armScale) : les
  // offsets d'identité ne doivent ni casser l'opposition stricte ni
  // ramener une main dans le torse.
  const armScale = opts.armScale ?? 1;
  limb('armF', [sig.armF[0] * armScale, sig.armF[1] * armScale], prof.limbLag.arm);
  limb('armB', [sig.armB[0] * armScale, sig.armB[1] * armScale], prof.limbLag.arm + 1);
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
  // Récupération : le smear meurt dans les 18 % de la recovery, alpha
  // plafonné 0,35 — jamais le grand croissant pâle lu comme un bouclier.
  return clamp(1 - (anim.progress - endFrac) / Math.max(0.01, (1 - endFrac) * 0.18), 0, 1) * 0.35;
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

// Poses de repos pleines par élément (étape 1/4, ordre Wez 2026-12-27 :
// « bras bâtons bien mieux, resting position par élément plus
// naturelle »). Avant : une seule garde générique + offsets de
// signature — les six repos se lisaient comme le même personnage
// penché différemment, bras repliés collés au torse. Après : chaque
// identité a sa posture anatomique complète (appuis, bassin, torse,
// tête, deux bras bâtons deux segments avant noir / arrière gris,
// aucun contour blanc — drawArm inchangé), segments 10-19 px, coudes
// pliés 60-140°, mains hors du torse, chevilles -3,5 semelle à plat
// sauf appuis sur pointe assumés (air, talon arrière feu/foudre).
// Micro-mouvement propre (micro) : respiration/rebond/transfert de
// poids bornés ~2,5 px max sur les mains, pieds plantés, aucun goofy.
// La pose sert aussi de base à la transition accroupi (continuité
// repos -> crouch sans pop) ; les blends d'état existants portent
// repos -> course (0,12 s) et repos -> attaque (0,03 s startup).
const REST_POSES = {
  // Feu, boxeur rushdown : garde haute (poings hauteur menton, coudes
  // bas), torse penché, appui avant planté, talon arrière levé prêt à
  // bondir, rebond léger sur les appuis.
  feu: {
    hip: [1, -45], chest: [6, -70], head: [10, -83], lean: 0.07, squashX: 1.0,
    armF: [[8, -68], [18, -54], [24, -67]],
    armB: [[4, -69], [-4, -53], [9, -62]],
    legF: [[2, -45], [13, -25], [13, -3.5]],
    legB: [[0, -45], [-6, -27], [-14, -5]],
    toeF: [19, 0], heelF: [9.5, 0], toeB: [-8, 0], heelB: [-16, -6],
    micro: { bounce: 1.7, bounceRate: 5.4, sway: 0.5, swayRate: 2.7, guard: 1.5, guardRate: 5.4, lag: 0.2 },
  },
  // Eau, lutteur fluide : appuis écartés souples, bras courbes ouverts
  // (avant tendu bas devant, arrière relevé en retard), transfert de
  // poids lent, bras déphasés derrière le torse.
  eau: {
    hip: [-1, -45], chest: [2, -70], head: [5, -84], lean: 0.02, squashX: 1.01,
    armF: [[4, -68], [16, -56], [27, -62]],
    armB: [[1, -68], [-13, -55], [-20, -64]],
    legF: [[0, -45], [13, -24], [15, -3.5]],
    legB: [[-2, -45], [-9, -25], [-14, -3.5]],
    toeF: [20, 0], heelF: [10.5, 0], toeB: [-7, 0], heelB: [-16.5, 0],
    micro: { bounce: 0, bounceRate: 0, sway: 2.0, swayRate: 1.5, guard: 1.6, guardRate: 1.9, lag: 0.9 },
  },
  // Terre, colosse ancré bas : bassin bas, base très large, garde
  // basse lourde mains écartées, respiration lente à peine visible.
  terre: {
    hip: [0, -42], chest: [3, -66], head: [6, -80], lean: 0.03, squashX: 1.06,
    armF: [[5, -64], [17, -49], [27, -55]],
    armB: [[1, -64], [-12, -50], [-21, -57]],
    legF: [[2, -42], [17, -22], [20, -3.5]],
    legB: [[-2, -42], [-14, -22], [-20, -3.5]],
    toeF: [26, 0], heelF: [16.5, 0], toeB: [-14, 0], heelB: [-23.5, 0],
    micro: { bounce: 0, bounceRate: 0, sway: 0.4, swayRate: 0.8, guard: 0.5, guardRate: 1.2, lag: 0.3 },
  },
  // Air, acrobate léger : bassin haut, appuis sur pointes talons
  // levés, bras ouverts en ailes équilibrées, flottement lent.
  air: {
    hip: [0, -49], chest: [3, -73], head: [6, -87], lean: 0.04, squashX: 0.95,
    armF: [[5, -71], [17, -70], [28, -73]],
    armB: [[2, -71], [-13, -63], [-24, -70]],
    legF: [[1, -49], [9, -27], [10, -6]],
    legB: [[-1, -49], [-7, -28], [-10, -6]],
    toeF: [17, 0], heelF: [8, -7], toeB: [-3, 0], heelB: [-12, -7],
    micro: { bounce: 1.2, bounceRate: 1.7, sway: 1.1, swayRate: 1.3, guard: 1.3, guardRate: 2.1, lag: 0.5 },
  },
  // Foudre, duelliste de profil : torse tourné, bras avant en lame
  // horizontale précise main hauteur d'épaule, bras arrière en
  // contrepoids bas, jambe arrière longue talon levé, tension rapide
  // à faible amplitude.
  foudre: {
    hip: [2, -46], chest: [8, -70], head: [12, -84], lean: 0.09, squashX: 0.99,
    armF: [[10, -68], [21, -67], [32, -68]],
    armB: [[6, -69], [-6, -57], [-15, -65]],
    legF: [[3, -46], [14, -25], [16, -3.5]],
    legB: [[1, -46], [-9, -26], [-19, -4.5]],
    toeF: [22, 0], heelF: [12.5, 0], toeB: [-13, 0], heelB: [-21, -5],
    micro: { bounce: 0.5, bounceRate: 6.5, sway: 0.3, swayRate: 3.0, guard: 0.6, guardRate: 6.5, lag: 0 },
  },
  // Glace, trappeur rigide : posture droite symétrique, avant-bras
  // verticaux angles droits des deux côtés, appuis symétriques,
  // quasi-immobilité (micro-mouvement minimal).
  glace: {
    hip: [0, -47], chest: [2, -72], head: [4, -86], lean: -0.01, squashX: 0.99,
    armF: [[4, -70], [16, -57], [16, -73]],
    armB: [[1, -70], [-12, -57], [-12, -72]],
    legF: [[1, -47], [10, -25], [11, -3.5]],
    legB: [[-1, -47], [-9, -25], [-11, -3.5]],
    toeF: [17, 0], heelF: [7.5, 0], toeB: [-5, 0], heelB: [-14.5, 0],
    micro: { bounce: 0, bounceRate: 0, sway: 0.15, swayRate: 0.9, guard: 0.25, guardRate: 1.1, lag: 0 },
  },
};
const REST_DEFAULT = REST_POSES.glace;

// Pose de repos instanciée à l'instant time : copie profonde de la
// table + micro-mouvement (rebond vertical pieds plantés, transfert
// de poids latéral, garde des mains déphasée par lag). Pur.
function restPoseOf(element, time = 0, seed = 0) {
  const r = REST_POSES[element] || REST_DEFAULT;
  const m = r.micro;
  const cp = (p) => [p[0], p[1]];
  const cpLimb = (l) => l.map(cp);
  const pose = {
    hip: cp(r.hip), chest: cp(r.chest), head: cp(r.head),
    armF: cpLimb(r.armF), armB: cpLimb(r.armB),
    legF: cpLimb(r.legF), legB: cpLimb(r.legB),
    toeF: cp(r.toeF), heelF: cp(r.heelF), toeB: cp(r.toeB), heelB: cp(r.heelB),
    lean: r.lean, squashX: r.squashX, squashY: 1, bob: 0, roll: 0,
  };
  // Rebond/flottement : soulève bassin, torse, tête, épaules ; les
  // mains suivent à moitié, les pieds ne bougent pas (genoux vivants).
  const bounce = m.bounceRate > 0
    ? (0.5 - 0.5 * Math.cos(time * m.bounceRate + seed)) * m.bounce : 0;
  pose.hip[1] -= bounce * 0.8;
  pose.chest[1] -= bounce;
  pose.head[1] -= bounce;
  pose.armF[0][1] -= bounce; pose.armB[0][1] -= bounce;
  pose.armF[1][1] -= bounce * 0.7; pose.armB[1][1] -= bounce * 0.7;
  pose.armF[2][1] -= bounce * 0.5; pose.armB[2][1] -= bounce * 0.5;
  pose.legF[0][1] -= bounce * 0.8; pose.legB[0][1] -= bounce * 0.8;
  // Transfert de poids : le haut du corps dérive lentement, les bras
  // suivent avec le retard d'identité (eau surtout).
  const sway = Math.sin(time * m.swayRate + seed) * m.sway;
  const swayArm = Math.sin(time * m.swayRate + seed - m.lag) * m.sway;
  pose.hip[0] += sway * 0.4;
  pose.chest[0] += sway * 0.7;
  pose.head[0] += sway * 0.8;
  pose.legF[0][0] += sway * 0.4; pose.legB[0][0] += sway * 0.4;
  for (const key of ['armF', 'armB']) {
    pose[key][0][0] += sway * 0.7;
    pose[key][1][0] += swayArm * 0.85;
    pose[key][2][0] += swayArm;
  }
  // Garde vivante : mains en opposition douce, coudes à moitié.
  const guard = Math.sin(time * m.guardRate + seed * 2 - m.lag) * m.guard;
  pose.armF[2][1] += guard; pose.armF[1][1] += guard * 0.5;
  pose.armB[2][1] -= guard; pose.armB[1][1] -= guard * 0.5;
  return pose;
}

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
      // Bras strictement opposés aux jambes, coudes pliés façon
      // sprinteur (pose brute ; refinePoseV3 recalcule par angles
      // via counterSwingArms sur la phase de foulée intégrée).
      pose.armF = [[13, -66], [3 - 13 * s, -51], [17 - 21 * s, -57 - Math.max(0, -s) * 4]];
      pose.armB = [[7, -64], [-3 + 13 * s, -49], [11 + 21 * s, -55 - Math.max(0, s) * 4]];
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
      const kind = anim.poseKind || anim.kind;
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
        const fin = anim.combo >= (anim.chainLength ?? 3) - 1;
        const alt = anim.combo === 1 && !fin;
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
        // Mains jointes au-dessus de la tête : une seule boucle
        // fermée (≠ éventail de jets écartés en l'air).
        pose.armF = [[3, -70], [16 + loop * 6, -102], [6 + loop * 10, -134]];
        pose.armB = [[1, -70], [-8 + loopB * 6, -100], [2 + loopB * 10, -130]];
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
        // V très ouvert, mains loin l'une de l'autre : les jets
        // partent écartés (≠ boucle mains jointes au sol).
        pose.armF = [[3, -71], [30 + fan, -98], [46 + fan * 1.6, -126]];
        pose.armB = [[1, -71], [-26 + fanB, -92], [-40 + fanB * 1.6, -112]];
        pose.legF = [[1, -47], [18, -36], [26, -22]];
        pose.legB = [[-1, -47], [-17, -38], [-26, -24]];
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
        const fin = anim.combo >= (anim.chainLength ?? 3) - 1;
        const alt = anim.combo === 1 && !fin;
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
        pose.chest = [14 + s * 9, -64];
        pose.head = [2 + s * 4, -82];
        pose.armF = [[16 + s * 8, -62], [28 + s * 14, -54], [34 + s * 14, -44]];
        pose.armB = [[10 + s * 6, -62], [-4, -50], [-20 - s * 6, -52]];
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
        pose.armF = [[8, -46], [-2, -62], [-16, -56]];
        pose.armB = [[6, -46], [-8, -30], [-18, -8]];
        // Talon-fissure : talon planté au sol devant, jambe en pilier.
        pose.legF = [[-1, -30], [22 + s * 14, -24], [34 + s * 26, -3]];
        pose.toeF = [pose.legF[2][0] + 6, -1];
        pose.heelF = [pose.legF[2][0] - 3, -4];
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
        const lift = anim.phase === 'startup' ? 1 : Math.max(0, 1 - Math.max(0, s) * 1.6);
        pose.armF = [[7, -67], [22 + s * 16, -92 + (1 - lift) * 34],
          [30 + s * 34, -112 + (1 - lift) * 58]];
        pose.armB = [[5, -67], [18 + s * 16, -98 + (1 - lift) * 36],
          [26 + s * 34, -118 + (1 - lift) * 60]];
        pose.legF = [[0, -45], [11, -30], [6, -18]];
        pose.legB = [[-2, -45], [-11, -32], [-8, -22]];
        pose.swoosh = mkSwoosh(28, -78, 52, -1.85, -0.15, 12);
      } else if (kind === 'coude') {
        // Coude de pierre : rotation, coude renforcé tendu derrière,
        // torse vrillé vers l'avant, garde avant haute.
        // Le coude est le point meneur : avant-bras replié contre le torse
        // (main ~-20 au pic, coude ~-46), rotation marquée, hanche basse.
        pose.hip = [s * 3, -45];
        pose.chest = [12 + s * 8, -70];
        pose.head = [18 + s * 8, -82];
        pose.armB = [[8, -68], [-38 - s * 20, -64], [-8, -52]];
        pose.armF = [[12, -68], [22 + s * 5, -82], [28 + s * 6, -72]];
        pose.legF = [[1, -45], [13, -30], [8, -16]];
        pose.legB = [[-1, -45], [-11, -32], [-15, -20]];
        pose.swoosh = mkSwoosh(-34, -64, 40, 2.8, 3.55, 10);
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
        const fin = anim.combo >= (anim.chainLength ?? 3) - 1;
        const alt = anim.combo === 1 && !fin;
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
        pose.hip = [2 + s * 3, -46];
        pose.chest = [7 + s * 6, -71];
        pose.head = [11 + s * 6, -84];
        pose.armF = [[8, -68], [28 + s * 20, -68], [46 + s * 26, -68]];
        pose.armB = [[6, -69], [-4, -58], [-14, -64]];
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
        // Genou-ligne : le genou est le point meneur, tibia replié
        // sous lui, ligne brisée hanche-genou-pied.
        pose.legF = [[-1, -46], [26 + s * 28, -56], [20 + s * 22, -30]];
        pose.legB = [[-3, -46], [-9, -24], [-13, -2]];
        pose.toeF = [pose.legF[2][0] + 2, pose.legF[2][1] + 7];
        pose.heelF = [pose.legF[2][0] - 3, pose.legF[2][1] + 2];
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
        pose.roll = 0.16 * Math.max(0, s);
        pose.hip = [s * 5, -47];
        pose.chest = [9 + s * 7, -68];
        pose.head = [15 + s * 7, -80];
        pose.armF = [[11, -66], [34 + s * 18, -66], [54 + s * 22, -66]];
        pose.armB = [[9, -66], [-6 - s * 6, -60], [-20 - s * 8, -66]];
        pose.legF = [[1, -47], [-12, -38], [-28, -34]];
        pose.legB = [[-1, -47], [-14, -44], [-30, -44]];
        pose.swoosh = mkSwoosh(42, -66, 42, -0.28, 0.28, 7);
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
        pose.armF = [[3, -71], [28, -106], [44, -140]];
        pose.armB = [[1, -71], [-28, -106], [-44, -140]];
        pose.legF = [[1, -47], [16, -30], [18, -10]];
        pose.legB = [[-1, -47], [-14, -30], [-18, -12]];
        pose.swoosh = mkSwoosh(0, -112, 58, -2.85, -0.3, 8);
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
        const fin = anim.combo >= (anim.chainLength ?? 3) - 1;
        const alt = anim.combo === 1 && !fin;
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
        pose.squashY = 1.04;
        pose.squashX = 0.96;
        pose.hip = [0, -56];
        pose.chest = [1, -80];
        pose.head = [2, -92];
        pose.armF = [[3, -78], [14, -96], [18, -112]];
        pose.armB = [[1, -78], [-12, -94], [-20, -106]];
        pose.legF = [[1, -56], [4, -34], [4, -12]];
        pose.legB = [[-1, -56], [-4, -34], [-4, -12]];
        pose.crystals = [{ x: 0, y: -12, angle: 90, len: 38, wid: 10 }];
        pose.swoosh = mkSwoosh(2, -30, 40, 0.3, 1.85, 10);
      } else if (kind === 'jab' || kind === 'punch' || kind === 'up' || kind === 'down') {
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
          // Combo neutre feu, trois silhouettes non interchangeables :
          // 1 jab = avant droit court, torse droit, arrière à la joue ;
          // 2 cross = arrière long vrillé, torse plongé/roté, avant
          // rentré au menton, jambe arrière tendue en pivot ;
          // 3 crochet = coude avant plié haut en arc latéral, poing
          // à hauteur de tête, arrière à la joue, torse roté inverse.
          const fin = anim.combo >= (anim.chainLength ?? 3) - 1;
          const alt = anim.combo === 1 && !fin;
          const ext = clamp(s, 0, 1), wind = clamp(-s, 0, 1);
          if (fin) {
            pose.roll = -0.22 * ext + 0.10 * wind;
            pose.hip = [2 + ext * 5 - wind * 3, -45];
            pose.chest = [8 + ext * 6 - wind * 5, -69];
            pose.head = [12 + ext * 5 - wind * 4, -82];
            // Chamber bas-côté en anticipation, arc haut au pic.
            pose.armF = [[10, -67],
              [16 - wind * 8 + ext * 26, -50 - ext * 22],
              [14 - wind * 10 + ext * 52, -56 - ext * 20]];
            pose.armB = [[8, -67], [13, -54], [19, -63]]; // joue
            pose.legF = [[3, -45], [17, -23], [20, 0]];
            pose.legB = [[1, -45], [-13, -24], [-19, -2]];
            pose.swoosh = mkSwoosh(18, -72, 45, -1.9, 0.35, 10);
          } else if (alt) {
            pose.roll = 0.20 * ext - 0.08 * wind;
            pose.hip = [3 + ext * 6 - wind * 4, -45];
            pose.chest = [10 + ext * 8 - wind * 6, -68];
            pose.head = [15 + ext * 7 - wind * 5, -80];
            pose.armB = [[9, -66],
              [20 - wind * 10 + ext * 26, -66],
              [24 - wind * 12 + ext * 52, -64]];
            pose.armF = [[11, -66], [15 - ext * 3, -55], [20 - ext * 4, -64]]; // menton
            pose.legF = [[3, -45], [16, -23], [19, 0]];
            pose.legB = [[1, -45], [-12 - ext * 6, -26], [-17 - ext * 9, -4]];
            pose.swoosh = mkSwoosh(30, -64, 48, -0.55, 0.4, 10);
          } else {
            pose.roll = 0.05 * ext;
            pose.hip = [2 + ext * 3 - wind * 2, -46];
            pose.chest = [7 + ext * 4 - wind * 3, -70];
            pose.head = [11 + ext * 4 - wind * 3, -83];
            pose.armF = [[9, -68],
              [20 - wind * 7 + ext * 20, -67],
              [22 - wind * 8 + ext * 42, -67]];
            pose.armB = [[7, -68], [12, -54], [18, -62]]; // joue
            pose.legF = airborne ? [[3, -46], [14, -29], [11, -12]] : [[3, -46], [14, -24], [17, 0]];
            pose.legB = airborne ? [[1, -46], [-11, -31], [-16, -16]] : [[1, -46], [-10, -24], [-14, 0]];
            pose.swoosh = mkSwoosh(26, -67, 40, -0.45, 0.35, 8);
          }
        }
      } else if (kind === 'crochetplongeant') {
        // Feu avant : crochet plongeant de boxe — coude haut, poing qui
        // descend en diagonale, torse plongé, garde arrière à la joue.
        pose.roll = 0.20 * Math.max(0, s);
        pose.hip = [2 + s * 5, -44];
        pose.chest = [9 + s * 8, -67];
        pose.head = [14 + s * 8, -79];
        pose.armF = [[11, -65], [30 + s * 22, -86 + s * 10], [34 + s * 38, -74 + s * 22]];
        pose.armB = [[9, -65], [12, -52], [18, -62]];
        pose.legF = [[3, -44], [16, -23], [21, 0]];
        pose.legB = [[1, -44], [-13, -25], [-20, -3]];
        pose.swoosh = mkSwoosh(34, -70, 44, -1.15, 0.35, 11);
      } else if (kind === 'doublecoude') {
        // Feu aérienne haut : deux coudes levés en V, mains rentrées
        // près de la tête — les coudes sont les points meneurs.
        pose.bob = -Math.max(0, s) * 6;
        pose.hip = [s * 2, -47];
        pose.chest = [3 + s * 3, -72];
        pose.head = [5 + s * 3, -85];
        pose.armF = [[5, -70], [30 + s * 10, -104 - s * 16], [14, -94 - s * 8]];
        pose.armB = [[3, -70], [-26 - s * 10, -102 - s * 16], [-10, -92 - s * 8]];
        pose.legF = [[1, -47], [15, -32], [18, -15]];
        pose.legB = [[-1, -47], [-14, -34], [-19, -19]];
        pose.swoosh = mkSwoosh(0, -96, 52, -2.8, -0.35, 11);
      } else if (kind === 'crochetcheville') {
        // Eau bas : crochet de cheville — jambe basse tendue, pied
        // crocheté qui tire, ruban d'appui au ras du sol.
        pose.hip = [-3 + s * 4, -32];
        pose.chest = [5 + s * 5, -50];
        pose.head = [10 + s * 5, -62];
        pose.legF = [[-1, -32], [20 + s * 16, -20], [34 + s * 30, -6]];
        pose.toeF = [pose.legF[2][0] - 3, -13];
        pose.heelF = [pose.legF[2][0] + 4, -2];
        pose.legB = [[-4, -32], [-15, -17], [-16, -2]];
        pose.armF = [[7, -48], [20 + s * 8, -30], [30 + s * 14, -12]];
        pose.armB = [[5, -48], [-8 - s * 4, -38], [-18, -30]];
        pose.swoosh = mkSwoosh(24, -16, 42, 0.85, -0.25, 10);
      } else if (kind === 'ruban') {
        // Eau aérienne avant : ruban S horizontal, bras en vague,
        // jambes traînantes en S inverse.
        const wave = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 2) * 8;
        pose.roll = 0.16 * Math.max(0, s);
        pose.hip = [s * 4, -47];
        pose.chest = [6 + s * 6, -71];
        pose.head = [10 + s * 6, -84];
        pose.armF = [[8, -69], [28 + s * 20, -56 + wave], [42 + s * 34, -70 - wave]];
        pose.armB = [[6, -69], [-10 - s * 6, -80 - wave * 0.6], [-24 - s * 8, -68]];
        pose.legF = [[1, -47], [10, -30], [4, -13]];
        pose.legB = [[-1, -47], [-14, -33], [-24, -20]];
        pose.swoosh = mkSwoosh(30, -66, 50, -0.8, 0.55, 11);
      } else if (kind === 'masseavantbras') {
        // Terre neutre : masses d'avant-bras — avant-bras horizontal
        // comme une masse facettée, coude bas, appuis ancrés larges.
        pose.squashX = 1.1;
        pose.hip = [1 + s * 3, -42];
        pose.chest = [5 + s * 5, -67];
        pose.head = [7 + s * 4, -80];
        const liftM = anim.phase === 'startup' ? 1 : Math.max(0, 1 - Math.max(0, s) * 1.5);
        pose.armF = [[7, -65], [20 + s * 18, -88 + (1 - liftM) * 30],
          [28 + s * 38, -104 + (1 - liftM) * 56]];
        pose.armB = [[5, -65], [-8, -48], [-20, -18]];
        pose.legF = airborne ? [[2, -42], [14, -28], [11, -12]] : [[2, -42], [17, -21], [21, 0]];
        pose.legB = airborne ? [[0, -42], [-12, -30], [-17, -16]] : [[0, -42], [-15, -21], [-21, 0]];
        pose.swoosh = mkSwoosh(30, -72, 48, -1.7, -0.1, 12);
      } else if (kind === 'blocoblique') {
        // Terre haut : bloc oblique soulevé à deux bras au-dessus et
        // devant, hanche basse ancrée, tête rentrée sous le bloc.
        pose.bob = Math.min(0, s) * 4;
        pose.hip = [s * 2, -41];
        pose.chest = [2 + s * 4, -65];
        pose.head = [-4 + s * 2, -78];
        pose.armF = [[4, -63], [26 + s * 10, -92 - s * 18], [42 + s * 14, -118 - s * 22]];
        pose.armB = [[2, -63], [16 + s * 6, -104 - s * 18], [26 + s * 10, -132 - s * 24]];
        pose.legF = [[1, -41], [17, -21], [21, 0]];
        pose.legB = [[-1, -41], [-16, -21], [-21, 0]];
        pose.swoosh = mkSwoosh(16, -104, 52, -2.5, -0.15, 13);
      } else if (kind === 'dalledessus') {
        // Terre aérienne haut : dalle portée au-dessus de la tête à
        // deux mains écartées, jambes repliées sous la masse.
        pose.bob = -Math.max(0, s) * 4;
        pose.hip = [0, -45];
        pose.chest = [2, -70];
        pose.head = [4, -82];
        pose.armF = [[4, -68], [30, -104 - s * 12], [40, -132 - s * 14]];
        pose.armB = [[2, -68], [-28, -104 - s * 12], [-40, -132 - s * 14]];
        pose.legF = [[1, -45], [14, -30], [9, -15]];
        pose.legB = [[-1, -45], [-13, -32], [-17, -18]];
        pose.swoosh = mkSwoosh(0, -126, 48, -2.65, -0.5, 9);
      } else if (kind === 'enclume') {
        // Terre aérienne bas : enclume — bloc compact, poings joints
        // vers le bas, genoux hauts, aucun membre déployé.
        pose.roll = 0.18 * Math.max(0, s);
        pose.squashX = 1.08;
        pose.hip = [0, -52];
        pose.chest = [4 + s * 3, -75];
        pose.head = [8 + s * 3, -86];
        pose.armF = [[6, -73], [14, -48 + s * 10], [14, -22 + s * 14]];
        pose.armB = [[4, -73], [6, -46 + s * 10], [6, -20 + s * 14]];
        pose.legF = [[0, -52], [16, -42], [12, -32]];
        pose.legB = [[-2, -52], [-14, -44], [-10, -34]];
        pose.swoosh = mkSwoosh(8, -30, 40, 0.25, 1.85, 13);
      } else if (kind === 'paschasses') {
        // Air neutre : pas chassés — coups de pied bas alternés,
        // finale en saut pied haut ; bras en contrepoids, jamais les
        // paumes. Le pied mène, le corps reste léger sur pointes.
        const fin = anim.combo >= (anim.chainLength ?? 3) - 1;
        const second = anim.combo === 1;
        pose.bob = -Math.max(0, s) * (fin ? 8 : 4);
        pose.hip = [s * 3, -52];
        pose.chest = [2 + s * 3, -76];
        pose.head = [4 + s * 3, -89];
        const kickF = [[1, -52], [20 + s * 10, -50], [34 + s * 18, -44]];
        const stepB = [[-1, -52], [-10, -29], [-14, -5]];
        const kickB = [[-1, -52], [18 + s * 12, -58], [32 + s * 20, -58]];
        const stepF = [[1, -52], [11, -29], [14, -5]];
        pose.legF = second ? stepF : kickF;
        pose.legB = second ? kickB : stepB;
        const foot = second ? pose.legB[2] : pose.legF[2];
        pose.toeF = [foot[0] + 7, foot[1] + 1];
        pose.heelF = [foot[0] - 2, foot[1] - 3];
        pose.armF = [[6, -70], [16, -84], [26, -76]];
        pose.armB = [[4, -70], [-12 - s * 6, -60], [-22 - s * 8, -68]];
        pose.swoosh = mkSwoosh(24, -48, 32, -1.1, 0.2, 7);
      } else if (kind === 'fouetteglisse') {
        // Air avant : fouetté glissé du pied — glissade basse, jambe
        // tendue qui fouette, torse rejeté, bras en ailes.
        pose.roll = -0.32 * Math.max(0, s);
        pose.hip = [-2 + s * 5, -30];
        pose.chest = [10 + s * 5, -48];
        pose.head = [18 + s * 5, -56];
        pose.legF = [[0, -30], [28 + s * 22, -38], [48 + s * 34, -42]];
        pose.toeF = [pose.legF[2][0] + 8, pose.legF[2][1] + 1];
        pose.heelF = [pose.legF[2][0] - 2, pose.legF[2][1] - 3];
        pose.legB = [[-2, -30], [-18, -18], [-34, -6]];
        pose.armF = [[12, -46], [24, -34], [34, -40]];
        pose.armB = [[10, -46], [-8 - s * 6, -34], [-24 - s * 8, -28]];
        pose.swoosh = mkSwoosh(42, -46, 48, -0.35, 0.25, 7);
      } else if (kind === 'flipkick') {
        // Air haut : flip-kick inversé — pied au-dessus de la tête,
        // torse renversé en arrière, jambe d'appui en ciseaux bas.
        const k = Math.max(0, s);
        pose.roll = anim.phase === 'startup' ? -0.15 * anim.charge
          : anim.phase === 'active' ? -1.05 : -0.25;
        pose.bob = anim.phase === 'active' ? -16 : -8 * k;
        pose.hip = [s * 2, -50];
        pose.chest = [-2 - k * 6, -72];
        pose.head = [-6 - k * 8, -82];
        pose.legF = [[1, -50], [20 + s * 12, -92 - k * 22], [16 + s * 16, -126 - k * 18]];
        pose.toeF = [pose.legF[2][0] + 3, pose.legF[2][1] - 7];
        pose.heelF = [pose.legF[2][0] - 3, pose.legF[2][1] + 2];
        pose.legB = [[-1, -50], [-8, -30], [-14, -18]];
        pose.armF = [[-2, -70], [-14, -58], [-20, -66]];
        pose.armB = [[-4, -70], [4, -56], [10, -46]];
        pose.swoosh = mkSwoosh(0, -88, 58, -2.35, -1.05, 7);
      } else if (kind === 'feinterasante') {
        // Air bas : feinte rasante en glisse — corps très bas presque
        // horizontal, jambe tendue au ras du sol, main qui frôle.
        pose.roll = 0.24 * Math.max(0, s);
        pose.hip = [-4 + s * 5, -25];
        pose.chest = [8 + s * 7, -40];
        pose.head = [15 + s * 7, -50];
        pose.legF = [[-2, -25], [24 + s * 20, -14], [42 + s * 30, -4]];
        pose.toeF = [pose.legF[2][0] + 7, -2];
        pose.heelF = [pose.legF[2][0] - 2, -4];
        pose.legB = [[-5, -25], [-16, -14], [-13, -3]];
        pose.armF = [[10, -38], [24 + s * 8, -22], [36 + s * 12, -8]];
        pose.armB = [[8, -38], [-6, -28], [-16, -36]];
        pose.swoosh = mkSwoosh(30, -14, 44, 0.8, -0.2, 9);
      } else if (kind === 'volplane') {
        // Air aérienne avant : vol plané horizontal, jambes en
        // ciseaux avant/arrière, bras en ailes swept.
        pose.roll = 0.55 * Math.max(0, s);
        pose.hip = [s * 4, -47];
        pose.chest = [14 + s * 7, -62];
        pose.head = [26 + s * 7, -64];
        pose.legF = [[1, -47], [24 + s * 10, -52], [38 + s * 14, -40]];
        pose.toeF = [pose.legF[2][0] + 8, pose.legF[2][1]];
        pose.heelF = [pose.legF[2][0] - 2, pose.legF[2][1] - 3];
        pose.legB = [[-1, -47], [-20, -46], [-42, -44]];
        pose.armF = [[15, -60], [0, -58], [-28, -58]];
        pose.armB = [[13, -60], [-2, -48], [-24, -48]];
        pose.swoosh = mkSwoosh(34, -44, 42, -0.55, 0.35, 7);
      } else if (kind === 'ciseaux') {
        // Air aérienne arrière : ciseaux de jambes derrière, torse
        // projeté en avant, bras en flèche avant.
        pose.lean = 0.14 * Math.max(0, s);
        pose.hip = [s * 4, -48];
        pose.chest = [8 + s * 6, -71];
        pose.head = [13 + s * 6, -84];
        pose.legB = [[-1, -48], [-34 - s * 18, -50], [-52 - s * 22, -50]];
        pose.toeB = [pose.legB[2][0] - 8, pose.legB[2][1]];
        pose.heelB = [pose.legB[2][0] + 2, pose.legB[2][1] - 3];
        pose.legF = [[1, -48], [-20 - s * 10, -72], [-34 - s * 14, -90]];
        pose.armF = [[10, -69], [24 + s * 8, -64], [36 + s * 10, -70]];
        pose.armB = [[8, -69], [20 + s * 8, -78], [32 + s * 10, -80]];
        pose.swoosh = mkSwoosh(-40, -66, 38, 2.75, 3.65, 7);
      } else if (kind === 'rotorjambes') {
        // Air aérienne haut : rotor de jambes — jambes écartées en
        // rotation au-dessus, bras bas en stabilisateurs.
        const rot = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 2);
        pose.bob = -Math.max(0, s) * 6;
        pose.hip = [0, -47];
        pose.chest = [2, -72];
        pose.head = [4, -85];
        pose.legF = [[1, -47], [20 * rot + 4, -88], [34 * rot + 6, -122]];
        pose.legB = [[-1, -47], [-20 * rot - 4, -80], [-34 * rot - 6, -106]];
        pose.armF = [[4, -70], [16, -56], [24, -52]];
        pose.armB = [[2, -70], [-14, -54], [-24, -52]];
        pose.swoosh = mkSwoosh(0, -104, 52, -2.6, -1.2, 7);
      } else if (kind === 'pochevide') {
        // Air aérienne bas : poche vide — genoux repliés à la
        // poitrine, paumes qui pressent vers le bas, tête rentrée.
        pose.squashY = 0.94;
        pose.hip = [0, -54];
        pose.chest = [5 + s * 3, -76];
        pose.head = [9 + s * 3, -87];
        pose.legF = [[1, -54], [18, -44], [12, -30]];
        pose.legB = [[-1, -54], [-12, -42], [-6, -28]];
        pose.armF = [[7, -74], [22, -54], [28, -32 + s * 8]];
        pose.armB = [[5, -74], [-8, -54], [-14, -30 + s * 8]];
        pose.swoosh = mkSwoosh(6, -28, 42, 0.3, 1.85, 11);
      } else if (kind === 'uppercutflash') {
        // Foudre haut : uppercut flash vertical brisé — coude décalé
        // en angle sec, poing au sommet, appuis en fente.
        pose.bob = -Math.max(0, s) * 7;
        pose.hip = [s * 3, -45];
        pose.chest = [5 + s * 4, -70];
        pose.head = [8 + s * 4, -83];
        pose.armF = [[7, -68], [28 + s * 8, -98 - s * 14], [18 + s * 8, -132 - s * 18]];
        pose.armB = [[5, -68], [-10 - s * 6, -52], [-18 - s * 8, -60]];
        pose.legF = [[2, -45], [15, -23], [18, -2]];
        pose.legB = [[0, -45], [-13, -24], [-18, -3]];
        pose.swoosh = mkSwoosh(16, -106, 46, -2.35, -0.85, 7);
      } else if (kind === 'talonafterimage') {
        // Foudre aérienne arrière : talon tendu derrière, torse en
        // flèche avant, afterimage portée par l'effet.
        pose.lean = 0.16 * Math.max(0, s);
        pose.hip = [s * 4, -47];
        pose.chest = [8 + s * 7, -70];
        pose.head = [13 + s * 7, -83];
        pose.legB = [[-1, -47], [-30 - s * 20, -54], [-46 - s * 28, -60]];
        pose.toeB = [pose.legB[2][0] - 8, pose.legB[2][1]];
        pose.heelB = [pose.legB[2][0] + 2, pose.legB[2][1] - 3];
        pose.legF = [[1, -47], [14, -31], [12, -13]];
        pose.armF = [[10, -68], [24 + s * 8, -62], [36 + s * 10, -68]];
        pose.armB = [[8, -68], [18 + s * 8, -78], [30 + s * 10, -76]];
        pose.swoosh = mkSwoosh(-34, -58, 46, 2.55, 3.85, 9);
      } else if (kind === 'piquepointe') {
        // Glace neutre : piques de pointe droites alternées, torse de
        // profil figé, appuis joints — aucun arc.
        pose.hip = [1 + s * 2, -47];
        pose.chest = [4 + s * 3, -72];
        pose.head = [6 + s * 3, -85];
        pose.armF = [[7, -70], [28 + s * 20, -67], [46 + s * 28, -66]];
        pose.armB = [[5, -70], [12, -80], [20, -74]];
        pose.legF = airborne ? [[2, -47], [11, -30], [8, -13]] : [[2, -47], [11, -24], [12, 0]];
        pose.legB = airborne ? [[0, -47], [-8, -31], [-12, -16]] : [[0, -47], [-8, -24], [-10, 0]];
        pose.crystals = [{ x: pose.armF[2][0], y: pose.armF[2][1], angle: -2, len: 26, wid: 7 }];
        pose.swoosh = mkSwoosh(36, -66, 42, -0.45, 0.35, 7);
      } else if (kind === 'eclatseventailsol') {
        // Glace haut : éclats en éventail dressés du sol — accroupi,
        // mains qui raclent puis se relèvent, cristaux en éventail.
        pose.hip = [-2 + s * 3, -36];
        pose.chest = [5 + s * 4, -56];
        pose.head = [9 + s * 4, -68];
        pose.armF = [[7, -54], [24 + s * 10, -66 - s * 26], [34 + s * 14, -88 - s * 34]];
        pose.armB = [[5, -54], [-10 - s * 6, -64 - s * 24], [-22 - s * 10, -82 - s * 32]];
        pose.legF = [[0, -36], [16, -19], [17, -1]];
        pose.legB = [[-3, -36], [-14, -18], [-18, -1]];
        pose.crystals = [-36, -18, 0, 18, 36].map((ox, i) => ({
          x: ox + s * 6, y: -2, angle: -90 + ox * 0.8,
          len: 30 + Math.max(0, s) * 26 - Math.abs(i - 2) * 5, wid: 7 }));
        pose.swoosh = mkSwoosh(0, -72, 54, -2.7, -0.4, 10);
      } else if (kind === 'eclatepaule') {
        // Glace aérienne avant : éclat d'épaule — épaule meneuse,
        // cristal droit devant l'épaule, bras rentrés.
        pose.roll = 0.14 * Math.max(0, s);
        pose.hip = [s * 4, -47];
        pose.chest = [10 + s * 8, -69];
        pose.head = [13 + s * 7, -81];
        pose.armF = [[12, -67], [24 + s * 10, -58], [30 + s * 12, -70]];
        pose.armB = [[10, -67], [-6 - s * 6, -58], [-18 - s * 8, -66]];
        pose.legF = [[1, -47], [11, -31], [9, -14]];
        pose.legB = [[-1, -47], [-12, -33], [-18, -18]];
        pose.crystals = [{ x: 20 + s * 14, y: -70, angle: -4, len: 38, wid: 10 },
          { x: 16 + s * 12, y: -58, angle: 22, len: 20, wid: 7 }];
        pose.swoosh = mkSwoosh(34, -66, 44, -0.7, 0.55, 10);
      } else if (kind === 'bouclierplaque') {
        // Glace aérienne arrière : bouclier plaque derrière —
        // avant-bras vertical dans le dos, plaque de cristal fracturée.
        pose.lean = 0.08 * Math.max(0, s);
        pose.hip = [s * 3, -47];
        pose.chest = [7 + s * 6, -71];
        pose.head = [11 + s * 6, -84];
        pose.armB = [[5, -69], [-26 - s * 16, -76], [-34 - s * 20, -52]];
        pose.armF = [[9, -69], [22 + s * 8, -62], [32 + s * 10, -70]];
        pose.legF = [[1, -47], [12, -31], [10, -14]];
        pose.legB = [[-1, -47], [-11, -33], [-16, -18]];
        pose.crystals = [{ x: -34 - s * 18, y: -88, angle: 178, len: 30, wid: 11 },
          { x: -32 - s * 18, y: -64, angle: 196, len: 26, wid: 10 },
          { x: -30 - s * 18, y: -42, angle: 214, len: 20, wid: 8 }];
        pose.swoosh = mkSwoosh(-36, -64, 48, 2.45, 3.9, 11);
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
          r: 3 + 8 * easeOutCubic(anim.charge),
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
      const kind = anim.poseKind || anim.kind;
      const charge = anim.charge;
      const released = anim.phase !== 'startup';
      const thrust = released ? strikeCurve(anim)
        : (motionProfileOf(f.element)?.windDepth ?? -0.45) * easeInCubic(charge);
      pose.aura = 0.5 + 0.5 * charge;
      pose.lean = thrust * 0.13;
      pose.squashY = 1 - charge * 0.07 + Math.max(0, thrust) * 0.04;
      pose.squashX = 1 + charge * 0.05;
      let hand;
      if (kind === 'rocher') {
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
      } else if (kind === 'fortification') {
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
      } else if (kind === 'rouleau') {
        // Rouleau de granit : corps en boule compacte qui roule,
        // membres repliés, rotation continue pendant l'actif.
        pose.roll = released ? clamp(anim.progress, 0, 1) * 5.2 : -0.4 * charge;
        pose.squashX = 1.12;
        pose.squashY = 0.92;
        pose.hip = [0, -40];
        pose.chest = [7, -57];
        pose.head = [13, -62];
        hand = [18, -38];
        pose.armF = [[8, -55], [18, -46], hand];
        pose.armB = [[6, -55], [0, -40], [-8, -32]];
        pose.legF = [[1, -40], [12, -28], [5, -15]];
        pose.legB = [[-1, -40], [-9, -30], [-15, -20]];
        pose.swoosh = null;
      } else if (kind === 'catapulte') {
        // Catapulte tectonique : accroupi sur la plaque pendant le
        // startup, puis corps étiré en diagonale, jambes tendues vers
        // la plaque qui reste derrière.
        const ext = Math.max(0, thrust);
        pose.roll = -0.22 * ext;
        pose.squashX = 1.13;
        pose.squashY = 0.94 + ext * 0.08;
        pose.hip = [ext * 4, -40 - ext * 8];
        pose.chest = [4 + ext * 6, -63 - ext * 9];
        pose.head = [7 + ext * 7, -76 - ext * 10];
        hand = [24 + ext * 8, -86 - ext * 14];
        pose.armF = [[6, -61 - ext * 8], [20 + ext * 6, -78 - ext * 10], hand];
        pose.armB = [[4, -61 - ext * 8], [-12, -74 - ext * 8], [-22, -62 - ext * 12]];
        pose.legF = [[1, -38 - ext * 12], [12, -20 - ext * 6], [16, -4 - ext * 2]];
        pose.legB = [[-1, -38 - ext * 12], [-10, -20 - ext * 6], [-16, -5 - ext * 2]];
      } else if (kind === 'piegefaille') {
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
      } else if (kind === 'goutte') {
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
      } else if (kind === 'trombe') {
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
      } else if (kind === 'surf') {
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
      } else if (kind === 'lasso') {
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
      } else if (kind === 'marelle') {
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
      } else if (kind === 'souffle') {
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
      } else if (kind === 'belier') {
        // Bélier pyrotechnique : corps en flèche horizontale, tête en
        // avant, bras rejetés en arrière par la propulsion.
        // Bélier épaule : épaule avant en bélier, tête rentrée
        // derrière, poings en garde de boxe, jambes en propulsion.
        pose.roll = 0.38 * Math.max(0, thrust);
        pose.hip = [thrust * 4, -47];
        pose.chest = [12 + thrust * 9, -67];
        pose.head = [16 + thrust * 8, -76];
        hand = [26 + thrust * 12, -58];
        pose.armF = [[14, -65], [24 + thrust * 9, -72], hand];
        pose.armB = [[12, -65], [16 + thrust * 6, -52], [22 + thrust * 8, -62]];
        pose.legF = [[1, -47], [-10, -32], [-24, -20]];
        pose.legB = [[-1, -47], [-14, -38], [-28, -30]];
      } else if (kind === 'reacteur') {
        // Réacteur inversé : anticipation ramassée (genoux pliés,
        // bras bas, braises sous les pieds), actif étiré vertical,
        // bras rejetés vers le bas le long du souffle, jambes
        // tendues pointées : la montée se lit au corps.
        const up2 = anim.phase === 'startup' ? 0 : clamp(Math.max(0, thrust), 0, 1);
        pose.squashY = 0.88 + up2 * 0.26;
        pose.hip = [up2 * 3, -38 - up2 * 13];
        pose.chest = [3 + up2 * 2, -58 - up2 * 19];
        pose.head = [5 + up2 * 2, -70 - up2 * 21];
        hand = [20 + up2 * 4, -38 - up2 * 8];
        pose.armF = [[5, -56 - up2 * 19], [17, -46 - up2 * 10], hand];
        pose.armB = [[3, -56 - up2 * 19], [-11, -44 - up2 * 10], [-19, -36 - up2 * 8]];
        pose.legF = [[1, -38 - up2 * 13], [11 - up2 * 4, -20 - up2 * 8], [13 - up2 * 6, -3 - up2 * 2]];
        pose.legB = [[-1, -38 - up2 * 13], [-11 + up2 * 4, -20 - up2 * 8], [-13 + up2 * 6, -3 - up2 * 2]];
      } else if (kind === 'meche') {
        // Mèche incendiaire : accroupi, main avant posée au sol devant.
        pose.hip = [-2, -34];
        pose.chest = [7 + thrust * 4, -54];
        pose.head = [12 + thrust * 4, -66];
        hand = [30 + thrust * 5, -8];
        pose.armF = [[9, -52], [22 + thrust * 3, -32], hand];
        pose.armB = [[7, -52], [2, -38], [-6, -46]];
        pose.legF = [[0, -34], [17, -19], [15, 0]];
        pose.legB = [[-3, -34], [-13, -18], [-19, 0]];
      } else if (kind === 'bullepression') {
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
      } else if (kind === 'cycloneaspirant') {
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
      } else if (kind === 'courantporteur') {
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
      } else if (kind === 'sphererebondissante') {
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
      } else if (kind === 'deviationcirculaire') {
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
      } else if (kind === 'eclatgrele') {
        // Éclat de grêle : main avant qui lance le cristal en cloche,
        // corps en retrait, regard vers la trajectoire rebondissante.
        pose.hip = [-2 + thrust * 3, -46];
        pose.chest = [5 + thrust * 5, -71];
        pose.head = [9 + thrust * 5, -84];
        hand = [34 + thrust * 14, -68];
        pose.armF = [[7, -69], [22 + thrust * 8, -68], hand];
        pose.armB = [[5, -69], [-6, -56], [-15, -64]];
        pose.legF = [[2, -46], [13, -24], [16, 0]];
        pose.legB = [[0, -46], [-11, -24], [-17, -2]];
        pose.crystals = [{ x: hand[0], y: hand[1], angle: 0, len: 30, wid: 6 }];
      } else if (kind === 'prisoncristalline') {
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
        pose.crystals = [{ x: hand[0] - 8, y: -92, angle: 90, len: 52, wid: 8 },
          { x: hand[0] + 10, y: -92, angle: 90, len: 52, wid: 8 },
          { x: hand[0] + 28, y: -92, angle: 90, len: 52, wid: 8 },
          { x: hand[0] - 12, y: -94, angle: 0, len: 48, wid: 7 },
          { x: hand[0] - 12, y: -42, angle: 0, len: 48, wid: 7 }];
      } else if (kind === 'patinbanquise') {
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
      } else if (kind === 'rebondcristal') {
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
      } else if (kind === 'plaquegelee') {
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
      } else if (kind === 'etincelletraqueuse') {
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
      } else if (kind === 'surcharge') {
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
      } else if (kind === 'doubleimpulsion') {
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
      } else if (kind === 'arcretour') {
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
      } else if (kind === 'paratonnerre') {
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
      } else if (kind === 'boule') {
        // Feu spécial neutre : boule née au poing — garde de boxe,
        // poing avant qui porte la boule, autre main à la joue.
        pose.hip = [1 + thrust * 3, -45];
        pose.chest = [7 + thrust * 6, -69];
        pose.head = [11 + thrust * 6, -82];
        hand = [30 + thrust * 16, -66];
        pose.armF = [[9, -67], [20 + thrust * 8, -60], hand];
        pose.armB = [[7, -67], [12, -54], [18, -62]];
        pose.legF = [[2, -45], [15, -23], [19, 0]];
        pose.legB = [[0, -45], [-12, -24], [-18, -2]];
      } else if (kind === 'contregarde') {
        // Contre-ignition : garde de boxe bras croisés en X serré
        // devant le torse pendant startup + fenêtre active (aucun
        // poing tendu, aucun carré), tête rentrée derrière ; la
        // riposte ne s'ouvre qu'en recovery (explosion avant).
        pose.squashX = 1.06;
        const riposte = anim.phase === 'recovery'
          ? clamp(1 - Math.abs(thrust) * 1.6, 0, 1) : 0;
        pose.hip = [-2 + riposte * 5, -43];
        pose.chest = [4 + riposte * 7, -67];
        pose.head = [7 + riposte * 7, -79];
        hand = [26 + riposte * 30, -58];
        // Avant-bras en X devant le torse, longueurs de segments
        // réalistes (l'IK ne doit pas déplier la garde).
        pose.armF = [[6, -65], [23, -57 - riposte * 4], [29 + riposte * 30, -75 + riposte * 17]];
        pose.armB = [[4, -65], [21, -73 + riposte * 8], [27 + riposte * 26, -55 - riposte * 3]];
        pose.legF = [[1, -43], [16, -22], [20, 0]];
        pose.legB = [[-2, -43], [-14, -22], [-20, -2]];
      } else if (kind === 'noeudcapture') {
        // Eau spécial chargé : nœud de capture — deux bras qui
        // tirent le ruban en sens opposés, torse vrillé.
        pose.hip = [thrust * 3, -45];
        pose.chest = [5 + thrust * 5, -70];
        pose.head = [8 + thrust * 5, -83];
        hand = [34 + thrust * 14, -78];
        pose.armF = [[7, -68], [24 + thrust * 8, -88], hand];
        pose.armB = [[5, -68], [16 + thrust * 6, -50], [28 + thrust * 12, -46]];
        pose.legF = [[2, -45], [14, -23], [17, 0]];
        pose.legB = [[0, -45], [-12, -23], [-17, 0]];
      } else if (kind === 'bulleflottaison') {
        // Eau spécial haut : bulle de flottaison — paumes pressées
        // vers le bas sur la bulle, jambes repliées, corps soulevé.
        const ext = Math.max(0, thrust);
        pose.bob = -6 * ext;
        pose.hip = [ext * 3, -46 - ext * 6];
        pose.chest = [4 + ext * 4, -70 - ext * 6];
        pose.head = [7 + ext * 4, -83 - ext * 6];
        hand = [26 + ext * 8, -40 - ext * 4];
        pose.armF = [[6, -68 - ext * 6], [20 + ext * 5, -54 - ext * 5], hand];
        pose.armB = [[4, -68 - ext * 6], [-10, -56 - ext * 5], [-18, -42 - ext * 4]];
        pose.legF = [[1, -46 - ext * 6], [15, -32 - ext * 4], [10, -16 - ext * 3]];
        pose.legB = [[-1, -46 - ext * 6], [-13, -33 - ext * 4], [-17, -18 - ext * 3]];
      } else if (kind === 'detournement') {
        // Détournement de courant : DEBOUT, torse vrillé, deux bras
        // qui balayent une nappe en S à hauteur de jambes, pas
        // traversant dans le courant (≠ crochet de cheville
        // accroupi jambe tendue au ras du sol).
        pose.roll = 0.14 * Math.max(0, thrust);
        pose.hip = [thrust * 4, -45];
        pose.chest = [6 + thrust * 6, -69];
        pose.head = [10 + thrust * 6, -82];
        hand = [36 + thrust * 14, -34];
        pose.armF = [[8, -67], [26 + thrust * 8, -52], hand];
        pose.armB = [[6, -67], [-6 - thrust * 4, -50], [-18, -34]];
        pose.legF = [[1, -45], [18 + thrust * 8, -26], [24 + thrust * 12, -4]];
        pose.legB = [[-1, -45], [-13, -25], [-18, -3]];
      } else if (kind === 'gardeplaque') {
        // Terre spécial neutre : garde plaque avant — avant-bras
        // vertical comme une plaque, autre poing ancré au sol.
        pose.squashX = 1.08;
        pose.hip = [0, -42];
        pose.chest = [5 + thrust * 4, -66];
        pose.head = [7 + thrust * 3, -78];
        hand = [32 + thrust * 10, -52];
        pose.armF = [[7, -64], [28 + thrust * 8, -78], hand];
        pose.armB = [[5, -64], [-8, -38], [-18, -8]];
        pose.legF = [[1, -42], [17, -21], [21, 0]];
        pose.legB = [[-1, -42], [-16, -21], [-22, 0]];
      } else if (kind === 'poingfaille') {
        // Terre spécial chargé : poing dans la faille — accroupi,
        // poing avant au sol, blocs successifs devant.
        pose.squashX = 1.1;
        pose.hip = [-2, -36];
        pose.chest = [6 + thrust * 5, -58];
        pose.head = [10 + thrust * 5, -70];
        hand = [32 + thrust * 12, -6];
        pose.armF = [[8, -56], [22 + thrust * 7, -32], hand];
        pose.armB = [[6, -56], [-10, -34], [-20, -10]];
        pose.legF = [[0, -36], [17, -19], [20, -1]];
        pose.legB = [[-3, -36], [-15, -18], [-21, -2]];
      } else if (kind === 'mur') {
        // Terre spécial bas : mur — deux paumes qui dressent les
        // plaques devant, appuis très larges ancrés.
        pose.squashX = 1.1;
        pose.hip = [-2, -41];
        pose.chest = [5 + thrust * 5, -65];
        pose.head = [8 + thrust * 4, -77];
        hand = [34 + thrust * 12, -58];
        pose.armF = [[7, -63], [24 + thrust * 8, -72], hand];
        pose.armB = [[5, -63], [22 + thrust * 8, -50], [32 + thrust * 12, -44]];
        pose.legF = [[1, -41], [18, -20], [22, 0]];
        pose.legB = [[-2, -41], [-16, -20], [-22, 0]];
      } else if (kind === 'pasfantome') {
        // Air spécial neutre : pas fantôme — fente basse en avant,
        // silhouette laissée derrière par l'effet, bras en ailes.
        pose.roll = 0.22 * Math.max(0, thrust);
        pose.hip = [thrust * 5, -42];
        pose.chest = [8 + thrust * 7, -65];
        pose.head = [14 + thrust * 7, -77];
        hand = [34 + thrust * 12, -56];
        pose.armF = [[10, -63], [24 + thrust * 8, -52], hand];
        pose.armB = [[8, -63], [-10 - thrust * 6, -74], [-26 - thrust * 8, -68]];
        pose.legF = [[1, -42], [20 + thrust * 10, -26], [28 + thrust * 14, -5]];
        pose.legB = [[-1, -42], [-14, -28], [-26, -14]];
      } else if (kind === 'vortex') {
        // Air spécial chargé : vortex — bras en spirale autour de
        // l'axe devant, appuis légers sur pointes.
        const spin = Math.sin(time * 12) * 10;
        pose.hip = [0, -45];
        pose.chest = [4, -70];
        pose.head = [6, -83];
        hand = [32 + spin, -82];
        pose.armF = [[6, -68], [26 + spin, -96], hand];
        pose.armB = [[4, -68], [18 - spin, -46], [30 - spin, -54]];
        pose.legF = [[1, -45], [14, -23], [16, -3]];
        pose.legB = [[-1, -45], [-12, -23], [-15, -4]];
        pose.swoosh = null;
      } else if (kind === 'decrochage') {
        // Air spécial bas : décrochage en glisse diagonale — corps
        // incliné, jambe avant tendue en diagonale basse.
        pose.roll = -0.3 * Math.max(0, thrust);
        pose.hip = [-thrust * 6, -44];
        pose.chest = [-2 + thrust * 2, -68];
        pose.head = [2 + thrust * 2, -80];
        hand = [-30 - thrust * 6, -78];
        pose.armF = [[0, -66], [-16 - thrust * 5, -76], hand];
        pose.armB = [[-2, -66], [-14 - thrust * 5, -58], [-26 - thrust * 6, -54]];
        pose.legF = [[1, -44], [20 + thrust * 8, -30], [38 + thrust * 10, -16]];
        pose.toeF = [pose.legF[2][0] + 7, pose.legF[2][1] + 2];
        pose.heelF = [pose.legF[2][0] - 2, pose.legF[2][1] - 3];
        pose.legB = [[-1, -44], [-16, -36], [-30, -30]];
      } else if (kind === 'verrouillage') {
        // Foudre spécial neutre : verrouillage — doigts tendus en
        // visée directe, autre main en appui au coude. Pas de boule.
        pose.hip = [thrust * 3, -45];
        pose.chest = [7 + thrust * 6, -70];
        pose.head = [12 + thrust * 6, -83];
        hand = [42 + thrust * 20, -68];
        pose.armF = [[9, -68], [28 + thrust * 12, -68], hand];
        pose.armB = [[7, -68], [18 + thrust * 6, -54], [26 + thrust * 10, -60]];
        pose.legF = [[2, -45], [15, -23], [19, -2]];
        pose.legB = [[0, -45], [-13, -24], [-19, -4]];
      } else if (kind === 'execution') {
        // Foudre spécial chargé : exécution — deux bras levés puis
        // décharge descendante vers les marques.
        const k = Math.max(0, thrust);
        pose.bob = -5 * k;
        pose.hip = [thrust * 3, -44];
        pose.chest = [5 + thrust * 5, -68];
        pose.head = [8 + thrust * 5, -81];
        hand = [36 + thrust * 16, -96 + k * 30];
        pose.armF = [[7, -66], [24 + thrust * 9, -92 + k * 14], hand];
        pose.armB = [[5, -66], [18 + thrust * 8, -100 + k * 16], [30 + thrust * 14, -104 + k * 34]];
        pose.legF = [[1, -44], [16, -22], [20, -1]];
        pose.legB = [[-1, -44], [-14, -22], [-20, -2]];
      } else if (kind.includes('up')) {
        pose.hip = [0, -48];
        pose.chest = [2, -75];
        pose.head = [4, -88];
        hand = [8, -102 - charge * 4];
        pose.armF = [[3, -73], [10, -90], hand];
        pose.armB = [[1, -73], [-6, -90], [3, -100]];
        pose.legF = [[1, -48], [12, -31], [8, -13]];
        pose.legB = [[-1, -48], [-12, -33], [-16, -17]];
      } else if (kind.includes('down')) {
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
        ? Math.max(2, 10 * (1 - clamp((anim.progress - anim.startFrac) / Math.max(0.01, anim.endFrac - anim.startFrac), 0, 1)))
        : (3 + 8 * easeOutCubic(charge)) * (variant ? 1.15 : 1);
      // Pas d'orbe sur les gardes/récupérations/courants : la forme
      // de l'action suffit, une boule parasite masquait la garde.
      pose.orb = ['contregarde', 'reacteur', 'bulleflottaison', 'surf',
        'detournement', 'lasso', 'noeudcapture', 'pasfantome', 'vortex',
        'decrochage', 'courantporteur', 'sphererebondissante',
        'gardeplaque', 'poingfaille', 'mur'].includes(kind) ? null : {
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
          // Saisie au coude : coude meneur replié, main qui verrouille.
          pose.armF = [[9 + r * 6, -66], [30 + r * 26, -62], [24 + r * 22, -48]];
          pose.armB = [[7 + r * 6, -66], [12, -54], [18, -62]];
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
          // Soulève la plaque du sol : mains basses sous la cible.
          pose.armF = [[8 + r * 6, -61], [20 + r * 16, -40], [28 + r * 34, -30]];
          pose.armB = [[6 + r * 6, -61], [16 + r * 15, -44], [24 + r * 32, -36]];
          pose.legF = [[2, -40], [17, -20], [21, 0]];
          pose.legB = [[-1, -40], [-15, -20], [-21, 0]];
          break;
        case 'air':
          pose.bob = -4 * Math.max(0, r);
          pose.lean = -0.02 + r * 0.08;
          pose.hip = [-4 + r * 3, -48];
          pose.chest = [2 + r * 5, -72];
          pose.head = [5 + r * 5, -85];
          // Contourne : pas de côté, bras qui passe autour.
          pose.armF = [[4 + r * 5, -70], [22 + r * 14, -92], [34 + r * 30, -72]];
          pose.armB = [[2 + r * 5, -70], [10 + r * 10, -50], [20 + r * 26, -54]];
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
          // Menotte : deux mains au même poignet, anneau de cristal.
          pose.armF = [[6 + r * 5, -69], [20 + r * 16, -64], [28 + r * 34, -62]];
          pose.armB = [[4 + r * 5, -69], [18 + r * 16, -74], [27 + r * 34, -70]];
          pose.crystals = [{ x: 30 + r * 34, y: -72, angle: -70, len: 18, wid: 6 },
            { x: 30 + r * 34, y: -58, angle: 70, len: 18, wid: 6 }];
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
      if (f.element === 'feu' && anim.phase === 'startup') {
        // Phénix en charge : ramassé bas, bras repliés en ailes
        // fermées dans le dos, prêt à jaillir horizontalement.
        pose.squashY = 0.9;
        pose.hip = [-3, -40];
        pose.chest = [6, -60];
        pose.head = [11, -71];
        pose.armF = [[8, -58], [-4, -72], [-20, -62]];
        pose.armB = [[6, -58], [-8, -46], [-22, -50]];
        pose.legF = [[0, -40], [16, -22], [18, -2]];
        pose.legB = [[-3, -40], [-14, -20], [-19, -3]];
        pose.aura = 0.8;
        break;
      }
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
      if ((anim.poseKind || anim.kind) === 'rupture') {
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
        // Pas d'orbe d'ultime : pose + effet portent la lecture.
        break;
      }
      if ((anim.poseKind || anim.kind) === 'ouragan') {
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
      if ((anim.poseKind || anim.kind) === 'razdemaree') {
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
      if ((anim.poseKind || anim.kind) === 'glacier') {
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
      if ((anim.poseKind || anim.kind) === 'reseauorage') {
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
        // Pas d'orbe d'ultime : pose + effet portent la lecture.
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
        // Pas d'orbe d'ultime : pose + effet portent la lecture.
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
      // Base = pose de repos de l'élément, micro-mouvement compris :
      // à k=0 la pose accroupie égale exactement le repos (transition
      // sans pop), l'identité se replie vers la pose accroupie propre.
      const base = restPoseOf(f.element, time, seed);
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
      pose.bob = lerp(base.bob, 0, k);
      pose.squashY = lerp(base.squashY, 1, k);
      pose.squashX = lerp(base.squashX, tgt.squashX, k);
      pose.lean = lerp(base.lean, tgt.lean, k);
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
      // Pose de repos pleine par élément (REST_POSES) + micro-mouvement
      // d'identité. La signature d'état ci-dessous est amortie (0,3) :
      // elle renforce sans déformer la posture dessinée.
      const rest = restPoseOf(f.element, time, seed);
      pose.bob = rest.bob; pose.roll = rest.roll;
      pose.squashX = rest.squashX; pose.squashY = rest.squashY;
      pose.lean = rest.lean;
      pose.hip = rest.hip; pose.chest = rest.chest; pose.head = rest.head;
      pose.armF = rest.armF; pose.armB = rest.armB;
      pose.legF = rest.legF; pose.legB = rest.legB;
      pose.toeF = rest.toeF; pose.heelF = rest.heelF;
      pose.toeB = rest.toeB; pose.heelB = rest.heelB;
      applyLanding();
      break;
    }
  }
  // Posture élémentaire : déjà incarnée dans la pose de repos, donc
  // nulle en idle, progressive pendant l'accroupissement (continuité
  // à k=0), pleine dans les autres états comme avant.
  applyElementPosture(pose, f, time, pose.crouchK,
    state === 'idle' ? 0 : state === 'crouch' ? pose.crouchK : 1);
  // Vague 3 : multiplication par le MotionProfile de l'élément. Coups :
  // keyframe tracks + lags ; états : signature propre. Course/saut/chute
  // sont traités dans refinePoseV3 (la démarche y écrase la pose brute).
  if (state === 'attack' || state === 'special' || state === 'ult' ||
      state === 'grab' || state === 'throw') {
    applyAttackProfile(pose, f, anim, state);
  } else if (state === 'idle' || state === 'shield') {
    // Repos : signature amortie, la pose pleine porte l'identité.
    applyStateSignature(pose, f, time, state, state === 'shield' ? 1.15 : 0.3);
  } else if (state === 'hurt') {
    const speedK = clamp(Math.hypot(vx, vy) / 700, 0.35, 1.35);
    applyStateSignature(pose, f, time, state, speedK);
  } else if (state === 'grabbed') {
    applyStateSignature(pose, f, time, state, 0.9);
  } else if (state === 'crouch') {
    // Accroupi : signature amortie, tête alignée sur la hurtbox 54 px.
    // Échelle continue depuis le repos (0,3 à k=0, comme l'idle).
    const sigPose = { ...pose, hip: [...pose.hip], chest: [...pose.chest], head: [...pose.head] };
    applyStateSignature(pose, f, time, state, lerp(0.3, 0.32, pose.crouchK));
    pose.head[1] = lerp(pose.head[1], sigPose.head[1], pose.crouchK);
    pose.chest[1] = lerp(pose.chest[1], sigPose.chest[1], pose.crouchK);
  } else if (state === 'dead') {
    applyStateSignature(pose, f, time, state, 0.5);
  }
  return pose;
}

// Bras bâton (ordre Wez 2026-12-27, après verdict « goofy » sur la
// masse fuselée à contour papier) : DEUX segments droits
// épaule->coude->main, épaisseur quasi constante (avant-bras 0,9x),
// extrémités rondes simples, coude = angle net des deux segments.
// Aucun contour blanc, aucun pincement, aucune main ovale, aucune
// compensation zoom : la géométrie d'hier (f92896a, traits ronds
// 5,2/4,8 px) adaptée au papier noir plein. Seules les coordonnées
// de pose (inchangées) portent le mouvement. opts.edge = flash
// victime uniquement : liseré d'encre sous le bâton crème, 1-2 frames.
const HEAD_D = 28;
function drawArm(ctx, pts, coreColor, width, opts = {}) {
  const [root, elbow, hand] = pts;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const seg = (a, b, w, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  };
  if (opts.edge) {
    seg(root, elbow, width + 2.6, opts.edge);
    seg(elbow, hand, width * 0.9 + 2.6, opts.edge);
  }
  seg(root, elbow, width, coreColor);
  seg(elbow, hand, width * 0.9, coreColor);
  ctx.restore();
}
// Fantôme (smear, esquive, traînée) : jambe fuselée pleine, bras en
// bâton comme le membre réel (jamais une masse fuselée fantôme).
function drawGhostLimb(ctx, pts, color, width, arm = false) {
  if (arm && pts.length === 3) { drawArm(ctx, pts, color, width); return; }
  const n = pts.length;
  const widths = pts.map((_, i) => width * lerp(1, 0.7, n > 1 ? i / (n - 1) : 0));
  solidLimb(ctx, pts, widths, color);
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
    // Pied semelle orientée : l'axe talon->pointe EST la semelle, la
    // masse du pied monte du côté de la cheville (jamais sous l'axe,
    // donc jamais sous le sol en appui), pointe arrondie large dans
    // l'axe du tibia en coup de pied, talon court. Remplace l'ancien
    // membre fuselé centré sur la semelle (moitié sous le sol, pointe
    // prolongée en goutte).
    const ankleW = widths[n - 1];
    const heel = opts.foot.heel, toe = opts.foot.toe;
    let ux = toe[0] - heel[0], uy = toe[1] - heel[1];
    const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    let nx = -uy, ny = ux;
    if ((end[0] - heel[0]) * nx + (end[1] - heel[1]) * ny < 0) { nx = -nx; ny = -ny; }
    const hTop = ankleW * 1.02, tTop = ankleW * 0.52;
    const instep = [lerp(heel[0], toe[0], 0.42) + nx * hTop,
      lerp(heel[1], toe[1], 0.42) + ny * hTop];
    ctx.beginPath();
    ctx.moveTo(heel[0], heel[1]);
    ctx.lineTo(toe[0], toe[1]);
    ctx.quadraticCurveTo(toe[0] + ux * ankleW * 0.34 + nx * tTop * 0.55,
      toe[1] + uy * ankleW * 0.34 + ny * tTop * 0.55,
      toe[0] - ux * ankleW * 0.18 + nx * tTop,
      toe[1] - uy * ankleW * 0.18 + ny * tTop);
    ctx.quadraticCurveTo(instep[0], instep[1],
      heel[0] + nx * hTop * 0.92, heel[1] + ny * hTop * 0.92);
    ctx.quadraticCurveTo(heel[0] - ux * ankleW * 0.30 + nx * hTop * 0.45,
      heel[1] - uy * ankleW * 0.30 + ny * hTop * 0.45,
      heel[0], heel[1]);
    ctx.closePath();
    ctx.fillStyle = coreColor;
    ctx.fill();
    if (opts.edge) {
      ctx.strokeStyle = opts.edge;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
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
// φ=0 le pied avant se pose devant, le bras avant est derrière.
// Opposition stricte : s = -cos(φ) pour le bras avant, +cos(φ) pour
// l'arrière, jamais les deux mains du même côté du torse.
// Géométrie par angles (capture Air : l'ancienne cible main à ~7 px
// de l'épaule repliait l'IK en moignon absorbé par le torse) :
// segments fixes haut 18,2 + avant-bras 16,4 = 34,6 px = 1,24 D,
// angle d'épaule asymétrique (avant ~+34°, arrière ~-66° à pleine
// course, ~100° de course totale), angle d'avant-bras tel que le
// coude reste plié 75-115° aux trois temps (main joue devant,
// avant-bras horizontal au passage, main poche derrière la hanche),
// jamais tendu. Coudes et poignets sortent du contour du torse aux
// extrêmes (0,15-0,25 D) ; au passage, le contour papier sépare.
// Style par élément : amplitude et flexion propres (feu pompe, eau
// ondule, terre bas et lourd, air ouvert, foudre claque, glace
// rigide mais balancé quand même : aucun élément sans bras lisibles).
const ARM_SWING_STYLE = {
  feu:    { amp: 1.05, bend: 1.55 },
  eau:    { amp: 0.95, bend: 1.50 },
  terre:  { amp: 0.72, bend: 1.20 },
  air:    { amp: 1.00, bend: 1.50 },
  foudre: { amp: 1.12, bend: 1.25 },
  glace:  { amp: 0.62, bend: 1.05 },
};
function counterSwingArms(pose, phase, speedK, element) {
  const style = ARM_SWING_STYLE[element] || { amp: 1, bend: 1.4 };
  const swingK = (0.45 + 0.55 * clamp(speedK, 0, 1)) * style.amp;
  // Déviation du coude (angle intérieur = 180 - déviation) : ~92-108°
  // en course pour feu/eau/air, plus ouvert pour terre/glace rigides,
  // jamais tendu même main derrière. Bras bas en marche.
  const bendDev = (0.72 + style.bend * 0.52) * lerp(0.78, 1, clamp(speedK, 0, 1));
  const wave = element === 'eau' ? Math.sin(phase) * 0.10 : 0;
  // Attaches asymétriques : épaule avant avancée et haute, épaule
  // arrière reculée et basse — deux lignes distinctes dès la racine.
  const shF = [pose.chest[0] + 2.6, pose.chest[1] + 2.2];
  const shB = [pose.chest[0] - 3.2, pose.chest[1] + 4.6];
  const arm = (sh, s, lenK, waveSign) => {
    // Angle du haut du bras depuis la verticale descendante.
    const alpha = (s >= 0 ? 0.60 : 1.15) * s * swingK;
    // Angle de l'avant-bras = angle d'épaule + déviation du coude :
    // main joue devant, avant-bras horizontal au passage, main
    // poche derrière la hanche, coude plié aux trois temps.
    const beta = alpha + bendDev
      - 0.28 * Math.max(0, -s) * Math.max(0, -s)
      + wave * waveSign;
    const upper = 18.2 * lenK, fore = 16.4 * lenK;
    const elbow = [sh[0] + Math.sin(alpha - 0.08) * upper,
      sh[1] + Math.cos(alpha - 0.08) * upper];
    const hand = [elbow[0] + Math.sin(beta) * fore,
      elbow[1] + Math.cos(beta) * fore];
    return [sh, elbow, hand];
  };
  const c = Math.cos(phase);
  return {
    armF: arm(shF, -c, 1, 1),
    armB: arm(shB, c, 0.96, -1),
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
// Amplitude respiratoire par identité : glace quasi figée, terre
// lourde et lente, eau/air souples. Bornée : jamais goofy.
const BREATH_AMP = { feu: 0.8, eau: 1.0, terre: 0.45, air: 0.9, foudre: 0.55, glace: 0.25 };

// Écart bras/torse minimal (garde et course) : la main cible, puis
// le coude après IK, sont repoussés hors de l'axe du torse jusqu'à
// un écart de surface de 0,02 D seulement. C'est le contour papier
// qui sépare le bras du torse, pas le vide. Le côté de poussée est
// lu sur le point lui-même (sideSign 0 = automatique) : en course
// chaque bras alterne avant/arrière, l'ancien côté fixe par bras
// repoussait la main arrière vers le torse à mi-cycle. Purement
// visuel : cibles de pose seulement, gameplay inchangé.
function armClearancePush(pose, pt, sideSign, thick, maxPush) {
  const A = pose.hip, B = pose.chest;
  const abx = B[0] - A[0], aby = B[1] - A[1];
  const abLen2 = abx * abx + aby * aby || 1;
  const k = clamp(((pt[0] - A[0]) * abx + (pt[1] - A[1]) * aby) / abLen2, 0, 1);
  const cx = A[0] + abx * k, cy = A[1] + aby * k;
  let dx = pt[0] - cx, dy = pt[1] - cy;
  let dist = Math.hypot(dx, dy);
  if (!sideSign) sideSign = dx >= 0 ? 1 : -1;
  // Demi-largeur torse (~7,2*thick) + demi-bras (~3) + écart 0,02 D.
  const minDist = 7.2 * thick + 3.0 + 0.02 * HEAD_D;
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
      pose.armSwing = { phase, speedK };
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
        { noFeet: true, noBob: true, noSquash: true, armScale: 0.35 });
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
    const ampBr = ((state === 'attack' || state === 'special' || state === 'run') ? 0.35
      : state === 'crouch' ? 0.4 : 1) // accroupi : tête alignée hurtbox, mains au sol
      * (BREATH_AMP[f.element] ?? 1);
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
  if (state === 'run' && pose.armSwing) {
    // Course : bras recalculés par angles sur le torse final
    // (signature comprise). Ni IK ni dégagement ni lissage de coude :
    // ils déformaient les segments (26-44 px mesurés) et cassaient
    // l'opposition. Longueurs et angle de coude exacts par construction.
    const arms = counterSwingArms(pose, pose.armSwing.phase,
      pose.armSwing.speedK, f.element);
    pose.armF = arms.armF;
    pose.armB = arms.armB;
    pose.armF[2][1] += Math.sin(cache.breathPhase + seedPhase(f)) * 0.5;
    pose.armB[2][1] -= Math.sin(cache.breathPhase + seedPhase(f)) * 0.5;
  } else if (state !== 'dodge' && state !== 'dead') {
    const thick = bodyOf(f.element).thick;
    pose.armF[0] = [pose.armF[0][0] + 1.3, pose.armF[0][1] + 0.5];
    pose.armB[0] = [pose.armB[0][0] - 1.3, pose.armB[0][1] + 1.9];
    const guardOrRun = state === 'idle' || state === 'run';
    if (guardOrRun) {
      pose.armF[2] = armClearancePush(pose, pose.armF[2], 0, thick, 3);
      pose.armB[2] = armClearancePush(pose, pose.armB[2], 0, thick, 3);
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
          const maxStep = 3.5 + 180 * dt; // suit le balancement, anti-pop seulement
          const dx = elbow[0] - prev[0], dy = elbow[1] - prev[1];
          const len = Math.hypot(dx, dy);
          if (len > maxStep) {
            pose[key][1] = [prev[0] + dx / len * maxStep,
              prev[1] + dy / len * maxStep];
          }
        }
      }
      pose.armF[1] = armClearancePush(pose, pose.armF[1], 0, thick, 3);
      pose.armB[1] = armClearancePush(pose, pose.armB[1], 0, thick, 3);
      cache.elbowSmooth.armF = [...pose.armF[1]];
      cache.elbowSmooth.armB = [...pose.armB[1]];
      pose.armF[2] = armClearancePush(pose, pose.armF[2], 0, thick, 2.5);
      pose.armB[2] = armClearancePush(pose, pose.armB[2], 0, thick, 2.5);
    } else {
      pose.armF = ikLimb(pose.armF, [-0.45, 1], null, 0.97, prevF);
      pose.armB = ikLimb(pose.armB, [-0.45, 1], null, 0.97, prevB);
    }
  }
  // Ledge hang : f.ledge truthy ou f.state === 'ledge', f.ledge.side
  // signe monde du bord (+1 bord à droite, moteur : hang à 24 px hors
  // bord, pieds 52 px sous le dessus). Les mains sont AU bord, pas en
  // l'air : en local (dir = vers l'arène), le point du bord vaut
  // (+24, -52) depuis la position suspendue — main avant exactement
  // dessus, main arrière décalée sur la face latérale (+20, -50).
  // Corps suspendu compact sous les mains (tête -68, soit 10 px sous
  // le haut de hurtbox -92 : la tête ne flotte plus au-dessus du
  // dessus), coudes pliés ~90° intérieur, jambes pendantes pliées,
  // balancement lent. Appliqué en dernier : ni la démarche ni l'IK
  // ne l'écrasent, le blend d'état interpole depuis la chute.
  if (f.ledge || state === 'ledge') {
    const side = num(f.ledge?.side ?? f.ledgeSide, -facing) < 0 ? -1 : 1;
    const dir = -side * facing; // bord vers l'arène, en local (+x = regard)
    const sway = Math.sin(num(f.ledge?.time ?? f.stateTime, 0) * 2.2) * 1.6;
    pose.hip = [-dir * 2 + sway * 0.4, -36];
    pose.chest = [dir * 1 + sway * 0.2, -54];
    pose.head = [dir * 3, -68];
    pose.armF = [[dir * 3, -56], [dir * 16, -64], [dir * 24, -52]];
    pose.armB = [[dir * 1, -54], [dir * 12, -62], [dir * 20, -50]];
    pose.legF = [[0, -36], [7, -20], [4, -4]];
    pose.legB = [[-2, -36], [-6, -21], [-10, -8]];
    pose.toeF = [10, -3]; pose.heelF = [1, -5];
    pose.toeB = [-4, -7]; pose.heelB = [-13, -9];
    pose.lean = dir * 0.05;
    pose.bob = 0;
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
  BLAST, CROUCH_POSES, REST_POSES, restPoseOf, MOTION_PROFILES, motionProfileOf, archetypeOf,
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
function applyElementPosture(pose, f, time, crouchK = 0, scale = 1) {
  if (scale <= 0) return pose;
  const vK = (1 - clamp(crouchK, 0, 1) * 0.85) * scale;
  switch (f.element) {
    case 'feu': // penché en avant, agressif, garde haute vive
      pose.lean += 0.05 * scale; pose.chest[0] += 3 * scale; pose.head[0] += 2 * scale;
      break;
    case 'eau': // souple, ondulation lente
      pose.bob += Math.sin(time * 2.6 + seedPhase(f)) * 1.1 * vK;
      pose.lean -= 0.012 * scale;
      break;
    case 'terre': // massif, bas sur les appuis, garde basse ancrée
      pose.squashX *= 1 + 0.07 * scale; pose.hip[1] += 3 * vK; pose.chest[1] += 2 * vK;
      pose.lean -= 0.02 * scale;
      break;
    case 'air': // léger, presque en lévitation, garde ouverte
      pose.squashX *= 1 - 0.07 * scale; pose.bob -= 2.2 * vK; pose.lean += 0.025 * scale;
      break;
    case 'foudre': // tendu, prêt à partir
      pose.lean += 0.022 * scale; pose.head[0] += 1.5 * scale;
      break;
    case 'glace': // droit, haut, impassible, garde symétrique
      pose.lean -= 0.03 * scale; pose.head[1] -= 2 * vK; pose.chest[1] -= 1.5 * vK;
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
    // Aile derrière le bras arrière (dessinée avant les bras, le bras
    // gris passe devant) : attache à l'omoplate, lobes réduits
    // (pointe à -21 au lieu de -27), couloir papier ~0,15 D entre
    // aile et dos/bras, contour fin, battement retardé d'1-2 frames
    // et déphasé par lobe. Elle ne remplit plus le dos.
    const wx = chest[0] - facing * 7;
    const wy = chest[1] - 2;
    for (let i = 0; i < 3; i++) {
      const flap = Math.sin((t - 0.025) * 7 - i * 0.55) * 3;
      const len = 21 - i * 3.5;
      ctx.beginPath();
      ctx.moveTo(wx, wy + i * 4.5);
      ctx.quadraticCurveTo(wx - facing * (len * 0.62), wy - 8 + i * 6 + flap,
        wx - facing * len, wy + i * 7 + flap);
      ctx.quadraticCurveTo(wx - facing * 8, wy + 5.5 + i * 4.5, wx, wy + 5 + i * 4.5);
      ctx.closePath();
      // Aile teintée translucide (correction Gemini) : opacité
      // réduite et trait teinté, plus de halo blanc épais ni de
      // masse pleine qui rivalise avec le bras gris et le torse.
      ctx.fillStyle = rgba(cols.color, 0.52);
      ctx.fill();
      ctx.strokeStyle = rgba(mix(cols.color, INK, 0.3), 0.78);
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // Nervure interne teintée, même opacité contenue.
      ctx.strokeStyle = rgba(cols.color2, 0.55);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(wx - facing * 3, wy + 2 + i * 4.5);
      ctx.quadraticCurveTo(wx - facing * (len * 0.55), wy - 3 + i * 6 + flap,
        wx - facing * (len - 3), wy + i * 7 + flap);
      ctx.stroke();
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
    ctx.moveTo(bx + facing * 5, by - 17);
    ctx.lineTo(bx - facing * 14, by - 24);
    ctx.lineTo(bx - facing * 20, by - 2);
    ctx.lineTo(bx - facing * 12, by + 19);
    ctx.lineTo(bx + facing * 6, by + 14);
    ctx.closePath();
    outlined(INK);
    ctx.strokeStyle = cols.color;
    ctx.lineWidth = 2;
    line(ctx, bx - facing * 12, by - 14, bx - facing * 5, by + 10);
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
        [5.5, 4.4, 1.6], rgba(i ? cols.color : cols.color2, 0.72), rgba(mix(cols.color, INK, 0.3), 0.65));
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
    ctx.moveTo(cx - 9.6, cy + 4.8);
    ctx.lineTo(cx - 6, cy - 6);
    ctx.lineTo(cx + 3.6, cy - 9);
    ctx.lineTo(cx + 10.2, cy - 1.2);
    ctx.lineTo(cx + 7.2, cy + 6);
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
    ctx.strokeStyle = `rgba(18,61,120,${0.34 - i * 0.07})`;
    ctx.lineWidth = 6.5 - i * 1.1;
    line(ctx, hip[0] + off, hip[1], head[0] + off, head[1]);
    ctx.beginPath();
    ctx.arc(head[0] + off, head[1], 11 - i * 1.4, 0, TAU);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(18,61,120,0.85)';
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
    const grad = rgba('#57bfe6', 0.29); // aplat deux tons
    ctx.fillStyle = grad;
    ctx.strokeStyle = 'rgba(18,61,120,0.75)';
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
    // Barres de cage : verticales + deux horizontales, gel visible.
    ctx.strokeStyle = 'rgba(20,60,90,0.92)';
    ctx.lineWidth = 3.4;
    for (const dx of [-20, -7, 7, 20]) line(ctx, x + dx, y - 104, x + dx, y);
    line(ctx, x - 26, y - 78, x + 26, y - 78);
    line(ctx, x - 27, y - 34, x + 27, y - 34);
    ctx.strokeStyle = rgba(CREAM, 0.9);
    ctx.lineWidth = 1.6;
    for (const dx of [-20, -7, 7, 20]) line(ctx, x + dx - 2, y - 104, x + dx - 2, y);
    // Éclats de givre au sommet.
    ctx.fillStyle = rgba('#b9ecff', 0.95);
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
      ctx.fillStyle = `rgba(18,61,120,${0.85 * (1 - phase)})`;
      ctx.beginPath();
      ctx.ellipse(dx, dy, 2.2, 3.6, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  if (num(f.marked, 0) > 0) {
    // Marqué : quatre crochets brisés autour du corps + éclair plein
    // au-dessus de la tête. Aucun anneau fermé, lisible en silhouette.
    ctx.save();
    const colsM = colorsOf({ element: 'foudre' });
    const pulseM = 1 + Math.sin(t * 12) * 0.06;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const cx = x + sx * 34 * pulseM, cy = y - 52 + sy * 46 * pulseM;
      ctx.strokeStyle = rgba(INK, 0.9);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(cx - sx * 15, cy);
      ctx.lineTo(cx - sx * 4, cy + sy * 5);
      ctx.lineTo(cx, cy + sy * 16);
      ctx.stroke();
      ctx.strokeStyle = rgba(colsM.color, 0.98);
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    grammarMark(ctx, 'foudre', x, head[1] - 30, Math.PI / 2, 20,
      colsM, 0.98, t, 171);
    const totalM = Math.max(0.1, num(f.markedTotal, f.marked));
    const fracM = clamp(num(f.marked, 0) / totalM, 0, 1);
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = rgba(i / 5 < fracM ? colsM.color : colsM.color2,
        i / 5 < fracM ? 0.98 : 0.3);
      ctx.beginPath();
      ctx.arc(x + (i - 2) * 11, head[1] - 52, 3.4, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(INK, 0.75);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }
  if (num(f.freezeGauge, 0) > 0 && frozen <= 0) {
    // Jauge de gel sur le corps : cristaux qui montent des pieds,
    // nombre proportionnel à la jauge (100 = gel).
    ctx.save();
    const colsG = colorsOf({ element: 'glace' });
    const nG = Math.max(1, Math.round(clamp(f.freezeGauge, 0, 100) / 20));
    for (let i = 0; i < nG; i++) {
      grammarMark(ctx, 'glace', x + (i - (nG - 1) / 2) * 13,
        y - 8 - (i % 2) * 7, -Math.PI / 2, 11 + i * 1.5,
        colsG, 0.95, t, 181 + i);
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
  const rx = lerp(28, 13, k);
  const a = alpha * lerp(0.42, 0.13, k);
  if (a < 0.015) return;
  const sx = x + plat.height * 0.07; // lumière légèrement décalée
  ctx.save();
  for (const [scale, mul] of [[1.35, 0.45], [1, 0.75], [0.68, 1]]) {
    ctx.fillStyle = `rgba(19,18,16,${a * mul})`;
    ctx.beginPath();
    ctx.ellipse(sx, plat.top + 2.5, rx * scale, rx * 0.22 * scale, 0, 0, TAU);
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
  cache.tailAge = 0;
  // Pose initiale en arc régulier à segments exacts : l'ancien
  // i*i créait une pliure visible dès t=0,3 s (correction Gemini).
  cache.tails = segLens.map((seg, ti) => {
    const pts = [{ x: ax, y: ay + ti * 1.5, px: ax, py: ay + ti * 1.5 }];
    let x = ax, y = ay + ti * 1.5;
    for (let i = 1; i <= 4; i++) {
      const ang = 0.34 + ti * 0.10 + (i - 1) * 0.055;
      x -= facing * Math.cos(ang) * seg;
      y += Math.sin(ang) * seg;
      pts.push({ x, y, px: x, py: y });
    }
    return pts;
  });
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
    cache.tailAge = (cache.tailAge || 0) + dt;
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
          // Force horizontale bornée : les pans flottent en diagonale
          // arrière-bas, plus en lance horizontale qui fusionne avec
          // la crête et masque le dos (capture Air).
          const accX = -axFighter * 0.42 - vx * 1.35 * tail.wind - facing * 820 * tail.wind;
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
          // Rigidité de pliure : chaque point intérieur est ramené
          // vers le milieu de ses voisins, fort pendant la première
          // demi-seconde (pliure t=0,3 s), souple ensuite pour
          // garder le flottement Verlet en mouvement.
          const stiff = (cache.tailAge || 0) < 0.6 ? 0.42 : 0.18;
          for (let i = 1; i < tailPts.length - 1; i++) {
            const a = tailPts[i - 1], b = tailPts[i], c = tailPts[i + 1];
            b.x += ((a.x + c.x) / 2 - b.x) * stiff;
            b.y += ((a.y + c.y) / 2 - b.y) * stiff;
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

// Ressources de phase aérienne (étape 2/4) : 4 pips sous les pieds,
// formes distinctes lisibles sans la couleur — cercle = double saut,
// losange = esquive aérienne, triangle = récupération (spécial haut),
// chevron = mouvement aérien (flottaison/dash/décrochage). Plein =
// disponible, creux gris = dépensé. En l'air seulement, jamais en
// aperçu ni suspendu au bord (ressources rechargées là-bas).
function drawAirResources(ctx, f, center, cols, accent) {
  if (f.onGround || f.ledge || f.dead || f.preview) return;
  const res = [
    { left: num(f.jumpsLeft, 1), shape: 'circle' },
    { left: num(f.airDodgeLeft, 1), shape: 'diamond' },
    { left: num(f.recoveryLeft, 1), shape: 'triangle' },
    { left: num(f.airMoveLeft, 1), shape: 'chevron' },
  ];
  const cy = center[1] + 64; // pieds (center = y-46) + 18
  ctx.save();
  ctx.lineJoin = 'round';
  res.forEach((r, i) => {
    const cx = center[0] + (i - 1.5) * 18;
    const on = r.left > 0;
    ctx.beginPath();
    if (r.shape === 'circle') ctx.arc(cx, cy, 5.5, 0, TAU);
    else if (r.shape === 'diamond') {
      ctx.moveTo(cx, cy - 7); ctx.lineTo(cx + 5.5, cy);
      ctx.lineTo(cx, cy + 7); ctx.lineTo(cx - 5.5, cy); ctx.closePath();
    } else if (r.shape === 'triangle') {
      ctx.moveTo(cx, cy - 7); ctx.lineTo(cx + 6.5, cy + 5.5);
      ctx.lineTo(cx - 6.5, cy + 5.5); ctx.closePath();
    } else {
      ctx.moveTo(cx - 6.5, cy + 4); ctx.lineTo(cx, cy - 5);
      ctx.lineTo(cx + 6.5, cy + 4); ctx.lineTo(cx + 6.5, cy + 7.5);
      ctx.lineTo(cx, cy - 1.5); ctx.lineTo(cx - 6.5, cy + 7.5);
      ctx.closePath();
    }
    if (on) {
      ctx.fillStyle = rgba(cols.color, 0.95);
      ctx.fill();
      ctx.strokeStyle = 'rgba(19,18,16,0.9)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(120,128,140,0.75)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  });
  // Chute rapide engagée : trois traînées verticales au-dessus du
  // corps, l'engagement (et le lag majoré au sol) se lit de loin.
  if (f.fastFalling && num(f.vy, 0) > 200) {
    ctx.strokeStyle = rgba(accent, 0.75);
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    for (const dx of [-20, 0, 20]) {
      line(ctx, center[0] + dx, center[1] - 86,
        center[0] + dx, center[1] - 58);
    }
  }
  ctx.restore();
}

// Bouclier par élément (vague 3) : feu dôme de flammes, eau bulle, terre
// mur de pierre, air sphère de vent, foudre champ statique zigzag, glace
// dôme cristal facetté. Même rayon moteur (shieldHp), seule la forme change.
function drawShieldShape(ctx, element, center, r, facing, cols, t) {
  ctx.save();
  ctx.lineJoin = 'round';
  // Forme code par grammaire derrière la frontière pleine
  // (rayon moteur inchangé, forme = fonction, corps visible).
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
function drawGrabFx(ctx, element, hand, facing, cols, t, active, range = 58) {
  ctx.save();
  ctx.lineJoin = 'round';
  // Portée exacte du grab : un trait de grammaire de la main au bord
  // de saisie + un tick vertical au bord. Aucun arc de cercle : il se
  // confondait avec le front de dash et le bouclier.
  if (element === 'eau') {
    // Ruban S qui enroule la cible, boucle au bout de la portée.
    grammarPath(ctx, element,
      [hand, [hand[0] + facing * range * 0.35, hand[1] - 18],
       [hand[0] + facing * range * 0.7, hand[1] + 12],
       [hand[0] + facing * range, hand[1] - 8]],
      cols, active ? 0.95 : 0.6, 4.6, t, 7);
    ctx.strokeStyle = rgba(cols.color, active ? 0.9 : 0.55);
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.ellipse(hand[0] + facing * range, hand[1] - 6, 13, 18, 0.3, 0, TAU);
    ctx.stroke();
  } else if (element === 'feu') {
    grammarPath(ctx, element,
      [hand, [hand[0] + facing * range * 0.55, hand[1] - 10],
       [hand[0] + facing * range, hand[1] - 2]],
      cols, active ? 0.9 : 0.55, 4, t, 7);
  } else {
    grammarPath(ctx, element,
      [hand, [hand[0] + facing * range * 0.55, hand[1] - 4],
       [hand[0] + facing * range, hand[1]]],
      cols, active ? 0.9 : 0.55, 3.2, t, 7);
    grammarMark(ctx, element, hand[0] + facing * range, hand[1],
      facing > 0 ? 0 : Math.PI, active ? 13 : 10, cols,
      active ? 0.9 : 0.55, t, 67);
  }
  grammarMark(ctx, element, hand[0] + facing * 14, hand[1],
    facing > 0 ? 0 : Math.PI, active ? 15 : 11, cols, active ? 0.95 : 0.6, t, 7);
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
    ctx.strokeStyle = rgba(CREAM, a);
    ctx.lineWidth = 2.6;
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
    // Aspiration vers la main : chevrons ouverts, aucun anneau.
    for (let i = 0; i < 3; i++) {
      grammarMark(ctx, 'air', hand[0] + facing * (20 + i * 16),
        hand[1] + (i - 1) * 7, facing > 0 ? Math.PI : 0,
        13 - i * 2, cols, a * (0.95 - i * 0.2), t, 61 + i);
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
  // Traînée de grammaire derrière le corps, opposée au déplacement.
  grammarPath(ctx, element,
    [[center[0] - dirX * 96, center[1] + 16], [center[0] - dirX * 52, center[1] - 6],
     [center[0] - dirX * 14, center[1] + 8]],
    cols, 0.55 * fade, 5, t, 3);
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
    // Marque de grammaire derrière le corps, jamais d'image agrandie.
    grammarMark(ctx, spawn.element, x, y - 46, -Math.PI / 2, 34,
      cols, 0.4 * spawn.fxAlpha, t, seed);
    ctx.globalAlpha = spawn.fxAlpha;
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


// Paliers d'intensité du smear (jab, moyen, lourd, spécial, ultime) :
// épaisseur, alpha et spark croissent, mais la PORTÉE vient toujours
// de la boîte moteur du coup (f.attack.def.box) ou du swoosh de pose
// pour les spéciaux sans boîte — jamais d'un balayage étendu ni d'une
// image agrandie. Le bord externe dessiné est le bord de la hitbox.
const SMEAR_TIERS = [
  { thick: 0.8, fillAlpha: 0.26, glyphs: 3, glyphSize: 5.5, spark: 16 },
  { thick: 1.0, fillAlpha: 0.28, glyphs: 4, glyphSize: 6.5, spark: 20 },
  { thick: 1.2, fillAlpha: 0.30, glyphs: 5, glyphSize: 8, spark: 26 },
  { thick: 1.35, fillAlpha: 0.30, glyphs: 6, glyphSize: 9, spark: 32 },
  { thick: 1.5, fillAlpha: 0.30, glyphs: 7, glyphSize: 11, spark: 40 },
];
function attackTierOf(anim, state) {
  if (state === 'ult') return 4;
  if (state === 'special') return 3;
  if (state === 'grab' || state === 'throw') return 1;
  const total = num(anim && anim.total, 0.3);
  return total <= 0.34 ? 0 : total <= 0.50 ? 1 : 2;
}

// Boîte de mêlée monde depuis la définition moteur (lecture seule) :
// même géométrie que meleeBoxGeometry côté game.js. dirClass dit où
// frappe le coup : forward / back / up / low / dive.
function meleeBoxWorld(f) {
  const at = f && f.attack;
  const def = at && at.def;
  if (!def) return null;
  const facing = f.facing < 0 ? -1 : 1;
  if (Array.isArray(def.box)) {
    const [bx, by, bw, bh] = def.box;
    const x = facing > 0 ? f.x + bx : f.x - bx - bw;
    const y = f.y + by;
    let dirClass = 'forward';
    if (def.diveVel) dirClass = 'dive';
    else if (by <= -120) dirClass = 'up';
    else if (bx + bw <= 2) dirClass = 'back';
    else if (by >= -52) dirClass = 'low';
    return { x, y, w: bw, h: bh, dirClass, facing };
  }
  if (def.noHit) return null;
  if (at.dashHit || def.kind === 'dash' || def.kind === 'doubleDash') {
    return {
      x: facing > 0 ? f.x - 6 : f.x - 54, y: f.y - 92, w: 60, h: 92,
      dirClass: 'dash', facing,
    };
  }
  return null;
}

// Point du bord dangereux et direction du coup, depuis la boîte.
function strikeEdge(box) {
  if (!box) return null;
  const { x, y, w, h, dirClass, facing } = box;
  if (dirClass === 'up') return { tip: [x + w / 2, y], angle: -Math.PI / 2 };
  if (dirClass === 'dive') return { tip: [x + w / 2, y + h], angle: Math.PI / 2 };
  if (dirClass === 'back') {
    return { tip: [facing > 0 ? x : x + w, y + h / 2], angle: facing > 0 ? Math.PI : 0 };
  }
  return { tip: [facing > 0 ? x + w : x, y + h / 2], angle: facing > 0 ? 0 : Math.PI };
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

// Anticipation dans le startup existant (aucune latence ajoutée) :
// la matière de l'élément converge vers le membre meneur en se
// resserrant, et un coin de direction dit où le coup va frapper.
// Six écritures : éclats diagonaux (feu), rubans S (eau), blocs qui
// montent du sol hanche basse (terre), chevrons rentrants (air),
// zigzags en marches (foudre), lignes droites figées (glace).
function drawAttackAnticipation(ctx, pose, toWorld, facing, cols, element, anim, tier, t, f) {
  // Anticipation dans le startup existant, compacte : une marque de
  // grammaire au membre meneur (<= 30 px) + deux traits courts vers la
  // direction du coup. Rien ne converge depuis un grand rayon, rien
  // ne masque la silhouette ; la pose porte l'anticipation.
  if (!anim || anim.phase !== 'startup') return;
  const lead = pose.leadLimb && pose[pose.leadLimb] ? pose[pose.leadLimb][2] : pose.armF[2];
  const c = toWorld(lead);
  const k = clamp(anim.progress / Math.max(0.01, anim.startFrac), 0, 1);
  const alpha = 0.25 + 0.55 * k;
  const box = f ? meleeBoxWorld(f) : null;
  const edge = strikeEdge(box);
  const dirAngle = edge ? edge.angle : (facing > 0 ? 0 : Math.PI);
  // Cues d'anticipation propres à l'attaque (feu/eau) : la forme
  // annonce le coup précis, pas un coin générique.
  if (f && (element === 'feu' || element === 'eau')) {
    const slot = anim.slot || '';
    const fx0 = num(f.x, c[0]), fy0 = num(f.y, c[1] + 60);
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const A = 0.35 + 0.6 * k;
    if (element === 'feu' && slot === 'jab') {
      // 1 trait court (jab), 2 traits vrillés (cross), arc latéral
      // ample (crochet) : le pas du combo se lit dès l'anticipation.
      if (anim.combo === 2) {
        grammarPath(ctx, 'feu',
          [[c[0] - facing * 26, c[1] + 18], [c[0] - facing * 34, c[1] - 12],
           [c[0] - facing * 8, c[1] - 30]], cols, A, 4.5, t, 21);
      } else {
        const n = anim.combo === 1 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          grammarPath(ctx, 'feu',
            [[c[0] + facing * 8, c[1] - 8 + i * 14],
             [c[0] + facing * (24 + 14 * k), c[1] - 10 + i * 14]],
            cols, A, 3.6, t, 21 + i);
        }
      }
    } else if (element === 'feu' && slot === 'specialUp') {
      // Braises qui convergent SOUS les pieds + chevrons bas :
      // le souffle partira vers le bas, le corps montera.
      for (let i = -2; i <= 2; i++) {
        grammarMark(ctx, 'feu', fx0 + i * 15, fy0 + 4 - Math.abs(i) * 2,
          Math.PI / 2, 6 + 7 * k, cols, A, t, 31 + i);
      }
    } else if (element === 'feu' && slot === 'specialDown') {
      // X de garde devant le torse.
      grammarPath(ctx, 'feu',
        [[fx0 + facing * 16, fy0 - 82], [fx0 + facing * 34, fy0 - 52]],
        cols, A, 4, t, 33);
      grammarPath(ctx, 'feu',
        [[fx0 + facing * 16, fy0 - 52], [fx0 + facing * 34, fy0 - 82]],
        cols, A, 4, t, 34);
    } else if (element === 'feu' && slot === 'ult') {
      // Ailes repliées qui se chargent dans le dos.
      for (const side of [-1, 1]) {
        grammarPath(ctx, 'feu',
          [[fx0 - facing * 10, fy0 - 66],
           [fx0 - facing * (30 + 16 * k), fy0 - 66 + side * 22],
           [fx0 - facing * (44 + 20 * k), fy0 - 60 + side * 30]],
          cols, A, 4.5, t, 35 + side);
      }
    } else if (element === 'eau') {
      const S = (pts, w = 4) => grammarPath(ctx, 'eau', pts, cols, A, w, t, 41);
      if (slot === 'forward') { // fouet enroulé derrière la main
        S([[c[0] - facing * 34, c[1] + 16], [c[0] - facing * 14, c[1] - 14],
           [c[0] + facing * 4, c[1] + 8], [c[0] + facing * 16, c[1] - 8]]);
      } else if (slot === 'up') { // petite boucle basse qui va monter
        const pts = [];
        for (let i = 0; i <= 8; i++) {
          const a = (i / 8) * TAU;
          pts.push([fx0 + Math.cos(a) * 20, fy0 - 96 + Math.sin(a) * 13]);
        }
        S(pts, 4.2);
      } else if (slot === 'airUp') { // gouttes sous les mains écartées
        for (const dx of [-30, -10, 12, 32]) {
          grammarMark(ctx, 'eau', fx0 + dx, fy0 - 92 - Math.abs(dx) * 0.3,
            -Math.PI / 2, 5 + 6 * k, cols, A, t, 43 + dx);
        }
      } else if (slot === 'down') { // S ras du sol vers la cheville
        S([[fx0 + facing * 6, fy0 - 8], [fx0 + facing * 30, fy0 - 20],
           [fx0 + facing * 52, fy0 - 6], [fx0 + facing * 70, fy0 - 16]]);
      } else if (slot === 'specialDown') { // nappe S hauteur jambes
        S([[fx0 - facing * 30, fy0 - 26], [fx0, fy0 - 40],
           [fx0 + facing * 34, fy0 - 24], [fx0 + facing * 62, fy0 - 38]], 5);
      } else if (slot === 'specialNeutral') { // boucle de lasso à la main
        const pts = [];
        for (let i = 0; i <= 8; i++) {
          const a = (i / 8) * TAU;
          pts.push([c[0] + Math.cos(a) * (13 + 5 * k), c[1] - 8 + Math.sin(a) * 10]);
        }
        S(pts, 4.2);
      } else if (slot === 'specialCharged') { // spirale rentrante
        suctionVectors(ctx, 'eau', fx0 + facing * 66, fy0 - 60,
          34 + 18 * k, cols, A, t, true);
      } else if (slot === 'specialForward') { // crête derrière les pieds
        S([[fx0 - facing * 52, fy0 - 4], [fx0 - facing * 30, fy0 - 26],
           [fx0 - facing * 8, fy0 - 6], [fx0 + facing * 14, fy0 - 20]], 5);
      } else if (slot === 'specialUp') { // bulle qui gonfle sous les pieds
        ctx.strokeStyle = rgba(cols.color, A);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(fx0, fy0 + 2, 20 + 22 * k, 9 + 8 * k, 0, 0, TAU);
        ctx.stroke();
      } else if (slot === 'jab') { // paume S courte, alternance
        const side = anim.combo === 1 ? -1 : 1;
        S([[c[0] - facing * 16, c[1] + 12 * side], [c[0] + facing * 6, c[1] - 10 * side],
           [c[0] + facing * 26, c[1] + 6 * side]]);
      } else if (slot === 'air') {
        S([[c[0] - facing * 30, c[1] + 14], [c[0], c[1] - 14],
           [c[0] + facing * 30, c[1] + 10]]);
      } else if (slot === 'airBack') {
        S([[c[0] + facing * 24, c[1] + 12], [c[0] - facing * 4, c[1] - 14],
           [c[0] - facing * 32, c[1] + 8]]);
      } else if (slot === 'airDown') {
        grammarMark(ctx, 'eau', fx0, fy0 - 30, Math.PI / 2, 8 + 8 * k, cols, A, t, 47);
      } else if (slot === 'ult') {
        S([[fx0 - facing * 60, fy0 - 6], [fx0 - facing * 34, fy0 - 34],
           [fx0 - facing * 6, fy0 - 8], [fx0 + facing * 24, fy0 - 28]], 5.5);
      }
    }
    ctx.restore();
    return; // cue spécifique posé, pas de coin générique par-dessus
  }
  if (f && ['air', 'terre', 'foudre', 'glace'].includes(element)) {
    const slot = anim.slot || '';
    const fx0 = num(f.x, c[0]), fy0 = num(f.y, c[1] + 60);
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const A = 0.4 + 0.6 * k;
    const G = (pts, w = 4.2) => grammarPath(ctx, element, pts, cols, A, w, t, 91);
    if (element === 'terre' && slot === 'specialNeutral') {
      const gx = fx0 + facing * (30 + 8 * k);
      ctx.fillStyle = rgba(cols.color, 0.92);
      ctx.strokeStyle = rgba(INK, 0.9); ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(gx, fy0 - 104); ctx.lineTo(gx + facing * 18, fy0 - 88);
      ctx.lineTo(gx + facing * 15, fy0 - 18); ctx.lineTo(gx, fy0 - 4);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = rgba(CREAM, 0.92); ctx.lineWidth = 2;
      line(ctx, gx + facing * 3, fy0 - 100, gx + facing * 16, fy0 - 86);
    } else if (element === 'terre' && slot === 'specialDown') {
      for (const dx of [58, 82, 108]) grammarMark(ctx, 'terre', fx0 + facing * dx, fy0 - 6 - k * 10, -Math.PI / 2, 9 + 8 * k, cols, A, t, 93 + dx);
      G([[fx0 + facing * 48, fy0 - 2], [fx0 + facing * 82, fy0 - 8], [fx0 + facing * 118, fy0 - 2]], 4);
    } else if (element === 'terre' && slot === 'specialCharged') {
      for (let i = 0; i < 3; i++) grammarMark(ctx, 'terre', fx0 + facing * (42 + i * 44), fy0 - 8 - k * (10 + i * 7), -Math.PI / 2, 11 + i * 3, cols, A, t, 95 + i);
    } else if (element === 'air' && slot === 'specialNeutral') {
      for (const dx of [28, 52, 76]) grammarMark(ctx, 'air', fx0 + facing * dx, fy0 - 54, facing > 0 ? 0 : Math.PI, 12 + 6 * k, cols, A, t, 97 + dx);
    } else if (element === 'air' && slot === 'specialForward') {
      G([[fx0 - facing * 44, fy0 - 10], [fx0, fy0 - 26], [fx0 + facing * 58, fy0 - 44]], 5);
    } else if (element === 'air' && slot === 'specialDown') {
      G([[fx0 + facing * 24, fy0 - 42], [fx0 - facing * 18, fy0 - 68], [fx0 - facing * 58, fy0 - 92]], 5);
      grammarMark(ctx, 'air', fx0 - facing * 44, fy0 - 86, Math.atan2(-0.6, -facing), 14, cols, A, t, 99);
    } else if (element === 'air' && slot === 'specialCharged') {
      suctionVectors(ctx, 'air', fx0 + facing * 98, fy0 - 76, 42 + 20 * k, cols, A, t, true);
    } else if (element === 'foudre' && slot === 'specialNeutral') {
      G([[c[0], c[1]], [c[0] + facing * (90 + 160 * k), c[1]]], 4.5);
      grammarMark(ctx, 'foudre', c[0] + facing * (104 + 160 * k), c[1], facing > 0 ? 0 : Math.PI, 15, cols, A, t, 101);
    } else if (element === 'foudre' && slot === 'specialForward') {
      G([[fx0 + facing * 18, fy0 - 62], [fx0 + facing * 82, fy0 - 62]], 4.5);
      G([[fx0 + facing * 108, fy0 - 42], [fx0 + facing * 172, fy0 - 42]], 4.5);
      grammarMark(ctx, 'foudre', fx0 + facing * 95, fy0 - 52, facing > 0 ? 0 : Math.PI, 13, cols, A, t, 103);
    } else if (element === 'foudre' && slot === 'specialUp') {
      G([[fx0, fy0 - 52], [fx0 + facing * 62, fy0 - 112], [fx0 + facing * 128, fy0 - 104]], 4.5);
    } else if (element === 'foudre' && slot === 'specialDown') {
      grammarMark(ctx, 'foudre', fx0 + facing * 40, fy0 - 38, -Math.PI / 2, 18 + 8 * k, cols, A, t, 105);
      G([[fx0 + facing * 14, fy0 - 4], [fx0 + facing * 40, fy0 - 10], [fx0 + facing * 66, fy0 - 4]], 4);
    } else if (element === 'glace' && slot === 'specialCharged') {
      const gx = c[0] + facing * 26, gw = 44, gh = 58;
      ctx.strokeStyle = rgba(cols.color, A); ctx.lineWidth = 3.4;
      for (const fx of [-0.5, -0.17, 0.17, 0.5]) line(ctx, gx + fx * gw, c[1] - gh / 2, gx + fx * gw, c[1] + gh / 2);
      line(ctx, gx - gw / 2, c[1] - gh / 2, gx + gw / 2, c[1] - gh / 2);
      line(ctx, gx - gw / 2, c[1] + gh / 2, gx + gw / 2, c[1] + gh / 2);
    } else if (element === 'glace' && slot === 'specialDown') {
      ctx.fillStyle = rgba(cols.color, 0.30 * A);
      ctx.strokeStyle = rgba(INK, 0.9 * A); ctx.lineWidth = 2.6;
      const px = fx0 + facing * 40 - 185;
      ctx.fillRect(px, fy0 - 7, 370, 9); ctx.strokeRect(px, fy0 - 7, 370, 9);
    } else if (element === 'glace' && slot === 'specialNeutral') {
      G([[c[0], c[1]], [c[0] + facing * (70 + 90 * k), c[1]]], 3.6);
    } else if (element === 'glace' && slot === 'specialForward') {
      ctx.fillStyle = rgba(cols.color, 0.34 * A);
      ctx.strokeStyle = rgba(INK, 0.85 * A); ctx.lineWidth = 2.4;
      ctx.fillRect(fx0 - 70, fy0 - 6, 140, 8); ctx.strokeRect(fx0 - 70, fy0 - 6, 140, 8);
    } else {
      grammarMark(ctx, element, c[0], c[1], dirAngle, 8 + 8 * k, cols, A, t, 107);
    }
    ctx.restore();
    return;
  }
  const ux = Math.cos(dirAngle), uy = Math.sin(dirAngle);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Deux traits de direction courts, ouverts vers la cible.
  const reach = 20 + 16 * k;
  for (const side of [-1, 1]) {
    const a = dirAngle + side * (0.38 - 0.16 * k);
    grammarPath(ctx, element,
      [[c[0] + ux * 6, c[1] + uy * 6],
       [c[0] + Math.cos(a) * reach, c[1] + Math.sin(a) * reach]],
      cols, alpha * 0.8, 2.8, t, side > 0 ? 2 : 5);
  }
  // Terre : deux blocs ancrés au sol sous l'appui, pas une gerbe.
  if (element === 'terre' && f) {
    const groundY = num(f.y, c[1] + 50);
    for (const dx of [-16, 16]) {
      grammarMark(ctx, element, c[0] + dx, groundY - 5 - k * 5,
        -Math.PI / 2, 7 + k * 4, cols, alpha * 0.8, t, dx);
    }
  }
  // Marque au membre meneur, orientée dans le sens du coup.
  grammarMark(ctx, element, c[0] + ux * 8, c[1] + uy * 8, dirAngle,
    6 + 8 * k, cols, alpha, t, 13);
  ctx.restore();
}

// Estoc/ligne : coups dont la forme est une ligne (pointe, lance,
// fouet, rafale, frappe d'arc) plutôt qu'un arc.
const ESTOC_KINDS = new Set([
  'pointecristal', 'lancedclair', 'fouet', 'rafaleconcentree',
  'frappedarc', 'lame', 'eclatfrontal', 'piquepointe',
  'piqurestatique', 'ruban', 'fouetteglisse', 'verrouillage', 'lasso',
]);

// Smear d'attaque procédural, derrière le corps. Archétype selon la
// boîte moteur : arc mêlée (croissant dont le bord externe touche le
// bord de la boîte), estoc/ligne (trait effilé main -> bord avant),
// zone/sol (bande au ras du sol dans la boîte), dash voyageur
// (bouclier de grammaire au bord avant de la boîte de dash),
// plongeon (marque sous les pieds + traînée). Spéciaux sans boîte :
// croissant de pose en grammaire, rayon authored, sans extension.
function drawAttackSmear(ctx, pose, toWorld, facing, cols, element, t, tier = 1, f = null, anim = null) {
  if (anim?.slot === 'grab') return; // saisie : pas d'arc de frappe
  const sw = pose.swoosh;
  const spec = SMEAR_TIERS[clamp(tier, 0, 4)];
  const box = f ? meleeBoxWorld(f) : null;
  const phase = anim ? anim.phase : 'active';
  const swAlpha = sw ? clamp(num(sw.alpha, 0.8), 0, 1)
    : (phase === 'active' && anim?.slot !== 'grab' ? 1 : 0);
  if (swAlpha <= 0.02) return;
  const lead = pose.leadLimb && pose[pose.leadLimb] ? pose[pose.leadLimb][2] : pose.armF[2];
  const hand = toWorld(lead);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (box && box.dirClass === 'dash') {
    // Dash voyageur : front de grammaire au bord avant exact de la
    // boîte de dash (60x92), corps + traînée d'historique derrière.
    const edge = strikeEdge(box);
    grammarMark(ctx, element, edge.tip[0] - facing * 16, box.y + box.h / 2,
      edge.angle, 24 * spec.thick, cols, 0.9 * swAlpha, t, 17);
    if (element !== 'feu' && element !== 'eau') {
      ctx.strokeStyle = rgba(INK, 0.8 * swAlpha);
      ctx.lineWidth = 2.6;
      line(ctx, edge.tip[0], box.y + 6, edge.tip[0], box.y + box.h - 6);
    }
    grammarPath(ctx, element,
      [[box.x + box.w / 2 - facing * 30, box.y + 14],
       [edge.tip[0] - facing * 22, box.y + box.h / 2],
       [box.x + box.w / 2 - facing * 30, box.y + box.h - 14]],
      cols, 0.7 * swAlpha, 4.5, t, 19);
    ctx.restore();
    return;
  }

  if (box && box.dirClass === 'dive' && element === 'eau') {
    const edge = strikeEdge(box);
    for (const side of [-1, 1]) {
      grammarPath(ctx, 'eau',
        [[edge.tip[0], edge.tip[1] - 6],
         [edge.tip[0] + side * 30, edge.tip[1] - 30],
         [edge.tip[0] + side * 58, edge.tip[1] - 12],
         [edge.tip[0] + side * 76, edge.tip[1] - 34]],
        cols, 0.95 * swAlpha, 6, t, 23 + side);
    }
    grammarMark(ctx, 'eau', edge.tip[0], edge.tip[1] - 22,
      Math.PI / 2, 17, cols, 0.95 * swAlpha, t, 25);
    ctx.restore();
    return;
  }
  if (box && box.dirClass === 'dive') {
    // Plongeon : pointe de grammaire sous les pieds, bord bas exact,
    // éclats latéraux à l'impact (eau/terre/air) ou ligne derrière.
    const edge = strikeEdge(box);
    grammarMark(ctx, element, edge.tip[0], edge.tip[1] - box.h * 0.32,
      Math.PI / 2, clamp(box.w * 0.52, 16, 34), cols, 0.95 * swAlpha, t, 23);
    if (element !== 'feu' && element !== 'eau') {
      ctx.strokeStyle = rgba(INK, 0.85 * swAlpha);
      ctx.lineWidth = 2.6;
      line(ctx, box.x, box.y + box.h, box.x + box.w, box.y + box.h);
    }
    grammarPath(ctx, element,
      [[box.x - 8, box.y + box.h], [edge.tip[0], box.y + box.h - 8],
       [box.x + box.w + 8, box.y + box.h]],
      cols, 0.75 * swAlpha, 4, t, 29);
    ctx.restore();
    return;
  }

  if (box && box.dirClass === 'low') {
    // Zone/sol : bande dans la boîte, au ras du sol, jamais à hauteur
    // torse. Bord avant et bord bas = boîte exacte.
    const edge = strikeEdge(box);
    const yMid = box.y + box.h * 0.55;
    const x0 = facing > 0 ? box.x : box.x + box.w;
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      const frac = i / 10;
      pts.push([x0 + (edge.tip[0] - x0) * frac,
        yMid - (element === 'eau'
          ? Math.sin(frac * Math.PI * 2) * box.h * 0.34
          : Math.sin(frac * Math.PI) * box.h * 0.22)]);
    }
    if (element === 'eau') {
      const tip = pts[pts.length - 1];
      pts.push([tip[0] + facing * 10, tip[1] - 12]);
      pts.push([tip[0] - facing * 2, tip[1] - 20]);
    }
    ribbonBand(ctx, pts, box.h * 0.85, box.h * 0.3,
      rgba(cols.color, spec.fillAlpha * swAlpha));
    grammarPath(ctx, element, pts, cols, 0.95 * swAlpha, 4.2, t, 31);
    grammarMark(ctx, element, edge.tip[0] - facing * 12, yMid - 4,
      edge.angle, clamp(box.h * 0.62, 12, 24), cols, 0.95 * swAlpha, t, 37);
    if (element !== 'feu' && element !== 'eau') {
      ctx.strokeStyle = rgba(INK, 0.85 * swAlpha);
      ctx.lineWidth = 2.6;
      line(ctx, edge.tip[0], box.y, edge.tip[0], box.y + box.h);
      line(ctx, box.x, box.y + box.h, box.x + box.w, box.y + box.h);
    }
    ctx.restore();
    return;
  }

  const kind = anim ? anim.kind : '';
  // Eau haut au sol : boucle S FERMÉE au-dessus de la tête qui
  // soulève (≠ éventail). Eau aérienne haut : 5 jets S séparés en
  // éventail, dégroupés, pointes écartées.
  if (element === 'eau' && (kind === 'boucle' || kind === 'eventail')) {
    const cx = f ? num(f.x, hand[0]) : hand[0];
    const cy = (f ? num(f.y, hand[1] + 80) : hand[1] + 80) - 118;
    if (kind === 'boucle') {
      const pts = [];
      for (let i = 0; i <= 14; i++) {
        const a = -Math.PI * 0.35 + (i / 14) * Math.PI * 1.72;
        pts.push([cx + Math.cos(a) * 36, cy + Math.sin(a) * 29 - (i / 14) * 8]);
      }
      ribbonBand(ctx, pts, 13, 13, rgba(cols.color, spec.fillAlpha * swAlpha));
      grammarPath(ctx, 'eau', pts, cols, 0.95 * swAlpha, 5, t, 97);
      grammarMark(ctx, 'eau', cx, cy - 36, -Math.PI / 2, 15, cols, 0.95 * swAlpha, t, 98);
    } else {
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i - 2) * 0.42 * facing;
        const len = 74 - Math.abs(i - 2) * 9;
        const bx = cx + (i - 2) * 13 * facing, by = cy + 26;
        const mx = bx + Math.cos(a) * len * 0.5 - Math.sin(a) * 12;
        const my = by + Math.sin(a) * len * 0.5 + Math.cos(a) * 12;
        const tx = bx + Math.cos(a) * len, ty = by + Math.sin(a) * len;
        grammarPath(ctx, 'eau', [[bx, by], [mx, my], [tx, ty]],
          cols, 0.95 * swAlpha, 5.5, t, 99 + i);
        grammarMark(ctx, 'eau', tx, ty, a, 11, cols, 0.9 * swAlpha, t, 104 + i);
      }
    }
    ctx.restore();
    return;
  }
  if (box && (ESTOC_KINDS.has(kind) || (box.dirClass === 'forward' && box.w / box.h >= 2.2))) {
    // Estoc/ligne : trait effilé de la main au bord avant exact,
    // écrit en grammaire (S du fouet, zigzag de la lance, chevrons
    // de la rafale, facettes droites de la pointe).
    const edge = strikeEdge(box);
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      const frac = i / 10;
      pts.push([hand[0] + (edge.tip[0] - hand[0]) * frac,
        hand[1] + (edge.tip[1] - hand[1]) * frac
          + (element === 'eau'
            ? Math.sin(frac * Math.PI * 2 - 0.6) * box.h * 0.62 * (1 - frac * 0.35)
              - Math.sin(frac * Math.PI) * 14
            : 0)]);
    }
    if (element === 'eau') {
      // Pointe recourbée en crochet vers l'arrière : elle accroche
      // et TIRE, elle ne perce pas.
      const tip = pts[pts.length - 1];
      pts.push([tip[0] + facing * 12, tip[1] + 12]);
      pts.push([tip[0] + facing * 2, tip[1] + 24]);
      pts.push([tip[0] - facing * 12, tip[1] + 20]);
    }
    ribbonBand(ctx, pts, clamp(box.h * 0.8, 12, 34), 5,
      rgba(cols.color, spec.fillAlpha * swAlpha));
    grammarPath(ctx, element, pts, cols, 0.95 * swAlpha,
      element === 'eau' ? 6.4 : element === 'foudre' ? 6.2
        : element === 'glace' ? 5.4 : 4.4, t, 41);
    grammarMark(ctx, element, edge.tip[0] - facing * 10, edge.tip[1],
      edge.angle, clamp(box.h * 0.66, 13, 26), cols, 0.95 * swAlpha, t, 43);
    if (element !== 'feu' && element !== 'eau') {
      ctx.strokeStyle = rgba(INK, 0.85 * swAlpha);
      ctx.lineWidth = 2.6;
      line(ctx, edge.tip[0], box.y, edge.tip[0], box.y + box.h);
    }
    ctx.restore();
    return;
  }

  // Arc mêlée (ou croissant de pose pour spéciaux/ultimes sans boîte).
  let c, rOut, a0, a1, dir;
  if (sw) {
    c = toWorld([sw.x, sw.y]);
    const a0raw = facing > 0 ? sw.a0 : Math.PI - sw.a0;
    const a1raw = facing > 0 ? sw.a1 : Math.PI - sw.a1;
    const anti = (sw.a1 < sw.a0) !== (facing < 0);
    dir = anti ? -1 : 1;
    let sweep = (a1raw - a0raw) * dir;
    while (sweep < 0) sweep += TAU;
    while (sweep > TAU) sweep -= TAU;
    a0 = a0raw;
    a1 = a0raw + dir * sweep;
    rOut = sw.r;
    if (box) {
      // Bord externe calé sur le bord dangereux de la boîte.
      const edge = strikeEdge(box);
      rOut = clamp(Math.hypot(edge.tip[0] - c[0], edge.tip[1] - c[1]), 24, 190);
    }
  } else if (box) {
    const edge = strikeEdge(box);
    c = [f.x, f.y - 58];
    rOut = clamp(Math.hypot(edge.tip[0] - c[0], edge.tip[1] - c[1]), 24, 190);
    dir = facing > 0 ? 1 : -1;
    a0 = edge.angle - dir * 0.75;
    a1 = edge.angle + dir * 0.75;
  } else {
    ctx.restore();
    return;
  }
  const cross = box ? (box.dirClass === 'up' ? box.w : box.h) : num(sw.width, 10) * 3;
  const width = element === 'air'
    ? Math.min(16, clamp(cross * 0.52 * spec.thick, 10, 34) * 0.45)
    : clamp(cross * 0.52 * spec.thick, 10, 34);
  const steps = 14;
  const arcPts = [];
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const a = a0 + (a1 - a0) * frac;
    arcPts.push([c[0] + Math.cos(a) * (rOut - width * 0.42),
      c[1] + Math.sin(a) * (rOut - width * 0.42)]);
  }
  // Croissant fuselé : bord externe = portée, pointes effilées.
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const a = a0 + (a1 - a0) * frac;
    const px = c[0] + Math.cos(a) * rOut, py = c[1] + Math.sin(a) * rOut;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  for (let i = steps; i >= 0; i--) {
    const frac = i / steps;
    const a = a0 + (a1 - a0) * frac;
    const thick = width * Math.pow(Math.sin(Math.PI * clamp(frac, 0.02, 0.98)), 0.65);
    const rr = Math.max(4, rOut - thick);
    ctx.lineTo(c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = rgba(cols.color,
    spec.fillAlpha * swAlpha * (element === 'air' ? 0.45 : 1));
  ctx.fill();
  if (element !== 'eau') {
    ctx.strokeStyle = rgba(INK, (element === 'air' ? 0.35 : 0.88) * swAlpha);
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }
  // Filet crème intérieur, décalé vers la traîne.
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const a = a0 + (a1 - a0) * frac;
    const rr = rOut - width * 0.34;
    const px = c[0] + Math.cos(a) * rr, py = c[1] + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  if (element !== 'eau') {
    ctx.strokeStyle = rgba(CREAM, 0.75 * swAlpha);
    ctx.lineWidth = Math.max(2, width * 0.16);
    ctx.stroke();
  }
  // Écriture de grammaire le long de l'arc : c'est elle qui distingue
  // les six éléments au même input, en silhouette et en gris.
  grammarPath(ctx, element, arcPts, cols, 0.95 * swAlpha,
    clamp(width * 0.22, 3, 7), t, 47);
  for (let i = 0; i < spec.glyphs; i++) {
    const frac = 0.1 + (i / Math.max(1, spec.glyphs - 1)) * 0.82;
    const a = a0 + (a1 - a0) * frac;
    const rr = rOut - width * 0.45;
    drawElementGlyph(ctx, element,
      c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr,
      spec.glyphSize * (0.6 + frac * 0.7), a + dir * Math.PI / 2,
      cols, (0.4 + 0.55 * frac) * swAlpha, i * 13);
  }
  // Bord dangereux exact : segment du bord de boîte frappé.
  if (box) {
    const edge = strikeEdge(box);
    if (element !== 'feu' && element !== 'eau') {
      ctx.strokeStyle = rgba(INK, 0.9 * swAlpha);
      ctx.lineWidth = 3;
      if (box.dirClass === 'up') line(ctx, box.x, box.y, box.x + box.w, box.y);
      else line(ctx, edge.tip[0], box.y, edge.tip[0], box.y + box.h);
    }
    // Finale d'enchaînement / multi-hit : burst de grammaire à la pointe.
    if (kind.includes('final') || (f.attack?.def?.hits ?? 0) > 1) {
      grammarMark(ctx, element, edge.tip[0], edge.tip[1], edge.angle,
        clamp(cross * 0.5, 14, 30), cols, 0.95 * swAlpha, t, 53);
    }
  }
  ctx.restore();
}

// Spark + marque de grammaire à la pointe du coup, après le corps :
// le contact se lit au bord exact de la boîte, orienté par le coup.
function drawAttackSpark(ctx, pose, toWorld, facing, cols, tier = 1, f = null, anim = null, element = null, t = 0) {
  if (anim?.slot === 'grab') return;
  const sw = pose.swoosh;
  const box = f ? meleeBoxWorld(f) : null;
  const phase = anim ? anim.phase : 'active';
  const swAlpha = sw ? clamp(num(sw.alpha, 0.8), 0, 1)
    : (phase === 'active' && anim?.slot !== 'grab' ? 1 : 0);
  if (swAlpha <= 0.05) return;
  const spec = SMEAR_TIERS[clamp(tier, 0, 4)];
  if (box) {
    const edge = strikeEdge(box);
    if (element) {
      grammarMark(ctx, element, edge.tip[0], edge.tip[1], edge.angle,
        clamp(spec.spark * 0.55, 10, 24), cols, 0.9 * swAlpha, t, 59);
    }
    drawContactSpark(ctx, edge.tip[0], edge.tip[1], edge.angle,
      spec.spark * (element === 'eau' ? 0.38 : 0.6), cols, swAlpha);
    return;
  }
  if (!sw) return;
  const c = toWorld([sw.x, sw.y]);
  const a1raw = facing > 0 ? sw.a1 : Math.PI - sw.a1;
  const tipX = c[0] + Math.cos(a1raw) * sw.r;
  const tipY = c[1] + Math.sin(a1raw) * sw.r;
  const anti = (sw.a1 < sw.a0) !== (facing < 0);
  const dir = anti ? -1 : 1;
  if (element) {
    grammarMark(ctx, element, tipX, tipY, a1raw + dir * Math.PI / 2,
      clamp(spec.spark * 0.55, 10, 24), cols, 0.9 * swAlpha, t, 61);
  }
  drawContactSpark(ctx, tipX, tipY, a1raw + dir * Math.PI / 2,
    spec.spark * 0.6, cols, swAlpha);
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
    // Corde en S double (fouet fluide, jamais un segment rigide) :
    // deux ventres opposés, lag distal vers l'ancre.
    const dxg = gx - hx, dyg = gy - hy;
    const lg = Math.hypot(dxg, dyg) || 1;
    const nx = -dyg / lg, ny = dxg / lg;
    const amp = clamp(lg * 0.16, 12, 34);
    const ropePts = [];
    for (let i = 0; i <= 12; i++) {
      const fr = i / 12;
      const off = Math.sin(fr * Math.PI * 2 + t * 6) * amp * Math.sin(fr * Math.PI);
      ropePts.push([hx + dxg * fr + nx * off, hy + dyg * fr + ny * off]);
    }
    grammarPath(ctx, 'eau', ropePts, cols, 0.95, 5, t, 5);
    // Boucle qui serre à l'ancre / sur la cible capturée.
    ctx.strokeStyle = rgba(cols.color, 0.9);
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.ellipse(gx, gy, 17, 22, 0.3, 0, TAU);
    ctx.stroke();
    grammarMark(ctx, 'eau', gx, gy, Math.atan2(gy - hy, gx - hx), 17,
      cols, 0.8, t, 5);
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
  if (f.element === 'air' && animNow.poseKind === 'pasfantome'
      && animNow.phase === 'active') alpha = Math.min(alpha, 0.72);
  ctx.globalAlpha = alpha;

  const center = toWorld([0, -46]);

  // Ombre portée dynamique sur la plateforme sous les pieds (pas en
  // aperçu carte : le socle est dessiné par drawElementPreview).
  if (!f.preview || f.sheetPreview) drawDynamicShadow(ctx, x, y, alpha);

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
      drawGhostLimb(ctx, shift(pose.armB), ghostColor, 6.1, true);
      drawGhostLimb(ctx, shift(pose.legF), ghostColor, 11);
      drawGhostLimb(ctx, shift(pose.armF), ghostColor, 6.8, true);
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
  if (aura > 0.62) {
    const r = 38 + 10 * aura;
    ctx.save();
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.24 * aura + 0.05);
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
        4 + 2 * aura, a + Math.PI / 2, cols, 0.45 * aura + 0.08, i * 13);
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
  const armFarColor = flash ? PAPER_HI : INK_ARM_FAR;
  const armNearColor = flash ? PAPER_HI : INK_ARM_NEAR;
  const nearColor = flash ? PAPER_HI : INK_BODY;
  const torsoColor = flash ? PAPER_HI : INK_BODY;
  const edge = flash ? INK : null;
  const body = bodyOf(f.element);
  const T = body.thick;
  // Bras bâtons : aucune main ovale, aucune séparation papier,
  // aucune compensation zoom (voir drawArm).
  const hip = toWorld(pose.hip);
  const chest = toWorld(pose.chest);
  const head = toWorld(pose.head);
  const headR = 14; // D = 28, hauteur ~97 px

  if (slow > 0) drawSlowTrail(ctx, f, hip, head, facing, t);
  drawElementBack(ctx, f.element, chest, facing, cols, t);
  // Attaque en cinq couches : anticipation (startup), smear derrière
  // le corps au palier 1v1, spark de contact après le corps.
  const atkTier = attackTierOf(animNow, state);
  // Ultime : pas d'arc générique agrandi. Le startup porte le
  // télégraphe de grammaire (anticipation), l'entité moteur
  // (comète, vague, rupture, cyclone, réseau, glacier) porte la
  // forme et l'emprise réelles pendant l'actif.
  // Dash voyageur / plongeon / récupération : traînée d'historique
  // réelle du combattant, écrite en grammaire, derrière le corps.
  // La trajectoire entière se lit, la tête reste le corps.
  {
    const hist = trailPoints(f, x, y - 46, t, 0.26);
    const speedNow2 = Math.hypot(num(f.vx, 0), num(f.vy, 0));
    const ghostDash = (f.element === 'air' && animNow.poseKind === 'pasfantome'
      || f.element === 'foudre' && animNow.phase === 'active'
        && ['jab', 'forward', 'air', 'airBack', 'specialForward'].includes(animNow.slot))
      && animNow.phase === 'active';
    if (ghostDash && (!f.preview || f.sheetPreview)) {
      for (let i = 3; i >= 1; i--) {
        const off = -facing * i * (f.element === 'foudre' ? 30 : 34);
        const shift = (pts) => mapPts(pts).map(([px, py]) => [px + off, py]);
        ctx.globalAlpha = f.element === 'foudre'
          ? [0, 0.36, 0.24, 0.14][i] : [0, 0.30, 0.20, 0.12][i];
        const gc = rgba(f.element === 'foudre' ? cols.color2 : cols.color, 0.95);
        drawGhostLimb(ctx, shift(pose.legB), gc, 10);
        drawGhostLimb(ctx, shift(pose.armB), gc, 6.1, true);
        drawGhostLimb(ctx, shift(pose.legF), gc, 10.4);
        drawGhostLimb(ctx, shift(pose.armF), gc, 6.8, true);
        const gh = shift([pose.head])[0];
        ctx.fillStyle = gc;
        ctx.beginPath();
        ctx.arc(gh[0], gh[1], 12.5, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = alpha;
    }
    const travelling = (state === 'special' || state === 'ult'
      || (state === 'attack' && f.attack?.def?.diveVel))
      && speedNow2 > 330 && hist.length >= 3;
    if (travelling && (!f.preview || f.sheetPreview)) {
      ribbonBand(ctx, hist, 17, 3, rgba(cols.color, 0.22 * alpha));
      grammarPath(ctx, f.element, hist, cols, 0.75 * alpha, 4.2, t, 67);
      // Afterimages de la pose, décalées en arrière du déplacement :
      // le dash se lit en silhouettes séparées, pas en masse fusionnée.
      const sp = Math.hypot(num(f.vx, 0), num(f.vy, 0)) || 1;
      const ux = num(f.vx, 0) / sp, uy = num(f.vy, 0) / sp;
      for (let i = 2; i >= 1; i--) {
        const off = [-ux * i * 26, -uy * i * 26];
        const shift = (pts) => mapPts(pts).map(([px, py]) => [px + off[0], py + off[1]]);
        ctx.globalAlpha = alpha * (i === 2 ? 0.13 : 0.22);
        const gc = rgba(cols.color, 0.9);
        drawGhostLimb(ctx, shift(pose.legB), gc, 10);
        drawGhostLimb(ctx, shift(pose.armB), gc, 6.1, true);
        drawGhostLimb(ctx, shift(pose.legF), gc, 10.4);
        drawGhostLimb(ctx, shift(pose.armF), gc, 6.8, true);
        const gh = shift([pose.head])[0];
        ctx.fillStyle = gc;
        ctx.beginPath();
        ctx.arc(gh[0], gh[1], 12.5, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = alpha;
      // Particules abandonnées sur le trajet passé, éteintes avec l'âge.
      for (let i = 0; i < hist.length; i += 2) {
        const ageK = i / Math.max(1, hist.length - 1);
        drawElementGlyph(ctx, f.element, hist[i][0], hist[i][1] + 14,
          4 + ageK * 5, Math.atan2(num(f.vy, 0), num(f.vx, 1)), cols,
          0.65 * ageK * alpha, i * 7);
      }
      ctx.globalAlpha = alpha;
    }
    // Récupération : la logique propre à chaque élément sous les pieds
    // pendant l'actif (impulsion feu, plaque terre, bulle air, disque
    // glace ; lasso eau = ruban d'ancre, arc foudre = entité arc).
    if (state === 'special' && animNow.phase === 'active' && (!f.preview || f.sheetPreview)) {
      const kind = animNow.kind;
      if (kind === 'reacteur') {
        // Souffle plein vers le bas : trois langues de flamme
        // effilées sous les pieds, longueur ~ rayon moteur (84),
        // braises expulsées, lignes de montée le long du corps.
        const r = num(f.attack?.def?.radius, 84);
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        for (let i = -2; i <= 2; i++) {
          const len = r * (1.05 - Math.abs(i) * 0.16)
            * (0.88 + 0.24 * Math.sin(t * 27 + i * 2.1));
          ctx.fillStyle = rgba(i % 2 ? cols.color : cols.color2, 0.78 * alpha);
          ctx.beginPath();
          ctx.moveTo(x + i * 13 - 8, y - 2);
          ctx.quadraticCurveTo(x + i * 17, y + len * 0.55, x + i * 21, y + len);
          ctx.quadraticCurveTo(x + i * 13 + 8, y + len * 0.5, x + i * 13 + 8, y - 2);
          ctx.closePath();
          ctx.fill();
        }
        ctx.fillStyle = rgba(CREAM, 0.85 * alpha);
        ctx.beginPath();
        ctx.moveTo(x - 9, y - 2);
        ctx.quadraticCurveTo(x, y + r * 0.5, x, y + r * 0.72);
        ctx.quadraticCurveTo(x + 9, y + r * 0.45, x + 9, y - 2);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.globalAlpha = alpha;
        for (const side of [-1, 1]) {
          grammarPath(ctx, 'feu',
            [[x + side * 30, y - 6], [x + side * 36, y - 52],
             [x + side * 30, y - 96]], cols, 0.7 * alpha, 3.6, t, 71 + side);
        }
      } else if (f.element === 'eau' && (kind === 'goutte' || kind === 'bulleflottaison')) {
        // Bulle de flottaison portée sous les pieds : ellipse
        // translucide qui suit le corps, rubans S dedans.
        ctx.save();
        ctx.fillStyle = rgba(cols.color, 0.20 * alpha);
        ctx.strokeStyle = rgba(cols.color, 0.9 * alpha);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(x, y + 4, 46, 22, 0, 0, TAU);
        ctx.fill(); ctx.stroke();
        ctx.strokeStyle = rgba(cols.color2, 0.85 * alpha);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(x, y + 4, 36, 15, 0, 0.3, Math.PI * 1.25);
        ctx.stroke();
        ctx.fillStyle = rgba(CREAM, 0.9 * alpha);
        ctx.beginPath();
        ctx.arc(x - 24, y - 6, 4.5, 0, TAU);
        ctx.fill();
        ctx.restore();
        ctx.globalAlpha = alpha;
        grammarPath(ctx, 'eau',
          [[x - 34, y + 12], [x - 12, y + 2], [x + 12, y + 14], [x + 34, y + 4]],
          cols, 0.8 * alpha, 3.4, t, 75);
      } else if (f.element === 'eau' && kind === 'surf') {
        // Vague S sous les pieds, crête avant relevée, écume séparée.
        grammarPath(ctx, 'eau',
          [[x - facing * 58, y - 2], [x - facing * 30, y - 20],
           [x, y - 4], [x + facing * 34, y - 24], [x + facing * 58, y - 8]],
          cols, 0.95 * alpha, 7, t, 77);
        grammarPath(ctx, 'eau',
          [[x - facing * 48, y + 4], [x - facing * 16, y - 8],
           [x + facing * 20, y + 4], [x + facing * 50, y - 6]],
          cols, 0.75 * alpha, 4.5, t, 78);
      // Contre-ignition : rien pendant la garde ; l'explosion de
      // riposte est l'entité moteur au déclenchement.
      } else if (kind === 'sphererebondissante') {
        for (const dx of [-22, 0, 22]) {
          grammarMark(ctx, 'air', x + dx, y + 8, -Math.PI / 2, 17,
            cols, 0.85 * alpha, t, 79 + dx);
        }
      } else if (kind === 'catapulte' || kind === 'rebondcristal') {
        grammarMark(ctx, f.element, x, y + 4, -Math.PI / 2, 24, cols, 0.75 * alpha, t, 79);
        ctx.strokeStyle = rgba(INK, 0.7 * alpha);
        ctx.lineWidth = 2.4;
        line(ctx, x - 30, y + 2, x + 30, y + 2);
      } else if (kind === 'deviationcirculaire') {
        // Décrochage : rupture de portance, chevrons obliques vers
        // l'arrière-haut (le corps recule et chute), aucun anneau.
        grammarPath(ctx, 'air',
          [[x - facing * 72, y - 92], [x - facing * 38, y - 72],
           [x - facing * 8, y - 54]], cols, 0.9 * alpha, 5, t, 81);
        grammarMark(ctx, 'air', x - facing * 54, y - 84,
          Math.atan2(-0.6, -facing), 16, cols, 0.9 * alpha, t, 82);
      } else if (kind === 'doubleimpulsion') {
        // Deux impulsions : deux lignes brisées horizontales séparées
        // par un nœud, trajectoire rectiligne lisible.
        grammarPath(ctx, 'foudre',
          [[x - facing * 150, y - 72], [x - facing * 82, y - 72],
           [x - facing * 76, y - 52], [x - facing * 8, y - 52]],
          cols, 0.95 * alpha, 5, t, 83);
        grammarMark(ctx, 'foudre', x - facing * 79, y - 62,
          facing > 0 ? 0 : Math.PI, 16, cols, 0.95 * alpha, t, 84);
      } else if (kind === 'arcretour') {
        // Arc de retour : trajet électrique rectiligne brisé depuis
        // le point de départ (arrière-bas) jusqu'au corps, flèche retour.
        grammarPath(ctx, 'foudre',
          [[x - facing * 150, y + 6], [x - facing * 96, y - 34],
           [x - facing * 44, y - 30], [x, y - 52]],
          cols, 0.95 * alpha, 5, t, 85);
        grammarMark(ctx, 'foudre', x - facing * 18, y - 48,
          facing > 0 ? -0.35 : Math.PI + 0.35, 17, cols, 0.95 * alpha, t, 86);
      } else if (animNow.poseKind === 'gardeplaque') {
        const gx = x + facing * 36;
        ctx.save();
        ctx.fillStyle = rgba(cols.color, 0.96 * alpha);
        ctx.strokeStyle = rgba(INK, 0.92 * alpha); ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(gx, y - 108); ctx.lineTo(gx + facing * 22, y - 90);
        ctx.lineTo(gx + facing * 18, y - 16); ctx.lineTo(gx, y - 2);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = rgba(CREAM, 0.94 * alpha); ctx.lineWidth = 2.4;
        line(ctx, gx + facing * 4, y - 104, gx + facing * 19, y - 88);
        line(ctx, gx + facing * 10, y - 88, gx + facing * 8, y - 20);
        ctx.restore(); ctx.globalAlpha = alpha;
      } else if (animNow.poseKind === 'mur') {
        for (const dx of [58, 86, 114]) grammarMark(ctx, 'terre', x + facing * dx, y - 10, -Math.PI / 2, 15, cols, 0.9 * alpha, t, 111 + dx);
      } else if (animNow.poseKind === 'verrouillage') {
        grammarPath(ctx, 'foudre', [[x + facing * 44, y - 68], [x + facing * 300, y - 68]], cols, 0.96 * alpha, 5.5, t, 113);
        grammarMark(ctx, 'foudre', x + facing * 312, y - 68, facing > 0 ? 0 : Math.PI, 18, cols, 0.96 * alpha, t, 114);
      } else if (animNow.poseKind === 'execution') {
        grammarPath(ctx, 'foudre', [[x + facing * 30, y - 84], [x + facing * 150, y - 70], [x + facing * 300, y - 58]], cols, 0.96 * alpha, 5.5, t, 115);
      } else if (animNow.poseKind === 'prisoncristalline') {
        const gx = x + facing * 58, gw = 52, gh = 68;
        ctx.save();
        ctx.fillStyle = rgba(cols.color, 0.20 * alpha);
        ctx.fillRect(gx - gw / 2, y - 68 - gh / 2, gw, gh);
        ctx.strokeStyle = rgba(INK, 0.9 * alpha); ctx.lineWidth = 3.2;
        for (const fx of [-0.5, -0.17, 0.17, 0.5]) line(ctx, gx + fx * gw, y - 68 - gh / 2, gx + fx * gw, y - 68 + gh / 2);
        line(ctx, gx - gw / 2, y - 68 - gh / 2, gx + gw / 2, y - 68 - gh / 2);
        line(ctx, gx - gw / 2, y - 68 + gh / 2, gx + gw / 2, y - 68 + gh / 2);
        ctx.restore(); ctx.globalAlpha = alpha;
      }
      ctx.globalAlpha = alpha;
    }
  }
  if (state === 'attack' || state === 'special' || state === 'ult' || state === 'grab') {
    drawAttackAnticipation(ctx, pose, toWorld, facing, cols, f.element, animNow, atkTier, t, f);
    ctx.globalAlpha = alpha;
  }
  drawAttackSmear(ctx, pose, toWorld, facing, cols, f.element, t, atkTier, f, animNow);
  ctx.globalAlpha = alpha;

  // Smear multi-membres : croissant d'extrémité du membre le plus
  // rapide (pointe au contact actuel) + fantômes pleins des deux
  // membres les plus rapides, phase active seulement. Pas sur grab :
  // la saisie ne doit pas fusionner avec un arc de frappe.
  if (smear && state !== 'grab' && state !== 'grabbed' && state !== 'hurt') {
    ctx.save();
    smear.limbs.forEach((limb, li) => {
      if (li === 0) {
        const from = mapPts([limb.prev[2]])[0];
        const to = mapPts([limb.now[2]])[0];
        drawTipCrescent(ctx, from, to,
          clamp(limb.speed * 0.45, 7, 19), cols, 0.75);
      }
      for (let i = limb.ghosts; i >= 1; i--) {
        const k = i / (limb.ghosts + 1);
        const ghost = limb.prev.map((pt, j) => lerpPt(pt, limb.now[j], k));
        ctx.globalAlpha = alpha * (i === limb.ghosts ? 0.20 : 0.32) * (li ? 0.55 : 1)
          * (f.element === 'eau' ? 0.55 : 1);
        drawGhostLimb(ctx, mapPts(ghost), rgba(cols.color, 0.9),
          (limb.key.startsWith('leg') ? 11.4 : 6.0) * T * (li ? 0.9 : 1),
          limb.key.startsWith('arm'));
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

  // Ordre : jambe arrière, torse, bassin, épaulières, pans du
  // bandeau, bras arrière gris #454545 (après torse et accessoires :
  // aucun ne le masque, l'aile/nageoire/plaque dorsale est dessinée
  // avant lui), jambe avant, tête, crête, bras avant #0d0d0d en
  // dernier. Bâtons deux segments (drawArm), aucun contour blanc :
  // le gris arrière différencie les deux bras, coordonnées de pose
  // intactes dans tous les états.
  const footOf = (toeKey, heelKey) => (pose[toeKey] && pose[heelKey]
    ? { toe: toWorld(pose[toeKey]), heel: toWorld(pose[heelKey]) } : null);
  drawLimb(ctx, mapPts(pose.legB), farColor, 11.4 * T,
    { speed: limbSpeeds.legB, taper: 0.68, edge, foot: footOf('toeB', 'heelB') });
  drawLimb(ctx, mapPts(pose.spine), torsoColor, 12.8 * T,
    { taper: 1.22, edge });
  // Bassin elliptique soudant les racines de jambes au torse.
  // Pas de masse deltoïde : l'épaule est le bout rond du bâton.
  {
    const pelvisA = Math.atan2(chest[1] - hip[1], chest[0] - hip[0]) + Math.PI / 2;
    ctx.fillStyle = torsoColor;
    ctx.beginPath();
    ctx.ellipse(hip[0], hip[1], 8.8 * T, 6.0 * T, pelvisA, 0, TAU);
    ctx.fill();
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
  drawElementShoulders(ctx, f.element, chest, facing, cols);
  // Pans Verlet par-dessus le dos, derrière la tête.
  updateAndDrawBandana(ctx, cache, f, head, facing, cols.color, dt);
  ctx.globalAlpha = alpha;
  // Épaisseur bâton relevée (avis Gemini 26-28 % de D=28, soit
  // 7,3-7,8 px ; avant 5,3-7,0 avant / 4,9-6,5 arrière selon
  // gabarit) : plancher pour les gabarits fins (Air), plafond
  // gabarit pour Terre — avant 6,8-8,0 px (24-29 % D), arrière
  // 6,1-7,3 px. Aucun contour blanc (ordre Wez).
  drawLimb(ctx, mapPts(pose.armB), armFarColor, Math.min(7.8, Math.max(6.3 * T, 6.1)),
    { arm: true, edge });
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

  drawLimb(ctx, mapPts(pose.armF), armNearColor, Math.min(8.4, Math.max(6.9 * T, 6.8)),
    { arm: true, edge });
  // Spark d'impact au contact, devant le corps, orienté sens du coup.
  drawAttackSpark(ctx, pose, toWorld, facing, cols, atkTier, f, animNow, f.element, t);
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
    const r = Math.min(pose.orb.r, 12) * flick;
    // Charge lisible par la grammaire : la marque grandit avec l'orbe,
    // orientée vers l'avant, aucun sprite agrandi.
    grammarMark(ctx, f.element, o[0], o[1], facing > 0 ? 0 : Math.PI,
      r * 1.25, cols, 0.5, t, 9);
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
      const ringR = r * (1.9 - chargeK * 0.5) + i * 5;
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
      const tip = pose.orb.variant ? 1.7 : 1.5;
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
      ctx.arc(o[0], o[1], r * 1.9, 0, TAU);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // Main de grab par élément (incandescente, lasso, roc, aspiration,
  // arc, givre) à la main meneuse.
  if (state === 'grab') {
    drawGrabFx(ctx, f.element, toWorld(pose.armF[2]), facing, cols, t,
      animNow.phase === 'active', num(f.attack?.def?.range, 58));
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
  // Pips de ressources aériennes + traînées de chute rapide.
  if (state !== 'dead' && !f.preview) drawAirResources(ctx, f, center, cols, accent);

  // Marqueur joueur au-dessus de la tête : triangle J1, losange J2,
  // sans texte (forme et couleur encodent l'identité, le HUD et
  // l'anneau au sol confirment). Toujours opaque, même pendant le
  // clignotement d'invulnérabilité. Supprimé en aperçu carte.
  if (state !== 'dead' && !f.preview) {
    ctx.globalAlpha = 1;
    const crouchAmtM = smoother01(clamp(num(f.crouchAmount, state === 'crouch' ? 1 : 0), 0, 1));
    const my = y - lerp(118, 84, crouchAmtM) + Math.sin(t * 3.2 + (isP2 ? 1.6 : 0)) * 2.4;
    // Marqueur nu : forme pleine seule, aucun cartouche ni texte
    // qui masque la crête ou le bandeau.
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
  // Mouvement réduit : décor et garde figés (temps effectif 0, la
  // phase par élément garde des poses distinctes d'une carte à l'autre).
  const t = decorTime(time, opts.reducedMotion);
  const quality = clamp(num(opts.quality, 1), 0.3, 1);
  const cols = ELEMENT_COLORS[element] || DEFAULT_COLORS;
  const elIndex = Math.max(0, PREVIEW_ORDER.indexOf(element));
  const phase = elIndex * 0.9;
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  // Papier uni + plateforme affinée ligne crème, comme l'arène.
  const groundY = h - 13;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  // Fond vivant discret (DECOR_VFX.preview, derrière socle et
  // silhouette) : crête lointaine en lavis, oiseaux d'encre,
  // poussière teintée de l'élément en dérive lente.
  ctx.fillStyle = 'rgba(120,105,82,0.10)';
  ctx.beginPath();
  ctx.moveTo(0, groundY + 2);
  ctx.quadraticCurveTo(w * 0.22, groundY - h * 0.30, w * 0.48, groundY + 2);
  ctx.quadraticCurveTo(w * 0.74, groundY - h * 0.20, w, groundY + 2);
  ctx.closePath();
  ctx.fill();
  drawInkBirds(ctx, decorCountForQuality(DECOR_VFX.preview.birds, quality),
    t + phase, w / 2, h * 0.16, w * 1.15, Math.max(0.45, w / 360), 2101 + elIndex * 37);
  drawPaperMotes(ctx, decorCountForQuality(DECOR_VFX.preview.motes, quality),
    t + phase, 4, w - 4, 4, groundY - 6, 2203 + elIndex * 41, cols.color);
  ctx.fillStyle = 'rgba(90,75,55,0.10)';
  const nGrain = Math.round(14 * quality);
  for (let i = 0; i < nGrain; i++) {
    ctx.fillRect(hash(i * 3 + 1) * w, hash(i * 3 + 2) * h, 1.3, 1.3);
  }
  ctx.fillStyle = PLATFORM;
  ctx.beginPath();
  ctx.moveTo(w * 0.18, groundY + 2);
  ctx.lineTo(w * 0.82, groundY + 2);
  ctx.lineTo(w * 0.72, groundY + 11);
  ctx.lineTo(w * 0.28, groundY + 11);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PLATFORM_RIM;
  ctx.fillRect(w * 0.18, groundY, w * 0.64, 3.6);
  ctx.fillStyle = rgba(cols.color, 0.85);
  ctx.fillRect(w * 0.18, groundY + 3.6, w * 0.64, 1.8);
  ctx.fillStyle = 'rgba(19,18,16,0.22)';
  ctx.beginPath();
  ctx.ellipse(w / 2, groundY + 1, w * 0.20, 4.5, 0, 0, TAU);
  ctx.fill();
  // Pas d'étincelles d'attaque en lite : éclaboussures réservées au
  // combat, la carte garde papier, lavis vivant, socle et silhouette.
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
// paires toutes les 7 s), groundY, centerX, scale, socle (défaut vrai),
// quality (décor adaptatif), reducedMotion (image figée).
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
  const t = decorTime(time, opts.reducedMotion);
  const quality = clamp(num(opts.quality, 1), 0.3, 1);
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
  // Ambiance vivante (DECOR_VFX.menu, derrière socle et gardes, par-
  // dessus le décor généré) : nuages lavis et oiseaux en haut,
  // poussière teintée de chaque élément de son côté, brume au sol.
  const decorScale = clamp(H / 720, 0.5, 1.4);
  drawCloudBands(ctx, decorCountForQuality(DECOR_VFX.menu.clouds, quality),
    t, centerX, H * 0.10, W * 1.25, decorScale, 3101);
  drawInkBirds(ctx, decorCountForQuality(DECOR_VFX.menu.birds, quality),
    t, centerX, H * 0.17, W * 1.2, decorScale, 3203);
  const motesHalf = Math.ceil(
    decorCountForQuality(DECOR_VFX.menu.motes, quality) / 2);
  drawPaperMotes(ctx, motesHalf, t, 6, centerX, H * 0.06, groundY - 10,
    3301, (ELEMENT_COLORS[left] || DEFAULT_COLORS).color);
  drawPaperMotes(ctx, motesHalf, t + 40, centerX, W - 6, H * 0.06,
    groundY - 10, 3407, (ELEMENT_COLORS[right] || DEFAULT_COLORS).color);
  drawMistBands(ctx, decorCountForQuality(DECOR_VFX.menu.mist, quality),
    t, centerX, groundY + 16 * decorScale, W * 1.05, decorScale, 3511);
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
    ctx.fillStyle = PLATFORM;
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
    ctx.fillStyle = PLATFORM_RIM;
    ctx.fillRect(x1, groundY, x2 - x1, 5.5);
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
  // Naissance à la main : échelle 0,35 -> 1 sur les premières frames,
  // jamais d'apparition à pleine taille. Âge moteur quand il existe.
  const age = num(p.age, 1);
  const birth = clamp(age / 0.07, 0, 1);
  const birthK = 0.35 + 0.65 * easeOutBack(birth);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Queue d'historique : trajet réel passé, bande effilée + écriture
  // de grammaire + particules abandonnées qui restent dans le monde.
  // Longueur visible = vitesse x fenêtre d'âge, opposée au déplacement.
  const hist = trailPoints(p, x, y, t, element === 'foudre' ? 0.16 : 0.30);
  if (hist.length >= 2 && speed > 30) {
    ribbonBand(ctx, hist, r * 1.5 * birthK, 2, rgba(cols.color, 0.30));
    grammarPath(ctx, element, hist, cols, 0.85, clamp(r * 0.34, 2.4, 7), t, 89);
    for (let i = 0; i < hist.length; i += 2) {
      const ageK = i / Math.max(1, hist.length - 1);
      drawElementGlyph(ctx, element, hist[i][0], hist[i][1] + r * 0.7,
        Math.max(2, r * 0.34 * ageK), angle, cols, 0.6 * ageK, i * 7 + 3);
    }
  } else if (speed > 30) {
    // Premier échantillon (tests, spawn) : queue courte synthétique
    // opposée à la vitesse, remplacée par l'historique dès la frame 2.
    const back = clamp(speed * 0.16, 30, 130);
    const pts = [[x - Math.cos(angle) * back, y - Math.sin(angle) * back],
      [x - Math.cos(angle) * back * 0.5, y - Math.sin(angle) * back * 0.5], [x, y]];
    ribbonBand(ctx, pts, r * 1.5 * birthK, 2, rgba(cols.color, 0.30));
    grammarPath(ctx, element, pts, cols, 0.85, clamp(r * 0.34, 2.4, 7), t, 89);
  }

  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(birthK, birthK);
  const flick = 1 + Math.sin(t * 30 + x * 0.05) * 0.06;

  // Tête : noyau opaque de rayon r = hitbox exacte, bord encre net
  // côté avant. La grammaire dépasse à peine (<= 1,3 r) et reste
  // secondaire : ce qui est dangereux est ce qui est opaque.
  if (element === 'terre') {
    // Rocher facetté qui culbute, facettes internes, poussière basse.
    ctx.fillStyle = rgba(cols.color2, 0.30);
    ctx.beginPath();
    ctx.ellipse(0, r * 0.72, r * 1.25, r * 0.4, 0, 0, TAU);
    ctx.fill();
    ctx.save();
    ctx.rotate(t * 4.2);
    ctx.fillStyle = mix(cols.color, INK, 0.35);
    ctx.strokeStyle = rgba(INK, 0.9);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      const rad = r * (0.88 + hash(i * 83) * 0.18);
      const px = Math.cos(a) * rad, py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color2, 0.85);
    ctx.lineWidth = 2;
    line(ctx, -r * 0.55, -r * 0.25, r * 0.35, r * 0.4);
    line(ctx, -r * 0.15, r * 0.55, r * 0.55, -r * 0.3);
    ctx.restore();
  } else if (element === 'glace') {
    // Éclat droit facetté, pointe avant dans le sens du trajet,
    // corps contenu dans le rayon moteur.
    ctx.fillStyle = rgba(cols.color, 0.94);
    ctx.strokeStyle = rgba(INK, 0.85);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(r * 1.25, 0);
    ctx.lineTo(r * 0.1, -r * 0.34);
    ctx.lineTo(-r * 1.05, -r * 0.16);
    ctx.lineTo(-r * 0.7, 0);
    ctx.lineTo(-r * 1.05, r * 0.16);
    ctx.lineTo(r * 0.1, r * 0.34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = rgba(CREAM, 0.9);
    ctx.lineWidth = 1.8;
    line(ctx, r * 1.15, 0, -r * 0.7, 0);
    if (p.def?.prison) {
      // Prison cristalline : cage de barres droites autour du noyau,
      // gel translucide dedans, taille = rayon moteur élargi par charge.
      const cage = clamp(num(p.def.prisonFreeze, 0) / 0.75, 0, 1);
      const cw = r * (2.5 + cage * 0.7), ch = r * (3.1 + cage * 0.8);
      ctx.fillStyle = rgba(cols.color, 0.20);
      ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
      ctx.strokeStyle = rgba(INK, 0.85);
      ctx.lineWidth = 3;
      for (const fx of [-0.5, -0.17, 0.17, 0.5]) {
        line(ctx, fx * cw, -ch / 2, fx * cw, ch / 2);
      }
      line(ctx, -cw / 2, -ch / 2, cw / 2, -ch / 2);
      line(ctx, -cw / 2, 0, cw / 2, 0);
      line(ctx, -cw / 2, ch / 2, cw / 2, ch / 2);
      ctx.strokeStyle = rgba(CREAM, 0.9);
      ctx.lineWidth = 1.5;
      for (const fx of [-0.5, -0.17, 0.17, 0.5]) {
        line(ctx, fx * cw - 2, -ch / 2, fx * cw - 2, ch / 2);
      }
    }
  } else if (element === 'air') {
    // Lame de vent : chevrons de pression, bord avant = rayon moteur,
    // aucun remplissage plein (l'air pousse sans masse).
    for (let i = 0; i < 3; i++) {
      const bx = r * (0.55 - i * 0.62);
      const s2 = r * (1.0 - i * 0.18);
      ctx.strokeStyle = rgba(INK, 0.35);
      ctx.lineWidth = 5 - i;
      ctx.beginPath();
      ctx.arc(bx - s2 * 0.4, 0, s2, -1.1, 1.1);
      ctx.stroke();
      ctx.strokeStyle = rgba(i ? cols.color : cols.color2, 0.95);
      ctx.lineWidth = 3.2 - i * 0.7;
      ctx.stroke();
    }
    ctx.strokeStyle = rgba(cols.color, 0.55);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, -1.2, 1.2);
    ctx.stroke();
  } else if (element === 'foudre') {
    // Décharge directe : ligne brisée en flèche, noyau réduit au
    // tiers du rayon moteur — jamais une boule. Le bord avant de la
    // hitbox est la pointe de la ligne.
    grammarMark(ctx, 'foudre', 0, 0, 0, r * 1.05, cols, 0.98, t, 97);
    ctx.fillStyle = rgba(CREAM, 0.95);
    ctx.beginPath();
    ctx.arc(r * 0.55, 0, Math.max(2, r * 0.3), 0, TAU);
    ctx.fill();
    if (p.def?.homing || p.def?.mark) {
      // Verrouillage : ticks de visée autour de la pointe.
      ctx.strokeStyle = rgba(cols.color, 0.9);
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        line(ctx, Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05,
          Math.cos(a) * r * 1.35, Math.sin(a) * r * 1.35);
      }
    }
  } else if (element === 'eau') {
    // Goutte lourde : corps courbe en S, tête dense à l'avant,
    // noyau contenu dans le rayon moteur, reflet décalé.
    ctx.fillStyle = rgba(cols.color, 0.94);
    ctx.beginPath();
    ctx.moveTo(r * 1.12, 0);
    ctx.quadraticCurveTo(r * 0.35, -r * 0.92, -r * 0.62, -r * 0.52);
    ctx.quadraticCurveTo(-r * 1.05, 0, -r * 0.62, r * 0.52);
    ctx.quadraticCurveTo(r * 0.35, r * 0.92, r * 1.12, 0);
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.85);
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color2, 0.85);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-r * 0.7, r * 0.3);
    ctx.quadraticCurveTo(0, -r * 0.55, r * 0.72, -r * 0.18);
    ctx.stroke();
    ctx.fillStyle = rgba(CREAM, 0.92);
    ctx.beginPath();
    ctx.arc(r * 0.42, -r * 0.34, r * 0.2, 0, TAU);
    ctx.fill();
  } else {
    // Feu : noyau incandescent de rayon r, cœur crème décalé vers
    // l'avant, éclats diagonaux courts derrière la tête.
    ctx.fillStyle = rgba(cols.color, 0.96);
    ctx.beginPath();
    ctx.arc(0, 0, r * flick, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(INK, 0.9);
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.fillStyle = rgba(cols.color2, 0.96);
    ctx.beginPath();
    ctx.arc(r * 0.14, 0, r * 0.62 * flick, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(CREAM, 0.96);
    ctx.beginPath();
    ctx.arc(r * 0.34, -r * 0.16, r * 0.28, 0, TAU);
    ctx.fill();
    grammarMark(ctx, 'feu', -r * 0.55, 0, 0, r * 0.85, cols, 0.85, t, 101);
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

// Phénomène neutre d'interaction élémentaire (étape 3) : forme propre
// à chaque paire (lisible sans la couleur), disque bicolore des deux
// éléments, anneau au rayon moteur exact, nom en plaque au-dessus.
// Télégraphe : anneau pâle + anneau intérieur qui se referme sur le
// rayon exact ; actif : anneau encre plein. Aucun pointillé.
function drawInteractionShape(ctx, shape, x, y, s, colsA, colsB, alpha, t) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const A = rgba(colsA.color, 0.95), B = rgba(colsB.color, 0.95);
  const ink = rgba(INK, 0.9);
  ctx.lineWidth = Math.max(2.2, s * 0.11);
  const poly = (pts, close = true) => {
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    if (close) ctx.closePath();
  };
  switch (shape) {
    case 'nuage': // Vapeur : trois volutes
      for (let i = -1; i <= 1; i++) {
        ctx.strokeStyle = i ? B : A;
        ctx.beginPath();
        ctx.arc(x + i * s * 0.55, y + (i ? s * 0.18 : -s * 0.12),
          s * (i ? 0.42 : 0.55), Math.PI * 0.15, Math.PI * 1.5);
        ctx.stroke();
      }
      break;
    case 'fissure': // Magma : fissure dentelée au sol
      ctx.strokeStyle = A;
      poly([[x - s, y + s * 0.5], [x - s * 0.45, y + s * 0.1],
        [x - s * 0.1, y + s * 0.55], [x + s * 0.35, y],
        [x + s, y + s * 0.45]], false);
      ctx.stroke();
      ctx.strokeStyle = B;
      line(ctx, x - s * 0.1, y + s * 0.55, x - s * 0.25, y + s * 0.95);
      line(ctx, x + s * 0.35, y, x + s * 0.5, y + s * 0.8);
      break;
    case 'colonne': // Attise : chevrons montants
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = i % 2 ? B : A;
        const cy = y + s * 0.7 - i * s * 0.55
          - ((t * 30 + i * 9) % 9);
        poly([[x - s * 0.55, cy], [x, cy - s * 0.45], [x + s * 0.55, cy]], false);
        ctx.stroke();
      }
      break;
    case 'etoile': // Plasma : étoile à 8 branches
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + t * 0.6;
        ctx.strokeStyle = i % 2 ? B : A;
        line(ctx, x + Math.cos(a) * s * 0.25, y + Math.sin(a) * s * 0.25,
          x + Math.cos(a) * s, y + Math.sin(a) * s);
      }
      break;
    case 'goutte': // Fonte : goutte
      ctx.strokeStyle = A;
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.quadraticCurveTo(x + s * 0.75, y + s * 0.1, x + s * 0.55, y + s * 0.55);
      ctx.quadraticCurveTo(x, y + s * 1.05, x - s * 0.55, y + s * 0.55);
      ctx.quadraticCurveTo(x - s * 0.75, y + s * 0.1, x, y - s);
      ctx.stroke();
      ctx.strokeStyle = B;
      line(ctx, x - s * 0.8, y + s * 0.95, x + s * 0.8, y + s * 0.95);
      break;
    case 'nappe': // Boue : nappe ondulée + bulles
      ctx.strokeStyle = A;
      ctx.beginPath();
      for (let i = 0; i <= 12; i++) {
        const px = x - s + (i / 12) * s * 2;
        const py = y + s * 0.45 + Math.sin(i * 1.4 + t * 3) * s * 0.14;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.stroke();
      ctx.fillStyle = B;
      for (const dx of [-0.5, 0, 0.5]) {
        ctx.beginPath();
        ctx.arc(x + dx * s, y - s * 0.1 - Math.abs(dx) * s * 0.2,
          s * 0.17, 0, TAU);
        ctx.fill();
      }
      break;
    case 'spirale': // Trombe : spirale
      ctx.strokeStyle = A;
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const a = (i / 40) * TAU * 2.2 + t * 4;
        const r = s * (0.12 + (i / 40) * 0.85);
        const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r * 0.8;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.stroke();
      break;
    case 'zigzag': // Conduction : éclair dentelé
      ctx.strokeStyle = A;
      poly([[x + s * 0.35, y - s], [x - s * 0.3, y - s * 0.05],
        [x + s * 0.08, y - s * 0.05], [x - s * 0.35, y + s]], false);
      ctx.stroke();
      ctx.strokeStyle = B;
      ctx.beginPath();
      ctx.ellipse(x, y + s * 0.95, s * 0.85, s * 0.22, 0, 0, TAU);
      ctx.stroke();
      break;
    case 'mur': // Gel de vague : mur crénelé
      ctx.strokeStyle = A;
      poly([[x - s * 0.8, y + s * 0.9], [x - s * 0.8, y - s * 0.4],
        [x - s * 0.4, y - s * 0.4], [x - s * 0.4, y - s * 0.85],
        [x + s * 0.1, y - s * 0.85], [x + s * 0.1, y - s * 0.4],
        [x + s * 0.8, y - s * 0.4], [x + s * 0.8, y + s * 0.9]]);
      ctx.stroke();
      ctx.strokeStyle = B;
      line(ctx, x - s * 0.8, y + s * 0.25, x + s * 0.8, y + s * 0.25);
      break;
    case 'brume': // Poussière : traits horizontaux décalés
      for (let i = 0; i < 4; i++) {
        ctx.strokeStyle = i % 2 ? B : A;
        const cy = y - s * 0.6 + i * s * 0.4;
        const off = Math.sin(t * 2 + i * 1.7) * s * 0.15;
        line(ctx, x - s * 0.85 + off, cy, x + s * (i % 2 ? 0.45 : 0.85) + off, cy);
      }
      break;
    case 'onde': // Paratonnerre : ondes au sol
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = i % 2 ? B : A;
        ctx.beginPath();
        ctx.ellipse(x, y + s * 0.75, s * (0.35 + i * 0.3),
          s * (0.12 + i * 0.1), 0, Math.PI * 1.05, Math.PI * 1.95);
        ctx.stroke();
      }
      ctx.strokeStyle = ink;
      line(ctx, x, y - s * 0.9, x, y + s * 0.7);
      break;
    case 'eclats': // Éclats : triangles projetés
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.4;
        const cx = x + Math.cos(a) * s * 0.62, cy = y + Math.sin(a) * s * 0.62;
        ctx.fillStyle = i % 2 ? B : A;
        poly([[cx + Math.cos(a) * s * 0.34, cy + Math.sin(a) * s * 0.34],
          [cx + Math.cos(a + 2.4) * s * 0.2, cy + Math.sin(a + 2.4) * s * 0.2],
          [cx + Math.cos(a - 2.4) * s * 0.2, cy + Math.sin(a - 2.4) * s * 0.2]]);
        ctx.fill();
      }
      break;
    case 'rafale': // Orage : rafales divergentes
      for (const side of [-1, 1]) {
        ctx.strokeStyle = side < 0 ? A : B;
        for (let i = 0; i < 3; i++) {
          const cy = y - s * 0.5 + i * s * 0.5;
          poly([[x + side * s * 0.15, cy],
            [x + side * s * 0.6, cy - s * 0.18],
            [x + side * s, cy]], false);
          ctx.stroke();
        }
      }
      break;
    case 'flocon': // Tempête de neige : flocon à 6 branches
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + t * 0.3;
        ctx.strokeStyle = i % 2 ? B : A;
        line(ctx, x, y, x + Math.cos(a) * s, y + Math.sin(a) * s);
        const bx = x + Math.cos(a) * s * 0.62, by = y + Math.sin(a) * s * 0.62;
        line(ctx, bx, by, bx + Math.cos(a + 0.7) * s * 0.3,
          by + Math.sin(a + 0.7) * s * 0.3);
        line(ctx, bx, by, bx + Math.cos(a - 0.7) * s * 0.3,
          by + Math.sin(a - 0.7) * s * 0.3);
      }
      break;
    case 'fracture': // Bris de gel : fracture rayonnante
      ctx.strokeStyle = A;
      poly([[x, y - s], [x - s * 0.15, y - s * 0.3], [x + s * 0.2, y],
        [x - s * 0.1, y + s * 0.45], [x + s * 0.15, y + s]], false);
      ctx.stroke();
      ctx.strokeStyle = B;
      line(ctx, x - s * 0.15, y - s * 0.3, x - s * 0.85, y - s * 0.6);
      line(ctx, x + s * 0.2, y, x + s * 0.9, y - s * 0.25);
      line(ctx, x - s * 0.1, y + s * 0.45, x - s * 0.8, y + s * 0.75);
      break;
    default:
      ctx.strokeStyle = ink;
      ctx.beginPath();
      ctx.arc(x, y, s * 0.7, 0, TAU);
      ctx.stroke();
      break;
  }
  ctx.restore();
}
function drawInteractionLabel(ctx, e, x, yTop, fade) {
  const name = String(e.interactionName || '').toUpperCase();
  if (!name) return;
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(name).width + 22;
  ctx.fillStyle = rgba(CREAM, 0.92);
  rr(ctx, x - w / 2, yTop - 13, w, 26, 4);
  ctx.fill();
  ctx.strokeStyle = rgba(INK, 0.9);
  ctx.lineWidth = 2.2;
  rr(ctx, x - w / 2, yTop - 13, w, 26, 4);
  ctx.stroke();
  // Deux pastilles élémentaires : la paire se lit sans le texte.
  const colsA = colorsOf({ element: e.pair?.[0] || e.element });
  const colsB = colorsOf({ element: e.pair?.[1] || e.element2 });
  ctx.fillStyle = rgba(colsA.color, 1);
  ctx.fillRect(x - w / 2, yTop - 13, 7, 26);
  ctx.fillStyle = rgba(colsB.color, 1);
  ctx.fillRect(x + w / 2 - 7, yTop - 13, 7, 26);
  ctx.fillStyle = rgba(INK, 1);
  ctx.fillText(name, x, yTop + 1);
  ctx.restore();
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
  // Vague 2 : forme code par archétype x grammaire, emprise moteur
  // exacte (w/h/radius/range). Aucun pointillé en production ;
  // plein = actif, fin pâle = télégraphe à venir.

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
  if (e.ult && fxAge <= 0.05) {
    // Climax ultime bref (3 frames) : burst de grammaire borné à
    // l'emprise de l'effet, jamais un voile plein écran durable.
    const flashK = 1 - fxAge / 0.05;
    grammarBurst(ctx, e.element, x, y, Math.min(fxBaseR, 90), cols,
      flashK, t, 103, facing > 0 ? 0 : Math.PI);
    drawContactSpark(ctx, x + facing * Math.min(fxBaseR, 90) * 0.6, y,
      facing > 0 ? 0 : Math.PI, 40, cols, flashK);
    ctx.globalAlpha = fade;
  } else if (progress !== null && progress < 0.16 && !e.telegraph && e.element) {
    // Anticipation : matière de grammaire qui converge vers le centre
    // de l'effet pendant sa croissance, direction rentrante lisible.
    const k = progress / 0.16;
    suctionVectors(ctx, e.element, x, y, Math.min(fxBaseR, 80) * (1.15 - 0.35 * k),
      cols, (0.2 + 0.4 * k) * fade, t, true);
    ctx.globalAlpha = fade;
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
      clamp(fxBaseR * 0.4, 18, e.ult ? 48 : 38),
      cols, sparkK * fade);
    ctx.globalAlpha = fade;
  }

  if (kind === 'interaction') {
    // Phénomène neutre : disque bicolore, anneau au rayon exact,
    // forme de la paire, nom au-dessus. Télégraphe pâle puis actif plein.
    const r = Math.max(24, num(e.radius, 80));
    const tele = Math.max(0.01, num(e.telegraph, 0.25));
    const teleK = clamp(fxAge / tele, 0, 1);
    const active = fxAge >= tele;
    const colsA = colorsOf({ element: e.pair?.[0] || e.element });
    const colsB = colorsOf({ element: e.pair?.[1] || e.element2 });
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = rgba(colsA.color, active ? 0.20 : 0.10);
    ctx.beginPath(); ctx.arc(x, y, r, Math.PI / 2, Math.PI * 1.5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = rgba(colsB.color, active ? 0.20 : 0.10);
    ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    // Anneau exact : pâle et fin en télégraphe, encre plein en actif.
    ctx.strokeStyle = rgba(INK, active ? 0.9 : 0.4);
    ctx.lineWidth = active ? 3 : 1.8;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    if (!active) {
      // Anneau intérieur qui se referme sur le rayon exact à l'activation.
      ctx.strokeStyle = rgba(colsA.color, 0.85);
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(x, y, r * (0.35 + 0.65 * teleK), 0, TAU); ctx.stroke();
    } else {
      ctx.strokeStyle = rgba(colsA.color, 0.9);
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, y, r - 4, Math.PI / 2, Math.PI * 1.5); ctx.stroke();
      ctx.strokeStyle = rgba(colsB.color, 0.9);
      ctx.beginPath(); ctx.arc(x, y, r - 4, -Math.PI / 2, Math.PI / 2); ctx.stroke();
    }
    drawInteractionShape(ctx, e.shape, x, y, Math.min(42, r * 0.48),
      colsA, colsB, fade * (active ? 1 : 0.55 + 0.45 * teleK), t);
    drawElementGlyph(ctx, e.pair?.[0] || e.element, x - r * 0.68, y,
      11, -Math.PI / 2, colsA, 0.9 * fade, 31);
    drawElementGlyph(ctx, e.pair?.[1] || e.element2, x + r * 0.68, y,
      11, -Math.PI / 2, colsB, 0.9 * fade, 47);
    drawInteractionLabel(ctx, e, x, y - r - 20, fade);
    ctx.globalAlpha = 1;
  } else if (kind === 'arc' || kind === 'reseau-orage') {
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
      const tr = 30 + Math.sin(t * 16) * 3;
      for (let i = 0; i < 4; i++) {
        const a0 = i * Math.PI / 2 + 0.35;
        ctx.beginPath();
        ctx.ellipse(tx, ty, tr * 0.78, tr, 0, a0, a0 + 0.85);
        ctx.stroke();
      }
      ctx.fillStyle = rgba(cols.color2, 0.95);
      ctx.beginPath();
      ctx.arc(tx, ty, 3.5, 0, TAU);
      ctx.fill();
    } else {
      const [lx, ly] = pts[pts.length - 1];
      grammarBurst(ctx, 'foudre', lx, ly, 40, cols, 0.85 * fade, t, 107);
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
    // Plaques soulevées en séquence (5 plaques, progression = temps) :
    // masses facettées qui montent du sol puis retombent.
    {
      const count = Math.max(1, Math.round(num(e.count, 5)));
      const prog = progress === null ? 0.5 : progress;
      for (let i = 0; i < count; i++) {
        const fx = x - w / 2 + ((i + 0.5) / count) * w;
        const local = clamp(prog * count - i, 0, 1);
        const rise = Math.sin(local * Math.PI) * 118;
        if (rise > 4) {
          const pw = w / count * 0.44;
          ctx.fillStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.94 * fade);
          ctx.strokeStyle = rgba(INK, 0.8 * fade);
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(fx - pw, y + 2);
          ctx.lineTo(fx - pw * 0.72, y - rise);
          ctx.lineTo(fx + pw * 0.55, y - rise - 10);
          ctx.lineTo(fx + pw, y + 2);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = rgba(CREAM, 0.9 * fade);
          ctx.lineWidth = 2.6;
          line(ctx, fx - pw * 0.72, y - rise, fx + pw * 0.55, y - rise - 10);
          ctx.strokeStyle = 'rgba(20,12,5,0.55)';
          ctx.lineWidth = 1.6;
          line(ctx, fx - pw * 0.2, y - rise, fx + pw * 0.1, y - 4);
          for (let j = 0; j < 3; j++) {
            grammarMark(ctx, 'terre', fx + (j - 1) * pw * 0.7,
              y - rise - 18 - hash(i * 457 + j) * 16, -Math.PI / 2,
              9 + hash(i * 461 + j) * 6, cols, 0.9 * fade, t, i * 9 + j);
          }
        }
      }
      ctx.strokeStyle = rgba(INK, 0.85 * fade);
      ctx.lineWidth = 3;
      line(ctx, x - w / 2, y + 2, x + w / 2, y + 2);
    }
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
    // Le cône ne passe jamais sous le sol : clip à la plateforme sous
    // l'origine (bord bas du trapèze moteur tronqué au sol).
    ctx.save();
    const coneGround = platformBelow(x, y)?.top ?? 0;
    if (coneGround !== null && coneGround > y - halfH) {
      ctx.beginPath();
      ctx.rect(x - range - 60, y - halfH - 60, range * 2 + 120,
        coneGround + 2 - (y - halfH - 60));
      ctx.clip();
    }
    ctx.globalCompositeOperation = 'multiply';
    // Lavis dilué en forme de flamme (pointe effilée, pas de trapèze).
    const grad = rgba(cols.color, 0.16); // aplat deux tons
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
    // Portée lue aux pointes des langues, aucun tick rectiligne.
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
    ctx.restore();
  } else if (kind === 'phenix') {
    // Comète phénix : orbe incandescente, ailes de flamme latérales,
    // queue de braises opposée à la trajectoire.
    const ang = Math.atan2(num(e.vy, 0), num(e.vx, facing));
    const r = num(e.radius, 56);
    // Queue d'historique de la comète, opposée au trajet réel.
    const hist = trailPoints(e, x, y, t, 0.34);
    if (hist.length >= 2) {
      ribbonBand(ctx, hist, r * 0.72, 3, rgba(cols.color, 0.22 * fade));
      grammarPath(ctx, 'feu', hist, cols, 0.85 * fade, 6, t, 109);
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.globalCompositeOperation = 'multiply';
    const flap = Math.sin(t * 21) * 0.25;
    for (const side of [-1, 1]) {
      ctx.fillStyle = rgba(cols.color, 0.58);
      ctx.beginPath();
      ctx.moveTo(r * 0.2, side * r * 0.26);
      ctx.quadraticCurveTo(-r * 0.45, side * r * (0.92 + flap),
        -r * 1.12, side * r * (0.74 + flap));
      ctx.quadraticCurveTo(-r * 0.68, side * r * 0.4, -r * 0.4, side * r * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = rgba(cols.color2, 0.62);
      ctx.beginPath();
      ctx.moveTo(r * 0.1, side * r * 0.22);
      ctx.quadraticCurveTo(-r * 0.5, side * r * (0.92 + flap),
        -r * 1.05, side * r * (0.7 + flap));
      ctx.quadraticCurveTo(-r * 0.64, side * r * 0.38, -r * 0.4, side * r * 0.15);
      ctx.closePath();
      ctx.fill();
    }
    // Queue de flammes.
    for (let i = -2; i <= 2; i++) {
      const len = r * (1.12 - Math.abs(i) * 0.2)
        * (0.85 + 0.3 * Math.sin(t * 26 + i * 1.9));
      ctx.fillStyle = rgba(i % 2 ? cols.color : cols.color2, 0.65);
      ctx.beginPath();
      ctx.moveTo(-r * 0.4, i * r * 0.28);
      ctx.quadraticCurveTo(-r - len * 0.5, i * r * 0.5, -r - len, i * r * 0.18);
      ctx.quadraticCurveTo(-r - len * 0.4, i * r * 0.05, -r * 0.4, i * r * 0.1);
      ctx.closePath();
      ctx.fill();
    }
    // Comète : noyau dense réduit, le bord avant de l'ellipse moteur
    // est marqué par un arc encre, pas par une orbe pleine.
    ctx.strokeStyle = rgba(INK, 0.85);
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * 0.82, 0, -1.15, 1.15);
    ctx.stroke();
    // Noyau réduit décalé à la tête de comète : le corps du
    // combattant (dessiné après l'effet) reste entièrement visible.
    ctx.fillStyle = rgba(cols.color, 0.92);
    ctx.beginPath();
    ctx.ellipse(r * 0.55, 0, r * 0.34, r * 0.3, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(cols.color2, 0.95);
    ctx.beginPath();
    ctx.ellipse(r * 0.62, 0, r * 0.19, r * 0.15, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(CREAM, 0.95);
    ctx.beginPath();
    ctx.arc(r * 0.62, -r * 0.09, r * 0.12, 0, TAU);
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
    if (e.element) {
      for (let i = 0; i < 3; i++) {
        const frac = 0.25 + i * 0.28;
        grammarMark(ctx, e.element, x, y - h * frac, -Math.PI / 2,
          clamp(w * 0.42, 12, 30), cols, 0.8 * fade, t, i * 11 + 5);
      }
    }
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
    const hFull = num(e.h, num(e.height, 105));
    const h = hFull * (0.4 + 0.6 * grow);
    // Traînée d'historique au sol (vague/glacier voyageurs).
    const hist = trailPoints(e, x, y, t, 0.4);
    if (hist.length >= 2 && Math.abs(num(e.vx, 0)) > 30) {
      grammarPath(ctx, e.element || 'eau',
        hist.map(([hx, hy]) => [hx, hy - 6]), cols, 0.6 * fade, 5, t, 113);
    }
    // Front lu à la crête en S, aucun trait rectiligne (artefact).
    const grad = rgba(cols.color, e.element === 'eau' ? 0.58 : 0.42);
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
    // Filets S internes : la masse est un ruban enroulé, pas un bloc.
    if (e.element === 'eau') {
      for (let i = 0; i < 3; i++) {
        const yy = y - h * (0.3 + i * 0.24);
        grammarPath(ctx, 'eau',
          [[x - facing * w * 0.42, yy + 14], [x - facing * w * 0.12, yy - 12],
           [x + facing * w * 0.2, yy + 12], [x + facing * w * 0.44, yy - 16]],
          cols, 0.95 * fade, 7, t, 121 + i);
      }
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
    if (e.element) {
      grammarPath(ctx, e.element,
        [[x - w / 2, y], [x, y - 10], [x + w / 2, y]], cols, 0.8 * fade, 4.4, t, 127);
    }
    ctx.strokeStyle = rgba(INK, 0.8 * fade);
    ctx.lineWidth = 2.6;
    line(ctx, x - w / 2, y + 3, x + w / 2, y + 3);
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
    // Colonne de chevrons dans l'emprise exacte (largeur = diamètre
    // moteur) ; aucun contour elliptique fermé (disque/bouclier).
    suctionVectors(ctx, e.element || 'air', x, y, w * 0.42, cols, 0.85 * fade, t, true);
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 11; i++) {
      const f01 = i / 10;
      const ey = baseY - f01 * h;
      const ew = w * (0.32 + 0.68 * f01) * (0.9 + 0.1 * Math.sin(t * 8 + i));
      const ex = x + Math.sin(t * 5 + i * 0.9) * 7 * f01;
      ctx.strokeStyle = rgba(INK, 0.55 * fade);
      ctx.lineWidth = 7.7 - f01 * 2.5;
      ctx.beginPath();
      ctx.ellipse(ex, ey, ew / 2, ew * 0.14, 0, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = rgba(i % 2 ? cols.color2 : cols.color,
        Math.max(0.62, 0.28 + 0.55 * (1 - f01 * 0.55)) * fade);
      ctx.lineWidth = 5.5 - f01 * 2.5;
      ctx.beginPath();
      ctx.ellipse(ex, ey, ew / 2, ew * 0.14, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 5; i++) {
      grammarMark(ctx, 'air', x + Math.sin(t * 6 + i * 1.7) * w * 0.16,
        baseY - h * (0.12 + i * 0.19), -Math.PI / 2, 15, cols,
        0.9 * fade, t, 141 + i);
    }
  } else if (kind.includes('explosion') || kind.includes('ring') || kind.includes('anneau') || kind.includes('seisme') || kind.includes('shock')) {
    // Onde de choc expansée.
    const p = progress === null ? (t % 0.7) / 0.7 : progress;
    const maxR = num(e.radius, num(e.r, 130));
    const r = maxR * (0.15 + 0.85 * p);
    // Burst de grammaire dont les pointes touchent le rayon moteur ;
    // le centre reste lisible, le combattant n'est pas recouvert.
    if (e.element) {
      grammarBurst(ctx, e.element, x, y, maxR, cols,
        0.9 * fade * (1 - p * 0.55), t, 131, e.fan ? (facing > 0 ? 0 : Math.PI) : null);
    }
    ctx.globalCompositeOperation = 'multiply';
    // Front d'explosion en arcs interrompus au rayon moteur, jamais
    // de disque plein qui avale les deux combattants.
    ctx.strokeStyle = rgba(cols.color2, 0.7 * (1 - p));
    ctx.lineWidth = 5 * (1 - p) + 1.5;
    for (let i = 0; i < 5; i++) {
      const a0 = i * TAU / 5 + hash(i * 31) * 0.3;
      ctx.beginPath();
      ctx.arc(x, y, r, a0, a0 + 0.72);
      ctx.stroke();
    }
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
    if (e.element) {
      grammarMark(ctx, e.element,
        x + Math.cos(ang) * len, y + Math.sin(ang) * len, ang,
        clamp(thick * 0.9, 14, 36), cols, 0.9 * fade, t, 137);
    }
  } else if (kind.includes('slash') || kind.includes('lame')) {
    // Arc de lame.
    const r = num(e.radius, num(e.r, 74));
    const sweep = progress === null ? 0.6 : progress;
    const a0 = -1.25 + sweep * 0.7;
    const a1 = a0 + 1.5;
    if (e.element) {
      const arcPts = [];
      for (let i = 0; i <= 8; i++) {
        const a = a0 + (a1 - a0) * (i / 8);
        const aa = facing > 0 ? a : Math.PI - a;
        arcPts.push([x + Math.cos(aa) * r, y + Math.sin(aa) * r]);
      }
      grammarPath(ctx, e.element, arcPts, cols, 0.9 * fade, 5, t, 139);
    }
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
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + t * 0.7;
      grammarMark(ctx, 'glace', x + Math.cos(a) * r * 0.55, y + Math.sin(a) * ry * 0.55,
        a, clamp(r * 0.3, 12, 34), cols, 0.8 * fade, t, i * 13 + 7);
    }
    ctx.strokeStyle = rgba(INK, 0.8 * fade);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(x, y, num(e.radius, num(e.r, 150)), num(e.h, num(e.height, r * 2)) / 2, 0, 0, TAU);
    ctx.stroke();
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
    if (e.element) {
      for (let i = 0; i < 4; i++) {
        grammarMark(ctx, e.element, x - w / 2 + ((i + 0.5) / 4) * w, y - h * 0.42,
          Math.PI / 2, clamp(w * 0.14, 14, 36), cols, 0.8 * fade, t, i * 17 + 11);
      }
    }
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
    if (e.element) {
      grammarMark(ctx, e.element, x, y - r * 0.45, -Math.PI / 2,
        clamp(r * 0.5, 16, 44), cols, 0.75 * fade, t, 149);
    }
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
    // Bord exact de la zone dès la première frame (le remplissage
    // croît, la frontière dangereuse ne ment jamais), vecteurs de
    // grammaire rentrants : nova/aspiration lisible.
    {
      const rFull = num(e.radius, num(e.r, num(e.w, 190) / 2));
      const ryFull = num(e.h, num(e.height, num(e.radius, 95) * 2)) / 2;
      // Bord dangereux en arcs interrompus sur l'ellipse moteur.
      ctx.strokeStyle = rgba(INK, 0.8 * fade);
      ctx.lineWidth = 2.8;
      for (let i = 0; i < 6; i++) {
        const a0 = i * TAU / 6 + 0.22;
        ctx.beginPath();
        ctx.ellipse(x, y, rFull, ryFull, 0, a0, a0 + 0.62);
        ctx.stroke();
      }
      if (e.element) {
        suctionVectors(ctx, e.element, x, y, rFull * 0.6, cols,
          0.45 * fade, t, true);
        grammarMark(ctx, e.element, x, y, facing > 0 ? 0 : Math.PI,
          clamp(rFull * 0.34, 12, 32), cols, 0.8 * fade, t, 151);
      }
    }
    const grad = rgba(cols.color, 0.16); // aplat deux tons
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

  // Mur/flaque neutres d'interaction : nom + forme au-dessus de
  // l'emprise, même lecture que les phénomènes en zone.
  if (e.interactionName && kind !== 'interaction') {
    const topY = kind.includes('pillar') ? y - num(e.h, 90) : y;
    const colsA2 = colorsOf({ element: e.pair?.[0] || e.element });
    const colsB2 = colorsOf({ element: e.pair?.[1] || e.element2 });
    drawInteractionShape(ctx, e.shape, x, topY - 34, 20,
      colsA2, colsB2, fade, t);
    drawInteractionLabel(ctx, e, x, topY - 66, fade);
  }
  // Pas de motif superposé : la forme de l'action porte seule la
  // lecture, aucune image dominante par-dessus la hitbox.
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
    ctx.ellipse(x, y, Math.min(baseR, 90) * (0.3 + rp * 0.8), Math.min(baseR, 90) * (0.3 + rp * 0.8) * 0.42, 0, 0.3, Math.PI - 0.3);
    ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const emberBaseY = kind.includes('pillar') || kind.includes('wave') || kind.includes('trap') ? y : y + num(e.radius, 60) * 0.5;
  const emberW = num(e.w, num(e.width, num(e.radius, 90) * 1.6));
  for (let i = 0; i < 7; i++) {
    const phase = (t * (0.55 + hash(i * 181) * 0.7) + hash(i * 191)) % 1;
    const ex = x + (hash(i * 193) - 0.5) * emberW + Math.sin(t * 6 + i * 2.2) * 5;
    const ey = emberBaseY - phase * (70 + hash(i * 197) * 80);
    // Matière signée (vague 6) : glyphe de l'élément plutôt que disque.
    if (e.element && ELEMENT_FX[e.element]) {
      drawElementGlyph(ctx, e.element, ex, ey, 4 + hash(i * 199) * 5.5,
        -Math.PI / 2 + Math.sin(t * 7 + i) * 0.4, cols,
        0.55 * fade * (1 - phase), i * 11);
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
  // Vague 2 : aucun fond image. Anneau de déclenchement au rayon
  // moteur exact quand il existe, bord de boîte exact une fois armé
  // (pâle pulsant avant armement), durée restante sur le bord bas.
  if (!o.platform) {
    const trig = num(o.triggerRadius, 0);
    if (trig > 0) {
      // Rayon de déclenchement : ticks aux deux bords au sol + vecteurs
      // courts, aucun anneau fermé autour de l'objet.
      const aspiration = type.includes('vortex-rappel')
        || type.includes('poche-vide') || type.includes('cyclone-aspirant');
      if (o.element !== 'feu' && o.element !== 'eau' && !aspiration) {
        ctx.strokeStyle = rgba(INK, (armed ? 0.75 : 0.4) * lifeK);
        ctx.lineWidth = 2.6;
        for (const side of [-1, 1]) {
          line(ctx, x + side * trig, y + h / 2 - 14, x + side * trig, y + h / 2 + 2);
        }
      }
      if (o.element) {
        suctionVectors(ctx, o.element, x, y,
          trig * (aspiration ? 0.85 : 0.55), cols,
          (armed ? (aspiration ? 0.9 : 0.45) : 0.25) * lifeK, t, true);
      }
    }
    // Feu/Eau : aucun coin ni barre rectangulaire (artefacts lus
    // comme des carrés parasites) ; la forme porte l'emprise.
    const noFrame = type.includes('vortex-rappel') || type.includes('poche-vide')
      || type.includes('cyclone-aspirant') || type.includes('onde-faille')
      || type.includes('faille-sismique');
    if (o.element !== 'feu' && o.element !== 'eau' && !noFrame) {
      exactBorder(ctx, x, y, w, h, cols,
        (armed ? 0.55 : 0.3) * lifeK, lifeK);
    }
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
      ctx.ellipse(x, y + 6, (w / 2) * 0.82 * squash, (h / 2 + 16) / squash, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      for (const dx of [-24, 0, 24]) {
        grammarMark(ctx, 'air', x + dx, y + h / 2 + 18, -Math.PI / 2,
          14, cols, 0.85, t, 151 + dx);
      }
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
      ctx.moveTo(x - w / 2, top + 4);
      ctx.lineTo(x - w * 0.34, top);
      ctx.lineTo(x + w * 0.38, top);
      ctx.lineTo(x + w / 2, top + 6);
      ctx.lineTo(x + dir * w * 0.2, top + h + 20);
      ctx.lineTo(x - dir * w * 0.28, top + h + 8);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = rgba(CREAM, 0.9);
      ctx.lineWidth = 2.6;
      line(ctx, x - w * 0.34, top + 1.5, x + w * 0.38, top + 1.5);
      for (let i = 0; i < 5; i++) {
        const fx = x - w / 2 + ((i + 0.5) / 5) * w;
        grammarMark(ctx, 'terre', fx, top + h + 16 + hash(i * 431) * 6,
          -Math.PI / 2, 8 + hash(i * 433) * 5, cols, 0.85, t, i * 7);
      }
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
      ctx.strokeStyle = rgba(CREAM, 0.9);
      ctx.lineWidth = 2.6;
      line(ctx, x - w * 0.36, top + 1.5, x + w * 0.38, top + 1.5);
      ctx.strokeStyle = 'rgba(20,12,5,0.5)';
      ctx.lineWidth = 1.6;
      line(ctx, x - w * 0.2, top + 4, x - w * 0.05, top + h - 3);
      line(ctx, x + w * 0.22, top + 4, x + w * 0.1, top + h - 4);
      for (let i = 0; i < 6; i++) {
        const fx = x - w / 2 + ((i + 0.5) / 6) * w;
        grammarMark(ctx, 'terre', fx, top + h + 5 + hash(i * 437) * 5,
          -Math.PI / 2, 7 + hash(i * 439) * 5, cols,
          0.85 * Math.max(0.25, lifeK), t, i * 11);
      }
      if (lifeK < 0.35) {
        ctx.strokeStyle = 'rgba(10,14,24,0.7)';
        for (let i = 0; i < 4; i++) {
          const fx = x + (hash(i * 419) - 0.5) * w * 0.8;
          line(ctx, fx, top + 3, fx + (hash(i * 421) - 0.5) * 18, top + h - 3);
        }
      }
    } else if (type.includes('bulle-flottaison')) {
      // Bulle de flottaison : dôme translucide, dessus plat = surface
      // solide moteur, rubans S sous la coque.
      ctx.fillStyle = rgba(cols.color, 0.13);
      ctx.strokeStyle = rgba(cols.color2, 0.95);
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(x, y, w * 0.4, h / 2 + 9, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      grammarPath(ctx, 'eau',
        [[x - w * 0.32, top + h * 0.55], [x - w * 0.1, top + h * 0.3],
         [x + w * 0.12, top + h * 0.6], [x + w * 0.32, top + h * 0.35]],
        cols, 0.8, 3, t, 9);
      ctx.fillStyle = 'rgba(250,245,234,0.9)';
      ctx.beginPath();
      ctx.arc(x - w * 0.26, top + h * 0.45, 4, 0, TAU);
      ctx.fill();
    } else if (type.includes('rempart') || type.includes('mur')) {
      // Mur : plaques facettées empilées dans la boîte exacte, joints
      // encre, dessus = surface solide moteur.
      const rows = Math.max(3, Math.round(h / 38));
      for (let i = 0; i < rows; i++) {
        const ry = top + (i / rows) * h, rh = h / rows;
        const off = (i % 2 ? 1 : -1) * w * 0.06;
        ctx.fillStyle = rgba(i % 2 ? cols.color : cols.color2, 0.88);
        ctx.strokeStyle = rgba(INK, 0.75);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - w / 2 + 3, ry + rh);
        ctx.lineTo(x - w / 2 + 7 + off, ry + 2);
        ctx.lineTo(x + w / 2 - 7 + off, ry + 2);
        ctx.lineTo(x + w / 2 - 3, ry + rh);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = 'rgba(20,12,5,0.5)';
        ctx.lineWidth = 1.5;
        line(ctx, x - w * 0.18 + off, ry + 3, x - w * 0.05, ry + rh - 2);
        line(ctx, x + w * 0.2 + off, ry + 3, x + w * 0.08, ry + rh - 2);
      }
      ctx.strokeStyle = rgba(CREAM, 0.9);
      ctx.lineWidth = 2.6;
      line(ctx, x - w / 2 + 3, top + 1.5, x + w / 2 - 3, top + 1.5);
      ctx.strokeStyle = 'rgba(12,8,4,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - w * 0.9, top + h + 2);
      ctx.lineTo(x - w * 0.3, top + h - 3);
      ctx.lineTo(x + w * 0.25, top + h + 2);
      ctx.lineTo(x + w * 0.95, top + h - 2);
      ctx.stroke();
      for (let i = 0; i < 5; i++) {
        const fx = x - w * 0.85 + i * w * 0.42;
        grammarMark(ctx, 'terre', fx, top + h + 7 + hash(i * 443) * 5,
          -Math.PI / 2, 8 + hash(i * 449) * 5, cols, 0.9, t, i * 13);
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
  } else if (type.includes('aiguille-plantee')) {
    // Aiguille plantée : pointe verticale fichée au sol, base gelée
    // rectangulaire exacte, barres de gel, piège lisible.
    const baseY = y + h / 2;
    ctx.fillStyle = rgba(cols.color, 0.35);
    ctx.fillRect(x - w, baseY - 6, w * 2, 8);
    ctx.strokeStyle = rgba(INK, 0.85);
    ctx.lineWidth = 2.2;
    ctx.strokeRect(x - w, baseY - 6, w * 2, 8);
    ctx.fillStyle = rgba(cols.color, 0.94);
    ctx.strokeStyle = rgba(INK, 0.85);
    ctx.beginPath();
    ctx.moveTo(x, y - h / 2);
    ctx.lineTo(x + w * 0.32, baseY - 4);
    ctx.lineTo(x - w * 0.32, baseY - 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = rgba(CREAM, 0.92);
    ctx.lineWidth = 2;
    line(ctx, x, y - h / 2 + 4, x, baseY - 6);
    for (const dx of [-w * 0.62, w * 0.62]) {
      grammarMark(ctx, 'glace', x + dx, baseY - 12, -Math.PI / 2, 13,
        cols, 0.9, t, 191 + dx);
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
  } else if (type.includes('onde-faille')) {
    // Poing de faille : blocs facettés qui jaillissent en succession
    // le long de la zone moteur, hauteur croissante puis retombée.
    const tw = num(o.triggerW, w * 2.4);
    const dirF = num(o.spec?.dir, 1) >= 0 ? 1 : -1;
    const baseY = y + h / 2;
    const n = 7;
    for (let i = 0; i < n; i++) {
      const order = dirF > 0 ? i : n - 1 - i;
      const grow2 = clamp((num(o.age, 0) - order * 0.045) / 0.16, 0, 1);
      if (grow2 <= 0) continue;
      const fx = x - tw / 2 + ((i + 0.5) / n) * tw;
      const wave = Math.sin((i / (n - 1)) * Math.PI);
      const fh = (26 + wave * 62) * grow2 * Math.max(0.3, lifeK);
      const bw = tw / n * 0.52;
      ctx.fillStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.92);
      ctx.strokeStyle = rgba(INK, 0.7);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(fx - bw, baseY);
      ctx.lineTo(fx - bw * 0.55, baseY - fh);
      ctx.lineTo(fx + bw * 0.4, baseY - fh - 6);
      ctx.lineTo(fx + bw, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = rgba(CREAM, 0.85);
      ctx.lineWidth = 2;
      line(ctx, fx - bw * 0.55, baseY - fh, fx + bw * 0.4, baseY - fh - 6);
      ctx.strokeStyle = 'rgba(20,12,5,0.5)';
      line(ctx, fx - bw * 0.1, baseY - fh, fx + bw * 0.15, baseY - 3);
    }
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
  } else if (type.includes('cyclone-aspirant') || type.includes('poche-vide')
      || type.includes('vortex-rappel')) {
    // Cyclone aspirant / poche de vide : colonne tourbillonnante
    // aspirante, anneau de zone en pointillés qui rentre, jauge de
    // fuse avant expulsion/éclatement.
    const r = Math.min(w, h) / 2;
    const vortex = type.includes('vortex-rappel');
    const levels = vortex ? 6 : 5;
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < levels; i++) {
      const yy = y + h / 2 - (i + 0.5) * (h / levels);
      const rr2 = (w / 2) * (0.42 + i * 0.145) * (vortex ? 0.8 : 1);
      const a0 = t * (5 + i) + i;
      ctx.strokeStyle = rgba(INK, 0.45);
      ctx.lineWidth = 5.2 - i * 0.3;
      ctx.beginPath();
      ctx.ellipse(x, yy, rr2, rr2 * 0.34, 0, a0, a0 + 2.3);
      ctx.stroke();
      ctx.strokeStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.95);
      ctx.lineWidth = 3.4 - i * 0.3;
      ctx.beginPath();
      ctx.ellipse(x, yy, rr2, rr2 * 0.34, 0, a0, a0 + 2.3);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + 0.4;
      grammarMark(ctx, 'air', x + Math.cos(a) * w * 0.42,
        y + Math.sin(a) * h * 0.34, a + Math.PI, 14, cols, 0.9, t, 161 + i);
    }
    if (o.fuse != null && o.spec?.fuse) {
      const fk = clamp(o.fuse / o.spec.fuse, 0, 1);
      ctx.strokeStyle = fk < 0.25 ? '#c73e1d' : rgba(cols.color2, 0.95);
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.7, -Math.PI / 2, -Math.PI / 2 + fk * TAU);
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
  } else if (type.includes('trombe') || type.includes('noeud')) {
    // Trombe / nœud de capture : rubans S verticaux qui se resserrent
    // dans la boîte moteur, jamais un disque plein. Le bord de la
    // boîte est porté par les coins exacts de l'en-tête.
    const r = Math.max(w, h) / 2;
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 2; i++) {
      const pts = [];
      const rr2 = r * (0.88 - i * 0.3);
      for (let j = 0; j <= 14; j++) {
        const a = (j / 14) * TAU + t * (i ? -2.2 : 1.6);
        pts.push([x + Math.cos(a) * rr2,
          y + Math.sin(a) * rr2 * 0.82 + Math.sin(a * 2) * 6]);
      }
      grammarPath(ctx, 'eau', pts, cols, 0.8 - i * 0.15, 5 - i, t, i * 7 + 3);
    }
    // Nœud central : boucle S resserrée.
    grammarMark(ctx, 'eau', x, y, 0, clamp(r * 0.4, 12, 26), cols, 0.9, t, 5);
    // Vecteurs : rentrants pendant l'aspiration, sortants quand la
    // fuse s'épuise (expulsion imminente) — déplacement lisible.
    const fuseK = (o.fuse != null && o.spec?.fuse)
      ? clamp(o.fuse / o.spec.fuse, 0, 1) : 1;
    suctionVectors(ctx, 'eau', x, y, r * 0.92, cols, 0.75, t, fuseK > 0.3);
    ctx.globalCompositeOperation = 'source-over';
    if (o.fuse != null && o.spec?.fuse) {
      const fk = clamp(o.fuse / o.spec.fuse, 0, 1);
      ctx.strokeStyle = fk < 0.25 ? '#c73e1d' : rgba(cols.color2, 0.95);
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.62, -Math.PI / 2, -Math.PI / 2 + fk * TAU);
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
    const grad = rgba(cols.color, 0.22); // bulle translucide, corps visible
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
    // Pas d'anneau de zone : les ticks d'en-tête bornent le rayon.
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
    const pulse = 1 + Math.sin(t * 9 + x * 0.05) * 0.08;
    ctx.globalCompositeOperation = 'multiply';
    // Cœur = marque de grammaire contenue dans la boîte moteur.
    if (o.element) {
      grammarMark(ctx, o.element, x, y, -Math.PI / 2,
        clamp(Math.min(w, h) * 0.42 * pulse, 10, 30), cols, 0.92, t, 3);
    } else {
      ctx.fillStyle = rgba(cols.color, 0.5);
      ctx.beginPath();
      ctx.ellipse(x, y, w * 0.34 * pulse, h * 0.4 * pulse, 0, 0, TAU);
      ctx.fill();
    }
    // Pointes / langues selon le type (piège = pics, mèche = flammes).
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + t * 0.7;
      const len = Math.min(w, h) * (0.5 + 0.14 * Math.sin(t * 13 + i * 2.3));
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
      ctx.arc(x, y, Math.min(w, h) * 0.58, -Math.PI / 2,
        -Math.PI / 2 + fk * TAU);
      ctx.stroke();
    }
  }
  // PV destructible : barre au-dessus de l'objet ; feu/eau = rangée
  // de braises/gouttes (aucun rectangle).
  if (o.hp != null && o.maxHp > 0 && !type.includes('noeud')) {
    const frac = clamp(o.hp / o.maxHp, 0, 1);
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = rgba(i / 5 < frac ? cols.color : cols.color2,
        i / 5 < frac ? 0.95 : 0.3);
      ctx.beginPath();
      ctx.arc(x + (i - 2) * 11, y - h / 2 - 10, 3.4, 0, TAU);
      ctx.fill();
    }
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
  if (s.element === 'glace' || type.startsWith('glace')) {
    // Plaque gelée : rectangle exact de l'emprise moteur, cristaux
    // droits affleurants, durée sur le bord avant.
    ctx.fillStyle = rgba(cols.color, 0.5);
    ctx.fillRect(x - w / 2, y - 5, w, 10);
    ctx.strokeStyle = rgba(INK, 0.85);
    ctx.lineWidth = 2.4;
    ctx.strokeRect(x - w / 2, y - 5, w, 10);
    ctx.fillStyle = rgba(cols.color2, 0.95);
    ctx.fillRect(x - w / 2, y + 3, w * lifeK, 2.5);
    const n = Math.max(5, Math.floor(w / 34));
    ctx.strokeStyle = rgba(cols.color2, 0.9);
    ctx.lineWidth = 1.8;
    for (let i = 0; i < n; i++) {
      const fx = x - w / 2 + ((i + 0.5) / n) * w;
      const fh = 7 + hash(i * 317) * 8;
      line(ctx, fx - 5, y - 5, fx, y - 5 - fh);
      line(ctx, fx, y - 5 - fh, fx + 5, y - 5);
    }
    ctx.restore();
    return;
  }
  if (s.element === 'eau') {
    // Courant détourné : trois rubans S superposés à hauteur de
    // jambes, glissant dans le sens du courant, extrémités
    // effilées — aucun trait droit, aucune barre rectangulaire.
    const dirS = num(s.dir, 1) >= 0 ? 1 : -1;
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = rgba(cols.color, 0.20 * lifeK + 0.05);
    ctx.beginPath();
    ctx.ellipse(x, y - 14, w / 2, 20, 0, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    for (let row = 0; row < 3; row++) {
      const pts = [];
      const baseY = y - 4 - row * 13;
      for (let i = 0; i <= 12; i++) {
        const fr = i / 12;
        pts.push([x - w / 2 + fr * w,
          baseY + Math.sin(fr * Math.PI * 3 + t * 4.5 * dirS + row * 1.7) * 6]);
      }
      grammarPath(ctx, 'eau', pts, cols,
        (0.95 - row * 0.18) * (0.35 + 0.65 * lifeK), 5.5 - row, t, 7 + row * 3);
    }
    // Chevrons de courant : sens de déviation lisible.
    for (let i = 0; i < 4; i++) {
      const fx = x - w / 2 + ((i + 0.5) / 4) * w;
      grammarMark(ctx, 'eau', fx, y - 18, dirS > 0 ? 0 : Math.PI,
        11, cols, 0.8 * lifeK, t, 19 + i);
    }
    ctx.restore();
    return;
  }
  // Nappe : bande basse dans l'emprise exacte, bord avant marqué.
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = rgba(cols.color, 0.34);
  ctx.beginPath();
  ctx.ellipse(x, y + 3, w / 2, 8, 0, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = rgba(INK, 0.65);
  ctx.lineWidth = 2.2;
  line(ctx, x - w / 2, y + 3, x + w / 2, y + 3);
  for (const side of [-1, 1]) line(ctx, x + side * w / 2, y - 6, x + side * w / 2, y + 5);
  ctx.strokeStyle = rgba(cols.color2, 0.95);
  ctx.lineWidth = 3;
  line(ctx, x - w / 2, y + 6, x - w / 2 + w * lifeK, y + 6);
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
    ctx.strokeStyle = '#123d78';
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
