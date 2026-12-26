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
// Aligné sur le BLAST moteur (src/game.js) : le cadre pointillé de
// drawArena marque les vraies limites d'éjection.
const BLAST = { left: -1020, right: 1020, top: -840, bottom: 680 };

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
    this.quality = 1;
    this._qualityCarry = 0;
  }

  get count() {
    return this.list.length;
  }

  clear() {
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
  return { kind: kind.toLowerCase(), progress, phase, charge, chargeState, startFrac, endFrac };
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

// Courbe d'un coup : wind-up tordu en arrière (startup), frappe en
// 1-2 frames, impact hold à pleine extension (début d'active : la pose
// d'impact est tenue ~40 % de la fenêtre active, soit 3-4 frames sur
// les coups courants), recovery avec overshoot au-delà du neutre
// (rechamber / retrait qui dépasse la garde) puis stabilisation.
// Renvoie s dans [-0,52 .. 1,08].
function strikeCurve(anim) {
  const p = typeof anim === 'number' ? anim : anim.progress;
  const startFrac = typeof anim === 'number' ? 0.3 : (anim.startFrac ?? 0.3);
  const endFrac = typeof anim === 'number' ? 0.55 : (anim.endFrac ?? 0.55);
  // Startup : wind-up sur les 60 % initiaux (corps armé en arrière),
  // puis le membre part (s -> 0,92) avant l'ouverture de la hitbox :
  // à la première frame active, le visuel est déjà à ~90 % de
  // l'extension, la hitbox ne le dépasse plus de plus de ~10 % (D6).
  if (p < startFrac) {
    const q = clamp(p / startFrac, 0, 1);
    if (q < 0.6) return -0.52 * easeInCubic(q / 0.6) - 0.04 * Math.sin((q / 0.6) * Math.PI);
    return lerp(-0.52, 0.92, easeOutCubic((q - 0.6) / 0.4));
  }
  if (p < endFrac) {
    const q = clamp((p - startFrac) / Math.max(0.01, endFrac - startFrac), 0, 1);
    // Impact hold : montée éclair à 1,07 puis pose tenue (dérive
    // quasi nulle) jusqu'à la fin de la fenêtre active.
    if (q < 0.35) return lerp(0.92, 1.07, easeOutCubic(q / 0.35));
    return lerp(1.07, 1.08, (q - 0.35) / 0.65);
  }
  const q = clamp((p - endFrac) / Math.max(0.01, 1 - endFrac), 0, 1);
  // Recovery : retrait rapide qui dépasse le neutre (overshoot à
  // -0,10, le membre se replie plus loin que sa garde), puis retour
  // amorti à 0 sans rupture de vitesse.
  if (q < 0.55) return lerp(1.08, -0.10, easeOutCubic(q / 0.55));
  return lerp(-0.10, 0, smooth01((q - 0.55) / 0.45));
}
// Intensité du swoosh : invisible en anticipation, plein en phase active,
// fondu pendant le follow-through.
function swooshAlpha(anim) {
  const startFrac = anim.startFrac ?? 0.3, endFrac = anim.endFrac ?? 0.55;
  if (anim.progress < startFrac * 0.65) return 0;
  if (anim.progress < endFrac) return clamp((anim.progress - startFrac * 0.65) / Math.max(0.01, startFrac * 0.35), 0, 1);
  return clamp(1 - (anim.progress - endFrac) / Math.max(0.01, (1 - endFrac) * 0.9), 0, 1) * 0.85;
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
    armB: [[7, -34], [-1, -25], [-7, -31]],
    legF: [[-2, -26], [18, -17], [12, -3.5]],
    legB: [[-5, -26], [-6, -15], [-19, -3.5]],
    toeB: [-13, 0], heelB: [-20, -4],
  },
  // Eau : bassin le plus bas, deux mains au sol, appuis écartés souples.
  eau: {
    hip: [-2, -24], chest: [7, -33], head: [13, -42], lean: 0.09, squashX: 1.04,
    armF: [[8, -31], [18, -17], [23, -2]],
    armB: [[5, -31], [0, -15], [6, -2]],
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
    armF: [[5, -35], [14, -28], [17, -33]],
    armB: [[3, -35], [11, -24], [18, -27]],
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
    armF: [[3, -69], [12, -55], [19, -63]],
    armB: [[1, -69], [-7, -55], [2, -48]],
    legF: [[1, -46], [11, -24], [13, 0]],
    legB: [[-1, -46], [-9, -24], [-13, 0]],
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
      pose.lean = 0.025 + 0.235 * smooth01((Math.abs(vx) - 60) / 500);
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
      pose.armF = [[5, -74], [16, -88], [21, -103]];
      pose.armB = [[3, -74], [-14, -84], [-20, -96]];
      pose.legF = [[1, -49], [15, -35], [8, -15]];
      pose.legB = [[-1, -49], [-13, -38], [-19, -21]];
      break;
    }
    case 'fall': {
      const sway = Math.sin(time * 7.5 + seed) * 3.5;
      const stretch = clamp(vy / 1100, 0, 0.4);
      pose.squashY = 1 + stretch * 0.22;
      pose.squashX = 1 - stretch * 0.13;
      pose.lean = clamp(localVx / 2400, -0.16, 0.22);
      pose.hip = [0, -46];
      pose.chest = [2, -72];
      pose.head = [4, -85];
      // Bras en balancier, jambes pédalent légèrement.
      const pedal = Math.sin(time * 10 + seed) * 5;
      pose.armF = [[3, -70], [19, -79 + sway], [30, -71 + sway]];
      pose.armB = [[1, -70], [-18, -76 - sway], [-29, -67 - sway]];
      pose.legF = [[1, -46], [13, -28 + pedal * 0.4], [17, -9 + pedal]];
      pose.legB = [[-1, -46], [-13, -30 - pedal * 0.4], [-10, -13 - pedal]];
      break;
    }
    case 'attack': {
      // En charge maintenue, la pose reste en anticipation (s gelé) :
      // l'orbe croissante aux mains porte la lecture, pas le membre.
      const charging = !!anim.chargeState;
      const s = charging ? -0.52 : strikeCurve(anim);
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
      if (kind.startsWith('paume')) {
        // Paumes fluides : paume ouverte tendue (pas un poing), bras
        // alternés, finale à deux mains qui pousse (paumefinal).
        const alt = kind === 'paume2';
        const fin = kind === 'paumefinal';
        pose.hip = [2 + s * 3, -46];
        pose.chest = [6 + s * 5, -71];
        pose.head = [9 + s * 5, -84];
        const palm = [[7, -69], [17 + s * 24, -64], [26 + s * 44, -62]];
        const guardP = [[5, -69], [11, -52], [17, -58]];
        pose.armF = fin || !alt ? palm : guardP;
        pose.armB = fin ? [[5, -69], [15 + s * 22, -72], [24 + s * 42, -70]]
          : alt ? palm : guardP;
        pose.legF = airborne ? [[3, -46], [14, -29], [10, -12]] : [[3, -46], [13, -24], [16, 0]];
        pose.legB = airborne ? [[1, -46], [-10, -31], [-15, -16]] : [[1, -46], [-9, -24], [-13, 0]];
        pose.swoosh = mkSwoosh(16, -64, 40, -0.7, 0.55, 9);
      } else if (kind === 'fouet') {
        // Fouet liquide : bras avant tendu loin devant qui claque, bras
        // arrière en contrepoids, torse vrillé dans le ruban.
        pose.hip = [s * 3, -46];
        pose.chest = [4 + s * 6, -71];
        pose.head = [7 + s * 6, -84];
        pose.armF = [[7, -69], [26 + s * 30, -72 + Math.sin(anim.progress * 9) * 3],
          [40 + s * 52, -66 + Math.sin(anim.progress * 12) * 5]];
        pose.armB = [[5, -69], [-8 - s * 8, -58], [-18 - s * 10, -66]];
        pose.legF = [[2, -46], [14, -24], [17, 0]];
        pose.legB = [[0, -46], [-11, -24], [-16, 0]];
        pose.swoosh = mkSwoosh(30, -68, 58, -0.55, 0.45, 10);
      } else if (kind === 'boucle') {
        // Boucle ascendante : les deux bras dessinent une boucle
        // au-dessus de la tête, corps qui se soulève.
        const loop = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 2);
        pose.bob = -Math.max(0, s) * 6;
        pose.hip = [s * 2, -47];
        pose.chest = [2 + s * 3, -73];
        pose.head = [3 + s * 3, -86];
        pose.armF = [[3, -71], [18 + loop * 8, -100], [10 + loop * 16, -130]];
        pose.armB = [[1, -71], [-12 + loop * 8, -98], [-6 + loop * 16, -126]];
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
        pose.armB = [[4, -69], [-20 - s * 18, -66], [-34 - s * 26, -60]];
        pose.armF = [[8, -69], [20 + s * 6, -60], [30 + s * 8, -66]];
        pose.legF = [[1, -47], [14, -31], [11, -13]];
        pose.legB = [[-1, -47], [-13, -34], [-19, -18]];
        pose.swoosh = mkSwoosh(-20, -62, 48, 2.6, 3.9, 11);
      } else if (kind === 'eventail') {
        // Éventail de gouttes : bras écartés en V vers le haut, jets
        // multiples, tête relevée.
        const fan = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 3) * 6;
        pose.bob = -Math.max(0, s) * 5;
        pose.hip = [s * 2, -47];
        pose.chest = [2 + s * 3, -73];
        pose.head = [3 + s * 3, -87];
        pose.armF = [[3, -71], [22 + fan, -102], [34 + fan * 1.6, -128]];
        pose.armB = [[1, -71], [-20 + fan, -100], [-32 + fan * 1.6, -124]];
        pose.legF = [[1, -47], [13, -31], [9, -13]];
        pose.legB = [[-1, -47], [-12, -33], [-16, -17]];
        pose.swoosh = mkSwoosh(0, -96, 56, -2.7, -0.45, 11);
      } else if (kind === 'marteau') {
        // Marteau liquide : deux bras levés puis masse compacte vers le
        // bas, corps en flèche descendante.
        pose.roll = 0.3 * Math.max(0, s);
        pose.hip = [0, -52];
        pose.chest = [5 + s * 4, -76];
        pose.head = [9 + s * 4, -88];
        pose.armF = [[7, -74], [16, -52 + s * 18], [18, -30 + s * 22]];
        pose.armB = [[5, -74], [10, -50 + s * 18], [12, -28 + s * 22]];
        pose.legF = [[1, -52], [9, -34], [7, -16]];
        pose.legB = [[-1, -52], [-10, -37], [-16, -23]];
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
        pose.roll = 0.35 * Math.max(0, s);
        pose.hip = [0, -52];
        pose.chest = [5 + s * 4, -76];
        pose.head = [9 + s * 4, -88];
        pose.legF = [[1, -52], [8 + s * 4, -30], [10 + s * 5, -4 + Math.max(0, s) * 10]];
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
        pose.hip = [1 + s * 3, -44];
        pose.chest = [5 + s * 5, -69];
        pose.head = [8 + s * 5, -82];
        const heavy = [[7, -67], [16 + s * 22, -62], [24 + s * 42, -60]];
        const guardG = [[5, -67], [12, -52], [18, -58]];
        pose.armF = fin || !alt ? heavy : guardG;
        pose.armB = fin ? [[5, -67], [14 + s * 20, -72], [22 + s * 40, -70]]
          : alt ? heavy : guardG;
        pose.legF = airborne ? [[2, -44], [13, -29], [10, -12]] : [[2, -44], [14, -22], [18, 0]];
        pose.legB = airborne ? [[0, -44], [-11, -31], [-16, -16]] : [[0, -44], [-12, -22], [-18, 0]];
        pose.swoosh = mkSwoosh(15, -62, 38, -0.8, 0.6, 10);
      } else if (kind === 'schiste') {
        // Épaule de schiste : épaule/plaque devant, torse de profil
        // projeté, tête rentrée derrière la plaque, bras arrière en
        // contrepoids, jambes en charge courte.
        pose.roll = 0.18 * Math.max(0, s);
        pose.hip = [-2 + s * 6, -45];
        pose.chest = [6 + s * 9, -68];
        pose.head = [10 + s * 8, -79];
        pose.armF = [[12 + s * 8, -66], [24 + s * 16, -58], [30 + s * 20, -70]];
        pose.armB = [[6 + s * 6, -66], [-6, -54], [-18 - s * 6, -62]];
        pose.legF = [[0, -45], [16 + s * 6, -24], [20 + s * 8, 0]];
        pose.legB = [[-3, -45], [-14, -26], [-24, -4]];
        pose.swoosh = mkSwoosh(18, -64, 44, -1.0, 0.5, 12);
      } else if (kind === 'eclats') {
        // Éclats ascendants : deux bras qui arrachent le sol et
        // projettent les fragments en éventail vers le haut.
        const fan = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 2) * 7;
        pose.bob = -Math.max(0, s) * 5;
        pose.hip = [s * 2, -45];
        pose.chest = [2 + s * 3, -71];
        pose.head = [3 + s * 3, -84];
        pose.armF = [[3, -69], [20 + fan, -100], [32 + fan * 1.5, -126]];
        pose.armB = [[1, -69], [-18 + fan, -98], [-30 + fan * 1.5, -122]];
        pose.legF = [[1, -45], [14, -23], [18, 0]];
        pose.legB = [[-1, -45], [-13, -23], [-18, 0]];
        pose.swoosh = mkSwoosh(0, -92, 58, -2.8, -0.35, 12);
      } else if (kind === 'faille') {
        // Faille sismique : accroupi, poing qui frappe le sol devant,
        // autre bras en appui, fissure lancée au ras du sol.
        pose.hip = [-3 + s * 3, -32];
        pose.chest = [5 + s * 5, -50];
        pose.head = [10 + s * 5, -62];
        pose.armF = [[8, -48], [20 + s * 8, -30], [28 + s * 14, -6 + Math.max(0, -s) * 22]];
        pose.armB = [[6, -48], [-2, -34], [-8, -20]];
        pose.legF = [[-1, -32], [16, -18], [17, -2]];
        pose.legB = [[-4, -32], [-15, -17], [-17, -3]];
        pose.swoosh = mkSwoosh(20, -20, 40, 0.9, -0.2, 10);
      } else if (kind === 'marteauroc') {
        // Marteau de roc : deux bras joints en masse devant, corps
        // penché dans la poussée, lent et lourd.
        pose.roll = 0.22 * Math.max(0, s);
        pose.hip = [-2 + s * 4, -47];
        pose.chest = [5 + s * 7, -71];
        pose.head = [9 + s * 7, -84];
        pose.armF = [[7, -69], [22 + s * 18, -66], [32 + s * 30, -62]];
        pose.armB = [[5, -69], [20 + s * 18, -76], [30 + s * 30, -72]];
        pose.legF = [[0, -47], [13, -31], [9, -13]];
        pose.legB = [[-2, -47], [-13, -33], [-19, -17]];
        pose.swoosh = mkSwoosh(20, -66, 46, -0.9, 0.6, 13);
      } else if (kind === 'coude') {
        // Coude de pierre : rotation, coude renforcé tendu derrière,
        // torse vrillé vers l'avant, garde avant haute.
        pose.hip = [s * 3, -47];
        pose.chest = [6 + s * 6, -71];
        pose.head = [10 + s * 6, -84];
        pose.armB = [[4, -69], [-18 - s * 16, -70], [-34 - s * 24, -64]];
        pose.armF = [[8, -69], [18 + s * 5, -80], [26 + s * 6, -70]];
        pose.legF = [[1, -47], [14, -31], [10, -13]];
        pose.legB = [[-1, -47], [-12, -33], [-18, -17]];
        pose.swoosh = mkSwoosh(-18, -66, 46, 2.5, 3.9, 12);
      } else if (kind === 'gravats') {
        // Gravats orbitaux : bras levés qui font tourner les fragments
        // au-dessus de la tête, corps ramassé sous l'orbite.
        const orb = time * 11;
        pose.bob = -Math.max(0, s) * 4;
        pose.hip = [0, -46];
        pose.chest = [2, -71];
        pose.head = [3, -84];
        pose.armF = [[3, -69], [16 + Math.cos(orb) * 10, -98], [24 + Math.cos(orb) * 18, -122 + Math.sin(orb) * 8]];
        pose.armB = [[1, -69], [-14 + Math.cos(orb + Math.PI) * 10, -96], [-22 + Math.cos(orb + Math.PI) * 18, -118 + Math.sin(orb + Math.PI) * 8]];
        pose.legF = [[1, -46], [13, -30], [9, -13]];
        pose.legB = [[-1, -46], [-12, -32], [-16, -17]];
        pose.swoosh = mkSwoosh(0, -104, 54, -2.9, -0.25, 11);
      } else if (kind === 'meteorite') {
        // Chute de météorite : corps en bloc compact qui plonge,
        // poings joints vers le bas, jambes repliées sous la masse.
        pose.roll = 0.3 * Math.max(0, s);
        pose.hip = [0, -54];
        pose.chest = [4 + s * 3, -78];
        pose.head = [8 + s * 3, -90];
        pose.armF = [[6, -76], [14, -52 + s * 14], [16, -30 + s * 18]];
        pose.armB = [[4, -76], [8, -50 + s * 14], [10, -28 + s * 18]];
        pose.legF = [[0, -54], [10, -38], [6, -20]];
        pose.legB = [[-2, -54], [-10, -40], [-16, -26]];
        pose.swoosh = mkSwoosh(8, -36, 40, 0.25, 1.85, 12);
      } else if (kind.startsWith('paumepression')) {
        // Paume de pression : paume ouverte tendue, l'autre main en
        // garde ; la poussée finale engage les deux paumes.
        const alt = kind === 'paumepression2';
        const fin = kind === 'paumepressionfinal';
        pose.hip = [2 + s * 3, -46];
        pose.chest = [6 + s * 5, -71];
        pose.head = [9 + s * 5, -84];
        const palm = [[7, -69], [24 + s * 22, -70], [38 + s * 34, -66]];
        const guardP = [[5, -69], [12, -56], [18, -62]];
        pose.armF = fin || !alt ? palm : guardP;
        pose.armB = fin ? [[5, -69], [20 + s * 20, -76], [34 + s * 32, -74]]
          : alt ? palm : guardP;
        pose.legF = airborne ? [[3, -46], [14, -29], [10, -12]] : [[3, -46], [13, -24], [16, 0]];
        pose.legB = airborne ? [[1, -46], [-10, -31], [-15, -16]] : [[1, -46], [-9, -24], [-13, 0]];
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
        pose.bob = -Math.max(0, s) * 7;
        pose.roll = loop * 0.12;
        pose.hip = [s * 2, -47];
        pose.chest = [2 + s * 3, -73];
        pose.head = [3 + s * 3, -86];
        pose.armF = [[3, -71], [16 + loop * 10, -102], [6 + loop * 18, -132]];
        pose.armB = [[1, -71], [-14 + loop * 10, -100], [-8 + loop * 18, -128]];
        pose.legF = [[1, -47], [12, -24], [14, -4]];
        pose.legB = [[-1, -47], [-10, -26], [-13, -8]];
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
        pose.lean = 0.14 * Math.max(0, s);
        pose.hip = [s * 5, -47];
        pose.chest = [7 + s * 6, -71];
        pose.head = [11 + s * 6, -84];
        pose.armB = [[4, -69], [-24 - s * 20, -70], [-42 - s * 26, -64]];
        pose.armF = [[8, -69], [22 + s * 8, -58], [32 + s * 10, -66]];
        pose.legF = [[1, -47], [15, -30], [13, -10]];
        pose.legB = [[-1, -47], [-14, -34], [-20, -18]];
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
        pose.roll = 0.34 * Math.max(0, s);
        pose.squashY = 1 + Math.max(0, s) * 0.08;
        pose.hip = [0, -54];
        pose.chest = [4 + s * 3, -78];
        pose.head = [8 + s * 3, -90];
        pose.armF = [[6, -76], [12, -54 + s * 10], [14, -34 + s * 14]];
        pose.armB = [[4, -76], [6, -52 + s * 10], [8, -32 + s * 14]];
        pose.legF = [[1, -54], [9, -34], [8, -8 + Math.max(0, s) * 6]];
        pose.legB = [[-1, -54], [-9, -36], [-15, -20]];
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
        const point = [[8, -69], [26 + s * 22, -70], [42 + s * 30, -68]];
        const guardP = [[6, -69], [14, -54], [20, -60]];
        pose.armF = fin || !alt ? point : guardP;
        pose.armB = fin ? [[6, -69], [-6 - s * 8, -58], [-16 - s * 10, -66]]
          : alt ? point : guardP;
        pose.legF = [[3, -46], [14, -24], [17, 0]];
        pose.legB = [[1, -46], [-11, -24], [-17, -2]];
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
        pose.legF = [[-2, -27], [18 + s * 20, -16], [30 + s * 36, -3]];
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
        pose.lean = 0.16 * Math.max(0, s);
        pose.hip = [s * 5, -47];
        pose.chest = [8 + s * 6, -71];
        pose.head = [12 + s * 6, -84];
        pose.armB = [[5, -69], [-22 - s * 18, -68], [-38 - s * 22, -62]];
        pose.armF = [[9, -69], [24 + s * 8, -60], [34 + s * 10, -68]];
        pose.legF = [[1, -47], [16, -30], [14, -10]];
        pose.legB = [[-1, -47], [-13, -33], [-18, -16]];
        pose.swoosh = mkSwoosh(-28, -64, 46, 2.6, 3.8, 9);
      } else if (kind === 'fourcheelectrique') {
        // Fourche électrique : deux bras levés en V comme les
        // branches de l'éclair, jambes écartées en l'air, tête
        // relevée sous la fourche (boîte large au-dessus).
        const branch = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 3) * 5;
        pose.bob = -Math.max(0, s) * 5;
        pose.hip = [s * 2, -47];
        pose.chest = [2 + s * 3, -73];
        pose.head = [3 + s * 3, -86];
        pose.armF = [[3, -71], [22 + branch, -104], [36 + branch * 1.4, -132]];
        pose.armB = [[1, -71], [-20 + branch, -102], [-34 + branch * 1.4, -128]];
        pose.legF = [[1, -47], [15, -30], [12, -12]];
        pose.legB = [[-1, -47], [-14, -32], [-18, -15]];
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
        pose.armF = [[7, -76], [16, -94], [20, -112]];
        pose.armB = [[5, -76], [-8, -92], [-16, -106]];
        pose.legF = [[1, -54], [8, -32], [9, -6 + Math.max(0, s) * 8]];
        pose.legB = [[-1, -54], [-10, -37], [-16, -23]];
        pose.toeF = [pose.legF[2][0] + 3, pose.legF[2][1] + 7];
        pose.heelF = [pose.legF[2][0] - 3, pose.legF[2][1] + 2];
        pose.swoosh = mkSwoosh(6, -32, 40, 0.35, 1.8, 9);
      } else if (kind.startsWith('gantsdegivre')) {
        // Gants de givre : frappes rapides alternées, poings gainés
        // de cristaux courts ; la finale croise les deux gants.
        const alt = kind === 'gantsdegivre2';
        const fin = kind === 'gantsdegivrefinal';
        pose.hip = [2 + s * 3, -46];
        pose.chest = [6 + s * 5, -71];
        pose.head = [9 + s * 5, -84];
        const strike = [[7, -69], [18 + s * 24, -66], [28 + s * 40, -64]];
        const guardG = [[5, -69], [13, -55], [19, -61]];
        pose.armF = fin || !alt ? strike : guardG;
        pose.armB = fin ? [[5, -69], [16 + s * 22, -74], [26 + s * 38, -72]]
          : alt ? strike : guardG;
        pose.legF = airborne ? [[3, -46], [14, -29], [10, -12]] : [[3, -46], [13, -24], [16, 0]];
        pose.legB = airborne ? [[1, -46], [-10, -31], [-15, -16]] : [[1, -46], [-9, -24], [-13, 0]];
        const hand = (fin || !alt) ? pose.armF[2] : pose.armB[2];
        pose.crystals = [{ x: hand[0], y: hand[1], angle: -4, len: 26, wid: 8 },
          ...(fin ? [{ x: pose.armB[2][0], y: pose.armB[2][1], angle: -10, len: 24, wid: 8 }] : [])];
        pose.swoosh = mkSwoosh(22, -65, 40, -0.6, 0.5, 8);
      } else if (kind === 'pointecristal') {
        // Pointe de cristal : avant-bras tendu en ligne droite, la
        // pointe prolonge le bras jusqu'au bout de la boîte (94) ;
        // torse de profil, autre bras en garde croisée.
        pose.roll = 0.12 * Math.max(0, s);
        pose.hip = [s * 3, -46];
        pose.chest = [6 + s * 6, -70];
        pose.head = [10 + s * 6, -83];
        pose.armF = [[8, -68], [30 + s * 26, -66], [52 + s * 38, -64]];
        pose.armB = [[6, -68], [14, -54], [22, -60]];
        pose.legF = [[2, -46], [15, -24], [18, 0]];
        pose.legB = [[0, -46], [-12, -24], [-19, -2]];
        pose.crystals = [{ x: pose.armF[2][0] - 6, y: pose.armF[2][1], angle: 0, len: 34, wid: 7 }];
        pose.swoosh = mkSwoosh(48, -64, 50, -0.3, 0.3, 7);
      } else if (kind === 'arcstalactites') {
        // Arc de stalactites : bras levés qui sèment les cristaux en
        // arc au-dessus de la tête, pointes vers le haut écartées.
        const fan = Math.sin(clamp(anim.progress, 0, 1) * Math.PI * 3) * 6;
        pose.bob = -Math.max(0, s) * 5;
        pose.hip = [s * 2, -46];
        pose.chest = [2 + s * 3, -72];
        pose.head = [3 + s * 3, -85];
        pose.armF = [[3, -70], [20 + fan, -100], [30 + fan * 1.4, -124]];
        pose.armB = [[1, -70], [-18 + fan, -98], [-28 + fan * 1.4, -120]];
        pose.legF = [[1, -46], [13, -24], [16, 0]];
        pose.legB = [[-1, -46], [-12, -24], [-16, 0]];
        pose.crystals = [-34, -17, 0, 17, 34].map((ox, i) => ({
          x: ox, y: -118 - (2 - Math.abs(i - 2)) * 9, angle: -90 + ox * 0.7,
          len: 26, wid: 7 }));
        pose.swoosh = mkSwoosh(0, -100, 56, -2.8, -0.35, 10);
      } else if (kind === 'balayagegivrant') {
        // Balayage givrant : très bas, jambe qui racle le sol en
        // ligne, main avant qui gèle la surface devant, cristaux au
        // ras du sol dans le sens du balayage.
        pose.hip = [-4 + s * 4, -28];
        pose.chest = [4 + s * 5, -44];
        pose.head = [10 + s * 5, -56];
        pose.legF = [[-2, -28], [18 + s * 20, -16], [32 + s * 36, -3]];
        pose.legB = [[-5, -28], [-15, -15], [-16, -2]];
        pose.toeF = [pose.legF[2][0] + 7, -1];
        pose.heelF = [pose.legF[2][0] - 2, -3];
        pose.armF = [[6, -42], [20 + s * 8, -24], [32 + s * 14, -6]];
        pose.armB = [[4, -42], [-8 - s * 4, -32], [-17, -22]];
        pose.crystals = [18, 40, 62].map((ox) => ({
          x: ox + s * 8, y: -2, angle: -78, len: 17, wid: 6 }));
        pose.swoosh = mkSwoosh(30, -14, 44, 0.85, -0.25, 9);
      } else if (kind === 'eclatfrontal') {
        // Éclat frontal : cristal tenu devant à deux mains, corps en
        // flèche ; la pointe se brise au contact (éclats moteur).
        pose.roll = 0.26 * Math.max(0, s);
        pose.hip = [s * 4, -47];
        pose.chest = [7 + s * 6, -71];
        pose.head = [11 + s * 6, -84];
        pose.armF = [[8, -69], [26 + s * 20, -66], [42 + s * 28, -63]];
        pose.armB = [[6, -69], [22 + s * 18, -76], [36 + s * 26, -72]];
        pose.legF = [[1, -47], [13, -31], [9, -13]];
        pose.legB = [[-1, -47], [-13, -33], [-19, -17]];
        pose.crystals = [{ x: 40 + s * 26, y: -66, angle: -2, len: 36, wid: 11 },
          { x: 34 + s * 24, y: -54, angle: 24, len: 20, wid: 7 }];
        pose.swoosh = mkSwoosh(36, -64, 46, -0.7, 0.6, 10);
      } else if (kind === 'capedegivre') {
        // Cape de givre : dos tourné, couche de glace déployée
        // derrière en éventail de pointes, torse projeté en avant.
        pose.lean = 0.14 * Math.max(0, s);
        pose.hip = [s * 4, -47];
        pose.chest = [7 + s * 6, -71];
        pose.head = [11 + s * 6, -84];
        pose.armB = [[4, -69], [-20 - s * 18, -70], [-36 - s * 24, -64]];
        pose.armF = [[8, -69], [20 + s * 6, -60], [30 + s * 8, -66]];
        pose.legF = [[1, -47], [14, -31], [10, -13]];
        pose.legB = [[-1, -47], [-12, -33], [-18, -17]];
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
      const thrust = released ? strikeCurve(anim) : -0.45 * easeInCubic(charge);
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
      // Attrapage : courte anticipation en arrière, puis deux bras tendus
      // loin devant. attackProgress est utilisé s'il existe, sinon la
      // durée nominale de parseAnim donne une progression lisible.
      const p = anim.progress;
      // Reach piloté par la fenêtre active réelle : mains à ~90 % de
      // l'extension dès l'ouverture (boîte +4..+60, mains ~+54..+62).
      const reach = strikeCurve(anim) * 0.95;
      const settle = p > anim.endFrac ? 1 - clamp((p - anim.endFrac) / Math.max(0.01, 1 - anim.endFrac), 0, 1) * 0.16 : 1;
      const r = reach * settle;
      pose.lean = 0.05 + r * 0.17;
      pose.squashY = 1 - Math.max(0, -r) * 0.08;
      pose.squashX = 1 + Math.max(0, -r) * 0.05;
      pose.hip = [r * 3, -45];
      pose.chest = [5 + r * 7, -70];
      pose.head = [8 + r * 7, -83];
      pose.armF = [[6 + r * 6, -68], [18 + r * 18, -66], [27 + r * 34, -65]];
      pose.armB = [[4 + r * 6, -68], [15 + r * 17, -73], [24 + r * 33, -72]];
      pose.legF = [[2, -45], [13 + Math.max(0, r) * 4, -23], [17 + Math.max(0, r) * 5, 0]];
      pose.legB = [[0, -45], [-12, -23], [-18, 0]];
      pose.aura = 0.22 + Math.max(0, r) * 0.28;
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
      pose.armF = mixLimb([[4, -70], [13, -55], [20, -62]],
        [[-8, -67], [3, -84 + flail], [14, -91 + flail * 1.3]], kChest);
      pose.armB = mixLimb([[2, -70], [-6, -55], [3, -47]],
        [[-10, -67], [-24, -79 - flail], [-31, -63 - flail]], kChest);
      pose.legF = mixLimb([[1, -47.5], [10, -26], [12, -3.5]],
        [[-1, -45], [10, -29 + flail * 0.5], [4, -11 + flail * 0.7]], kLeg);
      pose.legB = mixLimb([[-1, -47.5], [-9, -26], [-12, -3.5]],
        [[-3, -45], [-15, -31 - flail * 0.5], [-21, -14 - flail * 0.7]], kLeg);
      break;
    }
    case 'shield': {
      const breathe = Math.sin(time * 4.2 + seed) * 1.4;
      pose.squashY = 0.94 + breathe * 0.008;
      pose.squashX = 1.05;
      pose.hip = [0, -38];
      pose.chest = [5, -61 + breathe * 0.5];
      pose.head = [8, -73 + breathe * 0.5];
      pose.armF = [[6, -59], [17, -51], [19, -67]];
      pose.armB = [[4, -59], [13, -71], [18, -55]];
      pose.legF = [[1, -38], [14, -19], [17, 0]];
      pose.legB = [[-1, -38], [-13, -19], [-17, 0]];
      applyLanding();
      break;
    }
    case 'dodge': {
      const p = clamp(t / 0.36, 0, 1);
      pose.roll = easeOutCubic(p) * TAU;
      pose.squashY = 1 - Math.sin(p * Math.PI) * 0.14;
      pose.squashX = 1 + Math.sin(p * Math.PI) * 0.10;
      pose.hip = [0, -39];
      pose.chest = [8, -59];
      pose.head = [13, -67];
      pose.armF = [[9, -57], [17, -45], [10, -32]];
      pose.armB = [[7, -57], [-4, -47], [-9, -34]];
      pose.legF = [[1, -39], [15, -27], [6, -13]];
      pose.legB = [[-1, -39], [-11, -27], [-15, -12]];
      pose.aura = 0.4;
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
        armF: [[4 + shift * 0.7, -70], [13, -55 + guard * 0.5], [20 + guard * 0.4, -62 + guard]],
        armB: [[2 + shift * 0.7, -70], [-6, -55 - guard * 0.5], [3 - guard * 0.4, -47 - guard]],
        legF: [[1 + shift * 0.4, -47.5], [10, -26], [12, -3.5]],
        legB: [[-1 + shift * 0.4, -47.5], [-9, -26], [-12, -3.5]],
        toeF: [18, 0], heelF: [8.5, 0], toeB: [-6, 0], heelB: [-15.5, 0],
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
      pose.armF = [[4 + shift * 0.7, -70], [13, -55 + guard * 0.5], [20 + guard * 0.4, -62 + guard]];
      pose.armB = [[2 + shift * 0.7, -70], [-6, -55 - guard * 0.5], [3 - guard * 0.4, -47 - guard]];
      pose.legF = [[1 + shift * 0.4, -47.5], [10, -26], [12, -3.5]];
      pose.legB = [[-1 + shift * 0.4, -47.5], [-9, -26], [-12, -3.5]];
      applyLanding();
      break;
    }
  }
  return applyElementPosture(pose, f, time, pose.crouchK);
}

function drawLimb(ctx, pts, coreColor, width) {
  // Contour sombre épais, puis cœur coloré : lisible sur fond sombre.
  for (const [style, w] of [['rgba(6,8,14,0.92)', width + 4.5], [coreColor, width]]) {
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  }
  // Main / pied (dernier point de la chaîne).
  const end = pts[pts.length - 1];
  ctx.fillStyle = coreColor;
  ctx.beginPath();
  ctx.arc(end[0], end[1], width * 0.62, 0, TAU);
  ctx.fill();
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
function solveIK(root, target, len1, len2, pole, maxReach = 0.97) {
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
  let px = -uy;
  let py = ux;
  if (px * pole[0] + py * pole[1] < 0) { px = -px; py = -py; }
  const mid = [root[0] + ux * a + px * h, root[1] + uy * a + py * h];
  return [root, mid, end];
}

// Applique l'IK à un membre de pose [racine, articulation, extrémité].
// Longueurs dérivées de la pose (bornées) sauf si forcées (jambes de course,
// où l'ancrage du pied exige une portée constante).
function ikLimb(limb, pole, forcedLen, maxReach) {
  const len1 = forcedLen || clamp(distPt(limb[0], limb[1]), 10, 34);
  const len2 = forcedLen || clamp(distPt(limb[1], limb[2]), 10, 34);
  return solveIK(limb[0], limb[2], len1, len2, pole, maxReach);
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
function counterSwingArms(pose, phase, speedK) {
  const amp = 6 + 14 * speedK;
  const bend = speedK;
  const c = Math.cos(phase);
  const shF = [pose.chest[0] + 1, pose.chest[1] + 2];
  const shB = [pose.chest[0] - 1, pose.chest[1] + 2];
  return {
    armF: [shF,
      [shF[0] - amp * 0.55 * c - 3, shF[1] + 15 - bend * 4],
      [shF[0] - amp * c + 4, shF[1] + 9 - bend * 7]],
    armB: [shB,
      [shB[0] + amp * 0.55 * c - 3, shB[1] + 15 - bend * 4],
      [shB[0] + amp * c + 4, shB[1] + 9 - bend * 7]],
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
      const baseH = lerp(49, 43.4, speedK)
        + (f.element === 'terre' ? -1.5 : f.element === 'air' ? 0.8 : 0);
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
      pose.lean = clamp(lerp(0.02, 0.235, speedK) + accelLean, -0.18, 0.42);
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
      const arms = counterSwingArms(pose, phase, speedK);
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
      const arms = counterSwingArms(pose, phase, speedK);
      pose.armF = lerpLimb(arms.armF, pose.armF, k);
      pose.armB = lerpLimb(arms.armB, pose.armB, k);
      pose.lean = clamp(pose.lean + accelLean * 0.75, -0.3, 0.45);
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
  // la portée du bras.
  if (state !== 'dodge' && state !== 'dead') {
    pose.armF = ikLimb(pose.armF, [-0.45, 1]);
    pose.armB = ikLimb(pose.armB, [-0.45, 1]);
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
  BLAST, CROUCH_POSES,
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
    case 'feu': // penché en avant, agressif
      pose.lean += 0.035; pose.chest[0] += 2; pose.head[0] += 2;
      break;
    case 'eau': // souple, ondulation lente
      pose.bob += Math.sin(time * 2.6 + seedPhase(f)) * 1.1 * vK;
      pose.lean -= 0.012;
      break;
    case 'terre': // massif, bas sur les appuis
      pose.squashX *= 1.055; pose.hip[1] += 2.5 * vK; pose.chest[1] += 1.5 * vK;
      break;
    case 'air': // léger, presque en lévitation
      pose.squashX *= 0.95; pose.bob -= 1.6 * vK; pose.lean += 0.018;
      break;
    case 'foudre': // tendu, prêt à partir
      pose.lean += 0.022; pose.head[0] += 1.5;
      break;
    case 'glace': // droit, haut, impassible
      pose.lean -= 0.02; pose.head[1] -= 1.5 * vK; pose.chest[1] -= 1 * vK;
      break;
    default:
      break;
  }
  return pose;
}

// Accessoire dorsal (derrière le corps) : aile d'air, nageoire d'eau,
// crête de flammes, pics de glace, éclair, roche.
function drawElementBack(ctx, element, chest, facing, cols, t) {
  ctx.save();
  ctx.lineJoin = 'round';
  const bx = chest[0] - facing * 5;
  const by = chest[1] + 2;
  if (element === 'air') {
    ctx.fillStyle = rgba(cols.color2, 0.55);
    for (let i = 0; i < 3; i++) {
      const flap = Math.sin(t * 7 + i * 0.9) * 4;
      ctx.beginPath();
      ctx.moveTo(bx, by + i * 5);
      ctx.quadraticCurveTo(bx - facing * (20 + i * 3), by - 12 + i * 8 + flap,
        bx - facing * (34 - i * 5), by + 2 + i * 10 + flap);
      ctx.quadraticCurveTo(bx - facing * 14, by + 8 + i * 6, bx, by + 7 + i * 5);
      ctx.closePath();
      ctx.fill();
    }
  } else if (element === 'eau') {
    ctx.fillStyle = rgba(cols.color, 0.6);
    ctx.beginPath();
    ctx.moveTo(bx, by - 16);
    ctx.quadraticCurveTo(bx - facing * 22, by - 6 + Math.sin(t * 5) * 3, bx - facing * 20, by + 14);
    ctx.quadraticCurveTo(bx - facing * 8, by + 8, bx, by + 18);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, 0.7);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx - facing * 4, by - 10);
    ctx.quadraticCurveTo(bx - facing * 16, by, bx - facing * 13, by + 12);
    ctx.stroke();
  } else if (element === 'terre') {
    ctx.fillStyle = mix(cols.color, '#241a10', 0.3);
    ctx.strokeStyle = rgba(cols.color2, 0.8);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(bx + facing * 4, by - 14);
    ctx.lineTo(bx - facing * 12, by - 20);
    ctx.lineTo(bx - facing * 17, by - 2);
    ctx.lineTo(bx - facing * 10, by + 16);
    ctx.lineTo(bx + facing * 5, by + 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// Crête de tête par élément (devant le disque de tête, sous le bandeau).
function drawElementCrest(ctx, element, head, facing, cols, t) {
  ctx.save();
  ctx.lineJoin = 'round';
  const hx = head[0];
  const hy = head[1] - 9;
  if (element === 'feu') {
    for (let i = -1; i <= 1; i++) {
      const sway = Math.sin(t * 11 + i * 2.1) * 2.4;
      const h = 17 - Math.abs(i) * 4.5;
      ctx.fillStyle = rgba(i === 0 ? cols.color2 : cols.color, 0.92);
      ctx.beginPath();
      ctx.moveTo(hx + i * 6 - 4.4, hy + 2);
      ctx.quadraticCurveTo(hx + i * 6 + sway - facing * 2, hy - h * 0.6,
        hx + i * 6 + sway - facing * 5, hy - h);
      ctx.quadraticCurveTo(hx + i * 6 + 4.4, hy - h * 0.35, hx + i * 6 + 4.4, hy + 2);
      ctx.closePath();
      ctx.fill();
    }
  } else if (element === 'glace') {
    ctx.fillStyle = rgba(cols.color, 0.9);
    ctx.strokeStyle = rgba(cols.color2, 0.95);
    ctx.lineWidth = 1.6;
    for (const [dx, h, tilt] of [[-7, 13, -0.35], [0, 19, 0], [7, 14, 0.35]]) {
      ctx.beginPath();
      ctx.moveTo(hx + dx - 3.6, hy + 2);
      ctx.lineTo(hx + dx + tilt * h, hy - h);
      ctx.lineTo(hx + dx + 3.6, hy + 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (element === 'foudre') {
    ctx.fillStyle = cols.color;
    ctx.strokeStyle = cols.color2;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(hx + facing * 3, hy - 21);
    ctx.lineTo(hx - facing * 6, hy - 7);
    ctx.lineTo(hx - facing * 1, hy - 7);
    ctx.lineTo(hx - facing * 5, hy + 3);
    ctx.lineTo(hx + facing * 7, hy - 10);
    ctx.lineTo(hx + facing * 2, hy - 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (element === 'air') {
    ctx.strokeStyle = rgba(cols.color2, 0.95);
    ctx.lineWidth = 3;
    for (let i = 0; i < 2; i++) {
      const sway = Math.sin(t * 6 + i * 1.7) * 2.6;
      ctx.beginPath();
      ctx.moveTo(hx - facing * 2, hy + 1);
      ctx.quadraticCurveTo(hx - facing * (9 + i * 4), hy - 9 - i * 3 + sway,
        hx - facing * (17 + i * 6), hy - 5 - i * 6 + sway);
      ctx.stroke();
    }
  } else if (element === 'eau') {
    const bobY = Math.sin(t * 4.4) * 1.8;
    ctx.fillStyle = rgba(cols.color2, 0.92);
    ctx.beginPath();
    ctx.moveTo(hx, hy - 17 + bobY);
    ctx.quadraticCurveTo(hx + 6.4, hy - 7 + bobY, hx + 5.4, hy - 2 + bobY);
    ctx.quadraticCurveTo(hx + 4.4, hy + 3.4 + bobY, hx, hy + 3.4 + bobY);
    ctx.quadraticCurveTo(hx - 4.4, hy + 3.4 + bobY, hx - 5.4, hy - 2 + bobY);
    ctx.quadraticCurveTo(hx - 6.4, hy - 7 + bobY, hx, hy - 17 + bobY);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(hx - 1.8, hy - 4 + bobY, 1.7, 0, TAU);
    ctx.fill();
  } else if (element === 'terre') {
    ctx.fillStyle = mix(cols.color, '#241a10', 0.22);
    ctx.strokeStyle = rgba(cols.color2, 0.85);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(hx - 10, hy + 3);
    ctx.lineTo(hx - 7, hy - 6);
    ctx.lineTo(hx - 1, hy - 9.5);
    ctx.lineTo(hx + 6, hy - 7);
    ctx.lineTo(hx + 10, hy + 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// Épaulières de terre (seul élément à porter une armure visible).
function drawElementShoulders(ctx, element, chest, facing, cols) {
  if (element !== 'terre') return;
  ctx.save();
  ctx.fillStyle = mix(cols.color, '#241a10', 0.25);
  ctx.strokeStyle = rgba(cols.color2, 0.9);
  ctx.lineWidth = 1.8;
  for (const s of [1, -1]) {
    const cx = chest[0] + facing * s * 8;
    const cy = chest[1] - 2;
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy + 5);
    ctx.lineTo(cx - 5, cy - 5);
    ctx.lineTo(cx + 3, cy - 8);
    ctx.lineTo(cx + 9, cy - 1);
    ctx.lineTo(cx + 6, cy + 6);
    ctx.closePath();
    ctx.fill();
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
    ctx.strokeStyle = `rgba(110,190,255,${0.30 - i * 0.07})`;
    ctx.lineWidth = 6.5 - i * 1.1;
    line(ctx, hip[0] + off, hip[1], head[0] + off, head[1]);
    ctx.beginPath();
    ctx.arc(head[0] + off, head[1], 11 - i * 1.4, 0, TAU);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(160,220,255,0.85)';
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
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 8; i++) {
      const fx = x + Math.sin(t * 13 + i * 2.4) * 16;
      const fy = y - 6 - hash(i * 79) * 66;
      const fh = (13 + 9 * Math.sin(t * 19 + i * 3.1)) * k;
      ctx.fillStyle = rgba(i % 2 ? '#ffb347' : '#ff5a26', 0.78 * k);
      ctx.beginPath();
      ctx.moveTo(fx - 5.5, fy);
      ctx.quadraticCurveTo(fx + Math.sin(t * 15 + i) * 3, fy - fh, fx + 5.5, fy);
      ctx.closePath();
      ctx.fill();
    }
    // Braises qui montent.
    ctx.fillStyle = 'rgba(255,180,90,0.9)';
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
    const grad = ctx.createLinearGradient(x, y - 112, x, y);
    grad.addColorStop(0, 'rgba(210,245,255,0.34)');
    grad.addColorStop(0.6, 'rgba(140,220,255,0.20)');
    grad.addColorStop(1, 'rgba(110,200,250,0.30)');
    ctx.fillStyle = grad;
    ctx.strokeStyle = 'rgba(215,248,255,0.9)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Facettes + fissures qui s'étendent avec le temps.
    ctx.strokeStyle = 'rgba(235,253,255,0.6)';
    ctx.lineWidth = 1.4;
    line(ctx, x - 19, y - 92, x - 2, y - 52);
    line(ctx, x - 2, y - 52, x - 14, y - 16);
    line(ctx, x + 10, y - 108, x + 4, y - 60);
    line(ctx, x + 4, y - 60, x + 17, y - 24);
    line(ctx, x - 2, y - 52, x + 4, y - 60);
    const crackK = clamp(1 - frozen / 1.2, 0.15, 1);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.6;
    line(ctx, x - 8, y - 100, x - 8 + 20 * crackK, y - 100 + 34 * crackK);
    line(ctx, x + 14, y - 78, x + 14 - 18 * crackK, y - 78 + 28 * crackK);
    // Éclats de givre au sommet.
    ctx.fillStyle = 'rgba(220,248,255,0.9)';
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
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
      const phase = (t * (0.9 + hash(i * 251) * 0.6) + hash(i * 257)) % 1;
      const dx = x + (hash(i * 263) - 0.5) * 40;
      const dy = y - 92 + phase * 92;
      ctx.fillStyle = `rgba(125,211,252,${0.85 * (1 - phase)})`;
      ctx.beginPath();
      ctx.ellipse(dx, dy, 2.2, 3.6, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  if (num(f.marked, 0) > 0) {
    // Marqué : anneau électrique jaune + étincelles autour du torse.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(250,204,21,0.9)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([10, 7]);
    ctx.lineDashOffset = -t * 60;
    ctx.beginPath();
    ctx.ellipse(x, y - 52, 30, 44, 0, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(254,240,138,0.95)';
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
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const a = t * 4.6 + (i / 4) * TAU;
      const sx = head[0] + Math.cos(a) * 21;
      const sy = head[1] - 13 + Math.sin(a) * 6.5;
      const s = 4.6 + Math.sin(t * 9 + i * 2.2) * 1.1;
      ctx.fillStyle = 'rgba(255,236,160,0.95)';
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
    ctx.fillStyle = `rgba(2,4,9,${a * mul})`;
    ctx.beginPath();
    ctx.ellipse(sx, plat.top + 6, rx * scale, rx * 0.24 * scale, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// Bandeau : deux pans simulés en verlet (gravité, vent relatif, inertie).
const TAIL_SEG = 9.5;
function resetTails(cache, head, facing) {
  cache.tails = [-7, -1.5].map((dy) => {
    const ax = head[0] - facing * 9;
    const ay = head[1] + dy;
    return [0, 1, 2, 3].map((i) => ({
      x: ax - facing * i * TAIL_SEG * 0.92,
      y: ay + i * 2.4,
      px: ax - facing * i * TAIL_SEG * 0.92,
      py: ay + i * 2.4,
    }));
  });
}
function updateAndDrawBandana(ctx, cache, f, head, facing, accent, dt) {
  const anchors = [-7, -1.5].map((dy) => [head[0] - facing * 9, head[1] + dy]);
  if (!cache.tails) resetTails(cache, head, facing);
  const anchorDist = Math.hypot(cache.tails[0][0].x - anchors[0][0], cache.tails[0][0].y - anchors[0][1]);
  if (anchorDist > 150) resetTails(cache, head, facing); // téléportation / réapparition

  const vx = num(f.vx, 0);
  const vy = num(f.vy, 0);
  if (dt > 0.0005) {
    const h = clamp(dt, 0, 0.033);
    const axFighter = clamp((vx - cache.prevVx) / h, -4200, 4200);
    const ayFighter = clamp((vy - cache.prevVy) / h, -4200, 4200);
    const steps = 2;
    const sh = h / steps;
    for (let s = 0; s < steps; s++) {
      cache.tails.forEach((tail, ti) => {
        tail[0].x = anchors[ti][0];
        tail[0].y = anchors[ti][1];
        tail[0].px = tail[0].x;
        tail[0].py = tail[0].y;
        for (let i = 1; i < tail.length; i++) {
          const p = tail[i];
          const velX = (p.x - p.px) * 0.86;
          const velY = (p.y - p.py) * 0.86;
          p.px = p.x;
          p.py = p.y;
          const accX = -axFighter * 0.42 - vx * 2.1 - facing * 55;
          const accY = 1180 - ayFighter * 0.35 - vy * 0.55;
          p.x += velX + accX * sh * sh;
          p.y += velY + accY * sh * sh;
        }
        // Contraintes de longueur de segment.
        for (let iter = 0; iter < 3; iter++) {
          tail[0].x = anchors[ti][0];
          tail[0].y = anchors[ti][1];
          for (let i = 1; i < tail.length; i++) {
            const a = tail[i - 1];
            const b = tail[i];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            const d = Math.hypot(dx, dy) || 0.0001;
            const diff = (d - TAIL_SEG) / d;
            b.x -= dx * diff;
            b.y -= dy * diff;
          }
        }
      });
    }
  }
  cache.prevVx = vx;
  cache.prevVy = vy;

  ctx.save();
  ctx.strokeStyle = accent;
  ctx.lineCap = 'round';
  cache.tails.forEach((tail, ti) => {
    ctx.lineWidth = ti === 0 ? 3.8 : 3.1;
    ctx.beginPath();
    ctx.moveTo(tail[0].x, tail[0].y);
    for (let i = 1; i < tail.length - 1; i++) {
      const mx = (tail[i].x + tail[i + 1].x) / 2;
      const my = (tail[i].y + tail[i + 1].y) / 2;
      ctx.quadraticCurveTo(tail[i].x, tail[i].y, mx, my);
    }
    const last = tail[tail.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  });
  ctx.restore();
}

// Flash + anneau d'onde au KO.
function drawKoFlash(ctx, center, stateTime, cols) {
  const p = clamp(stateTime / 0.55, 0, 1);
  if (p >= 1) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const flashA = (1 - p) * 0.85;
  const grad = ctx.createRadialGradient(center[0], center[1], 2, center[0], center[1], 46 + p * 130);
  grad.addColorStop(0, `rgba(255,255,255,${flashA})`);
  grad.addColorStop(0.4, rgba(cols.color2, flashA * 0.7));
  grad.addColorStop(1, rgba(cols.color, 0));
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(center[0], center[1], 46 + p * 130, 0, TAU);
  ctx.fill();
  for (const [rMul, w, aMul] of [[1, 6, 0.95], [0.68, 3.4, 0.7]]) {
    ctx.strokeStyle = rgba(cols.color2, (1 - p) * aMul);
    ctx.lineWidth = w * (1 - p) + 1;
    ctx.beginPath();
    ctx.ellipse(center[0], center[1], (24 + p * 168) * rMul, (24 + p * 168) * rMul * 0.72, 0, 0, TAU);
    ctx.stroke();
  }
  // Éclats en croix.
  ctx.strokeStyle = `rgba(255,255,255,${(1 - p) * 0.9})`;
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
    ['rgba(3,6,12,0.88)', 9],
    [rgba(cols.color2, 0.92), 5.4],
    ['rgba(255,255,255,0.96)', 2.4],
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
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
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
    ctx.strokeStyle = rgba(cols.color, 0.85);
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo(mx, my, gx, gy);
    ctx.stroke();
    ctx.strokeStyle = rgba(cols.color2, 0.9);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo(mx, my - 3, gx, gy);
    ctx.stroke();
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

  // Smear frames : pendant la phase active uniquement (jamais en
  // startup), 1–2 silhouettes fantômes du membre le plus rapide,
  // interpolées entre la pose précédente et la pose actuelle.
  let smear = null;
  if (cache.prevLimbs && animNow.phase === 'active' &&
      (state === 'attack' || state === 'special' || state === 'throw')) {
    let best = null;
    let bestSpeed = 0;
    for (const key of ['armF', 'armB', 'legF', 'legB']) {
      const prevEnd = cache.prevLimbs[key][2];
      const end = pose[key][2];
      const sp = Math.hypot(end[0] - prevEnd[0], end[1] - prevEnd[1]);
      if (sp > bestSpeed) { bestSpeed = sp; best = key; }
    }
    if (best && bestSpeed > 6) {
      smear = {
        prev: cache.prevLimbs[best].map((p) => [...p]),
        now: pose[best].map((p) => [...p]),
        ghosts: bestSpeed > 16 ? 2 : 1,
      };
    }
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

  // Transformation locale -> monde (miroir selon facing, roulade éventuelle).
  const toWorld = ([lx, ly]) => {
    // Squash & stretch autour des pieds, lean = haut du corps décalé.
    let px = lx * pose.squashX + (-ly) * pose.lean;
    let py = ly * pose.squashY + pose.bob;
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

  // Ombre portée dynamique sur la plateforme sous les pieds.
  drawDynamicShadow(ctx, x, y, alpha);

  // Traînée de lancement : à haut % et forte vélocité, le corps laisse
  // des silhouettes élémentaires derrière lui, d'autant plus longues
  // que l'éjection est violente.
  const speedNow = Math.hypot(num(f.vx, 0), num(f.vy, 0));
  const trailK = clamp((percent - 55) / 110, 0, 1) * clamp(speedNow / 950, 0, 1);
  if ((state === 'hurt' || trailK > 0.25) && speedNow > 420) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const ux = num(f.vx, 0) / speedNow;
    const uy = num(f.vy, 0) / speedNow;
    const ghosts = 3 + Math.floor(trailK * 4);
    for (let i = ghosts; i >= 1; i--) {
      const d = i * (13 + trailK * 15);
      const gx = center[0] - ux * d;
      const gy = center[1] - uy * d;
      const ga = 0.30 * (1 - i / (ghosts + 1)) * (0.35 + trailK);
      ctx.strokeStyle = rgba(cols.color, ga);
      ctx.lineWidth = 7 - i * 0.6;
      ctx.beginPath();
      ctx.moveTo(gx - uy * 26, gy + ux * 26);
      ctx.lineTo(gx + uy * 30, gy - ux * 30);
      ctx.stroke();
      ctx.fillStyle = rgba(cols.color2, ga * 0.8);
      ctx.beginPath();
      ctx.arc(gx + uy * 34, gy - ux * 34, Math.max(1.6, 8.5 - i * 0.7), 0, TAU);
      ctx.fill();
      // Forme signature de l'élément dans le sillage.
      drawTrailShape(ctx, f.element, gx, gy, ux, uy,
        Math.max(4, 13 - i * 1.3), cols, ga * 1.5, t, i);
    }
    // Lignes de vitesse.
    ctx.strokeStyle = rgba(cols.color2, 0.35 * trailK + 0.12);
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
      ctx.globalAlpha = alpha * 0.30 * (1 - i / 4);
      const ghostColor = rgba(cols.color, 0.9);
      const shift = (pts) => mapPts(pts).map(([px, py]) => [px + off, py + i * 1.5]);
      drawLimb(ctx, shift(pose.legB), ghostColor, 4.6);
      drawLimb(ctx, shift(pose.armB), ghostColor, 4.2);
      drawLimb(ctx, shift(pose.legF), ghostColor, 5);
      drawLimb(ctx, shift(pose.armF), ghostColor, 4.6);
      const gh = shift([pose.head])[0];
      ctx.strokeStyle = ghostColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(gh[0], gh[1], 11.5, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = alpha;
  }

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
    if (hp > 1) hp /= 60; // shieldHp du moteur : 0..60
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

  const hip = toWorld(pose.hip);
  const chest = toWorld(pose.chest);
  const head = toWorld(pose.head);

  if (slow > 0) drawSlowTrail(ctx, f, hip, head, facing, t);
  drawElementBack(ctx, f.element, chest, facing, cols, t);

  // Smear : fantômes du membre le plus rapide (phase active seulement).
  if (smear) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = smear.ghosts; i >= 1; i--) {
      const k = i / (smear.ghosts + 1);
      const ghost = smear.prev.map((p, j) => lerpPt(p, smear.now[j], k));
      ctx.globalAlpha = alpha * (i === smear.ghosts ? 0.25 : 0.4);
      drawLimb(ctx, mapPts(ghost), rgba(cols.color2, 0.9), 5.4);
    }
    ctx.restore();
    ctx.globalAlpha = alpha;
  }

  drawLimb(ctx, mapPts(pose.legB), farColor, 5.2);
  // Segment de pied talon -> pointe : angle de cheville lisible
  // (talon d'abord, plat, pointe qui pousse, pointe tombante).
  if (pose.heelB && pose.toeB) drawLimb(ctx, mapPts([pose.heelB, pose.toeB]), farColor, 4.2);
  drawLimb(ctx, mapPts(pose.armB), farColor, 4.8);
  ctx.shadowColor = cols.glow;
  ctx.shadowBlur = 11;
  drawLimb(ctx, mapPts(pose.spine), torsoColor, 6.4);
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

  drawElementShoulders(ctx, f.element, chest, facing, cols);
  drawLimb(ctx, mapPts(pose.legF), nearColor, 5.6);
  if (pose.heelF && pose.toeF) drawLimb(ctx, mapPts([pose.heelF, pose.toeF]), nearColor, 4.6);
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

  // Crête élémentaire, puis bandeau joueur : anneau + pans en verlet
  // (inertie selon vitesse et accélération du combattant).
  drawElementCrest(ctx, f.element, head, facing, cols, t);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4.4;
  ctx.beginPath();
  ctx.arc(head[0], head[1], headR - 0.5, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();
  updateAndDrawBandana(ctx, cache, f, head, facing, accent, dt);

  // Œil : fente lumineuse vers l'avant ; croix si mort/sonné.
  const eyeX = head[0] + facing * (4.6 + clamp(num(pose.gaze && pose.gaze[0], 0), -4, 4) * 0.45);
  const eyeY = head[1] + 0.5 + clamp(num(pose.gaze && pose.gaze[1], 0), -3, 3) * 0.4;
  if (state === 'dead' || state === 'hurt' || stun > 0) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    line(ctx, eyeX - 3, eyeY - 3, eyeX + 3, eyeY + 3);
    line(ctx, eyeX + 3, eyeY - 3, eyeX - 3, eyeY + 3);
  } else {
    const blink = state === 'idle' && ((t + seedPhase(f)) % 3.4) > 3.28;
    ctx.strokeStyle = cols.color2;
    ctx.lineWidth = blink ? 1.4 : 2.8;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 6;
    line(ctx, eyeX - facing * 2.6, eyeY, eyeX + facing * 3.4, eyeY - 0.6);
    ctx.shadowBlur = 0;
  }

  // Arc de frappe : croissant élémentaire rempli, bord vif + halo,
  // étincelles le long de l'arc. Alpha piloté par la phase d'attaque.
  if (pose.swoosh) {
    const sw = pose.swoosh;
    const swAlpha = clamp(num(sw.alpha, 0.8), 0, 1);
    const c = toWorld([sw.x, sw.y]);
    const a0 = facing > 0 ? sw.a0 : Math.PI - sw.a0;
    const a1 = facing > 0 ? sw.a1 : Math.PI - sw.a1;
    // Sens de balayage : les coups haut/bas ont a1 < a0 ; sans ce calcul,
    // l'arc faisait presque un tour complet au lieu du croissant voulu.
    const anti = (sw.a1 < sw.a0) !== (facing < 0);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Corps du croissant : secteur annulaire dégradé.
    const grad = ctx.createRadialGradient(c[0], c[1], sw.r * 0.45, c[0], c[1], sw.r * 1.12);
    grad.addColorStop(0, rgba(cols.color, 0));
    grad.addColorStop(0.72, rgba(cols.color, 0.42 * swAlpha));
    grad.addColorStop(0.94, rgba(cols.color2, 0.78 * swAlpha));
    grad.addColorStop(1, rgba(cols.color2, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(c[0], c[1], sw.r * 1.12, a0, a1, anti);
    ctx.arc(c[0], c[1], sw.r * 0.45, a1, a0, !anti);
    ctx.closePath();
    ctx.fill();
    // Bord d'attaque vif.
    ctx.strokeStyle = rgba('#ffffff', 0.85 * swAlpha);
    ctx.lineWidth = 2.6;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(c[0], c[1], sw.r, a0, a1, anti);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = rgba(cols.color2, 0.8 * swAlpha);
    ctx.lineWidth = num(sw.width, 8);
    ctx.beginPath();
    ctx.arc(c[0], c[1], sw.r - 6, a0, a1, anti);
    ctx.stroke();
    // Étincelles déterministes le long de l'arc.
    ctx.fillStyle = rgba(cols.color2, 0.9 * swAlpha);
    for (let i = 0; i < 7; i++) {
      const frac = hash(i * 167 + Math.floor(t * 24));
      const a = a0 + (a1 - a0) * frac;
      const rr2 = sw.r * (0.82 + hash(i * 173) * 0.3);
      ctx.beginPath();
      ctx.arc(c[0] + Math.cos(a) * rr2, c[1] + Math.sin(a) * rr2, 1.6 + hash(i * 179) * 2.4, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  // Cristaux de Glace portés par la pose (gants, pointe, couronne,
  // cape…) : pointes facettées translucides, arête centrale blanche,
  // orientées en coordonnées locales (angle 0 = avant, -90 = haut).
  if (pose.crystals) {
    ctx.save();
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 10;
    for (const cr of pose.crystals) {
      const base = toWorld([cr.x, cr.y]);
      const ang = (cr.angle || 0) * Math.PI / 180;
      const dx = Math.cos(ang) * facing, dy = Math.sin(ang);
      const len = cr.len || 30, wid = cr.wid || 9;
      const tip = [base[0] + dx * len, base[1] + dy * len];
      const px = -dy, py = dx;
      ctx.fillStyle = rgba(cols.color, 0.82);
      ctx.strokeStyle = rgba(cols.color2, 0.95);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(base[0] + px * wid, base[1] + py * wid);
      ctx.lineTo(tip[0], tip[1]);
      ctx.lineTo(base[0] - px * wid, base[1] - py * wid);
      ctx.lineTo(base[0] - dx * len * 0.22, base[1] - dy * len * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1.6;
      line(ctx, base[0], base[1], tip[0], tip[1]);
    }
    ctx.restore();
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
    // Anneaux de charge qui se resserrent vers l'orbe. Variante neutre :
    // anneau supplémentaire et pointes doublées, lisible de loin.
    const chargeK = clamp(num(pose.orb.charge, 0.6), 0, 1);
    ctx.strokeStyle = rgba(cols.color2, 0.55 * chargeK);
    ctx.lineWidth = pose.orb.variant ? 2.8 : 2;
    for (let i = 0; i < (pose.orb.variant ? 3 : 2); i++) {
      const ringR = r * (2.6 - chargeK * 0.9) + i * 7;
      ctx.setLineDash([10, 9]);
      ctx.lineDashOffset = (i ? 1 : -1) * t * 60;
      ctx.beginPath();
      ctx.arc(o[0], o[1], ringR, 0, TAU);
      ctx.stroke();
    }
    ctx.setLineDash([]);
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
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.arc(o[0], o[1], r * 0.42, 0, TAU);
      ctx.fill();
    }
    if (pose.orb.full) {
      // Pleine charge : halo pulsant en plus du tremblement de pose.
      ctx.strokeStyle = rgba('#ffffff', 0.35 + 0.3 * Math.sin(t * 26));
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(o[0], o[1], r * 2.3, 0, TAU);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // Statuts sur le corps (burn/slow/frozen/stun du moteur, booléens acceptés).
  drawStatusOverlay(ctx, f, x, y, head, t, burn, frozen, stun);

  // KO : flash + anneau d'onde + éclats.
  if (state === 'dead') drawKoFlash(ctx, center, stateTime, cols);

  // Éjection à haut % : anneau de focus qui se resserre sur le combattant
  // (zoom visuel sans toucher à la caméra du moteur).
  if (state !== 'dead' && percent >= 110 && speedNow > 650) {
    const focusK = clamp((percent - 110) / 90, 0, 1) * clamp(speedNow / 1150, 0, 1);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba(cols.color2, 0.28 + 0.5 * focusK);
    ctx.lineWidth = 2.4;
    ctx.setLineDash([16, 11]);
    ctx.lineDashOffset = -t * 90;
    ctx.beginPath();
    ctx.ellipse(center[0], center[1], 66 - focusK * 16, 78 - focusK * 18, 0, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Direction d'éjection corrigée par la DI, au-dessus du corps et des effets.
  if (state !== 'dead') drawDiIndicator(ctx, f, center, cols, accent);

  // Marqueur joueur au-dessus de la tête : triangle J1, losange J2 + libellé.
  // Toujours opaque, même pendant le clignotement d'invulnérabilité.
  if (state !== 'dead') {
    ctx.globalAlpha = 1;
    const crouchAmtM = smoother01(clamp(num(f.crouchAmount, state === 'crouch' ? 1 : 0), 0, 1));
    const my = y - lerp(122, 82, crouchAmtM) + Math.sin(t * 3.2 + (isP2 ? 1.6 : 0)) * 2.4;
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

  // Traînée derrière le projectile : longueur et densité selon la vitesse,
  // gouttelettes/étincelles déterministes qui s'écartent du sillage.
  if (speed > 30) {
    ctx.globalCompositeOperation = 'lighter';
    const trailN = 5 + Math.floor(clamp(speed / 260, 0, 6));
    const stretch = clamp(speed / 900, 0.4, 1.9);
    for (let i = 1; i <= trailN; i++) {
      const d = i * r * 0.8 * stretch;
      const wob = Math.sin(t * 22 + i * 1.9) * r * 0.22 * (i / trailN);
      ctx.fillStyle = rgba(cols.color, 0.22 * (1 - i / (trailN + 1)));
      ctx.beginPath();
      ctx.arc(
        x - Math.cos(angle) * d - Math.sin(angle) * wob,
        y - Math.sin(angle) * d + Math.cos(angle) * wob,
        Math.max(1, r * (1 - i * 0.09)), 0, TAU);
      ctx.fill();
    }
    // Ligne de cœur du sillage.
    ctx.strokeStyle = rgba(cols.color2, 0.4);
    ctx.lineWidth = Math.max(1.6, r * 0.34);
    line(ctx, x, y, x - Math.cos(angle) * r * 3.4 * stretch, y - Math.sin(angle) * r * 3.4 * stretch);
    ctx.globalCompositeOperation = 'source-over';
  }

  ctx.translate(x, y);
  ctx.rotate(angle);
  const stretchK = clamp(speed / 2600, 0, 0.42);
  ctx.scale(1 + stretchK, 1 - stretchK * 0.55);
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
    // Étincelle traqueuse : sphère électrique avec anneau de visée
    // qui se resserre, par-dessus l'éclair dentelé.
    if (p.def?.homing) {
      ctx.globalCompositeOperation = 'lighter';
      const gradS = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 1.5);
      gradS.addColorStop(0, 'rgba(255,255,255,0.98)');
      gradS.addColorStop(0.45, rgba(cols.color2, 0.95));
      gradS.addColorStop(1, rgba(cols.color, 0.15));
      ctx.fillStyle = gradS;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.15, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = rgba(cols.color2, 0.9);
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.lineDashOffset = -t * 70;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.55, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalCompositeOperation = 'source-over';
    }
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

  if (kind === 'arc' || kind === 'reseau-orage') {
    // Arc électrique entre points (surcharge, ligne de balise,
    // téléport, réseau d'orage) : polyline dentelée régénérée par
    // frame, halo + cœur blanc. Télégraphie = fin, pointillé,
    // pulsant, anneau de visée sur le dernier point ; décharge =
    // épais et plein. La géométrie dessinée est la géométrie moteur.
    const pts = Array.isArray(e.points) && e.points.length >= 2
      ? e.points : [[x, y], [x + 80, y]];
    const tele = !!e.telegraph;
    const baseW = num(e.width, tele ? 2 : 4);
    const jag = (width, style, alpha) => {
      ctx.globalAlpha = fade * alpha;
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.shadowColor = cols.glow;
      ctx.shadowBlur = tele ? 6 : 16;
      if (tele) { ctx.setLineDash([12, 9]); ctx.lineDashOffset = -t * 90; }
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
      ctx.setLineDash([]);
      ctx.shadowBlur = 0;
    };
    ctx.globalCompositeOperation = 'lighter';
    if (tele) {
      jag(baseW + 3, rgba(cols.color, 0.35), 0.7 + 0.3 * Math.sin(t * 18));
      jag(baseW, rgba(cols.color2, 0.95), 0.95);
      // Anneau de visée sur la cible du réseau.
      const [tx, ty] = pts[pts.length - 1];
      ctx.globalAlpha = fade;
      ctx.strokeStyle = rgba(cols.color2, 0.95);
      ctx.lineWidth = 2.4;
      ctx.setLineDash([9, 7]);
      ctx.lineDashOffset = t * 80;
      ctx.beginPath();
      ctx.ellipse(tx, ty, 34 + Math.sin(t * 16) * 4, 46 + Math.sin(t * 16) * 5, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      jag(baseW * 2.6, rgba(cols.color, 0.4), 0.85);
      jag(baseW * 1.4, rgba(cols.color2, 0.95), 1);
      jag(Math.max(1.4, baseW * 0.55), 'rgba(255,255,255,0.98)', 1);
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
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba(cols.color2, 0.75);
    ctx.lineWidth = 1.8;
    for (let i = 0; i < 9; i++) {
      const fx = x - w / 2 + ((i + 0.5) / 9) * w;
      line(ctx, fx - 30, y + 1, fx + 28, y);
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind === 'cone') {
    // Cône de flammes maintenu : triangle évasé depuis la bouche du
    // lanceur, langues de flamme déterministes, portée = hitbox moteur.
    const range = num(e.range, num(e.w, 220));
    const halfH = 30 + range * 0.36;
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createLinearGradient(x, y, x + facing * range, y);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.25, rgba(cols.color2, 0.9));
    grad.addColorStop(0.7, rgba(cols.color, 0.55));
    grad.addColorStop(1, rgba(cols.color, 0.08));
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(x, y - 10);
    ctx.quadraticCurveTo(x + facing * range * 0.55, y - halfH * 0.72,
      x + facing * range, y - halfH * 0.55);
    ctx.quadraticCurveTo(x + facing * range * 1.04, y,
      x + facing * range, y + halfH * 0.55);
    ctx.quadraticCurveTo(x + facing * range * 0.55, y + halfH * 0.72, x, y + 10);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    for (let i = 0; i < 16; i++) {
      const phase = (t * (1.6 + hash(i * 271)) + hash(i * 277)) % 1;
      const fx = x + facing * phase * range;
      const spread = (30 + phase * range * 0.36) * 0.8;
      const fy = y + (hash(i * 281) - 0.5) * 2 * spread
        + Math.sin(t * 17 + i * 2.4) * 4;
      ctx.fillStyle = rgba(i % 3 ? cols.color : cols.color2, 0.8 * (1 - phase));
      ctx.beginPath();
      ctx.arc(fx, fy, 3 + phase * 9, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind === 'phenix') {
    // Comète phénix : orbe incandescente, ailes de flamme latérales,
    // queue de braises opposée à la trajectoire.
    const ang = Math.atan2(num(e.vy, 0), num(e.vx, facing));
    const r = num(e.radius, 56);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.globalCompositeOperation = 'lighter';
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
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 1.25);
    grad.addColorStop(0, 'rgba(255,255,255,0.98)');
    grad.addColorStop(0.4, rgba(cols.color2, 0.95));
    grad.addColorStop(1, rgba(cols.color, 0.25));
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 22;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.05, r * 0.72, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind.includes('pillar') || kind.includes('pilier') || kind.includes('geyser')) {
    // Colonne verticale : (x, y) = base au sol, monte de e.h (défaut 190).
    const h = Math.abs(num(e.h, num(e.height, 190))) * (e.riseTime > 0 ? clamp(num(e.age, 0) / e.riseTime, 0.08, 1) : (0.25 + 0.75 * grow));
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
    if (e.element === 'glace') {
      // Glacier : crête de pointes de cristal et socle gelé, pas d'écume.
      ctx.fillStyle = rgba(cols.color2, 0.92);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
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
    const hFull = Math.abs(num(e.h, num(e.height, 260)));
    const h = hFull * grow;
    const w = num(e.w, num(e.width, num(e.radius, 60) * 2)); // largeur = diamètre de la zone
    const baseY = y + hFull / 2; // y = centre de la zone, colonne centrée dessus
    ctx.globalCompositeOperation = 'lighter';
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
    ctx.arc(x, y, r - 10, facing > 0 ? a0 : Math.PI - a1, facing > 0 ? a1 : Math.PI - a0);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  } else if (kind.includes('freeze') || kind.includes('gel') || kind.includes('blizzard')) {
    // Zone de gel : voile glacé + cristaux.
    const r = num(e.radius, num(e.r, 150)) * grow;
    const ry = (num(e.h, num(e.height, r * 2)) / 2) * grow; // ellipse = zone moteur
    const grad = ctx.createRadialGradient(x, y, 8, x, y, r);
    grad.addColorStop(0, rgba(cols.color2, 0.30));
    grad.addColorStop(0.75, rgba(cols.color, 0.16));
    grad.addColorStop(1, rgba(cols.color, 0));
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
  } else {
    // Zone générique (zone, dash, teleport, recovery, ult...) :
    // disque élémentaire pulsant, anneau rotatif, étincelles déterministes.
    const r = num(e.radius, num(e.r, num(e.w, 190) / 2)) * (0.35 + 0.65 * grow);
    const ry = (num(e.h, num(e.height, num(e.radius, 95) * 2)) / 2) * (0.35 + 0.65 * grow);
    const pulse = 0.9 + 0.1 * Math.sin(t * 6);
    const grad = ctx.createRadialGradient(x, y, 6, x, y, r * pulse);
    grad.addColorStop(0, rgba(cols.color2, 0.34));
    grad.addColorStop(0.65, rgba(cols.color, 0.18));
    grad.addColorStop(1, rgba(cols.color, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(x, y, r * pulse, ry * pulse, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(cols.color2, 0.8);
    ctx.lineWidth = 2.6;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 11;
    ctx.setLineDash([26, 16]);
    ctx.lineDashOffset = -t * 46;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.92 * pulse, ry * 0.92 * pulse, 0, 0, TAU);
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

  // Couche d'impact commune : anneau d'onde qui s'étend à l'apparition,
  // braises/éclats élémentaires qui montent pendant la vie de l'effet.
  if (progress !== null && progress < 0.4) {
    const rp = progress / 0.4;
    const baseR = num(e.radius, num(e.w, num(e.width, 150)) / 2);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = fade * (1 - rp) * 0.8;
    ctx.strokeStyle = rgba(cols.color2, 0.9);
    ctx.lineWidth = 5 * (1 - rp) + 1.2;
    ctx.beginPath();
    ctx.ellipse(x, y, baseR * (0.35 + rp * 1.15), baseR * (0.35 + rp * 1.15) * 0.42, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const emberBaseY = kind.includes('pillar') || kind.includes('wave') || kind.includes('trap') ? y : y + num(e.radius, 60) * 0.5;
  const emberW = num(e.w, num(e.width, num(e.radius, 90) * 1.6));
  for (let i = 0; i < 12; i++) {
    const phase = (t * (0.55 + hash(i * 181) * 0.7) + hash(i * 191)) % 1;
    const ex = x + (hash(i * 193) - 0.5) * emberW + Math.sin(t * 6 + i * 2.2) * 5;
    const ey = emberBaseY - phase * (70 + hash(i * 197) * 80);
    ctx.fillStyle = rgba(i % 3 ? cols.color : cols.color2, 0.75 * fade * (1 - phase));
    ctx.beginPath();
    ctx.arc(ex, ey, 1.7 + hash(i * 199) * 2.8, 0, TAU);
    ctx.fill();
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

  if (o.platform) {
    // Plateforme temporaire : dalle élémentaire, dessus = surface solide.
    const top = y - h / 2;
    if (type.includes('bulle-rebond')) {
      // Bulle de rebond : sphère aplatie translucide sous les pieds,
      // dessus = surface solide moteur, éclate à l'expiration.
      const squash = 1 + Math.sin(t * 14) * 0.05;
      const gradB = ctx.createRadialGradient(x - w * 0.18, top + 4, 2, x, y, w * 0.55);
      gradB.addColorStop(0, 'rgba(255,255,255,0.75)');
      gradB.addColorStop(0.55, rgba(cols.color2, 0.35));
      gradB.addColorStop(1, rgba(cols.color, 0.55));
      ctx.fillStyle = gradB;
      ctx.strokeStyle = rgba(cols.color2, 0.95);
      ctx.lineWidth = 2.4;
      ctx.shadowColor = cols.glow;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.ellipse(x, y, (w / 2) * squash, (h / 2 + 8) / squash, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      line(ctx, x - w / 2 + 6, top + 2, x + w / 2 - 6, top + 2);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(x - w * 0.24, y - 4, 4.5, 0, TAU);
      ctx.fill();
    } else if (type.includes('disque-cristal')) {
      // Disque de cristal : dalle de glace facettée, dessus plat =
      // surface solide moteur, pointes sous la dalle, fissures
      // quand la durée s'épuise.
      const gradD = ctx.createLinearGradient(0, top, 0, top + h + 14);
      gradD.addColorStop(0, 'rgba(255,255,255,0.95)');
      gradD.addColorStop(0.35, rgba(cols.color2, 0.92));
      gradD.addColorStop(1, rgba(cols.color, 0.6));
      ctx.fillStyle = gradD;
      ctx.strokeStyle = rgba(cols.color2, 0.95);
      ctx.lineWidth = 2;
      ctx.shadowColor = cols.glow;
      ctx.shadowBlur = 12;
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
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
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
      const grad2 = ctx.createLinearGradient(0, top, 0, top + h + 16);
      grad2.addColorStop(0, rgba(cols.color2, 0.97));
      grad2.addColorStop(1, rgba(cols.color, 0.75));
      ctx.fillStyle = grad2;
      ctx.shadowColor = cols.glow;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(x - w / 2, top);
      ctx.lineTo(x + w / 2, top);
      ctx.lineTo(x + dir * w * 0.18, top + h + 18);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 2.4;
      line(ctx, x - w / 2 + 3, top + 1.5, x + w / 2 - 3, top + 1.5);
      ctx.strokeStyle = 'rgba(20,12,5,0.55)';
      ctx.lineWidth = 1.6;
      line(ctx, x - w * 0.28, top + 4, x, top + h + 8);
      line(ctx, x + w * 0.3, top + 4, x + dir * w * 0.14, top + h + 10);
    } else if (type.includes('rocher-marche') || type.includes('plaque-rupture')) {
      // Marche de rocher / plaque de rupture : bloc anguleux, dessus
      // plat lisible, facettes et fissures de fin de vie.
      const grad3 = ctx.createLinearGradient(0, top, 0, top + h);
      grad3.addColorStop(0, rgba(cols.color2, 0.96));
      grad3.addColorStop(0.4, rgba(cols.color, 0.92));
      grad3.addColorStop(1, rgba(cols.color, 0.55));
      ctx.fillStyle = grad3;
      ctx.shadowColor = cols.glow;
      ctx.shadowBlur = 10;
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
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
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
    const grad = ctx.createLinearGradient(0, top, 0, top + h);
    grad.addColorStop(0, rgba(cols.color2, 0.95));
    grad.addColorStop(0.25, rgba(cols.color, 0.9));
    grad.addColorStop(1, rgba(cols.color, 0.45));
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 12;
    rr(ctx, x - w / 2, top, w, h, 6);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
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
    const gradS = ctx.createLinearGradient(x - w / 2, baseY, x + w / 2, baseY);
    gradS.addColorStop(0, rgba(cols.color, 0.75));
    gradS.addColorStop(0.5, 'rgba(255,255,255,0.95)');
    gradS.addColorStop(1, rgba(cols.color, 0.8));
    ctx.fillStyle = gradS;
    ctx.strokeStyle = rgba(cols.color2, 0.95);
    ctx.lineWidth = 2;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 12;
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
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    line(ctx, x, y - h / 2 + 4, x, baseY - 4);
    ctx.strokeStyle = 'rgba(20,60,90,0.4)';
    line(ctx, x - w * 0.2, baseY - h * 0.45, x - w * 0.34, baseY - 2);
    line(ctx, x + w * 0.2, baseY - h * 0.45, x + w * 0.34, baseY - 2);
  } else if (type.includes('eclats-glace') || type.includes('fragments-grele')) {
    // Éclats / fragments de grêle : gerbe de pointes de glace au
    // sol ou en vol, hauteur selon la durée restante.
    const baseY = y + h / 2;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 8;
    const n = 6;
    for (let i = 0; i < n; i++) {
      const fx = x - w / 2 + ((i + 0.5) / n) * w;
      const fh = (14 + hash(i * 463) * 22) * Math.max(0.25, lifeK);
      const lean = (hash(i * 467) - 0.5) * 14;
      ctx.fillStyle = rgba(i % 2 ? cols.color2 : cols.color, 0.9);
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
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
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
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
    ctx.globalCompositeOperation = 'lighter';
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
    ctx.setLineDash([9, 8]);
    ctx.lineDashOffset = t * 55;
    ctx.beginPath();
    ctx.ellipse(x, y, triggerR, triggerR * 0.8, 0, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalCompositeOperation = 'lighter';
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
      ctx.strokeStyle = fk < 0.25 ? '#ef4444' : rgba(cols.color2, 0.95);
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(x, y, r + 8, -Math.PI / 2, -Math.PI / 2 + fk * TAU);
      ctx.stroke();
    }
  } else if (type.includes('lame-vent') || type.includes('impact-vide')) {
    // Lame détachée / impact sous vide : croissant de pression ou
    // anneau d'air comprimé au sol, sens du déplacement lisible.
    const dir = Math.sign(num(o.vx, 1)) || 1;
    ctx.globalCompositeOperation = 'lighter';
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
    ctx.setLineDash([9, 8]);
    ctx.lineDashOffset = t * 40;
    ctx.beginPath();
    ctx.ellipse(x, y, triggerR, triggerR * 0.78, 0, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, 2, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.85)');
    grad.addColorStop(0.45, rgba(cols.color2, 0.55));
    grad.addColorStop(1, rgba(cols.color, 0.75));
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 3; i++) {
      ctx.lineWidth = 2.6 - i * 0.5;
      ctx.beginPath();
      ctx.arc(x, y, r * (0.82 - i * 0.24), t * (4 + i) + i * 2.1,
        t * (4 + i) + i * 2.1 + 3.6);
      ctx.stroke();
    }
    if (o.fuse != null && o.spec?.fuse) {
      const fk = clamp(o.fuse / o.spec.fuse, 0, 1);
      ctx.strokeStyle = fk < 0.25 ? '#ef4444' : rgba(cols.color2, 0.95);
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(x, y, r + 7, -Math.PI / 2, -Math.PI / 2 + fk * TAU);
      ctx.stroke();
    }
  } else if (type.includes('contre-courant') || type.includes('splash')) {
    // Vague basse voyageuse / splash latéral : nappe d'eau au ras du
    // sol, crête écumante dans le sens du déplacement.
    const dir = Math.sign(num(o.vx, 1)) || 1;
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createLinearGradient(x, y - h / 2, x, y + h / 2);
    grad.addColorStop(0, rgba(cols.color2, 0.9));
    grad.addColorStop(1, rgba(cols.color, 0.55));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y + h / 2);
    ctx.quadraticCurveTo(x - w * 0.1, y - h * 0.9, x + dir * w * 0.42, y - h * 0.55);
    ctx.quadraticCurveTo(x + dir * w * 0.55, y - h * 0.1, x + w / 2, y + h / 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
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
    const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 2, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.5)');
    grad.addColorStop(0.6, rgba(cols.color2, 0.22));
    grad.addColorStop(1, rgba(cols.color, 0.4));
    ctx.fillStyle = grad;
    ctx.strokeStyle = rgba(cols.color2, 0.9);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(x - r * 0.35, y - r * 0.4, r * 0.16, 0, TAU);
    ctx.fill();
    // Bulle de pression : anneau d'aspiration + jauge avant éclatement.
    const triggerR = num(o.triggerRadius, 0);
    if (triggerR > r) {
      ctx.strokeStyle = rgba(cols.color, 0.30 + 0.12 * Math.sin(t * 7));
      ctx.lineWidth = 2;
      ctx.setLineDash([9, 8]);
      ctx.lineDashOffset = t * 50;
      ctx.beginPath();
      ctx.ellipse(x, y, triggerR, triggerR * 0.8, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (o.fuse != null && o.spec?.fuse) {
      const fk = clamp(o.fuse / o.spec.fuse, 0, 1);
      ctx.strokeStyle = fk < 0.25 ? '#ef4444' : rgba(cols.color2, 0.95);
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
    ctx.globalCompositeOperation = 'lighter';
    const pulseB = relayReady ? 1 + Math.sin(t * 10) * 0.18 : 0.72;
    const gradB2 = ctx.createRadialGradient(x, tipY, 1, x, tipY, 20 * pulseB);
    gradB2.addColorStop(0, 'rgba(255,255,255,0.98)');
    gradB2.addColorStop(0.4, rgba(cols.color2, relayReady ? 0.95 : 0.5));
    gradB2.addColorStop(1, rgba(cols.color, 0));
    ctx.fillStyle = gradB2;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = relayReady ? 18 : 6;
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
    ctx.globalCompositeOperation = 'lighter';
    for (const [width, style] of [[7, rgba(cols.color, 0.4 * lifeK)],
        [3.4, rgba(cols.color2, 0.95 * lifeK)],
        [1.6, `rgba(255,255,255,${0.95 * lifeK})`]]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.shadowColor = cols.glow;
      ctx.shadowBlur = 12;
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
      ctx.setLineDash([9, 8]);
      ctx.lineDashOffset = -t * 30;
      ctx.beginPath();
      ctx.ellipse(x, y, triggerR, triggerR * 0.62, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const pulse = 1 + Math.sin(t * 9 + x * 0.05) * 0.1;
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(x, y, 1, x, y, Math.max(w, h) * 0.85 * pulse);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.35, rgba(cols.color2, 0.9));
    grad.addColorStop(0.75, rgba(cols.color, 0.55));
    grad.addColorStop(1, rgba(cols.color, 0));
    ctx.fillStyle = grad;
    ctx.shadowColor = cols.glow;
    ctx.shadowBlur = 14;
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
      ctx.strokeStyle = fk < 0.25 ? '#ef4444' : rgba(cols.color2, 0.95);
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
    ctx.fillStyle = 'rgba(8,12,22,0.75)';
    rr(ctx, x - bw / 2, y - h / 2 - 13, bw, 5, 2.5);
    ctx.fill();
    ctx.fillStyle = cols.color2;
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
  const grad = ctx.createLinearGradient(x - w / 2, y, x + w / 2, y);
  grad.addColorStop(0, rgba(cols.color, 0));
  grad.addColorStop(0.18, rgba(cols.color, 0.42));
  grad.addColorStop(0.82, rgba(cols.color, 0.42));
  grad.addColorStop(1, rgba(cols.color, 0));
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(x, y + 3, w / 2, 9, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = rgba(cols.color2, 0.75);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(x, y + 3, w / 2, 9, 0, 0, TAU);
  ctx.stroke();
  ctx.globalCompositeOperation = 'lighter';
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
    } else if (type === 'boue') {
      // Bulles de boue qui crèvent lentement.
      const phase = (t * 0.5 + hash(i * 331)) % 1;
      ctx.fillStyle = rgba(cols.color2, 0.7 * (1 - phase));
      ctx.beginPath();
      ctx.arc(fx, y + 2 - phase * 7, 2.5 + phase * 3.5, 0, TAU);
      ctx.fill();
    } else {
      // Eau / générique : vaguelettes qui glissent.
      const off = Math.sin(t * 3.4 + i * 1.7) * 6;
      ctx.strokeStyle = rgba(cols.color2, 0.8);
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
  const phase = raw.phase || 'active';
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

function drawTrainingLabel(ctx, entry, ui) {
  const text = trainingEntryLabel(entry);
  if (!text) return;
  const style = trainingStyleFor(entry);
  ctx.save();
  ctx.font = `700 ${11 * ui}px system-ui, sans-serif`;
  const tw = ctx.measureText ? ctx.measureText(text).width : text.length * 6.5 * ui;
  const padX = 5 * ui, h = 16 * ui;
  const x = entry.x + entry.w / 2 - (tw + padX * 2) / 2;
  const y = entry.y - h - 3 * ui;
  ctx.fillStyle = 'rgba(4,8,16,0.82)';
  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = 1 * ui;
  rr(ctx, x, y, tw + padX * 2, h, 4 * ui);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(240,246,255,0.96)';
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
  ctx.fillStyle = 'rgba(4,8,16,0.80)';
  ctx.strokeStyle = 'rgba(148,184,230,0.55)';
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
    ctx.fillStyle = 'rgba(232,240,255,0.95)';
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
    ctx.strokeStyle = 'rgba(3,6,12,0.9)';
    ctx.lineWidth = 6 * ui;
    line(ctx, x, y, ex, ey);
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 3 * ui;
    line(ctx, x, y, ex, ey);
    ctx.fillStyle = '#e0f2fe';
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
  if (showLabels) for (const entry of sorted) drawTrainingLabel(ctx, entry, ui);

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
    ctx.fillStyle = 'rgba(4,8,16,0.78)';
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
    ctx.fillStyle = 'rgba(226,238,255,0.92)';
    ctx.fillText(detail, x, panelY + 30 * ui);
    ctx.restore();
  });
  if (opts.legend) drawTrainingLegend(ctx, opts.legend, ui);
  ctx.restore();
}
