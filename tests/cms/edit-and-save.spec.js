/**
 * E2E Test: Edit and save in the CMS (TinaCMS)
 *
 * Changes one field of the contact page in the admin, saves, and checks the file on disk.
 * Local mode only, other hosts blocked: nothing reaches TinaCloud or GitHub. The file is always restored.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const FILE = 'src/content/contact/index.json';
const TITLE = 'Titre modifié par le test';
const original = readFileSync(FILE, 'utf8');

test.afterEach(() => writeFileSync(FILE, original));

test('an edit saved in the admin changes that field only', async ({ page }) => {
  await page.route(
    (url) => url.hostname !== 'localhost',
    (route) => route.abort()
  );
  await page.goto('http://localhost:4001/admin/index.html#/collections/edit/contact/index');

  // Stops here in cloud mode, before any edit
  await expect(page.getByText('You are in local mode').first()).toBeVisible();
  await page.getByRole('button', { name: 'Enter Edit Mode' }).click();

  await page.getByText('Section Hero').click();
  await page.locator('input[name="hero.title"]').fill(TITLE);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Document updated!')).toBeVisible();

  const expected = JSON.parse(original);
  expected.hero.title = TITLE;
  expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(expected);
});
