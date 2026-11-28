# ADO PR Diff

Extension Chrome qui remplace l'onglet **Files** des pull requests Azure DevOps par une vue « Files changed » façon GitHub.

## Fonctionnalités

- Toute la PR sur une seule page : fichiers empilés, en-tête collant, nombre de lignes modifiées, case « Viewed » synchronisée avec celle d'ADO.
- Coloration syntaxique sur tous les fichiers, fichiers ajoutés compris (C#, TypeScript, HTML, SCSS, SQL, JSON, YAML, PowerShell…).
- Mots modifiés surlignés dans la ligne, contexte replié avec boutons d'expansion, vue unifiée ou côte à côte, masquage des espaces, retour à la ligne.
- Arbre filtrable et redimensionnable (glisser la séparation, double-clic pour revenir à la largeur par défaut), icônes de fichiers et de dossiers en couleur (Material Icon Theme) ou minimales (style GitHub), filtre par extension avec compteurs, masquage des fichiers vus.
- Choix des mises à jour de la PR par cases à cocher : clic pour une mise à jour, Maj + clic pour une plage, ou « All changes ». Une URL Azure DevOps qui précise les mises à jour (`iteration`, `base`) ouvre la même comparaison.
- Bandeau quand l'auteur pousse de nouvelles mises à jour pendant la relecture (vérifié chaque minute tant que l'onglet est visible, sur une PR active) : « View new changes » n'affiche que les nouveautés, « View all changes » tout le diff à jour.
- Un clic dans l'arbre déplie le fichier, même déjà vu, et l'encadre en bleu.
- Lien vers une ligne, à coller sur Slack : un clic sur un numéro de ligne copie le lien (Maj + clic pour une plage) et surligne la ligne. Le lien fixe les mises à jour comparées ; à l'ouverture, la vue déplie et surligne les lignes, même dans un fichier masqué par les filtres. Sans l'extension, il ouvre le fichier dans la vue Azure DevOps, sur les mêmes mises à jour.
- Fichiers générés et lock (`package-lock.json`, `*.Designer.cs`, `*.g.cs`, `*.min.js`, dossiers `generated/`…) repliés par défaut avec un badge « Generated » ; réglable dans le menu engrenage.
- Chargement sans flash : la vue native d'ADO est masquée dès le premier rendu de la page.
- Recherche dans toute la PR : Ctrl+F dans la vue (une seconde fois pour la recherche du navigateur) ou bouton loupe ; contexte replié et fichiers pas encore chargés compris, résultats surlignés, Entrée et Maj+Entrée pour passer d'un résultat à l'autre en dépliant le contexte.
- Erreurs et avertissements du build de PR sur les lignes concernées (dernier build de chaque pipeline, rafraîchi au retour sur l'onglet), pastille par fichier et état du build dans la barre d'outils avec lien vers ses résultats. Affichés sur la dernière mise à jour de la PR, et seulement si le build porte sur elle (sinon la pastille indique « other update ») ; ceux qui tombent hors du diff sont listés en bas du fichier.
- Raccourcis clavier hors des champs de saisie : `n` / `p` fichier suivant ou précédent, `j` / `k` changement suivant ou précédent, `u` fil non résolu suivant, `v` « Viewed » puis fichier suivant, Échap pour fermer ; liste dans le menu engrenage (`?` reste le raccourci d'Azure DevOps).
- Brouillons de commentaires et de réponses conservés 7 jours dans le stockage de l'extension : après un rechargement, l'éditeur se rouvre à sa place avec le texte.
- Revue groupée façon GitHub : « Start a review » garde les commentaires en attente (badge « Pending », conservés dans le navigateur jusqu'à l'envoi et partagés entre les onglets ouverts sur la PR), « Review changes » les publie d'un coup avec un commentaire général et un vote (Approve, Approve with suggestions, Wait for author, Reject). « Add single comment » publie immédiatement. Sur une PR terminée ou abandonnée, Azure DevOps refuse les votes : seuls les commentaires sont proposés. En cas d'échec, le panneau indique ce qui a déjà été publié et l'étape qui a échoué.
- Fils de commentaires sur leurs lignes : lecture, réponse, nouveau commentaire (bouton + au survol d'une ligne), résolution et réactivation. Commentaire sur le fichier entier avec le bouton + de l'en-tête, affiché en haut du fichier. Modification et suppression de ses propres commentaires, « J'aime » avec compteur. La portion de ligne commentée est surlignée ; les suggestions s'affichent avec coloration syntaxique, en mini-diff ou marquées « Applied » quand le code les contient déjà.
- Éditeur Markdown façon GitHub : onglets Write et Preview, barre de mise en forme (titre, gras, italique, citation, code, lien, listes, cases à cocher), raccourcis Ctrl+B, Ctrl+I, Ctrl+K, Ctrl+E et Ctrl+Entrée, suite automatique des listes, suggestion de code sur la ligne commentée, fichiers ajoutés par collage, glisser-déposer ou clic (pièces jointes de la PR), mentions `@` avec suggestions (personnes et groupes de l'organisation, affichés par leur nom pendant la rédaction et dans les fils, notifiés par Azure DevOps).
- Couleurs alignées sur le thème Azure DevOps (fond, texte, bordures, couleur d'accent, mode sombre).
- Bouton « ADO view » pour revenir à la vue native, pastille « GitHub view » pour revenir à la vue de l'extension.

## Confidentialité

Tout s'exécute dans le navigateur avec la session Azure DevOps de l'utilisateur : pas de jeton, pas de serveur, aucune ressource externe. Les appels réseau vont uniquement à `dev.azure.com`, sur la même origine que la page. Permissions demandées : `storage` pour les préférences d'affichage, `scripting` et l'accès à `dev.azure.com` pour injecter la vue seulement quand une pull request est ouverte.

## Cache des fichiers

Désactivé par défaut : menu engrenage → **Cache** → « Keep file contents on disk ».

- Seul le contenu des fichiers est stocké, indexé par identifiant git : un même identifiant correspond toujours au même contenu, le cache ne peut donc pas servir une version périmée. PR, mises à jour, commentaires et état « vu » restent lus en direct.
- Stockage dans l'IndexedDB de l'extension (service worker), hors du stockage du site `dev.azure.com`, plafonné à 100 Mo (les moins récemment utilisés partent en premier).
- Nettoyage : fichiers inutilisés depuis 7, 14 ou 30 jours (réglable), appliqué à l'ouverture d'une PR et au démarrage du navigateur ; fichiers des PR mergées ou abandonnées, vérifiées une fois par jour à l'ouverture d'une PR. Une PR fermée n'écrit rien dans le cache.
- Cloisonné par organisation, et vidé pour une organisation quand le compte Azure DevOps connecté change. Une PR n'utilise le cache qu'une fois le compte connecté vérifié, et seulement si elle est active. Jamais utilisé en navigation privée.
- Le menu affiche la taille, le nombre de fichiers, la part de la PR ouverte et les fichiers servis par le cache sur la page. « Clear cache » vide tout (y compris les comptes et dates de vérification enregistrés), et décocher la case aussi.
- Le code source des PR consultées est alors écrit sur le disque, dans le profil Chrome.

## Installation

1. `npm install`
2. `npm run build` (version légère) ou `npm run build:dev` (version de développement, voir plus bas)
3. Dans Chrome : `chrome://extensions` → activer « Mode développeur » → « Charger l'extension non empaquetée » → dossier `dist`
4. Ouvrir une pull request, onglet **Files**.

### Firefox (127 ou plus récent)

1. `npm run build:firefox` (dossier `dist-firefox`)
2. `about:debugging#/runtime/this-firefox` → « Charger un module complémentaire temporaire… » → fichier `manifest.json` de `dist-firefox`. Firefox retire un module temporaire à chaque fermeture.
3. Installation permanente : Firefox standard n'accepte qu'un module signé par Mozilla (envoi sur addons.mozilla.org en mode « non listé ») ; Developer Edition, Nightly et ESR acceptent un module non signé avec `xpinstall.signatures.required` à `false` dans `about:config`.
4. Si la vue ne s'active pas : `about:addons` → ADO PR Diff → Permissions → autoriser l'accès à `dev.azure.com`.

## Diffusion

- Préférer une publication signée (Chrome Web Store en non répertorié, addons.mozilla.org) : signature et mises à jour automatiques.
- Pour un zip partagé à la main, donner aussi son empreinte SHA-256 (`Get-FileHash ado-pr-diff-<version>.zip`), à comparer avant de le décompresser.

## Développement

- `npm run build:dev` (non minifié, sourcemaps) ajoute le rechargement de l'extension. Après chaque build, dans la console d'une page `dev.azure.com` : `window.postMessage({ type: 'ado-pr-diff:reload' }, '*')`, puis recharger la page.
- `npm run watch` reconstruit à chaque modification.
- `npm run icons` régénère `src/content/ui/generated/icons.ts` (Octicons et sous-ensemble Material Icon Theme) après une mise à jour de ces paquets ou des listes de `scripts/generate-icons.mjs`.
- `npm test` et `npm run typecheck`.

## Architecture

| Dossier | Rôle |
|---|---|
| `src/loader.ts` | Seul script présent sur toutes les pages `dev.azure.com` (2,1 Ko) : surveille l'URL et, sur une pull request, masque la vue native et demande l'injection de la vue |
| `src/background.ts` | Service worker (script d'arrière-plan sous Firefox) : injecte `content.js` dans l'onglet à la demande du chargeur, sert le cache des fichiers |
| `src/cache/` | Cache des fichiers : règles de nettoyage (testées) et stockage IndexedDB |
| `src/content/index.tsx` | Détection de l'onglet Files (navigation SPA), montage dans un shadow DOM à la place de l'arbre et du diff natifs |
| `src/content/ado/` | API REST Azure DevOps : PR, itérations, changements, contenus (blobs, par lots ZIP), fils de commentaires, état « vu » ; session par PR préchargée dès que l'URL d'une pull request est connue |
| `src/content/scheduler.ts` | File de calcul à priorités : écran visible d'abord, puis fichiers proches, puis arrière-plan (statistiques), par tranches de 8 ms |
| `src/worker/`, `src/content/offload.ts` | Coloration, diff et statistiques dans deux web workers (créés depuis un blob, autorisé par la CSP d'Azure DevOps), avec la même priorité ; repli sur le fil principal si un worker ne peut pas démarrer ou ne répond pas |
| `src/content/model/` | Diff ligne à ligne et mot à mot (jsdiff), découpage en blocs, coloration (highlight.js), arbre des fichiers, Markdown sûr des commentaires |
| `src/content/ui/` | Composants Preact et styles |

## Limites connues

- L'état « vu » passe par la contribution interne `ms.vss-code-web.pr-detail-visit-data-provider`, non documentée : Microsoft peut la changer sans préavis.
- Dans les fils, seules les images jointes à la PR s'affichent ; les images externes restent des liens (aucune ressource externe chargée). Seule la réaction « J'aime » existe dans Azure DevOps.
- Sans le cache disque, les contenus restent en mémoire pour les 4 dernières PR ouvertes dans l'onglet, puis sont rechargés : l'API Azure DevOps répond en `no-cache`.
- Les fichiers de plus de 1 500 lignes modifiées et les fichiers supprimés s'affichent à la demande.
- Garde-fous de performance : fichiers de plus de 3 Mo ou de 100 000 lignes non affichés, lots ZIP plafonnés à 50 Mo (3 lots en parallèle), contenus gardés en mémoire plafonnés à 192 Mo, coloration désactivée au-delà de 1,5 Mo, surlignage mot à mot limité à 250 ms par fichier, calcul abandonné au-delà de 10 s dans un worker (le fichier s'affiche alors sans coloration).
- Au-delà de 3 000 fichiers, seuls les 3 000 premiers sont affichés (vue ADO pour les autres) ; au-delà de 2 000, les totaux de lignes sont partiels et marqués « ≥ ».
- Au-delà de 8 000 lignes de diff affichées, les fichiers à plus de 8 000 px de l'écran sont déchargés puis reconstruits à 4 000 px : la recherche du navigateur ne voit alors que les fichiers proches, celle de l'extension (Ctrl+F) couvre toute la PR. Un fichier avec un éditeur ouvert, le focus ou du contexte déplié reste chargé.
- Les caractères invisibles ou bidirectionnels (dont les fins de ligne isolées et les caractères de remplissage) sont signalés dans le diff et dans les chemins, avec un avertissement en tête de fichier. Un fichier dont seuls les fins de ligne ou des octets non UTF-8 changent l'indique au lieu de « No changes ».
- Les blocs de code des commentaires sont colorés dans un worker, jamais sur le fil principal quand les workers sont disponibles.
- Les numéros de ligne des erreurs de build viennent du commit de merge de la PR : si la branche cible a modifié le même fichier depuis la création de la branche, ils peuvent être décalés par rapport au diff.

## Licences tierces

Preact (MIT), jsdiff (BSD-3-Clause), highlight.js (BSD-3-Clause), Octicons de GitHub (MIT), Material Icon Theme de Philipp Kief (MIT).
