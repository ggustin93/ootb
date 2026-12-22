/**
 * E2E Test: Contact form
 *
 * A refusal (4xx) shows a message, keeps what the visitor typed and never reaches Netlify Forms.
 * The validated message goes to Netlify Forms for both success and outages.
 *
 * Both endpoints are mocked: nothing reaches NocoDB or Netlify Forms.
 */

import { test, expect } from '@playwright/test';

const THANK_YOU = /\/merci-contact\/?$/;
const MESSAGE = 'Bonjour, ceci est un message inventé.';
const REFUSAL = 'Votre message est trop court : écrivez au moins 3 mots.';

const answer = (status, contentType, body) => (route) => route.fulfill({ status, contentType, body });

/** Mocks both endpoints and returns the data received by Netlify Forms. */
async function mockEndpoints(page, api, backup = answer(200, 'text/html', 'Merci')) {
  const forms = [];
  await page.route('**/api/submit-contact', api);
  await page.route(THANK_YOU, (route) => {
    if (route.request().method() === 'POST') {
      forms.push(Object.fromEntries(new URLSearchParams(route.request().postData())));
      return backup(route);
    }
    return route.fulfill({ status: 200, contentType: 'text/html', body: 'Merci' });
  });
  return forms;
}

async function send(page) {
  await page.goto('/contact/');
  await page.locator('#contact-form [name="name"]').fill('Visiteuse');
  await page.locator('#contact-form [name="email"]').fill('visiteuse@example.com');
  await page.locator('#contact-form [name="subject"]').fill('Question');
  await page.locator('#contact-form [name="message"]').fill(MESSAGE);
  await page.locator('#submit-button').click();
}

test.describe('Contact form', () => {
  for (const [name, api, message] of [
    ['400', answer(400, 'application/json', JSON.stringify({ success: false, message: REFUSAL })), REFUSAL],
    ['429 in plain text', answer(429, 'text/plain', 'Too many requests'), 'Réessayez dans une minute'],
    ['400 without JSON', answer(400, 'text/html', '<h1>Bad request</h1>'), 'Une erreur est survenue'],
  ]) {
    test(`a refusal shows a message and keeps the text: ${name}`, async ({ page }) => {
      const forms = await mockEndpoints(page, api);
      await send(page);
      await expect(page.locator('#formStatus')).toBeVisible();
      await expect(page.locator('#statusMessage')).toContainText(message);
      await expect(page.locator('#submit-button')).toBeEnabled();
      await expect(page.locator('#contact-form [name="message"]')).toHaveValue(MESSAGE);
      await expect(page).not.toHaveURL(THANK_YOU);
      expect(forms).toHaveLength(0);
    });
  }

  for (const [name, api] of [
    ['saves the message', answer(200, 'application/json', '{"success":true}')],
    ['is unreachable', (route) => route.abort()],
    ['answers 502 in HTML', answer(502, 'text/html', '<h1>Bad gateway</h1>')],
    ['answers 500 in JSON', answer(500, 'application/json', '{"success":false,"message":"Panne"}')],
  ]) {
    test(`Netlify Forms receives the message when the function ${name}`, async ({ page }) => {
      const forms = await mockEndpoints(page, api);
      await send(page);
      await expect(page).toHaveURL(THANK_YOU);
      expect(forms).toHaveLength(1);
      expect(forms[0]).toMatchObject({
        'form-name': 'contact',
        'bot-field': '',
        name: 'Visiteuse',
        email: 'visiteuse@example.com',
        subject: 'Question',
        message: MESSAGE,
      });
    });
  }

  test('the backup uses the validated contact details even if edited during the request', async ({ page }) => {
    const forms = await mockEndpoints(page, async (route) => {
      await page.locator('#contact-form [name="message"]').fill('Autre message en cours de rédaction.');
      await page.locator('#contact-form [name="email"]').fill('autre@example.com');
      return route.fulfill({ status: 500, body: 'Panne' });
    });
    await send(page);
    await expect(page).toHaveURL(THANK_YOU);
    expect(forms).toHaveLength(1);
    expect(forms[0]).toMatchObject({ email: 'visiteuse@example.com', message: MESSAGE });
  });

  for (const [name, api, backup, message] of [
    ['both services fail', answer(500, 'text/plain', 'Panne'), (route) => route.abort(), 'Réessayez'],
    ['the backup returns 503', (route) => route.abort(), answer(503, 'text/plain', 'Panne'), 'Réessayez'],
    [
      'only the notification fails',
      answer(200, 'application/json', '{"success":true}'),
      answer(503, 'text/plain', 'Panne'),
      'déjà été enregistré',
    ],
  ]) {
    test(`the visitor keeps the text and sees a warning when ${name}`, async ({ page }) => {
      const forms = await mockEndpoints(page, api, backup);
      await send(page);
      await expect(page.locator('#formStatus')).toBeVisible();
      await expect(page.locator('#statusMessage')).toContainText(message);
      await expect(page.locator('#submit-button')).toBeEnabled();
      await expect(page.locator('#contact-form [name="message"]')).toHaveValue(MESSAGE);
      await expect(page).toHaveURL(/\/contact\/$/);
      expect(forms).toHaveLength(1);
    });
  }
});
