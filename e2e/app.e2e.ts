import AxeBuilder from '@axe-core/playwright';
import { Page, expect, test } from '@playwright/test';
import { fakeApi } from './fixtures';

async function axe(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test.beforeEach(async ({ page }) => {
  await fakeApi(page);
});

test('search finds a station and opens its live board', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Live departures across Switzerland');
  await page.getByLabel('Search a station or stop').fill('Bern');
  const results = page.locator('.stop-list');
  await expect(results.getByRole('link')).toHaveCount(2);
  await results.getByRole('link', { name: /^Bern\b/ }).first().click();

  await expect(page).toHaveURL(/\/station\/8507000$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bern');
  await expect(page).toHaveTitle(/^Bern: /);
  const departures = page.getByRole('region', { name: 'Departures from Bern' });
  await expect(departures.locator('tbody tr')).toHaveCount(4);
  await expect(departures).toContainText('IR55');
  await expect(departures).toContainText('4 min late');
});

test('the type filter shows only trams', async ({ page }) => {
  await page.goto('./station/8503000');
  const departures = page.getByRole('region', { name: 'Departures from Zürich HB' });
  await expect(departures.locator('tbody tr')).toHaveCount(4);
  await page.getByRole('button', { name: 'Tram', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Tram', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(departures.locator('tbody tr')).toHaveCount(1);
  await expect(departures).toContainText('Auzelg');
});

test('an unknown station says so and links back to the search', async ({ page }) => {
  await page.goto('./station/1');
  await expect(page.getByText('This station was not found.')).toBeVisible();
  await page.getByRole('link', { name: 'Back to search' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Live departures across Switzerland');
});

test('an unknown address shows the not-found page', async ({ page }) => {
  await page.goto('./no/such/page');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
});

test('a failed search says so and offers to try again', async ({ page }) => {
  await page.unrouteAll();
  await fakeApi(page, { failSearch: true });
  await page.goto('./');
  await page.getByLabel('Search a station or stop').fill('Bern');
  await expect(page.getByRole('alert')).toContainText('did not answer');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('switching to German translates the page and remembers the choice', async ({ page }) => {
  await page.goto('./');
  await page.getByLabel('Language').selectOption('de');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Live-Abfahrten in der ganzen Schweiz');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Live-Abfahrten in der ganzen Schweiz');
});

for (const theme of ['light', 'dark'] as const) {
  test(`no accessibility violations in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript(t => localStorage.setItem('theme', t), theme);
    await page.goto('./');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(page.getByRole('region', { name: /Departures from/ }).locator('tbody tr').first()).toBeVisible();
    await axe(page);

    await page.goto('./station/8503000');
    await expect(page.getByRole('region', { name: 'Departures from Zürich HB' }).locator('tbody tr')).toHaveCount(4);
    await axe(page);
  });
}
