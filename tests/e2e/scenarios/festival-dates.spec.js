/**
 * E2E Test: Festival Dates Centralization
 *
 * Verifies that festival dates are correctly loaded from TinaCMS:
 * - Hero section displays correct dates
 * - Day filters show correct day/date combinations
 * - Dates are calculated correctly with timezone handling
 *
 * Best Practices Applied:
 * - Web-first assertions with auto-waiting (toBeVisible, toHaveAttribute)
 * - Locator.waitFor() instead of waitForTimeout
 * - No console.log in tests
 *
 * @see https://playwright.dev/docs/best-practices
 * Created by Claude Code quality-engineer agent
 */

import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// Les dates changent chaque année dans l'admin : les valeurs attendues en viennent aussi.
const { festivalDates, hero } = JSON.parse(readFileSync('src/content/festival/tina/index.json', 'utf8'));
// Lues directement dans la date saisie (« 2027-09-30T12:00:00.000Z »), sans conversion de fuseau horaire.
const festivalDays = festivalDates.map(({ date }) => {
  const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'UTC' }).format(new Date(date));
  return {
    name: weekday.charAt(0).toUpperCase() + weekday.slice(1),
    date: `${date.slice(8, 10)}/${date.slice(5, 7)}`,
  };
});
const editionYear = festivalDates[0].date.slice(0, 4);

test.describe('Festival Dates Centralization', () => {
  test('Festival hero displays the dates from TinaCMS', async ({ page }) => {
    await page.goto('/festival/');

    // Web-first assertions with auto-waiting - use .first() to avoid strict mode violations
    await expect(page.getByText(hero.date).first()).toBeVisible();
    await expect(page.getByText('La Sucrerie').first()).toBeVisible();
  });

  test('Day filters display correct dates from TinaCMS', async ({ page }) => {
    await page.goto('/festival/');

    // Wait for programme section using locator.waitFor() - best practice
    const programmeSection = page.locator('#programme');
    await programmeSection.waitFor({ state: 'visible', timeout: 10000 });
    await programmeSection.scrollIntoViewIfNeeded();

    // Web-first assertions for date format (DD/MM) - target visible button elements
    for (const day of festivalDays) {
      await expect(page.locator('button').getByText(day.date).first()).toBeVisible();
      await expect(page.locator('button').getByText(day.name).first()).toBeVisible();
    }
  });

  test('Day filter buttons are functional', async ({ page }) => {
    await page.goto('/festival/');

    // Wait for programme section properly
    const programmeSection = page.locator('#programme');
    await programmeSection.waitFor({ state: 'visible', timeout: 10000 });
    await programmeSection.scrollIntoViewIfNeeded();

    // Locate and click the first day filter button
    const firstDayButton = page
      .locator('button')
      .filter({ hasText: new RegExp(`${festivalDays[0].name}.*${festivalDays[0].date}`) })
      .first();
    await firstDayButton.waitFor({ state: 'visible' });
    await firstDayButton.click();

    // Wait for filter to be applied using web-first assertion
    // Check for active/selected state
    await expect(firstDayButton).toBeVisible();

    // Verify button has some indication of being selected
    // Use soft assertion to handle different implementation patterns
    const hasActiveClass = await firstDayButton.evaluate(
      (el) =>
        el.classList.contains('active') ||
        el.getAttribute('aria-pressed') === 'true' ||
        el.getAttribute('data-active') === 'true'
    );
    expect(hasActiveClass).toBeTruthy();
  });

  test('Festival dates are timezone-safe (Europe/Brussels)', async ({ page }) => {
    // Verifies timezone calculation is correct
    // Dates stored as T12:00:00.000Z (noon UTC) should display correctly
    // in Europe/Brussels timezone

    await page.goto('/festival/');

    // Wait for programme section
    const programmeSection = page.locator('#programme');
    await programmeSection.waitFor({ state: 'visible', timeout: 10000 });
    await programmeSection.scrollIntoViewIfNeeded();

    // A wrong timezone would shift every date by one day
    for (const day of festivalDays) {
      await expect(page.locator('button').getByText(day.date).first()).toBeVisible();
    }
  });

  test('Edition year is displayed correctly', async ({ page }) => {
    await page.goto('/festival/');

    // The year should appear in the hero section
    const yearText = page.getByText(editionYear);
    await expect(yearText.first()).toBeVisible();
  });
});
