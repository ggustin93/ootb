/**
 * E2E Test: Pedagogical sheet submission and its backup
 *
 * If the function is unreachable or answers 5xx, the sheet goes to Netlify Forms.
 * A refusal (4xx) shows a message and never uses the backup.
 * If the backup fails too, the visitor reads an error and keeps the text.
 *
 * Both endpoints are mocked: nothing reaches NocoDB or Netlify Forms.
 */

import { test, expect } from '@playwright/test';

// On `localhost` the form fakes a success without sending anything: this name avoids that shortcut.
// Chromium resolves *.localhost to the local machine.
const PAGE = 'http://ootb.localhost:4322/appel-a-projets/';
const THANK_YOU = /\/merci-soumission\/?$/;
const REFUSAL = 'Le titre est trop court';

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

const answer = (status, contentType, body) => (route) => route.fulfill({ status, contentType, body });
const saved = answer(200, 'application/json', '{"success":true}');
const badGateway = answer(502, 'text/html', '<h1>Bad gateway</h1>');
const backupAccepts = answer(200, 'text/html', 'ok');

/** Mocks both endpoints and returns the data received by each one. */
async function mockEndpoints(page, { api, backup = backupAccepts }) {
  const received = { api: [], backup: [] };
  await page.route('**/submit-pedagogical-sheet', (route) => {
    received.api.push(route.request().postDataJSON());
    return api(route);
  });
  await page.route(THANK_YOU, (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    received.backup.push({
      contentType: route.request().headers()['content-type'],
      fields: Object.fromEntries(new URLSearchParams(route.request().postData())),
    });
    return backup(route);
  });
  return received;
}

/** Fills the form with two choices per group, sends it and returns the labels chosen. */
async function submitSheet(page, fields = FIELDS) {
  await page.goto(PAGE);
  const form = page.locator('#pedagogical-sheet-form');
  for (const [name, value] of Object.entries(fields)) await form.locator(`[name="${name}"]`).fill(value);
  const chosen = {};
  for (const [key, name] of [
    ['types', 'Type enseignement'],
    ['sections', 'Section'],
  ]) {
    const labels = form.locator(`label:has([name="${name}"])`);
    chosen[key] = [];
    for (const label of [labels.nth(0), labels.nth(1)]) {
      await label.click();
      chosen[key].push((await label.innerText()).trim());
    }
  }
  await form.locator('#submit-button').click();
  return chosen;
}

/** The visitor stays on the page, reads a message, keeps the text and can try again. */
async function expectError(page, message, fields = FIELDS) {
  const form = page.locator('#pedagogical-sheet-form');
  await expect(form.locator('#statusMessage')).toBeVisible();
  await expect(form.locator('#statusMessage')).toContainText(message);
  await expect(form.locator('#submit-button')).toBeEnabled();
  await expect(page).toHaveURL(PAGE);
  for (const [name, value] of Object.entries(fields)) await expect(form.locator(`[name="${name}"]`)).toHaveValue(value);
}

test.describe('Pedagogical sheet submission', () => {
  for (const [name, value] of [
    ['Title', 'Test '],
    ['nom', '  '],
    ['email', 'enseignant@ecole'],
  ]) {
    test(`silently rejected ${name} is flagged before submission and can be corrected`, async ({ page }) => {
      const received = await mockEndpoints(page, { api: saved });
      await submitSheet(page, { ...FIELDS, [name]: value });
      const form = page.locator('#pedagogical-sheet-form');
      await expect(form.locator(`[name="${name}"]:invalid`)).toBeVisible();
      await expect(form.locator('[name="Description"]')).toHaveValue(FIELDS.Description);
      expect(received).toEqual({ api: [], backup: [] });

      await form.locator(`[name="${name}"]`).fill(FIELDS[name]);
      await form.locator('#submit-button').click();
      await expect(page).toHaveURL(THANK_YOU);
      expect(received.api).toHaveLength(1);
      expect(received.api[0]).toMatchObject(FIELDS);
    });
  }

  test('a sheet exceeding 20 KiB in UTF-8 keeps all text and can be shortened and retried', async ({ page }) => {
    const received = await mockEndpoints(page, { api: badGateway });
    // Fewer than 20,480 characters but more than 20,480 bytes.
    const fields = { ...FIELDS, Description: 'Été à vélo. '.repeat(1400) };
    await submitSheet(page, fields);
    await expectError(page, 'trop volumineuse', fields);
    expect(received).toEqual({ api: [], backup: [] });

    const form = page.locator('#pedagogical-sheet-form');
    await form.locator('[name="Description"]').fill(FIELDS.Description);
    await form.locator('#submit-button').click();
    await expect(page).toHaveURL(THANK_YOU);
    expect(received.api).toHaveLength(1);
    expect(received.backup).toHaveLength(1);
    expect(received.backup[0].fields).toMatchObject(FIELDS);
  });

  test('a saved sheet leads to the thank-you page, without a backup copy', async ({ page }) => {
    const received = await mockEndpoints(page, { api: saved });
    const chosen = await submitSheet(page);
    await expect(page).toHaveURL(THANK_YOU);
    expect(received.api).toHaveLength(1);
    expect(received.api[0]).toMatchObject({
      ...FIELDS,
      TypeEnseignement: chosen.types,
      Section: chosen.sections,
      // The function silently drops a sheet when either of these is wrong
      Destinataire: 'Jeunes enfants',
      website: '',
    });
    expect(received.backup).toHaveLength(0);
  });

  for (const [name, api] of [
    ['is unreachable', (route) => route.abort()],
    ['answers 502', badGateway],
    ['answers 500 in JSON', answer(500, 'application/json', '{"success":false,"message":"Panne"}')],
  ]) {
    test(`the backup receives the sheet when the function ${name}`, async ({ page }) => {
      const received = await mockEndpoints(page, { api });
      const chosen = await submitSheet(page);
      await expect(page).toHaveURL(THANK_YOU);
      expect(received.backup).toHaveLength(1);
      expect(received.backup[0].contentType).toContain('application/x-www-form-urlencoded');
      expect(received.backup[0].fields).toMatchObject({
        'form-name': 'fiche-pedagogique',
        ...FIELDS,
        // One value per field name: several choices are joined
        'Type enseignement': chosen.types.join(', '),
        Section: chosen.sections.join(', '),
        Destinataire: 'Jeunes enfants',
        website: '',
      });
    });
  }

  for (const [name, api, message] of [
    [
      '400 with a message',
      answer(400, 'application/json', JSON.stringify({ success: false, message: REFUSAL })),
      REFUSAL,
    ],
    ['429 in plain text', answer(429, 'text/plain', 'Too many requests'), 'Réessayez dans une minute'],
    ['400 without JSON', answer(400, 'text/html', '<h1>Bad request</h1>'), 'Une erreur est survenue'],
  ]) {
    test(`a refusal shows an error and skips the backup: ${name}`, async ({ page }) => {
      const received = await mockEndpoints(page, { api });
      await submitSheet(page);
      await expectError(page, message);
      expect(received.backup).toHaveLength(0);
    });
  }

  test('the visitor sees an error and keeps the text when the backup fails too', async ({ page }) => {
    const received = await mockEndpoints(page, { api: badGateway, backup: (route) => route.abort() });
    await submitSheet(page);
    await expectError(page, "n'a pas pu être envoyée");
    expect(received.backup).toHaveLength(1);
  });

  test('the visitor sees an error when the backup answers an error', async ({ page }) => {
    const received = await mockEndpoints(page, { api: badGateway, backup: answer(404, 'text/html', 'Not found') });
    await submitSheet(page);
    await expectError(page, "n'a pas pu être envoyée");
    expect(received.backup).toHaveLength(1);
  });
});
