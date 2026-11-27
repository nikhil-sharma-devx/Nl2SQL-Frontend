import { test, expect, type Page } from '@playwright/test';

/** Team invitations end to end against a stubbed API (no backend needed). */

const user = {
  id: '00000000-0000-0000-0000-0000000000b2',
  email: 'bob@example.com',
  full_name: 'Bob',
  auth_provider: 'local',
  created_at: '2026-01-01T00:00:00Z',
  is_admin: false,
};
const invitation = {
  id: 'inv-1',
  workspace_id: 'w1',
  workspace_name: 'Revenue Ops',
  role: 'editor',
  invitee_user_id: user.id,
  invitee_email: user.email,
  invitee_name: 'Bob',
  invited_by_email: 'alice@example.com',
  created_at: '2026-11-27T00:00:00Z',
};
const workspace = {
  id: 'w1',
  name: 'Revenue Ops',
  role: 'editor',
  member_count: 2,
  shared_connection_count: 1,
  created_at: '2026-11-27T00:00:00Z',
};

const b64url = (obj: object) =>
  Buffer.from(JSON.stringify(obj)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const fakeJwt = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
  sub: user.id,
  exp: Math.floor(Date.now() / 1000) + 365 * 24 * 3600,
})}.signature`;
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function stub(page: Page, calls: string[]) {
  let pending = [invitation];
  let joined = false;
  await page.addInitScript(
    ([token, u]) => {
      localStorage.setItem('nl2sql_token', token);
      localStorage.setItem('nl2sql_user', u);
    },
    [fakeJwt, JSON.stringify(user)] as const,
  );
  await page.route('**/api/v1/**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/auth/me') return route.fulfill(json(user));
    if (path === '/sessions') return route.fulfill(json({ sessions: [], total: 0, limit: 50, offset: 0 }));
    if (path === '/workspaces/invitations') return route.fulfill(json(pending));
    if (path === '/workspaces/invitations/inv-1/accept' && req.method() === 'POST') {
      calls.push('accept');
      pending = [];
      joined = true;
      return route.fulfill(json(workspace));
    }
    if (path === '/workspaces/invitations/inv-1/decline' && req.method() === 'POST') {
      calls.push('decline');
      pending = [];
      return route.fulfill({ status: 204, body: '' });
    }
    if (path === '/workspaces') return route.fulfill(json(joined ? [workspace] : []));
    if (path === '/workspaces/w1')
      return route.fulfill(
        json({ ...workspace, members: [], connections: [], pending_invitations: [] }),
      );
    if (path === '/workspaces/w1/glossary') return route.fulfill(json([]));
    return route.fulfill(json({ detail: 'Not found' }, 404));
  });
}

test('an invitation notifies, then can be accepted on the Team page', async ({ page, isMobile }) => {
  const calls: string[] = [];
  await stub(page, calls);
  await page.goto('/');

  // Notification: toast on arrival + badge in the nav.
  await expect(page.getByText("You're invited to join “Revenue Ops”")).toBeVisible();
  if (isMobile) await page.getByRole('button', { name: 'Open sidebar' }).click();
  const nav = page.getByRole('navigation').first();
  await nav.getByRole('button', { name: 'More' }).click();
  await expect(nav.getByLabel('1 pending invitation')).toBeVisible();

  await page.goto('/team');
  const panel = page.getByRole('region', { name: /Invitations for you/ });
  await expect(panel.getByText('alice@example.com invited you as editor')).toBeVisible();
  await panel.getByRole('button', { name: 'Accept' }).click();

  expect(calls).toEqual(['accept']);
  await expect(page.getByText('You joined “Revenue Ops”')).toBeVisible();
  await expect(panel).toHaveCount(0);
});

test('declining removes the invitation without joining', async ({ page }) => {
  const calls: string[] = [];
  await stub(page, calls);
  await page.goto('/team');
  await page.getByRole('region', { name: /Invitations for you/ }).getByRole('button', { name: 'Decline' }).click();
  expect(calls).toEqual(['decline']);
  await expect(page.getByRole('region', { name: /Invitations for you/ })).toHaveCount(0);
  await expect(page.getByText('No workspaces yet')).toBeVisible();
});

test('non-admins are redirected away from /admin', async ({ page }) => {
  await stub(page, []);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/$/);
});
