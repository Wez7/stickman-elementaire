// Journal de match et statistiques d'équilibrage — module autonome, Node-safe.
// Aucune dépendance DOM : localStorage est utilisé seulement s'il est
// disponible, et chaque accès est protégé (mode privé, quota, Node, etc.).
//
// Exemple :
//   const journal = new MatchJournal();
//   journal.startMatch({ elements: ['feu', 'glace'], settings: { stocks: 3 } });
//   journal.recordHit({ attacker: 0, damage: 9, move: 'Boule de feu' });
//   journal.recordKO({ scorer: 0, victimPercent: 124 });
//   journal.recordUlt({ player: 0, hit: true });
//   journal.recordShieldTime(1, 0.016);
//   journal.endMatch({ winner: 0, duration: 142.5 });
//   const bilan = journal.stats();

export const JOURNAL_ELEMENTS = ['feu', 'eau', 'terre', 'air', 'foudre', 'glace'];
export const JOURNAL_STORAGE_KEY = 'stickman-elementaire:journal:v1';
export const JOURNAL_VERSION = 1;

const JOURNAL_DEFAULT_MAX_MATCHES = 500;

function journalClone(value) {
  if (value === undefined) return undefined;
  try {
    if (typeof structuredClone === 'function') return structuredClone(value);
  } catch {
    // Repli JSON ci-dessous.
  }
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return undefined;
  }
}

function journalFinite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function journalNonNegative(value, fallback = 0) {
  return Math.max(0, journalFinite(value, fallback));
}

function journalNormalizeElement(value) {
  if (value && typeof value === 'object') {
    return journalNormalizeElement(value.key ?? value.element ?? value.id ?? value.name);
  }
  if (typeof value !== 'string') return null;
  const normalized = value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return JOURNAL_ELEMENTS.includes(normalized) ? normalized : null;
}

function journalIsoDate(value, now) {
  if (value !== undefined && value !== null) {
    const date = value instanceof Date ? value : new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  const current = now();
  const date = current instanceof Date ? current : new Date(current);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function journalEmptyPlayer(element) {
  return {
    element,
    hits: 0,
    damageDealt: 0,
    moves: {},
    kos: 0,
    deaths: 0,
    ultsUsed: 0,
    ultsHit: 0,
    shieldTime: 0,
  };
}

function journalSanitizeSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return {};
  const clone = journalClone(settings);
  return clone && typeof clone === 'object' && !Array.isArray(clone) ? clone : {};
}

function journalSanitizeArchivedMatch(match) {
  if (!match || typeof match !== 'object') return null;
  const elements = Array.isArray(match.elements)
    ? match.elements.slice(0, 2).map(journalNormalizeElement)
    : [];
  if (elements.length !== 2 || elements.some((element) => !element)) return null;

  const players = elements.map((element, index) => {
    const source = Array.isArray(match.players) ? match.players[index] : null;
    const player = journalEmptyPlayer(element);
    if (source && typeof source === 'object') {
      player.hits = Math.floor(journalNonNegative(source.hits));
      player.damageDealt = journalNonNegative(source.damageDealt);
      player.kos = Math.floor(journalNonNegative(source.kos));
      player.deaths = Math.floor(journalNonNegative(source.deaths));
      player.ultsUsed = Math.floor(journalNonNegative(source.ultsUsed));
      player.ultsHit = Math.min(player.ultsUsed, Math.floor(journalNonNegative(source.ultsHit)));
      player.shieldTime = journalNonNegative(source.shieldTime);
      if (source.moves && typeof source.moves === 'object' && !Array.isArray(source.moves)) {
        for (const [move, data] of Object.entries(source.moves)) {
          if (!data || typeof data !== 'object') continue;
          player.moves[String(move)] = {
            hits: Math.floor(journalNonNegative(data.hits)),
            damage: journalNonNegative(data.damage),
          };
        }
      }
    }
    return player;
  });

  const kos = Array.isArray(match.kos)
    ? match.kos.flatMap((ko) => {
        if (!ko || typeof ko !== 'object') return [];
        const scorer = ko.scorer === 0 || ko.scorer === 1 ? ko.scorer : null;
        if (scorer === null) return [];
        const victim = ko.victim === 0 || ko.victim === 1 ? ko.victim : 1 - scorer;
        return [{
          scorer,
          victim,
          victimPercent: journalNonNegative(ko.victimPercent),
        }];
      })
    : [];

  const winner = match.winner === 0 || match.winner === 1 ? match.winner : null;
  return {
    id: typeof match.id === 'string' && match.id ? match.id : null,
    startedAt: typeof match.startedAt === 'string' ? match.startedAt : null,
    endedAt: typeof match.endedAt === 'string' ? match.endedAt : null,
    elements,
    settings: journalSanitizeSettings(match.settings),
    winner,
    winnerElement: winner === null ? null : elements[winner],
    duration: journalNonNegative(match.duration),
    players,
    kos,
    totals: {
      hits: players.reduce((sum, player) => sum + player.hits, 0),
      damage: players.reduce((sum, player) => sum + player.damageDealt, 0),
      kos: kos.length,
      ultsUsed: players.reduce((sum, player) => sum + player.ultsUsed, 0),
      ultsHit: players.reduce((sum, player) => sum + player.ultsHit, 0),
      shieldTime: players.reduce((sum, player) => sum + player.shieldTime, 0),
    },
  };
}

function journalDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class MatchJournal {
  /**
   * @param {object} [options]
   * @param {Storage|null|false} [options.storage]
   *   Stockage compatible localStorage. `null` ou `false` désactive la
   *   persistance ; omis, localStorage est détecté automatiquement.
   * @param {string} [options.storageKey]
   * @param {number} [options.maxMatches] Nombre maximal de matchs conservés.
   * @param {Function} [options.now] Horloge injectable, utile aux tests.
   */
  constructor(options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    this.storage = opts.storage === undefined
      ? journalDefaultStorage()
      : (opts.storage || null);
    this.storageKey = typeof opts.storageKey === 'string' && opts.storageKey
      ? opts.storageKey
      : JOURNAL_STORAGE_KEY;
    this.maxMatches = Math.max(
      1,
      Math.floor(journalFinite(opts.maxMatches, JOURNAL_DEFAULT_MAX_MATCHES)),
    );
    this.now = typeof opts.now === 'function' ? opts.now : () => new Date();
    this.current = null;
    this.matches = [];
    this.sequence = 0;
    this.load();
  }

  load() {
    if (!this.storage || typeof this.storage.getItem !== 'function') return false;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return true;
      const parsed = JSON.parse(raw);
      const storedMatches = Array.isArray(parsed) ? parsed : parsed?.matches;
      if (!Array.isArray(storedMatches)) return false;
      this.matches = storedMatches
        .map(journalSanitizeArchivedMatch)
        .filter(Boolean)
        .slice(-this.maxMatches);
      return true;
    } catch {
      this.matches = [];
      return false;
    }
  }

  save() {
    if (!this.storage || typeof this.storage.setItem !== 'function') return false;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({
        version: JOURNAL_VERSION,
        matches: this.matches,
      }));
      return true;
    } catch {
      return false;
    }
  }

  resolvePlayer(value) {
    if (!this.current) return null;
    if (value === 0 || value === 1) return value;
    if (value && typeof value === 'object') {
      if (value.index === 0 || value.index === 1) return value.index;
      if (value.player === 0 || value.player === 1) return value.player;
      if (value.playerIndex === 0 || value.playerIndex === 1) return value.playerIndex;
      return this.resolvePlayer(value.element ?? value.key ?? value.id ?? value.name);
    }
    if (typeof value !== 'string') return null;

    const normalized = value.trim().toLowerCase().replace(/[\s_-]/g, '');
    if (['0', 'j1', 'p1', 'player1', 'joueur1'].includes(normalized)) return 0;
    if (['1', 'j2', 'p2', 'player2', 'joueur2'].includes(normalized)) return 1;

    const element = journalNormalizeElement(value);
    if (!element) return null;
    const first = this.current.elements.indexOf(element);
    const last = this.current.elements.lastIndexOf(element);
    // En miroir, un nom d'élément ne désigne pas un joueur sans ambiguïté.
    return first !== -1 && first === last ? first : null;
  }

  startMatch({ elements, settings = {}, startedAt } = {}) {
    if (!Array.isArray(elements) || elements.length !== 2) return null;
    const normalizedElements = elements.map(journalNormalizeElement);
    if (normalizedElements.some((element) => !element)) return null;

    this.sequence += 1;
    const start = journalIsoDate(startedAt, this.now);
    let randomPart = '';
    try {
      randomPart = Math.random().toString(36).slice(2, 8);
    } catch {
      randomPart = 'match';
    }

    this.current = {
      id: `${start}-${this.sequence}-${randomPart}`,
      startedAt: start,
      endedAt: null,
      elements: normalizedElements,
      settings: journalSanitizeSettings(settings),
      winner: null,
      winnerElement: null,
      duration: 0,
      players: normalizedElements.map(journalEmptyPlayer),
      kos: [],
    };
    return journalClone(this.current);
  }

  recordHit({ attacker, damage = 0, move = 'inconnu' } = {}) {
    const playerIndex = this.resolvePlayer(attacker);
    if (playerIndex === null) return false;
    const amount = journalNonNegative(damage);
    const moveName = typeof move === 'string' && move.trim() ? move.trim() : 'inconnu';
    const player = this.current.players[playerIndex];
    player.hits += 1;
    player.damageDealt += amount;
    if (!player.moves[moveName]) player.moves[moveName] = { hits: 0, damage: 0 };
    player.moves[moveName].hits += 1;
    player.moves[moveName].damage += amount;
    return true;
  }

  recordKO({ scorer, victim, victimPercent = 0 } = {}) {
    const scorerIndex = this.resolvePlayer(scorer);
    if (scorerIndex === null) return false;
    let victimIndex = victim === undefined ? 1 - scorerIndex : this.resolvePlayer(victim);
    if (victimIndex === null || victimIndex === scorerIndex) victimIndex = 1 - scorerIndex;
    const percent = journalNonNegative(victimPercent);
    this.current.kos.push({ scorer: scorerIndex, victim: victimIndex, victimPercent: percent });
    this.current.players[scorerIndex].kos += 1;
    this.current.players[victimIndex].deaths += 1;
    return true;
  }

  recordUlt({ player, hit = false } = {}) {
    const playerIndex = this.resolvePlayer(player);
    if (playerIndex === null) return false;
    this.current.players[playerIndex].ultsUsed += 1;
    if (hit === true) this.current.players[playerIndex].ultsHit += 1;
    return true;
  }

  recordShieldTime(player, dt) {
    let playerValue = player;
    let duration = dt;
    if (player && typeof player === 'object' && !Array.isArray(player)
      && ('player' in player || 'dt' in player || 'duration' in player)) {
      playerValue = player.player;
      duration = player.dt ?? player.duration;
    }
    const playerIndex = this.resolvePlayer(playerValue);
    if (playerIndex === null) return false;
    this.current.players[playerIndex].shieldTime += journalNonNegative(duration);
    return true;
  }

  endMatch({ winner = null, duration, endedAt } = {}) {
    if (!this.current) return null;
    const winnerIndex = winner === null || winner === undefined
      ? null
      : this.resolvePlayer(winner);
    const end = journalIsoDate(endedAt, this.now);
    let matchDuration = duration === undefined
      ? (Date.parse(end) - Date.parse(this.current.startedAt)) / 1000
      : journalFinite(duration, 0);
    if (!Number.isFinite(matchDuration) || matchDuration < 0) matchDuration = 0;

    const archived = journalSanitizeArchivedMatch({
      ...this.current,
      endedAt: end,
      winner: winnerIndex,
      duration: matchDuration,
    });
    this.current = null;
    if (!archived) return null;
    this.matches.push(archived);
    if (this.matches.length > this.maxMatches) {
      this.matches.splice(0, this.matches.length - this.maxMatches);
    }
    this.save();
    return journalClone(archived);
  }

  cancelMatch() {
    const hadCurrent = this.current !== null;
    this.current = null;
    return hadCurrent;
  }

  currentMatch() {
    return this.current ? journalClone(this.current) : null;
  }

  listMatches() {
    return journalClone(this.matches);
  }

  exportJSON(pretty = true) {
    return JSON.stringify({
      version: JOURNAL_VERSION,
      exportedAt: journalIsoDate(undefined, this.now),
      matches: this.matches,
    }, null, pretty ? 2 : 0);
  }

  importJSON(json, { replace = false } = {}) {
    try {
      const parsed = typeof json === 'string' ? JSON.parse(json) : json;
      const imported = Array.isArray(parsed) ? parsed : parsed?.matches;
      if (!Array.isArray(imported)) return 0;
      const sanitized = imported.map(journalSanitizeArchivedMatch).filter(Boolean);
      this.matches = (replace ? sanitized : [...this.matches, ...sanitized])
        .slice(-this.maxMatches);
      this.save();
      return sanitized.length;
    } catch {
      return 0;
    }
  }

  clear() {
    this.current = null;
    this.matches = [];
    if (this.storage && typeof this.storage.removeItem === 'function') {
      try {
        this.storage.removeItem(this.storageKey);
        return true;
      } catch {
        return false;
      }
    }
    return true;
  }

  stats() {
    const byElement = {};
    const winMatrix = {};
    const matchups = {};

    for (const element of JOURNAL_ELEMENTS) {
      byElement[element] = {
        element,
        matches: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        winRate: null,
        kos: 0,
        deaths: 0,
        koPercentTotal: 0,
        averageKoPercent: null,
        hits: 0,
        damageDealt: 0,
        ultsUsed: 0,
        ultsHit: 0,
        ultHitRate: null,
        shieldTime: 0,
        moves: {},
      };
      winMatrix[element] = {};
      matchups[element] = {};
      for (const opponent of JOURNAL_ELEMENTS) {
        winMatrix[element][opponent] = 0;
        matchups[element][opponent] = {
          element,
          opponent,
          matches: 0,
          wins: 0,
          losses: 0,
          draws: 0,
          decisiveMatches: 0,
          winRate: null,
        };
      }
    }

    let totalDuration = 0;
    let durationMatches = 0;
    let koCount = 0;
    let koPercentTotal = 0;
    let ultsUsed = 0;
    let ultsHit = 0;
    let decisiveMatches = 0;
    let draws = 0;
    const moves = {};

    for (const match of this.matches) {
      const [firstElement, secondElement] = match.elements;
      if (match.duration > 0) {
        totalDuration += match.duration;
        durationMatches += 1;
      }
      if (match.winner === null) draws += 1;
      else decisiveMatches += 1;

      match.elements.forEach((element, index) => {
        const aggregate = byElement[element];
        const player = match.players[index];
        aggregate.matches += 1;
        if (match.winner === null) aggregate.draws += 1;
        else if (match.winner === index) aggregate.wins += 1;
        else aggregate.losses += 1;
        aggregate.kos += player.kos;
        aggregate.deaths += player.deaths;
        aggregate.hits += player.hits;
        aggregate.damageDealt += player.damageDealt;
        aggregate.ultsUsed += player.ultsUsed;
        aggregate.ultsHit += player.ultsHit;
        aggregate.shieldTime += player.shieldTime;

        for (const [move, data] of Object.entries(player.moves)) {
          if (!aggregate.moves[move]) aggregate.moves[move] = { hits: 0, damage: 0 };
          aggregate.moves[move].hits += data.hits;
          aggregate.moves[move].damage += data.damage;
          if (!moves[move]) moves[move] = { hits: 0, damage: 0 };
          moves[move].hits += data.hits;
          moves[move].damage += data.damage;
        }
      });

      if (firstElement !== secondElement) {
        const forward = matchups[firstElement][secondElement];
        const reverse = matchups[secondElement][firstElement];
        forward.matches += 1;
        reverse.matches += 1;
        if (match.winner === null) {
          forward.draws += 1;
          reverse.draws += 1;
        } else {
          const winnerElement = match.elements[match.winner];
          const loserElement = match.elements[1 - match.winner];
          winMatrix[winnerElement][loserElement] += 1;
          matchups[winnerElement][loserElement].wins += 1;
          matchups[loserElement][winnerElement].losses += 1;
        }
      } else if (match.winner !== null) {
        // Les miroirs comptent dans byElement, mais pas dans la matrice :
        // une victoire feu contre feu ne dit rien de l'équilibre du matchup.
        matchups[firstElement][secondElement].matches += 1;
      } else {
        matchups[firstElement][secondElement].matches += 1;
        matchups[firstElement][secondElement].draws += 1;
      }

      for (const ko of match.kos) {
        const scorerElement = match.elements[ko.scorer];
        koCount += 1;
        koPercentTotal += ko.victimPercent;
        byElement[scorerElement].koPercentTotal += ko.victimPercent;
      }
      ultsUsed += match.totals.ultsUsed;
      ultsHit += match.totals.ultsHit;
    }

    for (const element of JOURNAL_ELEMENTS) {
      const aggregate = byElement[element];
      const decisive = aggregate.wins + aggregate.losses;
      aggregate.winRate = decisive > 0 ? aggregate.wins / decisive : null;
      aggregate.averageKoPercent = aggregate.kos > 0
        ? aggregate.koPercentTotal / aggregate.kos
        : null;
      aggregate.ultHitRate = aggregate.ultsUsed > 0
        ? aggregate.ultsHit / aggregate.ultsUsed
        : null;
      delete aggregate.koPercentTotal;

      for (const opponent of JOURNAL_ELEMENTS) {
        const matchup = matchups[element][opponent];
        matchup.decisiveMatches = matchup.wins + matchup.losses;
        matchup.winRate = matchup.decisiveMatches > 0
          ? matchup.wins / matchup.decisiveMatches
          : null;
      }
    }

    const alerts = [];
    for (let i = 0; i < JOURNAL_ELEMENTS.length; i += 1) {
      for (let j = i + 1; j < JOURNAL_ELEMENTS.length; j += 1) {
        const element = JOURNAL_ELEMENTS[i];
        const opponent = JOURNAL_ELEMENTS[j];
        const matchup = matchups[element][opponent];
        if (matchup.decisiveMatches < 20 || matchup.winRate === null) continue;
        if (matchup.winRate >= 0.35 && matchup.winRate <= 0.65) continue;
        const favored = matchup.winRate > 0.65 ? element : opponent;
        const disadvantaged = favored === element ? opponent : element;
        alerts.push({
          element: favored,
          opponent: disadvantaged,
          favored,
          disadvantaged,
          matches: matchup.matches,
          decisiveMatches: matchup.decisiveMatches,
          wins: favored === element ? matchup.wins : matchup.losses,
          losses: favored === element ? matchup.losses : matchup.wins,
          winRate: favored === element ? matchup.winRate : 1 - matchup.winRate,
          expectedRange: [0.35, 0.65],
          message: `${favored} gagne ${Math.round(
            (favored === element ? matchup.winRate : 1 - matchup.winRate) * 100,
          )} % contre ${disadvantaged} sur ${matchup.decisiveMatches} matchs décisifs.`,
        });
      }
    }

    return {
      matches: this.matches.length,
      decisiveMatches,
      draws,
      totalDuration,
      averageDuration: durationMatches > 0 ? totalDuration / durationMatches : null,
      koCount,
      averageKoPercent: koCount > 0 ? koPercentTotal / koCount : null,
      ult: {
        used: ultsUsed,
        hit: ultsHit,
        hitRate: ultsUsed > 0 ? ultsHit / ultsUsed : null,
      },
      ultHitRate: ultsUsed > 0 ? ultsHit / ultsUsed : null,
      byElement,
      winMatrix,
      winMatrixArray: JOURNAL_ELEMENTS.map((element) => (
        JOURNAL_ELEMENTS.map((opponent) => winMatrix[element][opponent])
      )),
      matchups,
      moves,
      alerts,
    };
  }
}

export function createMatchJournal(options = {}) {
  return new MatchJournal(options);
}
