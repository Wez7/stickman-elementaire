// audio.js — Moteur sonore WebAudio, sons 100 % synthétisés, aucun asset.
// Ne plante jamais sans AudioContext (import Node sûr : no-op silencieux).
//
// API publique (hooks moteur) :
//   sound.unlock()                       — à appeler sur geste utilisateur.
//   sound.play(name)                     — appels historiques, inchangés.
//   sound.play(name, { pan, gain })      — pan -1 (gauche) .. 1 (droite),
//                                          gain multiplicateur 0..1.5.
//                                          Raccourci : play(name, panNombre).
//   sound.play('special-<élément>', { pan })  — signature spéciale élémentaire.
//   sound.play('ult-<élément>', { pan })      — signature ultime élémentaire.
//   sound.play('ult', { element, pan })       — équivalent de 'ult-<élément>'.
//   sound.playElement(element, 'special'|'ult', { pan, gain })
//   sound.startMusic() / sound.stopMusic()    — fondus doux, sans clic.
//   sound.setMusicIntensity(x)           — x continu 0..1 (défaut 0.35).
//        Le moteur le calculera depuis % d'éjection et vies restantes.
//        Pilote en fondu (tau ~0,35 s) les couches rythmique et tension
//        ainsi que le filtre passe-bas du bus musique : aucun clic,
//        aucune note coupée, les couches tournent en permanence à gain 0.
//   sound.getMusicIntensity()
//   sound.setMasterVolume(v) / sound.getMasterVolume()  — 0..1, persisté.
//   sound.setMuted(bool) / sound.toggleMute() / sound.isMuted() — persisté.
//   sound.setVolume(v)                   — alias historique de setMasterVolume.
//
// Éléments : feu, eau, terre, air, foudre, glace.
// Persistance : localStorage 'stickman-elementaire.audio.v1' {volume, muted}.

export const AUDIO_ELEMENTS = ['feu', 'eau', 'terre', 'air', 'foudre', 'glace'];

// Signatures élémentaires : nom de son + caractère, pour les hooks et les tests.
export const ELEMENT_SIGNATURES = {
  feu:    { special: 'special-feu',    ult: 'ult-feu',    description: 'rugissement grave + crépitements aigus, grondement saw' },
  eau:    { special: 'special-eau',    ult: 'ult-eau',    description: 'gouttes sine descendantes + bulles montantes, ressac filtré' },
  terre:  { special: 'special-terre',  ult: 'ult-terre',  description: 'choc sub 70→35 Hz, gravier grave, cognements de pierre' },
  air:    { special: 'special-air',    ult: 'ult-air',    description: 'souffles bandpass balayés en stéréo, sifflement glissé' },
  foudre: { special: 'special-foudre', ult: 'ult-foudre', description: 'claquements square très aigus, tonnerre grave retardé' },
  glace:  { special: 'special-glace',  ult: 'ult-glace',  description: 'pings cristallins inharmoniques, éclats de verre aigus' },
};

// Vague 6 — couches d'impact par élément : matière reconnaissable à
// l'oreille dès le coup léger, intensité continue 0..1 (dégâts) qui
// pilote volume, durée et présence de la couche sub/grave. Métriques
// exportées, distinctes deux à deux (tests/smoke.mjs).
export const IMPACT_LAYERS = Object.freeze({
  feu:    Object.freeze({ filterType: 'bandpass', noiseFrom: 950,  noiseTo: 300,  subFrom: 112, subTo: 54,  subType: 'sawtooth', crackleFreq: 5200, toneFreq: 0 }),
  eau:    Object.freeze({ filterType: 'lowpass',  noiseFrom: 1450, noiseTo: 380,  subFrom: 150, subTo: 70,  subType: 'sine',     crackleFreq: 0,    toneFreq: 540 }),
  terre:  Object.freeze({ filterType: 'lowpass',  noiseFrom: 540,  noiseTo: 120,  subFrom: 80,  subTo: 37,  subType: 'sine',     crackleFreq: 0,    toneFreq: 165 }),
  air:    Object.freeze({ filterType: 'bandpass', noiseFrom: 620,  noiseTo: 2150, subFrom: 0,   subTo: 0,   subType: 'sine',     crackleFreq: 0,    toneFreq: 1120 }),
  foudre: Object.freeze({ filterType: 'highpass', noiseFrom: 3800, noiseTo: 2400, subFrom: 95,  subTo: 40,  subType: 'sine',     crackleFreq: 4600, toneFreq: 2250 }),
  glace:  Object.freeze({ filterType: 'highpass', noiseFrom: 6400, noiseTo: 4800, subFrom: 130, subTo: 62,  subType: 'triangle', crackleFreq: 7200, toneFreq: 2680 }),
});
export const IMPACT_ANTISPAM_MS = 45;      // par élément
export const IMPACT_HEAVY_ANTISPAM_MS = 95; // couche lourde (intensité >= 0,55)

const SOUND_NAMES = new Set([
  'jump', 'hit', 'heavy', 'shield', 'dodge', 'ko', 'select', 'confirm',
  'ult', 'projectile', 'explosion', 'freeze', 'zap', 'splash', 'rock', 'wind',
  'swing', 'swingHeavy', 'land', 'charge', 'combo', 'special',
  ...AUDIO_ELEMENTS.map((e) => `special-${e}`),
  ...AUDIO_ELEMENTS.map((e) => `ult-${e}`),
]);

// Anti-spam : intervalle minimal (ms) entre deux lectures du même son.
const MIN_INTERVAL = {
  jump: 70, hit: 45, heavy: 90, shield: 90, dodge: 90, ko: 300,
  select: 40, confirm: 60, ult: 300, projectile: 60, explosion: 120,
  freeze: 120, zap: 70, splash: 90, rock: 90, wind: 120,
  swing: 60, swingHeavy: 90, land: 90, charge: 120, combo: 70, special: 90,
};
for (const e of AUDIO_ELEMENTS) {
  MIN_INTERVAL[`special-${e}`] = 90;
  MIN_INTERVAL[`ult-${e}`] = 300;
}

const STORAGE_KEY = 'stickman-elementaire.audio.v1';
const MUSIC_LEVEL = 0.42;      // gain du bus musique (valeur historique)
const DEFAULT_INTENSITY = 0.35;
const LAYER_TAU = 0.35;        // constante de temps des fondus de couches (s)
const FILTER_TAU = 0.4;        // constante de temps du filtre musique (s)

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

function clamp(v, lo, hi, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}
function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1, 0);
  return t * t * (3 - 2 * t);
}

// Gains des trois couches musicales pour une intensité 0..1.
// Base toujours présente (légèrement duckée quand la tension monte, pour
// garder de la marge), rythmique dès ~0,12, tension dès ~0,5.
export function musicLayerGains(intensity) {
  const i = clamp(intensity, 0, 1, DEFAULT_INTENSITY);
  const rhythm = smoothstep(0.12, 0.55, i);
  const tension = smoothstep(0.5, 0.95, i);
  return { base: 1 - 0.15 * tension, rhythm, tension };
}

// Coupure du passe-bas du bus musique : feutré au calme, ouvert sous tension.
export function musicFilterCutoff(intensity) {
  const i = clamp(intensity, 0, 1, DEFAULT_INTENSITY);
  return 1600 + Math.pow(i, 1.5) * 6400; // 1 600 Hz .. 8 000 Hz
}

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.musicFilter = null;
    this.baseGain = null;    // couche base : basse + nappe + arpège
    this.rhythmGain = null;  // couche rythmique : kick / snare / hats
    this.tensionGain = null; // couche tension : triton, sub-pulses, arpège aigu
    this.noiseBuffer = null;
    this.volume = 0.8;
    this.muted = false;
    this.musicIntensity = DEFAULT_INTENSITY;
    this.musicPlaying = false;
    this._musicTimer = null;
    this._musicStep = 0;
    this._nextStepTime = 0;
    this._lastPlayed = new Map();
    this._loadPersisted();
  }

  // --- Persistance volume / mute -----------------------------------------

  _storage() {
    try {
      return globalThis.localStorage || null;
    } catch {
      return null;
    }
  }

  _loadPersisted() {
    try {
      const raw = this._storage()?.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      this.volume = clamp(data?.volume, 0, 1, this.volume);
      this.muted = data?.muted === true;
    } catch {
      // Stockage illisible : valeurs par défaut, jamais de plantage.
    }
  }

  _persist() {
    try {
      this._storage()?.setItem(
        STORAGE_KEY,
        JSON.stringify({ volume: this.volume, muted: this.muted }),
      );
    } catch {
      // Quota / mode privé : le réglage reste valable pour la session.
    }
  }

  // --- Graphe audio --------------------------------------------------------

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

        // Bus musique : couches -> musicGain -> passe-bas -> master.
        // musicGain démarre à ~0, startMusic() le monte en fondu.
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.0001;
        if (typeof this.ctx.createBiquadFilter === 'function') {
          this.musicFilter = this.ctx.createBiquadFilter();
          this.musicFilter.type = 'lowpass';
          this.musicFilter.frequency.value = musicFilterCutoff(this.musicIntensity);
          this.musicFilter.Q.value = 0.5;
          this.musicGain.connect(this.musicFilter);
          this.musicFilter.connect(this.master);
        } else {
          this.musicGain.connect(this.master);
        }
        const gains = musicLayerGains(this.musicIntensity);
        this.baseGain = this._layerNode(gains.base);
        this.rhythmGain = this._layerNode(gains.rhythm);
        this.tensionGain = this._layerNode(gains.tension);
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

  _layerNode(value) {
    const node = this.ctx.createGain();
    node.gain.value = value;
    node.connect(this.musicGain);
    return node;
  }

  // --- Volume maître / mute ------------------------------------------------

  setMasterVolume(v) {
    this.volume = clamp(v, 0, 1, this.volume);
    this._applyVolume();
    this._persist();
    return this.volume;
  }

  // Alias historique.
  setVolume(v) {
    return this.setMasterVolume(v);
  }

  getMasterVolume() {
    return this.volume;
  }

  setMuted(muted) {
    this.muted = muted === true;
    this._applyVolume();
    this._persist();
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  isMuted() {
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

  // --- Intensité musicale ----------------------------------------------------

  // x continu 0..1. Transitions par setTargetAtTime : aucun clic, les
  // couches déjà planifiées fondent vers leur nouveau gain.
  setMusicIntensity(x) {
    this.musicIntensity = clamp(x, 0, 1, this.musicIntensity);
    if (this.ctx && this.baseGain) {
      const t = this.ctx.currentTime;
      const gains = musicLayerGains(this.musicIntensity);
      try {
        this.baseGain.gain.setTargetAtTime(gains.base, t, LAYER_TAU);
        this.rhythmGain.gain.setTargetAtTime(gains.rhythm, t, LAYER_TAU);
        this.tensionGain.gain.setTargetAtTime(gains.tension, t, LAYER_TAU);
        if (this.musicFilter) {
          this.musicFilter.frequency.setTargetAtTime(
            musicFilterCutoff(this.musicIntensity), t, FILTER_TAU,
          );
        }
      } catch {
        // Paramètre non automatisable : l'intensité reste mémorisée.
      }
    }
    return this.musicIntensity;
  }

  getMusicIntensity() {
    return this.musicIntensity;
  }

  // --- Lecture des effets ----------------------------------------------------

  // Joue un son par nom. opts optionnel : { pan: -1..1, gain: 0..1.5,
  // element: 'feu'|... } ou un nombre = pan. Nom inconnu ou pas de
  // contexte : no-op silencieux, renvoie false.
  play(name, opts) {
    const o = typeof opts === 'number' ? { pan: opts } : (opts || {});
    // Vague 6 : impact stratifié par élément/intensité, panoramique
    // conservé (même bus). Sans élément, 'hit'/'heavy' historiques
    // inchangés.
    if ((name === 'hit' || name === 'heavy' || name === 'combo')
        && AUDIO_ELEMENTS.includes(o.element)) {
      const intensity = o.intensity ?? (name === 'heavy' ? 0.85 : name === 'combo' ? 0.6 : 0.35);
      return this.playImpact(o.element, intensity, o);
    }
    // 'ult' / 'special' + element -> signature élémentaire dédiée.
    if ((name === 'ult' || name === 'special') && AUDIO_ELEMENTS.includes(o.element)) {
      name = `${name}-${o.element}`;
    }
    if (!SOUND_NAMES.has(name)) return false;
    const now = Date.now();
    const last = this._lastPlayed.get(name) || 0;
    if (now - last < (MIN_INTERVAL[name] || 50)) return false;
    if (!this.ctx && !this.unlock()) return false;
    if (this.ctx.state === 'suspended') this.unlock();
    this._lastPlayed.set(name, now);
    try {
      const bus = this._makeBus(o);
      this._dispatch(name, this.ctx.currentTime, bus);
      return true;
    } catch {
      return false;
    }
  }

  // Impact stratifié (vague 6) : socle commun (bruit + corps) +
  // matière de l'élément + couche sub proportionnelle à l'intensité.
  // Anti-spam par élément (45 ms) et couche lourde séparée (95 ms) :
  // un multi-hit rapide ne sature ni ne masque le gros coup.
  // Panoramique : opts.pan routé par _makeBus comme tous les sons,
  // les crépitements gardent leur largeur relative autour du pan.
  playImpact(element, intensity = 0.4, opts = {}) {
    if (!AUDIO_ELEMENTS.includes(element)) return false;
    const k = clamp(intensity, 0, 1, 0.4);
    const now = Date.now();
    const key = `impact-${element}`;
    if (now - (this._lastPlayed.get(key) || 0) < IMPACT_ANTISPAM_MS) return false;
    const heavy = k >= 0.55;
    if (heavy && now - (this._lastPlayed.get('impact-heavy') || 0) < IMPACT_HEAVY_ANTISPAM_MS) {
      // Couche lourde en cooldown : le coup léger passe quand même.
      return this.playImpact(element, 0.5, opts);
    }
    if (!this.ctx && !this.unlock()) return false;
    if (this.ctx.state === 'suspended') this.unlock();
    this._lastPlayed.set(key, now);
    if (heavy) this._lastPlayed.set('impact-heavy', now);
    try {
      const bus = this._makeBus(opts || {});
      const dest = bus.dest;
      const t = this.ctx.currentTime;
      const L = IMPACT_LAYERS[element];
      const vol = 0.55 + 0.6 * k;          // 0,55 .. 1,15
      const durK = 0.75 + 0.65 * k;        // durées proportionnelles
      // Socle : transitoire commun, présent dès le jab.
      this._noiseBurst({
        at: t, filterType: L.filterType, freq: L.noiseFrom, freqEnd: L.noiseTo,
        q: element === 'air' ? 2.1 : 0.9,
        dur: 0.1 * durK + 0.04, vol: 0.3 * vol, dest,
      });
      // Corps tonal de l'élément (bloop eau, cognement terre, zap
      // foudre, ping glace, sifflement air).
      if (L.toneFreq) {
        const drop = element === 'air' ? 1.55 : element === 'glace' ? 0.84 : 0.42;
        this._tone({
          at: t, type: element === 'foudre' ? 'square' : 'sine',
          freq: L.toneFreq * (0.92 + Math.random() * 0.16),
          freqEnd: L.toneFreq * drop,
          dur: (element === 'glace' ? 0.3 : 0.13) * durK,
          vol: (element === 'air' ? 0.05 : 0.16) * vol, dest,
        });
        if (element === 'glace') {
          this._tone({
            at: t, delay: 0.035, type: 'sine', freq: L.toneFreq * 1.33,
            freqEnd: L.toneFreq * 1.12, dur: 0.26 * durK, vol: 0.1 * vol,
            dest: this._panDest(bus, 0.25),
          });
        }
      }
      // Crépitements (braises feu, étincelles foudre, éclats glace).
      if (L.crackleFreq) {
        this._crackle(t, bus, {
          count: Math.round(3 + k * 7), span: 0.1 + 0.22 * k,
          vol: 0.07 * vol, freq: L.crackleFreq, width: 0.3,
        });
      }
      // Couche sub/grave : n'apparaît qu'avec l'intensité, jamais sur
      // un jab (le combo respire), pleine sur les gros coups.
      if (L.subFrom && k > 0.3) {
        this._tone({
          at: t, type: L.subType, freq: L.subFrom, freqEnd: L.subTo,
          dur: 0.16 + 0.24 * k, vol: 0.5 * (k - 0.3) / 0.7 * vol, dest,
        });
      }
      // Tonnerre retardé foudre sur gros coup uniquement.
      if (element === 'foudre' && heavy) {
        this._noiseBurst({
          at: t, delay: 0.09, filterType: 'lowpass', freq: 720, freqEnd: 70,
          dur: 0.42, vol: 0.34 * vol, attack: 0.05, dest,
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  // Signature élémentaire : kind 'special' (défaut) ou 'ult'.
  playElement(element, kind, opts) {
    if (!AUDIO_ELEMENTS.includes(element)) return false;
    const k = kind === 'ult' ? 'ult' : 'special';
    return this.play(`${k}-${element}`, opts);
  }

  // Chaîne de sortie d'un effet : sources -> [gain] -> [panoramique] -> sfx.
  // bus.dest : entrée par défaut ; bus.input : entrée avant panoramique,
  // pour les signatures qui placent leurs composantes en stéréo absolue.
  _makeBus(o) {
    const pan = clamp(o.pan, -1, 1, 0);
    const gain = clamp(o.gain, 0, 1.5, 1);
    let input = this.sfxGain;
    if (gain !== 1) {
      const g = this.ctx.createGain();
      g.gain.value = gain;
      g.connect(this.sfxGain);
      input = g;
    }
    let dest = input;
    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = pan;
      panner.connect(input);
      dest = panner;
    }
    return { dest, input, pan };
  }

  // Destination décalée en stéréo (largeur interne des signatures) :
  // panoramique absolu pan+offset, branché avant le panoramique central.
  _panDest(bus, offset) {
    if (!offset || typeof this.ctx.createStereoPanner !== 'function') return bus.dest;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = clamp(bus.pan + offset, -1, 1, 0);
    panner.connect(bus.input);
    return panner;
  }

  // --- Musique : démarrage / arrêt en fondu --------------------------------

  startMusic() {
    if (this.musicPlaying) return true;
    if (!this.ctx && !this.unlock()) return false;
    if (this.ctx.state === 'suspended') this.unlock();
    this.musicPlaying = true;
    this._musicStep = 0;
    this._nextStepTime = this.ctx.currentTime + 0.08;
    this._fadeMusic(MUSIC_LEVEL, 0.12);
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
    // Les notes déjà planifiées fondent au lieu d'être coupées net.
    this._fadeMusic(0.0001, 0.08);
  }

  _fadeMusic(target, tau) {
    if (!this.ctx || !this.musicGain) return;
    try {
      const param = this.musicGain.gain;
      if (typeof param.cancelScheduledValues === 'function') {
        param.cancelScheduledValues(this.ctx.currentTime);
      }
      param.setTargetAtTime(target, this.ctx.currentTime, tau);
    } catch {
      this.musicGain.gain.value = target;
    }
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
    // Retard clampé : jamais de planification dans le passé (onglet
    // caché, timer en retard) — au pire, maintenant.
    const t0 = Math.max(this.ctx.currentTime,
      (opts.at ?? this.ctx.currentTime) + (opts.delay || 0));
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
    const t0 = Math.max(this.ctx.currentTime,
      (opts.at ?? this.ctx.currentTime) + (opts.delay || 0));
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

  // Crépitements / éclats : count micro-bursts de bruit aigu répartis sur
  // span secondes, panoramique alterné ±width autour de la position centrale.
  _crackle(t, bus, { count, span, vol, freq, dur = 0.03, width = 0.35, delay = 0 }) {
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? width : -width;
      this._noiseBurst({
        at: t, delay: delay + Math.random() * span,
        filterType: 'highpass', freq: freq * (0.8 + Math.random() * 0.5),
        dur: dur * (0.7 + Math.random() * 0.6),
        vol: vol * (0.6 + Math.random() * 0.7),
        dest: this._panDest(bus, side),
      });
    }
  }

  // --- Catalogue de sons -------------------------------------------------
  // Les sons historiques sont inchangés ; seul leur routage passe par
  // bus.dest (panoramique / gain éventuels de l'appel).

  _dispatch(name, t, bus) {
    const dest = bus.dest;
    const sig = /^(special|ult)-(.+)$/.exec(name);
    if (sig && AUDIO_ELEMENTS.includes(sig[2])) {
      this._elementSignature(sig[2], sig[1] === 'ult', t, bus);
      return;
    }
    switch (name) {
      case 'jump':
        this._tone({ at: t, type: 'sine', freq: 320, freqEnd: 680, dur: 0.16, vol: 0.16, dest });
        break;
      case 'hit':
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 1100, freqEnd: 500, dur: 0.09, vol: 0.32, dest });
        this._tone({ at: t, type: 'triangle', freq: 200, freqEnd: 95, dur: 0.1, vol: 0.28, dest });
        break;
      case 'heavy':
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 1600, freqEnd: 220, dur: 0.3, vol: 0.5, dest });
        this._tone({ at: t, type: 'sine', freq: 140, freqEnd: 42, dur: 0.34, vol: 0.55, dest });
        break;
      case 'shield':
        this._tone({ at: t, type: 'triangle', freq: 880, dur: 0.18, vol: 0.16, dest });
        this._tone({ at: t, type: 'sine', freq: 1318, dur: 0.22, vol: 0.1, dest });
        this._noiseBurst({ at: t, filterType: 'highpass', freq: 4000, dur: 0.05, vol: 0.06, dest });
        break;
      case 'dodge':
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 500, freqEnd: 2200, q: 1.6, dur: 0.2, vol: 0.16, attack: 0.05, dest });
        break;
      case 'ko':
        this._tone({ at: t, type: 'sawtooth', freq: 950, freqEnd: 70, dur: 0.7, vol: 0.3, dest });
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 2400, freqEnd: 120, dur: 0.8, vol: 0.5, dest });
        this._tone({ at: t, delay: 0.05, type: 'sine', freq: 110, freqEnd: 34, dur: 0.8, vol: 0.55, dest });
        break;
      case 'select':
        this._tone({ at: t, type: 'sine', freq: 660, dur: 0.07, vol: 0.14, dest });
        break;
      case 'confirm':
        this._tone({ at: t, type: 'sine', freq: 659, dur: 0.1, vol: 0.16, dest });
        this._tone({ at: t, delay: 0.08, type: 'sine', freq: 988, dur: 0.16, vol: 0.16, dest });
        break;
      case 'special':
        // Spécial générique sans élément : charge + projectile.
        this._tone({ at: t, type: 'sawtooth', freq: 240, freqEnd: 720, dur: 0.2, vol: 0.09, attack: 0.06, dest });
        this._noiseBurst({ at: t, delay: 0.08, filterType: 'bandpass', freq: 1500, freqEnd: 600, dur: 0.22, vol: 0.14, dest });
        break;
      case 'ult':
        [392, 523, 659, 784, 1047].forEach((f, i) => {
          this._tone({ at: t, delay: i * 0.07, type: 'sawtooth', freq: f, dur: 0.28, vol: 0.13, dest });
        });
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 400, freqEnd: 3600, q: 1.2, dur: 0.55, vol: 0.2, attack: 0.25, dest });
        this._tone({ at: t, delay: 0.35, type: 'sine', freq: 90, freqEnd: 40, dur: 0.5, vol: 0.45, dest });
        break;
      case 'projectile':
        this._tone({ at: t, type: 'sawtooth', freq: 920, freqEnd: 280, dur: 0.22, vol: 0.1, dest });
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 1800, freqEnd: 700, dur: 0.2, vol: 0.1, dest });
        break;
      case 'explosion':
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 900, freqEnd: 55, dur: 0.75, vol: 0.65, dest });
        this._tone({ at: t, type: 'sine', freq: 85, freqEnd: 28, dur: 0.75, vol: 0.6, dest });
        break;
      case 'freeze':
        [2093, 2637, 3136].forEach((f, i) => {
          this._tone({ at: t, delay: i * 0.05, type: 'sine', freq: f, freqEnd: f * 0.82, dur: 0.32, vol: 0.11, dest });
        });
        this._noiseBurst({ at: t, filterType: 'highpass', freq: 6000, dur: 0.28, vol: 0.07, attack: 0.02, dest });
        break;
      case 'zap':
        for (let i = 0; i < 3; i++) {
          const f = 1400 + Math.random() * 1200;
          this._tone({ at: t, delay: i * 0.045, type: 'square', freq: f, freqEnd: f * 0.18, dur: 0.06, vol: 0.11, dest });
        }
        this._noiseBurst({ at: t, filterType: 'highpass', freq: 3000, dur: 0.16, vol: 0.12, dest });
        break;
      case 'splash':
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 1600, freqEnd: 380, dur: 0.38, vol: 0.3, attack: 0.03, dest });
        [420, 560, 380].forEach((f, i) => {
          this._tone({ at: t, delay: 0.04 + i * 0.07, type: 'sine', freq: f, freqEnd: f * 1.7, dur: 0.11, vol: 0.08, dest });
        });
        break;
      case 'rock':
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 700, freqEnd: 140, dur: 0.26, vol: 0.42, dest });
        this._tone({ at: t, type: 'triangle', freq: 105, freqEnd: 52, dur: 0.28, vol: 0.4, dest });
        this._noiseBurst({ at: t, delay: 0.06, filterType: 'bandpass', freq: 900, dur: 0.1, vol: 0.12, dest });
        break;
      case 'wind':
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 420, freqEnd: 1500, q: 1.8, dur: 0.5, vol: 0.2, attack: 0.14, dest });
        this._noiseBurst({ at: t, delay: 0.18, filterType: 'bandpass', freq: 1300, freqEnd: 520, q: 1.8, dur: 0.42, vol: 0.14, attack: 0.12, dest });
        break;
      case 'swing': {
        // Souffle d'attaque légère : balayage bandpass rapide, pitch
        // légèrement aléatoire pour éviter la répétition mécanique.
        const r = 0.9 + Math.random() * 0.25;
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 720 * r, freqEnd: 2600 * r, q: 2.2, dur: 0.13, vol: 0.14, attack: 0.035, dest });
        break;
      }
      case 'swingHeavy': {
        // Souffle ample et grave des coups puissants, avec assise basse.
        const r = 0.92 + Math.random() * 0.16;
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 360 * r, freqEnd: 1150 * r, q: 1.4, dur: 0.27, vol: 0.27, attack: 0.07, dest });
        this._tone({ at: t, type: 'sine', freq: 165 * r, freqEnd: 68, dur: 0.24, vol: 0.13, dest });
        break;
      }
      case 'land':
        // Atterrissage : impact sourd, bruit grave + chute de fondamentale.
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 520, freqEnd: 95, dur: 0.16, vol: 0.32, dest });
        this._tone({ at: t, type: 'sine', freq: 98, freqEnd: 45, dur: 0.19, vol: 0.34, dest });
        break;
      case 'charge':
        // Montée brève avant un spécial : harmonique qui grimpe, souffle qui s'ouvre.
        this._tone({ at: t, type: 'sawtooth', freq: 220, freqEnd: 880, dur: 0.28, vol: 0.065, attack: 0.1, dest });
        this._tone({ at: t, type: 'sine', freq: 440, freqEnd: 1320, dur: 0.28, vol: 0.05, attack: 0.1, dest });
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 600, freqEnd: 2900, q: 3, dur: 0.28, vol: 0.085, attack: 0.13, dest });
        break;
      case 'combo':
        // 3e coup du combo : impact accentué, plus dense et plus bas que 'hit'.
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 1500, freqEnd: 580, dur: 0.13, vol: 0.4, dest });
        this._tone({ at: t, type: 'triangle', freq: 265, freqEnd: 108, dur: 0.15, vol: 0.36, dest });
        this._tone({ at: t, type: 'sine', freq: 150, freqEnd: 52, dur: 0.24, vol: 0.42, dest });
        this._noiseBurst({ at: t, delay: 0.02, filterType: 'highpass', freq: 5200, dur: 0.07, vol: 0.1, dest });
        break;
      default:
        break;
    }
  }

  // --- Signatures élémentaires (spécial / ultime) --------------------------
  // Chaque élément a une matière reconnaissable à l'oreille. L'ultime
  // reprend la matière du spécial, amplifiée (durées ×~1,8, couche sub,
  // densité doublée). Paramètres par élément dans les commentaires.

  _elementSignature(element, ult, t, bus) {
    const dest = bus.dest;
    const k = ult ? 1.8 : 1; // facteur de durée / densité de l'ultime
    switch (element) {
      case 'feu': {
        // Rugissement : bruit bandpass qui s'ouvre 300→1400 Hz, grondement
        // saw 95→48 Hz, crépitements highpass 5 kHz en stéréo alternée.
        this._noiseBurst({ at: t, filterType: 'bandpass', freq: 300, freqEnd: 1400, q: 0.7, dur: 0.55 * k, vol: 0.34, attack: 0.09, dest });
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 900, freqEnd: 160, dur: 0.6 * k, vol: 0.3, attack: 0.05, dest });
        this._tone({ at: t, type: 'sawtooth', freq: 95, freqEnd: 48, dur: 0.5 * k, vol: 0.16, attack: 0.06, dest });
        this._crackle(t, bus, { count: ult ? 16 : 8, span: 0.5 * k, vol: 0.09, freq: 5200 });
        if (ult) {
          this._tone({ at: t, delay: 0.3, type: 'sine', freq: 88, freqEnd: 30, dur: 0.9, vol: 0.55, dest });
          this._tone({ at: t, type: 'sawtooth', freq: 180, freqEnd: 720, dur: 0.45, vol: 0.07, attack: 0.3, dest });
        }
        break;
      }
      case 'eau': {
        // Gouttes : sine 700→380 Hz (« bloop »), bulles montantes
        // 300..900 Hz ×1,8, ressac lowpass 1500→350 Hz.
        this._noiseBurst({ at: t, filterType: 'lowpass', freq: 1500, freqEnd: 350, dur: 0.55 * k, vol: 0.28, attack: 0.12, dest });
        [720, 540, 880, 460].forEach((f, i) => {
          this._tone({
            at: t, delay: i * 0.09, type: 'sine', freq: f, freqEnd: f * 0.52,
            dur: 0.16, vol: 0.13, dest: this._panDest(bus, i % 2 ? 0.3 : -0.3),
          });
        });
        const bubbles = ult ? 12 : 6;
        for (let i = 0; i < bubbles; i++) {
          const f = 300 + Math.random() * 600;
          this._tone({
            at: t, delay: 0.05 + Math.random() * 0.45 * k, type: 'sine',
            freq: f, freqEnd: f * 1.8, dur: 0.09, vol: 0.06,
            dest: this._panDest(bus, Math.random() * 0.8 - 0.4),
          });
        }
        if (ult) {
          this._noiseBurst({ at: t, delay: 0.25, filterType: 'lowpass', freq: 2200, freqEnd: 220, dur: 1.0, vol: 0.5, attack: 0.3, dest });
          this._tone({ at: t, delay: 0.35, type: 'sine', freq: 75, freqEnd: 34, dur: 0.9, vol: 0.5, dest });
        }
        break;
      }
      case 'terre': {
        // Choc sub sine 70→35 Hz, gravier lowpass 600→120 Hz en 3 vagues,
        // cognements triangle 185→92 Hz décalés en stéréo.
        this._tone({ at: t, type: 'sine', freq: 70, freqEnd: 35, dur: 0.45 * k, vol: 0.52, dest });
        for (let i = 0; i < 3; i++) {
          this._noiseBurst({
            at: t, delay: i * 0.11, filterType: 'lowpass', freq: 600 - i * 120,
            freqEnd: 120, dur: 0.3, vol: 0.34 - i * 0.07,
            dest: this._panDest(bus, (i - 1) * 0.3),
          });
          this._tone({
            at: t, delay: i * 0.11 + 0.02, type: 'triangle',
            freq: 185 - i * 25, freqEnd: 92 - i * 12, dur: 0.18, vol: 0.22,
            dest: this._panDest(bus, (1 - i) * 0.3),
          });
        }
        if (ult) {
          this._noiseBurst({ at: t, delay: 0.2, filterType: 'lowpass', freq: 500, freqEnd: 60, dur: 1.1, vol: 0.55, attack: 0.15, dest });
          this._tone({ at: t, delay: 0.45, type: 'sine', freq: 58, freqEnd: 26, dur: 0.9, vol: 0.6, dest });
        }
        break;
      }
      case 'air': {
        // Souffles bandpass Q=2,2 balayés 450→1900→600 Hz, placés en
        // stéréo opposée (traversée), sifflement sine glissé 950→1650 Hz.
        this._noiseBurst({
          at: t, filterType: 'bandpass', freq: 450, freqEnd: 1900, q: 2.2,
          dur: 0.34 * k, vol: 0.24, attack: 0.12, dest: this._panDest(bus, -0.4),
        });
        this._noiseBurst({
          at: t, delay: 0.16, filterType: 'bandpass', freq: 1900, freqEnd: 600, q: 2.2,
          dur: 0.38 * k, vol: 0.2, attack: 0.14, dest: this._panDest(bus, 0.4),
        });
        this._tone({ at: t, delay: 0.05, type: 'sine', freq: 950, freqEnd: 1650, dur: 0.3 * k, vol: 0.045, attack: 0.1, dest });
        if (ult) {
          // Vortex : 4 balayages de plus en plus courts, côtés alternés.
          for (let i = 0; i < 4; i++) {
            this._noiseBurst({
              at: t, delay: 0.35 + i * 0.16, filterType: 'bandpass',
              freq: i % 2 ? 2100 : 500, freqEnd: i % 2 ? 650 : 2100, q: 2.6,
              dur: 0.3 - i * 0.04, vol: 0.22, attack: 0.08,
              dest: this._panDest(bus, i % 2 ? 0.55 : -0.55),
            });
          }
          this._tone({ at: t, delay: 0.4, type: 'sine', freq: 1200, freqEnd: 2400, dur: 0.55, vol: 0.05, attack: 0.25, dest });
        }
        break;
      }
      case 'foudre': {
        // Claquements square 1600..3000 Hz chute ×0,15 en 50 ms, bruit
        // highpass 3,5 kHz, tonnerre lowpass retardé 0,18 s.
        const zaps = ult ? 8 : 4;
        for (let i = 0; i < zaps; i++) {
          const f = 1600 + Math.random() * 1400;
          this._tone({
            at: t, delay: i * 0.05, type: 'square', freq: f, freqEnd: f * 0.15,
            dur: 0.055, vol: 0.12, dest: this._panDest(bus, (i % 3 - 1) * 0.35),
          });
        }
        this._noiseBurst({ at: t, filterType: 'highpass', freq: 3500, dur: 0.2, vol: 0.16, dest });
        this._noiseBurst({
          at: t, delay: 0.18, filterType: 'lowpass', freq: 700, freqEnd: 70,
          dur: 0.55 * k, vol: 0.38, attack: 0.06, dest,
        });
        if (ult) {
          this._noiseBurst({ at: t, filterType: 'lowpass', freq: 3000, freqEnd: 90, dur: 0.35, vol: 0.55, dest });
          this._tone({ at: t, delay: 0.1, type: 'sine', freq: 95, freqEnd: 32, dur: 1.0, vol: 0.55, dest });
        }
        break;
      }
      case 'glace': {
        // Pings sine inharmoniques 2093/2637/3520/4186 Hz chute ×0,85,
        // éclats highpass 7 kHz en stéréo, scintillement désaccordé.
        [2093, 2637, 3520, 4186].forEach((f, i) => {
          this._tone({
            at: t, delay: i * 0.06, type: 'sine', freq: f, freqEnd: f * 0.85,
            dur: 0.4, vol: 0.1, dest: this._panDest(bus, (i % 2 ? 0.35 : -0.35)),
          });
          this._tone({
            at: t, delay: i * 0.06, type: 'triangle', freq: f * 1.005,
            freqEnd: f * 0.855, dur: 0.34, vol: 0.04, dest,
          });
        });
        this._crackle(t, bus, {
          count: ult ? 18 : 9, span: 0.4 * k, vol: 0.06, freq: 7000, dur: 0.045, width: 0.5,
        });
        if (ult) {
          // Cascade descendante + drone de gel grave.
          [4186, 3520, 2637, 2093, 1568].forEach((f, i) => {
            this._tone({
              at: t, delay: 0.3 + i * 0.09, type: 'sine', freq: f, freqEnd: f * 0.8,
              dur: 0.5, vol: 0.11, dest: this._panDest(bus, (i % 2 ? -0.45 : 0.45)),
            });
          });
          this._tone({ at: t, delay: 0.25, type: 'triangle', freq: 130, freqEnd: 65, dur: 1.0, vol: 0.3, attack: 0.2, dest });
        }
        break;
      }
      default:
        break;
    }
  }

  // --- Musique de fond en couches -----------------------------------------
  // Boucle 32 croches à 112 BPM, planifiée en avance (lookahead). Les
  // trois couches sont toujours planifiées ; leur gain (piloté par
  // l'intensité) décide de ce qu'on entend — transitions sans coupure.
  //   base    : basse + nappe d'accord + arpège (toujours audible)
  //   rythme  : kick temps 1/3, snare 2/4, hats croches (intensité > ~0,12)
  //   tension : nappe triton, sub-pulses, arpège aigu (intensité > ~0,5)
  // À intensité > 0,65, un kick d'anticipation s'ajoute sur la dernière
  // croche de la mesure (lu au moment de la planification, ~0,28 s avant).

  _scheduleMusic() {
    if (!this.musicPlaying || !this.ctx) return;
    // Retard clampé : après un onglet caché / timer gelé, les pas
    // manqués sont sautés, pas rattrapés en rafale dans le passé.
    if (this._nextStepTime < this.ctx.currentTime - 0.05) {
      this._nextStepTime = this.ctx.currentTime + 0.05;
    }
    const horizon = this.ctx.currentTime + 0.28;
    let guard = 0;
    while (this._nextStepTime < horizon && guard++ < 64) {
      this._scheduleStep(this._musicStep, this._nextStepTime);
      this._musicStep = (this._musicStep + 1) % 32;
      this._nextStepTime += STEP_DURATION;
    }
  }

  _scheduleStep(step, t) {
    const bar = Math.floor(step / 8); // 8 croches par mesure
    const chord = CHORDS[bar % CHORDS.length];
    const inBar = step % 8;
    const base = this.baseGain || this.musicGain;
    const rhythm = this.rhythmGain || this.musicGain;
    const tension = this.tensionGain || this.musicGain;

    // Couche base.
    if (inBar === 0) {
      // Basse sur le temps 1, nappe d'accord tenue toute la mesure.
      this._tone({ at: t, type: 'triangle', freq: chord.root, dur: STEP_DURATION * 7, vol: 0.3, attack: 0.02, dest: base });
      chord.notes.forEach((f) => {
        this._tone({ at: t, type: 'triangle', freq: f, dur: STEP_DURATION * 8, vol: 0.055, attack: 0.35, dest: base });
      });
    }
    if (inBar === 4) {
      this._tone({ at: t, type: 'triangle', freq: chord.root * 1.5, dur: STEP_DURATION * 3, vol: 0.16, attack: 0.02, dest: base });
    }
    const arp = ARP_PATTERN[step];
    if (arp >= 0) {
      this._tone({
        at: t, type: 'sine', freq: chord.notes[arp] * 2,
        dur: STEP_DURATION * 1.8, vol: 0.075, attack: 0.01, dest: base,
      });
    }

    // Couche rythmique.
    if (inBar === 0 || inBar === 4 || (inBar === 7 && this.musicIntensity > 0.65)) {
      // Kick : sine 125→45 Hz, 0,13 s.
      this._tone({ at: t, type: 'sine', freq: 125, freqEnd: 45, dur: 0.13, vol: 0.5, dest: rhythm });
    }
    if (inBar === 2 || inBar === 6) {
      // Snare : bruit bandpass 1900 Hz + corps triangle 190 Hz.
      this._noiseBurst({ at: t, filterType: 'bandpass', freq: 1900, q: 0.8, dur: 0.11, vol: 0.22, dest: rhythm });
      this._tone({ at: t, type: 'triangle', freq: 190, freqEnd: 120, dur: 0.08, vol: 0.12, dest: rhythm });
    }
    // Hats : croches highpass 7,5 kHz, accent sur les contretemps.
    this._noiseBurst({
      at: t, filterType: 'highpass', freq: 7500, dur: 0.035,
      vol: inBar % 2 === 1 ? 0.05 : 0.028, dest: rhythm,
    });

    // Couche tension.
    if (inBar === 0) {
      // Nappe triton (root × √2) + octave-quinte désaccordée, tenue 1 mesure.
      this._tone({ at: t, type: 'triangle', freq: chord.root * Math.SQRT2, dur: STEP_DURATION * 8, vol: 0.035, attack: 0.4, dest: tension });
      this._tone({ at: t, type: 'sine', freq: chord.root * 3.01, dur: STEP_DURATION * 8, vol: 0.02, attack: 0.4, dest: tension });
    }
    if (inBar % 2 === 0) {
      // Sub-pulse sur chaque temps : sine root/2, 0,18 s.
      this._tone({ at: t, type: 'sine', freq: chord.root / 2, dur: 0.18, vol: 0.16, attack: 0.01, dest: tension });
    }
    if (inBar % 4 === 2) {
      // Pointe aiguë : note haute de l'accord, deux octaves au-dessus.
      this._tone({ at: t, type: 'sine', freq: chord.notes[2] * 4, dur: STEP_DURATION * 1.5, vol: 0.03, attack: 0.01, dest: tension });
    }
  }
}
