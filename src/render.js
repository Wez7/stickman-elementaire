// render.js — Rendu Canvas 2D du jeu de combat stickman élémentaire.
// Coordonnées monde : origine au centre de l'arène, y vers le bas (voir
// docs/CONTRACT.md). Aucun asset externe, aucun import : la palette des
// éléments est dupliquée ici en repli, et f.color / p.color / e.color,
// quand ils sont fournis par le moteur, ont toujours priorité.

const TAU = Math.PI * 2;

// Palette de repli par élément (miroir de src/elements.js).
const ELEMENT_COLORS = {
  feu:    { color: '#ff5a26', color2: '#ffb347', glow: '#ff5a26' },
  eau:    { color: '#2196ff', color2: '#7fe7ff', glow: '#2196ff' },
  terre:  { color: '#b07a45', color2: '#d9b380', glow: '#b07a45' },
  air:    { color: '#c8ffe8', color2: '#6fe3b5', glow: '#6fe3b5' },
  foudre: { color: '#ffd91a', color2: '#fff3a0', glow: '#ffd91a' },
  glace:  { color: '#7fd4ff', color2: '#dff6ff', glow: '#7fd4ff' },
};
const DEFAULT_COLORS = { color: '#e8ecf4', color2: '#ffffff', glow: '#cfd8ea' };

// Distinction J1 / J2 indépendante de l'élément (même élément des deux côtés).
const PLAYER_ACCENTS = ['#f5f7fa', '#ff4d8d'];

// Géométrie de l'arène (contrat).
const MAIN = { left: -420, right: 420, top: 0 };
const THIN_PLATFORMS = [
  { x: -330, y: -150, w: 200 },
  { x: 130, y: -150, w: 200 },
  { x: -110, y: -300, w: 220 },
];
const BLAST = { left: -860, right: 860, top: -700, bottom: 560 };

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
  return `rgba(255,255,255,${a})`;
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

// Couleurs d'un objet du jeu : priorité aux couleurs fournies, repli palette.
function colorsOf(obj) {
  const base = (obj && ELEMENT_COLORS[obj.element]) || DEFAULT_COLORS;
  if (!obj) return base;
  return {
    color: obj.color || base.color,
    color2: obj.color2 || base.color2,
    glow: obj.glow || obj.color || base.glow,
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
// Particules
// ---------------------------------------------------------------------------

export class Particles {
  constructor(max = 700) {
    this.max = max;
    this.list = [];
  }

  get count() {
    return this.list.length;
  }

  clear() {
    this.list.length = 0;
  }

  // spawn(x, y, opts) — opts : count, color, color2, speed, angle, spread,
  // vx, vy, life, size, gravity, drag, shape ('circle'|'spark'|'shard'|
  // 'ring'|'smoke'), shrink, glow.
  spawn(x, y, opts = {}) {
    const count = Math.max(1, Math.floor(num(opts.count, 1)));
    const baseAngle = num(opts.angle, -Math.PI / 2);
    const spread = num(opts.spread, TAU);
    for (let i = 0; i < count; i++) {
      if (this.list.length >= this.max) this.list.shift();
      const a = baseAngle + (Math.random() - 0.5) * spread;
      const sp = num(opts.speed, 120) * (0.35 + Math.random() * 0.85);
      const life = num(opts.life, 0.6) * (0.6 + Math.random() * 0.8);
      this.list.push({
        x, y,
        vx: num(opts.vx, 0) + Math.cos(a) * sp,
        vy: num(opts.vy, 0) + Math.sin(a) * sp,
        life,
        maxLife: life,
        size: num(opts.size, 3.5) * (0.6 + Math.random() * 0.9),
        color: opts.color2 && Math.random() < 0.45 ? opts.color2 : (opts.color || '#ffffff'),
        gravity: num(opts.gravity, 0),
        drag: num(opts.drag, 1.6),
        shape: opts.shape || 'circle',
        shrink: opts.shrink !== false,
        glow: opts.glow !== false,
        rot: Math.random() * TAU,
        vr: (Math.random() - 0.5) * 14,
      });
    }
  }

  burst(x, y, color, n = 24, speed = 280) {
    this.spawn(x, y, { count: n, color, speed, life: 0.55, size: 3.6, shape: 'spark' });
    this.spawn(x, y, { count: Math.ceil(n / 2), color, speed: speed * 0.45, life: 0.8, size: 4.5, shape: 'circle' });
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
    // Passe additive pour les particules lumineuses, passe normale pour la fumée.
    for (const pass of ['glow', 'smoke']) {
      ctx.globalCompositeOperation = pass === 'glow' ? 'lighter' : 'source-over';
      for (const p of this.list) {
        const isSmoke = p.shape === 'smoke';
        if ((pass === 'smoke') !== isSmoke) continue;
        const t = clamp(p.life / p.maxLife, 0, 1);
        const fade = t < 0.7 ? t / 0.7 : 1;
        const size = p.shrink ? p.size * (0.35 + 0.65 * t) : p.size;
        if (p.shape === 'spark') {
          ctx.strokeStyle = rgba(p.color, 0.9 * fade);
          ctx.lineWidth = Math.max(1, size * 0.55);
          line(ctx, p.x, p.y, p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        } else if (p.shape === 'shard') {
          ctx.fillStyle = rgba(p.color, 0.95 * fade);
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
          ctx.strokeStyle = rgba(p.color, 0.8 * fade);
          ctx.lineWidth = Math.max(1, 3 * t);
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, TAU);
          ctx.stroke();
        } else if (isSmoke) {
          ctx.fillStyle = rgba(p.color, 0.16 * fade);
          ctx.beginPath();
          ctx.arc(p.x, p.y, size * (1.6 - t * 0.6), 0, TAU);
          ctx.fill();
        } else {
          ctx.fillStyle = rgba(p.color, 0.9 * fade);
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(0.6, size), 0, TAU);
          ctx.fill();
          if (p.glow) {
            ctx.fillStyle = rgba(p.color, 0.22 * fade);
            ctx.beginPath();
            ctx.arc(p.x, p.y, size * 2.4, 0, TAU);
            ctx.fill();
          }
        }
      }
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Arène
// ---------------------------------------------------------------------------

export function drawArena(ctx, time = 0) {
  if (!ctx) return;
  const t = num(time, 0);
  ctx.save();

  // Fond : dégradé nuit profonde, halo central froid.
  const bg = ctx.createLinearGradient(0, -850, 0, 750);
  bg.addColorStop(0, '#070b18');
  bg.addColorStop(0.45, '#0b1122');
  bg.addColorStop(0.75, '#0d0f1e');
  bg.addColorStop(1, '#05060d');
  ctx.fillStyle = bg;
  ctx.fillRect(-1250, -850, 2500, 1600);

  const halo = ctx.createRadialGradient(0, -180, 40, 0, -180, 720);
  halo.addColorStop(0, 'rgba(64,110,190,0.20)');
  halo.addColorStop(0.55, 'rgba(52,64,140,0.08)');
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(-1250, -850, 2500, 1600);

  // Étoiles / éclats lointains, déterministes, scintillement lent.
  for (let i = 0; i < 110; i++) {
    const sx = -1150 + hash(i * 3 + 1) * 2300;
    const sy = -820 + hash(i * 3 + 2) * 1250;
    const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * (0.6 + hash(i) * 1.4) + i * 1.7));
    ctx.fillStyle = `rgba(190,215,255,${0.10 + 0.30 * tw * hash(i * 7)})`;
    const s = 0.8 + hash(i * 11) * 1.8;
    ctx.fillRect(sx, sy, s, s);
  }

  // Silhouettes de piliers lointains.
  ctx.fillStyle = 'rgba(10,14,28,0.85)';
  for (let i = 0; i < 9; i++) {
    const px = -1020 + i * 255 + hash(i * 13) * 70;
    const pw = 60 + hash(i * 17) * 90;
    const ph = 260 + hash(i * 19) * 420;
    ctx.fillRect(px, 330 - ph, pw, ph + 420);
    ctx.fillStyle = 'rgba(110,160,230,0.10)';
    ctx.fillRect(px, 330 - ph, pw, 2);
    ctx.fillStyle = 'rgba(10,14,28,0.85)';
  }

  // Grand anneau rituel derrière l'arène, rotation lente.
  ctx.save();
  ctx.translate(0, -165);
  ctx.strokeStyle = 'rgba(120,180,255,0.07)';
  ctx.lineWidth = 26;
  ctx.beginPath();
  ctx.arc(0, 0, 345, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(150,205,255,0.13)';
  ctx.lineWidth = 2;
  ctx.setLineDash([46, 30]);
  ctx.lineDashOffset = -t * 9;
  ctx.beginPath();
  ctx.arc(0, 0, 372, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([8, 22]);
  ctx.lineDashOffset = t * 6;
  ctx.beginPath();
  ctx.arc(0, 0, 316, 0, TAU);
  ctx.stroke();
  ctx.restore();
  ctx.setLineDash([]);

  // Limites d'éjection : cadre pointillé très discret.
  ctx.strokeStyle = 'rgba(255,90,90,0.055)';
  ctx.lineWidth = 2;
  ctx.setLineDash([14, 18]);
  ctx.strokeRect(BLAST.left, BLAST.top, BLAST.right - BLAST.left, BLAST.bottom - BLAST.top);
  ctx.setLineDash([]);

  // Plateformes fines.
  for (const p of THIN_PLATFORMS) drawThinPlatform(ctx, p, t);

  // Plateforme principale : île flottante de pierre sombre.
  drawMainPlatform(ctx, t);

  // Poussière en suspension qui dérive.
  for (let i = 0; i < 42; i++) {
    const baseX = -780 + hash(i * 23) * 1560;
    const baseY = -560 + hash(i * 29) * 860;
    const dx = Math.sin(t * 0.22 + i * 2.3) * 26;
    const dy = Math.cos(t * 0.16 + i * 1.9) * 16;
    ctx.fillStyle = `rgba(170,205,255,${0.05 + 0.09 * hash(i * 31)})`;
    ctx.beginPath();
    ctx.arc(baseX + dx, baseY + dy, 1.1 + hash(i * 37) * 1.6, 0, TAU);
    ctx.fill();
  }

  ctx.restore();
}

function drawThinPlatform(ctx, p, t) {
  const { x, y, w } = p;
  ctx.save();
  // Halo sous la plateforme.
  const glow = ctx.createRadialGradient(x + w / 2, y + 16, 6, x + w / 2, y + 16, w * 0.62);
  glow.addColorStop(0, 'rgba(90,160,255,0.14)');
  glow.addColorStop(1, 'rgba(90,160,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - w * 0.2, y - 8, w * 1.4, 64);

  // Corps translucide biseauté.
  const body = ctx.createLinearGradient(0, y, 0, y + 16);
  body.addColorStop(0, 'rgba(46,58,86,0.96)');
  body.addColorStop(1, 'rgba(18,24,42,0.96)');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w - 14, y + 15);
  ctx.lineTo(x + 14, y + 15);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(130,175,240,0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Arête supérieure lumineuse, respiration lente.
  const pulse = 0.72 + 0.28 * Math.sin(t * 1.6 + x * 0.01);
  ctx.strokeStyle = `rgba(165,220,255,${0.85 * pulse})`;
  ctx.lineWidth = 3;
  ctx.shadowColor = 'rgba(110,190,255,0.9)';
  ctx.shadowBlur = 9;
  line(ctx, x + 2, y, x + w - 2, y);
  ctx.shadowBlur = 0;

  // Marques gravées.
  ctx.strokeStyle = 'rgba(150,195,250,0.20)';
  ctx.lineWidth = 1.5;
  for (let i = 1; i < 5; i++) {
    const mx = x + (w / 5) * i;
    line(ctx, mx, y + 4, mx, y + 11);
  }
  ctx.restore();
}

function drawMainPlatform(ctx, t) {
  ctx.save();
  const { left, right, top } = MAIN;

  // Halo sous l'île.
  const glow = ctx.createRadialGradient(0, 120, 30, 0, 120, 560);
  glow.addColorStop(0, 'rgba(70,130,230,0.16)');
  glow.addColorStop(1, 'rgba(70,130,230,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-620, -40, 1240, 420);

  // Masse rocheuse : trapèze qui s'effile en pointe.
  const rock = ctx.createLinearGradient(0, top, 0, 175);
  rock.addColorStop(0, '#2a3350');
  rock.addColorStop(0.25, '#1b233c');
  rock.addColorStop(0.7, '#111830');
  rock.addColorStop(1, '#0a0f22');
  ctx.fillStyle = rock;
  ctx.beginPath();
  ctx.moveTo(left, top);
  ctx.lineTo(right, top);
  ctx.lineTo(right - 78, top + 68);
  ctx.lineTo(150, top + 126);
  ctx.lineTo(0, top + 168);
  ctx.lineTo(-160, top + 122);
  ctx.lineTo(left + 78, top + 68);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,165,235,0.22)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Strates et fissures, découpées dans la masse.
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(140,180,240,0.10)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    const sy = top + 26 + i * 26;
    ctx.beginPath();
    ctx.moveTo(left + 20 + i * 34, sy);
    ctx.lineTo(-90, sy + 12 + hash(i * 41) * 8);
    ctx.lineTo(120, sy + 4);
    ctx.lineTo(right - 20 - i * 34, sy + 10);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(90,200,255,0.16)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 7; i++) {
    let cx = -340 + hash(i * 43) * 680;
    let cy = top + 14 + hash(i * 47) * 30;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 4; s++) {
      cx += (hash(i * 53 + s) - 0.5) * 46;
      cy += 16 + hash(i * 59 + s) * 20;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Surface de combat : bande claire + arête lumineuse.
  const surf = ctx.createLinearGradient(0, top - 6, 0, top + 14);
  surf.addColorStop(0, '#46557c');
  surf.addColorStop(1, '#232e4e');
  ctx.fillStyle = surf;
  ctx.fillRect(left, top - 5, right - left, 13);

  const pulse = 0.8 + 0.2 * Math.sin(t * 1.6);
  ctx.strokeStyle = `rgba(190,230,255,${0.95 * pulse})`;
  ctx.lineWidth = 3.5;
  ctx.shadowColor = 'rgba(120,200,255,0.95)';
  ctx.shadowBlur = 12;
  line(ctx, left, top - 5, right, top - 5);
  ctx.shadowBlur = 0;

  // Emblème central gravé dans la surface.
  ctx.strokeStyle = 'rgba(170,215,255,0.20)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, top + 2, 92, 7, 0, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, top + 2, 46, 4, 0, 0, TAU);
  ctx.stroke();

  // Coins renforcés.
  ctx.fillStyle = 'rgba(150,200,255,0.5)';
  for (const cx of [left + 4, right - 4]) {
    ctx.beginPath();
    ctx.moveTo(cx, top - 12);
    ctx.lineTo(cx + (cx < 0 ? 12 : -12), top - 5);
    ctx.lineTo(cx, top + 2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Stickman
// ---------------------------------------------------------------------------

// attackAnim peut être une chaîne, un objet {kind|type|name, t|progress} ou
// un nombre (progression). On normalise défensivement.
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
  if (progress === null) {
    const dur = state === 'ult' ? 0.9 : state === 'special' ? 0.45 : 0.3;
    progress = clamp(num(f.stateTime, 0) / dur, 0, 1);
  }
  return { kind: kind.toLowerCase(), progress: clamp(progress, 0, 1) };
}

// Courbe d'un coup : armé en arrière, frappe nette, retour.
function strikeCurve(p) {
  if (p < 0.28) return -0.35 * (p / 0.28);
  if (p < 0.48) return lerp(-0.35, 1, (p - 0.28) / 0.2);
  return lerp(1, 0, (p - 0.48) / 0.52);
}

// Pose en coordonnées locales : x vers l'avant du personnage, pieds en (0,0),
// y vers le bas (donc valeurs négatives vers le haut). ~92 px de haut.
function computePose(f, time) {
  const state = f.state || 'idle';
  const t = num(f.stateTime, 0);
  const vx = num(f.vx, 0);
  const vy = num(f.vy, 0);
  const anim = parseAnim(f, state);

  const pose = {
    bob: 0,
    roll: 0,
    hip: [0, -46],
    chest: [2, -71],
    head: [4, -84],
    // Bras avant (côté regard) et arrière : [épaule, coude, main]
    armF: [[3, -69], [12, -55], [19, -63]],
    armB: [[1, -69], [-7, -55], [2, -48]],
    // Jambes avant et arrière : [hanche, genou, pied]
    legF: [[1, -46], [11, -24], [13, 0]],
    legB: [[-1, -46], [-9, -24], [-13, 0]],
    swoosh: null, // {x,y,r,a0,a1} arc de frappe, coordonnées locales
    orb: null,    // {x,y,r} orbe d'énergie (spécial / ultime)
    aura: 0,      // intensité d'aura élémentaire 0..1
  };

  switch (state) {
    case 'run': {
      const speedF = clamp(Math.abs(vx) / 330, 0.35, 1.35);
      const ph = t * 11 * speedF;
      const s = Math.sin(ph);
      const c = Math.cos(ph);
      pose.bob = -Math.abs(Math.sin(ph)) * 3.5;
      pose.hip = [3, -45];
      pose.chest = [9, -69];
      pose.head = [13, -82];
      pose.legF = [[4, -45], [4 + s * 17 + 6, -24 - Math.max(0, c) * 7], [4 + s * 24, -Math.max(0, -c) * 13]];
      pose.legB = [[2, -45], [2 - s * 17 + 4, -24 - Math.max(0, -c) * 7], [2 - s * 24, -Math.max(0, c) * 13]];
      pose.armF = [[10, -67], [10 - s * 13, -53], [14 - s * 19, -60]];
      pose.armB = [[8, -67], [8 + s * 13, -53], [12 + s * 19, -60]];
      break;
    }
    case 'jump': {
      const stretch = clamp(-vy / 900, 0, 0.5);
      pose.hip = [0, -48 - stretch * 6];
      pose.chest = [3, -74 - stretch * 6];
      pose.head = [5, -87 - stretch * 6];
      pose.armF = [[4, -72], [14, -84], [18, -97]];
      pose.armB = [[2, -72], [-12, -80], [-17, -90]];
      pose.legF = [[1, -48], [13, -34], [7, -16]];
      pose.legB = [[-1, -48], [-11, -36], [-16, -20]];
      break;
    }
    case 'fall': {
      const sway = Math.sin(time * 7) * 3;
      pose.hip = [0, -46];
      pose.chest = [1, -71];
      pose.head = [3, -84];
      pose.armF = [[2, -69], [17, -76 + sway], [27, -70 + sway]];
      pose.armB = [[0, -69], [-16, -74 - sway], [-26, -66 - sway]];
      pose.legF = [[1, -46], [12, -28], [16, -9]];
      pose.legB = [[-1, -46], [-12, -30], [-9, -13]];
      break;
    }
    case 'attack': {
      const s = strikeCurve(anim.progress);
      const kind = anim.kind;
      const airborne = Math.abs(vy) > 60 || kind.includes('air');
      pose.aura = 0.35;
      if (kind.includes('up')) {
        // Uppercut / coup anti-aérien.
        pose.bob = -s * 5;
        pose.hip = [0, -47];
        pose.chest = [2, -73];
        pose.head = [3, -86];
        pose.armF = [[3, -71], [12 + s * 4, -74 - s * 16], [13 + s * 5, -72 - s * 34]];
        pose.armB = [[1, -71], [-9, -58], [-4, -46]];
        pose.legF = airborne ? [[1, -47], [12, -32], [8, -14]] : [[1, -47], [11, -24], [14, 0]];
        pose.legB = airborne ? [[-1, -47], [-11, -34], [-15, -18]] : [[-1, -47], [-9, -24], [-13, 0]];
        if (s > 0.1) pose.swoosh = { x: 8, y: -78, r: 34, a0: -0.4, a1: -1.9 };
      } else if (kind.includes('down')) {
        if (airborne) {
          // Plongeon : pied tendu vers le bas.
          pose.hip = [0, -52];
          pose.chest = [2, -76];
          pose.head = [4, -89];
          pose.legF = [[1, -52], [6, -30], [7, -4 + s * 12]];
          pose.legB = [[-1, -52], [-10, -38], [-14, -24]];
          pose.armF = [[3, -74], [15, -82], [22, -92]];
          pose.armB = [[1, -74], [-13, -80], [-20, -88]];
          if (s > 0.1) pose.swoosh = { x: 4, y: -30, r: 30, a0: 0.6, a1: 1.7 };
        } else {
          // Balayage au sol, accroupi.
          pose.hip = [-3, -36];
          pose.chest = [3, -58];
          pose.head = [6, -70];
          pose.legF = [[-2, -36], [14 + s * 12, -20], [16 + s * 24, -3]];
          pose.legB = [[-4, -36], [-13, -20], [-16, 0]];
          pose.armF = [[4, -56], [14, -44], [20, -34]];
          pose.armB = [[2, -56], [-10, -46], [-16, -38]];
          if (s > 0.1) pose.swoosh = { x: 6, y: -22, r: 36, a0: 0.9, a1: 0.05 };
        }
      } else if (kind.includes('forward') || kind.includes('strong') || kind.includes('kick')) {
        // Coup puissant avant : coup de pied tendu.
        pose.hip = [-2, -46];
        pose.chest = [-1, -71];
        pose.head = [1, -84];
        pose.legF = [[-1, -46], [8 + s * 16, -44 - s * 4], [12 + s * 30, -42 - s * 6]];
        pose.legB = [[-3, -46], [-8, -24], [-11, 0]];
        pose.armF = [[0, -69], [-8 - s * 6, -56], [-14 - s * 8, -64]];
        pose.armB = [[-2, -69], [8, -57], [15, -50]];
        if (s > 0.1) pose.swoosh = { x: 6, y: -46, r: 42, a0: -0.85, a1: 0.35 };
      } else {
        // Jab / coup neutre : poing rapide, bras alterné selon le combo.
        const alt = kind.includes('2') || kind.includes('b');
        pose.hip = [2, -46];
        pose.chest = [6, -71];
        pose.head = [9, -84];
        const punch = [[7, -69], [16 + s * 10, -67], [20 + s * 20, -68]];
        const guard = [[5, -69], [10, -55], [14, -60]];
        pose.armF = alt ? guard : punch;
        pose.armB = alt ? punch : guard;
        pose.legF = airborne ? [[3, -46], [13, -30], [10, -13]] : [[3, -46], [12, -24], [15, 0]];
        pose.legB = airborne ? [[1, -46], [-9, -32], [-14, -17]] : [[1, -46], [-8, -24], [-12, 0]];
        if (s > 0.1) pose.swoosh = { x: 12, y: -68, r: 30, a0: -0.75, a1: 0.55 };
      }
      break;
    }
    case 'special': {
      const p = anim.progress;
      const charge = p < 0.35 ? p / 0.35 : 1 - (p - 0.35) / 0.65 * 0.55;
      pose.aura = 0.55 + 0.45 * charge;
      let hand;
      if (anim.kind.includes('up')) {
        pose.hip = [0, -48];
        pose.chest = [2, -74];
        pose.head = [4, -87];
        hand = [8, -100];
        pose.armF = [[3, -72], [10, -88], hand];
        pose.armB = [[1, -72], [-6, -88], [3, -98]];
        pose.legF = [[1, -48], [11, -32], [8, -14]];
        pose.legB = [[-1, -48], [-11, -34], [-15, -18]];
      } else if (anim.kind.includes('down')) {
        pose.hip = [0, -40];
        pose.chest = [4, -63];
        pose.head = [7, -75];
        hand = [16, -26];
        pose.armF = [[5, -61], [14, -44], hand];
        pose.armB = [[3, -61], [6, -42], [11, -27]];
        pose.legF = [[1, -40], [13, -21], [16, 0]];
        pose.legB = [[-1, -40], [-12, -21], [-16, 0]];
      } else {
        // Neutre / avant : mains jointes devant, orbe qui charge puis part.
        pose.hip = [1, -46];
        pose.chest = [6, -71];
        pose.head = [9, -84];
        hand = [26, -66];
        pose.armF = [[7, -69], [17, -60], hand];
        pose.armB = [[5, -69], [14, -74], [24, -70]];
        pose.legF = [[2, -46], [12, -24], [15, 0]];
        pose.legB = [[0, -46], [-10, -24], [-15, 0]];
      }
      pose.orb = { x: hand[0] + 5, y: hand[1], r: 5 + 11 * charge };
      break;
    }
    case 'hurt': {
      const flail = Math.sin(t * 26) * 5;
      pose.hip = [-2, -45];
      pose.chest = [-9, -69];
      pose.head = [-14, -81];
      pose.armF = [[-8, -67], [2, -82 + flail], [12, -88 + flail]];
      pose.armB = [[-10, -67], [-22, -78 - flail], [-28, -64 - flail]];
      pose.legF = [[-1, -45], [9, -30], [4, -12]];
      pose.legB = [[-3, -45], [-14, -32], [-19, -15]];
      break;
    }
    case 'shield': {
      pose.hip = [0, -39];
      pose.chest = [4, -62];
      pose.head = [7, -74];
      pose.armF = [[5, -60], [15, -52], [17, -66]];
      pose.armB = [[3, -60], [12, -70], [16, -56]];
      pose.legF = [[1, -39], [13, -20], [16, 0]];
      pose.legB = [[-1, -39], [-12, -20], [-16, 0]];
      break;
    }
    case 'dodge': {
      // Roulade : pose ramassée, rotation complète autour du centre du corps.
      const p = clamp(t / 0.32, 0, 1);
      pose.roll = p * TAU;
      pose.hip = [0, -40];
      pose.chest = [7, -60];
      pose.head = [12, -68];
      pose.armF = [[8, -58], [16, -46], [10, -34]];
      pose.armB = [[6, -58], [-4, -48], [-8, -36]];
      pose.legF = [[1, -40], [14, -28], [6, -14]];
      pose.legB = [[-1, -40], [-10, -28], [-14, -13]];
      pose.aura = 0.3;
      break;
    }
    case 'ult': {
      const p = anim.progress;
      const rise = Math.sin(clamp(p, 0, 1) * Math.PI);
      pose.bob = -8 * rise + Math.sin(time * 9) * 1.6;
      pose.hip = [0, -50];
      pose.chest = [1, -76];
      pose.head = [2, -90];
      pose.armF = [[2, -74], [16, -90], [24, -108]];
      pose.armB = [[0, -74], [-15, -90], [-23, -107]];
      pose.legF = [[1, -50], [6, -28], [5, -6]];
      pose.legB = [[-1, -50], [-6, -28], [-5, -7]];
      pose.aura = 1;
      pose.orb = { x: 0, y: -112, r: 9 + 15 * rise };
      break;
    }
    case 'dead': {
      pose.roll = -clamp(t / 0.5, 0, 1) * 1.35;
      pose.hip = [0, -44];
      pose.chest = [-4, -68];
      pose.head = [-8, -80];
      pose.armF = [[-3, -66], [6, -52], [14, -44]];
      pose.armB = [[-5, -66], [-16, -54], [-22, -42]];
      pose.legF = [[1, -44], [10, -26], [13, -8]];
      pose.legB = [[-1, -44], [-10, -28], [-15, -10]];
      break;
    }
    case 'idle':
    default: {
      const breathe = Math.sin(time * 2.3 + (f.playerIndex ? 1.7 : 0));
      pose.bob = breathe * 1.6;
      pose.hip = [0, -46];
      pose.chest = [3, -71 + breathe * 0.8];
      pose.head = [5, -84 + breathe * 0.8];
      const sway = Math.sin(time * 2.3 + 0.6) * 2;
      pose.armF = [[4, -69], [13, -55 + sway * 0.4], [20, -62 + sway]];
      pose.armB = [[2, -69], [-6, -55 - sway * 0.4], [3, -47 - sway]];
      pose.legF = [[1, -46], [11, -24], [14, 0]];
      pose.legB = [[-1, -46], [-10, -24], [-14, 0]];
      break;
    }
  }
  return pose;
}

function drawLimb(ctx, pts, coreColor, width) {
  // Contour sombre épais, puis cœur coloré : lisible sur fond sombre.
  for (const [style, w] of [['rgba(6,8,14,0.92)', width + 4.5], [coreColor, width]]) {
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    ctx.lineTo(pts[1][0], pts[1][1]);
    ctx.lineTo(pts[2][0], pts[2][1]);
    ctx.stroke();
  }
  // Main / pied.
  ctx.fillStyle = coreColor;
  ctx.beginPath();
  ctx.arc(pts[2][0], pts[2][1], width * 0.62, 0, TAU);
  ctx.fill();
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
  const isP2 = f.label ? String(f.label).includes('2') : f.playerIndex === 1;
  const accent = PLAYER_ACCENTS[isP2 ? 1 : 0];
  const label = f.label || (isP2 ? 'J2' : 'J1');
  const percent = num(f.percent, 0);

  const pose = computePose(f, t);

  // Transformation locale -> monde (miroir selon facing, roulade éventuelle).
  const toWorld = ([lx, ly]) => {
    let px = lx;
    let py = ly + pose.bob;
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
  let alpha = 1;
  const invuln = f.invuln === true || (typeof f.invuln === 'number' && f.invuln > 0);
  if (invuln && state !== 'dead') {
    alpha = Math.sin(t * 26) > 0 ? 1 : 0.32;
  }
  if (state === 'dead') alpha = clamp(1 - stateTime / 0.9, 0.12, 1);
  ctx.globalAlpha = alpha;

  const center = toWorld([0, -46]);

  // Aura élémentaire (spécial, ultime, esquive, % élevé).
  const dangerAura = percent >= 100 ? clamp((percent - 100) / 120, 0, 0.55) : 0;
  const aura = Math.max(pose.aura, dangerAura);
  if (aura > 0.03) {
    const flick = 0.85 + 0.15 * Math.sin(t * 17 + x * 0.05);
    const r = (52 + 26 * aura) * flick;
    const grad = ctx.createRadialGradient(center[0], center[1], 6, center[0], center[1], r);
    grad.addColorStop(0, rgba(cols.glow, 0.34 * aura));
    grad.addColorStop(0.6, rgba(cols.color, 0.16 * aura));
    grad.addColorStop(1, rgba(cols.color, 0));
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(center[0], center[1], r, 0, TAU);
    ctx.fill();
    // Flammes / éclats d'aura déterministes.
    ctx.strokeStyle = rgba(cols.color2, 0.55 * aura);
    ctx.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + t * (state === 'ult' ? 2.6 : 0.9);
      const r0 = 30 + hash(i * 61) * 10;
      const r1 = r0 + 13 + 16 * aura * (0.6 + 0.4 * Math.sin(t * 13 + i * 2.1));
      line(ctx,
        center[0] + Math.cos(a) * r0, center[1] + Math.sin(a) * r0,
        center[0] + Math.cos(a) * r1, center[1] + Math.sin(a) * r1);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // Anneau au sol / repère joueur sous les pieds (plein J1, pointillé J2).
  ctx.strokeStyle = rgba(accent, 0.75);
  ctx.lineWidth = 2.4;
  if (isP2) ctx.setLineDash([7, 6]);
  ctx.beginPath();
  ctx.ellipse(x, y + 3, 24, 6.5, 0, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);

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

  // Bulle de bouclier (derrière le corps, bord repris devant plus bas).
  const shielding = f.shielding === true || state === 'shield';
  let shieldR = 0;
  if (shielding) {
    let hp = num(f.shieldHp, 1);
    if (hp > 1) hp /= 100;
    hp = clamp(hp, 0.12, 1);
    shieldR = 34 + 24 * hp + Math.sin(t * 6) * 1.6;
    const grad = ctx.createRadialGradient(center[0], center[1], shieldR * 0.3, center[0], center[1], shieldR);
    grad.addColorStop(0, rgba(cols.color, 0.05));
    grad.addColorStop(0.82, rgba(cols.color, 0.13));
    grad.addColorStop(1, rgba(cols.color2, 0.30));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(center[0], center[1], shieldR, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, 0.85);
    ctx.lineWidth = 2.6;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(center[0], center[1], shieldR, 0, TAU);
    ctx.stroke();
    ctx.shadowBlur = 0;
    // Anneau hexagonal rotatif.
    ctx.strokeStyle = rgba(cols.color, 0.45);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * TAU + t * 0.8;
      const px = center[0] + Math.cos(a) * shieldR * 0.86;
      const py = center[1] + Math.sin(a) * shieldR * 0.86;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    // Fissures quand le bouclier est faible.
    if (hp < 0.38) {
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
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

  // Corps : membres arrière assombris, torse, tête, membres avant lumineux.
  const farColor = mix(cols.color, '#10141f', 0.45);
  const nearColor = mix(cols.color, '#ffffff', 0.18);
  const flash = state === 'hurt' && stateTime < 0.09;
  const torsoColor = flash ? '#ffffff' : nearColor;

  drawLimb(ctx, mapPts(pose.legB), farColor, 5.2);
  drawLimb(ctx, mapPts(pose.armB), farColor, 4.8);

  const hip = toWorld(pose.hip);
  const chest = toWorld(pose.chest);
  const head = toWorld(pose.head);
  ctx.shadowColor = cols.glow;
  ctx.shadowBlur = 11;
  drawLimb(ctx, [hip, [(hip[0] + chest[0]) / 2 + 2 * facing, (hip[1] + chest[1]) / 2], chest], torsoColor, 6.4);
  ctx.shadowBlur = 0;

  // Noyau élémentaire à la poitrine.
  const corePulse = 0.8 + 0.2 * Math.sin(t * 5 + (isP2 ? 2 : 0));
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = rgba(cols.color2, 0.95);
  ctx.beginPath();
  ctx.arc(chest[0], chest[1] + 4, 4.6 * corePulse + aura * 2.4, 0, TAU);
  ctx.fill();
  ctx.fillStyle = rgba(cols.color, 0.30);
  ctx.beginPath();
  ctx.arc(chest[0], chest[1] + 4, 10 * corePulse + aura * 6, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  drawLimb(ctx, mapPts(pose.legF), nearColor, 5.6);
  drawLimb(ctx, mapPts(pose.armF), nearColor, 5.2);

  // Tête : disque sombre, contour élémentaire, œil-visière, bandeau joueur.
  const headR = 11.5;
  ctx.fillStyle = '#0d1119';
  ctx.strokeStyle = flash ? '#ffffff' : cols.color;
  ctx.lineWidth = 3;
  ctx.shadowColor = cols.glow;
  ctx.shadowBlur = 9;
  ctx.beginPath();
  ctx.arc(head[0], head[1], headR, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Bandeau aux couleurs du joueur + pans qui flottent en arrière.
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4.4;
  ctx.beginPath();
  ctx.arc(head[0], head[1], headR - 0.5, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();
  const tailWave = Math.sin(t * 9 + x * 0.04) * 3;
  const tailLen = 15 + clamp(Math.abs(num(f.vx, 0)) / 26, 0, 15);
  ctx.lineWidth = 3.4;
  for (const dy of [-3, 2]) {
    ctx.beginPath();
    ctx.moveTo(head[0] - facing * (headR - 2), head[1] + dy - 4);
    ctx.quadraticCurveTo(
      head[0] - facing * (headR + tailLen * 0.6), head[1] + dy - 1 + tailWave,
      head[0] - facing * (headR + tailLen), head[1] + dy + 5 - tailWave,
    );
    ctx.stroke();
  }

  // Œil : fente lumineuse vers l'avant ; croix si mort/sonné.
  const eyeX = head[0] + facing * 4.6;
  const eyeY = head[1] + 0.5;
  if (state === 'dead' || state === 'hurt') {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    line(ctx, eyeX - 3, eyeY - 3, eyeX + 3, eyeY + 3);
    line(ctx, eyeX + 3, eyeY - 3, eyeX - 3, eyeY + 3);
  } else {
    ctx.strokeStyle = cols.color2;
    ctx.lineWidth = 2.8;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 6;
    line(ctx, eyeX - facing * 2.6, eyeY, eyeX + facing * 3.4, eyeY - 0.6);
    ctx.shadowBlur = 0;
  }

  // Arc de frappe.
  if (pose.swoosh) {
    const sw = pose.swoosh;
    const c = toWorld([sw.x, sw.y]);
    const a0 = facing > 0 ? sw.a0 : Math.PI - sw.a0;
    const a1 = facing > 0 ? sw.a1 : Math.PI - sw.a1;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba(cols.color2, 0.75);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(c[0], c[1], sw.r, a0, a1, facing < 0);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color, 0.45);
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(c[0], c[1], sw.r - 7, a0, a1, facing < 0);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }

  // Orbe d'énergie (spécial / ultime).
  if (pose.orb) {
    const o = toWorld([pose.orb.x, pose.orb.y]);
    const flick = 1 + Math.sin(t * 31) * 0.13;
    const r = pose.orb.r * flick;
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(o[0], o[1], 1, o[0], o[1], r * 2.1);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.35, rgba(cols.color2, 0.9));
    grad.addColorStop(0.7, rgba(cols.color, 0.45));
    grad.addColorStop(1, rgba(cols.color, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(o[0], o[1], r * 2.1, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, 0.8);
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU - t * 7;
      line(ctx,
        o[0] + Math.cos(a) * r * 1.25, o[1] + Math.sin(a) * r * 1.25,
        o[0] + Math.cos(a) * r * 1.75, o[1] + Math.sin(a) * r * 1.75);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // Statuts optionnels si le moteur les fournit.
  if (f.frozen) {
    ctx.fillStyle = 'rgba(150,225,255,0.20)';
    ctx.strokeStyle = 'rgba(200,245,255,0.8)';
    ctx.lineWidth = 2.4;
    rr(ctx, x - 27, y - 104, 54, 106, 9);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(230,252,255,0.55)';
    ctx.lineWidth = 1.3;
    line(ctx, x - 18, y - 96, x - 4, y - 62);
    line(ctx, x - 4, y - 62, x - 16, y - 30);
    line(ctx, x + 16, y - 100, x + 6, y - 58);
    line(ctx, x + 6, y - 58, x + 18, y - 22);
  }
  if (f.burning) {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const fx = x + Math.sin(t * 13 + i * 2.4) * 15;
      const fy = y - 8 - hash(i * 79) * 62;
      const fh = 13 + 9 * Math.sin(t * 19 + i * 3.1);
      ctx.fillStyle = rgba(i % 2 ? '#ffb347' : '#ff5a26', 0.75);
      ctx.beginPath();
      ctx.moveTo(fx - 5, fy);
      ctx.quadraticCurveTo(fx, fy - fh, fx + 5, fy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // Marqueur joueur au-dessus de la tête : triangle J1, losange J2 + libellé.
  if (state !== 'dead') {
    const my = y - 122 + Math.sin(t * 3.2 + (isP2 ? 1.6 : 0)) * 2.4;
    ctx.fillStyle = accent;
    ctx.strokeStyle = 'rgba(5,7,12,0.9)';
    ctx.lineWidth = 2;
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
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(5,7,12,0.85)';
    ctx.strokeText(label, x, my - 10);
    ctx.fillStyle = accent;
    ctx.fillText(label, x, my - 10);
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

  // Traînée derrière le projectile.
  if (speed > 30) {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 1; i <= 5; i++) {
      const d = i * r * 0.85;
      ctx.fillStyle = rgba(cols.color, 0.20 * (1 - i / 6));
      ctx.beginPath();
      ctx.arc(x - Math.cos(angle) * d, y - Math.sin(angle) * d, r * (1 - i * 0.13), 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.shadowColor = cols.glow;
  ctx.shadowBlur = 14;

  if (element === 'terre') {
    // Rocher anguleux qui tourne.
    ctx.rotate(t * 4.2);
    ctx.fillStyle = mix(cols.color, '#241a10', 0.35);
    ctx.strokeStyle = cols.color2;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      const rad = r * (0.78 + hash(i * 83) * 0.4);
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color2, 0.5);
    line(ctx, -r * 0.5, -r * 0.2, r * 0.3, r * 0.35);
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
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    line(ctx, r * 1.45, 0, -r * 0.6, 0);
  } else if (element === 'air') {
    // Lame de vent : croissant translucide.
    ctx.globalCompositeOperation = 'lighter';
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
    // Éclair dentelé, régénéré chaque frame.
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = cols.color2;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    let px = -r * 1.5;
    let py = 0;
    ctx.moveTo(px, py);
    for (let i = 1; i <= 5; i++) {
      px = -r * 1.5 + (i / 5) * r * 3;
      py = i === 5 ? 0 : (hash(Math.floor(t * 40) * 7 + i) - 0.5) * r * 1.5;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color, 0.45);
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  } else if (element === 'eau') {
    // Goutte / jet condensé.
    const grad = ctx.createRadialGradient(r * 0.3, -r * 0.3, 1, 0, 0, r * 1.35);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.4, rgba(cols.color2, 0.9));
    grad.addColorStop(1, rgba(cols.color, 0.75));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(r * 1.45, 0);
    ctx.quadraticCurveTo(r * 0.3, -r * 0.95, -r * 0.9, -r * 0.45);
    ctx.quadraticCurveTo(-r * 1.35, 0, -r * 0.9, r * 0.45);
    ctx.quadraticCurveTo(r * 0.3, r * 0.95, r * 1.45, 0);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(r * 0.45, -r * 0.34, r * 0.2, 0, TAU);
    ctx.fill();
  } else {
    // Feu et repli générique : orbe incandescente qui palpite.
    const flick = 1 + Math.sin(t * 34 + x * 0.08) * 0.14;
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 1.9 * flick);
    grad.addColorStop(0, 'rgba(255,255,255,0.98)');
    grad.addColorStop(0.32, rgba(cols.color2, 0.95));
    grad.addColorStop(0.68, rgba(cols.color, 0.65));
    grad.addColorStop(1, rgba(cols.color, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.9 * flick, 0, TAU);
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

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = fade;

  if (kind.includes('pillar') || kind.includes('pilier') || kind.includes('geyser')) {
    // Colonne verticale : (x, y) = base au sol, monte de e.h (défaut 190).
    const h = Math.abs(num(e.h, num(e.height, 190))) * (0.25 + 0.75 * grow);
    const w = num(e.w, num(e.width, 54));
    const grad = ctx.createLinearGradient(0, y - h, 0, y);
    grad.addColorStop(0, rgba(cols.color2, 0.95));
    grad.addColorStop(0.5, rgba(cols.color, 0.8));
    grad.addColorStop(1, rgba(cols.color, 0.35));
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y);
    ctx.lineTo(x - w * 0.34, y - h);
    ctx.quadraticCurveTo(x, y - h - 14 - Math.sin(t * 21) * 5, x + w * 0.34, y - h);
    ctx.lineTo(x + w / 2, y);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    // Filets internes qui montent.
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba(cols.color2, 0.65);
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 4; i++) {
      const fx = x + (hash(i * 89) - 0.5) * w * 0.7;
      const phase = (t * 1.7 + hash(i * 97)) % 1;
      const fy = y - phase * h;
      line(ctx, fx, fy + 20, fx + Math.sin(t * 9 + i) * 3, fy);
    }
    ctx.globalCompositeOperation = 'source-over';
    // Socle.
    ctx.fillStyle = rgba(cols.color, 0.5);
    ctx.beginPath();
    ctx.ellipse(x, y + 2, w * 0.78, 8, 0, 0, TAU);
    ctx.fill();
  } else if (kind.includes('wave') || kind.includes('vague') || kind.includes('tsunami')) {
    // Vague : (x, y) = base, crête orientée selon facing.
    const w = num(e.w, num(e.width, 170));
    const h = num(e.h, num(e.height, 105)) * (0.4 + 0.6 * grow);
    const grad = ctx.createLinearGradient(0, y - h, 0, y);
    grad.addColorStop(0, rgba(cols.color2, 0.95));
    grad.addColorStop(0.55, rgba(cols.color, 0.82));
    grad.addColorStop(1, rgba(cols.color, 0.4));
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 15;
    ctx.beginPath();
    ctx.moveTo(x - facing * w * 0.55, y);
    ctx.quadraticCurveTo(x - facing * w * 0.35, y - h * 0.75, x + facing * w * 0.08, y - h);
    ctx.quadraticCurveTo(x + facing * w * 0.48, y - h * 1.04, x + facing * w * 0.42, y - h * 0.62);
    ctx.quadraticCurveTo(x + facing * w * 0.34, y - h * 0.3, x + facing * w * 0.5, y);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    // Écume sur la crête.
    ctx.globalCompositeOperation = 'lighter';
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
    ctx.fillStyle = rgba(cols.color, 0.32);
    ctx.beginPath();
    ctx.ellipse(x, y + 2, w / 2, 10, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, 0.8);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(x, y + 2, w / 2, 10, 0, 0, TAU);
    ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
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
    const h = Math.abs(num(e.h, num(e.height, 260))) * grow;
    const w = num(e.w, num(e.width, 120));
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 11; i++) {
      const f01 = i / 10;
      const ey = y - f01 * h;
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
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba(cols.color2, 0.9 * (1 - p));
    ctx.lineWidth = 7 * (1 - p) + 1.5;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = rgba(cols.color, 0.5 * (1 - p));
    ctx.lineWidth = 16 * (1 - p) + 2;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.82, 0, TAU);
    ctx.stroke();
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
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createLinearGradient(0, 0, len, 0);
    grad.addColorStop(0, rgba(cols.color2, 0.95));
    grad.addColorStop(1, rgba(cols.color, 0.25));
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 18;
    rr(ctx, 0, -thick / 2, len, thick, thick / 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    rr(ctx, 0, -thick * 0.18, len, thick * 0.36, thick * 0.18);
    ctx.fill();
    ctx.restore();
  } else if (kind.includes('slash') || kind.includes('lame')) {
    // Arc de lame.
    const r = num(e.radius, num(e.r, 74));
    const sweep = progress === null ? 0.6 : progress;
    const a0 = -1.25 + sweep * 0.7;
    const a1 = a0 + 1.5;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba(cols.color2, 0.9);
    ctx.lineWidth = 7;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 13;
    ctx.beginPath();
    ctx.arc(x, y, r, facing > 0 ? a0 : Math.PI - a1, facing > 0 ? a1 : Math.PI - a0, facing < 0);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = rgba(cols.color, 0.45);
    ctx.lineWidth = 15;
    ctx.beginPath();
    ctx.arc(x, y, r - 10, facing > 0 ? a0 : Math.PI - a1, facing > 0 ? a1 : Math.PI - a0, facing < 0);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind.includes('freeze') || kind.includes('gel') || kind.includes('blizzard')) {
    // Zone de gel : voile glacé + cristaux.
    const r = num(e.radius, num(e.r, 150)) * grow;
    const grad = ctx.createRadialGradient(x, y, 8, x, y, r);
    grad.addColorStop(0, rgba(cols.color2, 0.30));
    grad.addColorStop(0.75, rgba(cols.color, 0.16));
    grad.addColorStop(1, rgba(cols.color, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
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
  } else {
    // Zone générique (zone, dash, teleport, recovery, ult...) :
    // disque élémentaire pulsant, anneau rotatif, étincelles déterministes.
    const r = num(e.radius, num(e.r, num(e.w, 190) / 2)) * (0.35 + 0.65 * grow);
    const pulse = 0.9 + 0.1 * Math.sin(t * 6);
    const grad = ctx.createRadialGradient(x, y, 6, x, y, r * pulse);
    grad.addColorStop(0, rgba(cols.color2, 0.34));
    grad.addColorStop(0.65, rgba(cols.color, 0.18));
    grad.addColorStop(1, rgba(cols.color, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r * pulse, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, 0.8);
    ctx.lineWidth = 2.6;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 11;
    ctx.setLineDash([26, 16]);
    ctx.lineDashOffset = -t * 46;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.92 * pulse, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = 'lighter';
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

  ctx.restore();
}
