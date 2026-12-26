// ai.js — Intelligence artificielle du combattant contrôlé par l'ordinateur.
//
// Machine à états : approche, attaque, spécial, défense, récupération, ultime.
// La récupération est prioritaire sur tout le reste et n'est jamais annulée
// par une « erreur » de difficulté : seule sa réactivité varie. L'IA produit
// exactement le même format d'entrée qu'un joueur humain (voir CONTRACT.md)
// et ne bénéficie d'aucun avantage de statistiques.

const DIFFICULTIES = {
  facile: {
    reactionTime: 0.38, // secondes entre deux décisions
    errorRate: 0.3, // probabilité d'hésitation / mauvaise action par décision
    attackInterval: 0.95, // délai minimal entre deux attaques légères
    specialInterval: 1.7, // délai minimal entre deux spéciaux
    defenseChance: 0.18, // probabilité de se défendre quand l'adversaire approche
    dodgeShare: 0.2, // part d'esquives dans les défenses
    defenseCooldown: 1.8, // délai minimal entre deux défenses
    ultDelay: 1.5, // secondes avant de déclencher l'ultime prêt
    jumpFollowChance: 0.35, // probabilité de suivre l'adversaire en hauteur
    recoveryFallSpeed: 260, // vitesse de chute avant le double saut de récupération
    recoverySpecialDelay: 0.45, // délai entre double saut et spécial haut
  },
  normal: {
    reactionTime: 0.22,
    errorRate: 0.14,
    attackInterval: 0.6,
    specialInterval: 1.15,
    defenseChance: 0.38,
    dodgeShare: 0.35,
    defenseCooldown: 1.3,
    ultDelay: 0.6,
    jumpFollowChance: 0.65,
    recoveryFallSpeed: 170,
    recoverySpecialDelay: 0.3,
  },
  difficile: {
    reactionTime: 0.11,
    errorRate: 0.04,
    attackInterval: 0.38,
    specialInterval: 0.8,
    defenseChance: 0.62,
    dodgeShare: 0.5,
    defenseCooldown: 0.9,
    ultDelay: 0.12,
    jumpFollowChance: 0.9,
    recoveryFallSpeed: 90,
    recoverySpecialDelay: 0.18,
  },
};

const MELEE_RANGE = 98; // portée horizontale d'une attaque légère (px)
const MELEE_VERTICAL = 78; // écart vertical maximal pour frapper
const SPECIAL_MIN = 150; // distance minimale pour un spécial à distance
const SPECIAL_MAX = 540; // distance maximale utile d'un spécial
const ULT_RANGE = 680; // distance maximale pour déclencher l'ultime

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function emptyInput() {
  return {
    axisX: 0,
    axisY: 0,
    held: {
      jump: false, attack: false, special: false, shield: false,
      dodge: false, ult: false, pause: false, confirm: false, back: false,
    },
    pressed: {
      jump: false, attack: false, special: false, shield: false,
      dodge: false, ult: false, pause: false, confirm: false, back: false,
      left: false, right: false, up: false, down: false,
    },
  };
}

// createAI(difficulty) -> { update(view, dt) -> input, reset(), state }
// difficulty : 'facile' | 'normal' | 'difficile' (défaut 'normal').
// Le second paramètre rng est optionnel et sert aux tests déterministes.
export function createAI(difficulty = 'normal', rng = Math.random) {
  const cfg = DIFFICULTIES[difficulty] || DIFFICULTIES.normal;

  let state = 'approche';
  let decisionTimer = 0; // temps avant la prochaine décision
  let attackTimer = 0; // temps avant de pouvoir réattaquer
  let specialTimer = 0; // temps avant de pouvoir relancer un spécial
  let defenseTimer = 0; // durée restante de bouclier
  let defenseCooldown = 0; // temps avant de pouvoir se défendre à nouveau
  let ultTimer = null; // compte à rebours avant ultime (null = pas prêt)
  let recoveryStage = 0; // 0 : retour, 1 : double saut fait, 2 : spécial haut fait
  let recoveryTimer = 0; // temps depuis le double saut de récupération
  let recovering = false; // verrou : récupération jusqu'au retour en sécurité
  let hesitateTimer = 0; // erreur en cours : l'IA ne fait rien
  let wrongWayTimer = 0; // erreur en cours : l'IA part du mauvais côté
  let prevAxisX = 0;
  let prevAxisY = 0;

  function reset() {
    state = 'approche';
    decisionTimer = 0;
    attackTimer = 0;
    specialTimer = 0;
    defenseTimer = 0;
    defenseCooldown = 0;
    ultTimer = null;
    recoveryStage = 0;
    recoveryTimer = 0;
    recovering = false;
    hesitateTimer = 0;
    wrongWayTimer = 0;
    prevAxisX = 0;
    prevAxisY = 0;
  }

  // Vrai si l'IA est hors de l'arène ou sous la plateforme principale,
  // donc en danger d'éjection et devant récupérer.
  function needsRecovery(self, stage) {
    if (self.onGround) return false;
    const main = stage.main;
    const offSide = self.x < main.left - 15 || self.x > main.right + 15;
    // Aucune plateforme sous la principale : des pieds sous son niveau en
    // l'air signifient toujours un danger d'éjection.
    const belowStage = self.y > main.top + 5;
    // En l'air au-dessus de la plateforme : chute normale, pas de récupération.
    // Sur le côté mais très haut : on dérive vers l'arène, récupération aussi
    // (elle gère ce cas sans gaspiller le double saut trop tôt).
    return offSide || belowStage;
  }

  // Entrée de récupération : revenir vers l'arène, double saut puis spécial
  // haut, dans cet ordre, sans jamais attaquer ni fast-fall.
  function recoveryInput(self, stage, dt, input) {
    state = 'recuperation';
    const main = stage.main;
    const belowStage = self.y > main.top + 10;
    // Remontée rapide près de la surface : on va repasser au-dessus, pas
    // besoin de contourner par un bord.
    const risingThrough = self.vy < -180 && self.y < main.top + 70;
    const underPlatform =
      belowStage && !risingThrough && self.x >= main.left && self.x <= main.right;

    // Cible : le point sûr le plus proche. Sous la plateforme, il faut
    // d'abord sortir par le bord le plus proche avant de remonter.
    let targetX;
    if (underPlatform) {
      const distLeft = self.x - main.left;
      const distRight = main.right - self.x;
      targetX = distLeft < distRight ? main.left - 45 : main.right + 45;
    } else {
      // Sous le niveau de la plateforme, viser plus profondément vers le
      // centre pour ne pas rester collé sous le bord.
      const inset = belowStage ? 115 : 55;
      targetX = clamp(self.x, main.left + inset, main.right - inset);
    }
    const dx = targetX - self.x;
    input.axisX = clamp(dx / 60, -1, 1);
    if (Math.abs(dx) > 12 && Math.abs(input.axisX) < 0.55) {
      input.axisX = Math.sign(dx) * 0.55;
    }
    input.axisY = 0;

    const jumpsLeft = typeof self.jumpsLeft === 'number' ? self.jumpsLeft : 1;
    const falling = self.vy > cfg.recoveryFallSpeed;
    const deepBelow = self.y > main.top + 150;
    const nearEdge =
      Math.abs(self.x - main.left) < 190 || Math.abs(self.x - main.right) < 190;

    if (recoveryStage === 0) {
      // Double saut quand on retombe, ou tout de suite si on est très bas.
      // Si on est encore haut au-dessus de l'arène, on le conserve.
      const highAbove = self.y < main.top - 190 && !belowStage;
      if (!highAbove && jumpsLeft > 0 && (falling || deepBelow)) {
        input.pressed.jump = true;
        input.held.jump = true;
        recoveryStage = 1;
        recoveryTimer = 0;
      } else if (jumpsLeft <= 0 && (falling || belowStage) && nearEdge) {
        // Plus de saut : spécial haut directement.
        input.axisY = -1;
        input.pressed.special = true;
        input.held.special = true;
        recoveryStage = 2;
      }
    } else if (recoveryStage === 1) {
      recoveryTimer += dt;
      // Spécial haut après le double saut : à l'apex ou après le délai de
      // difficulté, et seulement si on est assez près d'un bord ou sous
      // le niveau de la plateforme (sinon on dérive encore vers l'arène).
      const apexReached = self.vy > -30;
      const delayDone = recoveryTimer >= cfg.recoverySpecialDelay;
      const stillBelow = self.y > main.top - 60;
      if ((apexReached || delayDone) && (nearEdge || stillBelow) && !underPlatform) {
        input.axisY = -1;
        input.pressed.special = true;
        input.held.special = true;
        recoveryStage = 2;
      }
    }
    // recoveryStage 2 : spécial déjà utilisé, on dérive vers l'arène.
    return input;
  }

  function update(view, dt) {
    const input = emptyInput();
    if (!view || !view.self || !view.foe || !view.stage) return input;
    const step = clamp(typeof dt === 'number' && dt > 0 ? dt : 1 / 60, 0, 0.1);
    const self = view.self;
    const foe = view.foe;
    const stage = view.stage;
    const main = stage.main;

    attackTimer = Math.max(0, attackTimer - step);
    specialTimer = Math.max(0, specialTimer - step);
    defenseTimer = Math.max(0, defenseTimer - step);
    defenseCooldown = Math.max(0, defenseCooldown - step);
    hesitateTimer = Math.max(0, hesitateTimer - step);
    wrongWayTimer = Math.max(0, wrongWayTimer - step);

    // --- Priorité absolue : récupération -------------------------------
    // Verrouillée jusqu'au retour en sécurité (au sol, ou nettement
    // au-dessus de la plateforme principale) pour ne pas repasser en
    // mode combat pendant la remontée au bord de l'arène.
    const safe =
      self.onGround ||
      (self.x > main.left + 20 &&
        self.x < main.right - 20 &&
        self.y < main.top - 40);
    if (safe) recovering = false;
    if (needsRecovery(self, stage) || (recovering && !safe)) {
      recovering = true;
      if (!self.ultReady) ultTimer = null;
      const recovery = recoveryInput(self, stage, step, input);
      finishAxes(recovery);
      return recovery;
    }
    if (safe) {
      recoveryStage = 0;
      recoveryTimer = 0;
    }

    const dx = foe.x - self.x;
    const dy = foe.y - self.y;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    const dirToFoe = dx >= 0 ? 1 : -1;

    // --- Ultime : dès qu'il est prêt et l'adversaire à portée ----------
    if (self.ultReady) {
      if (ultTimer === null) ultTimer = cfg.ultDelay;
      if (adx <= ULT_RANGE && ady <= 320) {
        ultTimer -= step;
        if (ultTimer <= 0) {
          state = 'ultime';
          input.axisX = dirToFoe * 0.4;
          input.pressed.ult = true;
          input.held.ult = true;
          ultTimer = null;
          finishAxes(input);
          return input;
        }
      }
    } else {
      ultTimer = null;
    }

    // --- Défense en cours : maintenir le bouclier -----------------------
    if (defenseTimer > 0) {
      state = 'defense';
      input.held.shield = true;
      input.axisX = 0;
      finishAxes(input);
      return input;
    }

    // --- Erreurs de difficulté en cours ---------------------------------
    if (hesitateTimer > 0) {
      state = 'attente';
      finishAxes(input);
      return input;
    }
    if (wrongWayTimer > 0) {
      state = 'approche';
      input.axisX = -dirToFoe;
      finishAxes(input);
      return input;
    }

    // --- Mouvement continu entre deux décisions : approche --------------
    state = 'approche';
    // Ne pas suivre l'adversaire hors de l'arène au sol : s'arrêter au bord.
    const foeOffStage = foe.x < main.left || foe.x > main.right;
    const selfNearEdge =
      self.onGround &&
      ((dirToFoe < 0 && self.x < main.left + 45) ||
        (dirToFoe > 0 && self.x > main.right - 45));
    if (adx > MELEE_RANGE * 0.8 && !(foeOffStage && selfNearEdge)) {
      input.axisX = dirToFoe;
    } else if (adx < 34) {
      // Trop collé : reculer légèrement pour garder une distance de frappe.
      input.axisX = -dirToFoe * 0.6;
    }
    // En l'air au-dessus de l'adversaire : se replacer horizontalement.
    if (!self.onGround && adx > 30) input.axisX = dirToFoe;

    // --- Décisions au rythme du temps de réaction -----------------------
    decisionTimer -= step;
    if (decisionTimer > 0) {
      finishAxes(input);
      return input;
    }
    decisionTimer = cfg.reactionTime;

    // Erreur : hésitation ou mauvais côté (jamais en récupération).
    if (rng() < cfg.errorRate) {
      if (rng() < 0.55) hesitateTimer = cfg.reactionTime * (0.8 + rng());
      else wrongWayTimer = cfg.reactionTime * (0.7 + rng() * 0.8);
      finishAxes(input);
      return input;
    }

    const foeApproachingFast =
      adx < 190 &&
      Math.sign(foe.vx || 0) === -dirToFoe &&
      Math.abs(foe.vx || 0) > 240;
    const selfInDanger = (self.percent || 0) >= 95;
    const defenseBoost = selfInDanger ? 0.18 : 0;

    // Défense : adversaire proche qui charge, ou réflexe aléatoire à portée.
    if (
      self.onGround &&
      defenseCooldown <= 0 &&
      adx < 165 &&
      ady < 110 &&
      (foeApproachingFast || rng() < cfg.defenseChance + defenseBoost)
    ) {
      state = 'defense';
      defenseCooldown = cfg.defenseCooldown;
      if (rng() < cfg.dodgeShare) {
        input.pressed.dodge = true;
        input.held.dodge = true;
        input.axisX = -dirToFoe; // esquive en reculant
      } else {
        input.pressed.shield = true;
        input.held.shield = true;
        input.axisX = 0;
        defenseTimer = 0.32 + rng() * 0.3;
      }
      finishAxes(input);
      return input;
    }

    // Attaque légère à portée, orientée selon la position de l'adversaire.
    const cooldowns = self.cooldowns || {};
    const attackReady = attackTimer <= 0 && !(cooldowns.attack > 0);
    if (adx <= MELEE_RANGE && ady <= MELEE_VERTICAL && attackReady) {
      state = 'attaque';
      input.pressed.attack = true;
      input.held.attack = true;
      if (dy < -46) {
        input.axisY = -1; // anti-aérien
        input.axisX = dirToFoe * 0.4;
      } else if (dy > 46 && self.onGround) {
        input.axisY = 1; // balayage
        input.axisX = dirToFoe * 0.4;
      } else {
        input.axisY = 0;
        input.axisX = dirToFoe; // coup avant
      }
      attackTimer = cfg.attackInterval * (0.85 + rng() * 0.4);
      finishAxes(input);
      return input;
    }

    // Spécial à distance : projectile / attaque élémentaire vers l'adversaire.
    const specialReady = specialTimer <= 0 && !(cooldowns.special > 0);
    if (
      specialReady &&
      adx >= SPECIAL_MIN &&
      adx <= SPECIAL_MAX &&
      ady <= 95
    ) {
      state = 'special';
      input.axisX = dirToFoe;
      input.axisY = 0;
      input.pressed.special = true;
      input.held.special = true;
      specialTimer = cfg.specialInterval * (0.85 + rng() * 0.5);
      finishAxes(input);
      return input;
    }

    // Suivre l'adversaire en hauteur : saut, puis double saut si besoin.
    if (dy < -105 && adx < 260 && rng() < cfg.jumpFollowChance) {
      if (self.onGround) {
        input.pressed.jump = true;
        input.held.jump = true;
        input.axisX = dirToFoe;
        finishAxes(input);
        return input;
      }
      const jumpsLeft = typeof self.jumpsLeft === 'number' ? self.jumpsLeft : 0;
      if (jumpsLeft > 0 && self.vy > 40) {
        input.pressed.jump = true;
        input.held.jump = true;
        input.axisX = dirToFoe;
        finishAxes(input);
        return input;
      }
    }

    // Adversaire en dessous alors qu'on est sur une plateforme fine :
    // descendre à travers (bas + saut) pour le rejoindre.
    if (
      self.onGround &&
      dy > 95 &&
      self.y < main.top - 20 &&
      adx < 240
    ) {
      input.axisY = 1;
      input.pressed.jump = true;
      input.held.jump = true;
      input.axisX = dirToFoe * 0.5;
      finishAxes(input);
      return input;
    }

    // En l'air, loin au-dessus de l'adversaire : chute rapide pour redescendre
    // vite, seulement au-dessus de l'arène (jamais hors stage).
    if (
      !self.onGround &&
      dy > 170 &&
      self.x > main.left + 30 &&
      self.x < main.right - 30 &&
      self.vy > 0
    ) {
      input.axisY = 1;
    }

    finishAxes(input);
    return input;
  }

  // pressed directionnels : vrai uniquement la frame où l'axe franchit le seuil.
  function finishAxes(input) {
    input.axisX = clamp(input.axisX, -1, 1);
    input.axisY = clamp(input.axisY, -1, 1);
    input.pressed.left = input.axisX < -0.5 && prevAxisX >= -0.5;
    input.pressed.right = input.axisX > 0.5 && prevAxisX <= 0.5;
    input.pressed.up = input.axisY < -0.5 && prevAxisY >= -0.5;
    input.pressed.down = input.axisY > 0.5 && prevAxisY <= 0.5;
    prevAxisX = input.axisX;
    prevAxisY = input.axisY;
  }

  return {
    update,
    reset,
    get state() {
      return state;
    },
    get difficulty() {
      return difficulty in DIFFICULTIES ? difficulty : 'normal';
    },
  };
}
