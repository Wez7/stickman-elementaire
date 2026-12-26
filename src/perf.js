// perf.js — Mesure de performance et qualité adaptative.
//
// Aucun accès DOM : le moteur appelle frame() à chaque requestAnimationFrame,
// inputStamp() quand une entrée pertinente est reçue, puis presentStamp()
// juste après le rendu. L'horloge est injectable pour les tests.
//
// Seuils de qualité, évalués sur l'historique borné des temps de frame :
//   - moins de 30 échantillons : 'high' (on ne dégrade pas au démarrage) ;
//   - 'low'    si fps < 30 OU frameMsP95 > 33,4 ms ;
//   - 'medium' si fps < 50 OU frameMsP95 > 20 ms ;
//   - 'high'   sinon.
// Échelle de particules associée : high = 1, medium = 0,6, low = 0,3.
//
// Un écart supérieur à 250 ms entre deux frames est traité comme une pause
// (onglet masqué, point d'arrêt…) : il réinitialise la référence temporelle
// sans polluer les statistiques.

export const PERF_HISTORY_SIZE = 240;
export const PERF_MIN_SAMPLES_FOR_QUALITY = 30;
export const PERF_PAUSE_GAP_MS = 250;
export const PERF_THRESHOLDS = Object.freeze({
  medium: Object.freeze({ minFps: 50, maxFrameMsP95: 20 }),
  low: Object.freeze({ minFps: 30, maxFrameMsP95: 33.4 }),
});
export const PARTICLE_SCALES = Object.freeze({
  high: 1,
  medium: 0.6,
  low: 0.3,
});

const MAX_INPUT_LATENCY_MS = 1000;

function defaultNow() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

class RingBuffer {
  constructor(capacity) {
    this.capacity = capacity;
    this.values = new Array(capacity);
    this.start = 0;
    this.length = 0;
  }

  push(value) {
    if (this.length < this.capacity) {
      this.values[(this.start + this.length) % this.capacity] = value;
      this.length += 1;
      return;
    }
    this.values[this.start] = value;
    this.start = (this.start + 1) % this.capacity;
  }

  clear() {
    this.start = 0;
    this.length = 0;
  }

  toArray() {
    const result = new Array(this.length);
    for (let i = 0; i < this.length; i += 1) {
      result[i] = this.values[(this.start + i) % this.capacity];
    }
    return result;
  }
}

export class PerfMonitor {
  /**
   * @param {Function|{now?: Function, capacity?: number}} [options]
   *   Fonction d'horloge retournant des millisecondes, ou objet d'options.
   *   La capacité est bornée à 240 échantillons par défaut.
   */
  constructor(options = {}) {
    if (typeof options === 'function') options = { now: options };
    this._now = typeof options.now === 'function' ? options.now : defaultNow;

    const requestedCapacity = Math.floor(options.capacity);
    this.capacity = isFiniteNumber(requestedCapacity) && requestedCapacity > 0
      ? requestedCapacity
      : PERF_HISTORY_SIZE;

    this._frameMs = new RingBuffer(this.capacity);
    this._inputLatencyMs = new RingBuffer(this.capacity);
    this._pendingInputs = [];
    this._lastFrameAt = null;
  }

  _timestamp(value) {
    const timestamp = value === undefined ? this._now() : value;
    return isFiniteNumber(timestamp) ? timestamp : null;
  }

  /**
   * À appeler à chaque requestAnimationFrame.
   * @param {number} [nowMs] Horodatage rAF ; l'horloge injectée sinon.
   */
  frame(nowMs) {
    const timestamp = this._timestamp(nowMs);
    if (timestamp === null) return;

    if (this._lastFrameAt !== null) {
      const frameMs = timestamp - this._lastFrameAt;
      if (frameMs > 0 && frameMs <= PERF_PAUSE_GAP_MS) {
        this._frameMs.push(frameMs);
      }
    }
    // Même après une pause ou un horodatage non monotone, la frame courante
    // devient la référence de la suivante.
    this._lastFrameAt = timestamp;
  }

  /**
   * Marque la réception d'une entrée. Plusieurs entrées peuvent attendre le
   * même affichage ; chacune produira alors sa propre mesure de latence.
   * @param {number} [nowMs]
   */
  inputStamp(nowMs) {
    const timestamp = this._timestamp(nowMs);
    if (timestamp === null) return;

    this._pendingInputs.push(timestamp);
    if (this._pendingInputs.length > this.capacity) {
      this._pendingInputs.splice(0, this._pendingInputs.length - this.capacity);
    }
  }

  /**
   * À appeler après le rendu/présentation de la frame. Consomme toutes les
   * entrées en attente et enregistre leur délai jusqu'à cet instant.
   * @param {number} [nowMs]
   */
  presentStamp(nowMs) {
    const timestamp = this._timestamp(nowMs);
    if (timestamp === null || this._pendingInputs.length === 0) return;

    for (const inputAt of this._pendingInputs) {
      const latencyMs = timestamp - inputAt;
      if (latencyMs >= 0 && latencyMs <= MAX_INPUT_LATENCY_MS) {
        this._inputLatencyMs.push(latencyMs);
      }
    }
    this._pendingInputs.length = 0;
  }

  stats() {
    const frameMs = this._frameMs.toArray();
    const samples = frameMs.length;

    if (samples === 0) {
      return {
        fps: 0,
        frameMsAvg: 0,
        frameMsP95: 0,
        frameMsMax: 0,
        inputLatencyMsAvg: this._average(this._inputLatencyMs.toArray()),
        samples: 0,
      };
    }

    const frameMsAvg = this._average(frameMs);
    const sorted = [...frameMs].sort((a, b) => a - b);
    // Rang le plus proche : pour 100 échantillons, le 95e élément trié.
    const p95Index = Math.max(0, Math.ceil(samples * 0.95) - 1);

    return {
      fps: frameMsAvg > 0 ? 1000 / frameMsAvg : 0,
      frameMsAvg,
      frameMsP95: sorted[p95Index],
      frameMsMax: sorted[samples - 1],
      inputLatencyMsAvg: this._average(this._inputLatencyMs.toArray()),
      samples,
    };
  }

  _average(values) {
    if (values.length === 0) return 0;
    let total = 0;
    for (const value of values) total += value;
    return total / values.length;
  }

  quality() {
    const { fps, frameMsP95, samples } = this.stats();
    if (samples < PERF_MIN_SAMPLES_FOR_QUALITY) return 'high';
    if (fps < PERF_THRESHOLDS.low.minFps
      || frameMsP95 > PERF_THRESHOLDS.low.maxFrameMsP95) {
      return 'low';
    }
    if (fps < PERF_THRESHOLDS.medium.minFps
      || frameMsP95 > PERF_THRESHOLDS.medium.maxFrameMsP95) {
      return 'medium';
    }
    return 'high';
  }

  particleScale() {
    return PARTICLE_SCALES[this.quality()];
  }

  reset() {
    this._frameMs.clear();
    this._inputLatencyMs.clear();
    this._pendingInputs.length = 0;
    this._lastFrameAt = null;
  }
}
