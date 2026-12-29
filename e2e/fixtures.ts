import { type Browser, type BrowserContext, type Page, expect } from '@playwright/test';

export const DEMO_PASSWORD = 'corkloom-demo';
export const USERS = {
  ava: { email: 'ava@example.com', name: 'Ava Lindqvist' },
  leo: { email: 'leo@example.com', name: 'Leo Okafor' },
  mia: { email: 'mia@example.com', name: 'Mia Tanaka' },
  sam: { email: 'sam@example.com', name: 'Sam Rivera' },
} as const;
export type DemoUser = keyof typeof USERS;

export interface Session {
  context: BrowserContext;
  page: Page;
}

/** A fresh browser context (separate cookies + IndexedDB) signed in via the API. */
export async function signIn(browser: Browser, user: DemoUser): Promise<Session> {
  const context = await browser.newContext();
  const res = await context.request.post('/api/auth/login', { data: { email: USERS[user].email, password: DEMO_PASSWORD } });
  expect(res.ok(), `login ${user}`).toBeTruthy();
  const page = await context.newPage();
  page.on('pageerror', (err) => {
    throw err;
  });
  return { context, page };
}

/** Creates a throwaway board in the seeded "Lumen Atlas" workspace so tests never share state. */
export async function createBoard(owner: Session, name: string, template = 'blank'): Promise<string> {
  const ws = await owner.context.request.get('/api/workspaces');
  const { workspaces } = (await ws.json()) as { workspaces: { id: string; name: string }[] };
  const workspace = workspaces.find((w) => w.name === 'Lumen Atlas');
  expect(workspace, 'seeded workspace').toBeTruthy();
  const res = await owner.context.request.post(`/api/workspaces/${workspace!.id}/boards`, {
    data: { name: `${name} ${Date.now().toString(36)}`, template },
  });
  expect(res.status()).toBe(201);
  const { board } = (await res.json()) as { board: { id: string } };
  return board.id;
}

export async function openBoard(s: Session, boardId: string, view: 'kanban' | 'whiteboard' = 'kanban'): Promise<void> {
  await s.page.goto(`/b/${boardId}${view === 'whiteboard' ? '?view=whiteboard' : ''}`);
  await expectLive(s.page);
}

export async function expectLive(page: Page): Promise<void> {
  await expect(page.getByTestId('connection-status')).toHaveAttribute('data-status', 'live', { timeout: 15_000 });
}

export function column(page: Page, title: string) {
  return page.getByRole('region', { name: `${title} column` });
}

export async function addCard(page: Page, columnTitle: string, title: string): Promise<void> {
  const col = column(page, columnTitle);
  await col.getByRole('button', { name: 'Add card' }).click();
  await col.getByLabel('New card title').fill(title);
  await col.getByLabel('New card title').press('Enter');
  await col.getByLabel('New card title').press('Escape');
}

/** Column titles in order, each with its card titles in order. */
export async function boardOutline(page: Page): Promise<string[]> {
  return page.getByTestId('column').evaluateAll((cols) =>
    cols.map((c) => {
      const title = (c.querySelector('input[aria-label="Column name"]') as HTMLInputElement | null)?.value ?? c.getAttribute('aria-label') ?? '';
      const cards = [...c.querySelectorAll('[data-testid="card"]')].map((el) => el.getAttribute('aria-label'));
      return `${title}: ${cards.join(' | ')}`;
    }),
  );
}

export async function shapeCount(page: Page): Promise<number> {
  return Number(await page.getByTestId('whiteboard-canvas').getAttribute('data-shapes'));
}

export async function selectTool(page: Page, tool: string): Promise<void> {
  await page.locator(`[data-tool="${tool}"]`).click();
}

/** Click on the canvas at a position relative to its top-left corner. */
export async function clickCanvas(page: Page, x: number, y: number): Promise<void> {
  const box = (await page.getByTestId('whiteboard-canvas').boundingBox())!;
  await page.mouse.click(box.x + x, box.y + y);
}

export async function dragCanvas(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const box = (await page.getByTestId('whiteboard-canvas').boundingBox())!;
  await page.mouse.move(box.x + from[0], box.y + from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + (from[0] + to[0]) / 2, box.y + (from[1] + to[1]) / 2, { steps: 4 });
  await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 4 });
  await page.mouse.up();
}
