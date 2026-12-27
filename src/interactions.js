// Interactions élémentaires — matrice complète des 15 paires, symétrique.
//
// Étape 3/4 (2026-12-27). Remplace la v1 (6 paires) après audit :
//  - Paratonnerre et Conduction exigeaient un projectile Foudre et un
//    pilier Terre que les kits actuels ne produisent presque jamais
//    (Foudre = décharges instantanées, Terre = objets construits) :
//    règles quasi mortes. Attise amplifiait le projectile Feu (+2 %,
//    +30 % de taille) : avantage au camp Feu, donc faiblesse de
//    sélection déguisée. Fonte ne jouait que dans un sens (le feu fond
//    la glace, la glace n'éteignait que la brûlure). Le défenseur
//    n'était pas marqué « interaction faite » (pilier fondu en chaîne,
//    zone ré-électrifiée), aucun cooldown, objets et surfaces boue hors
//    système, statuts mouillé/marque/gel ignorés, message d'interaction
//    vide (aucun télégraphe), ultimes consommables par interaction.
//
// Règles communes (non négociables) :
//  1. Aucune faiblesse de sélection : l'interaction se joue entre
//     entités adverses (projectile, zone/effet, objet construit,
//     surface) ou entre un coup élémentaire et un statut adverse déjà
//     posé, jamais entre personnages. Le résultat est un phénomène
//     NEUTRE au point de contact, sans propriétaire : il affecte les
//     deux combattants à égalité d'exposition, ou aucun.
//  2. Grammaire de déclenchement identique pour les 15 paires et
//     indépendante de l'ordre (resolve(A,B) = resolve(B,A) à miroir
//     près) : projectile×projectile = les deux consommés ;
//     projectile×(zone/objet/surface) = projectile consommé, autre
//     entité durée ×0,5 ; (zone/objet/surface)×(zone/objet/surface) =
//     les deux durée ×0,5. Dans tous les cas les deux entités sont
//     marquées (une seule interaction par entité) et affaiblies ×0,7
//     en dégâts quand elles survivent.
//  3. Statuts : un coup élémentaire qui TOUCHE (jamais bouclier,
//     armure, esquive, i-frames) un combattant portant le statut de
//     l'élément apparié nettoie ce statut ET ne pose pas le sien :
//     nettoyage réciproque, même règle dans les deux sens
//     (Eau sur brûlure = brûlure éteinte, pas de mouillé ; Feu sur
//     mouillé = mouillé séché, pas de brûlure). Dégâts du coup
//     inchangés, phénomène neutre au point de contact.
//  4. Plafonds : dégâts créés ≤ 4 % par combattant et par
//     interaction, perte de contrôle créée ≤ 0,25 s, aucun gel créé,
//     ralentissement créé ≥ ×0,75. Phénomène télégraphié (nom +
//     forme + anneau exact) 0,25 s avant tout dégât/force.
//  5. Cooldown de paire 4 s (les deux camps partagent le même), une
//     interaction par entité, entités d'ultime exemptées (un ultime
//     n'est ni consommé ni affaibli par une interaction).
//  6. Désactivable : enabled:false = mode « pur », aucune interaction,
//     le clash générique et les statuts reprennent leur cours normal.
//
// Module pur : aucun état de jeu touché ici. Le moteur (src/game.js)
// collecte les entités, teste les recouvrements, applique le
// descripteur et fait vivre le phénomène neutre.

export const INTERACTION_ELEMENTS = ['feu', 'eau', 'terre', 'air', 'foudre', 'glace'];

// Statut persistant porté par chaque élément (Terre et Air n'en posent
// pas : leurs paires se déclenchent par entités uniquement).
export const STATUS_BY_ELEMENT = {
  feu: 'burn', eau: 'wet', foudre: 'marked', glace: 'chill',
};

export const INTERACTION_LIMITS = {
  maxFreeDamage: 4,       // % max créés par interaction et par combattant
  maxControlLoss: 0.25,   // s max de perte de contrôle créée
  minSlowFactor: 0.75,    // ralentissement créé le plus fort autorisé
  weakenMul: 0.7,         // dégâts des entités survivantes ×0,7
  lifeMul: 0.5,           // durée des entités non-projectiles ×0,5
  pairCooldown: 4,        // s, partagé par les deux camps
  telegraph: 0.25,        // s avant dégâts/forces du phénomène
  onePerEntity: true,     // les deux entités sont marquées
  ultExempt: true,        // les entités d'ultime ne participent pas
};

export const pairKey = (a, b) => [a, b].sort().join('|');

// Matrice complète : 15 paires. phenomenon = comportement moteur du
// phénomène neutre ; shape = forme de télégraphe dessinée (distincte
// par paire, lisible sans la couleur) ; damage/control/duration/radius
// chiffrent le phénomène (plafonds ci-dessus).
export const INTERACTIONS = {
  'eau|feu': {
    id: 'vapeur', name: 'Vapeur', pair: ['feu', 'eau'],
    phenomenon: 'steam', shape: 'nuage', damage: 0, control: 0,
    duration: 1.2, radius: 95,
    trigger: 'entités feu × eau adverses en contact, ou coup feu/eau touchant un combattant mouillé/en brûlure',
    effect: 'Nuage de vapeur neutre 1,2 s qui masque sans bloquer ; statuts nettoyés des deux côtés.',
  },
  'feu|terre': {
    id: 'magma', name: 'Magma', pair: ['feu', 'terre'],
    phenomenon: 'magma', shape: 'fissure', damage: 3, control: 0,
    duration: 1.4, radius: 85,
    trigger: 'entités feu × terre adverses en contact (boule ardente sur faille/boue, cône sur objet construit…)',
    effect: 'Fissure de magma neutre télégraphiée : 3 % une fois par combattant qui y entre, les deux camps exposés.',
  },
  'air|feu': {
    id: 'attise', name: 'Attise', pair: ['feu', 'air'],
    phenomenon: 'thermal', shape: 'colonne', damage: 0, control: 0,
    duration: 1.2, radius: 75,
    trigger: 'entités feu × air adverses en contact (boule ardente dans une poche de vide, cône sur vortex…)',
    effect: 'Colonne thermique neutre : soulève les deux combattants qui la traversent, aucun dégât, aucune amplification.',
  },
  'feu|foudre': {
    id: 'plasma', name: 'Plasma', pair: ['feu', 'foudre'],
    phenomenon: 'plasma', shape: 'etoile', damage: 4, control: 0,
    duration: 0.5, radius: 90,
    trigger: 'entités feu × foudre adverses en contact, ou coup feu/foudre touchant un combattant marqué/en brûlure',
    effect: 'Explosion plasma neutre télégraphiée : 4 % et recul léger dans le rayon, sans propriétaire.',
  },
  'feu|glace': {
    id: 'fonte', name: 'Fonte', pair: ['feu', 'glace'],
    phenomenon: 'puddle', shape: 'goutte', damage: 0, control: 0,
    duration: 1.6, radius: 110,
    trigger: 'entités feu × glace adverses en contact, ou coup feu/glace touchant un combattant ralenti/en brûlure',
    effect: 'Flaque neutre glissante 1,6 s pour les deux camps ; statuts nettoyés des deux côtés.',
  },
  'eau|terre': {
    id: 'boue', name: 'Boue', pair: ['eau', 'terre'],
    phenomenon: 'mud', shape: 'nappe', damage: 0, control: 0,
    duration: 2, radius: 120,
    trigger: 'entités eau × terre adverses en contact (surface eau sur boue, nœud de marée sur faille…)',
    effect: 'Nappe de boue neutre 2 s : adhérence forte et déplacements ralentis pour les deux camps.',
  },
  'air|eau': {
    id: 'trombe', name: 'Trombe', pair: ['eau', 'air'],
    phenomenon: 'trombe', shape: 'spirale', damage: 0, control: 0,
    duration: 1.2, radius: 85,
    trigger: 'entités eau × air adverses en contact (nœud de marée sur vortex, surface eau sous une poche de vide…)',
    effect: 'Trombe neutre : attire et soulève les deux combattants vers son centre, aucun dégât.',
  },
  'eau|foudre': {
    id: 'conduction', name: 'Conduction', pair: ['eau', 'foudre'],
    phenomenon: 'conduction', shape: 'zigzag', damage: 3, control: 0.2,
    duration: 1.4, radius: 90,
    trigger: 'entités eau × foudre adverses en contact, ou coup eau/foudre touchant un combattant marqué/mouillé',
    effect: 'Zone conductrice neutre télégraphiée : 3 % + étourdissement 0,2 s une fois par combattant qui y entre, émetteurs inclus.',
  },
  'eau|glace': {
    id: 'gel-de-vague', name: 'Gel de vague', pair: ['eau', 'glace'],
    phenomenon: 'ice-wall', shape: 'mur', damage: 0, control: 0,
    duration: 2.5, radius: 60,
    trigger: 'entités eau × glace adverses en contact, ou coup eau/glace touchant un combattant ralenti/mouillé',
    effect: 'Mur de glace neutre 120 × 90 px, 2,5 s, destructible en 2 coups par les deux camps, plateforme pour les deux.',
  },
  'air|terre': {
    id: 'poussiere', name: 'Poussière', pair: ['terre', 'air'],
    phenomenon: 'dust', shape: 'brume', damage: 0, control: 0,
    duration: 1.5, radius: 100,
    trigger: 'entités terre × air adverses en contact (faille dans une poche de vide, boue sous un vortex…)',
    effect: 'Nuage de poussière neutre 1,5 s qui masque le sol, aucun dégât, aucun déplacement imposé.',
  },
  'foudre|terre': {
    id: 'paratonnerre', name: 'Paratonnerre', pair: ['terre', 'foudre'],
    phenomenon: 'ground-wave', shape: 'onde', damage: 3, control: 0,
    duration: 0.5, radius: 85,
    trigger: 'entités terre × foudre adverses en contact (balise contre faille, décharge au sol sur boue…)',
    effect: 'Onde au sol neutre télégraphiée : 3 % dans le rayon, les deux camps exposés.',
  },
  'glace|terre': {
    id: 'eclats', name: 'Éclats', pair: ['terre', 'glace'],
    phenomenon: 'shards', shape: 'eclats', damage: 3, control: 0,
    duration: 0.5, radius: 85,
    trigger: 'entités terre × glace adverses en contact (aiguille sur faille, surface glace sur boue…)',
    effect: 'Bris d’éclats neutre télégraphié : 3 % dans le rayon, sans propriétaire.',
  },
  'air|foudre': {
    id: 'orage', name: 'Orage', pair: ['air', 'foudre'],
    phenomenon: 'storm', shape: 'rafale', damage: 2, control: 0.15,
    duration: 1.4, radius: 90,
    trigger: 'entités air × foudre adverses en contact (poche de vide ou vortex sur balise…)',
    effect: 'Rafale d’orage neutre télégraphiée : repousse les deux combattants vers l’extérieur, 2 % + étourdissement 0,15 s une fois par combattant.',
  },
  'air|glace': {
    id: 'tempete-de-neige', name: 'Tempête de neige', pair: ['air', 'glace'],
    phenomenon: 'snow', shape: 'flocon', damage: 0, control: 0,
    duration: 1.6, radius: 95,
    trigger: 'entités air × glace adverses en contact (aiguille dans une poche de vide, vortex sur surface gelée…)',
    effect: 'Tempête neutre 1,6 s : ralentissement ×0,75 pour les deux combattants dedans, aucun dégât.',
  },
  'foudre|glace': {
    id: 'bris-de-gel', name: 'Bris de gel', pair: ['foudre', 'glace'],
    phenomenon: 'shatter', shape: 'fracture', damage: 3, control: 0,
    duration: 0.5, radius: 85,
    trigger: 'entités foudre × glace adverses en contact, ou coup foudre/glace touchant un combattant ralenti/marqué',
    effect: 'Bris neutre télégraphié : 3 % dans le rayon et nettoyage marque + gel des deux combattants exposés.',
  },
};

// Règle d'une paire, dans n'importe quel ordre ; null si même élément
// (miroir : pas d'interaction, le clash générique tranche) ou inconnu.
export function interactionFor(elementA, elementB) {
  if (!elementA || !elementB || elementA === elementB) return null;
  return INTERACTIONS[pairKey(elementA, elementB)] || null;
}

const clampDamage = (d) => Math.max(0,
  Math.min(INTERACTION_LIMITS.maxFreeDamage, d || 0));
const clampControl = (c) => Math.max(0,
  Math.min(INTERACTION_LIMITS.maxControlLoss, c || 0));

function descriptor(rule, fields = {}) {
  return {
    type: rule.id, name: rule.name, pair: [...rule.pair],
    phenomenon: rule.phenomenon, shape: rule.shape,
    damage: clampDamage(rule.damage), control: clampControl(rule.control),
    duration: rule.duration, radius: rule.radius,
    telegraph: INTERACTION_LIMITS.telegraph,
    cooldown: INTERACTION_LIMITS.pairCooldown,
    weakenMul: INTERACTION_LIMITS.weakenMul,
    lifeMul: INTERACTION_LIMITS.lifeMul,
    message: rule.name,
    consumeAttacker: false, consumeDefender: false,
    ...fields,
  };
}

// Catégories d'entités reconnues par la grammaire commune.
export const ENTITY_CATEGORIES = ['projectile', 'zone', 'object', 'surface'];

// Résout le contact de deux entités adverses. a/b : { element, category,
// ult }. Retourne le descripteur (consommation selon les catégories,
// identique à miroir près) ou null : même élément, ultime impliqué,
// catégorie inconnue, mode pur.
export function resolveEntityInteraction({ a, b, enabled = true } = {}) {
  if (!enabled || !a || !b) return null;
  if (INTERACTION_LIMITS.ultExempt && (a.ult || b.ult)) return null;
  if (!ENTITY_CATEGORIES.includes(a.category)
      || !ENTITY_CATEGORIES.includes(b.category)) return null;
  const rule = interactionFor(a.element, b.element);
  if (!rule) return null;
  const aProj = a.category === 'projectile';
  const bProj = b.category === 'projectile';
  return descriptor(rule, {
    triggerKind: 'entity',
    consumeAttacker: aProj,
    consumeDefender: bProj,
  });
}

// Résout un coup élémentaire touchant un combattant portant des
// statuts. statuses : { burn, wet, marked, chill } booléens (statut de
// l'élément apparié présent). Nettoyage réciproque : le descripteur
// nomme le statut retiré (celui de l'élément apparié) ; le moteur
// supprime en échange la pose du statut du coup. null si la paire n'a
// pas de statut des deux côtés ou si le statut apparié est absent.
export function resolveStatusInteraction({ attackerElement, statuses, enabled = true } = {}) {
  if (!enabled || !attackerElement || !statuses) return null;
  const own = STATUS_BY_ELEMENT[attackerElement];
  if (!own) return null;
  for (const other of INTERACTION_ELEMENTS) {
    if (other === attackerElement) continue;
    const status = STATUS_BY_ELEMENT[other];
    if (!status || !statuses[status]) continue;
    const rule = interactionFor(attackerElement, other);
    if (!rule) continue;
    return descriptor(rule, {
      triggerKind: 'status',
      removeStatus: status,
      suppressStatus: own,
    });
  }
  return null;
}

// Compatibilité v1 : ancienne signature (attaque entrante × cible).
// Traduit moveKind/targetState en catégories et délègue à la grammaire
// commune ; le statut brûlure passe par resolveStatusInteraction.
export function resolveInteraction({
  attackerElement, defenderElement, moveKind, targetState, enabled = true,
} = {}) {
  if (!enabled) return null;
  const target = typeof targetState === 'string'
    ? { kind: targetState } : (targetState || {});
  if (target.kind === 'fighter' || target.burning || target.wet
      || target.marked || target.chill) {
    const fx = resolveStatusInteraction({
      attackerElement,
      statuses: {
        burn: !!target.burning, wet: !!target.wet,
        marked: !!target.marked, chill: !!target.chill,
      },
      enabled,
    });
    // L'ancien appel ne nommait que la brûlure : ne répondre que si la
    // paire résolue est bien celle demandée.
    if (fx && defenderElement
        && pairKey(attackerElement, defenderElement) !== pairKey(...fx.pair)) {
      return null;
    }
    return fx;
  }
  const categoryOf = (kind) => {
    if (kind === 'projectile' || kind === 'lightning') return 'projectile';
    if (kind === 'surface' || kind === 'puddle' || kind === 'trap') return 'surface';
    if (kind === 'object') return 'object';
    if (kind) return 'zone';
    return null;
  };
  return resolveEntityInteraction({
    a: { element: attackerElement, category: categoryOf(moveKind) },
    b: { element: defenderElement, category: categoryOf(target.kind) },
    enabled,
  });
}
