// Interactions élémentaires v1 — module pur, sans dépendance au moteur.
//
// Règles issues de docs/AMELIORATIONS.md section 4, les 6 paires à
// projectiles et pièges : Feu×Eau, Feu×Glace, Eau×Glace, Terre×Foudre,
// Eau×Foudre, Feu×Air. Les 9 autres paires et le même élément sont hors v1.
//
// Garde-fous (non négociables, cf. backlog) :
//  - l'interaction se joue entre attaques/effets, jamais entre personnages :
//    aucun élément n'est « fort contre » un autre en permanence ;
//  - une attaque ne déclenche qu'UNE interaction, puis elle est consommée
//    ou poursuit sa trajectoire affaiblie de 30 % (weakenMul = 0,7) ;
//  - aucun dégât gratuit supérieur à 6 %, aucune perte de contrôle
//    supérieure à 0,5 s ;
//  - désactivable : passer enabled:false à resolveInteraction (mode « pur »).
//
// Le moteur appelle resolveInteraction au moment d'une collision entre une
// attaque entrante (attackerElement, moveKind) et une entité ou un statut
// adverse existant (defenderElement, targetState), puis applique le
// descripteur retourné. Ce module ne touche à aucun état de jeu.
//
// moveKind attendus (chaînes libres, celles reconnues sont listées par
// règle) : 'projectile', 'jet', 'zone', 'trap', 'pillar', 'wave',
// 'tornado', 'lightning', 'flame'.
// targetState : soit une chaîne (le kind de la cible : 'projectile',
// 'zone', 'trap', 'pillar', 'wave', 'fighter'…), soit un objet
// { kind, burning, wet, frozen, slowed } décrivant l'entité ou le
// combattant touché et ses statuts actifs.

export const INTERACTION_LIMITS = {
  maxFreeDamage: 6,      // % maximum de dégâts créés par une interaction
  maxControlLoss: 0.5,   // s maximum de perte de contrôle créée
  weakenMul: 0.7,        // trajectoire poursuivie affaiblie de 30 %
  onePerAttack: true,    // une seule interaction par attaque
};

const pairKey = (a, b) => [a, b].sort().join('|');

// Table des 6 paires v1. Clé : les deux éléments triés, joints par '|'.
// trigger = déclencheur exact côté moteur.
export const INTERACTIONS = {
  // Vapeur — Déclencheur moteur : collision projectile Feu × projectile
  // Eau (les deux se détruisent, nuage de vapeur 1,2 s qui masque sans
  // bloquer, 0 dégât) ; ou jet/zone d'Eau touchant un combattant en
  // brûlure (la brûlure est éteinte, 0 dégât).
  'eau|feu': {
    id: 'vapeur', name: 'Vapeur', pair: ['feu', 'eau'],
    description: 'Les projectiles se détruisent mutuellement, nuage de vapeur 1,2 s qui masque sans bloquer ; le jet éteint la brûlure.',
    trigger: 'projectile feu × projectile eau, ou attaque eau × combattant en brûlure',
  },
  // Fonte — Déclencheur moteur : attaque Feu touchant un sol gelé (trap/
  // zone Glace) : piège supprimé en 0,4 s, flaque glissante 1 s ; attaque
  // Feu touchant un pilier de glace : durée du pilier -50 % ; attaque
  // Glace touchant un combattant en brûlure : brûlure éteinte.
  'feu|glace': {
    id: 'fonte', name: 'Fonte', pair: ['feu', 'glace'],
    description: 'Le feu fond sol gelé et pilier de glace, la glace éteint la brûlure. Piège supprimé en 0,4 s avec flaque glissante 1 s ; pilier -50 % de durée.',
    trigger: 'attaque feu × piège/zone/pilier glace, ou attaque glace × combattant en brûlure',
  },
  // Gel de vague — Déclencheur moteur : pic/projectile Glace touchant une
  // vague ou zone d'Eau (ou vague d'Eau touchant un projectile Glace en
  // vol) : la vague se fige en mur de glace 120×90 px, 2,5 s, destructible
  // en 2 coups, sert de plateforme. 0 dégât créé.
  'eau|glace': {
    id: 'gel-de-vague', name: 'Gel de vague', pair: ['eau', 'glace'],
    description: 'Le pic de glace fige la vague en mur de glace temporaire 120 × 90 px, 2,5 s, destructible en 2 coups, sert de plateforme.',
    trigger: 'projectile glace × vague/zone eau (dans les deux sens de collision)',
  },
  // Paratonnerre — Déclencheur moteur : éclair/projectile Foudre touchant
  // un pilier de pierre Terre (ou pilier Terre dressé sur la trajectoire
  // d'un éclair) : éclair annulé et absorbé, petite onde au sol 3 % dans
  // un rayon de 70 px, sans propriétaire.
  'foudre|terre': {
    id: 'paratonnerre', name: 'Paratonnerre', pair: ['terre', 'foudre'],
    description: 'Le pilier de pierre absorbe l’éclair et le décharge au sol : éclair annulé, onde au sol 3 % rayon 70 px.',
    trigger: 'éclair/projectile foudre × pilier terre (dans les deux sens de collision)',
  },
  // Conduction — Déclencheur moteur : éclair/projectile Foudre touchant
  // une zone d'Eau (vague, tourbillon, flaque) : zone électrifiée 1 s,
  // 4 % + étourdissement 0,25 s à qui y entre, y compris l'émetteur de
  // l'eau s'il y reste. L'éclair est consommé.
  'eau|foudre': {
    id: 'conduction', name: 'Conduction', pair: ['eau', 'foudre'],
    description: 'Éclair dans une zone d’eau : zone électrifiée 1 s, 4 % + étourdissement 0,25 s à qui y entre.',
    trigger: 'éclair/projectile foudre × zone/vague/flaque eau (dans les deux sens de collision)',
  },
  // Attise — Déclencheur moteur : lame de vent ou tornade Air traversant
  // une flamme/projectile Feu : le projectile feu grossit de 30 % et gagne
  // +2 % de dégâts ; si c'est une tornade, elle devient tornade de feu et
  // applique une brûlure (1 %/s pendant 2 s) au contact.
  'air|feu': {
    id: 'attise', name: 'Attise', pair: ['feu', 'air'],
    description: 'Lame de vent ou tornade traversant une flamme l’amplifie : projectile feu +30 % de taille, +2 % de dégâts ; tornade de feu + brûlure.',
    trigger: 'tornade/lame de vent air × flamme/projectile feu, ou projectile feu × zone/tornade air',
  },
};

// Règle d'une paire d'éléments, dans n'importe quel ordre, ou null si la
// paire est hors v1 (y compris même élément, prévu en v2).
export function interactionFor(elementA, elementB) {
  if (!elementA || !elementB || elementA === elementB) return null;
  return INTERACTIONS[pairKey(elementA, elementB)] || null;
}

const clampDamage = (d) => Math.max(0, Math.min(INTERACTION_LIMITS.maxFreeDamage, d || 0));

// Descripteur d'effet pur. Champs toujours présents : type, damageBonus
// (plafonné à 6), status (objet ou null), duration (s), knockbackMul,
// message (nom affiché brièvement en entraînement). Champs selon la
// règle : consumeAttacker, consumeDefender, weakenMul, radius, sizeMul,
// durationMul, wall {width, height, hp, platform}, removeStatus.
function effect(rule, fields) {
  return {
    type: rule.id,
    damageBonus: clampDamage(fields.damageBonus),
    status: fields.status || null,
    duration: fields.duration || 0,
    knockbackMul: fields.knockbackMul ?? 1,
    message: rule.name,
    consumeAttacker: !!fields.consumeAttacker,
    consumeDefender: !!fields.consumeDefender,
    ...fields.extra,
  };
}

function normalizeTarget(targetState) {
  if (!targetState) return { kind: null };
  if (typeof targetState === 'string') return { kind: targetState };
  return { kind: targetState.kind || targetState.type || null, ...targetState };
}

// Résout l'interaction entre une attaque entrante et une entité/statut
// adverse. Retourne un descripteur d'effet pur, ou null si aucune règle
// v1 ne s'applique à cette collision précise (le moteur laisse alors la
// collision se résoudre normalement). enabled:false = mode « pur ».
export function resolveInteraction({ attackerElement, defenderElement, moveKind, targetState, enabled = true } = {}) {
  if (!enabled) return null;
  const rule = interactionFor(attackerElement, defenderElement);
  if (!rule) return null;
  const target = normalizeTarget(targetState);
  const kind = moveKind || null;
  const a = attackerElement;
  const isProjectile = kind === 'projectile' || kind === 'lightning';
  const targetIsProjectile = target.kind === 'projectile' || target.kind === 'lightning';

  switch (rule.id) {
    case 'vapeur': {
      // Projectile contre projectile : destruction mutuelle + vapeur.
      if (isProjectile && targetIsProjectile) {
        return effect(rule, {
          duration: 1.2, consumeAttacker: true, consumeDefender: true,
          status: { kind: 'steam', blocksVision: true, blocksMovement: false },
        });
      }
      // Jet/zone d'eau sur un combattant en brûlure : extinction.
      if (a === 'eau' && target.burning) {
        return effect(rule, { extra: { removeStatus: 'burn' } });
      }
      return null;
    }
    case 'fonte': {
      if (a === 'feu' && (target.kind === 'trap' || target.kind === 'zone')) {
        // Sol gelé fondu : piège supprimé en 0,4 s, flaque glissante 1 s.
        return effect(rule, {
          duration: 1, consumeDefender: true,
          status: { kind: 'slippery-puddle', meltTime: 0.4 },
          extra: { weakenMul: INTERACTION_LIMITS.weakenMul },
        });
      }
      if (a === 'feu' && target.kind === 'pillar') {
        return effect(rule, {
          extra: { durationMul: 0.5, weakenMul: INTERACTION_LIMITS.weakenMul },
        });
      }
      if (a === 'glace' && target.burning) {
        return effect(rule, { extra: { removeStatus: 'burn' } });
      }
      return null;
    }
    case 'gel-de-vague': {
      const glaceHitsWater = a === 'glace' && isProjectile
        && (target.kind === 'wave' || target.kind === 'zone');
      const waterHitsGlace = a === 'eau' && (kind === 'wave' || kind === 'zone')
        && targetIsProjectile;
      if (glaceHitsWater || waterHitsGlace) {
        return effect(rule, {
          duration: 2.5, consumeAttacker: true, consumeDefender: true,
          status: { kind: 'ice-wall' },
          extra: { wall: { width: 120, height: 90, hp: 2, platform: true } },
        });
      }
      return null;
    }
    case 'paratonnerre': {
      const lightningHitsPillar = a === 'foudre' && isProjectile && target.kind === 'pillar';
      const pillarBlocksLightning = a === 'terre' && kind === 'pillar' && targetIsProjectile;
      if (lightningHitsPillar || pillarBlocksLightning) {
        return effect(rule, {
          damageBonus: 3, consumeAttacker: a === 'foudre', consumeDefender: a === 'terre',
          status: { kind: 'ground-wave', ownerless: true },
          extra: { radius: 70 },
        });
      }
      return null;
    }
    case 'conduction': {
      const lightningHitsWater = a === 'foudre' && isProjectile
        && (target.kind === 'zone' || target.kind === 'wave' || target.kind === 'puddle');
      const waterCoversLightning = a === 'eau'
        && (kind === 'zone' || kind === 'wave' || kind === 'puddle')
        && targetIsProjectile;
      if (lightningHitsWater || waterCoversLightning) {
        return effect(rule, {
          damageBonus: 4, duration: 1,
          consumeAttacker: a === 'foudre', consumeDefender: a === 'eau',
          status: { kind: 'electrified-zone', stun: 0.25, affectsOwner: true },
        });
      }
      return null;
    }
    case 'attise': {
      // Tornade d'air traversant une flamme : tornade de feu.
      if (a === 'air' && kind === 'tornado'
        && (target.kind === 'flame' || target.kind === 'projectile' || target.kind === 'zone')) {
        return effect(rule, {
          status: { kind: 'burn', dps: 1, duration: 2 },
          extra: { transformed: 'tornade-de-feu' },
        });
      }
      // Lame de vent sur un projectile feu, ou projectile feu traversant
      // une zone/tornade d'air : projectile amplifié.
      const windFansFire = a === 'air' && isProjectile && targetIsProjectile;
      const fireThroughWind = a === 'feu' && isProjectile
        && (target.kind === 'zone' || target.kind === 'tornado');
      if (windFansFire || fireThroughWind) {
        return effect(rule, {
          damageBonus: 2,
          extra: { sizeMul: 1.3, weakenMul: INTERACTION_LIMITS.weakenMul },
        });
      }
      return null;
    }
    default:
      return null;
  }
}
