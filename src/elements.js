// Éléments du jeu — données pures, aucun import.
// REFONTE IDENTITÉS 2026-12-27 (validation ChatGPT) : 84 attaques +
// 6 grabs renommés et re-profilés par identité — Feu boxeur rushdown
// (Jab/Cross/Crochet, contre), Eau lutteur redirigeur (paumes, fouet
// d'amarre, lasso capture en spécial neutre, bulle de flottaison en
// récupération, détournement), Terre colosse constructeur (garde
// armurée, rempart mur construit, extraction), Air acrobate whiff
// punish (pas fantôme traversant, feinte, décrochage), Foudre
// assassin à marques (verrouillage, exécution en chaîne, balise
// court-circuit), Glace trappeur de zone (surfaces, aiguille plantée,
// prison). Ordre des slots inchangé : neutre (jab x3), avant, haut,
// bas, aérien avant/arrière/haut/bas, spécial neutre, spécial neutre
// chargé, spécial avant, spécial haut, spécial bas, ultime, grab.
// Frame data : conservée sauf écarts notés par coup (startup jab 1
// uniforme 0,06 s préservé, seuils KO des légères avant quasi
// inchangés, plafonds d'ultime 32 % intacts). Nouvelles primitives
// moteur : voir « PRIMITIVES VAGUE 1 » point 15 dans src/game.js.
// Les clés anim existantes sont conservées au plus près (le rendu
// suit sa propre passe) : seuls les noms/comportements changent ici.
// Conventions (voir docs/CONTRACT.md) :
// - Vitesses en px/s, durées et cooldowns en secondes, dégâts en points de %.
// - jumpVel / doubleJumpVel / riseVel : magnitudes positives vers le haut
//   (le moteur applique le signe, y pointe vers le bas).
// - angle : degrés, 0 = horizontal vers l'avant, 90 = vertical haut,
//   négatif = vers le bas. Le moteur miroite selon la direction du combattant.
// - knockback : le moteur en tire V = (0,75*knockback
//   + min(0,016*knockback, 8,5) * pourcentage cible) * 1,10 / weightKg
//   cible (éjection globale +10 %, limites blast élargies en regard).
// - duration d'un spécial = phase active ; verrouillage total du combattant
//   = startup + duration + 0,25 s de recovery (moteur). Le cooldown est
//   PARTAGÉ entre les 4 spéciaux : utiliser un spécial bloque aussi le "up"
//   pendant ce cooldown. oncePerAirtime: true = une récupération par
//   temps d'air, réarmée à l'atterrissage.
// - lights : attaques légères PROPRES à chaque élément (branche D, identités
//   DeepSeek + ChatGPT convergentes). Mêmes entrées pour tous (jab combo 3
//   coups, avant/haut/bas, aériennes, grab), profils différents : portée
//   (box), startup, recovery (endlag), angle, effet secondaire.
//   Champs optionnels moteur : burn/slow/stun (statuts), push (impulsion
//   horizontale ajoutée à l'éjection, Eau), armor (seuil d'armure, Terre),
//   freezeGauge (points de jauge de gel, Glace ; 100 = gel 0,75 s),
//   Jab 1 : startup uniforme 0,06 s pour tous (ancre d'équité D4 : trade et
//   bouclier à frame d'actif identiques) ; la différenciation porte sur
//   jab 2/3, avant/haut/bas et aériennes.
//   hits/hitInterval/finalKnockback/finalAngle (multi-hit, Air : damage =
//   dégâts PAR coup, le dernier coup éjecte avec finalKnockback).
// - specials.neutral.charged : variante du spécial neutre quand le bouton
//   est maintenu >= 0,35 s puis relâché (branche G). Attaque distincte,
//   fonction propre à l'identité de l'élément, recharge plus longue ;
//   son startup court après la relâche (la charge est le télégraphe).
//   Tap ou relâche avant le seuil = spécial neutre de base, timing intact.
// - Kit Eau (vague 2, docs/MOVESET_WEZ.md) : pull/pullDecay (fouet),
//   objet voyageur vxByFacing (contre-courant), multi-hit éventail,
//   diveVel + splash onLandObject (marteau), projectile courbe + wet
//   (goutte), kind 'object' pullForce/fuse + chargeScaleObject
//   (trombe), dash carryPush + waveAmp (surf), kind 'grapple'
//   pullSelf + reelSpeed + fallbackImpulse (lasso), kind 'surface'
//   eau applyWet (marelle), ult pattern 'tsunami' direction choisie
//   au startup + finalEject (raz-de-marée).
// - Kit Feu (vague 2, docs/MOVESET_WEZ.md) : champs moteur dédiés lus
//   dans game.js — lights.airBack (talonnade), diveVel (plongeon),
//   bounceOnHit + onLandObject (météore), spawnObject (traînée de
//   braises), kind 'cone' + rooted (Souffle du dragon, portée/durée
//   selon la charge), dash + endExplosion (Bélier), recovery +
//   thrustTime/blastBelow (Réacteur inversé diagonal), kind 'object'
//   fuse + ownerAttack (Mèche), ult pattern 'phenix' (comète dirigée
//   bornée + explosion finale). Primitives génériques : voir le grand
//   commentaire « PRIMITIVES VAGUE 1 » dans src/game.js.
// - Kit Terre (vague 2, docs/MOVESET_WEZ.md) : armure (def.armor) sur
//   les coups clés, fissure voyageuse (spawnObject vxByFacing +
//   noHitstunContact), cratère boue (onLandSurface + onLandObject),
//   rocher-marche (onGroundObject platform + hp), fortification
//   (variante rooted + armor + chargeScaleObject), rouleau (dash
//   armuré, direction verrouillée), catapulte (recovery
//   diagonalImpulse + thrustTime + spawnObject plaque plateforme),
//   piège de faille (objet contact triggerW au sol, plafond 2),
//   ult pattern 'rupture' (plaques piliers + plateformes temporaires).
// - Kit Foudre (vague 2, docs/MOVESET_WEZ.md) : marque (jab final,
//   décharge directe rectiligne, ligne de balise), surcharge instantanée
//   vers marqué/balise, double impulsion, téléport correctible une
//   fois, balise-relais destructible (ligne personnage-balise à
//   recharge), ult réseau télégraphié. Startups les plus courts,
//   portée courte, micro-stun plafonné 0,4 s, fragile (poids 0,9).
// - Kit Air (vague 2, docs/MOVESET_WEZ.md) : multi-hits hauts,
//   poche de vide/bulle/cyclone objets pullForce + fuse (axisEject :
//   expulsion selon l'axe tenu à l'éclatement), lame détachée
//   voyageuse, dash dashCancel (annulable saut/attaque/esquive) +
//   carryPush, recovery diagonalImpulse + verticalIfNeutral + bulle
//   plateforme expireBurst, kind 'deflect', ult pattern 'ouragan'
//   (cyclone mobile orientable, lift/carry, projection finale).
// - Kit Glace (vague 2, docs/MOVESET_WEZ.md) : slow + jauge de gel
//   sur chaque coup (100 = gel 0,75 s, immunité 3,5 s), surfaces
//   gelées déclaratives (balayage/patin/plaque/glacier, types
//   glace-bref/glace-patin/glace/glace-ult à plafonds distincts),
//   projectile groundBounce + shardBurst (grêle), variante
//   chargeScaleProjectile + prison plafonnée 0,75 s (Prison
//   cristalline), dash dashSteer + dashCancel attackOnly +
//   trailSurface (patin), recovery diagonalImpulse + disque
//   plateforme (Rebond), ult pattern 'glacier' (vague au sol,
//   cristaux surgissants, surfaces, brisure finale, plafond 40 %).
// - ult : plafond moteur de 40 % de dégâts par activation et par cible
//   (l'éjection et les statuts restent appliqués au-delà).
// - Signatures de déplacement (branche différenciation structurelle) :
//   le moteur ne lit que les 6 champs physics ci-dessous ; accélération,
//   friction et chute max sont globales (MOVE/GRAVITY/MAX_FALL dans
//   game.js). La signature ressentie vient donc des plafonds (course
//   soutenue = runSpeed × 1,15, pic de dash = runSpeed × 1,32, plafond
//   air = airSpeed × 1,15), du rapport air/sol, de gravityScale (hauteur,
//   temps d'air, vitesse de chute) et de weightKg (seuil KO). Accélération
//   ressentie = pic de dash instantané, distance couverte en 0,5 s,
//   temps de retournement et distance d'arrêt, tous proportionnels aux
//   plafonds. Identités : Feu rushdown sol >> air, retombe vite ; Eau
//   contrôle lente au sol, dérive aérienne et flottaison ; Terre tank
//   lente, lourde, chute de roc, air médiocre ; Air mobilité, meilleur
//   plafond air et sauts, plus légère ; Foudre course la plus rapide,
//   air en retrait, cycle de saut sec, fragile ; Glace trapper lente et
//   lourde, air faible, retombe franchement. Ancres : full hop > 150 px
//   pour tous (plateformes latérales), saut + double saut > 300 px pour
//   tous (plateforme haute, Terre de justesse).

export const ELEMENT_ORDER = ['feu', 'eau', 'terre', 'air', 'foudre', 'glace'];

export const ELEMENTS = {
  feu: {
    key: 'feu',
    name: 'Feu',
    color: '#ff5a26',
    color2: '#ffb347',
    glow: 'rgba(255, 90, 38, 0.55)',
    description:
      'Boxeur rushdown : Jab – Cross – Crochet, crochets plongeants, propulsion par explosions, brûlure, contre-ignition ; éjections précoces, endlag punissable au whiff.',
    stats: { speed: 4, weight: 3, power: 5, jump: 3, range: 5 },
    // Déplacement : sol >> air (rapport 0,87), gravité franche = cycles
    // de saut courts, pression au sol ; poids moyen, référence des seuils.
    physics: {
      runSpeed: 375,
      airSpeed: 325,
      jumpVel: 845,
      doubleJumpVel: 760,
      gravityScale: 1.04,
      weightKg: 1.0,
    },
    // Kit Wez (docs/MOVESET_WEZ.md, vague 2) : agressivité/propulsion.
    // Chaque coup pousse le Feu vers l'adversaire (lunge, dash, rebond,
    // rétropropulsion) ou explose ; startup court, endlag long et
    // punissable, brûlure courte sur les fins de combo. Chiffres
    // volontairement proches de l'ancien kit (seuils KO forward inchangés,
    // mesurés dans tests/smoke.mjs) : la nouveauté est mécanique.
    lights: {
      // Jab – Cross – Crochet : la boxe du Feu. Jab sec, cross qui
      // avance plus loin, crochet final explosif (brûlure) qui
      // termine le combo ; chaque coup a son nom propre.
      jabs: [
        { name: 'Jab', damage: 3, knockback: 180, angle: 30, startup: 0.06, active: 0.07, recovery: 0.16, box: [8, -78, 54, 40], anim: 'jab', lunge: 230 },
        { name: 'Cross', damage: 3, knockback: 200, angle: 32, startup: 0.05, active: 0.07, recovery: 0.17, box: [8, -80, 58, 42], anim: 'jab2', lunge: 275 },
        { name: 'Crochet', damage: 7, knockback: 380, angle: 38, startup: 0.09, active: 0.09, recovery: 0.38, box: [8, -84, 56, 48], anim: 'jabFinal', lunge: 330, burn: { dps: 1.5, duration: 1.2 } },
      ],
      // Crochet plongeant : crochet descendant qui écrase vers le bas
      // (boîte basse et épaisse, angle 34 : éjection rasante, seuil KO
      // avant inchangé), lunge
      // franc, whiff punissable (recovery 0,38).
      forward: { name: 'Crochet plongeant', damage: 10, knockback: 390, angle: 34, startup: 0.12, active: 0.10, recovery: 0.38, box: [8, -76, 58, 52], anim: 'punch', lunge: 380, burn: { dps: 1, duration: 1.0 } },
      // Uppercut du phénix : uppercut vertical étroit et haut, lance
      // en l'air à 76° (anti-air de boxeur, pas un arc large).
      up: { name: 'Uppercut du phénix', damage: 9.5, knockback: 375, angle: 76, startup: 0.09, active: 0.11, recovery: 0.34, box: [-24, -152, 48, 66], anim: 'up', burn: { dps: 1, duration: 0.8 } },
      // Balayage à pivot : le Feu pivote sur place, le balayage couvre
      // les DEUX côtés au ras du sol (boîte symétrique -52..+52) +
      // mince traînée de feu devant qui prolonge la portée basse.
      // Dégâts réduits (7,5) en échange de la couverture arrière.
      down: {
        name: 'Balayage à pivot', damage: 7.5, knockback: 350, angle: 42, startup: 0.10, active: 0.10, recovery: 0.36,
        box: [-52, -34, 104, 34], anim: 'down', lunge: 120, burn: { dps: 1, duration: 0.8 },
        spawnObject: {
          type: 'trainee-braises', name: 'Balayage à pivot',
          offsetX: 94, offsetY: -13, w: 76, h: 26, duration: 0.12, armDelay: 0.03,
          noHitstunContact: true,
          triggers: ['contact'], damage: 4, knockback: 270, angle: 35,
          burn: { dps: 1.5, duration: 1.0 }, maxPerType: 1,
        },
      },
      // Genou comète : genou avant + courte accélération (lunge aérien).
      air: { name: 'Genou comète', damage: 7, knockback: 330, angle: 32, startup: 0.07, active: 0.11, recovery: 0.30, box: [8, -80, 56, 46], anim: 'knee', lunge: 330, burn: { dps: 1, duration: 0.8 } },
      // Talonnade rétropropulsée : talon arrière (box négative, facing
      // inchangé, éjection vers l'arrière) ; l'explosion au contact
      // propulse le Feu vers l'avant (recoilOnHit, rien au whiff).
      airBack: { name: 'Talon rétropropulsé', damage: 9, knockback: 385, angle: 36, startup: 0.09, active: 0.10, recovery: 0.34, box: [-64, -80, 56, 46], anim: 'heelBack', recoilOnHit: 390, burn: { dps: 1.5, duration: 1.0 } },
      // Double coude ascendant : deux coudes qui montent en séquence
      // (multi-hit 2 : le premier soulève, le second éjecte), boîte
      // plus étroite et haute que l'ancien croissant.
      airUp: {
        name: 'Double coude ascendant', damage: 4.5, knockback: 185, angle: 74,
        hits: 2, hitInterval: 0.09, finalKnockback: 365, finalAngle: 76,
        startup: 0.08, active: 0.22, recovery: 0.32, box: [-28, -156, 56, 68],
        anim: 'crescent', burn: { dps: 1, duration: 0.8 },
      },
      // Météore : plonge (diveVel), rebondit une fois sur un
      // adversaire touché (bounceOnHit, jamais sur bouclier), petite
      // explosion au sol à l'atterrissage (onLandObject, conservée après
      // le rebond par le moteur le temps de retomber).
      airDown: {
        name: 'Météore', damage: 10, knockback: 410, angle: -58,
        startup: 0.11, active: 0.14, recovery: 0.40, box: [-24, -40, 54, 52],
        anim: 'meteor', diveVel: 780, bounceOnHit: 640, burn: { dps: 1, duration: 1.0 },
        onLandObject: {
          type: 'explosion-sol', name: 'Météore',
          offsetX: 0, offsetY: -16, w: 90, h: 44, duration: 0.35,
          triggers: ['fuse'], fuse: 0.01, triggerW: 124, triggerH: 72,
          damage: 5, knockback: 315, angle: 48,
          burn: { dps: 1.5, duration: 1.0 }, maxPerType: 1,
        },
      },
      grab: { name: 'Saisie brûlante', damage: 6, knockback: 440, angle: 42, startup: 0.22, active: 0.10, recovery: 0.48, range: 54, burn: { dps: 1.5, duration: 1.0 } },
    },
    specials: {
      neutral: {
        // Boule ardente : projectile rapide, explose au contact (visuel
        // d'explosion + brûlure courte), pression à mi-distance.
        name: 'Boule ardente',
        kind: 'projectile',
        damage: 9,
        knockback: 285,
        angle: 28,
        cooldown: 0.8,
        startup: 0.12,
        duration: 0.1,
        speed: 740,
        radius: 15,
        life: 0.8,
        gravity: 0,
        explodeVisual: 52,
        burn: { dps: 2, duration: 1.2 },
        // Souffle du dragon : cône de flammes maintenu devant, portée et
        // durée croissantes avec la charge (voir moteur, kind 'cone'),
        // quasi immobile pendant (rooted). Tics faibles qui retiennent,
        // souffle final qui éjecte : rester dans le cône coûte, en sortir
        // (saut/DI) annule l'éjection finale.
        charged: {
          name: 'Souffle du dragon',
          desc: 'Cône de flammes maintenu devant soi : portée et durée croissent avec la charge, quasi immobile, éjection au souffle final.',
          kind: 'cone',
          anim: 'souffle',
          rooted: true,
          damage: 1.8,
          knockback: 95,
          angle: 22,
          tickInterval: 0.12,
          finalDamage: 6,
          finalKnockback: 435,
          finalAngle: 40,
          baseRange: 165,
          maxRange: 315,
          baseDuration: 0.45,
          maxDuration: 0.92,
          cooldown: 1.6,
          startup: 0.08,
          duration: 0.45,
          recovery: 0.42,
          burn: { dps: 2, duration: 1.4 },
        },
      },
      forward: {
        // Bélier pyrotechnique : propulsion horizontale très rapide
        // terminée par une explosion (endExplosion). Une seule touche par
        // activation : si la ruée a touché, l'explosion finale est
        // visuelle ; si elle a traversé/raté, l'explosion couvre l'arrivée.
        // Recul propre après l'explosion (recoil) : punissable au whiff.
        name: 'Bélier pyrotechnique',
        kind: 'dash',
        anim: 'belier',
        damage: 12,
        knockback: 430,
        angle: 32,
        cooldown: 1.5,
        startup: 0.10,
        duration: 0.34,
        recovery: 0.38,
        speed: 920,
        distance: 305,
        pierce: true,
        burn: { dps: 2, duration: 1.2 },
        endExplosion: {
          damage: 8, knockback: 465, angle: 42, radius: 90, height: 125,
          recoil: 210,
        },
      },
      up: {
        // Réacteur inversé : explosion vers le bas (hitbox sous le
        // personnage, brûle en dessous) + poussée soutenue haut ou
        // diagonale choisie à l'axe (thrustTime). Direction verrouillée
        // au départ, difficile à corriger ; une fois par temps d'air.
        name: 'Réacteur inversé',
        kind: 'recovery',
        anim: 'reacteur',
        damage: 9,
        knockback: 385,
        angle: 18,
        cooldown: 1.2,
        startup: 0.10,
        duration: 0.5,
        recovery: 0.30,
        riseVel: 860,
        driftSpeed: 530,
        thrustTime: 0.43,
        thrustTimeGround: 0.22,
        blastBelow: true,
        radius: 84,
        burn: { dps: 2, duration: 1.2 },
        oncePerAirtime: true,
      },
      down: {
        // Contre-ignition : posture de contre du boxeur (kind
        // 'counter', primitive 15a). Fenêtre 0,28 s après 0,08 s de
        // startup : un coup adverse proche (attaquant à <= 175 px,
        // mêlée ou projectile à bout portant) est annulé et riposté
        // par une explosion de 13 % qui projette et brûle, avec un
        // pas en avant (lunge). Grab, ultime et projectile lointain
        // battent le contre ; whiff = recovery 0,42 punissable.
        // Utilisable en l'air (contre aérien), recharge 1,6 s.
        name: 'Contre-ignition',
        kind: 'counter',
        anim: 'meche',
        damage: 13,
        knockback: 470,
        angle: 42,
        cooldown: 1.6,
        startup: 0.08,
        duration: 0.28,
        recovery: 0.42,
        burn: { dps: 2, duration: 1.5 },
        counter: { radius: 175, lunge: 420 },
      },
    },
    ult: {
      // Phénix : le Feu devient une comète dirigée vers l'adversaire
      // (trajet borné, visée figée au départ, pas de traversée libre),
      // touche en traversant puis explosion en éventail à l'arrivée.
      // Plafond moteur 40 % par activation respecté (14 + 16 + brûlure).
      // Renforcé playtest frère 2026-12-27 : 12/430 + 14/575 -> 14/470 + 16/640.
      name: 'Phénix',
      kind: 'zone',
      pattern: 'phenix',
      anim: 'phenix',
      damage: 14,
      knockback: 470,
      angle: 38,
      cooldown: 0,
      startup: 0.38,
      duration: 1.15,
      travel: 580,
      speed: 1020,
      radius: 56,
      explosionDamage: 16,
      explosionKnockback: 640,
      explosionAngle: 45,
      explosionRadius: 134,
      burn: { dps: 2, duration: 1.8 },
    },
  },
  eau: {
    key: 'eau',
    name: 'Eau',
    color: '#2196ff',
    color2: '#7fe7ff',
    glow: 'rgba(33, 150, 255, 0.55)',
    description:
      'Lutteur redirigeur : paumes qui dévient, fouet d\'amarre et lasso qui capturent, surf qui emporte, bulle de flottaison, détournement de courant. Dégâts moyens, angles de déplacement, mouillé partout.',
    stats: { speed: 2, weight: 3, power: 3, jump: 4, range: 4 },
    // Déplacement : inverse du Feu — course lente, plafond air supérieur
    // au sol (rapport 1,14), faible gravité = long temps d'air, contrôle
    // de l'espace par la dérive plutôt que par la course.
    physics: {
      runSpeed: 330,
      airSpeed: 375,
      jumpVel: 830,
      doubleJumpVel: 790,
      gravityScale: 0.92,
      weightKg: 1.02,
    },
    // Kit Wez (docs/MOVESET_WEZ.md, vague 2) : fluidité, déplacement de
    // l'adversaire, contrôle des trajectoires. Dégâts moyens (jamais les
    // plus gros du roster), meilleurs angles/push/pull, mouillé (wet)
    // sur presque tout. Le jab garde la structure moteur en 3 coups :
    // les 2 paumes du document + une 3e poussée fluide qui déplace et
    // mouille au lieu d'exploser (le combo déplace, il ne tue pas tôt).
    lights: {
      // Paumes de redirection : exactement deux paumes. La première
      // dévie de côté, la seconde repousse et mouille ; aucun
      // troisième coup caché dans la structure moteur.
      jabs: [
        { name: 'Paumes de redirection', damage: 2.5, knockback: 150, angle: 18, startup: 0.06, active: 0.08, recovery: 0.15, box: [8, -78, 62, 40], anim: 'paume', lunge: 200, push: 30 },
        { name: 'Paumes de redirection', damage: 4.5, knockback: 275, angle: 22, startup: 0.09, active: 0.10, recovery: 0.28, box: [8, -84, 66, 48], anim: 'paumeFinal', lunge: 260, push: 190, wet: { duration: 2 } },
      ],
      // Fouet d'amarre : ruban longue portée (boîte 108, la plus longue
      // des légères avant) qui AMARRE et ATTIRE à bas % (pull 420
      // décroissant : à 0 % le net est franchement vers l'Eau, à haut
      // % l'éjection redevient normale et tue). Dégâts réduits (6,5) :
      // c'est un outil de capture, pas un tueur. Whiff punissable.
      forward: { name: 'Fouet d\'amarre', damage: 6.5, knockback: 355, angle: 27, startup: 0.14, active: 0.12, recovery: 0.32, box: [8, -84, 108, 46], anim: 'fouet', pull: 420, pullDecay: 5, wet: { duration: 2.2 } },
      // Boucle ascendante : ruban en boucle au-dessus, soulève à 74°
      // (juggle/déplacement vertical, pas un tueur de plafond précoce).
      up: { name: 'Boucle ascendante', damage: 7.5, knockback: 330, angle: 74, startup: 0.11, active: 0.13, recovery: 0.27, box: [-34, -152, 68, 68], anim: 'boucle', push: 30, wet: { duration: 1.6 } },
      // Crochet de cheville : crochet bas qui accroche la cheville et
      // tire l'adversaire vers l'Eau (pull 380 décroissant, angle
      // rasant) : capture basse qui ramène dans la zone du lutteur
      // au lieu de repousser. Plus rapide que l'ancien contre-courant
      // voyageur (startup 0,11, recovery 0,28), portée plus courte.
      down: {
        name: 'Crochet de cheville', damage: 5, knockback: 240, angle: 18, startup: 0.11, active: 0.11, recovery: 0.28,
        box: [6, -30, 68, 30], anim: 'contrecourant', lunge: 170,
        pull: 380, pullDecay: 4, wet: { duration: 1.8 },
      },
      // Ruban de marée : grand ruban courbe devant, portée moyenne,
      // interception (boîte haute, angle bas, push) qui dévie la
      // trajectoire adverse au lieu de la trancher.
      air: { name: 'Ruban de marée', damage: 7.5, knockback: 340, angle: 24, startup: 0.09, active: 0.13, recovery: 0.28, box: [8, -88, 76, 58], anim: 'lame', lunge: 240, push: 155, wet: { duration: 1.8 } },
      // Reflux pivotant : décharge derrière qui repousse l'ennemi vers
      // l'arrière, recule l'Eau vers l'avant au contact (recoilOnHit)
      // ET la retourne face à lui (flipFacingOnHit) : le lutteur
      // pivote dans le dos de l'adversaire, rien au whiff.
      airBack: { name: 'Reflux pivotant', damage: 7, knockback: 350, angle: 30, startup: 0.09, active: 0.11, recovery: 0.30, box: [-70, -84, 62, 52], anim: 'reflux', push: 175, recoilOnHit: 300, flipFacingOnHit: true, wet: { duration: 1.8 } },
      // Éventail de jets : plusieurs jets vers le haut = multi-hit 3
      // en large éventail au-dessus, anti-approche aérienne.
      airUp: {
        name: 'Éventail de jets', damage: 2.4, knockback: 170, angle: 76,
        hits: 3, hitInterval: 0.07, finalKnockback: 330, finalAngle: 78,
        startup: 0.09, active: 0.26, recovery: 0.26, box: [-54, -160, 108, 74],
        anim: 'eventail', push: 20, wet: { duration: 1.4 },
      },
      // Marteau liquide : masse compacte qui plonge (diveVel), éclate
      // latéralement à l'atterrissage (splash des deux côtés, direction
      // depuis le centre de l'impact).
      airDown: {
        name: 'Marteau liquide', damage: 9, knockback: 400, angle: -52,
        startup: 0.12, active: 0.14, recovery: 0.38, box: [-26, -42, 58, 54],
        anim: 'marteau', diveVel: 720, push: 60, wet: { duration: 2 },
        onLandObject: {
          type: 'splash', name: 'Marteau liquide',
          offsetX: 0, offsetY: -20, w: 110, h: 40, duration: 0.35,
          triggers: ['fuse'], fuse: 0.01, triggerW: 176, triggerH: 66,
          damage: 4.5, knockback: 335, angle: 38,
          wet: { duration: 2 }, maxPerType: 1,
        },
      },
      // Saisie de courant : projection basse qui déplace loin (push).
      grab: { name: 'Saisie de courant', damage: 5, knockback: 410, angle: 28, startup: 0.22, active: 0.10, recovery: 0.46, range: 62, push: 175, wet: { duration: 2 } },
    },
    specials: {
      neutral: {
        // Lasso de courant (déplacé du spécial haut, refonte
        // 2026-12-27) : grappin liquide de CAPTURE. Adversaire dans
        // le trajet (cône de visée, portée 520) = attiré vers l'Eau
        // (foeMode 'pullFoe', pull 680 décroissant : capture franche
        // à bas %, éjection normale à haut %, mouillé 2,5 s) ;
        // bouclier/esquive = pas de capture. Bord de plateforme =
        // balancement pendulaire à treuil (reelSpeed), comme avant.
        // Plus d'impulsion de repli : la récupération est la Bulle
        // de flottaison (spécial haut), le lasso whiffé coûte sa
        // recharge partagée (1,1 s). Tap = lasso, maintien = Nœud.
        name: 'Lasso de courant',
        kind: 'grapple',
        anim: 'lasso',
        damage: 5,
        knockback: 210,
        angle: 20,
        cooldown: 1.1,
        startup: 0.09,
        duration: 0.4,
        recovery: 0.30,
        range: 520,
        maxTime: 1.7,
        foeMode: 'pullFoe',
        aimForward: true,
        foeHit: { damage: 5, knockback: 210, angle: 20,
          pull: 680, pullDecay: 4.5, wet: { duration: 2.5 } },
        pumpAccel: 1050,
        releaseBoost: 260,
        reelSpeed: 300,
        minLength: 110,
        // Nœud de marée : sphère de courant posée au relâchement de
        // la charge, aspire les proches (pullForce > friction au
        // sol), les noue au centre puis les expulse dans la
        // direction tenue à l'axe au déclenchement (axisEject :
        // gauche/droite = sens, haut = 68°, bas = 28°). Rayon,
        // aspiration et durée croissent avec la charge.
        // Destructible (hp) sans expulsion : briser ou bouclier.
        charged: {
          name: 'Nœud de marée',
          desc: 'Sphère de courant qui aspire et noue les proches puis les expulse dans la direction tenue à l\'axe ; rayon, aspiration et durée croissent avec la charge.',
          kind: 'object',
          anim: 'trombe',
          damage: 10,
          knockback: 440,
          angle: 48,
          cooldown: 1.8,
          startup: 0.10,
          duration: 0.35,
          recovery: 0.40,
          wet: { duration: 2.5 },
          chargeScaleObject: {
            radius: [64, 104], triggerRadius: [92, 142],
            pullForce: [2100, 3200], fuse: [0.55, 1.05],
            damage: [8, 13], knockback: [400, 480],
          },
          object: {
            type: 'noeud-maree', name: 'Nœud de marée',
            offsetX: 92, offsetY: -62, radius: 86,
            duration: 1.2, fuse: 0.85, triggers: ['fuse'],
            triggerRadius: 118, pullForce: 2600, axisEject: true,
            damage: 10, knockback: 440, angle: 48,
            wet: { duration: 2.5 }, hp: 14, explodeOnDestroy: false,
            maxPerType: 1,
          },
        },
      },
      forward: {
        // Surf : glisse horizontale sur vague, trajectoire ondulante en
        // l'air (waveAmp), adversaire emporté brièvement (push initial
        // + carryPush soutenu pendant le hitstun). Traverse (pierce).
        name: 'Surf',
        kind: 'dash',
        anim: 'surf',
        damage: 8.5,
        knockback: 320,
        angle: 16,
        push: 285,
        wet: { duration: 2 },
        cooldown: 1.5,
        startup: 0.12,
        duration: 0.46,
        recovery: 0.36,
        speed: 790,
        distance: 350,
        pierce: true,
        carryPush: 950,
        waveAmp: 250,
        waveFreq: 19,
      },
      up: {
        // Bulle de flottaison : récupération du lutteur. Poussée
        // diagonale soutenue dans la bulle (riseVel 810 tenu
        // thrustTime 0,36 s, direction à l'axe sinon facing) puis
        // FLOTTAISON : gravité réduite (×0,14) et chute plafonnée à
        // 80 px/s pendant 1,6 s, durée d'attaque 1,35 s qui couvre
        // la flottaison (mesurée viable depuis x=±1170, y=400 sans
        // double saut, comme l'ancien lasso), dérive horizontale
        // libre (plafond air Eau) pour
        // se replacer au-dessus de la scène ; une bulle plateforme
        // éphémère (1 s, destructible, éclate à l'expiration) reste
        // au point de départ. Aucun dégât, une fois par temps d'air.
        // Plus lente et plus lisible que la Sphère d'Air (rebond) :
        // l'Eau flotte, elle ne rebondit pas.
        name: 'Bulle de flottaison',
        kind: 'recovery',
        anim: 'goutte',
        damage: 0,
        knockback: 0,
        angle: 90,
        cooldown: 1.3,
        startup: 0.10,
        duration: 1.35,
        recovery: 0.30,
        riseVel: 810,
        driftSpeed: 490,
        thrustTime: 0.36,
        diagonalImpulse: true,
        floatGravityMul: 0.14,
        floatTime: 1.6,
        floatFallCap: 80,
        radius: 0,
        oncePerAirtime: true,
        spawnObject: {
          type: 'bulle-flottaison', name: 'Bulle de flottaison',
          offsetX: 0, w: 104, h: 30, duration: 1.0, platform: true,
          dirByFacing: true, expireBurst: true,
          hp: 8, explodeOnDestroy: false, maxPerType: 1,
        },
      },
      down: {
        // Détournement de courant : fenêtre de redirection au sol
        // (0,30 s après 0,10 s de startup) qui renvoie les
        // projectiles adverses vers l'attaquant (deflect reflect,
        // jamais un ultime) et repousse un attaquant au contact en
        // le déplaçant (push + mouillé) ; pose en même temps une
        // flaque de courant (surface eau 320 px, 4,5 s : adversaire
        // sans friction et mouillé, propriétaire accéléré).
        // Timing précis : recovery 0,36, whiff punissable. Au sol.
        name: 'Détournement de courant',
        kind: 'deflect',
        anim: 'marelle',
        damage: 4,
        knockback: 300,
        angle: 24,
        push: 160,
        wet: { duration: 2 },
        cooldown: 1.8,
        startup: 0.10,
        duration: 0.30,
        recovery: 0.36,
        groundOnly: true,
        deflect: {
          window: 0.30, mode: 'reflect', speedMul: 1.05, radius: 58,
          pushDamage: 4, pushKnockback: 300, pushAngle: 24,
          push: 160, wet: { duration: 2 },
        },
        spawnSurface: {
          type: 'eau', offsetX: 30, w: 320, duration: 4.5,
          applyWet: true, applyWetTo: 'foe', maxPerType: 1,
          ownerEffect: { frictionMul: 1.7, accelMul: 1.9, capMul: 1.24 },
          foeEffect: { frictionMul: 0.26, accelMul: 0.58, capMul: 0.96 },
        },
      },
    },
    ult: {
      // Raz-de-marée : énorme vague traversant l'arène dans la direction
      // choisie pendant le startup (axe horizontal, sinon facing),
      // adversaire emporté horizontalement (carry) puis projeté en fin
      // de vague (finalEject). 13 + 15 = 28 %, sous le plafond de 40 %.
      // Renforcé playtest frère : 11/335 + 13/450 -> 13/365 + 15/520.
      name: 'Raz-de-marée',
      kind: 'wave',
      pattern: 'tsunami',
      anim: 'razdemaree',
      damage: 13,
      knockback: 365,
      angle: 18,
      push: 75,
      wet: { duration: 3 },
      cooldown: 0,
      startup: 0.45,
      duration: 1.9,
      speed: 480,
      width: 170,
      height: 300,
      life: 1.9,
      carry: true,
      pushForce: 265,
      finalEject: true,
      finalAfter: 0.45,
      finalRadius: 330,
      finalDamage: 15,
      finalKnockback: 520,
      finalAngle: 50,
    },
  },
  terre: {
    key: 'terre',
    name: 'Terre',
    color: '#b07a45',
    color2: '#d9b380',
    glow: 'rgba(176, 122, 69, 0.55)',
    description:
      'Colosse constructeur : armure sur les coups clés, garde de schiste, rempart jaillissant, extraction de blocs, catapulte. Lent, startup longs, gros dégâts, difficile à interrompre ; il bâtit le terrain.',
    stats: { speed: 1, weight: 5, power: 4, jump: 2, range: 2 },
    // Déplacement : plafonds les plus bas, pire rapport air/sol (0,86),
    // gravité la plus forte = retombe immédiatement, difficile à juggle ;
    // saut + double saut franchissent de justesse la plateforme haute.
    physics: {
      runSpeed: 295,
      airSpeed: 255,
      jumpVel: 835,
      doubleJumpVel: 785,
      gravityScale: 1.16,
      weightKg: 1.22,
    },
    // Kit Wez (docs/MOVESET_WEZ.md, vague 2) : résistance/terrain.
    // Armure (seuil de dégâts encaissés sans interruption ni éjection,
    // règle D1 ; le grab l'ignore toujours) sur avant/bas/haut, saisie,
    // coude arrière, rouleau, catapulte et fortification : la Terre
    // traverse les petits coups, les gros coups (> seuil) et le grab
    // restent le contre-jeu. Chiffres proches de l'ancien kit pour les
    // seuils KO mesurés (forward 12 % quasi inchangé) : la nouveauté est
    // mécanique (faille voyageuse, cratère boue, marche, piège, plaques).
    lights: {
      // Coup de masse : une seule frappe lourde d'avant-bras, sans
      // enchaînement. Startup et recovery longs, armure 6 : le
      // rythme du colosse remplace le combo de boxe.
      jabs: [
        { name: 'Coup de masse', damage: 11, knockback: 430, angle: 44, startup: 0.14, active: 0.11, recovery: 0.42, box: [8, -86, 60, 50], anim: 'granitfinal', lunge: 230, armor: 6 },
      ],
      // Épaule de carrière : charge courte, plaque de pierre devant le
      // corps (boîte haute et épaisse), forte poussée (angle 40),
      // armure 7 relevée : seuls un coup > 7 % ou un grab l'arrêtent.
      // Startup le plus long des légères avant.
      forward: { name: 'Épaule de carrière', damage: 12, knockback: 395, angle: 40, startup: 0.19, active: 0.12, recovery: 0.40, box: [8, -88, 60, 62], anim: 'schiste', lunge: 330, armor: 7 },
      // Extraction oblique : la Terre arrache un bloc en diagonale
      // avant-haut (coup unique 9 %, angle 68°, armure 5 ; éjection
      // calibrée pour rester dans la fourchette des seuils KO haut) et le bloc
      // extrait RESTE comme petite marche temporaire devant elle
      // (plateforme 96 px, 3 s, PV 12, plafond 1) : le constructeur
      // se bâtit un appui en frappant. Startup/recovery longs.
      up: {
        name: 'Extraction oblique', damage: 9, knockback: 335, angle: 68,
        startup: 0.16, active: 0.12, recovery: 0.40, box: [0, -150, 84, 70],
        anim: 'eclats', armor: 5,
        spawnObject: {
          type: 'bloc-extrait', name: 'Extraction oblique',
          offsetX: 92, offsetY: -17, w: 96, h: 34, duration: 3,
          platform: true, dirByFacing: true,
          hp: 12, explodeOnDestroy: false, maxPerType: 1,
        },
      },
      // Talon sismique : talon au sol puis fissure qui progresse
      // devant au ras du sol (objet voyageur, ~245 px de course) ;
      // interruption brève = hitstun de la fissure, aucun stun ajouté.
      // noHitstunContact : pas de double touche sur la cible déjà
      // lancée par la frappe initiale, la fissure couvre au-delà.
      down: {
        name: 'Talon sismique', damage: 5, knockback: 270, angle: 56,
        startup: 0.16, active: 0.11, recovery: 0.38,
        box: [6, -36, 62, 36], anim: 'faille', lunge: 110, armor: 6,
        spawnObject: {
          type: 'faille-sismique', name: 'Talon sismique',
          offsetX: 78, offsetY: -15, w: 72, h: 30, duration: 0.52,
          vxByFacing: 470, dirByFacing: true, armDelay: 0.04,
          noHitstunContact: true,
          triggers: ['contact'], damage: 8, knockback: 375, angle: 58,
          maxPerType: 1,
        },
      },
      // Marteau de roc : masse de roche vers l'avant, forte poussée
      // (angle 32), lent (startup/endlag les plus longs en l'air).
      air: { name: 'Marteau de roc', damage: 9.5, knockback: 400, angle: 32, startup: 0.16, active: 0.12, recovery: 0.38, box: [8, -86, 64, 54], anim: 'marteauroc', lunge: 170 },
      // Coude de rempart : rotation, coude-mur qui couvre l'arrière
      // (boîte négative épaisse, éjection vers l'arrière), armure 6 :
      // on ne traverse pas le colosse par derrière avec un petit coup.
      airBack: { name: 'Coude de rempart', damage: 9.5, knockback: 390, angle: 38, startup: 0.14, active: 0.11, recovery: 0.36, box: [-68, -86, 60, 54], anim: 'coude', armor: 6 },
      // Dalle ascendante : une dalle de pierre soulevée au-dessus de
      // la tête (coup unique 8 %, boîte la plus large des hauts
      // aériens, éjection quasi verticale 84°), armure légère 4.
      // Pas de multi-hit : le colosse frappe une fois, fort.
      airUp: {
        name: 'Dalle ascendante', damage: 8, knockback: 385, angle: 84,
        startup: 0.14, active: 0.12, recovery: 0.36, box: [-52, -164, 104, 64],
        anim: 'gravats', armor: 4,
      },
      // Chute d'enclume : plonge lourdement (diveVel 920, le plus
      // rapide des plongeons), dégâts
      // d'impact à l'atterrissage et cratère = surface boue qui
      // ralentit les déplacements au sol de l'adversaire (plafond
      // ×0,55, accélération ×0,5, friction ×2 ; propriétaire peu gêné).
      airDown: {
        name: 'Chute d\'enclume', damage: 10, knockback: 425, angle: -58,
        startup: 0.16, active: 0.14, recovery: 0.46, box: [-28, -44, 60, 56],
        anim: 'meteorite', diveVel: 920,
        onLandObject: {
          type: 'impact-meteorite', name: 'Chute d\'enclume',
          offsetX: 0, offsetY: -18, w: 116, h: 36, duration: 0.35,
          triggers: ['fuse'], fuse: 0.01, triggerW: 154, triggerH: 72,
          damage: 4.5, knockback: 355, angle: 55, maxPerType: 1,
        },
        onLandSurface: {
          type: 'boue', offsetX: 0, w: 270, duration: 4.5, maxPerType: 1,
          ownerEffect: { frictionMul: 1.1, accelMul: 0.9, capMul: 0.92 },
          foeEffect: { frictionMul: 2.0, accelMul: 0.5, capMul: 0.55 },
        },
      },
      // Saisie de roc (hors des 14, structure moteur) : armurée,
      // projection lourde, recovery la plus longue du roster.
      grab: { name: 'Saisie de roc', damage: 8, knockback: 460, angle: 48, startup: 0.22, active: 0.10, recovery: 0.55, range: 64, armor: 6 },
    },
    specials: {
      neutral: {
        // Garde de schiste : posture de garde du colosse (kind
        // 'counter' mode 'armor', primitive 15a). Fenêtre 0,45 s
        // après 0,12 s de startup, enraciné, armure 12 : un coup
        // <= 12 % est encaissé sans recul ni interruption (dégâts
        // pris, règle D1) puis la garde se referme en onde de
        // riposte (11 %, rayon 160 px). Un coup > 12 % ou un grab
        // casse la posture sans riposte ; whiff = recovery 0,40.
        // Tap = garde, maintien >= 0,35 s = Poing de faille.
        name: 'Garde de schiste',
        kind: 'counter',
        anim: 'rocher',
        rooted: true,
        armor: 12,
        damage: 11,
        knockback: 470,
        angle: 52,
        cooldown: 1.7,
        startup: 0.12,
        duration: 0.45,
        recovery: 0.40,
        counter: { mode: 'armor', radius: 160 },
        // Poing de faille : poing planté dans le sol au relâchement
        // de la charge, onde de choc qui fissure autour (rayon,
        // dégâts et éjection selon la charge, chargeScaleObject).
        // Enraciné, armure 10 dès la variante prête : les coups
        // <= 10 % ne cassent pas la charge, un coup > 10 % ou un
        // grab la casse.
        charged: {
          name: 'Poing de faille',
          desc: 'Poing planté dans le sol : onde de choc fissurante au relâchement, rayon et dégâts selon la charge ; armure 10 pendant la charge.',
          kind: 'object',
          anim: 'fortification',
          rooted: true,
          armor: 10,
          damage: 11,
          knockback: 470,
          angle: 52,
          cooldown: 1.9,
          startup: 0.12,
          duration: 0.38,
          recovery: 0.46,
          chargeScaleObject: {
            triggerW: [190, 310], triggerH: [100, 130],
            damage: [8.5, 14], knockback: [425, 545],
          },
          object: {
            type: 'onde-faille', name: 'Poing de faille',
            offsetX: 0, offsetY: -34, w: 90, h: 68,
            duration: 0.5, fuse: 0.02, triggers: ['fuse'],
            triggerW: 240, triggerH: 112,
            damage: 11, knockback: 470, angle: 52,
            maxPerType: 1,
          },
        },
      },
      forward: {
        // Rouleau de granit : boule roulante rapide, armure 8
        // (difficile à repousser : seuls un coup > 8 % ou un grab
        // l'arrêtent), direction verrouillée pendant tout le rouleau
        // (dash moteur : vitesse imposée dans le facing, l'axe ne
        // retourne ni ne freine la boule). Traverse (pierce), une
        // seule touche, recovery longue au whiff.
        name: 'Rouleau de granit',
        kind: 'dash',
        anim: 'rouleau',
        damage: 13,
        knockback: 460,
        angle: 34,
        cooldown: 1.6,
        startup: 0.17,
        duration: 0.42,
        recovery: 0.42,
        speed: 830,
        distance: 340,
        pierce: true,
        armor: 8,
      },
      up: {
        // Catapulte tectonique : plaque triangulaire sous les pieds
        // (plateforme temporaire destructible, reste 1,6 s),
        // propulsion diagonale choisie à l'axe (sinon facing),
        // direction verrouillée, impulsion soutenue courte le temps
        // que la plaque se déploie (thrustTime, voir moteur).
        // Récupération géométrique : startup long, aucun correctif
        // en route, une fois par temps d'air ; mesurée depuis
        // x=±900, y=400 dans tests/smoke.mjs.
        name: 'Catapulte tectonique',
        kind: 'recovery',
        anim: 'catapulte',
        damage: 7,
        knockback: 360,
        angle: 62,
        cooldown: 1.35,
        startup: 0.18,
        duration: 0.40,
        recovery: 0.40,
        riseVel: 900,
        driftSpeed: 560,
        thrustTime: 0.34,
        diagonalImpulse: true,
        radius: 62,
        armor: 5,
        oncePerAirtime: true,
        spawnObject: {
          type: 'plaque-catapulte', name: 'Catapulte tectonique',
          offsetX: 0, w: 118, h: 20, duration: 1.6, platform: true, dirByFacing: true,
          hp: 14, explodeOnDestroy: false, maxPerType: 1,
        },
      },
      down: {
        // Rempart jaillissant : un mur de pierre surgit devant la
        // Terre (objet platform + solidWall, primitive 15d) : solide
        // par le dessus (on peut monter dessus) ET latéralement (on
        // ne le traverse pas en courant), destructible (PV 22),
        // 4,5 s, plafond 1. L'adversaire pris dans le surgissement
        // ou qui touche le mur est projeté en hauteur une fois
        // (8 %, angle 65°) ; ensuite le mur reste un obstacle pur.
        // Le propriétaire le traverse par le dessus ou le contourne
        // par les plateformes. Au sol uniquement, recharge 2,6 s.
        name: 'Rempart jaillissant',
        kind: 'object',
        anim: 'piegefaille',
        damage: 8,
        knockback: 380,
        angle: 65,
        cooldown: 2.6,
        startup: 0.22,
        duration: 0.3,
        recovery: 0.40,
        groundOnly: true,
        object: {
          type: 'rempart', name: 'Rempart jaillissant',
          offsetX: 92, offsetY: -75, w: 54, h: 150,
          duration: 4.5, armDelay: 0.03, triggers: ['contact'],
          triggerW: 96, triggerH: 196,
          persistAfterTrigger: true, retriggerCooldown: 99,
          platform: true, solidWall: true, dirByFacing: true,
          damage: 8, knockback: 380, angle: 65,
          hp: 22, explodeOnDestroy: false, maxPerType: 1,
        },
      },
    },
    ult: {
      // Rupture tectonique : sol fracturé, 5 plaques soulevées en
      // séquence autour du lanceur (piliers qui projettent en
      // hauteur à 84°) qui restent brièvement des plateformes
      // temporaires avant de retomber (expiration). Équilibrage
      // 2026-12-26 : une seule plaque touche en pratique (mesuré à
      // toutes les distances), 8 % était très en dessous des autres
      // ultimes (22-29,8 % cible immobile) ; 18 % = bas de la
      // fourchette cible 18-32 %, contreparties : startup le plus
      // long (0,5 s), fuite au sol = 0 %, zone centrée sur le
      // lanceur. Deux plaques (esquive dans la suivante) = plafond
      // moteur 40 % par activation. Renforcé playtest frère
      // 2026-12-27 : 18 %/545 -> 24 %/650 (une plaque touche).
      name: 'Rupture tectonique',
      kind: 'zone',
      pattern: 'rupture',
      anim: 'rupture',
      damage: 24,
      knockback: 650,
      angle: 84,
      cooldown: 0,
      startup: 0.5,
      duration: 1.7,
      count: 5,
      spacing: 140,
      plaqueW: 124,
      plaqueH: 150,
      plaqueLife: 0.55,
      riseTime: 0.14,
      interval: 0.17,
    },
  },
  air: {
    key: 'air',
    name: 'Air',
    color: '#c8ffe8',
    color2: '#6fe3b5',
    glow: 'rgba(111, 227, 181, 0.5)',
    description:
      'Acrobate whiff punish : pas chassés, pas fantôme traversant, feintes et décrochages qui font whiffer, puis punition en juggle. Dégâts faibles-moyens, angles hauts, kill tardif ; plus léger, éjecté le plus tôt.',
    stats: { speed: 4, weight: 2, power: 2, jump: 5, range: 5 },
    // Déplacement : air > sol (rapport 1,12) et plafond air le plus haut,
    // gravité la plus faible, plus léger : il vit en l'air, au prix du
    // seuil KO le plus bas. La mobilité forte est payée par les dégâts
    // les plus faibles des kits vague 2 et l'éjection la plus tardive.
    physics: {
      runSpeed: 405,
      airSpeed: 455,
      jumpVel: 860,
      doubleJumpVel: 820,
      gravityScale: 0.86,
      weightKg: 0.88,
    },
    // Kit Wez (docs/MOVESET_WEZ.md, vague 2) : mobilité/vecteurs.
    // Aucun coup ne gagne l'échange frontal : multi-hits qui soulèvent
    // (angles 46-84°), push/pull qui repositionnent, décalage propre
    // (lunge/recoil), aspiration puis expulsion dirigée, dash annulable,
    // rebond diagonal, déviation à fenêtre courte. Totaux de dégâts
    // sous Feu/Eau/Terre à entrée égale ; le forward garde un seuil KO
    // tardif mesuré (tests/smoke.mjs, fourchette ±15/20 % de la moyenne).
    lights: {
      // Pas chassés : exactement deux coups de pied alternés avec
      // changement d'appui. Le second repousse ; aucun troisième
      // coup, le déplacement reste la valeur du neutre.
      jabs: [
        { name: 'Pas chassés', damage: 2.2, knockback: 155, angle: 38, startup: 0.06, active: 0.08, recovery: 0.11, box: [8, -78, 62, 40], anim: 'paumepression', lunge: 270, push: 60 },
        { name: 'Pas chassés', damage: 4.2, knockback: 315, angle: 46, startup: 0.08, active: 0.09, recovery: 0.22, box: [8, -82, 64, 46], anim: 'paumepressionfinal', lunge: 340, push: 180 },
      ],
      // Fouetté glissé : coup de pied fouetté en glissant au sol,
      // lunge le plus long des légères avant (430) pour punir un
      // whiff à mi-distance ; coup unique 7 %, boîte basse et
      // longue, recovery courte (0,24) pour repartir aussitôt.
      forward: {
        name: 'Fouetté glissé', damage: 7.2, knockback: 342, angle: 48,
        startup: 0.09, active: 0.11, recovery: 0.24, box: [8, -70, 88, 36],
        anim: 'rafaleconcentree', lunge: 430, push: 60,
      },
      // Flip-kick : salto arrière, talon qui monte à 78° (départ de
      // juggle) et rebondit sur l'adversaire touché (bounceOnHit
      // 420 : l'acrobate repart en l'air, jamais sur bouclier).
      up: {
        name: 'Flip-kick', damage: 7.5, knockback: 345, angle: 78,
        startup: 0.08, active: 0.11, recovery: 0.24, box: [-30, -158, 60, 72],
        anim: 'spiraleascendante', push: 25, bounceOnHit: 420,
      },
      // Feinte rasante : glissade basse et rapide sous les coups
      // hauts adverses (boîte au ras du sol, lunge 400), touche
      // faible (3,5 %) qui déstabilise (push) et recovery très
      // courte (0,18) : feinte d'approche ou de fuite, punition
      // par le combo qui suit, pas par le coup lui-même.
      down: {
        name: 'Feinte rasante', damage: 3.5, knockback: 230, angle: 34,
        startup: 0.08, active: 0.10, recovery: 0.18,
        box: [6, -30, 74, 30], anim: 'talondepressurise', lunge: 400, push: 120,
      },
      // Vol plané : l'Air plane en avant, aile de pression devant
      // (boîte large, push) et chute quasi annulée pendant le coup
      // (flottaison : gravité ×0,18, chute plafonnée 90 px/s,
      // primitive 15c) : traversée aérienne horizontale qui
      // intercepte ou rejoint le bord sans consommer de saut.
      // Flottaison = ressource de mouvement aérien, une fois par
      // phase (étape 2/4, voir AIR dans game.js) : répétition =
      // même coup sous gravité normale, pas de traversée en chaîne.
      air: {
        name: 'Vol plané', damage: 5.5, knockback: 320, angle: 40,
        startup: 0.07, active: 0.16, recovery: 0.25, box: [8, -84, 78, 46],
        anim: 'lamedevent', lunge: 320, push: 140,
        floatGravityMul: 0.18, floatTime: 0.48, floatFallCap: 90,
      },
      // Ciseaux arrière : ciseaux de jambes derrière (multi-hit 2,
      // éjection arrière, facing gardé) + décalage propre vers
      // l'avant au contact (recoilOnHit) : anti-poursuite acrobatique.
      airBack: {
        name: 'Ciseaux arrière', damage: 3, knockback: 180, angle: 42,
        hits: 2, hitInterval: 0.08, finalKnockback: 350, finalAngle: 44,
        startup: 0.08, active: 0.20, recovery: 0.27, box: [-76, -88, 68, 56],
        anim: 'ventcontraire', lunge: 170, push: 120, recoilOnHit: 320,
      },
      // Rotor de chevilles : circulaire au-dessus, 4 petites frappes
      // qui maintiennent la cible en l'air, éjection finale faible.
      airUp: {
        name: 'Rotor de chevilles', damage: 1.6, knockback: 125, angle: 82,
        hits: 4, hitInterval: 0.06, finalKnockback: 330, finalAngle: 84,
        startup: 0.07, active: 0.34, recovery: 0.22, box: [-40, -160, 80, 84],
        anim: 'rotoraerien', push: 15,
      },
      // Poche de vide : descente rapide (diveVel) qui laisse à
      // l'impact une poche de vide aspirante (objet pullForce,
      // destructible PV 5) : elle ramène l'adversaire proche vers
      // son centre puis éclate en l'expulsant vers le haut, dans
      // la zone de juggle. Aucune immobilisation longue.
      airDown: {
        name: 'Poche de vide', damage: 6.5, knockback: 370, angle: -52,
        startup: 0.10, active: 0.14, recovery: 0.34, box: [-24, -40, 56, 52],
        anim: 'plongeonvide', diveVel: 780, push: 40,
        onLandObject: {
          type: 'poche-vide', name: 'Poche de vide',
          offsetX: 0, offsetY: -36, radius: 40, duration: 0.7,
          fuse: 0.38, triggers: ['fuse'], triggerRadius: 98,
          pullForce: 2400, damage: 4, knockback: 335, angle: 56,
          hp: 5, explodeOnDestroy: false, maxPerType: 1,
        },
      },
      // Saisie de brise (hors des 14, structure moteur) : projection
      // haute qui relance le juggle plutôt qu'elle ne tue au bord.
      grab: { name: 'Saisie de brise', damage: 4.5, knockback: 400, angle: 62, startup: 0.22, active: 0.10, recovery: 0.44, range: 58, push: 80 },
    },
    specials: {
      neutral: {
        // Pas fantôme : traversée invulnérable courte (dash sans
        // hitbox, primitive 15e) : l'Air disparaît dans un pas
        // chassé de 190 px (invuln 0,18 s), traverse l'adversaire
        // sans le toucher, et peut annuler tôt en saut/attaque/
        // esquive (dashCancel) avec le momentum : l'outil de whiff
        // punish — faire whiffer le coup adverse, punir dans le dos.
        // Sans annulation, recovery 0,26 punissable. Tap = pas,
        // maintien >= 0,35 s = Vortex de rappel.
        name: 'Pas fantôme',
        kind: 'dash',
        anim: 'bullepression',
        damage: 0,
        knockback: 0,
        angle: 0,
        cooldown: 1.1,
        startup: 0.05,
        duration: 0.21,
        recovery: 0.26,
        speed: 905,
        distance: 190,
        pierce: true,
        noHit: true,
        invuln: 0.18,
        dashCancel: { after: 0.05, until: 0.21 },
        // Vortex de rappel : tourbillon stationnaire posé au
        // relâchement, rappelle l'adversaire au centre (pullForce
        // fort, rayon et durée selon la charge) puis l'expulse dans
        // la direction choisie à l'axe au moment de l'éclatement
        // (axisEject). Destructible sans expulsion.
        charged: {
          name: 'Vortex de rappel',
          desc: 'Tourbillon stationnaire qui rappelle l\'adversaire au centre puis l\'expulse dans la direction tenue à l\'axe ; rayon, aspiration et durée croissent avec la charge.',
          kind: 'object',
          anim: 'cycloneaspirant',
          damage: 10,
          knockback: 455,
          angle: 48,
          cooldown: 1.8,
          startup: 0.10,
          duration: 0.38,
          recovery: 0.42,
          chargeScaleObject: {
            radius: [58, 92], triggerRadius: [88, 138],
            pullForce: [2400, 3500], fuse: [0.55, 1.05],
            damage: [8, 12], knockback: [410, 505],
          },
          object: {
            type: 'vortex-rappel', name: 'Vortex de rappel',
            offsetX: 98, offsetY: -76, radius: 76,
            duration: 1.25, fuse: 0.85, triggers: ['fuse'],
            triggerRadius: 116, pullForce: 2950, axisEject: true,
            damage: 10, knockback: 455, angle: 48,
            hp: 14, explodeOnDestroy: false, maxPerType: 1,
          },
        },
      },
      forward: {
        // Courant porteur : glissade horizontale rapide qui emporte
        // légèrement l'adversaire touché (carryPush soutenu), mais
        // surtout annulable tôt (dashCancel, voir moteur) : saut,
        // attaque ou esquive pressés pendant la fenêtre coupent le
        // courant et partent aussitôt avec le momentum — changement
        // de trajectoire au lieu de l'engagement frontal. Sans
        // annulation, recovery ordinaire punissable au whiff.
        name: 'Courant porteur',
        kind: 'dash',
        anim: 'courantporteur',
        damage: 7,
        knockback: 320,
        angle: 38,
        push: 180,
        cooldown: 1.35,
        startup: 0.09,
        duration: 0.42,
        recovery: 0.34,
        speed: 860,
        distance: 365,
        pierce: true,
        carryPush: 520,
        dashCancel: { after: 0.06, until: 0.42 },
      },
      up: {
        // Sphère rebondissante : bulle sous les pieds (plateforme
        // éphémère qui éclate ensuite, expireBurst), rebond diagonale
        // choisie à l'axe horizontal — axe neutre = rebond vertical
        // plus haut (verticalIfNeutral, contrairement à la catapulte
        // Terre toujours diagonale). Aucun dégât : récupération pure,
        // une fois par temps d'air, mesurée depuis x=±900, y=400.
        name: 'Sphère rebondissante',
        kind: 'recovery',
        anim: 'sphererebondissante',
        damage: 0,
        knockback: 0,
        angle: 90,
        cooldown: 1.25,
        startup: 0.08,
        duration: 0.42,
        recovery: 0.30,
        riseVel: 885,
        driftSpeed: 565,
        thrustTime: 0.30,
        diagonalImpulse: true,
        verticalIfNeutral: true,
        radius: 0,
        oncePerAirtime: true,
        spawnObject: {
          type: 'bulle-rebond', name: 'Sphère rebondissante',
          offsetX: 0, w: 108, h: 30, duration: 0.55, platform: true,
          dirByFacing: true, expireBurst: true,
          hp: 6, explodeOnDestroy: false, maxPerType: 1,
        },
      },
      down: {
        // Décrochage sous le vent : l'Air décroche d'un coup — recul
        // horizontal franc (retreatSpeed 400) et chute franche en
        // l'air (dropVel 560), brève invulnérabilité (0,12 s) le
        // temps de sortir de la trajectoire adverse, poche de vide
        // laissée derrière qui aspire brièvement le poursuivant.
        // Au sol : recul seul + poche. Recovery 0,34, recharge 1,3 s
        // partagée : pas un second air-dodge gratuit.
        name: 'Décrochage sous le vent',
        kind: 'stall',
        anim: 'deviationcirculaire',
        damage: 3.5,
        knockback: 305,
        angle: 56,
        cooldown: 1.3,
        startup: 0.06,
        duration: 0.22,
        recovery: 0.34,
        retreatSpeed: 400,
        dropVel: 560,
        invuln: 0.12,
        spawnObject: {
          type: 'poche-vide', name: 'Décrochage sous le vent',
          offsetX: -72, offsetY: -40, radius: 34, duration: 0.6,
          fuse: 0.32, triggers: ['fuse'], triggerRadius: 84,
          pullForce: 2200, damage: 3.5, knockback: 305, angle: 56,
          hp: 5, explodeOnDestroy: false, maxPerType: 1,
        },
      },
    },
    ult: {
      // Ouragan : cyclone mobile qui naît sur le lanceur, avance dans
      // la direction choisie au départ et reste orientable légèrement
      // à l'axe pendant sa vie (steer), soulève et transporte
      // latéralement la cible prise dedans (tics faibles, lift +
      // carry), projection finale à l'extinction si elle y est
      // encore. Plafond moteur 40 % par activation respecté
      // (tics + final 14 % au maximum théorique). Renforcé playtest
      // frère 2026-12-27 : tics 1,8 -> 2,2, final 11/560 -> 14/640.
      name: 'Ouragan',
      kind: 'zone',
      pattern: 'ouragan',
      anim: 'ouragan',
      damage: 2.2,
      knockback: 95,
      angle: 52,
      cooldown: 0,
      startup: 0.42,
      duration: 2.0,
      radius: 180,
      height: 330,
      speed: 205,
      steer: 130,
      pullForce: 1950,
      liftForce: 2080,
      tickInterval: 0.25,
      // Tics de maintien : éjection faible sans scaling haut %
      // (playtest frère : à haut % les tics éjectaient la cible du
      // cyclone avant le final, aucun KO avec recovery <= 240 %).
      tickKnockback: 35,
      tickHighScaling: false,
      finalEject: true,
      finalDamage: 14,
      finalKnockback: 640,
      finalAngle: 52,
    },
  },
  foudre: {
    key: 'foudre',
    name: 'Foudre',
    color: '#ffd91a',
    color2: '#fff3a0',
    glow: 'rgba(255, 217, 26, 0.55)',
    description:
      'Assassin à marques : verrouillage, exécution en chaîne, balise court-circuit, impulsions. Dangereux quand la marque est posée ; fragile, portée courte, startups les plus courts, micro-stun plafonné, kill par setup.',
    stats: { speed: 5, weight: 2, power: 3, jump: 4, range: 2 },
    // Déplacement : roi du sol (pic de dash le plus haut), rapport
    // air/sol 0,88 et gravité forte = entrées/sorties sèches au sol,
    // pas de dérive ; léger, éjecté tôt (fragilité = contrepartie).
    physics: {
      runSpeed: 480,
      airSpeed: 420,
      jumpVel: 875,
      doubleJumpVel: 800,
      gravityScale: 1.1,
      weightKg: 0.9,
    },
    // Kit Wez (docs/MOVESET_WEZ.md, vague 2) : vitesse/précision.
    // Startups les plus courts du roster sur avant/haut/bas et les
    // aériennes, boîtes courtes et fines (lignes), dégâts bas-moyens :
    // le kill vient du setup (marque -> Exécution en chaîne, balise -> ligne,
    // réseau d'orage), pas de l'échange frontal. Stun partout
    // <= 0,16 s sur les légères, plafond moteur 0,4 s (voir game.js).
    lights: {
      // Piqûre statique : une seule touche du bout des doigts,
      // précise et courte, qui pose immédiatement la marque.
      jabs: [
        { name: 'Piqûre statique', damage: 4.5, knockback: 300, angle: 34, startup: 0.06, active: 0.07, recovery: 0.20, box: [8, -80, 50, 42], anim: 'piqurestatiquefinal', lunge: 340, stun: 0.12, mark: { duration: 3.5 } },
      ],
      // Genou-ligne : genou rectiligne en ligne droite, lunge le plus
      // fort des légères avant (460) : l'assassin entre d'un trait,
      // pose ou rafraîchit la marque (1,8 s) et ressort. Boîte fine
      // (hauteur 40) : un adversaire en hauteur passe au-dessus.
      forward: { name: 'Genou-ligne', damage: 7.2, knockback: 368, angle: 34, startup: 0.07, active: 0.08, recovery: 0.22, box: [8, -80, 62, 40], anim: 'frappedarc', lunge: 460, stun: 0.13, mark: { duration: 1.8 } },
      // Uppercut flash : uppercut éclair à 80°, rebondit sur
      // l'adversaire touché pour enchaîner en l'air ou décrocher.
      // Nerf playtest frère 2026-12-27 (ancien Crochet Tesla jugé
      // trop fort) : dégâts 7 -> 5 (-29 %), knockback 350 -> 310,
      // startup 0,06 -> 0,085 (+42 %), recovery 0,20 -> 0,26,
      // boîte 60×64 -> 45×52 (-25 % de largeur), stun 0,12 -> 0,08
      // (×0,67), bounceOnHit 380 -> 300. Identité rapide conservée :
      // startup 0,085 = 2e plus court des hauts (Air 0,08), cycle
      // total 0,445 s contre 0,43 Air et 0,54 Feu.
      up: { name: 'Uppercut flash', damage: 5, knockback: 310, angle: 80, startup: 0.085, active: 0.10, recovery: 0.26, box: [-22, -140, 45, 52], anim: 'crochettesla', stun: 0.08, bounceOnHit: 300 },
      // Balayage de cheville : frappe basse + courte décharge au sol
      // devant (objet éphémère armé après le balayage, ne double pas
      // la touche sur la cible lancée : il prolonge le contrôle bas).
      down: {
        name: 'Balayage de cheville', damage: 5.5, knockback: 300, angle: 48,
        startup: 0.07, active: 0.09, recovery: 0.18,
        box: [6, -30, 64, 30], anim: 'balayageconducteur', lunge: 200, stun: 0.12,
        spawnObject: {
          type: 'decharge-sol', name: 'Balayage de cheville',
          offsetX: 86, offsetY: -12, w: 64, h: 24, duration: 0.30, armDelay: 0.04,
          noHitstunContact: true,
          triggers: ['contact'], damage: 2.5, knockback: 250, angle: 40,
          stun: 0.10, mark: { duration: 2.5 }, maxPerType: 1,
        },
      },
      // Lance d'éclair : bras tendu, courte accélération rectiligne
      // (lunge aérien le plus fort, boîte fine et courte).
      air: { name: 'Lance d\'éclair', damage: 6, knockback: 330, angle: 36, startup: 0.05, active: 0.09, recovery: 0.16, box: [8, -78, 58, 36], anim: 'lancedclair', lunge: 430, stun: 0.12, mark: { duration: 2 } },
      // Talon d'afterimage : talon arrière anti-poursuite ; au
      // contact, l'assassin se décale vers l'avant (recoilOnHit 460)
      // en laissant une afterimage : brève invulnérabilité (0,14 s,
      // invulnOnHit) le temps de décrocher. Rien au whiff.
      airBack: { name: 'Talon d\'afterimage', damage: 6.5, knockback: 350, angle: 40, startup: 0.06, active: 0.09, recovery: 0.20, box: [-62, -80, 54, 44], anim: 'retourdarc', lunge: 260, recoilOnHit: 460, invulnOnHit: 0.14, stun: 0.14 },
      // Fourche du ciel : éclair en branches au-dessus, 3 frappes
      // dans une boîte large et haute, marque rafraîchie au passage.
      airUp: {
        name: 'Fourche du ciel', damage: 2, knockback: 150, angle: 80,
        hits: 3, hitInterval: 0.06, finalKnockback: 345, finalAngle: 82,
        startup: 0.06, active: 0.24, recovery: 0.18, box: [-42, -154, 84, 68],
        anim: 'fourcheelectrique', stun: 0.08, mark: { duration: 2.5 },
      },
      // Plongeon électrique : plonge vite, ligne électrique éphémère
      // derrière lui (objet contact : dégâts légers + marque pour qui
      // poursuit dans la traînée, pas de double touche sur la cible
      // du plongeon en hitstun).
      airDown: {
        name: 'Plongeon électrique', damage: 7.5, knockback: 385, angle: -58,
        startup: 0.08, active: 0.11, recovery: 0.28, box: [-22, -40, 52, 50],
        anim: 'plongeonelectrique', diveVel: 840, stun: 0.14,
        spawnObject: {
          type: 'ligne-electrique', name: 'Plongeon électrique',
          offsetX: -48, offsetY: -46, w: 88, h: 32, duration: 0.45, armDelay: 0.03,
          noHitstunContact: true,
          triggers: ['contact'], damage: 2.5, knockback: 240, angle: 45,
          stun: 0.10, mark: { duration: 2.5 }, maxPerType: 1,
        },
      },
      // Saisie éclair (hors des 14, structure moteur) : la plus
      // courte portée, projection qui marque pour le setup.
      grab: { name: 'Saisie éclair', damage: 5, knockback: 410, angle: 42, startup: 0.22, active: 0.10, recovery: 0.40, range: 46, stun: 0.16, mark: { duration: 2.5 } },
    },
    specials: {
      neutral: {
        // Verrouillage : décharge directe rectiligne instantanée,
        // aucun projectile voyageant ni guidé. Télégraphe startup
        // 0,14 s, portée 430 px à hauteur de torse : un saut ou une
        // esquive la fait rater, whiff punissable (recovery 0,34).
        // Dégâts faibles (4,5 %) : pose la marque 4,5 s qui arme
        // l'Exécution en chaîne.
        name: 'Verrouillage',
        desc: 'Décharge directe rectiligne qui pose la marque ; télégraphe punissable, aucun projectile guidé.',
        kind: 'verrouillage',
        anim: 'etincelletraqueuse',
        damage: 4.5,
        knockback: 240,
        angle: 35,
        cooldown: 0.95,
        startup: 0.14,
        duration: 0.08,
        recovery: 0.34,
        range: 430,
        stun: 0.14,
        mark: { duration: 4.5 },
        // Exécution en chaîne : décharge instantanée en arc vers
        // l'adversaire marqué et/ou la balise (kind 'surcharge',
        // primitive 15i). Dégâts selon la charge (9 -> 16) ; marqué
        // ET balise = trajet personnage-balise-adversaire, +25 % et
        // marque rafraîchie 1,5 s (la chaîne continue) ; sans balise,
        // marque consommée. Sans marque ni balise : décharge
        // frontale courte réduite. Portée 680 px, télégraphe =
        // maintien + startup 0,16 s (bouclier/esquive = rien).
        charged: {
          name: 'Exécution en chaîne',
          desc: 'Arc instantané vers l\'adversaire marqué et/ou la balise ; dégâts selon la charge, marque rafraîchie si l\'arc passe par la balise, consommée sinon. Sans cible : décharge frontale courte.',
          kind: 'surcharge',
          anim: 'surcharge',
          damage: 9,
          maxDamage: 16,
          knockback: 360,
          maxKnockback: 470,
          angle: 42,
          cooldown: 1.7,
          startup: 0.16,
          duration: 0.22,
          recovery: 0.40,
          range: 680,
          stun: 0.22,
          maxStun: 0.35,
        },
      },
      forward: {
        // Double impulsion : dash rectiligne puis deuxième direction
        // choisie dans une fenêtre de 0,30 s (8 directions), chaque
        // impulsion touche une fois (hitDone séparé, primitive
        // doubleDash). Aucune invulnérabilité : fragile en route.
        // Montée en l'air = ressource de mouvement aérien, une fois
        // par phase (étape 2/4) : répétition horizontale seule.
        name: 'Double impulsion',
        kind: 'doubleDash',
        anim: 'doubleimpulsion',
        damage: 6,
        knockback: 340,
        angle: 38,
        cooldown: 1.35,
        startup: 0.07,
        duration: 0.16,
        recovery: 0.34,
        speed: 980,
        distance: 175,
        secondSpeed: 980,
        secondDuration: 0.16,
        secondDistance: 175,
        window: 0.30,
        pierce: true,
        stun: 0.14,
        mark: { duration: 1.5 },
      },
      up: {
        // Arc de retour : disparition brève, réapparition au bout
        // d'un trajet électrique choisi à l'axe (direction figée à
        // l'appui, correction légère UNE fois pendant le startup),
        // clampé dans la blast zone (jamais de suicide), arrivée
        // vulnérable (recovery longue, invulnérabilité 0,12 s le
        // temps du trajet seulement). Une fois par temps d'air.
        // Distance 550 + impulsion d'arrivée 440 : mesuré viable
        // en diagonale clavier depuis x=±900, y=400 sans double
        // saut (tests/smoke.mjs) ; le prix est le cooldown, la
        // recovery d'arrivée et l'absence totale de dégâts.
        name: 'Arc de retour',
        kind: 'teleport',
        anim: 'arcretour',
        damage: 0,
        knockback: 0,
        angle: 90,
        cooldown: 1.55,
        startup: 0.09,
        duration: 0.14,
        recovery: 0.40,
        distance: 550,
        aimable: true,
        correctable: true,
        arrivalSpeed: 440,
        invuln: 0.12,
        oncePerAirtime: true,
      },
      down: {
        // Court-circuit : balise conductrice plantée au sol (max 1,
        // PV 10 destructible, 9 s) qui COURT-CIRCUITE l'adversaire
        // qui s'en approche : décharge de contact 4 % + marque,
        // réarmée toutes les 1,4 s (objet persistant). Les attaques
        // électriques du propriétaire créent en plus la ligne de
        // décharge personnage-balise (recharge 0,55 s, plafond 14 %
        // par balise, marque rafraîchie). Contre-jeu : détruire la
        // balise, bouclier/esquive sur la décharge, rester à distance.
        name: 'Court-circuit',
        kind: 'object',
        anim: 'paratonnerre',
        damage: 4,
        knockback: 300,
        angle: 50,
        cooldown: 2.0,
        startup: 0.14,
        duration: 0.24,
        recovery: 0.32,
        groundOnly: true,
        object: {
          type: 'balise', name: 'Court-circuit',
          offsetX: 40, offsetY: -38, w: 28, h: 76,
          duration: 9, armDelay: 0.12, triggers: ['contact'],
          triggerRadius: 88,
          persistAfterTrigger: true, retriggerCooldown: 1.4,
          damage: 4, knockback: 300, angle: 50,
          stun: 0.12, mark: { duration: 2.5 },
          hp: 10, explodeOnDestroy: false, maxPerType: 1,
        },
      },
    },
    ult: {
      // Réseau d'orage : marque l'adversaire, réseau d'arcs
      // télégraphié 0,38 s (lignes visibles personnage-balise-
      // adversaire), puis décharge puissante suivant la balise si
      // elle est présente (32 % avec, 26 % sans, plafond moteur
      // 40 %). Renforcé playtest frère 2026-12-27 : 22/520 et
      // 27/575 -> 26/590 et 32/650. Contre-jeu : bouclier/esquive pendant la
      // télégraphie, sortir de portée (780 px), détruire la balise,
      // interrompre le lanceur pendant la télégraphie.
      name: 'Réseau d\'orage',
      kind: 'zone',
      pattern: 'reseauOrage',
      anim: 'reseauorage',
      damage: 26,
      baliseDamage: 32,
      knockback: 590,
      baliseKnockback: 650,
      angle: 48,
      cooldown: 0,
      startup: 0.45,
      duration: 0.85,
      telegraph: 0.38,
      range: 780,
      mark: { duration: 5 },
      stun: 0.35,
    },
  },
  glace: {
    key: 'glace',
    name: 'Glace',
    color: '#7fd4ff',
    color2: '#dff6ff',
    glow: 'rgba(127, 212, 255, 0.55)',
    description:
      'Trappeur de zone : surfaces gelées, aiguille plantée, prison cristalline, ralentissement et jauge de gel. Prépare le terrain et réduit les déplacements adverses ; lente, lourde, fige à 100 de jauge.',
    stats: { speed: 2, weight: 4, power: 3, jump: 2, range: 4 },
    // Déplacement : même vitesse au sol que l'Eau, tout le reste opposé —
    // air faible (rapport 0,91), gravité forte, lourde : elle tient sa
    // zone au sol au lieu de dériver.
    physics: {
      runSpeed: 335,
      airSpeed: 305,
      jumpVel: 800,
      doubleJumpVel: 750,
      gravityScale: 1.06,
      weightKg: 1.1,
    },
    // Kit Wez (docs/MOVESET_WEZ.md, vague 2) : piégeage/surfaces.
    // Chaque coup pose du slow + de la jauge de gel (100 = gel 0,75 s
    // puis immunité 3,5 s, voir moteur) ; le terrain se prépare par
    // surfaces gelées (balayage, patin, plaque, glacier) où
    // l'adversaire perd adhérence et accélération pendant que Glace
    // patine. Lente et lourde : startups les plus longs des légères
    // avec Terre, éjection moyenne payée par le contrôle. Aucune
    // immobilisation au-delà de 0,75 s (jauge et Prison plafonnées).
    lights: {
      // Pique de givre : une seule pointe cristalline courte et
      // droite, slow et jauge de gel immédiats, aucun enchaînement.
      jabs: [
        { name: 'Pique de givre', damage: 6, knockback: 335, angle: 40, startup: 0.10, active: 0.09, recovery: 0.32, box: [8, -84, 64, 46], anim: 'gantsdegivrefinal', lunge: 270, slow: { factor: 0.6, duration: 1.0 }, freezeGauge: 15 },
      ],
      // Lance cristalline : lance de glace en ligne droite, la plus
      // longue et fine des légères avant (boîte 100×24), lente à
      // sortir, peu de propulsion : le trappeur tient sa distance.
      forward: { name: 'Lance cristalline', damage: 8, knockback: 360, angle: 36, startup: 0.15, active: 0.10, recovery: 0.34, box: [8, -74, 100, 24], anim: 'pointecristal', lunge: 170, slow: { factor: 0.65, duration: 1.0 }, freezeGauge: 18 },
      // Éclats en éventail : petits cristaux en éventail au-dessus de la
      // tête, 3 tics qui retiennent dans l'arc puis éjection haute.
      up: {
        name: 'Éclats en éventail', damage: 2.3, knockback: 150, angle: 78,
        hits: 3, hitInterval: 0.07, finalKnockback: 348, finalAngle: 80,
        startup: 0.13, active: 0.28, recovery: 0.30, box: [-40, -156, 80, 72],
        anim: 'arcstalactites', slow: { factor: 0.7, duration: 0.8 }, freezeGauge: 6,
      },
      // Crochet de givre : crochet bas qui accroche et ramène
      // l'adversaire vers la zone préparée (pull 200 décroissant)
      // en laissant une très courte surface gelée devant (1,7 s) :
      // il retombe ou avance dessus sans adhérence, Glace patine.
      down: {
        name: 'Crochet de givre', damage: 6, knockback: 305, angle: 46,
        startup: 0.13, active: 0.11, recovery: 0.32,
        box: [6, -32, 68, 32], anim: 'balayagegivrant', lunge: 150,
        pull: 200, pullDecay: 2.5,
        slow: { factor: 0.6, duration: 1.1 }, freezeGauge: 16,
        spawnSurface: {
          type: 'glace-bref', offsetX: 78, w: 160, duration: 1.7, maxPerType: 2,
          foeEffect: { frictionMul: 0.18, accelMul: 0.45, capMul: 0.85 },
          ownerEffect: { frictionMul: 0.6, accelMul: 0.95, capMul: 1.05 },
        },
      },
      // Éclat frontal : cristal en avant qui se brise au contact —
      // la frappe touche, les éclats voyagent brièvement au-delà
      // (objet armé après la frappe, pas de double touche immédiate).
      air: {
        name: 'Éclat frontal', damage: 6.5, knockback: 315, angle: 36,
        startup: 0.10, active: 0.12, recovery: 0.28, box: [8, -82, 70, 48],
        anim: 'eclatfrontal', lunge: 240,
        slow: { factor: 0.65, duration: 0.9 }, freezeGauge: 14,
        spawnObject: {
          type: 'eclats-glace', name: 'Éclat frontal',
          offsetX: 88, offsetY: -56, w: 52, h: 34, duration: 0.26,
          vxByFacing: 360, dirByFacing: true, armDelay: 0.10,
          triggers: ['contact'], damage: 2.5, knockback: 270, angle: 42,
          slow: { factor: 0.6, duration: 0.9 }, freezeGauge: 8, maxPerType: 1,
        },
      },
      // Bouclier brisé : bouclier de glace levé derrière (armure 5 :
      // les petits coups ne traversent pas) qui se brise en éclats
      // voyageant vers l'arrière (objet armé après la frappe, pas de
      // double touche immédiate), facing gardé.
      airBack: {
        name: 'Bouclier brisé', damage: 7.5, knockback: 352, angle: 40,
        startup: 0.11, active: 0.12, recovery: 0.30, box: [-78, -90, 70, 62],
        anim: 'capedegivre', lunge: 130, armor: 5,
        slow: { factor: 0.65, duration: 0.9 }, freezeGauge: 14,
        spawnObject: {
          type: 'eclats-glace', name: 'Bouclier brisé',
          offsetX: -88, offsetY: -56, w: 52, h: 34, duration: 0.26,
          vxByFacing: -340, armDelay: 0.10,
          triggers: ['contact'], damage: 2.5, knockback: 270, angle: 42,
          slow: { factor: 0.6, duration: 0.9 }, freezeGauge: 8, maxPerType: 1,
        },
      },
      // Couronne d'icicles : pointes autour de la tête vers le haut,
      // 2 tics dans la couronne (boîte la plus large des hauts
      // aériens) puis éjection quasi verticale.
      airUp: {
        name: 'Couronne d\'icicles', damage: 3, knockback: 160, angle: 82,
        hits: 2, hitInterval: 0.08, finalKnockback: 342, finalAngle: 84,
        startup: 0.11, active: 0.20, recovery: 0.28, box: [-44, -164, 88, 80],
        anim: 'couronneicicles', slow: { factor: 0.7, duration: 0.8 }, freezeGauge: 7,
      },
      // Chute de stalactite : plonge en pointe verticale ; à
      // l'impact, la pointe reste plantée un instant (objet
      // éphémère destructible, dégâts + jauge au contact) sur une
      // courte surface gelée. Pas de rebond : la pointe se fiche.
      airDown: {
        name: 'Chute de stalactite', damage: 9, knockback: 385, angle: -58,
        startup: 0.14, active: 0.14, recovery: 0.36, box: [-24, -42, 54, 54],
        anim: 'chutestalactite', diveVel: 860,
        slow: { factor: 0.6, duration: 1.0 }, freezeGauge: 16,
        onLandObject: {
          type: 'stalactite', name: 'Chute de stalactite',
          offsetX: 0, offsetY: -34, w: 46, h: 68, duration: 0.55,
          armDelay: 0.04, triggers: ['contact'], triggerW: 92, triggerH: 76,
          damage: 4, knockback: 320, angle: 58,
          slow: { factor: 0.55, duration: 1.1 }, freezeGauge: 14,
          hp: 6, explodeOnDestroy: false, maxPerType: 1,
        },
        onLandSurface: {
          type: 'glace-bref', offsetX: 0, w: 150, duration: 1.5, maxPerType: 2,
          foeEffect: { frictionMul: 0.18, accelMul: 0.45, capMul: 0.85 },
          ownerEffect: { frictionMul: 0.6, accelMul: 0.95, capMul: 1.05 },
        },
      },
      // Saisie de givre (hors des 14, structure moteur) : projection
      // qui remplit la jauge, slow à la retombée.
      grab: { name: 'Saisie de givre', damage: 6, knockback: 410, angle: 45, startup: 0.22, active: 0.10, recovery: 0.50, range: 58, slow: { factor: 0.6, duration: 1.0 }, freezeGauge: 22 },
    },
    specials: {
      neutral: {
        // Aiguille de givre : aiguille de glace rapide et fine
        // (820 px/s, rayon 9) en trajectoire quasi droite, slow et
        // jauge lourds (26) ; si elle touche le sol sans adversaire,
        // elle reste PLANTÉE 2,5 s (objet contact destructible
        // PV 6, plafond 2) : un piège de zone qui punit qui la
        // traverse. Tap = aiguille, maintien = Prison cristalline.
        name: 'Aiguille de givre',
        kind: 'projectile',
        anim: 'eclatgrele',
        damage: 5.5,
        knockback: 265,
        angle: 34,
        cooldown: 0.85,
        startup: 0.12,
        duration: 0.08,
        recovery: 0.30,
        speed: 820,
        launchAngle: 6,
        radius: 9,
        life: 1.1,
        gravity: 420,
        slow: { factor: 0.55, duration: 1.5 },
        freezeGauge: 26,
        onGroundObject: {
          type: 'aiguille-plantee', name: 'Aiguille de givre',
          w: 36, h: 64, duration: 2.5, armDelay: 0.05,
          triggers: ['contact'], triggerW: 72, triggerH: 84,
          damage: 3.5, knockback: 280, angle: 55,
          slow: { factor: 0.55, duration: 1.2 }, freezeGauge: 14,
          hp: 6, explodeOnDestroy: false, maxPerType: 2,
        },
        // Prison cristalline : projectile lent qui enferme
        // brièvement dans un cristal SI assez chargé. Échelle de
        // charge (maintien au-delà du seuil 0,35 s) : dégâts, rayon
        // et éjection croissent, le projectile ralentit, la jauge
        // baisse (le gel remplace l'accumulation). Immobilisation
        // seulement au-delà de 45 % de l'échelle, de 0,35 s à
        // 0,75 s MAXIMUM (plafond moteur, comme la jauge), suivie
        // de l'immunité 3,5 s ; faible charge = slow + jauge
        // seulement. Contre-jeu : bouclier et esquive annulent
        // tout (règles D10/D11), le projectile se détruit au clash
        // (power 2 : une légère directionnelle le brise, un jab le
        // fissure), l'immunité de gel bloque prison ET jauge.
        charged: {
          name: 'Prison cristalline',
          desc: 'Projectile lent qui enferme brièvement dans un cristal si assez chargé (0,35 à 0,75 s max, puis immunité) ; faible charge = slow et jauge seulement. Bouclier, esquive et destruction du cristal sont le contre-jeu.',
          kind: 'projectile',
          anim: 'prisoncristalline',
          damage: 7,
          knockback: 210,
          angle: 42,
          cooldown: 2.0,
          startup: 0.16,
          duration: 0.10,
          recovery: 0.40,
          speed: 400,
          launchAngle: 4,
          radius: 17,
          life: 1.25,
          gravity: 160,
          slow: { factor: 0.5, duration: 1.6 },
          freezeGauge: 30,
          prison: { threshold: 0.45, minDuration: 0.35, maxDuration: 0.75 },
          chargeScaleProjectile: {
            damage: [6, 9], radius: [15, 21], speed: [430, 360],
            knockback: [190, 240], freezeGauge: [34, 20],
          },
        },
      },
      forward: {
        // Patin de banquise : glissade rapide sur glace créée sous
        // les pieds (trailSurface : segments gelés derrière elle,
        // l'adversaire y perd l'adhérence, Glace y patine).
        // Correction légère à l'axe pendant la glissade (dashSteer :
        // freiner à 55 % ou pousser à 116 %, jamais de retournement),
        // interruption par attaque seulement (dashCancel
        // attackOnly : ni saut ni esquive, la glissade est engagée).
        // Arrêt net sur impact (pierce false).
        name: 'Patin de banquise',
        kind: 'dash',
        anim: 'patinbanquise',
        damage: 8.5,
        knockback: 338,
        angle: 30,
        cooldown: 1.5,
        startup: 0.11,
        duration: 0.40,
        recovery: 0.34,
        speed: 790,
        distance: 305,
        pierce: false,
        slow: { factor: 0.6, duration: 1.2 },
        freezeGauge: 20,
        dashSteer: { accel: 1500, minMul: 0.55, maxMul: 1.16 },
        dashCancel: { after: 0.05, until: 0.40, attackOnly: true },
        trailSurface: {
          type: 'glace-patin', w: 180, duration: 2.4, interval: 0.09,
          maxPerType: 6, maxPerOwner: 10,
          foeEffect: { frictionMul: 0.16, accelMul: 0.42, capMul: 0.85 },
          ownerEffect: { frictionMul: 0.5, accelMul: 1.0, capMul: 1.08 },
        },
      },
      up: {
        // Rebond de cristal : disque de glace sous les pieds brisé
        // d'un talon, propulsion diagonale choisie à l'axe
        // horizontal (sinon facing, direction verrouillée), brisure
        // qui touche autour du point de départ. Le disque reste
        // brièvement une plateforme (1,05 s, destructible) : on
        // peut retomber dessus, l'adversaire aussi. Récupération
        // mesurée depuis x=±900, y=400 dans tests/smoke.mjs.
        name: 'Rebond de cristal',
        kind: 'recovery',
        anim: 'rebondcristal',
        damage: 5,
        knockback: 305,
        angle: 55,
        cooldown: 1.4,
        startup: 0.12,
        duration: 0.42,
        recovery: 0.34,
        riseVel: 875,
        driftSpeed: 550,
        thrustTime: 0.31,
        diagonalImpulse: true,
        radius: 54,
        slow: { factor: 0.65, duration: 0.9 },
        freezeGauge: 12,
        oncePerAirtime: true,
        spawnObject: {
          type: 'disque-cristal', name: 'Rebond de cristal',
          offsetX: 0, w: 124, h: 22, duration: 1.05, platform: true,
          dirByFacing: true, hp: 8, explodeOnDestroy: false, maxPerType: 1,
        },
      },
      down: {
        // Plaque gelée : zone rectangulaire gelée posée au sol
        // (370 px, 5,5 s, plafond 1 : reposer remplace). Adversaires
        // sans adhérence ni accélération (friction ×0,12,
        // accélération ×0,38, plafond ×0,8) ; Glace patine dessus
        // (friction ×0,55, plafond relevé). Aucun dégât : c'est le
        // terrain préparé, pas un piège. Au sol uniquement.
        name: 'Plaque gelée',
        kind: 'surface',
        anim: 'plaquegelee',
        damage: 0,
        knockback: 0,
        angle: 30,
        cooldown: 2.6,
        startup: 0.18,
        duration: 0.30,
        recovery: 0.38,
        groundOnly: true,
        surface: {
          type: 'glace', offsetX: 40, w: 370, duration: 5.5, maxPerType: 1,
          foeEffect: { frictionMul: 0.12, accelMul: 0.38, capMul: 0.75 },
          ownerEffect: { frictionMul: 0.55, accelMul: 1.0, capMul: 1.08 },
        },
      },
    },
    ult: {
      // Glacier : vague de glace au sol dans la direction choisie
      // pendant le startup (axe horizontal, sinon facing) qui laisse
      // des surfaces gelées derrière elle, des cristaux surgissant
      // sur son trajet, ralentit et remplit la jauge au premier
      // contact, emporte, puis projette à la brisure finale.
      // 10 + cristaux 5 + brisure 14, plafond moteur 40 % par
      // activation. Renforcé playtest frère 2026-12-27 :
      // 8/320 + 4/430 + 11/520 -> 10/350 + 5/470 + 14/600.
      // activation respecté quoi qu'il arrive. Équilibrage
      // 2026-12-26 : mesuré 29 % cible immobile et KO centre dès
      // ~75 % (le plus tôt des ultimes) avec slow/jauge/surfaces en
      // plus ; cristaux 5 -> 4 et brisure 565 -> 520 ramènent à
      // 27 % et KO dès ~80 %, toujours le plus fort en échange du
      // startup le plus long après Rupture (0,48 s) et d'une vague
      // lente (335 px/s).
      name: 'Glacier',
      kind: 'wave',
      pattern: 'glacier',
      anim: 'glacier',
      damage: 10,
      knockback: 350,
      angle: 28,
      push: 60,
      cooldown: 0,
      startup: 0.48,
      duration: 1.7,
      speed: 335,
      width: 155,
      height: 125,
      life: 1.7,
      carry: true,
      pushForce: 240,
      slow: { factor: 0.45, duration: 2.2 },
      freezeGauge: 24,
      crystalInterval: 0.34,
      crystalDamage: 5,
      crystalKnockback: 470,
      crystalAngle: 72,
      surfaceTrail: {
        type: 'glace-ult', w: 230, duration: 4.2, interval: 0.20,
        maxPerType: 5, maxPerOwner: 10,
        foeEffect: { frictionMul: 0.15, accelMul: 0.4, capMul: 0.82 },
        ownerEffect: { frictionMul: 0.55, accelMul: 0.95, capMul: 1.06 },
      },
      finalEject: true,
      finalAfter: 1.05,
      finalRadius: 345,
      finalDamage: 14,
      finalKnockback: 600,
      finalAngle: 46,
    },
  },
};
