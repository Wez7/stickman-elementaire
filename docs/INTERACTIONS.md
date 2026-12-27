# Interactions élémentaires — matrice symétrique 15 paires

Étape 3/4 (2026-12-27). **Généré** par `node tools/gen-interactions.mjs`
depuis `src/interactions.js` : ne pas éditer à la main, corriger le
module puis régénérer. Moteur : `resolveInteractions` et
`spawnInteractionPhenomenon` dans `src/game.js`, télégraphes dans
`src/render.js` (`drawInteractionShape` / `drawInteractionLabel`).

## Règles communes

1. **Aucune faiblesse de sélection.** L'interaction se joue entre
   entités adverses ou entre un coup et un statut déjà posé, jamais
   entre personnages. Le résultat est un phénomène **neutre, sans
   propriétaire**, au point de contact : il affecte les deux
   combattants à égalité d'exposition, ou aucun.
2. **Grammaire unique, indépendante de l'ordre**, pour les 15 paires :
   projectile × projectile = les deux consommés ;
   projectile × (zone/objet/surface) = projectile consommé, autre
   entité durée ×0,5 ;
   (zone/objet/surface) × (zone/objet/surface) = les deux durée
   ×0,5. Les deux entités sont marquées
   (une interaction par entité) et affaiblies ×0,7
   en dégâts si elles survivent. Objets-plateformes (rempart, bloc,
   plaque, disque, bulles) = terrain temporaire, hors matrice.
3. **Statuts réciproques.** Un coup qui touche (jamais bouclier,
   armure, esquive, i-frames) un combattant portant le statut de
   l'élément apparié retire ce statut et ne pose pas le sien ;
   dégâts du coup inchangés, phénomène neutre au contact. Statuts :
- Feu : brûlure
- Eau : mouillé
- Foudre : marque
- Glace : ralentissement/jauge de gel
   Terre et Air ne posent pas de statut persistant : leurs paires se
   déclenchent par entités uniquement.
4. **Plafonds** : dégâts créés ≤ 4 % par
   combattant, perte de contrôle créée ≤ 0,25 s,
   aucun gel créé, ralentissement créé ≥ ×0,75.
   Bouclier/esquive sur un phénomène dommageable = non consommé,
   nouvel essai après 0,3 s.
5. **Cooldown de paire 4 s**, partagé par les deux
   camps. Entités d'ultime exemptées. Même élément (miroir) : pas
   d'interaction, le clash générique tranche.
6. **Mode pur** : réglages de match, « Interactions élémentaires
   (off = mode pur) ». Désactivé = aucun phénomène, aucun nettoyage
   de statut, clash et statuts normaux.
7. **Télégraphes lisibles** : nom en plaque, forme propre à la paire
   (15 formes distinctes, lisibles sans la couleur), disque bicolore
   des deux éléments, anneau au rayon exact, 0,25 s
   avant tout dégât ou force, signature sonore des deux matières.
   En entraînement, le nom est aussi annoncé brièvement et l'overlay
   hitboxes dessine l'anneau exact.

## Matrice

| Paire | Phénomène (forme) | Déclenchement | Effet neutre | Chiffres |
|---|---|---|---|---|
| Feu × Eau | **Vapeur** (nuage) | entités feu × eau adverses en contact, ou coup feu/eau touchant un combattant mouillé/en brûlure | Nuage de vapeur neutre 1,2 s qui masque sans bloquer ; statuts nettoyés des deux côtés. | 0 dégât, durée 1,2 s, rayon 95 px |
| Feu × Terre | **Magma** (fissure) | entités feu × terre adverses en contact (boule ardente sur faille/boue, cône sur objet construit…) | Fissure de magma neutre télégraphiée : 3 % une fois par combattant qui y entre, les deux camps exposés. | 3 %, durée 1,4 s, rayon 85 px |
| Feu × Air | **Attise** (colonne) | entités feu × air adverses en contact (boule ardente dans une poche de vide, cône sur vortex…) | Colonne thermique neutre : soulève les deux combattants qui la traversent, aucun dégât, aucune amplification. | 0 dégât, durée 1,2 s, rayon 75 px |
| Feu × Foudre | **Plasma** (etoile) | entités feu × foudre adverses en contact, ou coup feu/foudre touchant un combattant marqué/en brûlure | Explosion plasma neutre télégraphiée : 4 % et recul léger dans le rayon, sans propriétaire. | 4 %, durée 0,5 s, rayon 90 px |
| Feu × Glace | **Fonte** (goutte) | entités feu × glace adverses en contact, ou coup feu/glace touchant un combattant ralenti/en brûlure | Flaque neutre glissante 1,6 s pour les deux camps ; statuts nettoyés des deux côtés. | 0 dégât, durée 1,6 s, rayon 110 px |
| Eau × Terre | **Boue** (nappe) | entités eau × terre adverses en contact (surface eau sur boue, nœud de marée sur faille…) | Nappe de boue neutre 2 s : adhérence forte et déplacements ralentis pour les deux camps. | 0 dégât, durée 2 s, rayon 120 px |
| Eau × Air | **Trombe** (spirale) | entités eau × air adverses en contact (nœud de marée sur vortex, surface eau sous une poche de vide…) | Trombe neutre : attire et soulève les deux combattants vers son centre, aucun dégât. | 0 dégât, durée 1,2 s, rayon 85 px |
| Eau × Foudre | **Conduction** (zigzag) | entités eau × foudre adverses en contact, ou coup eau/foudre touchant un combattant marqué/mouillé | Zone conductrice neutre télégraphiée : 3 % + étourdissement 0,2 s une fois par combattant qui y entre, émetteurs inclus. | 3 %, contrôle 0,2 s, durée 1,4 s, rayon 90 px |
| Eau × Glace | **Gel de vague** (mur) | entités eau × glace adverses en contact, ou coup eau/glace touchant un combattant ralenti/mouillé | Mur de glace neutre 120 × 90 px, 2,5 s, destructible en 2 coups par les deux camps, plateforme pour les deux. | 0 dégât, durée 2,5 s, rayon 60 px |
| Terre × Air | **Poussière** (brume) | entités terre × air adverses en contact (faille dans une poche de vide, boue sous un vortex…) | Nuage de poussière neutre 1,5 s qui masque le sol, aucun dégât, aucun déplacement imposé. | 0 dégât, durée 1,5 s, rayon 100 px |
| Terre × Foudre | **Paratonnerre** (onde) | entités terre × foudre adverses en contact (balise contre faille, décharge au sol sur boue…) | Onde au sol neutre télégraphiée : 3 % dans le rayon, les deux camps exposés. | 3 %, durée 0,5 s, rayon 85 px |
| Terre × Glace | **Éclats** (eclats) | entités terre × glace adverses en contact (aiguille sur faille, surface glace sur boue…) | Bris d’éclats neutre télégraphié : 3 % dans le rayon, sans propriétaire. | 3 %, durée 0,5 s, rayon 85 px |
| Air × Foudre | **Orage** (rafale) | entités air × foudre adverses en contact (poche de vide ou vortex sur balise…) | Rafale d’orage neutre télégraphiée : repousse les deux combattants vers l’extérieur, 2 % + étourdissement 0,15 s une fois par combattant. | 2 %, contrôle 0,15 s, durée 1,4 s, rayon 90 px |
| Air × Glace | **Tempête de neige** (flocon) | entités air × glace adverses en contact (aiguille dans une poche de vide, vortex sur surface gelée…) | Tempête neutre 1,6 s : ralentissement ×0,75 pour les deux combattants dedans, aucun dégât. | 0 dégât, durée 1,6 s, rayon 95 px |
| Foudre × Glace | **Bris de gel** (fracture) | entités foudre × glace adverses en contact, ou coup foudre/glace touchant un combattant ralenti/marqué | Bris neutre télégraphié : 3 % dans le rayon et nettoyage marque + gel des deux combattants exposés. | 3 %, durée 0,5 s, rayon 85 px |

## Audit v1 corrigé

- Paratonnerre/Conduction exigeaient un projectile Foudre (absent du
  kit : décharges instantanées) et un pilier Terre (absent hors
  ultime) : règles quasi mortes, remplacées par la grammaire commune
  (balise, décharges au sol, objets et surfaces participent).
- Attise amplifiait le projectile Feu (+2 %, +30 % de taille) :
  avantage de camp supprimé, colonne thermique neutre.
- Fonte à sens unique, défenseur non marqué (chaînes possibles),
  aucun cooldown, objets/surfaces boue/statuts mouillé-marque-gel
  hors système, message d'interaction vide, ultimes consommables :
  tous corrigés par les règles ci-dessus.
- Conduction n'électrifie plus toute une zone/surface au profit d'un
  camp : phénomène local télégraphié, émetteurs exposés comme les
  autres. Gel de vague : mur neutre destructible par les deux camps.
