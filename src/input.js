// input.js — Entrées clavier (partagé J1/J2, AZERTY) et manettes (Gamepad API).
// Aucun import. S'importe sans crash sous Node (garde-fous window/navigator).
//
// Forme d'une entrée joueur :
// {
//   axisX: -1..1, axisY: -1..1,            // -1 gauche/haut, 1 droite/bas
//   downDigital: bool,                     // bas clavier/croix (tout ou rien)
//   stickAxisY: -1..1,                     // axe Y analogique seul (0 au clavier)
//   held:    { jump, attack, special, shield, dodge, grab, ult, pause, confirm, back },
//   pressed: { ...held, left, right, up, down }  // front montant uniquement
// }
//
// Flux attendu par frame fixe :
//   input.update();            // recalcule players[2], gamepads, anyConfirmPressed
//   input.pollJoin();          // écran d'attribution 2 joueurs (ou assignSolo())
//   // puis lire input.players[0] / input.players[1]
//   input.menuPads             // toutes les manettes connectées, attribuées
//                              // ou non, pour naviguer dans les menus :
//                              // [{ index, assignedTo, axisX, axisY,
//                              //    dirs: {left,right,up,down} (tenues),
//                              //    confirmPressed, backPressed,
//                              //    pausePressed, anyPressed,
//                              //    confirmHeld, backHeld }]
//                              // confirm/back suivent le remappage du
//                              // joueur attribué, sinon A/Croix et B/Rond.

const ACTIONS = [
  'jump', 'attack', 'special', 'shield', 'dodge', 'grab', 'ult', 'pause', 'confirm', 'back',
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
  grab: ['KeyE'],
  ult: ['KeyT'],
  confirm: ['Enter'],
  back: ['Escape'],
  pause: ['Escape'],
};

// Clavier Joueur 2 — flèches + pavé numérique. Flèche haut = haut + saut.
// Confirmer J2 = Entrée du pavé numérique (l'Entrée principale est à J1) ;
// cette même touche déclenche aussi l'ultime, comme prévu au contrat.
// Codes alternatifs : pavé numérique avec Verr. Num éteint sur certains
// systèmes/pilotes (Numpad1 rapporté comme End, Numpad3 comme PageDown,
// Numpad0 comme Insert, NumpadDecimal comme Delete). e.code reste
// normalement Numpad* quel que soit Verr. Num, mais ces alias couvrent
// les cas où ce n'est pas vrai, sans conflit avec le clavier J1.
const KEYBOARD2 = {
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  jump: ['ArrowUp'],
  attack: ['Numpad1', 'End'],
  special: ['Numpad2'],
  shield: ['Numpad3', 'PageDown'],
  dodge: ['Numpad0', 'Insert'],
  grab: ['Numpad5'],
  ult: ['NumpadEnter', 'NumpadDecimal', 'Period', 'Delete'],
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
  grab: [4],        // LB / L1
  dodge: [5],       // RB / R1
  shield: [6, 7],   // LT/RT, L2/R2 (gâchettes analogiques)
  pause: [9],       // Start / Options
};
const PAD_DPAD = { up: 12, down: 13, left: 14, right: 15 };
const TRIGGER_THRESHOLD = 0.3; // valeur analogique des gâchettes
const DIRECTION_THRESHOLD = 0.5; // seuil d'axe pour pressed.left/right/up/down
const DEADZONE_MIN = 0.08;
const DEADZONE_MAX = 0.35;
const INPUT_STORAGE_KEY = 'stickman-elementaire.input.v1';

// Cible éditable (nom de tournoi…) : les touches de jeu y tapent du
// texte, elles ne doivent ni être avalées (preventDefault) ni produire
// d'action. Couvre INPUT/TEXTAREA/SELECT et contentEditable.
function isEditableTarget(e) {
  const t = e && e.target;
  if (!t) return false;
  const tag = String(t.tagName || t.tag || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    || t.isContentEditable === true || t.contentEditable === 'true'
    || t.contentEditable === '';
}

function validPlayerIndex(playerIndex) {
  return playerIndex === 0 || playerIndex === 1;
}

function validButtonIndex(buttonIndex) {
  return Number.isInteger(buttonIndex) && buttonIndex >= 0 && buttonIndex <= 31;
}

function sanitizeMapping(mapping) {
  const clean = {};
  if (!mapping || typeof mapping !== 'object') return clean;
  for (const action of ACTIONS) {
    if (validButtonIndex(mapping[action])) clean[action] = mapping[action];
  }
  return clean;
}

function defaultGamepadMapping() {
  return Object.fromEntries(ACTIONS.map((action) => [action, PAD_BUTTONS[action][0]]));
}

function neutralInput() {
  const held = {};
  const pressed = {};
  for (const a of ACTIONS) { held[a] = false; pressed[a] = false; }
  for (const d of DIRECTIONS) pressed[d] = false;
  return { axisX: 0, axisY: 0, downDigital: false, stickAxisY: 0, held, pressed };
}

function cloneInput(input) {
  return {
    axisX: input.axisX,
    axisY: input.axisY,
    downDigital: !!input.downDigital,
    stickAxisY: input.stickAxisY || 0,
    held: { ...input.held },
    pressed: { ...input.pressed },
  };
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

// Nombre fini ou repli : un axe/bouton NaN de manette ne doit jamais
// contaminer axisX/axisY (NaN se propagerait à toute la physique).
function finite(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// Nom lisible d'une manette : retire les parenthèses techniques de l'id.
function gamepadLabel(gp) {
  const name = String(gp.id || '').replace(/\s*\(.*\)\s*$/, '').trim();
  return name ? `Manette ${gp.index + 1} (${name})` : `Manette ${gp.index + 1}`;
}

export class InputManager {
  // options.deadzone : zone morte radiale initiale des sticks (défaut 0.18).
  // options.storage : stockage type localStorage injectable (tests) ;
  // sinon localStorage du navigateur s'il est accessible.
  constructor(options = {}) {
    this.deadzone = clamp(finite(options.deadzone, 0.18), DEADZONE_MIN, DEADZONE_MAX);
    this._deadzones = [this.deadzone, this.deadzone];
    this._gamepadMappings = [{}, {}]; // surcharges action -> index, par joueur
    this._storage = options.storage !== undefined ? options.storage : null;
    this._storageResolved = options.storage !== undefined;

    this.players = [neutralInput(), neutralInput()];
    this.gamepads = []; // [{ index, id, connected, mapping, assignedTo, label }]
    // Nombre brut d'entrées non nulles renvoyées par getGamepads(),
    // avant tout filtre : ligne de diagnostic de l'écran d'attribution.
    this.rawGamepadCount = 0;
    this.anyConfirmPressed = false;
    this.menuPads = []; // voir l'en-tête : navigation des menus
    this.onDisconnect = null; // (playerIndex, gamepad) => {}
    this.onConnect = null;    // (gamepad) => {} — bonus hors contrat

    this._keys = new Set();       // e.code actuellement enfoncés
    // Appuis survenus entre deux update() : un tap plus bref qu'une frame
    // (keydown+keyup avant le prochain poll) serait sinon perdu. Chaque
    // code mis en file est consommé exactement une fois par update().
    this._queuedPresses = new Set();
    this._sources = new Map();    // id source -> entrée brute de la frame
    this._prev = new Map();       // id source -> { held, dirs } frame précédente
    this._padSeen = new Set();    // indices de manettes présents au dernier update
    this._triggerState = new Map(); // "index:bouton" -> bool (hystérésis gâchettes)
    this._disconnectNotified = new Set(); // places déjà signalées déconnectées
    this._win = (typeof globalThis !== 'undefined' && globalThis.window
      && typeof globalThis.window.addEventListener === 'function')
      ? globalThis.window : null;
    this._doc = (this._win && this._win.document
      && typeof this._win.document.addEventListener === 'function')
      ? this._win.document : null;
    this._loadSettings();

    this.resetJoin();

    this._onKeyDown = (e) => {
      if (!e || typeof e.code !== 'string' || !e.code) return;
      if (isEditableTarget(e)) { this._keys.delete(e.code); return; }
      // Raccourcis navigateur/OS (Ctrl+F, Cmd+…) : ne pas les avaler ni
      // les transformer en action de jeu.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (MAPPED_CODES.has(e.code)) e.preventDefault();
      // Répétition automatique : jamais un nouvel appui. Le garde-fou
      // _keys.has couvre les environnements qui ne posent pas e.repeat.
      if (e.repeat || this._keys.has(e.code)) return;
      this._keys.add(e.code);
      if (MAPPED_CODES.has(e.code)) this._queuedPresses.add(e.code);
    };
    this._onKeyUp = (e) => {
      if (!e || typeof e.code !== 'string') return;
      if (isEditableTarget(e)) { this._keys.delete(e.code); return; }
      if (MAPPED_CODES.has(e.code)) e.preventDefault();
      this._keys.delete(e.code);
      // La file n'est pas purgée : un tap bref doit survivre jusqu'au poll.
    };
    // Perte de focus / onglet masqué : les keyup peuvent ne jamais arriver.
    // On purge touches tenues ET appuis en file, sinon touche coincée en
    // revenant, ou confirmer fantôme consommé à la reprise.
    this._onBlur = () => { this._keys.clear(); this._queuedPresses.clear(); };
    this._onVisibility = () => { if (this._doc && this._doc.hidden) this._onBlur(); };
    this._onPadConnected = (e) => {
      this._refreshGamepadList();
      if (typeof this.onConnect === 'function') this.onConnect(e.gamepad);
    };
    this._onPadDisconnected = (e) => {
      this._padSeen.delete(e.gamepad.index);
      for (const k of [...this._triggerState.keys()]) {
        if (k.startsWith(`${e.gamepad.index}:`)) this._triggerState.delete(k);
      }
      this._refreshGamepadList();
      const playerIndex = this.joinState.findIndex(
        (j) => j.source === 'gamepad' && j.gamepadIndex === e.gamepad.index,
      );
      // L'attribution est conservée (index + id) : si la manette revient,
      // même sur un autre index, le joueur la récupère (voir update()).
      // Le moteur met le jeu en pause via ce callback, une seule fois.
      if (playerIndex !== -1) this._notifyDisconnect(playerIndex, e.gamepad);
    };

    if (this._win) {
      this._win.addEventListener('keydown', this._onKeyDown);
      this._win.addEventListener('keyup', this._onKeyUp);
      this._win.addEventListener('blur', this._onBlur);
      this._win.addEventListener('gamepadconnected', this._onPadConnected);
      this._win.addEventListener('gamepaddisconnected', this._onPadDisconnected);
    }
    if (this._doc) this._doc.addEventListener('visibilitychange', this._onVisibility);
  }

  // Retire les écouteurs (bonus hors contrat, utile en test / rechargement).
  destroy() {
    if (this._win) {
      this._win.removeEventListener('keydown', this._onKeyDown);
      this._win.removeEventListener('keyup', this._onKeyUp);
      this._win.removeEventListener('blur', this._onBlur);
      this._win.removeEventListener('gamepadconnected', this._onPadConnected);
      this._win.removeEventListener('gamepaddisconnected', this._onPadDisconnected);
    }
    if (this._doc) this._doc.removeEventListener('visibilitychange', this._onVisibility);
    this._keys.clear();
    this._queuedPresses.clear();
  }

  // ---- Réglages manettes par joueur -------------------------------------

  _getStorage() {
    if (this._storageResolved) return this._storage;
    this._storageResolved = true;
    try {
      this._storage = globalThis.localStorage || null;
    } catch {
      this._storage = null; // accès refusé (Node, cookies bloqués, iframe…)
    }
    return this._storage;
  }

  _loadSettings() {
    const storage = this._getStorage();
    if (!storage || typeof storage.getItem !== 'function') return;
    try {
      const raw = storage.getItem(INPUT_STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return;
      if (Array.isArray(data.mappings)) {
        this._gamepadMappings = [
          sanitizeMapping(data.mappings[0]),
          sanitizeMapping(data.mappings[1]),
        ];
      }
      if (Array.isArray(data.deadzones)) {
        this._deadzones = [0, 1].map((playerIndex) => clamp(
          finite(data.deadzones[playerIndex], this.deadzone),
          DEADZONE_MIN,
          DEADZONE_MAX,
        ));
      }
    } catch {
      // Réglages illisibles ou stockage inaccessible : valeurs par défaut.
    }
  }

  _saveSettings() {
    const storage = this._getStorage();
    if (!storage || typeof storage.setItem !== 'function') return;
    try {
      storage.setItem(INPUT_STORAGE_KEY, JSON.stringify({
        mappings: this._gamepadMappings,
        deadzones: this._deadzones,
      }));
    } catch {
      // Quota / accès refusé : le réglage reste actif pour la session.
    }
  }

  // Mapping effectif action -> index de bouton (copie). Sans surcharge,
  // l'index principal par défaut est renvoyé ; le moteur continue
  // d'accepter les boutons secondaires par défaut (ex. bouclier LT et RT)
  // tant que l'action n'a pas été remappée.
  getGamepadMapping(playerIndex) {
    if (!validPlayerIndex(playerIndex)) return null;
    return { ...defaultGamepadMapping(), ...this._gamepadMappings[playerIndex] };
  }

  // Fusionne les surcharges valides (action connue, index entier 0–31).
  // Une action remappée ne répond plus qu'au bouton choisi. Renvoie le
  // mapping effectif, ou null si le joueur est invalide.
  setGamepadMapping(playerIndex, mapping) {
    if (!validPlayerIndex(playerIndex)) return null;
    this._gamepadMappings[playerIndex] = {
      ...this._gamepadMappings[playerIndex],
      ...sanitizeMapping(mapping),
    };
    this._saveSettings();
    return this.getGamepadMapping(playerIndex);
  }

  resetGamepadMapping(playerIndex) {
    if (!validPlayerIndex(playerIndex)) return null;
    this._gamepadMappings[playerIndex] = {};
    this._saveSettings();
    return this.getGamepadMapping(playerIndex);
  }

  getDeadzone(playerIndex) {
    return validPlayerIndex(playerIndex) ? this._deadzones[playerIndex] : null;
  }

  // Zone morte radiale du stick, bornée à 0,08–0,35. Renvoie la valeur
  // appliquée, ou null si le joueur est invalide.
  setDeadzone(playerIndex, value) {
    if (!validPlayerIndex(playerIndex)) return null;
    this._deadzones[playerIndex] = clamp(
      finite(value, this._deadzones[playerIndex]),
      DEADZONE_MIN,
      DEADZONE_MAX,
    );
    this._saveSettings();
    return this._deadzones[playerIndex];
  }

  // État brut de la manette attribuée au joueur, pour un écran de
  // calibration : axes non filtrés, boutons pressés, zone morte et mapping.
  getCalibrationState(playerIndex) {
    if (!validPlayerIndex(playerIndex)) return null;
    const base = {
      playerIndex,
      connected: false,
      gamepadIndex: null,
      id: null,
      label: null,
      axes: [],
      rawAxes: [],
      axisX: 0,
      axisY: 0,
      deadzone: this._deadzones[playerIndex],
      buttons: [],
      pressedButtons: [],
      mapping: this.getGamepadMapping(playerIndex),
    };
    const join = this.joinState[playerIndex];
    if (!join || join.source !== 'gamepad') return base;
    const pads = this._connectedGamepads();
    this._reconcileAssignments(pads);
    const gp = pads.find((g) => g.index === join.gamepadIndex);
    if (!gp) return base;

    const axes = Array.isArray(gp.axes)
      ? gp.axes.map((axis) => clamp(finite(axis), -1, 1))
      : [];
    const buttons = Array.isArray(gp.buttons)
      ? gp.buttons.map((button, index) => {
        const value = clamp(finite(button && button.value), 0, 1);
        return {
          index,
          pressed: !!(button && button.pressed === true) || value > TRIGGER_THRESHOLD,
          value,
        };
      })
      : [];
    const [axisX, axisY] = this._applyDeadzone(
      axes[0] || 0,
      axes[1] || 0,
      this._deadzones[playerIndex],
    );
    return {
      ...base,
      connected: true,
      gamepadIndex: gp.index,
      id: gp.id || null,
      label: gamepadLabel(gp),
      axes,
      rawAxes: [...axes],
      axisX,
      axisY,
      buttons,
      pressedButtons: buttons.filter((b) => b.pressed).map((b) => b.index),
    };
  }

  _applyDeadzone(ax, ay, deadzone) {
    const magnitude = Math.hypot(ax, ay);
    if (magnitude <= deadzone) return [0, 0];
    const scaled = Math.min(1, (magnitude - deadzone) / (1 - deadzone)) / magnitude;
    return [ax * scaled, ay * scaled];
  }

  _notifyDisconnect(playerIndex, gamepad) {
    if (this._disconnectNotified.has(playerIndex)) return;
    this._disconnectNotified.add(playerIndex);
    if (typeof this.onDisconnect === 'function') this.onDisconnect(playerIndex, gamepad);
  }

  // ---- Attribution des places -------------------------------------------

  resetJoin() {
    this.joinState = [
      { source: null, gamepadIndex: null, gamepadId: null, label: 'En attente' },
      { source: null, gamepadIndex: null, gamepadId: null, label: 'En attente' },
    ];
    // Un appui déjà consommé avant le reset ne doit pas rejoindre tout seul
    // (ex. le confirmer qui a ouvert l'écran d'attribution) — y compris un
    // tap bref encore en file, pas encore passé par update().
    for (const input of this._sources.values()) {
      for (const k of Object.keys(input.pressed)) input.pressed[k] = false;
      input.joinPressed = false;
    }
    this._queuedPresses.clear();
    this._disconnectNotified.clear();
    this.anyConfirmPressed = false;
    this._refreshGamepadList();
  }

  autoAssignKeyboard() {
    this.joinState = [
      { source: 'keyboard1', gamepadIndex: null, gamepadId: null, label: 'Clavier J1' },
      { source: 'keyboard2', gamepadIndex: null, gamepadId: null, label: 'Clavier J2' },
    ];
    this._disconnectNotified.clear();
    this._refreshGamepadList();
  }

  // Entraînement (et tout mode solo contre mannequin) : la manette qui a
  // navigué dans les menus (preferredIndex) devient Joueur 1, sans jamais
  // être écrasée par un autoAssignKeyboard. Une manette déjà attribuée
  // est conservée ; attribuée en J2 seule, elle passe en J1 (le mannequin
  // n'a pas d'entrée). Sans manette manifestée, les claviers déjà en
  // place sont conservés et seules les places vides sont complétées.
  // Renvoie la source de J1 ('gamepad' | 'keyboard1').
  assignTrainingPad(preferredIndex = null, options = {}) {
    const pads = this._connectedGamepads();
    this._reconcileAssignments(pads);
    const connected = (join) => join.source === 'gamepad'
      && pads.some((g) => g.index === join.gamepadIndex);
    const keyboard = (slot) => ({
      source: slot === 0 ? 'keyboard1' : 'keyboard2',
      gamepadIndex: null, gamepadId: null,
      label: slot === 0 ? 'Clavier J1' : 'Clavier J2',
    });
    const asPad = (gp) => ({
      source: 'gamepad', gamepadIndex: gp.index, gamepadId: gp.id || null,
      label: gamepadLabel(gp),
    });
    const [j1, j2] = this.joinState;
    if (connected(j1)
      && (preferredIndex === null || preferredIndex === j1.gamepadIndex)) {
      if (!j2.source) this.joinState[1] = keyboard(1);
    } else if (connected(j2)
      && (preferredIndex === null || preferredIndex === j2.gamepadIndex)) {
      this.joinState[0] = { ...j2 };
      this.joinState[1] = keyboard(1);
    } else {
      const gp = preferredIndex === null ? null
        : pads.find((g) => g.index === preferredIndex);
      if (gp) {
        this.joinState[0] = asPad(gp);
        // Le mannequin ne pilote rien : J2 repasse au clavier sauf si une
        // autre manette y est déjà attribuée (pause possible à deux).
        if (!connected(j2) || j2.gamepadIndex === gp.index) {
          this.joinState[1] = keyboard(1);
        }
      } else {
        if (!j1.source || (j1.source === 'gamepad' && !connected(j1))) {
          this.joinState[0] = keyboard(0);
        }
        if (!this.joinState[1].source) this.joinState[1] = keyboard(1);
      }
    }
    this._disconnectNotified.delete(0);
    // Prise de main en plein entraînement : l'appui qui attribue doit
    // aussi agir. Oublier l'état précédent de la manette fait ressortir
    // le front montant à l'update suivant si le bouton est encore tenu.
    // Jamais depuis les menus : le A qui lance ne doit pas faire sauter.
    if (options.replayPress && this.joinState[0].source === 'gamepad') {
      this._prev.delete(`gamepad:${this.joinState[0].gamepadIndex}`);
    }
    this._refreshGamepadList(pads);
    return this.joinState[0].source;
  }

  // À appeler après update() sur l'écran d'attribution 2 joueurs.
  // Attribue Joueur 1 puis Joueur 2 à la première source libre qui se
  // manifeste : n'importe quel bouton ou mouvement franc du stick pour
  // une manette (y compris l'appui qui vient de la réveiller), confirmer
  // ou attaque pour un clavier. Renvoie true quand les deux places sont
  // prises.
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

  // Mode IA : attribue Joueur 1 à la première source qui se manifeste
  // (mêmes règles que pollJoin), Joueur 2 reste à l'IA.
  // Renvoie true dès que Joueur 1 est attribué.
  assignSolo() {
    this.joinState[1] = { source: null, gamepadIndex: null, gamepadId: null, label: 'IA' };
    if (this.joinState[0].source === null) {
      const candidate = this._joinCandidates()[0];
      if (!candidate) { this._refreshGamepadList(); return false; }
      this.joinState[0] = candidate;
    }
    this._refreshGamepadList();
    return true;
  }

  _isSourceTaken(candidate) {
    // Par index uniquement : deux manettes du même modèle partagent le
    // même id, l'index est le seul élément qui les distingue quand elles
    // sont branchées en même temps.
    return this.joinState.some((j) => j.source === candidate.source
      && (candidate.source !== 'gamepad' || j.gamepadIndex === candidate.gamepadIndex));
  }

  // Sources libres s'étant manifestées cette frame (joinPressed, calculé
  // dans update), dans un ordre déterministe : manettes (par index),
  // clavier J1, clavier J2.
  _joinCandidates() {
    const candidates = [];
    const pressedJoin = (id) => {
      const input = this._sources.get(id);
      return !!input && input.joinPressed === true;
    };
    for (const gp of this._connectedGamepads()) {
      if (pressedJoin(`gamepad:${gp.index}`)) {
        candidates.push({
          source: 'gamepad', gamepadIndex: gp.index, gamepadId: gp.id || null,
          label: gamepadLabel(gp),
        });
      }
    }
    if (pressedJoin('keyboard1')) {
      candidates.push({ source: 'keyboard1', gamepadIndex: null, gamepadId: null, label: 'Clavier J1' });
    }
    if (pressedJoin('keyboard2')) {
      candidates.push({ source: 'keyboard2', gamepadIndex: null, gamepadId: null, label: 'Clavier J2' });
    }
    return candidates;
  }

  // ---- Vibration ---------------------------------------------------------

  // Renvoie une promesse résolue à true si la vibration a été envoyée.
  rumble(playerIndex, durationMs = 200, strong = 0.7, weak = 0.4) {
    const join = this.joinState[playerIndex];
    if (!join || join.source !== 'gamepad') return Promise.resolve(false);
    const pads = this._connectedGamepads();
    this._reconcileAssignments(pads);
    const gp = pads.find((g) => g.index === join.gamepadIndex);
    if (!gp) return Promise.resolve(false);
    const duration = clamp(finite(durationMs), 0, 5000);
    const strongMagnitude = clamp(finite(strong), 0, 1);
    const weakMagnitude = clamp(finite(weak), 0, 1);
    try {
      if (gp.vibrationActuator && typeof gp.vibrationActuator.playEffect === 'function') {
        // Promise.resolve : certains navigateurs renvoient undefined au
        // lieu d'une promesse ; .then direct planterait alors que la
        // vibration est partie. Rejet (effet non supporté, page cachée)
        // et exception synchrone sont absorbés de la même façon.
        return Promise.resolve(
          gp.vibrationActuator.playEffect('dual-rumble', {
            duration, strongMagnitude, weakMagnitude, startDelay: 0,
          }),
        ).then(() => true).catch(() => false);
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

  // Réattribue chaque place manette à la manette physique d'origine.
  // L'index Gamepad n'est pas stable : débranchée/rebranchée (ou dongle
  // Bluetooth qui se réveille), la même manette peut revenir sur un autre
  // index, et une autre manette peut prendre l'ancien. Sans réconciliation
  // par id, le joueur perd sa manette ou hérite de celle de l'autre.
  _reconcileAssignments(pads) {
    this.joinState.forEach((join, slot) => {
      if (join.source !== 'gamepad') return;
      const atIndex = pads.find((g) => g.index === join.gamepadIndex);
      if (atIndex && (!join.gamepadId || atIndex.id === join.gamepadId)) {
        join.gamepadId = atIndex.id || join.gamepadId;
        this._disconnectNotified.delete(slot);
        return;
      }
      // Candidats : même id, pas déjà la place de l'autre joueur. Si deux
      // manettes identiques (même id) sont candidates, impossible de
      // trancher : on attend, l'index d'origine fera foi si elle y revient.
      const other = this.joinState[1 - slot];
      const candidates = join.gamepadId
        ? pads.filter((g) => g.id === join.gamepadId
          && !(other.source === 'gamepad' && other.gamepadIndex === g.index))
        : [];
      if (candidates.length === 1) {
        join.gamepadIndex = candidates[0].index;
        join.label = gamepadLabel(candidates[0]);
        this._disconnectNotified.delete(slot);
      } else if (atIndex && join.gamepadId && atIndex.id !== join.gamepadId) {
        // Une autre manette occupe l'ancien index : ne pas la piloter à la
        // place du joueur. -1 = en attente du retour de la sienne.
        join.gamepadIndex = -1;
      }
    });
  }

  update() {
    const pads = this._connectedGamepads();
    this._reconcileAssignments(pads);

    // Déconnexion détectée par poll (événement manqué ou non émis) :
    // signalée une fois, comme par l'événement gamepaddisconnected.
    this.joinState.forEach((join, slot) => {
      if (join.source !== 'gamepad') return;
      if (!pads.some((g) => g.index === join.gamepadIndex)) {
        this._notifyDisconnect(slot, null);
      }
    });

    // Consomme la file d'appuis clavier : chaque tap entre deux frames
    // produit exactement un pressed, jamais zéro, jamais deux.
    const queued = this._queuedPresses;
    this._queuedPresses = new Set();

    const sources = new Map();
    sources.set('keyboard1', this._keyboardInput(KEYBOARD1, queued));
    sources.set('keyboard2', this._keyboardInput(KEYBOARD2, queued));
    for (const gp of pads) {
      const playerIndex = this.joinState.findIndex(
        (j) => j.source === 'gamepad' && j.gamepadIndex === gp.index,
      );
      const input = this._gamepadInput(gp, playerIndex === -1 ? null : playerIndex);
      // Manette qui vient d'apparaître (branchement/reconnexion) : amorcer
      // l'état précédent avec l'état courant, sinon un bouton déjà tenu
      // (celui qui a réveillé la manette) déclenche attaque/pause fantôme.
      input._isNewPad = !this._padSeen.has(gp.index);
      sources.set(`gamepad:${gp.index}`, input);
    }
    this._padSeen = new Set(pads.map((g) => g.index));

    // Fronts montants : pressed = vrai uniquement la frame de l'appui.
    const menuPads = [];
    for (const [id, input] of sources) {
      const prev = this._prev.get(id);
      for (const a of ACTIONS) {
        input.pressed[a] = !input._isNewPad
          && ((input.held[a] && !(prev && prev.held[a]))
            || !!(input._forcePressed && input._forcePressed[a]));
      }
      for (const d of DIRECTIONS) {
        input.pressed[d] = !input._isNewPad
          && ((input._dirs[d] && !(prev && prev.dirs[d]))
            || !!(input._forcePressed && input._forcePressed[d]));
      }
      // Manifestation pour l'écran d'attribution. Manette : n'importe
      // quel bouton ou mouvement franc du stick, en front montant — sauf
      // la frame d'apparition, où l'état tenu compte immédiatement :
      // c'est l'appui qui a réveillé la manette, il doit rejoindre, pas
      // être avalé. Les pressed d'actions restent supprimés cette
      // frame-là (pas d'attaque/pause fantôme), seul joinPressed passe.
      // Clavier : confirmer ou attaque, comme avant.
      if (id.startsWith('gamepad:')) {
        input.joinPressed = input._isNewPad
          ? !!(input._anyButton || input._stickActive)
          : !!((input._anyButton && !(prev && prev.anyButton))
            || (input._stickActive && !(prev && prev.stickActive)));
      } else {
        input.joinPressed = !!(input.pressed.confirm || input.pressed.attack);
      }
      this._prev.set(id, {
        held: { ...input.held },
        dirs: { ...input._dirs },
        anyButton: !!input._anyButton,
        stickActive: !!input._stickActive,
      });
      // Vue menus : chaque manette connectée, même non attribuée (le menu
      // principal se navigue avant l'attribution). dirs = directions
      // tenues (stick seuillé avec hystérésis + croix), confirm/back en
      // front montant, remappage du joueur attribué respecté. La frame
      // d'apparition supprime les fronts : l'appui de réveil ne confirme
      // ni ne fait retour dans un menu.
      if (id.startsWith('gamepad:')) {
        const index = Number(id.slice('gamepad:'.length));
        const assignedTo = this.joinState.findIndex(
          (j) => j.source === 'gamepad' && j.gamepadIndex === index,
        );
        menuPads.push({
          index,
          assignedTo: assignedTo === -1 ? null : assignedTo,
          axisX: input.axisX,
          axisY: input.axisY,
          dirs: { ...input._dirs },
          confirmPressed: input.pressed.confirm,
          backPressed: input.pressed.back,
          pausePressed: input.pressed.pause,
          // Tout appui franc (bouton quelconque ou stick) : permet à une
          // manette non attribuée de prendre la main en entraînement.
          anyPressed: input.joinPressed === true,
          confirmHeld: input.held.confirm,
          backHeld: input.held.back,
        });
      }
      delete input._dirs;
      delete input._isNewPad;
      delete input._forcePressed;
      delete input._anyButton;
      delete input._stickActive;
    }
    // Oublie l'état des manettes déconnectées (le retour est traité comme
    // une nouvelle manette ci-dessus, sans appui fantôme).
    for (const id of [...this._prev.keys()]) {
      if (!sources.has(id)) this._prev.delete(id);
    }
    this._sources = sources;

    this.menuPads = menuPads;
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

  _keyboardInput(map, queued = new Set()) {
    const input = neutralInput();
    // Tenu maintenant OU tapé entre deux frames : le tap bref vaut une
    // frame de held+pressed, puis retombe à la frame suivante.
    const active = (code) => this._keys.has(code) || queued.has(code);
    const dirs = {};
    for (const d of DIRECTIONS) {
      dirs[d] = map[d].some(active);
    }
    input.axisX = (dirs.right ? 1 : 0) - (dirs.left ? 1 : 0);
    input.axisY = (dirs.down ? 1 : 0) - (dirs.up ? 1 : 0);
    // Bas tout-ou-rien : le moteur distingue tap bref (traversée de
    // plateforme fine) et maintien (accroupi), là où le stick se juge
    // à la vitesse d'axe (tilt lent = accroupi, flick = traversée).
    input.downDigital = !!dirs.down;
    input.stickAxisY = 0;
    for (const a of ACTIONS) {
      input.held[a] = map[a].some(active);
    }
    input._dirs = dirs;
    // Relâché puis retapé entre deux frames : prev.held est encore vrai,
    // le front montant serait invisible sans ce forçage explicite.
    input._forcePressed = {};
    for (const a of ACTIONS) input._forcePressed[a] = map[a].some((c) => queued.has(c));
    for (const d of DIRECTIONS) input._forcePressed[d] = map[d].some((c) => queued.has(c));
    return input;
  }

  _gamepadInput(gp, playerIndex = null) {
    const input = neutralInput();
    const buttonDown = (i) => {
      const b = gp.buttons && gp.buttons[i];
      if (!b) return false;
      const value = finite(b.value);
      // Gâchettes analogiques : hystérésis, sinon une valeur qui oscille
      // autour du seuil fait clignoter le bouclier et redéclenche pressed.
      if (i === 6 || i === 7) {
        const key = `${gp.index}:${i}`;
        const was = this._triggerState.get(key) === true;
        const down = was ? value > TRIGGER_THRESHOLD - 0.15 : value > TRIGGER_THRESHOLD;
        this._triggerState.set(key, down);
        return down || b.pressed === true;
      }
      return b.pressed === true || value > TRIGGER_THRESHOLD;
    };

    // Stick gauche avec zone morte radiale, amplitude rééchelonnée.
    // finite() : un axe NaN (manette exotique, déconnexion en cours)
    // donnerait axisX NaN et casserait la physique du combattant.
    const deadzone = validPlayerIndex(playerIndex)
      ? this._deadzones[playerIndex]
      : this.deadzone;
    let [ax, ay] = this._applyDeadzone(
      clamp(finite(gp.axes && gp.axes[0]), -1, 1),
      clamp(finite(gp.axes && gp.axes[1]), -1, 1),
      deadzone,
    );

    // Croix directionnelle : prioritaire sur le stick, valeur pleine.
    const dpad = {
      left: buttonDown(PAD_DPAD.left),
      right: buttonDown(PAD_DPAD.right),
      up: buttonDown(PAD_DPAD.up),
      down: buttonDown(PAD_DPAD.down),
    };
    // Axe analogique conservé avant l'écrasement par la croix : le
    // moteur mesure la vitesse du stick (flick) séparément du bas
    // digital de la croix (tap/maintien comme le clavier).
    input.stickAxisY = clamp(ay, -1, 1);
    input.downDigital = !!dpad.down;
    if (dpad.left || dpad.right) ax = (dpad.right ? 1 : 0) - (dpad.left ? 1 : 0);
    if (dpad.up || dpad.down) ay = (dpad.down ? 1 : 0) - (dpad.up ? 1 : 0);

    input.axisX = clamp(ax, -1, 1);
    input.axisY = clamp(ay, -1, 1);
    const overrides = validPlayerIndex(playerIndex)
      ? this._gamepadMappings[playerIndex]
      : {};
    for (const a of ACTIONS) {
      const buttons = validButtonIndex(overrides[a]) ? [overrides[a]] : PAD_BUTTONS[a];
      input.held[a] = buttons.some(buttonDown);
    }
    // Directions du stick avec hystérésis : un stick tenu près du seuil
    // (ou qui dérive) ne doit pas produire une rafale de pressed.
    const prevDirs = (this._prev.get(`gamepad:${gp.index}`) || {}).dirs || {};
    const dirOn = (value, was) => value > (was ? DIRECTION_THRESHOLD - 0.15 : DIRECTION_THRESHOLD);
    input._dirs = {
      left: dpad.left || dirOn(-input.axisX, prevDirs.left),
      right: dpad.right || dirOn(input.axisX, prevDirs.right),
      up: dpad.up || dirOn(-input.axisY, prevDirs.up),
      down: dpad.down || dirOn(input.axisY, prevDirs.down),
    };
    // Pour l'attribution : n'importe quel bouton physique compte, même
    // hors mapping (Select, Home, boutons d'une manette non standard),
    // ainsi qu'un mouvement franc de l'un des deux sticks.
    const buttons = Array.isArray(gp.buttons) ? gp.buttons : [];
    input._anyButton = buttons.some((b, i) => !!b && buttonDown(i));
    const axes = Array.isArray(gp.axes) ? gp.axes : [];
    const stickMag = (i) => Math.hypot(
      clamp(finite(axes[i]), -1, 1),
      clamp(finite(axes[i + 1]), -1, 1),
    );
    input._stickActive = stickMag(0) > 0.6 || stickMag(2) > 0.6;
    return input;
  }

  _connectedGamepads() {
    const nav = typeof globalThis !== 'undefined' ? globalThis.navigator : null;
    if (!nav || typeof nav.getGamepads !== 'function') {
      this.rawGamepadCount = 0;
      return [];
    }
    try {
      const raw = [...nav.getGamepads()];
      this.rawGamepadCount = raw.filter((gp) => gp).length;
      // Aucun filtre sur gp.mapping : une manette non standard (mapping
      // vide) est listée et pilotée avec le mapping par défaut, comme
      // une manette standard. Seuls les emplacements vides et les
      // manettes explicitement déconnectées sont écartés.
      return raw.filter((gp) => gp && gp.connected);
    } catch {
      this.rawGamepadCount = 0;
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
