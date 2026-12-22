/**
 * E2E Test: Pedagogical sheet submission
 *
 * A server failure shows an error and keeps the text; the next try sends the sheet and leads to the thank-you page.
 *
 * The function is mocked: nothing reaches NocoDB.
 */

import { test, expect } from '@playwright/test';

// On `localhost` the form fakes a success without sending anything: this name avoids that shortcut.
// Chromium resolves *.localhost to the local machine.
const PAGE = 'http://ootb.localhost:4322/appel-a-projets/';
const THANK_YOU = /\/merci-soumission\/?$/;

const FIELDS = {
  prenom: 'Prénom',
  nom: 'Exemple',
  ecole: 'École inventée',
  email: 'enseignant@example.org',
  Title: 'Projet inventé',
  Objectifs: 'Tester la soumission du formulaire.',
  Description: 'Une fiche inventée pour vérifier que la soumission fonctionne.',
  Competences: 'Lire, écrire et vérifier.',
};

test('a failed submission shows an error, then a retry sends the sheet', async ({ page }) => {
  const sent = [];
  await page.route('**/submit-pedagogical-sheet', (route) => {
    sent.push(route.request().postDataJSON());
    return sent.length === 1
      ? route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' })
      : route.fulfill({ json: { success: true } });
  });

  await page.goto(PAGE);
  const form = page.locator('#pedagogical-sheet-form');
  for (const [name, value] of Object.entries(FIELDS)) await form.locator(`[name="${name}"]`).fill(value);
  const type = form.locator('label:has([name="Type enseignement"])').first();
  const section = form.locator('label:has([name="Section"])').first();
  await type.click();
  await section.click();

  const submit = form.locator('#submit-button');
  await submit.click();
  await expect(form.locator('#statusMessage')).toContainText('Une erreur est survenue');
  await expect(page).toHaveURL(PAGE);
  await expect(form.locator('[name="Description"]')).toHaveValue(FIELDS.Description);

  const expected = {
    ...FIELDS,
    TypeEnseignement: [(await type.innerText()).trim()],
    Section: [(await section.innerText()).trim()],
    // The function silently drops a sheet when either of these is wrong
    Destinataire: 'Jeunes enfants',
    website: '',
  };
  await submit.click();
  await expect(page).toHaveURL(THANK_YOU);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject(expected);
});
