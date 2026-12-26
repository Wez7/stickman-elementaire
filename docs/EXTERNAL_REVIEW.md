# Revue externe — synthèse

## DeepSeek (DeepThink, recherche désactivée) — 26 décembre 2026

Points retenus à vérifier par simulation avant intégration :
- Écart de seuils KO léger/lourd trop grand (73–92 %) : resserrer les poids
  ou les growth. Cible proposée : KO moyen ≈ 112/130/150 %, puissant ≈ 72/84/100 %.
- Blast zones proches : marges latérales 340 px seulement ; envisager
  |x| ≈ 920–980, haut ≈ -760, bas ≈ 560–620, puis re-simuler les seuils.
- Sauts : apex 173–238 px, plateforme -300 inatteignable en double saut pour
  les faibles sauts ; augmenter jumpVel ou baisser les plateformes.
- Esquive trop invulnérable (88 % de sa durée) : invulnérabilité frames 4–15,
  cooldown 0,5–0,7 s. Bouclier trop long (6,7 s) : drain plus rapide, regen différée.
- Ultime trop fréquent : jauge max explicite, gains réduits, pas de gain pendant l'ultime.
- Ressenti : hitlag, input buffer 6–8 frames, coyote time, traînée de launch,
  micro-ralenti d'ultime.
- Implémentation : pas fixe avec accumulateur, ticks entiers, collisions
  one-way avec position précédente, sous-pas anti-tunneling, pool de particules.

## ChatGPT (Think, recherche automatique malgré toggle non activé) — 26 décembre 2026

Converge avec DeepSeek : esquive trop invulnérable (frames 4-12 proposées,
cooldown 0,65-0,85 s), bouclier à rendre vulnérable aux attaques, écart de
poids à resserrer (facteurs 0,90/1,00/1,12), blast basse à éloigner
(y +550 à +600), ultime à raréfier (seuil 250-300, pas de gain pendant
l'ultime), hitstop, DI 10-12°, input buffer et coyote time 4-6 frames.
Divergences avec DeepSeek : gravité quasi inchangée (1700-1800 contre
1550-1650), blast latérale quasi inchangée (±760-800 contre ±920-980),
vitesses de course et aérienne réduites et séparées. Avertissement commun :
les seuils KO ne sont pas validés sans simulation complète des trajectoires
avec hitstun, inertie, DI et récupération. Interactions élémentaires
complexes déconseillées avant que chaque élément soit viable seul.

## Décisions d'intégration (à trancher par simulation)
- Esquive, bouclier, poids resserrés, ultime raréfié : accord des deux IA
  et de la branche QA, appliqués.
- Blast zones et gravité : désaccord entre les deux IA, simulation des
  trajectoires et test de récupération avant de fixer les valeurs.
