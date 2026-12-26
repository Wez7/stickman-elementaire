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

// Courbe d'un coup : anticipation marquée en arrière (startup), frappe
// nette avec léger dépassement (active), follow-through qui retombe
// lentement (recovery). Renvoie s dans [-0.5 .. 1.12].
function strikeCurve(anim) {
  const p = typeof anim === 'number' ? anim : anim.progress;
  const startFrac = typeof anim === 'number' ? 0.3 : (anim.startFrac ?? 0.3);
  const endFrac = typeof anim === 'number' ? 0.55 : (anim.endFrac ?? 0.55);
  // Startup : anticipation sur les 65 % initiaux, puis le membre part
  // (s -> 0,92) avant l'ouverture de la hitbox : à la première frame
  // active, le visuel est déjà à ~90 % de l'extension, la hitbox ne le
  // dépasse plus de plus de ~10 % (D6).
  if (p < startFrac) {
    const q = clamp(p / startFrac, 0, 1);
    if (q < 0.65) return -0.45 * easeInCubic(q / 0.65) - 0.05 * Math.sin((q / 0.65) * Math.PI);
    return lerp(-0.45, 0.92, easeOutCubic((q - 0.65) / 0.35));
  }
  if (p < endFrac) {
    const q = clamp((p - startFrac) / Math.max(0.01, endFrac - startFrac), 0, 1);
    return lerp(0.92, 1.08, easeOutCubic(q));
  }
  const q = clamp((p - endFrac) / Math.max(0.01, 1 - endFrac), 0, 1);
  return lerp(1.08, 0, easeOutBack(q) * 0.92 + q * 0.08);
}
// Intensité du swoosh : invisible en anticipation, plein en phase active,
// fondu pendant le follow-through.
function swooshAlpha(anim) {
  const startFrac = anim.startFrac ?? 0.3, endFrac = anim.endFrac ?? 0.55;
  if (anim.progress < startFrac * 0.65) return 0;
  if (anim.progress < endFrac) return clamp((anim.progress - startFrac * 0.65) / Math.max(0.01, startFrac * 0.35), 0, 1);
  return clamp(1 - (anim.progress - endFrac) / Math.max(0.01, (1 - endFrac) * 0.9), 0, 1) * 0.85;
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
    armF: [[3, -69], [12, -55], [19, -63]],
    armB: [[1, -69], [-7, -55], [2, -48]],
    legF: [[1, -46], [11, -24], [13, 0]],
    legB: [[-1, -46], [-9, -24], [-13, 0]],
    swoosh: null,
    orb: null,
    aura: 0,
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
      const s = charging ? -0.45 : strikeCurve(anim);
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
      if (kind.includes('up')) {
        pose.bob = -Math.max(0, s) * 7 + Math.min(0, s) * 4;
        pose.hip = [s * 2, -47];
        pose.chest = [2 + s * 3, -73 - Math.max(0, s) * 3];
        pose.head = [3 + s * 3, -86 - Math.max(0, s) * 3];
        pose.armF = [[3, -71], [11 + s * 6, -72 - s * 34], [12 + s * 7, -68 - s * 68]]; // main ~-141 à pleine extension, boîte -150
        pose.armB = [[1, -71], [-10 - s * 3, -57], [-5, -44]];
        pose.legF = airborne ? [[1, -47], [13, -31], [8, -13]] : [[1, -47], [12, -24], [15, 0]];
        pose.legB = airborne ? [[-1, -47], [-12, -33], [-16, -17]] : [[-1, -47], [-10, -24], [-14, 0]];
        pose.swoosh = mkSwoosh(9, -80, 40, -0.25, -2.05, 9);
      } else if (kind.includes('down')) {
        if (airborne) {
          pose.hip = [0, -53];
          pose.chest = [2, -77];
          pose.head = [4, -90];
          pose.squashY = 1 + Math.max(0, s) * 0.10;
          pose.legF = [[1, -53], [6 + s * 3, -29], [7 + s * 4, -2 + s * 16]];
          pose.legB = [[-1, -53], [-11, -39], [-15, -25]];
          pose.armF = [[3, -75], [16, -84], [24, -95]];
          pose.armB = [[1, -75], [-14, -82], [-22, -90]];
          pose.swoosh = mkSwoosh(5, -28, 36, 0.45, 1.85, 9);
        } else {
          pose.hip = [-3 + s * 4, -35 - Math.max(0, -s) * 3];
          pose.chest = [3 + s * 5, -57];
          pose.head = [7 + s * 5, -69];
          pose.legF = [[-2, -35], [13 + s * 24, -19], [15 + s * 52, -2]]; // pied ~71, boîte avant 66
          pose.legB = [[-4, -35], [-14, -19], [-17, 0]];
          pose.armF = [[4, -55], [15 + s * 4, -43], [22 + s * 5, -32]];
          pose.armB = [[2, -55], [-11 - s * 3, -45], [-18, -37]];
          pose.swoosh = mkSwoosh(7, -20, 44, 1.0, -0.1, 10);
        }
      } else if (kind.includes('forward') || kind.includes('strong') || kind.includes('kick')) {
        pose.hip = [-3 + s * 5, -46];
        pose.chest = [-2 + s * 4, -71];
        pose.head = [0 + s * 4, -84];
        pose.legF = [[-2, -46], [7 + s * 32, -43 - s * 6], [11 + s * 62, -40 - s * 9]]; // pied ~78, boîte avant 72
        pose.legB = [[-4, -46], [-9, -24], [-12, 0]];
        pose.armF = [[-1, -69], [-9 - s * 8, -55], [-16 - s * 10, -64]];
        pose.armB = [[-3, -69], [8 + s * 3, -56], [16 + s * 4, -49]];
        pose.swoosh = mkSwoosh(7, -46, 50, -0.95, 0.45, 11);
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
        const end = kind.includes('up') || (!kind.includes('down') && !kind.includes('forward'))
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
      if (anim.kind.includes('up')) {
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
      pose.lean = clamp(-localVx / 1500, -0.42, 0.42);
      pose.roll = clamp(Math.atan2(vy, Math.abs(vx) + 160) * 0.35, -0.4, 0.4) * (localVx < 0 ? 1 : -1) * clamp(speed / 700, 0, 1);
      pose.squashY = 1 + clamp(speed / 4200, 0, 0.16);
      pose.squashX = 1 - clamp(speed / 5600, 0, 0.12);
      pose.hip = [-2 - back * 3, -45];
      pose.chest = [-9 - back * 7, -69 + clamp(vy / 90, -5, 7)];
      pose.head = [-15 - back * 9, -80 + clamp(vy / 80, -6, 8)];
      pose.armF = [[-8, -67], [3, -84 + flail], [14, -91 + flail * 1.3]];
      pose.armB = [[-10, -67], [-24, -79 - flail], [-31, -63 - flail]];
      pose.legF = [[-1, -45], [10, -29 + flail * 0.5], [4, -11 + flail * 0.7]];
      pose.legB = [[-3, -45], [-15, -31 - flail * 0.5], [-21, -14 - flail * 0.7]];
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
      pose.hip = [shift * 0.5, -46];
      pose.chest = [3 + shift * 0.7, -71 + breathe * 0.9];
      pose.head = [5 + shift * 0.8 + headTilt, -84 + breathe * 0.9];
      pose.armF = [[4 + shift * 0.7, -69], [13, -54 + guard * 0.5], [20 + guard * 0.4, -61 + guard]];
      pose.armB = [[2 + shift * 0.7, -69], [-6, -54 - guard * 0.5], [3 - guard * 0.4, -46 - guard]];
      pose.legF = [[1 + shift * 0.4, -46], [11, -24], [14, 0]];
      pose.legB = [[-1 + shift * 0.4, -46], [-10, -24], [-14, 0]];
      applyLanding();
      break;
    }
  }
  return applyElementPosture(pose, f, time);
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
function solveIK(root, target, len1, len2, pole) {
  const dx = target[0] - root[0];
  const dy = target[1] - root[1];
  const rawD = Math.hypot(dx, dy) || 0.0001;
  // Clamp à 0,97 de la portée totale : le genou/coude garde toujours une
  // légère flexion, plus de pop d'articulation quand le membre se tend.
  const d = clamp(rawD, Math.abs(len1 - len2) + 0.01, (len1 + len2) * 0.97);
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
function ikLimb(limb, pole, forcedLen) {
  const len1 = forcedLen || clamp(distPt(limb[0], limb[1]), 10, 34);
  const len2 = forcedLen || clamp(distPt(limb[1], limb[2]), 10, 34);
  return solveIK(limb[0], limb[2], len1, len2, pole);
}

// Paramètres de démarche selon la vitesse réelle (px/s). L'amplitude A
// (demi-foulée) croît de ~14 px en marche lente à 35 px en dash, pendant
// que le duty factor D (fraction du cycle en appui, par pied) décroît de
// ~0,55 (double appui, marche) à ~0,36 (phase aérienne, course/dash).
// Longueur de pas = A/D (le corps avance aussi pendant la phase
// aérienne), cadence = v·D/A : les deux croissent avec la vitesse, la
// cadence sans exploser (1,9 pas/s à 60 px/s, ~5,5 à 350, ~6,4 en dash
// à 620), au lieu du pas quasi constant de 44-54 px d'avant.
function gaitParams(speed) {
  const v = Math.abs(num(speed, 0));
  const amplitude = clamp(12 + 0.039 * v, 13, 35);
  const duty = 0.34 + 0.24 * Math.exp(-v / 260);
  const lift = clamp(3.5 + 0.033 * v, 5, 24);
  const stepLength = amplitude / duty;
  return {
    amplitude, duty, lift, stepLength,
    cadence: v / stepLength,
    speedK: smooth01((v - 60) / 500),
  };
}

// Pied de démarche : appui (u<D) linéaire de +A à -A au sol, oscillation
// (u>=D) retour en avant pied levé. Si la phase avance à
// dφ/dt = π·D·vx_local/A, la vitesse du pied en appui vaut exactement
// -vx_local : pied fixe dans le monde, aucun glissement. L'oscillation
// est une cubique d'Hermite dont la dérivée aux extrémités vaut celle de
// l'appui (pied qui recule par rapport au corps au décollement et avant
// la pose, rétraction réelle) : pas de rupture de vitesse du pied aux
// transitions appui/oscillation. Dérivée bornée pour limiter le
// dépassement (~12 % de A) en dash. La levée a une dérivée nulle aux
// extrémités (bump lissé) pour la même raison.
function gaitFoot(phase, amplitude, lift, duty = 0.5) {
  const d = clamp(num(duty, 0.5), 0.25, 0.65);
  const u = ((phase / TAU) % 1 + 1) % 1;
  if (u < d) return [amplitude * (1 - 2 * u / d), 0, true];
  const w = (u - d) / (1 - d);
  const m = Math.min(2 * (1 - d) / d, 2.4);
  const s = -1 - m * w + (6 + 3 * m) * w * w - (4 + 2 * m) * w * w * w;
  const bump = Math.sin(Math.PI * w);
  const shaped = bump * bump * (3 - 2 * bump);
  return [amplitude * s, -lift * shaped, false];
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
  if (cache.gaitAmp === null || cache.runPhase === null) {
    cache.gaitAmp = gp.amplitude;
    cache.gaitDuty = gp.duty;
    cache.gaitLift = gp.lift;
  }
  const prevAmp = cache.gaitAmp;
  const prevDuty = cache.gaitDuty;
  if (dt > 0 && (loco || state === 'idle')) {
    const k = 1 - Math.exp(-dt / (state === 'run' ? 0.10 : 0.16));
    cache.gaitAmp += (gp.amplitude - cache.gaitAmp) * k;
    cache.gaitDuty += (gp.duty - cache.gaitDuty) * k;
    cache.gaitLift += (gp.lift - cache.gaitLift) * k;
  }
  const ampRate = dt > 0 ? (cache.gaitAmp - prevAmp) / dt : 0;
  const dutyRate = dt > 0 ? (cache.gaitDuty - prevDuty) / dt : 0;
  const amp = cache.gaitAmp;
  const duty = cache.gaitDuty;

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
    if (state === 'run') hipX = lerp(1, 5, speedK);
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
          const sStance = 1 - 2 * best / duty;
          corr += ampRate * sStance + (1 - sStance) * amp * dutyRate / duty;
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
    const footF = gaitFoot(phase, amp, cache.gaitLift, duty);
    const footB = gaitFoot(phase + Math.PI, amp, cache.gaitLift, duty);

    if (state === 'run') {
      cache.airK += (0 - cache.airK) * (dt > 0 ? 1 - Math.exp(-dt / 0.07) : 0);
      // Posture interpolée marche droite -> sprint penché selon la
      // vitesse, plus le sursaut d'accélération. Rebond vertical porté
      // par hanche/torse/tête uniquement : pose.bob (translation du
      // corps entier) est annulé, sinon le pied d'appui flotterait.
      const hipY = -(45.5 - 4.5 * speedK)
        + (f.element === 'terre' ? 2 : f.element === 'air' ? -1 : 0);
      const bobAmp = 0.8 + 3.2 * speedK;
      const bobY = -bobAmp * Math.abs(Math.sin(phase));
      pose.hip = [hipX, hipY + bobY];
      pose.chest = [lerp(4, 12, speedK), lerp(-70, -67, speedK) + bobY * 0.9];
      pose.head = [lerp(6, 17, speedK), lerp(-83, -80, speedK) + bobY * 0.85];
      pose.bob = 0;
      pose.squashX = 1; // sinon la déformation ferait glisser l'appui
      pose.squashY = 1 + (0.015 + 0.025 * speedK) * Math.sin(2 * phase - 0.6);
      pose.lean = clamp(0.025 + 0.235 * speedK + accelLean, -0.18, 0.42);
      // Longueur de jambe dimensionnée sur la hanche au plus haut du
      // rebond : sinon l'IK clampe en fin d'appui à haute vitesse et le
      // pied glisse (mesuré 0,68 px/frame en dash avant correction).
      const legLen = clamp(0.545 * Math.hypot(amp, Math.abs(hipY) + bobAmp), 22, 30.5);
      pose.legF = ikLimb([[hipX + 1, pose.hip[1]], [0, 0], [hipX + footF[0], footF[1]]], [1, 0.15], legLen);
      pose.legB = ikLimb([[hipX - 1, pose.hip[1]], [0, 0], [hipX + footB[0], footB[1]]], [1, 0.15], legLen);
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
      const legLen = clamp(0.535 * Math.hypot(amp, Math.abs(pose.hip[1]) - airBase), 22, 29.5);
      const gaitLegF = [pose.hip[0] + footF[0], footF[1] * (1 - 0.4 * k) - airBase];
      const gaitLegB = [pose.hip[0] + footB[0], footB[1] * (1 - 0.4 * k) - airBase];
      pose.legF = ikLimb([[pose.hip[0] + 1, pose.hip[1]], [0, 0],
        lerpPt(gaitLegF, pose.legF[2], k)], [1, 0.15], legLen);
      pose.legB = ikLimb([[pose.hip[0] - 1, pose.hip[1]], [0, 0],
        lerpPt(gaitLegB, pose.legB[2], k)], [1, 0.15], legLen);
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
    pose.legF = ikLimb(pose.legF, [1, 0.15]);
    pose.legB = ikLimb(pose.legB, [1, 0.15]);
  }

  // Respiration/micro-balancement continus entre états (après la
  // locomotion : elle s'ajoute à la posture de foulée sans la déplacer).
  cache.breathPhase += dt * (BREATH_RATE[f.element] || 2.2);
  const calm = state === 'hurt' || state === 'dead' || state === 'dodge' || state === 'ult';
  if (!calm) {
    const ampBr = (state === 'attack' || state === 'special' || state === 'run') ? 0.35 : 1;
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
function springHead(pose, cache, dt) {
  const target = pose.head;
  if (!cache.headPos || dt <= 0) {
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
  solveIK, gaitFoot, gaitParams, spinePoints, blendDurationFor, strikeCurve, parseAnim, computePose,
  gaitStateOf: (f) => {
    const c = renderCache.get(f);
    return c ? {
      phase: c.runPhase, amplitude: c.gaitAmp, duty: c.gaitDuty, lift: c.gaitLift,
      airK: c.airK, accelLean: c.accelLean, accelSmooth: c.accelSmooth,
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
      gaitAmp: null, gaitDuty: null, gaitLift: null, airK: 0, idleTime: 0,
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
function blendDurationFor(from, to, fromPhase, toPhase) {
  const atk = (s) => s === 'attack' || s === 'special' || s === 'ult' || s === 'grab';
  if (to === 'hurt') return 0.05;
  if (atk(to) && toPhase === 'startup') return 0.03;
  if (atk(to) && toPhase === 'active' && fromPhase === 'startup') return 0;
  if (atk(to) && toPhase === 'recovery') return 0.10;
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
    const leg = pose.legB[2][1] >= pose.legF[2][1] - 0.5 ? 'legB' : 'legF';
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
  pose[anchor.leg] = ikLimb([root, [0, 0], desired], [1, 0.15], 26.5);
  cache.lastFootWorld = poseWorldOf(pose, x, y, facing, pose[anchor.leg][2]);
  return pose;
}

// Posture signature par élément : lisible même en miroir et sans la couleur.
function applyElementPosture(pose, f, time) {
  switch (f.element) {
    case 'feu': // penché en avant, agressif
      pose.lean += 0.035; pose.chest[0] += 2; pose.head[0] += 2;
      break;
    case 'eau': // souple, ondulation lente
      pose.bob += Math.sin(time * 2.6 + seedPhase(f)) * 1.1;
      pose.lean -= 0.012;
      break;
    case 'terre': // massif, bas sur les appuis
      pose.squashX *= 1.055; pose.hip[1] += 2.5; pose.chest[1] += 1.5;
      break;
    case 'air': // léger, presque en lévitation
      pose.squashX *= 0.95; pose.bob -= 1.6; pose.lean += 0.018;
      break;
    case 'foudre': // tendu, prêt à partir
      pose.lean += 0.022; pose.head[0] += 1.5;
      break;
    case 'glace': // droit, haut, impassible
      pose.lean -= 0.02; pose.head[1] -= 1.5; pose.chest[1] -= 1;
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
    cache.gaitAmp = null; cache.airK = 0; cache.idleTime = 0;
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
    cache.gaitAmp = null; cache.airK = 0; cache.idleTime = 0;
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
    const dur = blendDurationFor(cache.state, state, cache.phase, animNow.phase);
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
    const locoStates = ['idle', 'run', 'jump', 'fall'];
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
        fromPose = { ...fromPose, [cache.blendAnchorLeg]: shifted };
      }
    }
    const kEased = locoBlend ? smoother01(k) : easeOutCubic(k);
    // Le pied non ancré rejoint la pose cible plus vite : il doit être
    // sur sa trajectoire de foulée avant de se poser, sinon son point
    // de pose glisse pendant la fin du blend (mesuré 3,2 px/frame en
    // dash). Le pied ancré suit le blend normal.
    let legK = null;
    if (locoBlend) {
      const fastK = smoother01(Math.min(1, k * 1.35));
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
  springHead(pose, cache, dt);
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
// Mode entraînement
// ---------------------------------------------------------------------------

function trainingBox(raw, fighter) {
  if (!raw || typeof raw !== 'object') return null;
  const radius = num(raw.r, num(raw.radius, NaN));
  if (Number.isFinite(radius) && radius > 0) {
    const cx = num(raw.cx, num(raw.centerX, num(raw.x, num(fighter.x, 0))));
    const cy = num(raw.cy, num(raw.centerY, num(raw.y, num(fighter.y, 0) - 48)));
    return { x: cx - radius, y: cy - radius, w: radius * 2, h: radius * 2, circle: true };
  }
  const w = num(raw.w, num(raw.width, NaN));
  const h = num(raw.h, num(raw.height, NaN));
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  // x/y désignent le coin supérieur gauche. cx/cy permettent au moteur de
  // fournir une boîte centrée sans conversion préalable.
  const x = Number.isFinite(raw.cx) ? raw.cx - w / 2 : num(raw.x, num(fighter.x, 0) - w / 2);
  const y = Number.isFinite(raw.cy) ? raw.cy - h / 2 : num(raw.y, num(fighter.y, 0) - h);
  return { x, y, w, h, circle: false };
}

function explicitHitboxes(f) {
  const candidates = [];
  const add = (value) => {
    if (Array.isArray(value)) candidates.push(...value);
    else if (value) candidates.push(value);
  };
  add(f.hitboxes);
  add(f.hitbox);
  add(f.attackBox);
  if (f.attack && typeof f.attack === 'object') {
    add(f.attack.hitboxes);
    add(f.attack.hitbox);
    add(f.attack.box);
  }
  return candidates.map((box) => trainingBox(box, f)).filter(Boolean);
}

function fallbackHitbox(f) {
  const state = f.state || '';
  const phase = typeof f.attackPhase === 'string' ? f.attackPhase.toLowerCase() : '';
  const active = phase === 'active' ||
    ((state === 'attack' || state === 'grab' || state === 'throw') &&
      num(f.attackProgress, 0.4) >= 0.3 && num(f.attackProgress, 0.4) <= 0.62);
  if (!active) return null;
  const facing = f.facing < 0 ? -1 : 1;
  const kind = String((f.attackAnim && (f.attackAnim.kind || f.attackAnim.type)) ||
    f.attackAnim || '').toLowerCase();
  const x = num(f.x, 0);
  const y = num(f.y, 0);
  if (state === 'grab') {
    return { x: facing > 0 ? x + 4 : x - 60, y: y - 88, w: 56, h: 56, circle: false };
  }
  if (kind.includes('up')) return { x: x - 30, y: y - 150, w: 60, h: 66, circle: false };
  if (kind.includes('down')) return { x: facing > 0 ? x + 6 : x - 66, y: y - 34, w: 60, h: 34, circle: false };
  return {
    x: facing > 0 ? x + 8 : x - 72,
    y: y - 84,
    w: 64,
    h: 48,
    circle: false,
  };
}

function drawTrainingBox(ctx, box, stroke, fill, dashed = false) {
  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.fillStyle = fill;
  ctx.lineWidth = 2;
  if (dashed) ctx.setLineDash([7, 5]);
  ctx.beginPath();
  if (box.circle) {
    ctx.ellipse(box.x + box.w / 2, box.y + box.h / 2, box.w / 2, box.h / 2, 0, 0, TAU);
  } else {
    ctx.rect(box.x, box.y, box.w, box.h);
  }
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);
  // Croix de centre.
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  ctx.lineWidth = 1.4;
  line(ctx, cx - 5, cy, cx + 5, cy);
  line(ctx, cx, cy - 5, cx, cy + 5);
  ctx.restore();
}

function drawVelocityVector(ctx, f, accent) {
  const vx = num(f.vx, 0);
  const vy = num(f.vy, 0);
  const speed = Math.hypot(vx, vy);
  const x = num(f.x, 0);
  const y = num(f.y, 0) - 48;
  ctx.save();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(x, y, 3.2, 0, TAU);
  ctx.fill();
  if (speed >= 8) {
    // Projection sur 0,12 s, plafonnée pour rester lisible à haute vitesse.
    const scale = Math.min(0.12, 190 / speed);
    const ex = x + vx * scale;
    const ey = y + vy * scale;
    const ux = vx / speed;
    const uy = vy / speed;
    ctx.strokeStyle = 'rgba(3,6,12,0.9)';
    ctx.lineWidth = 6;
    line(ctx, x, y, ex, ey);
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 3;
    line(ctx, x, y, ex, ey);
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.moveTo(ex + ux * 7, ey + uy * 7);
    ctx.lineTo(ex - ux * 9 - uy * 6, ey - uy * 9 + ux * 6);
    ctx.lineTo(ex - ux * 9 + uy * 6, ey - uy * 9 - ux * 6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  return speed;
}

// Overlay d'entraînement, à dessiner après les combattants. options est
// facultatif : par défaut hitboxes/hurtboxes, vecteurs et libellés sont
// visibles. Clés acceptées : showHitboxes, showVelocity (ou showVectors),
// showLabels (ou showText). Les hitboxes explicites du moteur ont priorité
// (f.hitbox, f.hitboxes, f.attackBox, f.attack.hitbox) ; à défaut, une boîte
// approximative n'est montrée que pendant la phase active d'une attaque.
export function drawTrainingOverlay(ctx, fighters, options) {
  if (!ctx || !fighters) return;
  const opts = options && typeof options === 'object' ? options : {};
  const showHitboxes = opts.showHitboxes !== false;
  const showVelocity = opts.showVelocity !== false && opts.showVectors !== false;
  const showLabels = opts.showLabels !== false && opts.showText !== false;
  const list = Array.isArray(fighters) ? fighters : [fighters];
  // Boîtes projectiles/effets fournies par le moteur (options.boxes).
  if (showHitboxes && Array.isArray(opts.boxes)) {
    for (const raw of opts.boxes) {
      const box = trainingBox(raw, { x: 0, y: 0 });
      if (box) drawTrainingBox(ctx, { ...box, circle: !!raw.circle },
        'rgba(251,191,36,0.95)', 'rgba(251,191,36,0.12)');
    }
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  list.forEach((f, index) => {
    if (!f || typeof f !== 'object') return;
    const x = num(f.x, 0);
    const y = num(f.y, 0);
    const isP2 = f.label ? String(f.label).includes('2') : (f.playerIndex ?? index) === 1;
    const accent = PLAYER_ACCENTS[isP2 ? 1 : 0];
    const label = f.label || (isP2 ? 'J2' : 'J1');
    const cols = colorsOf(f);

    if (showHitboxes) {
      // Hurtbox : dimensions moteur si fournies, sinon gabarit du stickman.
      const hurtW = Math.max(8, num(f.hurtW, 34)); // hurtbox moteur réelle
      const hurtH = Math.max(8, num(f.hurtH, 92));
      const hurt = trainingBox(
        f.hurtbox || { x: x - hurtW / 2, y: y - hurtH, w: hurtW, h: hurtH }, f);
      if (hurt) {
        drawTrainingBox(ctx, hurt, 'rgba(52,211,153,0.95)', 'rgba(52,211,153,0.10)');
      }
      const boxes = explicitHitboxes(f);
      const shown = boxes.length ? boxes : [fallbackHitbox(f)].filter(Boolean);
      shown.forEach((box) => {
        drawTrainingBox(ctx, box, 'rgba(248,113,113,0.98)', 'rgba(248,113,113,0.16)', !boxes.length);
      });
    }

    const speed = showVelocity ? drawVelocityVector(ctx, f, accent) : Math.hypot(num(f.vx, 0), num(f.vy, 0));

    if (showLabels) {
      const percent = Math.round(num(f.percent, 0));
      const state = String(f.state || 'idle');
      const element = String(f.element || '').toUpperCase();
      const phase = typeof f.attackPhase === 'string' && f.attackPhase
        ? ` · ${f.attackPhase}` : '';
      const title = `${label}${element ? ` ${element}` : ''} · ${percent}%`;
      const detail = `${state}${phase} · v ${Math.round(speed)} px/s` +
        (num(f.hitstun, 0) > 0 ? ` · hitstun ${num(f.hitstun, 0).toFixed(2)}s` : '');
      const panelW = Math.max(132, title.length * 8.2, detail.length * 6.7);
      const panelX = x - panelW / 2;
      const panelY = y - 178;
      ctx.save();
      ctx.fillStyle = 'rgba(4,8,16,0.78)';
      ctx.strokeStyle = rgba(cols.color, 0.72);
      ctx.lineWidth = 1.4;
      rr(ctx, panelX, panelY, panelW, 42, 7);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 13px system-ui, sans-serif';
      ctx.fillStyle = accent;
      ctx.fillText(title, x, panelY + 13);
      ctx.font = '600 10.5px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(226,238,255,0.92)';
      ctx.fillText(detail, x, panelY + 30);
      ctx.restore();
    }
  });
  ctx.restore();
}
