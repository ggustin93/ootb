/**
 * E2E Test: Newsletter sign-up and its backup
 *
 * If the sign-up function is unreachable or answers 5xx, the validated data goes to Netlify Forms.
 * A refusal (4xx) shows a message and never uses the backup.
 *
 * Both endpoints are mocked: nothing reaches NocoDB, Brevo or Netlify Forms.
 */

import { test, expect } from '@playwright/test';

const EMAIL = 'visiteur@example.com';
const THANK_YOU = /\/merci-inscription\/?$/;
const REFUSAL = "L'adresse email est requise";

const answer = (status, contentType, body) => (route) => route.fulfill({ status, contentType, body });
const badGateway = answer(502, 'text/html', '<h1>Bad gateway</h1>');
const backupAccepts = answer(200, 'text/html', 'ok');

/** Mocks both endpoints and returns the data received by each one. */
async function mockEndpoints(page, { api, backup = backupAccepts }) {
  const received = { api: [], backup: [] };
  await page.route('**/api/submit-newsletter', (route) => {
    received.api.push(route.request().postDataJSON());
    return api(route);
  });
  await page.route(THANK_YOU, (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    received.backup.push(Object.fromEntries(new URLSearchParams(route.request().postData())));
    return backup(route);
  });
  return received;
}

async function signUp(page) {
  await page.goto('/');
  await page.locator('#newsletter-form input[name="email"]').fill(EMAIL);
  await page.locator('#privacy-policy').check();
  await page.locator('#newsletter-submit').click();
}

/** The visitor stays on the page, reads a message and can try again. */
async function expectError(page, message) {
  await expect(page.locator('#newsletter-status')).toBeVisible();
  await expect(page.locator('#newsletter-status')).toContainText(message);
  await expect(page.locator('#newsletter-submit')).toBeEnabled();
  await expect(page).not.toHaveURL(THANK_YOU);
}

const validated = { 'form-name': 'newsletter-homepage', email: EMAIL, 'privacy-policy': 'on' };

test.describe('Newsletter sign-up', () => {
  test('a saved sign-up leads to the thank-you page, without a backup copy', async ({ page }) => {
    const received = await mockEndpoints(page, { api: answer(200, 'application/json', '{"success":true}') });
    await signUp(page);
    await expect(page).toHaveURL(THANK_YOU);
    expect(received.api).toHaveLength(1);
    expect(received.api[0]).toMatchObject({ email: EMAIL, privacyAccepted: true });
    expect(received.backup).toHaveLength(0);
  });

  for (const [name, api] of [
    ['unreachable', (route) => route.abort()],
    ['answers 502', badGateway],
    ['answers 500 in JSON', answer(500, 'application/json', '{"success":false,"message":"Panne"}')],
  ]) {
    test(`the backup receives the sign-up when the function ${name}`, async ({ page }) => {
      const received = await mockEndpoints(page, { api });
      await signUp(page);
      await expect(page).toHaveURL(THANK_YOU);
      expect(received.backup).toHaveLength(1);
      expect(received.backup[0]).toMatchObject(validated);
    });
  }

  for (const [name, api, message] of [
    [
      '400 with a message',
      answer(400, 'application/json', JSON.stringify({ success: false, message: REFUSAL })),
      REFUSAL,
    ],
    ['429 in plain text', answer(429, 'text/plain', 'Too many requests'), 'Réessayez dans une minute'],
    ['400 with a null body', answer(400, 'application/json', 'null'), 'Une erreur est survenue'],
  ]) {
    test(`a refusal shows an error and skips the backup: ${name}`, async ({ page }) => {
      const received = await mockEndpoints(page, { api });
      await signUp(page);
      await expectError(page, message);
      expect(received.backup).toHaveLength(0);
    });
  }

  test('the visitor sees an error when the backup fails too', async ({ page }) => {
    const received = await mockEndpoints(page, { api: badGateway, backup: (route) => route.abort() });
    await signUp(page);
    await expectError(page, 'Une erreur est survenue');
    expect(received.backup).toHaveLength(1);
  });

  test('the backup uses the validated data, not later edits', async ({ page }) => {
    let fail;
    const edited = new Promise((resolve) => (fail = resolve));
    const received = await mockEndpoints(page, { api: async (route) => (await edited, badGateway(route)) });
    await signUp(page);
    await page.locator('#newsletter-form input[name="email"]').fill('autre@example.com');
    await page.locator('#privacy-policy').uncheck();
    fail();
    await expect(page).toHaveURL(THANK_YOU);
    expect(received.backup).toHaveLength(1);
    expect(received.backup[0]).toMatchObject(validated);
  });
});
