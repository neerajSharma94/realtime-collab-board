import { type Page, expect, test as base } from '@playwright/test';
import { addCard, column, expectLive } from '../fixtures';

/**
 * Smoke tests for the static GitHub Pages demo (VITE_DEMO=1): no API server,
 * everything runs in the browser under the /realtime-collab-board/ base path.
 */
const BASE = '/realtime-collab-board/';
const LAUNCH = `${BASE}b/e4a1c9d2-6b3f-4e8a-a5c7-1d2b3c4e5f60`;

/** Fails a test on any console error or uncaught exception. Bots are off unless a test turns them on. */
const test = base.extend<{ errors: string[]; bots: boolean }>({
  bots: [false, { option: true }],
  errors: async ({ page, bots }, use) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    if (!bots) await page.context().addInitScript(() => localStorage.setItem('corkloom-demo:bots', 'off'));
    await use(errors);
    expect(errors, 'console errors').toEqual([]);
  },
});

async function openLaunch(page: Page, view: 'kanban' | 'whiteboard' = 'kanban') {
  await page.goto(view === 'whiteboard' ? `${LAUNCH}?view=whiteboard` : LAUNCH);
  await expectLive(page);
}

test('opens signed in on the seeded workspace, with the demo banner', async ({ page, errors: _ }) => {
  await page.goto(BASE);
  const banner = page.getByTestId('demo-banner');
  await expect(banner).toContainText('Live demo: runs entirely in your browser with sample data');
  await expect(banner.getByRole('link', { name: /Run the full stack/ })).toHaveAttribute('href', 'https://github.com/neerajSharma94/realtime-collab-board');
  await expect(page.getByRole('heading', { name: 'Ava' })).toBeVisible();
  for (const name of ['Launch v2.0', 'Q1 roadmap', 'Sprint 14 retro']) await expect(page.getByRole('link', { name: new RegExp(name) }).first()).toBeVisible();

  await page.getByRole('link', { name: /Launch v2.0/ }).first().click();
  await expect(page).toHaveURL(LAUNCH);
  await expectLive(page);
  await expect(column(page, 'In progress').getByRole('button', { name: 'Redesign booking checkout' })).toBeVisible();

  await page.getByRole('button', { name: 'Dismiss demo banner' }).click();
  await expect(banner).toBeHidden();
  await page.reload();
  await expectLive(page);
  await expect(banner).toBeHidden();
});

test('deep links work after a reload under the base path', async ({ page, errors: _ }) => {
  await openLaunch(page, 'whiteboard');
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
  await page.reload();
  await expectLive(page);
  await expect(page.getByTestId('whiteboard-canvas')).toHaveAttribute('data-shapes', /^[1-9]\d*$/);
  expect(Number(await page.getByTestId('whiteboard-canvas').getAttribute('data-shapes'))).toBeGreaterThan(10);
});

test('edits persist across reloads and sync live to a second tab', async ({ page, context, errors: _ }) => {
  await openLaunch(page);
  const second = await context.newPage();
  await openLaunch(second);

  await addCard(page, 'Backlog', 'Demo: written in tab one');
  await expect(column(second, 'Backlog').getByRole('button', { name: 'Demo: written in tab one' })).toBeVisible();
  await addCard(second, 'Ready', 'Demo: written in tab two');
  await expect(column(page, 'Ready').getByRole('button', { name: 'Demo: written in tab two' })).toBeVisible();

  // Presence between tabs: each sees the other.
  await expect(page.getByTestId('presence').getByRole('button', { name: /Follow Ava Lindqvist/ })).toBeVisible();

  await second.close();
  await page.reload();
  await expectLive(page);
  await expect(column(page, 'Backlog').getByRole('button', { name: 'Demo: written in tab one' })).toBeVisible();
  await expect(column(page, 'Ready').getByRole('button', { name: 'Demo: written in tab two' })).toBeVisible();
});

test('offline edits merge on reconnect and versions restore', async ({ page, context, errors: _ }) => {
  await openLaunch(page);
  const other = await context.newPage();
  await openLaunch(other);

  const status = page.getByTestId('connection-status');
  await status.click();
  await page.getByRole('menuitem', { name: 'Work offline' }).click();
  await expect(status).toHaveAttribute('data-status', 'offline');
  await addCard(page, 'Backlog', 'Demo: offline edit');
  await expect(status).toContainText('edits saved locally');
  await addCard(other, 'Review', 'Demo: online meanwhile');
  await expect(column(other, 'Backlog').getByRole('button', { name: 'Demo: offline edit' })).toHaveCount(0);

  await status.click();
  await page.getByRole('menuitem', { name: 'Go back online' }).click();
  await expectLive(page);
  for (const p of [page, other]) {
    await expect(column(p, 'Backlog').getByRole('button', { name: 'Demo: offline edit' })).toBeVisible();
    await expect(column(p, 'Review').getByRole('button', { name: 'Demo: online meanwhile' })).toBeVisible();
  }

  await page.getByRole('button', { name: 'Version history' }).click();
  await page.getByRole('button', { name: /Initial plan/ }).click();
  await page.getByRole('button', { name: 'Restore this version' }).click();
  await expect(page.getByText(/Restored “Initial plan”/)).toBeVisible();
  for (const p of [page, other]) await expect(p.getByRole('button', { name: 'Demo: offline edit' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Before restoring “Initial plan”/ })).toBeVisible();
});

test('comments, activity and the command palette work', async ({ page, errors: _ }) => {
  await openLaunch(page);
  await column(page, 'In progress').getByRole('button', { name: 'Redesign booking checkout' }).click();
  await expect(page.getByText('Looks good. Inline validation needs the card BIN lookup')).toBeVisible();
  await page.getByLabel('Comment on Redesign booking checkout').fill('@leo agreed, ship it on Thursday');
  await page.getByLabel('Comment on Redesign booking checkout').press('Control+Enter');
  await expect(page.getByText('agreed, ship it on Thursday')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Activity' }).click();
  await expect(page.getByTestId('activity-feed')).toContainText('commented on Redesign booking checkout');

  await page.keyboard.press('Control+k');
  await page.getByRole('option', { name: 'Switch to whiteboard' }).click();
  await expect(page).toHaveURL(/view=whiteboard/);
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
});

test.describe('with simulated teammates', () => {
  test.use({ bots: true });

  test('Leo and Mia show up in presence and on the whiteboard', async ({ page, errors: _ }) => {
    await openLaunch(page, 'whiteboard');
    const presence = page.getByTestId('presence');
    await expect(presence.getByRole('button', { name: /Follow Leo Okafor/ })).toBeVisible({ timeout: 15_000 });
    await expect(presence.getByRole('button', { name: /Follow Mia Tanaka/ })).toBeVisible();
    await expect(page.getByTestId('remote-cursor').first()).toBeVisible({ timeout: 15_000 });

    // Pausing them from the banner removes them.
    await page.getByRole('switch').click();
    await expect(presence.getByRole('button', { name: /Follow Leo Okafor/ })).toBeHidden();
  });

  test('a read-only viewer still sees them working live', async ({ page, errors: _ }) => {
    await openLaunch(page);
    await page.getByRole('button', { name: 'Switch demo person' }).click();
    await page.getByRole('menuitem', { name: /Sam Rivera/ }).click();
    await expectLive(page);
    await expect(page.getByText('You’re viewing this board read-only')).toBeVisible();
    await expect(page.getByTestId('presence').getByRole('button', { name: /Follow Mia Tanaka/ })).toBeVisible({ timeout: 15_000 });
  });
});

test('switching to the viewer makes boards read-only, and reset restores the sample data', async ({ page, errors: _ }) => {
  await openLaunch(page);
  await addCard(page, 'Backlog', 'Demo: before reset');

  await page.getByRole('button', { name: 'Switch demo person' }).click();
  await page.getByRole('menuitem', { name: /Sam Rivera/ }).click();
  await expectLive(page);
  await expect(page.getByText('You’re viewing this board read-only')).toBeVisible();
  await expect(column(page, 'Backlog').getByRole('button', { name: 'Add card' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset' }).click();
  await expectLive(page);
  await expect(column(page, 'Backlog').getByTestId('card')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Demo: before reset' })).toHaveCount(0);
});
