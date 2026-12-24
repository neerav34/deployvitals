import { expect, test } from '@playwright/test';

// Full user journey in a real browser: sign up -> create site -> beacon from the site -> dashboard shows it -> settings.
test('sign up, add a site, receive real data, share it publicly', async ({ page, browser }) => {
  const email = `e2e-${Date.now()}@test.invalid`;

  await page.goto('/sites');
  await expect(page).toHaveURL(/\/login$/); // signed-out users are sent to login

  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Your sites' })).toBeVisible();
  await expect(page.getByText('No sites yet')).toBeVisible();

  // Invalid origin -> server-side validation message, no navigation
  await page.getByLabel('Name').fill('E2E Shop');
  await page.getByLabel('Allowed origins').fill('not-a-url');
  await page.getByRole('button', { name: 'Create site' }).click();
  await expect(page.locator('p.error[role=alert]')).toContainText('http(s) origin');

  await page.getByLabel('Allowed origins').fill('http://localhost:3100');
  await page.getByRole('button', { name: 'Create site' }).click();
  await expect(page.getByRole('heading', { name: 'No data yet' })).toBeVisible();
  const siteUrl = page.url();
  const key = (await page.locator('pre').first().textContent())!.match(/dv_[A-Za-z0-9]{22}/)![0];

  // A visitor views the instrumented page in another tab and leaves it.
  const visitor = await page.context().newPage();
  await visitor.goto(`/demo?site=${key}&release=r1`);
  await visitor.click('#slow-button');
  await visitor.waitForTimeout(300);
  await visitor.close({ runBeforeUnload: true });

  // The empty state polls and switches to the dashboard by itself.
  await expect(page.getByRole('heading', { name: /LCP p75 over time/ })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('link', { name: /^INP/ }).click();
  await expect(page.getByRole('row', { name: /\/demo/ })).toBeVisible();

  await page.getByRole('link', { name: 'Compare releases' }).click();
  await expect(page.getByText('Only one release so far: r1.')).toBeVisible();

  // Private by default: an anonymous visitor gets the not-found page.
  const anon = await browser.newContext();
  const anonPage = await anon.newPage();
  await anonPage.goto(siteUrl);
  await expect(anonPage.getByRole('heading', { name: 'Not found' })).toBeVisible();

  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel(/Public dashboard/).check();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');

  await anonPage.reload();
  await expect(anonPage.getByText('read-only')).toBeVisible();
  await expect(anonPage.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await anon.close();
});
