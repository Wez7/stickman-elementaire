// audio.js — Moteur sonore WebAudio, sons 100 % synthétisés.
// Aucun import, aucun fichier externe. Ne plante jamais sans AudioContext
// (import Node sûr : toutes les méthodes deviennent des no-op silencieux).

const SOUND_NAMES = new Set([
  'jump', 'hit', 'heavy', 'shield', 'dodge', 'ko', 'select', 'confirm',
  'ult', 'projectile', 'explosion', 'freeze', 'zap', 'splash', 'rock', 'wind',
  'swing', 'swingHeavy', 'land', 'charge', 'combo',
]);

// Anti-spam : intervalle minimal (ms) entre deux lectures du même son.
const MIN_INTERVAL = {
  jump: 70, hit: 45, heavy: 90, shield: 90, dodge: 90, ko: 300,
  select: 40, confirm: 60, ult: 300, projectile: 60, explosion: 120,
  freeze: 120, zap: 70, splash: 90, rock: 90, wind: 120,
  swing: 60, swingHeavy: 90, land: 90, charge: 120, combo: 70,
};

// Progression d'accords de la musique : Am – F – C – G (fréquences en Hz).
const CHORDS = [
  { root: 110.0, notes: [220.0, 261.63, 329.63] }, // Am
  { root: 87.31, notes: [174.61, 220.0, 261.63] }, // F
  { root: 130.81, notes: [261.63, 329.63, 392.0] }, // C
  { root: 98.0, notes: [196.0, 246.94, 293.66] }, // G
];
// Motif d'arpège discret sur 32 croches (index dans l'accord, -1 = silence).
const ARP_PATTERN = [
  0, -1, 1, -1, 2, -1, 1, -1,
  0, -1, 1, -1, 2, -1, 1, 2,
  0, -1, 1, -1, 2, -1, 1, -1,
  2, -1, 1, -1, 0, -1, 1, -1,
];
const STEP_DURATION = 60 / 112 / 2; // croche à 112 BPM

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.noiseBuffer = null;
    this.volume = 0.8;
    this.muted = false;
    this.musicPlaying = false;
    this._musicTimer = null;
    this._musicStep = 0;
    this._nextStepTime = 0;
    this._lastPlayed = new Map();
  }

  // À appeler sur un geste utilisateur (clic, touche, bouton manette).
  // Renvoie true si le contexte audio est disponible.
  unlock() {
    try {
      if (!this.ctx) {
        const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Ctor) return false;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;
        // Compresseur léger : évite la saturation quand les sons s'empilent.
        if (typeof this.ctx.createDynamicsCompressor === 'function') {
          const comp = this.ctx.createDynamicsCompressor();
          comp.threshold.value = -18;
          comp.ratio.value = 6;
          this.master.connect(comp);
          comp.connect(this.ctx.destination);
        } else {
          this.master.connect(this.ctx.destination);
        }
        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.9;
        this.sfxGain.connect(this.master);
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.42;
        this.musicGain.connect(this.master);
      }
      if (this.ctx.state === 'suspended') {
        const p = this.ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
      return true;
    } catch {
      this.ctx = null;
      return false;
    }
  }

  setVolume(v) {
    const n = Number(v);
    this.volume = Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : this.volume;
    this._applyVolume();
    return this.volume;
  }

  toggleMute() {
    this.muted = !this.muted;
    this._applyVolume();
    return this.muted;
  }

  _applyVolume() {
    if (!this.ctx || !this.master) return;
    const target = this.muted ? 0 : this.volume;
    try {
      this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.02);
    } catch {
      this.master.gain.value = target;
    }
  }

  // Joue un son par nom. Nom inconnu ou pas de contexte : no-op silencieux.
  play(name) {
    if (!SOUND_NAMES.has(name)) return false;
    const now = Date.now();
    const last = this._lastPlayed.get(name) || 0;
    if (now - last < (MIN_INTERVAL[name] || 50)) return false;
    if (!this.ctx && !this.unlock()) return false;
    if (this.ctx.state === 'suspended') this.unlock();
    this._lastPlayed.set(name, now);
    try {
      this._dispatch(name, this.ctx.currentTime);
      return true;
    } catch {
      return false;
    }
  }

  startMusic() {
    if (this.musicPlaying) return true;
    if (!this.ctx && !this.unlock()) return false;
    if (this.ctx.state === 'suspended') this.unlock();
    this.musicPlaying = true;
    this._musicStep = 0;
    this._nextStepTime = this.ctx.currentTime + 0.08;
    const tick = () => this._scheduleMusic();
    tick();
    if (typeof setInterval === 'function') {
      this._musicTimer = setInterval(tick, 90);
    }
    return true;
  }

  stopMusic() {
    this.musicPlaying = false;
    if (this._musicTimer !== null && typeof clearInterval === 'function') {
      clearInterval(this._musicTimer);
    }
    this._musicTimer = null;
  }

  // --- Primitives de synthèse -------------------------------------------

  _noise() {
    if (!this.noiseBuffer) {
      const len = this.ctx.sampleRate; // 1 seconde de bruit blanc
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    return src;
  }

  // Oscillateur avec enveloppe. opts : type, freq, freqEnd, dur, vol,
  // attack, delay, dest.
  _tone(opts) {
    const t0 = (opts.at ?? this.ctx.currentTime) + (opts.delay || 0);
    const dur = opts.dur || 0.2;
    const osc = this.ctx.createOscillator();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(Math.max(20, opts.freq || 440), t0);
    if (opts.freqEnd) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), t0 + dur);
    }
    const gain = this.ctx.createGain();
    const vol = opts.vol ?? 0.25;
    const attack = Math.min(opts.attack ?? 0.005, dur / 2);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(opts.dest || this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  // Bruit filtré avec enveloppe. opts : filterType, freq, freqEnd, q, dur,
  // vol, attack, delay, dest.
  _noiseBurst(opts) {
    const t0 = (opts.at ?? this.ctx.currentTime) + (opts.delay || 0);
    const dur = opts.dur || 0.2;
    const src = this._noise();
    const filter = this.ctx.createBiquadFilter();
    filter.type = opts.filterType || 'bandpass';
    filter.frequency.setValueAtTime(opts.freq || 1000, t0);
    if (opts.freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, opts.freqEnd), t0 + dur);
    }
    filter.Q.value = opts.q ?? 0.9;
    const gain = this.ctx.createGain();
    const vol = opts.vol ?? 0.25;
    const attack = Math.min(opts.attack ?? 0.004, dur / 2);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(opts.dest || this.sfxGain);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.05);
  }

  // --- Catalogue de sons -------------------------------------------------

  _dispatch(name, t) {
    switch (name) {
      case 'jump':
        this._tone({ at: t, type: 'sine', freq: 320, freqEnd: 680, dur: 0.16, vol: 0.16 });
        break;
      case 'hit':
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 1100, freqEnd: 500, dur: 0.09, vol: 0.32 });
        this._tone({ at: t, type: 'triangle', freq: 200, freqEnd: 95, dur: 0.1, vol: 0.28 });
        break;
      case 'heavy':
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 1600, freqEnd: 220, dur: 0.3, vol: 0.5 });
        this._tone({ at: t, type: 'sine', freq: 140, freqEnd: 42, dur: 0.34, vol: 0.55 });
        break;
      case 'shield':
        this._tone({ at: t, type: 'triangle', freq: 880, dur: 0.18, vol: 0.16 });
        this._tone({ at: t, type: 'sine', freq: 1318, dur: 0.22, vol: 0.1 });
        this._noiseBurst({ at: t, filterType: 'highpass', freq: 4000, dur: 0.05, vol: 0.06 });
        break;
      case 'dodge':
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 500, freqEnd: 2200, q: 1.6, dur: 0.2, vol: 0.16, attack: 0.05 });
        break;
      case 'ko':
        this._tone({ at: t, type: 'sawtooth', freq: 950, freqEnd: 70, dur: 0.7, vol: 0.3 });
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 2400, freqEnd: 120, dur: 0.8, vol: 0.5 });
        this._tone({ at: t, delay: 0.05, type: 'sine', freq: 110, freqEnd: 34, dur: 0.8, vol: 0.55 });
        break;
      case 'select':
        this._tone({ at: t, type: 'sine', freq: 660, dur: 0.07, vol: 0.14 });
        break;
      case 'confirm':
        this._tone({ at: t, type: 'sine', freq: 659, dur: 0.1, vol: 0.16 });
        this._tone({ at: t, delay: 0.08, type: 'sine', freq: 988, dur: 0.16, vol: 0.16 });
        break;
      case 'ult':
        [392, 523, 659, 784, 1047].forEach((f, i) => {
          this._tone({ at: t, delay: i * 0.07, type: 'sawtooth', freq: f, dur: 0.28, vol: 0.13 });
        });
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 400, freqEnd: 3600, q: 1.2, dur: 0.55, vol: 0.2, attack: 0.25 });
        this._tone({ at: t, delay: 0.35, type: 'sine', freq: 90, freqEnd: 40, dur: 0.5, vol: 0.45 });
        break;
      case 'projectile':
        this._tone({ at: t, type: 'sawtooth', freq: 920, freqEnd: 280, dur: 0.22, vol: 0.1 });
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 1800, freqEnd: 700, dur: 0.2, vol: 0.1 });
        break;
      case 'explosion':
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 900, freqEnd: 55, dur: 0.75, vol: 0.65 });
        this._tone({ at: t, type: 'sine', freq: 85, freqEnd: 28, dur: 0.75, vol: 0.6 });
        break;
      case 'freeze':
        [2093, 2637, 3136].forEach((f, i) => {
          this._tone({ at: t, delay: i * 0.05, type: 'sine', freq: f, freqEnd: f * 0.82, dur: 0.32, vol: 0.11 });
        });
        this._noiseBurst({ at: t, filterType: 'highpass', freq: 6000, dur: 0.28, vol: 0.07, attack: 0.02 });
        break;
      case 'zap':
        for (let i = 0; i < 3; i++) {
          const f = 1400 + Math.random() * 1200;
          this._tone({ at: t, delay: i * 0.045, type: 'square', freq: f, freqEnd: f * 0.18, dur: 0.06, vol: 0.11 });
        }
        this._noiseBurst({ at: t, filterType: 'highpass', freq: 3000, dur: 0.16, vol: 0.12 });
        break;
      case 'splash':
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 1600, freqEnd: 380, dur: 0.38, vol: 0.3, attack: 0.03 });
        [420, 560, 380].forEach((f, i) => {
          this._tone({ at: t, delay: 0.04 + i * 0.07, type: 'sine', freq: f, freqEnd: f * 1.7, dur: 0.11, vol: 0.08 });
        });
        break;
      case 'rock':
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 700, freqEnd: 140, dur: 0.26, vol: 0.42 });
        this._tone({ at: t, type: 'triangle', freq: 105, freqEnd: 52, dur: 0.28, vol: 0.4 });
        this._noiseBurst({ at: t, delay: 0.06, filterType: 'bandpass', freq: 900, dur: 0.1, vol: 0.12 });
        break;
      case 'wind':
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 420, freqEnd: 1500, q: 1.8, dur: 0.5, vol: 0.2, attack: 0.14 });
        this._noiseBurst({ at: t, delay: 0.18, filterType: 'bandpass', freq: 1300, freqEnd: 520, q: 1.8, dur: 0.42, vol: 0.14, attack: 0.12 });
        break;
      case 'swing': {
        // Souffle d'attaque légère : balayage bandpass rapide, pitch
        // légèrement aléatoire pour éviter la répétition mécanique.
        const r = 0.9 + Math.random() * 0.25;
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 720 * r, freqEnd: 2600 * r, q: 2.2, dur: 0.13, vol: 0.14, attack: 0.035 });
        break;
      }
      case 'swingHeavy': {
        // Souffle ample et grave des coups puissants, avec assise basse.
        const r = 0.92 + Math.random() * 0.16;
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 360 * r, freqEnd: 1150 * r, q: 1.4, dur: 0.27, vol: 0.27, attack: 0.07 });
        this._tone({ at: t, type: 'sine', freq: 165 * r, freqEnd: 68, dur: 0.24, vol: 0.13 });
        break;
      }
      case 'land':
        // Atterrissage : impact sourd, bruit grave + chute de fondamentale.
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 520, freqEnd: 95, dur: 0.16, vol: 0.32 });
        this._tone({ at: t, type: 'sine', freq: 98, freqEnd: 45, dur: 0.19, vol: 0.34 });
        break;
      case 'charge':
        // Montée brève avant un spécial : harmonique qui grimpe, souffle qui s'ouvre.
        this._tone({ at: t, type: 'sawtooth', freq: 220, freqEnd: 880, dur: 0.28, vol: 0.065, attack: 0.1 });
        this._tone({ at: t, type: 'sine', freq: 440, freqEnd: 1320, dur: 0.28, vol: 0.05, attack: 0.1 });
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 600, freqEnd: 2900, q: 3, dur: 0.28, vol: 0.085, attack: 0.13 });
        break;
      case 'combo':
        // 3e coup du combo : impact accentué, plus dense et plus bas que 'hit'.
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 1500, freqEnd: 580, dur: 0.13, vol: 0.4 });
        this._tone({ at: t, type: 'triangle', freq: 265, freqEnd: 108, dur: 0.15, vol: 0.36 });
        this._tone({ at: t, type: 'sine', freq: 150, freqEnd: 52, dur: 0.24, vol: 0.42 });
        this._noiseBurst({ at: t, delay: 0.02, filterType: 'highpass', freq: 5200, dur: 0.07, vol: 0.1 });
        break;
      default:
        break;
    }
  }

  // --- Musique de fond ---------------------------------------------------
  // Boucle discrète : basse + nappe d'accord + arpège léger, planifiée
  // en avance (lookahead) pour rester régulière.

  _scheduleMusic() {
    if (!this.musicPlaying || !this.ctx) return;
    const horizon = this.ctx.currentTime + 0.28;
    while (this._nextStepTime < horizon) {
      this._scheduleStep(this._musicStep, this._nextStepTime);
      this._musicStep = (this._musicStep + 1) % 32;
      this._nextStepTime += STEP_DURATION;
    }
  }

  _scheduleStep(step, t) {
    const bar = Math.floor(step / 8); // 8 croches par mesure
    const chord = CHORDS[bar % CHORDS.length];
    const inBar = step % 8;
    const dest = this.musicGain;

    if (inBar === 0) {
      // Basse sur le temps 1, nappe d'accord tenue toute la mesure.
      this._tone({ at: t, type: 'triangle', freq: chord.root, dur: STEP_DURATION * 7, vol: 0.3, attack: 0.02, dest });
      chord.notes.forEach((f) => {
        this._tone({ at: t, type: 'triangle', freq: f, dur: STEP_DURATION * 8, vol: 0.055, attack: 0.35, dest });
      });
    }
    if (inBar === 4) {
      this._tone({ at: t, type: 'triangle', freq: chord.root * 1.5, dur: STEP_DURATION * 3, vol: 0.16, attack: 0.02, dest });
    }
    const arp = ARP_PATTERN[step];
    if (arp >= 0) {
      this._tone({
        at: t, type: 'sine', freq: chord.notes[arp] * 2,
        dur: STEP_DURATION * 1.8, vol: 0.075, attack: 0.01, dest,
      });
    }
    if (inBar % 2 === 1) {
      // Souffle rythmique très discret sur les contretemps.
      this._noiseBurst({ at: t, filterType: 'highpass', freq: 7000, dur: 0.035, vol: 0.018, dest });
    }
  }
}
