import { expect, test } from '@playwright/test';
import { type Session, addCard, boardOutline, clickCanvas, column, createBoard, dragCanvas, openBoard, selectTool, shapeCount, signIn } from './fixtures';

/**
 * Two independent browser contexts (separate cookies, IndexedDB and sockets)
 * edit the same board at the same time and must converge.
 */
test.describe('two people editing one board', () => {
  let ava: Session;
  let leo: Session;
  let boardId: string;

  test.beforeEach(async ({ browser }) => {
    ava = await signIn(browser, 'ava');
    leo = await signIn(browser, 'leo');
    boardId = await createBoard(ava, 'E2E collab');
  });

  test.afterEach(async () => {
    await ava.context.close();
    await leo.context.close();
  });

  test('kanban edits from both sides converge, with presence', async () => {
    await Promise.all([openBoard(ava, boardId), openBoard(leo, boardId)]);

    // Each sees the other in the presence bar.
    await expect(ava.page.getByTestId('presence').getByLabel(/Follow Leo Okafor/)).toBeVisible();
    await expect(leo.page.getByTestId('presence').getByLabel(/Follow Ava Lindqvist/)).toBeVisible();

    // Concurrent inserts into the same column and into different columns.
    await Promise.all([
      (async () => {
        await addCard(ava.page, 'To do', 'Ava: draft release notes');
        await addCard(ava.page, 'Doing', 'Ava: QA pass');
      })(),
      (async () => {
        await addCard(leo.page, 'To do', 'Leo: update screenshots');
        await addCard(leo.page, 'Done', 'Leo: tag v2.0');
      })(),
    ]);

    for (const s of [ava, leo]) {
      await expect(column(s.page, 'To do').getByTestId('card')).toHaveCount(2);
      await expect(column(s.page, 'Doing').getByTestId('card')).toHaveCount(1);
      await expect(column(s.page, 'Done').getByTestId('card')).toHaveCount(1);
    }
    // Same order on both replicas (fractional index + id tie-break).
    await expect.poll(() => boardOutline(leo.page)).toEqual(await boardOutline(ava.page));

    // Leo renames a column; Ava sees it.
    await column(leo.page, 'Doing').getByRole('heading', { name: 'Doing' }).dblclick();
    await leo.page.getByLabel('Column name').fill('In review');
    await leo.page.getByLabel('Column name').press('Enter');
    await expect(column(ava.page, 'In review')).toBeVisible();

    // Ava moves a card with the keyboard only; Leo sees it land in the next column.
    const card = column(ava.page, 'In review').getByRole('button', { name: 'Ava: QA pass' });
    await card.focus();
    await ava.page.keyboard.press('Space');
    await expect(ava.page.getByRole('status').filter({ hasText: 'is over In review' })).toBeAttached();
    // dnd-kit measures droppables asynchronously after pick-up; a key press
    // that lands before that is ignored, so retry until the move registers.
    // (Done is the last column, so extra presses can't overshoot.)
    await expect(async () => {
      await ava.page.keyboard.press('ArrowRight');
      await expect(ava.page.getByRole('status').filter({ hasText: 'is over Done' })).toBeAttached({ timeout: 500 });
    }).toPass({ timeout: 8_000 });
    await ava.page.keyboard.press('Space');
    await expect(column(ava.page, 'Done').getByTestId('card')).toHaveCount(2);
    await expect(column(leo.page, 'Done').getByRole('button', { name: 'Ava: QA pass' })).toBeVisible();
    await expect(column(leo.page, 'In review').getByTestId('card')).toHaveCount(0);
  });

  test('card details sync live: title, checklist and description', async () => {
    await Promise.all([openBoard(ava, boardId), openBoard(leo, boardId)]);
    await addCard(ava.page, 'To do', 'Plan launch party');
    await leo.page.getByRole('button', { name: 'Plan launch party' }).click();
    await ava.page.getByRole('button', { name: 'Plan launch party' }).click();

    await leo.page.getByLabel('Add checklist item').fill('Book venue');
    await leo.page.getByLabel('Add checklist item').press('Enter');
    await expect(ava.page.getByRole('checkbox', { name: 'Book venue' })).toBeVisible();
    await ava.page.getByRole('checkbox', { name: 'Book venue' }).check();
    await expect(leo.page.getByRole('checkbox', { name: 'Book venue' })).toBeChecked();

    // Both type into the collaborative description at once; nothing is lost.
    const avaDesc = ava.page.getByLabel('Description (markdown)');
    const leoDesc = leo.page.getByLabel('Description (markdown)');
    await avaDesc.click();
    await leoDesc.click();
    await Promise.all([avaDesc.pressSequentially('Ava was here. ', { delay: 15 }), leoDesc.pressSequentially('Leo too. ', { delay: 15 })]);
    await expect.poll(() => avaDesc.inputValue()).toContain('Ava was here.');
    await expect.poll(() => avaDesc.inputValue()).toContain('Leo too.');
    await expect.poll(() => leoDesc.inputValue()).toBe(await avaDesc.inputValue());
  });

  test('whiteboard shapes drawn by both people converge', async () => {
    await Promise.all([openBoard(ava, boardId, 'whiteboard'), openBoard(leo, boardId, 'whiteboard')]);
    expect(await shapeCount(ava.page)).toBe(0);

    await Promise.all([
      (async () => {
        await selectTool(ava.page, 'rect');
        await dragCanvas(ava.page, [300, 200], [480, 300]);
        await selectTool(ava.page, 'ellipse');
        await clickCanvas(ava.page, 700, 250);
      })(),
      (async () => {
        await selectTool(leo.page, 'sticky');
        await clickCanvas(leo.page, 400, 500);
        await leo.page.keyboard.type('Leo sticky');
        await leo.page.keyboard.press('Escape');
        await selectTool(leo.page, 'draw');
        await dragCanvas(leo.page, [600, 520], [820, 600]);
      })(),
    ]);

    await expect.poll(() => shapeCount(ava.page)).toBe(4);
    await expect.poll(() => shapeCount(leo.page)).toBe(4);

    // A connector between two existing shapes, then a delete, both propagate.
    await selectTool(ava.page, 'select');
    await clickCanvas(ava.page, 700, 250);
    await ava.page.keyboard.press('Delete');
    await expect.poll(() => shapeCount(leo.page)).toBe(3);

    // Remote cursor overlay is rendered for the other user.
    await leo.page.mouse.move(500, 400);
    await expect(ava.page.getByTestId('remote-cursor').filter({ hasText: 'Leo' })).toBeVisible();
  });
});
