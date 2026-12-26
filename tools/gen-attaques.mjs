// Régénère docs/ATTAQUES.md depuis le code (src/elements.js + constantes
// moteur extraites de src/game.js). Usage : node tools/gen-attaques.mjs
// Les 84 noms sont vérifiés contre docs/MOVESET_WEZ.md (échec si écart).
// Les tableaux « mesurés » (seuils KO, ultimes, immobilisations,
// récupérations) sont des mesures moteur datées du 2026-12-26, protocole
// décrit dans le document : les re-mesurer si les chiffres changent ;
// tests/smoke.mjs revérifie les ultimes et les seuils avant au bord.
import { readFileSync, writeFileSync } from 'node:fs';
import { ELEMENTS, ELEMENT_ORDER } from '../src/elements.js';

const gameSrc = readFileSync(new URL('../src/game.js', import.meta.url), 'utf8');
const grabConst = (re, label) => {
  const m = gameSrc.match(re);
  if (!m) throw new Error(`constante introuvable dans game.js : ${label}`);
  return m[1];
};
const ULT_MAX = grabConst(/const ULT_MAX = (\d+)/, 'ULT_MAX');
const ULT_CAP = grabConst(/const ULT_DAMAGE_CAP = (\d+)/, 'ULT_DAMAGE_CAP');
const chargeConst = (name) => grabConst(new RegExp(name + ': ([\\d.]+),'), 'CHARGE.' + name);
const CH_THRESHOLD = chargeConst('neutralThreshold');
const CH_MAX = chargeConst('maxHold');
const CH_DMG = chargeConst('damageMul');
const CH_KB = chargeConst('knockbackMul');
const CH_PUSH = chargeConst('pushMul');
const CH_FREEZE = chargeConst('freezeMul');
const CH_REC = chargeConst('recoveryExtra');
const CH_CANCEL = chargeConst('cancelLag');

// ---- Vérification 84/84 contre le moveset de Wez ----
const moveset = readFileSync(new URL('../docs/MOVESET_WEZ.md', import.meta.url), 'utf8');
const wezNames = [...moveset.matchAll(/^- [^—\n]+— ([^:\n]+) :/gm)].map(m => m[1].trim());
const codeNames = [];
for (const k of ELEMENT_ORDER) {
  const e = ELEMENTS[k];
  codeNames.push(e.lights.jabs[0].name, e.lights.forward.name, e.lights.up.name,
    e.lights.down.name, e.lights.air.name, e.lights.airBack.name,
    e.lights.airUp.name, e.lights.airDown.name, e.specials.neutral.name,
    e.specials.neutral.charged.name, e.specials.forward.name,
    e.specials.up.name, e.specials.down.name, e.ult.name);
}
const missing = wezNames.filter(n => !codeNames.includes(n));
const extra = codeNames.filter(n => !wezNames.includes(n));
if (wezNames.length !== 84 || codeNames.length !== 84 || missing.length || extra.length) {
  throw new Error(`noms moveset ${wezNames.length}/84, code ${codeNames.length}/84, `
    + `manquants [${missing}], en trop [${extra}]`);
}

const fr = (n) => String(n).replace('.', ',');
const dmg = (d) => d.hits ? `${fr(d.damage)}×${d.hits} = ${fr(+(d.damage * d.hits).toFixed(1))}` : fr(d.damage ?? 0);
const kb = (d) => d.finalKnockback ? `${d.knockback} → ${d.finalKnockback} (dernier coup)` : String(d.knockback ?? 0);
const angle = (d) => d.finalAngle != null && d.finalAngle !== d.angle
  ? `${d.angle}° → ${d.finalAngle}°` : `${d.angle ?? 0}°`;
const timing = (d) => `${fr(d.startup)} / ${fr(d.active ?? d.duration ?? 0)} / ${fr(d.recovery ?? 0.25)} s`
  + (d.cooldown ? ` (recharge ${fr(d.cooldown)} s)` : '');

function objectSummary(o, label) {
  if (!o) return null;
  const bits = [];
  if (o.damage != null) bits.push(`${fr(o.damage)} %`);
  if (o.knockback) bits.push(`éjection ${o.knockback} à ${o.angle}°`);
  if (o.pullForce) bits.push(`aspiration ${o.pullForce}`);
  if (o.push) bits.push(`push +${o.push}`);
  if (o.fuse != null) bits.push(`déclenchement ${fr(o.fuse)} s`);
  if (o.duration) bits.push(`durée ${fr(o.duration)} s`);
  if (o.hp) bits.push(`${o.hp} PV destructible`);
  if (o.platform) bits.push('plateforme temporaire');
  if (o.maxPerType) bits.push(`max ${o.maxPerType}`);
  if (o.triggers?.includes('ownerAttack')) bits.push('déclenché par une attaque de feu du propriétaire');
  if (o.burn) bits.push(`brûlure ${fr(o.burn.dps)} %/s ${fr(o.burn.duration)} s`);
  if (o.slow) bits.push(`slow ×${fr(o.slow.factor)} ${fr(o.slow.duration)} s`);
  if (o.freezeGauge) bits.push(`+${o.freezeGauge} jauge de gel`);
  if (o.mark) bits.push(`marque ${fr(o.mark.duration)} s`);
  if (o.wet) bits.push(`mouillé ${fr(o.wet.duration)} s`);
  if (o.axisEject) bits.push('expulsion selon l\'axe tenu');
  return `${label} : ${bits.join(', ')}`;
}
function surfaceSummary(s, label) {
  if (!s) return null;
  const eff = (e) => e ? `friction ×${fr(e.frictionMul)}, accél. ×${fr(e.accelMul)}, plafond ×${fr(e.capMul)}` : null;
  const bits = [`largeur ${s.w} px`, `durée ${fr(s.duration)} s`];
  if (s.foeEffect) bits.push(`adversaire (${eff(s.foeEffect)})`);
  if (s.ownerEffect) bits.push(`propriétaire (${eff(s.ownerEffect)})`);
  if (s.applyWet) bits.push('mouille l\'adversaire');
  return `${label} : ${bits.join(' ; ')}`;
}
function effects(d) {
  const out = [];
  if (d.burn) out.push(`brûlure ${fr(d.burn.dps)} %/s pendant ${fr(d.burn.duration)} s`);
  if (d.slow) out.push(`slow ×${fr(d.slow.factor)} pendant ${fr(d.slow.duration)} s`);
  if (d.stun) out.push(`stun ${fr(d.stun)} s`);
  if (d.maxStun) out.push(`stun max ${fr(d.maxStun)} s à pleine charge`);
  if (d.freezeGauge) out.push(`+${d.freezeGauge} jauge de gel`);
  if (d.push) out.push(`push +${d.push} px/s`);
  if (d.pull) out.push(`attire ${d.pull} px/s (décroissance ${fr(d.pullDecay)})`);
  if (d.armor) out.push(`**armure ${d.armor}**`);
  if (d.mark) out.push(`marque ${fr(d.mark.duration)} s`);
  if (d.wet) out.push(`mouillé ${fr(d.wet.duration)} s`);
  if (d.lunge) out.push(`propulsion avant ${d.lunge} px/s`);
  if (d.recoilOnHit) out.push(`recul propre au contact ${d.recoilOnHit} px/s`);
  if (d.diveVel) out.push(`plongeon ${d.diveVel} px/s`);
  if (d.bounceOnHit) out.push(`rebond au contact ${d.bounceOnHit} px/s`);
  if (d.hits) out.push(`${d.hits} coups (intervalle ${fr(d.hitInterval ?? 0.07)} s)`);
  if (d.tickInterval) out.push(`tic toutes les ${fr(d.tickInterval)} s`);
  if (d.finalDamage != null && !d.hits) out.push(`coup final ${fr(d.finalDamage)} %, éjection ${d.finalKnockback} à ${d.finalAngle}°`);
  if (d.carry) out.push(`emporte (pushForce ${d.pushForce})`);
  if (d.carryPush) out.push(`emporte au contact (carryPush ${d.carryPush})`);
  if (d.rooted) out.push('enraciné pendant l\'attaque');
  if (d.oncePerAirtime) out.push('1× par phase aérienne');
  if (d.groundOnly) out.push('au sol uniquement');
  if (d.pierce) out.push('traverse la cible');
  if (d.homing) out.push(`poursuite limitée (virage ${fr(d.homing.turnRate)} rad/s, ${fr(d.homing.duration)} s)`);
  if (d.groundBounce) out.push(`rebondit ${d.groundBounce.count}× au sol`);
  if (d.shardBurst) out.push(objectSummary(d.shardBurst, 'fragments à l\'impact'));
  if (d.prison) out.push(`prison si charge suffisante : gel ${fr(d.prison.minDuration)}-${fr(d.prison.maxDuration)} s (plafond moteur 0,75 s, immunité 3,5 s ensuite)`);
  if (d.dashCancel) out.push(`annulable après ${fr(d.dashCancel.after)} s${d.dashCancel.attackOnly ? ' par une attaque' : ' (saut/attaque/esquive)'}`);
  if (d.dashSteer) out.push('correction de trajectoire en glissade');
  if (d.deflect) out.push(`déviation ${fr(d.deflect.window)} s, renvoie les projectiles ×${fr(d.deflect.speedMul)}, repousse au contact ${d.deflect.pushDamage} %`);
  if (d.endExplosion) out.push(`explosion finale ${d.endExplosion.damage} %, éjection ${d.endExplosion.knockback} à ${d.endExplosion.angle}°, rayon ${d.endExplosion.radius} px, recul propre ${d.endExplosion.recoil}`);
  if (d.blastBelow) out.push('souffle brûlant en dessous');
  if (d.diagonalImpulse) out.push('impulsion diagonale choisie à l\'axe');
  if (d.verticalIfNeutral) out.push('vertical si axe neutre');
  if (d.aimable) out.push('direction choisie à l\'axe, correction unique');
  if (d.invuln) out.push(`invulnérable ${fr(d.invuln)} s`);
  if (d.fallbackImpulse) out.push(`repli si rien à accrocher : impulsion ${d.fallbackImpulse.vx}/${d.fallbackImpulse.vy} px/s`);
  if (d.range && d.kind === 'grapple') out.push(`portée d'accroche ${d.range} px, treuil ${d.reelSpeed} px/s`);
  if (d.maxDamage) out.push(`à pleine charge : ${d.maxDamage} %, éjection ${d.maxKnockback}, portée ${d.range} px (marqué/balise)`);
  const scale = d.chargeScaleObject || d.chargeScaleProjectile;
  if (scale) out.push('échelle avec la charge : ' + Object.entries(scale)
    .map(([k, v]) => `${k} ${fr(v[0])}→${fr(v[1])}`).join(', '));
  if (d.baseRange) out.push(`portée ${d.baseRange}→${d.maxRange} px et durée ${fr(d.baseDuration)}→${fr(d.maxDuration)} s selon la charge`);
  if (d.spawnObject) out.push(objectSummary(d.spawnObject, 'objet créé'));
  if (d.object) out.push(objectSummary(d.object, 'objet posé'));
  if (d.onLandObject) out.push(objectSummary(d.onLandObject, 'à l\'atterrissage'));
  if (d.onGroundObject) out.push(objectSummary(d.onGroundObject, 'au sol sans toucher'));
  if (d.spawnSurface) out.push(surfaceSummary(d.spawnSurface, 'surface créée'));
  if (d.onLandSurface) out.push(surfaceSummary(d.onLandSurface, 'surface à l\'impact'));
  if (d.surface) out.push(surfaceSummary(d.surface, 'surface posée'));
  if (d.trailSurface) out.push(surfaceSummary({ ...d.trailSurface, w: d.trailSurface.w }, 'traînée de surface'));
  return out.filter(Boolean).join(' ; ') || '—';
}
const reach = (d, key) => {
  if (d.range && !d.box) return `+${4 + d.range} px`;
  if (!d.box) return specialRange(d);
  if (key === 'up' || key === 'airUp') return `${-d.box[1]} px de haut`;
  if (key === 'airDown') return `${d.box[1] + d.box[3]} px sous les pieds`;
  if (key === 'airBack') return `${-(d.box[0])} px derrière`;
  return `${d.box[0] + d.box[2]} px`;
};
function specialRange(d) {
  const out = [];
  if (d.speed) out.push(`vitesse ${d.speed} px/s`);
  if (d.distance) out.push(`distance ${d.distance} px`);
  if (d.secondDistance) out.push(`2e impulsion ${d.secondDistance} px à ${d.secondSpeed} px/s`);
  if (d.radius) out.push(`rayon ${d.radius} px`);
  if (d.width && d.height) out.push(`taille ${d.width}×${d.height} px`);
  if (d.riseVel) out.push(`montée ${d.riseVel} px/s`);
  if (d.driftSpeed) out.push(`dérive max ${d.driftSpeed} px/s`);
  if (d.life) out.push(`vie ${fr(d.life)} s`);
  if (d.launchAngle) out.push(`lancé à ${d.launchAngle}°`);
  if (d.gravity) out.push(`gravité ${d.gravity} px/s²`);
  if (d.baseRange) out.push(`portée ${d.baseRange}→${d.maxRange} px`);
  if (d.object?.offsetX) out.push(`posé à ${d.object.offsetX} px devant`);
  return out.join(' ; ') || '—';
}
function ultDetail(d) {
  const out = [];
  if (d.count) out.push(`${d.count} plaques espacées de ${d.spacing} px, ${d.plaqueW}×${d.plaqueH} px, une toutes les ${fr(d.interval)} s, plateformes ${fr(d.plaqueLife)} s`);
  if (d.travel) out.push(`comète dirigée sur la position adverse au départ, trajet borné à ${d.travel} px à ${d.speed} px/s, explosion finale ${d.explosionDamage} %, éjection ${d.explosionKnockback} à ${d.explosionAngle}°, rayon ${d.explosionRadius} px`);
  if (d.width && d.height) out.push(`vague ${d.width}×${d.height} px à ${d.speed} px/s, direction choisie au startup`);
  if (d.radius && d.height) out.push(`cyclone rayon ${d.radius} px, hauteur ${d.height} px, dérive ${d.speed} px/s orientable (±${d.steer}), aspiration ${d.pullForce}, soulèvement ${d.liftForce}`);
  if (d.telegraph) out.push(`marque posée au spawn, télégraphie ${fr(d.telegraph)} s, portée ${d.range} px, ${d.baliseDamage} % et éjection ${d.baliseKnockback} si balise présente`);
  if (d.crystalDamage) out.push(`cristaux surgissants ${d.crystalDamage} %, éjection ${d.crystalKnockback} à ${d.crystalAngle}°, toutes les ${fr(d.crystalInterval)} s, surfaces gelées derrière la vague`);
  if (d.finalEject) out.push(`projection finale ${fr(d.finalDamage)} %, éjection ${d.finalKnockback} à ${d.finalAngle}°`);
  return out.join(' ; ') || '—';
}

const KIND_FR = { projectile: 'Projectile', dash: 'Dash', recovery: 'Récupération', zone: 'Zone',
  wave: 'Vague', pillar: 'Pilier', teleport: 'Téléportation', trap: 'Piège au sol',
  object: 'Objet posé', cone: 'Cône', grapple: 'Grappin', surface: 'Surface',
  deflect: 'Déviation', surcharge: 'Décharge ciblée', doubleDash: 'Double dash' };

const variantRows = ELEMENT_ORDER.map(k => {
  const e = ELEMENTS[k], n = e.specials.neutral, v = n.charged;
  return '| **' + e.name + '** | ' + n.name + ' | **' + v.name + '** | ' + v.desc + ' |';
}).join('\n');

let md = `# Attaques des éléments — Stickman élémentaire

Liste complète des 84 attaques du moveset de Wez (\`docs/MOVESET_WEZ.md\`,
6 éléments × 14 coups), **générée depuis le code**
(\`node tools/gen-attaques.mjs\` : \`src/elements.js\` pour les coups,
constantes moteur extraites de \`src/game.js\`, noms vérifiés 84/84 contre
le moveset à chaque régénération). Ne pas éditer les chiffres à la main :
modifier le code puis régénérer. Les tableaux de mesures (seuils KO,
ultimes, immobilisations, récupérations) sont des mesures moteur du
2026-12-26, protocole indiqué à chaque tableau ; \`tests/smoke.mjs\`
revérifie les ultimes et les seuils avant au bord à chaque run.

## Comment lire les chiffres

- **Dégâts** : points de pourcentage ajoutés à la cible. Multi-hit :
  dégâts par coup × nombre de coups, seul le dernier éjecte fort.
- **Éjection (knockback)** : impulsion de base. Vitesse réelle
  V = (0,75 × knockback + min(0,016 × knockback ; 8,5) × % cible) × 1,10
  / poids cible. Limites d'éjection : x ±1020, haut -840, bas 680 ;
  plateforme principale x ∈ [-420, 420].
- **Angle** : 0° = horizontal avant, 90° = vertical haut, négatif = bas.
  DI de la cible : ±12°.
- **Temps** : démarrage / actif / récupération. Spéciaux : récupération
  0,25 s sauf mention, recharge **partagée** entre les 4 spéciaux
  (utiliser un spécial bloque aussi la récupération pendant la recharge).
- **Jab 1 et grab** : démarrage uniforme pour tous (0,06 s / 0,22 s),
  ancre d'équité des règles de priorité (voir \`docs/PRIORITES.md\`). Le
  grab est hors des 14 coups du moveset (structure moteur), listé après
  chaque tableau.
- **Armure** (Terre) : pendant démarrage/actif, un coup de dégâts ≤ seuil
  inflige ses dégâts sans interrompre, sans éjection ni statut. Le grab
  ignore l'armure ; un coup plus lourd la perce.
- **Jauge de gel** (Glace) : chaque coup non bloqué ajoute des points ;
  à 100, gel 0,75 s puis immunité 3,5 s sans accumulation. La jauge fond
  après 2 s sans gain. Cristaux visibles dès 60 points.
- **Push / pull** (Eau, Air) : impulsion horizontale ajoutée à
  l'éjection, ou attraction vers l'attaquant (Fouet liquide).
- **Marque** (Foudre) et **mouillé** (Eau) : statuts sans immobilisation,
  ils préparent Surcharge / Réseau d'orage et les interactions v1.
- **Ultime** : jauge ${ULT_MAX} points (0,9/% infligé, 0,55/% subi).
  **Plafond ${ULT_CAP} % de dégâts directs par activation et par cible**,
  quel que soit le nombre de tics/impacts ; éjection et statuts restent
  appliqués au-delà (la brûlure du Phénix s'ajoute après). Un coup pendant
  le démarrage annule l'ultime, jauge perdue.

## Attaques chargées (maintenir le bouton)

Le démarrage se paie d'abord, comme un tap : relâcher avant la fin du
démarrage donne l'attaque normale. Bouton encore tenu à la fin du
démarrage : l'attaque est gelée au point prêt (orbe croissante aux
mains), relâcher frappe immédiatement. Maintien maximal ${fr(CH_MAX)} s
depuis l'appui, puis auto-relâche à pleine charge. Un coup reçu pendant
la charge l'annule (armure de la définition chargée exceptée) ; bouclier
(${fr(CH_CANCEL)} s de vulnérabilité) et esquive annulent aussi.

### Spécial neutre chargé : une autre attaque

Maintien d'au moins ${fr(CH_THRESHOLD)} s puis relâche : le spécial
neutre devient la variante de l'élément, fonction différente cohérente
avec son identité — c'est le 10e coup du moveset de Wez.

| Élément | Neutre (tap) | Neutre chargé (maintien ≥ ${fr(CH_THRESHOLD)} s) | Fonction |
|---|---|---|---|
${variantRows}

### Autres attaques : charge façon Smash plafonnée

Légères directionnelles et aériennes, spéciaux directionnels et jab 1 :
ratio linéaire entre la fin du démarrage (0) et ${fr(CH_MAX)} s (1) :
dégâts ×(1 + ${fr(CH_DMG)}·ratio), éjection ×(1 + ${fr(CH_KB)}·ratio),
push ×(1 + ${fr(CH_PUSH)}·ratio), jauge de gel ×(1 + ${fr(CH_FREEZE)}·ratio),
stun et attraction +30 % au maximum, **récupération +${fr(CH_REC)} s à
pleine charge** : la charge n'est jamais gratuite. Jab 2/3, grab et
ultime exclus.

## Vue d'ensemble des 6 éléments

| Élément | Identité | Vit. | Poids | Puiss. | Saut | Portée | Course / air | Poids d'éjection | Gravité |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
`;
for (const k of ELEMENT_ORDER) {
  const e = ELEMENTS[k], p = e.physics;
  md += `| **${e.name}** | ${e.description} | ${e.stats.speed}/5 | ${e.stats.weight}/5 | ${e.stats.power}/5 | ${e.stats.jump}/5 | ${e.stats.range}/5 | ${p.runSpeed} / ${p.airSpeed} px/s | ×${fr(p.weightKg)} | ×${fr(p.gravityScale)} |\n`;
}

for (const k of ELEMENT_ORDER) {
  const e = ELEMENTS[k], p = e.physics, L = e.lights, S = e.specials;
  md += `\n## ${e.name}\n\n${e.description}\n\nCourse ${p.runSpeed} px/s, air ${p.airSpeed} px/s, saut ${p.jumpVel} px/s, double saut ${p.doubleJumpVel} px/s, poids d'éjection ×${fr(p.weightKg)}, gravité ×${fr(p.gravityScale)}.\n`;
  md += `\n| Entrée | Attaque | Dégâts | Éjection | Angle | Démarrage / actif / récup. | Portée / vitesse | Effets |\n|---|---|---:|---:|---:|---|---|---|\n`;
  const jabs = L.jabs;
  const jabDmg = jabs.map(d => fr(d.damage)).join(' + ') + ' = ' + fr(+jabs.reduce((s, d) => s + d.damage, 0).toFixed(1));
  const jabKb = jabs.map(d => d.knockback).join(' / ');
  const jabTiming = jabs.map(d => `${fr(d.startup)}/${fr(d.active)}/${fr(d.recovery)}`).join(' · ') + ' s';
  const jabEffects = [...new Set(jabs.map(d => effects(d)).filter(x => x !== '—'))].join(' ; ') || '—';
  md += `| Neutre (sol, 3 coups) | **${jabs[0].name}** | ${jabDmg} % | ${jabKb} | ${jabs.map(d => d.angle + '°').join(' / ')} | ${jabTiming} | ${reach(jabs[0], 'forward')} | ${jabEffects} |\n`;
  const rows = [
    ['Avant (sol)', L.forward, 'forward'],
    ['Haut (sol)', L.up, 'up'],
    ['Bas (sol)', L.down, 'down'],
    ['Aérien avant', L.air, 'air'],
    ['Aérien arrière', L.airBack, 'airBack'],
    ['Aérien haut', L.airUp, 'airUp'],
    ['Aérien bas', L.airDown, 'airDown'],
    ['Spécial neutre', S.neutral, 'special'],
    [`Spécial neutre chargé (≥ ${fr(CH_THRESHOLD)} s)`, S.neutral.charged, 'special'],
    ['Spécial avant', S.forward, 'special'],
    ['Spécial haut (récupération)', S.up, 'special'],
    ['Spécial bas', S.down, 'special'],
  ];
  for (const [label, d, key] of rows) {
    const kind = d.kind ? ` (${KIND_FR[d.kind] || d.kind})` : '';
    md += `| ${label} | **${d.name}**${kind} | ${dmg(d)} % | ${kb(d)} | ${angle(d)} | ${timing(d)} | ${reach(d, key)} | ${effects(d)} |\n`;
  }
  const u = e.ult;
  md += `| Ultime | **${u.name}** | ${fr(u.damage)} %${u.count ? ' par plaque' : u.tickInterval ? ' par tic' : ''} | ${u.knockback} | ${u.angle}° | ${fr(u.startup)} / ${fr(u.duration)} / — s | ${ultDetail(u)} | ${effects(u)} |\n`;
  const g = L.grab;
  md += `\nGrab (hors moveset) : **${g.name}**, ${fr(g.damage)} %, éjection ${g.knockback} à ${g.angle}°, démarrage ${fr(g.startup)} s, récupération ${fr(g.recovery)} s, portée ${reach(g, 'grab')} ; ${effects(g)}. Traverse le bouclier et l'armure.\n`;
}

md += `
## Seuils KO mesurés (légère avant et haut, moteur)

Mesures du 2026-12-26, entrées réelles dans le moteur : attaquant à
55 px de la cible (30 px pour le haut), cible sans DI, sans recovery,
aucune entrée après le coup (la glissade au sol en hitstun compte).
Valeur = % de la cible **avant** le coup à partir duquel elle perd une
vie. En match réel, DI + recovery repoussent ces seuils ; ils servent à
comparer les éléments. À x ≥ 350 (près du bord), presque tous les
avants tuent dès 0 % sans recovery (la cible glisse hors plateforme) :
le « bord » ci-dessous est x = 300, à 120 px du bord, là où les
éléments se différencient.

### Avant au centre (cible à x = 0)

| Attaquant ↓ / Cible → | Feu | Eau | Terre | Air | Foudre | Glace | Moy. attaquant |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Feu** | 79 | 79 | 109 | 58 | 65 | 92 | 80,3 |
| **Eau** | 89 | 92 | 121 | 73 | 75 | 104 | 92,3 |
| **Terre** | 80 | 77 | 114 | 56 | 68 | 94 | 81,5 |
| **Air** | 109 | 105 | 146 | 81 | 93 | 125 | 109,8 |
| **Foudre** | 87 | 87 | 118 | 66 | 73 | 101 | 88,7 |
| **Glace** | 94 | 92 | 127 | 69 | 79 | 109 | 95,0 |
| **Moy. cible** | 89,7 | 88,7 | 122,5 | 67,2 | 75,5 | 104,2 | **91,3** |

Règle d'équilibrage : aucun élément ne tue plus de 15 % plus tôt que la
moyenne sans contrepartie. Au centre : Feu -12 % (portée 64 px, la plus
courte ; endlag 0,36 s), Terre -11 % (démarrage 0,19 s, le plus lent ;
course 295 px/s ; récupération faible), Air +20 % plus tard
(multi-hit qui accumule, mobilité et récupération maximales, poids
0,88). Aucune violation.

### Avant au bord (cible à x = 300)

| Attaquant ↓ / Cible → | Feu | Eau | Terre | Air | Foudre | Glace | Moy. attaquant |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Feu** | 14 | 15 | 30 | 4 | 7 | 21 | 15,2 |
| **Eau** | 46 | 47 | 57 | 39 | 41 | 51 | 46,8 |
| **Terre** | 14 | 13 | 32 | 2 | 7 | 21 | 14,8 |
| **Air** | 27 | 27 | 48 | 14 | 21 | 36 | 28,8 |
| **Foudre** | 20 | 22 | 37 | 11 | 13 | 28 | 21,8 |
| **Glace** | 23 | 25 | 42 | 13 | 16 | 32 | 25,2 |
| **Moy. cible** | 24,0 | 24,8 | 41,0 | 13,8 | 17,5 | 31,5 | **25,4** |

Au bord, Feu et Terre tuent le plus tôt en valeur absolue (14-15 %
contre 21,8-28,8 pour Foudre/Glace/Air) : c'est leur fonction
(rushdown à courte portée et endlag punissable ; tank lent à démarrage
0,19 s). Eau est l'exception assumée : le Fouet liquide **attire** au
lieu d'éjecter, son kill au bord passe par Surf, le grab (push 175) et
les aériennes à push. Les écarts relatifs sont amplifiés par les petits
seuils absolus ; aucune correction appliquée, contreparties ci-dessus.

### Haut au centre (cible à x = 0)

| Attaquant | vs Feu | vs Eau | vs Terre | vs Air | vs Foudre | vs Glace |
|---|---:|---:|---:|---:|---:|---:|
| **Feu** | 229 | 218 | 311 | 172 | 208 | 261 |
| **Eau** | 262 | 249 | 353 | 198 | 238 | 297 |
| **Terre** | 190-300 | 180-310 | 260-380 | 150-260 | 180-270 | 220-340 |
| **Air** | jamais | jamais | jamais | jamais | jamais | jamais |
| **Foudre** | 242 | 230 | 327 | 183 | 220 | 275 |
| **Glace** | 230-240 | 220-250 | 300-310 | 170-210 | 200-210 | 260-270 |

Les hauts multi-hit (Terre, Air, Glace) sont des outils de juggle, pas
des finitions verticales : à haut %, les premiers coups éjectent la
cible hors des suivants, le coup final ne connecte plus — d'où des
fenêtres de KO non monotones (Terre, Glace) ou aucun KO vertical (Air,
dont l'identité est l'accumulation et la mobilité ; ses finitions sont
le Plongeon sous vide, l'avant au bord et l'Ouragan). Les hauts
mono-coup (Feu, Eau, Foudre) tuent verticalement à 172-353 % selon le
poids. Rendre les multi-hit finisseurs exigerait un verrouillage de
cible dans le moteur, hors périmètre de cette vague.

## Ultimes mesurés

Mesures du 2026-12-26 : lanceur à x = -160, cible Feu à x = 0, 0 %.
« Fuite » = course à l'opposé dès l'activation (50 frames) puis
recovery simple si hors scène ; « esquive » = esquive dès le démarrage
(non optimale : l'esquive à la décharge du Réseau d'orage donne 0 %,
vérifié dans \`tests/smoke.mjs\`) ; « bouclier » = bouclier tenu pendant
l'ultime ; « KO centre » = % avant l'ultime à partir duquel la cible
immobile meurt malgré une recovery simple.

| Ultime | Immobile | Fuite | Esquive au lancement | Bouclier | KO centre dès |
|---|---:|---:|---:|---:|---:|
| **Phénix** (Feu) | 29,8 % | 0 % | 15,6 % | 0 % | ~150 % |
| **Raz-de-marée** (Eau) | 24 % | 24 % | 24 % | 0 % | ~100 % |
| **Rupture tectonique** (Terre) | 18 % | 0 % | 18 % | 0 % | ~130 % |
| **Ouragan** (Air) | 25,4 % | 12,8 % | 25,4 % | 0 % | >160 % |
| **Réseau d'orage** (Foudre) | 22 % (27 % avec balise) | 22 % | 22 % | 0 % | ~110 % |
| **Glacier** (Glace) | 27 % | 19 % | 27 % | 0 % | ~80 % |

Tous dans la fourchette cible 18-32 %, plafond ${ULT_CAP} % respecté.
Ajustements du 2026-12-26 : **Rupture tectonique 8 → 18 % par plaque**
(une seule plaque touche en pratique, mesuré à toutes les distances ;
8 % était injustifié face à 22-29,8 % pour les autres) et **Glacier
cristaux 5 → 4 %, brisure 565 → 520** (29 % et KO dès ~75 % avec
slow/jauge/surfaces en plus ; ramené à 27 % et KO dès ~80 %, toujours
le plus fort en échange d'un démarrage de 0,48 s et d'une vague lente).
Phénix reste le plus gros total immobile mais la fuite donne 0 % et le
lanceur voyage avec la comète. L'Ouragan emporte hors scène : sans
recovery, une cible immobile au centre meurt dès 0 % ; avec recovery,
il ne tue pas avant 160 %.

## Immobilisations plafonnées (mesuré)

- **Prison cristalline** : gel seulement si maintien > ~0,73 s, durée
  0,41 s à 0,80 s de maintien jusqu'à **0,74 s à pleine charge**
  (plafond moteur 0,75 s), immunité 3,5 s ensuite (une seconde prison
  pendant l'immunité ne gèle pas). Bouclier : 0 % et aucun gel.
  Incapacité totale (hitstun + gel) : 0,80 s max ; chaîne généreuse
  prison → avant → jabs avec repositionnement : 0,82 s continue max,
  29,4 % au total, jauge bloquée par l'immunité.
- **Jauge de gel** : Éclat de grêle = +36 de jauge (24 + fragments) et
  9 % ; chaîne grêle → Patin → Pointe de cristal = jauge 72, 26 %,
  aucun gel, avec fenêtres de contre-jeu entre chaque coup (recharges
  partagées 0,85 s puis 1,5 s). Il faut un 4e coup pour geler.
- **Stuns Foudre** : plafond moteur 0,4 s ; maximum réel 0,35 s
  (Surcharge pleine charge et Réseau d'orage), légères ≤ 0,16 s.
  Chaîne Surcharge marqué+balise → avant → jabs repositionnée :
  incapacité continue max 0,45 s, 29 %.
- **Marques** : aucun immobilisation — une cible marquée court 225 px
  en 0,5 s. La marque prépare Surcharge/Réseau, elle ne contrôle pas.
- **Aspirations** (Trombe spiralée, Cyclone aspirant, Bulle de
  pression) : la fuite au sol dès la relâche donne 0 % pour les trois
  (la charge de 1,2 s est le télégraphe), le bouclier donne 0 %,
  l'esquive au lancement ne suffit pas (la zone dure plus que les
  i-frames), la destruction demande 2 coups (14 PV ; la Bulle, 7 PV,
  tombe en un avant). Cible immobile pleine charge : Trombe 12,9 %,
  Cyclone 11,9 %, Bulle 7 %.
- **Bouclier brisé** : stun 2,2 s, commun à tous — c'est le prix d'un
  bouclier tenu trop longtemps (drain 11 PV/s), pas un outil d'élément.

## Combos et setups surveillés (mesuré, aucun abus prouvé)

- **Souffle du dragon pleine charge** : 22,9 % cible immobile à
  120-220 px, 12,8 % à 320 px ; fuite ou saut par-dessus pendant la
  charge de 1,2 s = 0 % ; bouclier = 0 % mais ~25 PV de bouclier
  perdus ; esquive à la relâche insuffisante (21,2 %, le cône dure
  0,92 s). Enraciné, recharge 1,6 s.
- **Mèche incendiaire + Boule ardente** : 24,5 % si la cible reste près
  de la mèche jusqu'au déclenchement ; la recharge partagée impose
  ~1,9 s d'attente après la pose, la cible qui part ne prend que la
  Boule (11,4 %). Mèche seule au fuse : 16 % brûlure incluse.
- **Surcharge marqué + balise pleine charge** : 19,8 % (15,9 % sans
  balise), stun 0,35 s, après pose de balise (recharge partagée 2 s)
  et marque préalable.
- **Jauge de gel rapide** : voir ci-dessus, 3 coups = 72/100 sans gel.
- **Trombe aspiration forte** : voir ci-dessus, fuite et bouclier à 0 %.

## Récupérations mesurées

Depuis x = ±900, y = 400 (blast ±1020/680), diagonale vers la scène
tenue, symétrique des deux côtés. Tous reviennent **sans** double saut.

| Élément | Récupération | Sans double saut | Avec double saut | Marge |
|---|---|---|---|---|
| Feu | Réacteur inversé | retour 1,05 s, atterrit x ≈ 399 | 1,43 s, x ≈ 243 | bord de plateforme |
| Eau | Lasso de courant | retour 2,05 s (repli + 2e lasso), x ≈ 230 | idem | la plus lente, vulnérable |
| Terre | Catapulte tectonique | retour 1,17 s, x ≈ 348 | 1,53 s, x ≈ 230 | correcte malgré le poids |
| Air | Sphère rebondissante | retour 1,30 s, x ≈ 191 | 1,72 s, x ≈ -45 | la plus profonde |
| Foudre | Arc de retour | retour 0,23 s, x ≈ 395 | idem | téléportation, direction à ne pas rater |
| Glace | Rebond de cristal | retour 1,05 s, x ≈ 405 | 1,42 s, x ≈ 265 | bord de plateforme |

## Annexe défense (commune, sauf grab)

- **Bouclier** (au sol) : 60 PV, drain 11 PV/s tenu, régénération
  14 PV/s après 1 s. Coup bloqué : perte 1,4 × dégâts, shieldStun
  0,12 s + 0,008 s/dégât. Brisé : stun 2,2 s. Le grab traverse le
  bouclier.
- **Esquive** : 0,36 s, i-frames 0,067-0,25 s, recharge 0,75 s,
  impulsion 560 px/s, une esquive aérienne par phase aérienne.
- **Grab** : démarrage 0,22 s pour tous ; portée, projection et effet
  propres à chaque élément (voir tableaux). Perd contre une hitbox
  active adverse, ignore bouclier et armure.
- **DI** : ±12° sur la trajectoire d'éjection.
- **Mort subite** : égalité parfaite au timer ou double KO simultané :
  1 vie, 150 %, 30 s, 1 s d'invulnérabilité.

## Synthèse comparative

- **Feu** — rushdown : kill avant le plus précoce au centre et au bord,
  brûlure partout, propulsion ; portée la plus courte, endlag punissable,
  Souffle et Phénix esquivables par la fuite pendant le télégraphe.
- **Eau** — contrôle des trajectoires : Fouet qui attire, push, surf,
  grappin ; kill au bord par déplacement, pas par l'avant ; récupération
  la plus lente.
- **Terre** — tank/grappler : armure, dégâts bruts, terrain (rocher,
  piège, plaques) ; démarrage et course les plus lents, Rupture
  télégraphiée 0,5 s.
- **Air** — juggle multi-hit, mobilité et récupération maximales,
  aspirations et déviation ; éjection directe la plus faible, haut sans
  KO vertical, poids 0,88.
- **Foudre** — hit-and-run : démarrages les plus courts, marques,
  micro-stuns plafonnés, téléportation ; portée courte, poids 0,90.
- **Glace** — trapper : slow + jauge de gel sur presque tout, surfaces
  gelées, prison plafonnée 0,75 s avec immunité ; démarrage moyen-lent,
  recharges longues, Glacier fort mais télégraphié.
`;

writeFileSync(new URL('../docs/ATTAQUES.md', import.meta.url), md);
console.log('docs/ATTAQUES.md régénéré', md.length, 'caractères, noms 84/84 vérifiés');
