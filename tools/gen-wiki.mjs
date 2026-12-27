// Régénère docs/WIKI_ATTAQUES.md. Usage : node tools/gen-wiki.mjs
//
// Sources, dans cet ordre d'autorité :
//   1. docs/MOVESET_CHATGPT_2026-12-27.md — identités, noms (84 + 6
//      grabs), comportements, grammaires, grille de distinctivité,
//      règles, dix conditions de validation, limite d'équilibrage.
//      C'est LA source de conception ; le wiki ne fait que la mettre
//      en tables de validation. (Limite de transcription documentée
//      dans la source : descriptions reformulées, pas citées.)
//   2. src/input.js — entrées clavier J1/J2 et manette, parsées depuis
//      KEYBOARD1 / KEYBOARD2 / PAD_BUTTONS, jamais recopiées à la main.
//   3. src/elements.js — chiffres actuels du code, à titre provisoire
//      uniquement. FALLBACK DOCUMENTÉ : tant qu'un nom du code ne
//      correspond pas au nom de la source (migration en attente), les
//      chiffres affichés sont étiquetés « hérités de l'ancien kit,
//      même input » et ne valident pas la nouvelle attaque. Si
//      l'input n'existe pas encore dans le code, ou si elements.js ne
//      s'importe pas (migration en cours par une autre tâche), la
//      cellule dit « non migré » et la génération continue : le wiki
//      ne doit jamais casser parce que le code n'a pas suivi.
//
// Le wiki n'est JAMAIS édité à la main : corriger la source (ou le
// code), puis régénérer.
import { readFileSync, writeFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../docs/MOVESET_CHATGPT_2026-12-27.md', import.meta.url), 'utf8');
const inputSrc = readFileSync(new URL('../src/input.js', import.meta.url), 'utf8');

// ---- 1. Source moveset ------------------------------------------------

const INPUTS = [
  { id: 'jab', label: 'Légère neutre (sol)' },
  { id: 'forward', label: 'Légère avant (sol)' },
  { id: 'up', label: 'Légère haut (sol)' },
  { id: 'down', label: 'Légère bas (sol)' },
  { id: 'air', label: 'Aérienne avant' },
  { id: 'airBack', label: 'Aérienne arrière' },
  { id: 'airUp', label: 'Aérienne haut' },
  { id: 'airDown', label: 'Aérienne bas' },
  { id: 'spNeutral', label: 'Spécial neutre' },
  { id: 'spCharged', label: 'Spécial neutre chargé' },
  { id: 'spForward', label: 'Spécial avant' },
  { id: 'spUp', label: 'Spécial haut (récupération)' },
  { id: 'spDown', label: 'Spécial bas' },
  { id: 'ult', label: 'Ultime (jauge pleine)' },
  { id: 'grab', label: 'Grab' },
];
const ELEMENTS_META = [
  { key: 'feu', name: 'Feu' }, { key: 'eau', name: 'Eau' },
  { key: 'terre', name: 'Terre' }, { key: 'air', name: 'Air' },
  { key: 'foudre', name: 'Foudre' }, { key: 'glace', name: 'Glace' },
];

// Découpe en sections ## Titre.
const sections = new Map();
for (const part of source.split(/^## /m).slice(1)) {
  const nl = part.indexOf('\n');
  sections.set(part.slice(0, nl).trim(), part.slice(nl + 1).trim());
}
for (const needed of ['Identités', 'Règles de la refonte', 'Grammaires visuelles',
  'Grille de distinctivité', 'Dix conditions de validation',
  "Limite d'équilibrage", ...ELEMENTS_META.map((e) => e.name)]) {
  if (!sections.has(needed)) throw new Error(`section source absente : ${needed}`);
}

const kits = new Map(); // key -> { identity, grammar, attacks: Map id->{name,desc} }
let attackCount = 0;
let grabCount = 0;
for (const { key, name } of ELEMENTS_META) {
  const body = sections.get(name);
  const identity = body.match(/^Identité : (.+)$/m)?.[1].trim().replace(/\.$/, '');
  const grammar = body.match(/^Grammaire : (.+)$/m)?.[1].trim();
  if (!identity || !grammar) throw new Error(`${name} : identité/grammaire absente`);
  const attacks = new Map();
  for (const m of body.matchAll(/^- `(\w+)` — \*\*([^*]+)\*\* : (.+)$/gm)) {
    const [, id, atkName, desc] = m;
    if (attacks.has(id)) throw new Error(`${name} : input en double ${id}`);
    attacks.set(id, { name: atkName.trim(), desc: desc.trim() });
  }
  for (const { id } of INPUTS) {
    if (!attacks.has(id)) throw new Error(`${name} : attaque absente pour ${id}`);
  }
  if (attacks.size !== INPUTS.length) {
    throw new Error(`${name} : ${attacks.size}/${INPUTS.length} attaques`);
  }
  attackCount += attacks.size - 1;
  grabCount += 1;
  kits.set(key, { identity, grammar, attacks });
}
if (attackCount !== 84 || grabCount !== 6) {
  throw new Error(`source ${attackCount}/84 attaques + ${grabCount}/6 grabs`);
}

// Grille de distinctivité : label d'input (court) -> élément -> mot-clé.
const GRID_LABELS = {
  'Légère neutre': 'jab', 'Légère avant': 'forward', 'Légère haut': 'up',
  'Légère bas': 'down', 'Aérienne avant': 'air', 'Aérienne arrière': 'airBack',
  'Aérienne haut': 'airUp', 'Aérienne bas': 'airDown',
  'Spécial neutre': 'spNeutral', 'Spécial neutre chargé': 'spCharged',
  'Spécial avant': 'spForward', 'Spécial haut': 'spUp',
  'Spécial bas': 'spDown', 'Ultime': 'ult', 'Grab': 'grab',
};
const grid = new Map(); // inputId -> Map elementName -> keyword
for (const line of sections.get('Grille de distinctivité').split('\n')) {
  if (!line.startsWith('|') || line.includes('---') || line.includes('| Input |')) continue;
  const cells = line.split('|').slice(1, -1).map((c) => c.trim());
  const id = GRID_LABELS[cells[0]];
  if (!id || cells.length !== 7) throw new Error(`ligne de grille illisible : ${line}`);
  grid.set(id, new Map(ELEMENTS_META.map((e, i) => [e.name, cells[i + 1]])));
}
if (grid.size !== INPUTS.length) throw new Error(`grille ${grid.size}/${INPUTS.length} lignes`);

// ---- 2. Entrées depuis src/input.js -----------------------------------

function parseBlock(constName) {
  const m = inputSrc.match(new RegExp(`const ${constName} = \\{([\\s\\S]*?)\\n\\};`));
  if (!m) throw new Error(`bloc ${constName} introuvable dans src/input.js`);
  const out = {};
  for (const e of m[1].matchAll(/(\w+): \[([^\]]*)\]/g)) {
    out[e[1]] = [...e[2].matchAll(/'([^']+)'|(\d+)/g)]
      .map((x) => x[1] ?? Number(x[2]));
  }
  return out;
}
const KB1 = parseBlock('KEYBOARD1');
const KB2 = parseBlock('KEYBOARD2');
const PAD = parseBlock('PAD_BUTTONS');

const CODE_LABELS = {
  KeyA: 'Q', KeyW: 'Z', KeyS: 'S', KeyD: 'D', KeyF: 'F', KeyG: 'G',
  KeyH: 'H', KeyR: 'R', KeyE: 'E', KeyT: 'T', Enter: 'Entrée',
  Escape: 'Échap', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑',
  ArrowDown: '↓', Numpad1: 'Pavé num. 1', Numpad2: 'Pavé num. 2',
  Numpad3: 'Pavé num. 3', Numpad0: 'Pavé num. 0', Numpad5: 'Pavé num. 5',
  NumpadEnter: 'Entrée pavé num.', NumpadDecimal: 'Pavé num. .',
  End: 'Fin', PageDown: 'Page ↓', Insert: 'Inser', Period: '.',
  Delete: 'Suppr',
};
const PAD_LABELS = {
  0: 'A / Croix', 1: 'B / Rond', 2: 'X / Carré', 3: 'Y / Triangle',
  4: 'LB / L1', 5: 'RB / R1', 6: 'LT / L2', 7: 'RT / R2',
  9: 'Start / Options', 12: 'croix haut', 13: 'croix bas',
  14: 'croix gauche', 15: 'croix droite',
};
const kbLabel = (map, action) => (map[action] ?? [])
  .map((c) => CODE_LABELS[c] ?? c).join(' / ') || '—';
const padLabel = (action) => (PAD[action] ?? [])
  .map((i) => PAD_LABELS[i] ?? `bouton ${i}`).join(' / ') || '—';

// Commande d'un input, par périphérique. « avant/arrière » sont relatifs
// au regard du personnage (le code retourne le facing sur avant).
function commands(id) {
  const a1 = kbLabel(KB1, 'attack').split(' / ')[0];
  const a2 = kbLabel(KB2, 'attack').split(' / ')[0];
  const s1 = kbLabel(KB1, 'special').split(' / ')[0];
  const s2 = kbLabel(KB2, 'special').split(' / ')[0];
  const pa = padLabel('attack');
  const ps = padLabel('special');
  const up1 = kbLabel(KB1, 'up').split(' / ')[0];
  const up2 = kbLabel(KB2, 'up').split(' / ')[0];
  const dn1 = kbLabel(KB1, 'down').split(' / ')[0];
  const dn2 = kbLabel(KB2, 'down').split(' / ')[0];
  const T = {
    jab: [`${a1}`, `${a2}`, pa],
    forward: [`avant + ${a1}`, `avant + ${a2}`, `stick avant + ${pa}`],
    up: [`${up1} + ${a1}`, `${up2} + ${a2}`, `stick haut + ${pa}`],
    down: [`${dn1} + ${a1}`, `${dn2} + ${a2}`, `stick bas + ${pa}`],
    air: [`${a1} en l'air`, `${a2} en l'air`, `${pa} en l'air`],
    airBack: [`arrière + ${a1} en l'air`, `arrière + ${a2} en l'air`,
      `stick arrière + ${pa} en l'air`],
    airUp: [`${up1} + ${a1} en l'air`, `${up2} + ${a2} en l'air`,
      `stick haut + ${pa} en l'air`],
    airDown: [`${dn1} + ${a1} en l'air`, `${dn2} + ${a2} en l'air`,
      `stick bas + ${pa} en l'air`],
    spNeutral: [s1, s2, ps],
    spCharged: [`${s1} maintenu ≥ 0,35 s puis relâché`,
      `${s2} maintenu ≥ 0,35 s puis relâché`, `${ps} maintenu ≥ 0,35 s puis relâché`],
    spForward: [`avant + ${s1}`, `avant + ${s2}`, `stick avant + ${ps}`],
    spUp: [`${up1} + ${s1}`, `${up2} + ${s2}`, `stick haut + ${ps}`],
    spDown: [`${dn1} + ${s1}`, `${dn2} + ${s2}`, `stick bas + ${ps}`],
    ult: [kbLabel(KB1, 'ult'), kbLabel(KB2, 'ult'), padLabel('ult')],
    grab: [kbLabel(KB1, 'grab'), kbLabel(KB2, 'grab'), padLabel('grab')],
  };
  const [j1, j2, pad] = T[id];
  return `J1 \`${j1}\` · J2 \`${j2}\` · Manette ${pad}`;
}

// ---- 3. Chiffres du code (fallback documenté en en-tête) --------------

let codeElements = null;
let codeError = null;
try {
  const mod = await import('../src/elements.js');
  codeElements = mod.ELEMENTS ?? null;
  if (!codeElements) codeError = 'export ELEMENTS absent de src/elements.js';
} catch (err) {
  codeError = `src/elements.js non importable (${err.message})`;
}

// Chemins tolérés : structure actuelle et variantes probables de la
// migration (jab unique au lieu de jabs[], charged au même niveau...).
function codeDef(elementKey, id) {
  const e = codeElements?.[elementKey];
  if (!e) return null;
  const L = e.lights ?? {};
  const S = e.specials ?? {};
  const paths = {
    jab: L.jabs ?? L.jab ?? L.neutral,
    forward: L.forward, up: L.up, down: L.down,
    air: L.air, airBack: L.airBack, airUp: L.airUp, airDown: L.airDown,
    spNeutral: S.neutral,
    spCharged: S.neutral?.charged ?? S.charged,
    spForward: S.forward, spUp: S.up, spDown: S.down,
    ult: e.ult ?? e.ultimate,
    grab: L.grab ?? e.grab,
  };
  return paths[id] ?? null;
}

const fr = (n) => String(n).replace('.', ',');
const esc = (s) => String(s).replace(/\|/g, '\\|');

function reach(d, id) {
  const bits = [];
  if (Array.isArray(d.box)) {
    const [x, y, w, h] = d.box;
    if (id === 'up' || id === 'airUp') bits.push(`${-y} px de haut`);
    else if (id === 'airDown') bits.push(`${y + h} px sous les pieds`);
    else if (id === 'airBack') bits.push(`${-x} px derrière`);
    else bits.push(`${x + w} px devant`);
    bits.push(`boîte ${w}×${h} px`);
  }
  if (d.range) bits.push(`portée ${d.range} px`);
  if (d.speed) bits.push(`vitesse ${d.speed} px/s`);
  if (d.distance) bits.push(`distance ${d.distance} px`);
  if (d.secondDistance) bits.push(`2e impulsion ${d.secondDistance} px`);
  if (d.radius) bits.push(`rayon ${d.radius} px`);
  if (d.width && d.height) bits.push(`taille ${d.width}×${d.height} px`);
  if (d.life) bits.push(`vie ${fr(d.life)} s`);
  if (d.baseRange) bits.push(`portée ${d.baseRange}→${d.maxRange} px selon charge`);
  if (d.travel) bits.push(`trajet borné ${d.travel} px`);
  if (d.count) bits.push(`${d.count} plaques espacées de ${d.spacing} px`);
  return bits;
}
function effect(d) {
  const out = [];
  if (d.hits) out.push(`${d.hits} coups`);
  if (d.burn) out.push(`brûlure ${fr(d.burn.dps)} %/s ${fr(d.burn.duration)} s`);
  if (d.slow) out.push(`slow ×${fr(d.slow.factor)} ${fr(d.slow.duration)} s`);
  if (d.stun) out.push(`stun ${fr(d.stun)} s`);
  if (d.maxStun) out.push(`stun max ${fr(d.maxStun)} s`);
  if (d.freezeGauge) out.push(`+${d.freezeGauge} jauge de gel`);
  if (d.push) out.push(`push +${d.push}`);
  if (d.pull) out.push(`attire ${d.pull} px/s`);
  if (d.armor) out.push(`armure ${d.armor}`);
  if (d.mark) out.push(`marque ${fr(d.mark.duration)} s`);
  if (d.wet) out.push(`mouillé ${fr(d.wet.duration)} s`);
  if (d.lunge) out.push(`propulsion avant ${d.lunge} px/s`);
  if (d.recoilOnHit) out.push(`recul propre ${d.recoilOnHit} px/s`);
  if (d.diveVel) out.push(`plongeon ${d.diveVel} px/s`);
  if (d.bounceOnHit) out.push(`rebond au contact ${d.bounceOnHit} px/s`);
  if (d.carryPush) out.push('emporte au contact');
  if (d.rooted) out.push('enraciné');
  if (d.groundOnly) out.push('au sol uniquement');
  if (d.homing) out.push('poursuite limitée');
  if (d.groundBounce) out.push(`rebondit ${d.groundBounce.count}× au sol`);
  if (d.prison) out.push(`prison ${fr(d.prison.minDuration)}-${fr(d.prison.maxDuration)} s si charge suffisante`);
  if (d.dashCancel) out.push('annulable en cours');
  if (d.deflect) out.push('dévie les projectiles');
  if (d.endExplosion) out.push(`explosion finale ${d.endExplosion.damage} % rayon ${d.endExplosion.radius} px`);
  if (d.diagonalImpulse) out.push('diagonale choisie à l\'axe');
  if (d.aimable) out.push('direction choisie, correction unique');
  if (d.spawnObject || d.object || d.onLandObject || d.onGroundObject) out.push('objet créé/posé');
  if (d.spawnSurface || d.onLandSurface || d.surface || d.trailSurface) out.push('surface créée');
  if (d.finalEject) out.push('projection finale');
  return out;
}
const dmg = (d) => (d.damage === undefined ? null
  : d.hits ? `${fr(d.damage)}×${d.hits} = ${fr(+(d.damage * d.hits).toFixed(1))} %`
    : `${fr(d.damage)} %`);
const timing = (d) => (d.startup === undefined ? null
  : `${fr(d.startup)} / ${fr(d.active ?? d.duration ?? 0)} / ${fr(d.recovery ?? 0.25)} s`
    + (d.cooldown ? `, recharge ${fr(d.cooldown)} s` : ''));

// Cellule chiffres + statut de migration pour une attaque.
let aligned = 0;
let pending = 0;
let missing = 0;
function codeCell(elementKey, id, sourceName) {
  const def = codeDef(elementKey, id);
  if (!def) {
    missing++;
    return codeError
      ? `non migré — ${codeError} ; aucun chiffre affiché`
      : 'non migré dans `src/elements.js` ; aucun chiffre hérité affiché';
  }
  const defs = Array.isArray(def) ? def : [def];
  const codeName = defs[0]?.name ?? '(sans nom)';
  const chainName = defs.map((d) => d.name).join(' – ');
  const isAligned = codeName === sourceName || chainName === sourceName;
  if (isAligned) aligned++; else pending++;
  const head = isAligned
    ? 'nom aligné au code'
    : `hérité de l'ancien kit « ${codeName} », même input — migration en attente`;
  const parts = defs.map((d) => {
    const bits = [timing(d), dmg(d),
      d.knockback !== undefined ? `éjection ${d.knockback} à ${d.angle ?? 0}°` : null,
      ...reach(d, id), ...effect(d)].filter(Boolean);
    return bits.join(' ; ');
  });
  return `${head} : ${parts.join(' ‖ ')}`;
}

// ---- Génération --------------------------------------------------------

let md = `# Wiki des attaques — Stickman élémentaire

Référence de validation de la refonte du 2026-12-27 : chaque attaque,
par élément et par input, avec le comportement attendu, sa distinction
face aux cinq autres au même input, et les chiffres actuels du code à
titre provisoire.

**Généré** par \`node tools/gen-wiki.mjs\` depuis
\`docs/MOVESET_CHATGPT_2026-12-27.md\` (source de conception : noms,
identités, comportements, règles — limite de transcription
documentée dans la source), \`src/input.js\` (entrées parsées, pas
recopiées) et \`src/elements.js\` (chiffres). **Ne jamais éditer ce
fichier à la main** : corriger la source ou le code, puis régénérer.

Chiffres : la source ne fixe aucun équilibrage. Une cellule
« hérité de l'ancien kit » donne les chiffres actuels du même input
sous l'ancien nom ; elle ne valide pas la nouvelle attaque. Une
cellule « non migré » signifie que l'input n'existe pas encore dans
le code (ou que \`src/elements.js\` ne s'importait pas à la
génération) : aucun chiffre n'est inventé pour la remplir.
`;

md += `\n## Règles de la refonte\n\n${sections.get('Règles de la refonte')}\n`;

md += `\n## Entrées (parsées depuis \`src/input.js\`)

« Avant » et « arrière » sont relatifs au regard du personnage.

| Action | Clavier J1 | Clavier J2 | Manette |
|---|---|---|---|
| Bouger / viser | ${kbLabel(KB1, 'left')} / ${kbLabel(KB1, 'right')}, ${kbLabel(KB1, 'up')} haut, ${kbLabel(KB1, 'down')} bas | ${kbLabel(KB2, 'left')} / ${kbLabel(KB2, 'right')}, ${kbLabel(KB2, 'up')} haut, ${kbLabel(KB2, 'down')} bas | Stick / croix |
| Saut / double saut | ${kbLabel(KB1, 'jump')} | ${kbLabel(KB2, 'jump')} | ${padLabel('jump')} |
| Attaque légère | ${kbLabel(KB1, 'attack')} | ${kbLabel(KB2, 'attack')} | ${padLabel('attack')} |
| Spécial | ${kbLabel(KB1, 'special')} | ${kbLabel(KB2, 'special')} | ${padLabel('special')} |
| Grab | ${kbLabel(KB1, 'grab')} | ${kbLabel(KB2, 'grab')} | ${padLabel('grab')} |
| Bouclier | ${kbLabel(KB1, 'shield')} | ${kbLabel(KB2, 'shield')} | ${padLabel('shield')} |
| Esquive | ${kbLabel(KB1, 'dodge')} | ${kbLabel(KB2, 'dodge')} | ${padLabel('dodge')} |
| Ultime | ${kbLabel(KB1, 'ult')} | ${kbLabel(KB2, 'ult')} | ${padLabel('ult')} |
| Pause | ${kbLabel(KB1, 'pause')} | ${kbLabel(KB2, 'pause')} | ${padLabel('pause')} |

Direction + légère ou spécial = attaque différente, sans archétype
commun imposé. Spécial neutre maintenu ≥ 0,35 s puis relâché = autre
attaque (fonction différente, pas la même en plus gros).
`;

md += `\n## Identités et grammaires visuelles\n\n| Élément | Identité | Grammaire (jamais couleur seule) |\n|---|---|---|\n`;
for (const { key, name } of ELEMENTS_META) {
  const kit = kits.get(key);
  md += `| **${name}** | ${esc(kit.identity)} | ${esc(kit.grammar)} |\n`;
}

for (const { key, name } of ELEMENTS_META) {
  const kit = kits.get(key);
  md += `\n## ${name} — ${kit.identity}\n\nGrammaire : ${kit.grammar}\n`;
  md += `\n| Input | Attaque | Comportement attendu | Distinction (grille) | Chiffres code actuels (provisoires) |\n|---|---|---|---|---|\n`;
  for (const { id, label } of INPUTS) {
    const atk = kit.attacks.get(id);
    md += `| ${label}<br>${commands(id)} | **${esc(atk.name)}** `
      + `| ${esc(atk.desc)} | ${esc(grid.get(id).get(name))} `
      + `| ${esc(codeCell(key, id, atk.name))} |\n`;
  }
}

md += `\n## Grille de distinctivité (source)\n\n${sections.get('Grille de distinctivité')}\n`;

md += `\n## Distinctivité au même input (contrôle par lot)

Pour chaque input, les six actions doivent se distinguer par la
fonction et la silhouette, en silhouette pure et en niveaux de gris,
sans la couleur. C'est ce tableau, avec la planche contact du lot
(anticipation / frappe / impact / récupération), qui sert de
contrôle avant intégration.
`;
for (const { id, label } of INPUTS) {
  md += `\n### ${label} — ${commands(id)}\n\n`;
  md += `| Élément | Attaque | Distinction | Comportement attendu | Grammaire |\n|---|---|---|---|---|\n`;
  for (const { key, name } of ELEMENTS_META) {
    const kit = kits.get(key);
    const atk = kit.attacks.get(id);
    md += `| **${name}** | **${esc(atk.name)}** | ${esc(grid.get(id).get(name))} `
      + `| ${esc(atk.desc)} | ${esc(kit.grammar)} |\n`;
  }
}

md += `\n## Dix conditions de validation\n\n${sections.get('Dix conditions de validation')}\n`;
md += `\n## Limite d'équilibrage\n\n${sections.get("Limite d'équilibrage")}\n`;

const total = aligned + pending + missing;
if (total !== 90) throw new Error(`cellules chiffres ${total}/90`);
md += `\n---\n\nÉtat de migration des chiffres à la génération : `
  + `${aligned}/90 noms alignés au code, ${pending}/90 hérités de `
  + `l'ancien kit (même input), ${missing}/90 non migrés`
  + (codeError ? ` (${codeError})` : '') + `.\n`;

writeFileSync(new URL('../docs/WIKI_ATTAQUES.md', import.meta.url), md);
console.log(`docs/WIKI_ATTAQUES.md régénéré : ${md.length} caractères, `
  + `attaques 84/84 + 6 grabs, chiffres ${aligned} alignés / `
  + `${pending} hérités / ${missing} non migrés`);
