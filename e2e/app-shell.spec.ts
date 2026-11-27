import { test, expect, type Page } from '@playwright/test';

const user = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'e2e@example.com',
  full_name: 'E2E User',
  auth_provider: 'local',
  created_at: '2026-01-01T00:00:00Z',
  is_admin: false,
};

const now = new Date().toISOString();
const sessions = [
  { id: 's1', title: 'Revenue by region', created_at: now, updated_at: now, message_count: 2 },
  { id: 's2', title: 'Active customers', created_at: now, updated_at: now, message_count: 1 },
];

const b64url = (obj: object) =>
  Buffer.from(JSON.stringify(obj)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** Unsigned JWT that the client only decodes for `exp` (far in the future). */
const fakeJwt = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
  sub: user.id,
  exp: Math.floor(Date.now() / 1000) + 365 * 24 * 3600,
})}.signature`;

const json = (body: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

async function stubSession(page: Page) {
  await page.addInitScript(
    ([token, u]) => {
      localStorage.setItem('nl2sql_token', token);
      localStorage.setItem('nl2sql_user', u);
    },
    [fakeJwt, JSON.stringify(user)] as const,
  );

  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill(json(user));
    if (path === '/sessions') return route.fulfill(json({ sessions, total: sessions.length, limit: 50, offset: 0 }));
    if (path === '/health' || path.startsWith('/health/')) return route.fulfill(json({ status: 'ok' }));
    if (path === '/workspaces') return route.fulfill(json([]));
    // Anything else is "not found" — must NOT log the user out (only a 401 would).
    return route.fulfill(json({ detail: 'Not found' }, 404));
  });
}

/** On mobile the sidebar is an off-canvas drawer; open it before using nav. */
async function openNav(page: Page, isMobile: boolean) {
  if (isMobile) await page.getByRole('button', { name: 'Open sidebar' }).click();
}

const headerTitle = (page: Page) => page.locator('header h2');

test.describe('app shell (stubbed session)', () => {
  let pageErrors: Error[];

  test.beforeEach(async ({ page }) => {
    pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err));
    await stubSession(page);
    await page.goto('/');
    await expect(headerTitle(page)).toHaveText('Home');
  });

  test.afterEach(() => {
    expect(pageErrors.map((e) => e.message)).toEqual([]);
  });

  test('restores the session and renders sidebar navigation', async ({ page, isMobile }) => {
    await expect(page).not.toHaveURL(/\/auth/);
    await openNav(page, isMobile);
    const nav = page.getByRole('navigation').first();
    for (const label of ['Home', 'Query', 'Schema', 'History']) {
      await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
    }
  });

  test('navigating Home → Query → History updates the header title', async ({ page, isMobile }) => {
    const nav = page.getByRole('navigation').first();

    await openNav(page, isMobile);
    await nav.getByRole('link', { name: 'Query', exact: true }).click();
    await expect(page).toHaveURL(/\/query$/);
    await expect(headerTitle(page)).toHaveText('Query Studio');

    await openNav(page, isMobile);
    await nav.getByRole('link', { name: 'History', exact: true }).click();
    await expect(page).toHaveURL(/\/history$/);
    await expect(headerTitle(page)).toHaveText('History');

    await openNav(page, isMobile);
    await nav.getByRole('link', { name: 'Home', exact: true }).click();
    await expect(headerTitle(page)).toHaveText('Home');

    // 404s from unstubbed endpoints must not have bounced us to sign-in.
    await expect(page).not.toHaveURL(/\/auth/);
  });

  test('theme switcher changes data-theme on <html>', async ({ page, isMobile }) => {
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'parchment');

    await openNav(page, isMobile);
    await page.getByRole('button', { name: /^Theme:/ }).click();
    await page.getByRole('menuitem', { name: /Dark/ }).click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(html).toHaveClass(/\bdark\b/);

    // The choice persists across a reload.
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'dark');
  });

  test('non-admins never see Training, and its URL redirects home', async ({ page, isMobile }) => {
    await openNav(page, isMobile);
    const nav = page.getByRole('navigation').first();
    await nav.getByRole('button', { name: 'More' }).click();
    await expect(nav.getByRole('link', { name: 'Team', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Training', exact: true })).toHaveCount(0);

    await page.goto('/training');
    await expect(page).toHaveURL(/\/$/);
    await expect(headerTitle(page)).toHaveText('Home');
  });

  test('Team page shows the empty state when you have no workspaces', async ({ page }) => {
    await page.goto('/team');
    await expect(headerTitle(page)).toHaveText('Team');
    await expect(page.getByText('No workspaces yet')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'New workspace name' })).toBeVisible();
  });
});
