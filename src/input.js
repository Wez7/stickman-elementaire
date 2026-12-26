// input.js — Entrées clavier (partagé J1/J2, AZERTY) et manettes (Gamepad API).
// Aucun import. S'importe sans crash sous Node (garde-fous window/navigator).
//
// Forme d'une entrée joueur :
// {
//   axisX: -1..1, axisY: -1..1,            // -1 gauche/haut, 1 droite/bas
//   held:    { jump, attack, special, shield, dodge, ult, pause, confirm, back },
//   pressed: { ...held, left, right, up, down }  // front montant uniquement
// }
//
// Flux attendu par frame fixe :
//   input.update();            // recalcule players[2], gamepads, anyConfirmPressed
//   input.pollJoin();          // écran d'attribution 2 joueurs (ou assignSolo())
//   // puis lire input.players[0] / input.players[1]

const ACTIONS = [
  'jump', 'attack', 'special', 'shield', 'dodge', 'ult', 'pause', 'confirm', 'back',
];
const DIRECTIONS = ['left', 'right', 'up', 'down'];

// Clavier Joueur 1 — positions physiques AZERTY via e.code :
// Q = KeyA, Z = KeyW, S = KeyS, D = KeyD. Z sert à la fois de haut et de saut.
const KEYBOARD1 = {
  left: ['KeyA'],            // Q
  right: ['KeyD'],           // D
  up: ['KeyW'],              // Z
  down: ['KeyS'],            // S
  jump: ['KeyW'],            // Z
  attack: ['KeyF'],
  special: ['KeyG'],
  shield: ['KeyH'],
  dodge: ['KeyR'],
  ult: ['KeyT'],
  confirm: ['Enter'],
  back: ['Escape'],
  pause: ['Escape'],
};

// Clavier Joueur 2 — flèches + pavé numérique. Flèche haut = haut + saut.
// Confirmer J2 = Entrée du pavé numérique (l'Entrée principale est à J1) ;
// cette même touche déclenche aussi l'ultime, comme prévu au contrat.
const KEYBOARD2 = {
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  jump: ['ArrowUp'],
  attack: ['Numpad1'],
  special: ['Numpad2'],
  shield: ['Numpad3'],
  dodge: ['Numpad0'],
  ult: ['NumpadEnter', 'NumpadDecimal', 'Period'],
  confirm: ['NumpadEnter'],
  back: [],
  pause: [],
};

const MAPPED_CODES = new Set(
  [...Object.values(KEYBOARD1), ...Object.values(KEYBOARD2)].flat(),
);

// Manette « standard mapping » (Xbox / PlayStation / génériques compatibles).
const PAD_BUTTONS = {
  jump: [0],        // A / Croix
  confirm: [0],
  special: [1],     // B / Rond
  back: [1],
  attack: [2],      // X / Carré
  ult: [3],         // Y / Triangle
  dodge: [4, 5],    // LB/RB, L1/R1
  shield: [6, 7],   // LT/RT, L2/R2 (gâchettes analogiques)
  pause: [9],       // Start / Options
};
const PAD_DPAD = { up: 12, down: 13, left: 14, right: 15 };
const TRIGGER_THRESHOLD = 0.3; // valeur analogique des gâchettes
const DIRECTION_THRESHOLD = 0.5; // seuil d'axe pour pressed.left/right/up/down

function neutralInput() {
  const held = {};
  const pressed = {};
  for (const a of ACTIONS) { held[a] = false; pressed[a] = false; }
  for (const d of DIRECTIONS) pressed[d] = false;
  return { axisX: 0, axisY: 0, held, pressed };
}

function cloneInput(input) {
  return {
    axisX: input.axisX,
    axisY: input.axisY,
    held: { ...input.held },
    pressed: { ...input.pressed },
  };
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

// Nom lisible d'une manette : retire les parenthèses techniques de l'id.
function gamepadLabel(gp) {
  const name = String(gp.id || '').replace(/\s*\(.*\)\s*$/, '').trim();
  return name ? `Manette ${gp.index + 1} (${name})` : `Manette ${gp.index + 1}`;
}

export class InputManager {
  // options.deadzone : zone morte radiale du stick gauche (défaut 0.18).
  constructor(options = {}) {
    this.deadzone = clamp(options.deadzone ?? 0.18, 0, 0.9);

    this.players = [neutralInput(), neutralInput()];
    this.gamepads = []; // [{ index, id, connected, mapping, assignedTo, label }]
    this.anyConfirmPressed = false;
    this.onDisconnect = null; // (playerIndex, gamepad) => {}
    this.onConnect = null;    // (gamepad) => {} — bonus hors contrat

    this._keys = new Set();       // e.code actuellement enfoncés
    this._sources = new Map();    // id source -> entrée brute de la frame
    this._prev = new Map();       // id source -> { held, dirs } frame précédente
    this._win = (typeof globalThis !== 'undefined' && globalThis.window
      && typeof globalThis.window.addEventListener === 'function')
      ? globalThis.window : null;

    this.resetJoin();

    this._onKeyDown = (e) => {
      if (MAPPED_CODES.has(e.code)) e.preventDefault();
      this._keys.add(e.code);
    };
    this._onKeyUp = (e) => {
      if (MAPPED_CODES.has(e.code)) e.preventDefault();
      this._keys.delete(e.code);
    };
    this._onBlur = () => this._keys.clear();
    this._onPadConnected = (e) => {
      this._refreshGamepadList();
      if (typeof this.onConnect === 'function') this.onConnect(e.gamepad);
    };
    this._onPadDisconnected = (e) => {
      this._refreshGamepadList();
      const playerIndex = this.joinState.findIndex(
        (j) => j.source === 'gamepad' && j.gamepadIndex === e.gamepad.index,
      );
      // L'attribution est conservée : si la manette revient sur le même index,
      // le joueur la récupère. Le moteur met le jeu en pause via ce callback.
      if (playerIndex !== -1 && typeof this.onDisconnect === 'function') {
        this.onDisconnect(playerIndex, e.gamepad);
      }
    };

    if (this._win) {
      this._win.addEventListener('keydown', this._onKeyDown);
      this._win.addEventListener('keyup', this._onKeyUp);
      this._win.addEventListener('blur', this._onBlur);
      this._win.addEventListener('gamepadconnected', this._onPadConnected);
      this._win.addEventListener('gamepaddisconnected', this._onPadDisconnected);
    }
  }

  // Retire les écouteurs (bonus hors contrat, utile en test / rechargement).
  destroy() {
    if (!this._win) return;
    this._win.removeEventListener('keydown', this._onKeyDown);
    this._win.removeEventListener('keyup', this._onKeyUp);
    this._win.removeEventListener('blur', this._onBlur);
    this._win.removeEventListener('gamepadconnected', this._onPadConnected);
    this._win.removeEventListener('gamepaddisconnected', this._onPadDisconnected);
    this._keys.clear();
  }

  // ---- Attribution des places -------------------------------------------

  resetJoin() {
    this.joinState = [
      { source: null, gamepadIndex: null, label: 'En attente' },
      { source: null, gamepadIndex: null, label: 'En attente' },
    ];
    // Un appui déjà consommé avant le reset ne doit pas rejoindre tout seul
    // (ex. le confirmer qui a ouvert l'écran d'attribution).
    for (const input of this._sources.values()) {
      for (const k of Object.keys(input.pressed)) input.pressed[k] = false;
    }
    this.anyConfirmPressed = false;
    this._refreshGamepadList();
  }

  autoAssignKeyboard() {
    this.joinState = [
      { source: 'keyboard1', gamepadIndex: null, label: 'Clavier J1' },
      { source: 'keyboard2', gamepadIndex: null, label: 'Clavier J2' },
    ];
    this._refreshGamepadList();
  }

  // À appeler après update() sur l'écran d'attribution 2 joueurs.
  // Attribue Joueur 1 puis Joueur 2 au premier appui confirmer/attaque
  // d'une source libre. Renvoie true quand les deux places sont prises.
  pollJoin() {
    for (const candidate of this._joinCandidates()) {
      const slot = this.joinState.findIndex((j) => j.source === null);
      if (slot === -1) break;
      if (this._isSourceTaken(candidate)) continue;
      this.joinState[slot] = candidate;
    }
    this._refreshGamepadList();
    return this.joinState.every((j) => j.source !== null);
  }

  // Mode IA : attribue Joueur 1 à la première source qui appuie
  // (confirmer ou attaque), Joueur 2 reste à l'IA.
  // Renvoie true dès que Joueur 1 est attribué.
  assignSolo() {
    this.joinState[1] = { source: null, gamepadIndex: null, label: 'IA' };
    if (this.joinState[0].source === null) {
      const candidate = this._joinCandidates()[0];
      if (!candidate) { this._refreshGamepadList(); return false; }
      this.joinState[0] = candidate;
    }
    this._refreshGamepadList();
    return true;
  }

  _isSourceTaken(candidate) {
    return this.joinState.some((j) => j.source === candidate.source
      && (candidate.source !== 'gamepad' || j.gamepadIndex === candidate.gamepadIndex));
  }

  // Sources libres ayant appuyé sur confirmer ou attaque cette frame,
  // dans un ordre déterministe : manettes (par index), clavier J1, clavier J2.
  _joinCandidates() {
    const candidates = [];
    const pressedJoin = (id) => {
      const input = this._sources.get(id);
      return !!input && (input.pressed.confirm || input.pressed.attack);
    };
    for (const gp of this._connectedGamepads()) {
      if (pressedJoin(`gamepad:${gp.index}`)) {
        candidates.push({ source: 'gamepad', gamepadIndex: gp.index, label: gamepadLabel(gp) });
      }
    }
    if (pressedJoin('keyboard1')) {
      candidates.push({ source: 'keyboard1', gamepadIndex: null, label: 'Clavier J1' });
    }
    if (pressedJoin('keyboard2')) {
      candidates.push({ source: 'keyboard2', gamepadIndex: null, label: 'Clavier J2' });
    }
    return candidates;
  }

  // ---- Vibration ---------------------------------------------------------

  // Renvoie une promesse résolue à true si la vibration a été envoyée.
  rumble(playerIndex, durationMs = 200, strong = 0.7, weak = 0.4) {
    const join = this.joinState[playerIndex];
    if (!join || join.source !== 'gamepad') return Promise.resolve(false);
    const gp = this._connectedGamepads().find((g) => g.index === join.gamepadIndex);
    if (!gp) return Promise.resolve(false);
    const duration = clamp(durationMs || 0, 0, 5000);
    const strongMagnitude = clamp(strong ?? 0, 0, 1);
    const weakMagnitude = clamp(weak ?? 0, 0, 1);
    try {
      if (gp.vibrationActuator && typeof gp.vibrationActuator.playEffect === 'function') {
        return gp.vibrationActuator
          .playEffect('dual-rumble', { duration, strongMagnitude, weakMagnitude })
          .then(() => true)
          .catch(() => false);
      }
      const legacy = gp.hapticActuators && gp.hapticActuators[0];
      if (legacy && typeof legacy.pulse === 'function') {
        return Promise.resolve(legacy.pulse(Math.max(strongMagnitude, weakMagnitude), duration))
          .then(() => true)
          .catch(() => false);
      }
    } catch {
      return Promise.resolve(false);
    }
    return Promise.resolve(false);
  }

  // ---- Mise à jour par frame ---------------------------------------------

  update() {
    const sources = new Map();
    sources.set('keyboard1', this._keyboardInput(KEYBOARD1));
    sources.set('keyboard2', this._keyboardInput(KEYBOARD2));
    const pads = this._connectedGamepads();
    for (const gp of pads) {
      sources.set(`gamepad:${gp.index}`, this._gamepadInput(gp));
    }

    // Fronts montants : pressed = vrai uniquement la frame de l'appui.
    for (const [id, input] of sources) {
      const prev = this._prev.get(id);
      for (const a of ACTIONS) {
        input.pressed[a] = input.held[a] && !(prev && prev.held[a]);
      }
      for (const d of DIRECTIONS) {
        input.pressed[d] = input._dirs[d] && !(prev && prev.dirs[d]);
      }
      this._prev.set(id, { held: { ...input.held }, dirs: { ...input._dirs } });
      delete input._dirs;
    }
    // Oublie l'état des manettes déconnectées : à la reconnexion, un bouton
    // déjà enfoncé comptera comme un nouvel appui.
    for (const id of [...this._prev.keys()]) {
      if (!sources.has(id)) this._prev.delete(id);
    }
    this._sources = sources;

    this.anyConfirmPressed = [...sources.values()].some((i) => i.pressed.confirm);
    this.players = this.joinState.map((join) => {
      const input = sources.get(this._sourceId(join));
      return input ? cloneInput(input) : neutralInput();
    });
    this._refreshGamepadList(pads);
  }

  _sourceId(join) {
    if (!join || join.source === null) return null;
    return join.source === 'gamepad' ? `gamepad:${join.gamepadIndex}` : join.source;
  }

  _keyboardInput(map) {
    const input = neutralInput();
    const dirs = {};
    for (const d of DIRECTIONS) {
      dirs[d] = map[d].some((code) => this._keys.has(code));
    }
    input.axisX = (dirs.right ? 1 : 0) - (dirs.left ? 1 : 0);
    input.axisY = (dirs.down ? 1 : 0) - (dirs.up ? 1 : 0);
    for (const a of ACTIONS) {
      input.held[a] = map[a].some((code) => this._keys.has(code));
    }
    input._dirs = dirs;
    return input;
  }

  _gamepadInput(gp) {
    const input = neutralInput();
    const buttonDown = (i) => {
      const b = gp.buttons && gp.buttons[i];
      return !!b && (b.pressed || b.value > TRIGGER_THRESHOLD);
    };

    // Stick gauche avec zone morte radiale, amplitude rééchelonnée.
    let ax = (gp.axes && gp.axes[0]) || 0;
    let ay = (gp.axes && gp.axes[1]) || 0;
    const magnitude = Math.hypot(ax, ay);
    if (magnitude <= this.deadzone) {
      ax = 0;
      ay = 0;
    } else {
      const scaled = Math.min(1, (magnitude - this.deadzone) / (1 - this.deadzone)) / magnitude;
      ax *= scaled;
      ay *= scaled;
    }

    // Croix directionnelle : prioritaire sur le stick, valeur pleine.
    const dpad = {
      left: buttonDown(PAD_DPAD.left),
      right: buttonDown(PAD_DPAD.right),
      up: buttonDown(PAD_DPAD.up),
      down: buttonDown(PAD_DPAD.down),
    };
    if (dpad.left || dpad.right) ax = (dpad.right ? 1 : 0) - (dpad.left ? 1 : 0);
    if (dpad.up || dpad.down) ay = (dpad.down ? 1 : 0) - (dpad.up ? 1 : 0);

    input.axisX = clamp(ax, -1, 1);
    input.axisY = clamp(ay, -1, 1);
    for (const a of ACTIONS) {
      input.held[a] = PAD_BUTTONS[a].some(buttonDown);
    }
    input._dirs = {
      left: dpad.left || input.axisX < -DIRECTION_THRESHOLD,
      right: dpad.right || input.axisX > DIRECTION_THRESHOLD,
      up: dpad.up || input.axisY < -DIRECTION_THRESHOLD,
      down: dpad.down || input.axisY > DIRECTION_THRESHOLD,
    };
    return input;
  }

  _connectedGamepads() {
    const nav = typeof globalThis !== 'undefined' ? globalThis.navigator : null;
    if (!nav || typeof nav.getGamepads !== 'function') return [];
    try {
      return [...nav.getGamepads()].filter((gp) => gp && gp.connected);
    } catch {
      return [];
    }
  }

  _refreshGamepadList(pads = this._connectedGamepads()) {
    this.gamepads = pads.map((gp) => {
      const assignedTo = this.joinState.findIndex(
        (j) => j.source === 'gamepad' && j.gamepadIndex === gp.index,
      );
      return {
        index: gp.index,
        id: gp.id,
        connected: gp.connected,
        mapping: gp.mapping || '',
        assignedTo: assignedTo === -1 ? null : assignedTo,
        label: gamepadLabel(gp),
      };
    });
  }
}
