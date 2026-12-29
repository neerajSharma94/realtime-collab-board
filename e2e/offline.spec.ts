import { expect, test } from '@playwright/test';
import { addCard, boardOutline, column, createBoard, openBoard, signIn } from './fixtures';

test('edits made offline merge with concurrent online edits on reconnect', async ({ browser }) => {
  const ava = await signIn(browser, 'ava');
  const leo = await signIn(browser, 'leo');
  const boardId = await createBoard(ava, 'E2E offline');
  await Promise.all([openBoard(ava, boardId), openBoard(leo, boardId)]);
  const status = ava.page.getByTestId('connection-status');

  // Ava goes offline: the socket is closed and the browser loses its network.
  await status.click();
  await ava.page.getByRole('menuitem', { name: 'Work offline' }).click();
  await ava.context.setOffline(true);
  await expect(status).toHaveAttribute('data-status', 'offline');

  // Both keep working on the same board, including the same column.
  await addCard(ava.page, 'To do', 'Offline: write on the plane');
  await addCard(ava.page, 'Done', 'Offline: finished draft');
  await column(ava.page, 'Doing').getByRole('heading', { name: 'Doing' }).dblclick();
  await ava.page.getByLabel('Column name').fill('Doing (renamed offline)');
  await ava.page.getByLabel('Column name').press('Enter');
  await expect(status).toContainText('edits saved locally');

  await addCard(leo.page, 'To do', 'Online: meanwhile at the office');
  await addCard(leo.page, 'Doing', 'Online: pairing session');

  // Nothing leaked while offline.
  await expect(column(leo.page, 'To do').getByTestId('card')).toHaveCount(1);
  await expect(column(ava.page, 'To do').getByTestId('card')).toHaveCount(1);

  // Back online: the state-vector handshake exchanges exactly the missing updates.
  await ava.context.setOffline(false);
  await status.click();
  await ava.page.getByRole('menuitem', { name: 'Go back online' }).click();
  await expect(status).toHaveAttribute('data-status', 'live', { timeout: 15_000 });

  for (const s of [ava, leo]) {
    await expect(column(s.page, 'To do').getByTestId('card')).toHaveCount(2);
    await expect(column(s.page, 'Doing (renamed offline)').getByRole('button', { name: 'Online: pairing session' })).toBeVisible();
    await expect(column(s.page, 'Done').getByRole('button', { name: 'Offline: finished draft' })).toBeVisible();
  }
  await expect.poll(() => boardOutline(leo.page)).toEqual(await boardOutline(ava.page));

  // The merged state was persisted: a fresh load from the server matches.
  await leo.page.reload();
  await expect(column(leo.page, 'To do').getByTestId('card')).toHaveCount(2);

  await ava.context.close();
  await leo.context.close();
});
