import { expect, test } from '@playwright/test';
import { addCard, column, createBoard, openBoard, signIn } from './fixtures';

test('viewers get a live, read-only board', async ({ browser }) => {
  const ava = await signIn(browser, 'ava');
  const sam = await signIn(browser, 'sam');
  const boardId = await createBoard(ava, 'E2E viewer');
  await Promise.all([openBoard(ava, boardId), openBoard(sam, boardId)]);

  await expect(sam.page.getByText(/viewing this board read-only/)).toBeVisible();
  await expect(sam.page.getByRole('button', { name: 'Add card' })).toHaveCount(0);

  // Live updates still arrive.
  await addCard(ava.page, 'To do', 'Visible to viewers');
  await expect(column(sam.page, 'To do').getByRole('button', { name: 'Visible to viewers' })).toBeVisible();

  // Even a doctored client can't write: the server drops sync updates from viewers.
  await sam.page.evaluate(() => {
    const session = (window as unknown as { __corkloom: { doc: { getMap(n: string): { set(k: string, v: unknown): void } } } }).__corkloom;
    session.doc.getMap('meta').set('hacked', true);
  });
  await ava.page.waitForTimeout(1000);
  const hacked = await ava.page.evaluate(() => (window as unknown as { __corkloom: { doc: { getMap(n: string): { get(k: string): unknown } } } }).__corkloom.doc.getMap('meta').get('hacked'));
  expect(hacked).toBeUndefined();

  await ava.context.close();
  await sam.context.close();
});

test('the API refuses access to boards outside your workspaces', async ({ browser }) => {
  const leo = await signIn(browser, 'leo');
  const ava = await signIn(browser, 'ava');
  // Leo's private sandbox workspace is not shared with Ava.
  const { workspaces } = (await (await leo.context.request.get('/api/workspaces')).json()) as { workspaces: { id: string; name: string }[] };
  const sandbox = workspaces.find((w) => w.name === "Leo's sandbox")!;
  const res = await leo.context.request.post(`/api/workspaces/${sandbox.id}/boards`, { data: { name: 'Private' } });
  const { board } = (await res.json()) as { board: { id: string } };

  expect((await ava.context.request.get(`/api/boards/${board.id}`)).status()).toBe(404);
  await ava.page.goto(`/b/${board.id}`);
  await expect(ava.page.getByText(/not found|doesn.t exist|no access/i).first()).toBeVisible();

  await leo.context.close();
  await ava.context.close();
});
