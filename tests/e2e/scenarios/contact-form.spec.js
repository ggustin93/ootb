/**
 * E2E Test: Contact form
 *
 * A refusal (4xx) shows a message, keeps what the visitor typed and never reaches Netlify Forms.
 * The validated message goes to Netlify Forms for both success and outages.
 *
 * Both endpoints are mocked: nothing reaches NocoDB or Netlify Forms.
 */

import { test, expect } from '@playwright/test';

const THANK_YOU = /\/merci-contact\/$/;
const MESSAGE = 'Bonjour, ceci est un message inventé.';
const REFUSAL = 'Votre message est trop court : écrivez au moins 3 mots.';
const EXPECTED_FIELDS = {
  'form-name': 'contact',
  'bot-field': '',
  name: 'Visiteuse',
  email: 'visiteuse@example.com',
  subject: 'Question',
  message: MESSAGE,
};

const answer = (status, contentType, body) => (route) => route.fulfill({ status, contentType, body });

/** Mocks both endpoints and returns the data received by Netlify Forms. */
async function mockEndpoints(page, api, backup = answer(200, 'text/html', 'Merci')) {
  const forms = [];
  await page.route('**/api/submit-contact', api);
  await page.route(THANK_YOU, (route) => {
    if (route.request().method() === 'POST') {
      const request = route.request();
      forms.push({
        navigation: request.isNavigationRequest(),
        type: request.resourceType(),
        fields: Object.fromEntries(new URLSearchParams(request.postData())),
      });
      return backup(route);
    }
    return route.fulfill({ status: 200, contentType: 'text/html', body: 'Merci' });
  });
  return forms;
}

async function fillContact(page) {
  await page.goto('/contact/');
  await page.locator('#contact-form [name="name"]').fill('Visiteuse');
  await page.locator('#contact-form [name="email"]').fill('visiteuse@example.com');
  await page.locator('#contact-form [name="subject"]').fill('Question');
  await page.locator('#contact-form [name="message"]').fill(MESSAGE);
}

async function send(page) {
  await fillContact(page);
  await page.locator('#submit-button').click();
}

test.describe('Contact form', () => {
  test('a double click sends one message and disables the button until the response', async ({ page }) => {
    const { promise: pending, resolve: release } = Promise.withResolvers();
    let requests = 0;
    const forms = await mockEndpoints(page, async (route) => {
      requests++;
      await pending;
      return route.fulfill({ status: 200, json: { success: true } });
    });
    await fillContact(page);
    const button = page.locator('#submit-button');
    try {
      await button.dblclick();
      await expect(button).toBeDisabled();
    } finally {
      release();
    }
    await expect(page).toHaveURL(THANK_YOU);
    expect(requests).toBe(1);
    expect(forms).toHaveLength(1);
  });

  for (const [name, api, message] of [
    [
      '200 with a non-boolean success',
      answer(200, 'application/json', '{"success":"false"}'),
      'Une erreur est survenue',
    ],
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

  test('a saved message goes to Netlify Forms by native POST navigation', async ({ page }) => {
    const forms = await mockEndpoints(page, answer(200, 'application/json', '{"success":true}'));
    await send(page);
    await expect(page).toHaveURL(THANK_YOU);
    expect(forms).toHaveLength(1);
    expect(forms[0]).toMatchObject({
      navigation: true,
      type: 'document',
      fields: EXPECTED_FIELDS,
    });
  });

  for (const [name, api] of [
    ['is unreachable', (route) => route.abort()],
    ['answers 502 in HTML', answer(502, 'text/html', '<h1>Bad gateway</h1>')],
    ['answers 500 in JSON', answer(500, 'application/json', '{"success":false,"message":"Panne"}')],
  ]) {
    test(`Netlify Forms receives the message when the function ${name}`, async ({ page }) => {
      const forms = await mockEndpoints(page, api);
      await send(page);
      await expect(page).toHaveURL(THANK_YOU);
      expect(forms).toHaveLength(1);
      expect(forms[0]).toMatchObject({ navigation: false, type: 'fetch', fields: EXPECTED_FIELDS });
    });
  }

  for (const status of [200, 500]) {
    test(`Netlify receives the filled honeypot unchanged after ${status}`, async ({ page }) => {
      const forms = await mockEndpoints(page, (route) => route.fulfill({ status, json: { success: status === 200 } }));
      await fillContact(page);
      // Simulate a bot filling the hidden field. Netlify's filtering happens outside this test.
      await page.locator('#contact-form [name="bot-field"]').evaluate((input) => {
        input.value = 'robot';
      });
      await page.locator('#submit-button').click();
      await expect(page).toHaveURL(THANK_YOU);
      expect(forms).toHaveLength(1);
      expect(forms[0].fields['bot-field']).toBe('robot');
    });

    test(`edits during the request do not change the validated message after ${status}`, async ({ page }) => {
      const forms = await mockEndpoints(page, async (route) => {
        await page.locator('#contact-form [name="message"]').fill('Autre message en cours de rédaction.');
        await page.locator('#contact-form [name="email"]').fill('autre@example.com');
        return route.fulfill({ status, json: { success: status === 200 } });
      });
      await send(page);
      await expect(page).toHaveURL(THANK_YOU);
      expect(forms).toHaveLength(1);
      expect(forms[0].fields).toMatchObject({ email: 'visiteuse@example.com', message: MESSAGE });
    });
  }

  for (const [name, api, backup, message] of [
    ['both services fail', answer(500, 'text/plain', 'Panne'), (route) => route.abort(), 'Réessayez'],
    ['the backup returns 503', (route) => route.abort(), answer(503, 'text/plain', 'Panne'), 'Réessayez'],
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
