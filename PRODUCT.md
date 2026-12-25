# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Extension Chrome Manifest V3 (également empaquetée pour Firefox) en TypeScript + Preact. Bundler : esbuild (deux points d'entrée, aucune configuration de framework). Diff : jsdiff ; coloration : highlight.js ; tests : Vitest. Aucune dépendance chargée depuis un CDN : tout est embarqué dans l'extension.

## Users

Développeurs qui relisent des pull requests sur Azure DevOps Services (dev.azure.com), dans Chrome ou Firefox sur un poste de travail, souvent sur de grosses PR de monorepo.

## Product Purpose

Rendre lisible la relecture des PR Azure DevOps en offrant une vue « Files changed » comparable à celle de GitHub : toute la PR sur une seule page, coloration syntaxique partout, couleurs d'ajout et de suppression franches, navigation claire dans les fichiers, commentaires et revue sur place. Réussite : relire une PR de plus de 100 fichiers de bout en bout sans repasser par la vue native d'ADO, sauf pour compléter la PR.

## Positioning

Outil qui tourne entièrement dans le navigateur, avec la session Azure DevOps de l'utilisateur : pas de jeton, pas de serveur, aucun code source envoyé à un tiers. Pensé pour de grosses PR (plus de 100 fichiers, une vingtaine de mises à jour) mêlant C#, TypeScript, templates HTML, SCSS, SQL et JSON.

## Operating Context

- Page PR d'Azure DevOps, onglet Files : vue résumé « All changes » (une partie seulement des fichiers rendus au chargement, pas de coloration syntaxique, fichiers ajoutés affichés en bloc vert uni) et vue fichier unique (éditeur Monaco).
- Griefs de départ : il faut ouvrir chaque fichier pour avoir la coloration syntaxique ; les fichiers ajoutés restent tout verts et illisibles ; la mise en page est moins nette que celle de GitHub.
- Thèmes clair et sombre d'Azure DevOps à respecter.
- Compléter la PR et l'auto-complete restent dans l'interface native d'Azure DevOps.

## Capabilities and Constraints

- Périmètre : diff complet de la PR, fils de commentaires sur leurs lignes, création, réponse, modification et suppression de commentaires, état « vu » des fichiers, revue groupée avec vote, erreurs de build sur les lignes.
- API REST Azure DevOps appelable depuis la page avec les cookies de session : itérations, changements d'itération (objectId et originalObjectId par fichier), contenus de blobs, fils de commentaires, builds de PR.
- Le DOM d'Azure DevOps (React, classes `repos-*`, `bolt-*`) peut changer sans préavis ; la vue fichier unique est un Monaco dont la police et l'interligne ne se modifient pas proprement en CSS.

## Brand Commitments

La vue reprend fidèlement le « Files changed » de GitHub, apparence comprise (arbre filtrable, en-têtes de fichier collants avec case « Viewed », diff unifié aux teintes GitHub, diff au mot, fils de commentaires en ligne). Pas d'univers visuel propre : GitHub est le standard à égaler. Le chrome natif d'Azure DevOps (en-tête de PR, onglets) reste inchangé.

## Evidence on Hand

Tester sur de vraies PR Azure DevOps de tailles variées : au moins une grosse PR (plus de 100 fichiers, nombreuses mises à jour et fils de commentaires) et une petite PR de styles. Icône de l'extension dans `icons/`, en deux dessins : `icon-small.svg` pour 16 et 32 px (une barre rouge avec un −, une barre verte avec un +), `icon.svg` pour 48 et 128 px (les mêmes barres entre deux lignes grises, avec le mot modifié en clair). Dans les deux, une tuile sombre et la suppression au-dessus de l'ajout.

## Product Principles

1. Toute la PR se lit sans clic : chaque fichier arrive déjà coloré, déjà déplié, sur une seule page.
2. Le code ne quitte jamais le navigateur : session Azure DevOps, aucun appel externe, aucune ressource distante.
3. Azure DevOps reste la source de vérité : commentaires, votes et états « vu » passent par son API, la vue native reste à un clic.
4. Les grosses PR restent fluides : 130 fichiers ne doivent pas figer l'onglet.
5. Petite empreinte et code que n'importe quel développeur peut relire.
