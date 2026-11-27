import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Unauthenticated: no backend is needed, but stub the API so nothing leaks out.
  await page.route('**/api/v1/**', (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: 'Not found' }) }),
  );
  await page.goto('/auth');
});

test('sign-in page renders', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Vectrix' })).toBeVisible();
  await expect(page.getByLabel('Work email')).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
});

test('unauthenticated deep link redirects to sign-in', async ({ page }) => {
  await page.goto('/history');
  await expect(page).toHaveURL(/\/auth\?redirect=%2Fhistory/);
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in to Vectrix' })).toBeVisible();
});

test('switches between sign-in, register and forgot-password modes', async ({ page }) => {
  const h1 = page.getByRole('heading', { level: 1 });

  await page.getByRole('button', { name: 'Create one' }).click();
  await expect(h1).toHaveText('Create your account');
  await expect(page.getByLabel('Confirm password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(h1).toHaveText('Sign in to Vectrix');

  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(h1).toHaveText('Reset your password');
  await expect(page.getByRole('button', { name: 'Send reset code' })).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(h1).toHaveText('Sign in to Vectrix');
});

test('product preview is shown on desktop and hidden on mobile', async ({ page, isMobile }) => {
  const preview = page.getByRole('figure', { name: 'Example: how Vectrix answers a question' });
  if (isMobile) {
    await expect(preview).toBeHidden();
  } else {
    await expect(preview).toBeVisible();
    await expect(preview.getByText('Top customers by revenue this year, with their region')).toBeVisible();
    await expect(preview.getByRole('cell', { name: 'Northwind Traders' })).toBeVisible();
  }
});
