---
name: ootb-reprise-formulaires
description: Vérifier les formulaires Out of the Books pendant une panne Brevo ou NocoDB, tester leur reprise hors ligne et rapprocher les demandes de Netlify Forms avec les enregistrements réels. À utiliser pour les fiches pédagogiques, le contact et la newsletter.
---

# Reprise des formulaires Out of the Books

Lire `AGENTS.md`, puis le suivi local indiqué dans `HANDOFF.md` s’il existe. Délimiter la période en heure de Bruxelles, du dernier succès confirmé de chaque service jusqu’au contrôle. Relever le commit effectivement publié sur Netlify et le distinguer des changements locaux.

## Pendant la panne

1. Ouvrir Netlify Forms pour le site de production. Vérifier séparément **Verified** et **Spam** pour chacun des trois formulaires. Remonter jusqu’au début de la période, pagination comprise. Le CLI peut ignorer le paramètre de filtre. Si les deux vues renvoient les mêmes identifiants, vérifier dans l’interface. Une vue inaccessible reste inconnue.
2. Isoler les essais et les doublons sans effacer d’entrée. Vérifier le contenu sur place. Ne reproduire ni coordonnées, ni texte des messages, ni secrets dans Git, le chat ou le rapport. Conserver des décomptes par formulaire et par état. Ne jamais importer un spam en bloc.
3. Vérifier les notifications configurées. Un GET en 200 sur une fonction indique seulement qu’elle démarre avec un jeton. Un clic sur « Merci », un e-mail ou un total nul ne prouve pas l’absence de pertes. Les [champs pièges de Netlify](https://docs.netlify.com/manage/forms/spam-filters/) peuvent écarter un envoi avant même son apparition dans les spams.

| Formulaire            | Où vérifier et quoi rapprocher                                                                                                                                                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fiche-pedagogique`   | Netlify en secours si erreur réseau ou 5xx. Vérifier titre, auteur, école, textes et choix multiples. Comparer aux fiches reçues dans NocoDB, y compris celles en attente de validation.                                                             |
| `contact`             | Netlify reçoit aussi une copie après succès. Rapprocher date, expéditeur, objet et message avec NocoDB. Distinguer stockage, notification et prise en charge par l’équipe.                                                                           |
| `newsletter-homepage` | Brevo est tenté avant NocoDB. Si seul Brevo fonctionne, la copie Netlify peut déjà concerner une adresse inscrite. Si seul NocoDB fonctionne, une demande peut manquer dans Brevo sans copie Netlify. Balayer les deux sources sur toute la période. |

## Tester sans envoyer

Depuis la racine, avec Node 22 et les dépendances installées, exécuter les suites qui simulent les services. Leurs données sont fictives. Ne pas lancer `test:brevo`, les anciens scripts de soumission réelle, les commandes de génération ni un déploiement pour ce contrôle.

```sh
env -u BREVO_API_KEY -u NOCODB_API_TOKEN node netlify/functions/__tests__/production-mode.test.js
env -u BREVO_API_KEY -u NOCODB_API_TOKEN node netlify/functions/__tests__/all-functions.test.js
node --test src/utils/__tests__/check-forms.test.js src/utils/__tests__/check-nocodb-tables.test.js
```

Sur un port 4322 libre, démarrer Astro seul. Dans un second terminal, attendre que le serveur réponde puis exécuter Playwright. Arrêter ensuite uniquement le serveur démarré pour ce contrôle.

```sh
NOCODB_FETCH=false NOCODB_API_TOKEN='' BREVO_API_KEY='' ./node_modules/.bin/astro dev --port 4322
```

```sh
./node_modules/.bin/playwright test tests/e2e/scenarios/contact-form.spec.js tests/e2e/scenarios/newsletter-backup.spec.js tests/e2e/scenarios/pedagogical-sheet-form.spec.js --project=chromium --workers=3 --reporter=dot --output="$(mktemp -d "${TMPDIR:-/tmp}/ootb-reprise.XXXXXX")"
```

Contrôler le refus visible sans effacer le texte, la copie des champs validés, l’échec du secours et la reprise séparée puis conjointe des services. Les tests de fiches passent par `ootb.localhost` car `localhost` simule le succès.

## Réconcilier et clôturer

- Confirmer le compteur NocoDB dans Billing et vérifier les journaux du premier déploiement normal. Le contrôle `Forms check` avec `tables` coûte trois lectures et ne prouve aucun droit d’écriture. Ne l’utiliser que si le quota est rétabli et le contrôle autorisé.
- Vérifier le compte et la liste Brevo de production par leur nom. Une liste de test peut porter le même numéro. Une lecture réussie ne valide pas les inscriptions.
- Préparer un bilan par destination. Dédupliquer les copies du même envoi, jamais deux messages distincts d’une personne. Pour la newsletter, examiner le consentement, les désinscriptions et exclusions avant toute reprise. Écarter les cas incertains pour décision. Aucun rejeu automatique.
- Ne faire d’essai réel, d’import, de suppression ou d’envoi à un tiers que sur autorisation. Après toute reprise autorisée, relire la destination et vérifier l’absence de doublons. Ne pas écraser les statuts éditoriaux ni réabonner une personne désinscrite.
- Distinguer dans le bilan les **tests locaux**, le **déploiement**, la **preuve d’écriture réelle** par formulaire et le **rattrapage**. Compter les demandes déjà présentes, récupérées, exclues et encore à traiter. Ne clôturer que si les vérifications réelles sont acquises et chaque demande observée a une issue justifiée. Signaler toute période sans preuve.
