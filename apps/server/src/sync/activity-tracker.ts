import * as Y from 'yjs';
import { getCardsMap, getColumnsMap, readCard } from '@corkloom/shared';
import type { ActivityRecorder } from '../services/activity.js';

/**
 * Derives a human-readable activity feed from raw CRDT changes.
 *
 * Only transactions whose origin is an authenticated client connection on
 * this instance are attributed (relayed Redis updates are attributed by the
 * instance that received them), so each change is recorded exactly once and
 * the actor can't be spoofed by the client.
 */
export function trackActivity(
  doc: Y.Doc,
  boardId: string,
  recorder: ActivityRecorder,
  actorOf: (origin: unknown) => string | null,
): () => void {
  const cards = getCardsMap(doc);
  const columns = getColumnsMap(doc);
  // Titles of known cards/columns so deletions can be described.
  const cardTitles = new Map<string, string>();
  const columnTitles = new Map<string, string>();
  const refresh = () => {
    cards.forEach((m, id) => cardTitles.set(id, readCard(m).title));
    columns.forEach((m, id) => columnTitles.set(id, String(m.get('title') ?? '')));
  };
  refresh();

  const columnName = (id: string) => columnTitles.get(id) ?? String(columns.get(id)?.get('title') ?? 'a column');

  const onCards = (events: Y.YEvent<Y.AbstractType<unknown>>[], tr: Y.Transaction) => {
    const actorId = actorOf(tr.origin);
    if (!actorId) {
      if (tr.origin !== null) refresh();
      return;
    }
    for (const event of events) {
      if (event.target === cards) {
        for (const [cardId, change] of event.changes.keys) {
          if (change.action === 'add') {
            const m = cards.get(cardId);
            const card = m ? readCard(m) : null;
            const title = card?.title ?? '';
            cardTitles.set(cardId, title);
            recorder.record(
              { boardId, actorId, type: 'card.created', payload: { cardId, title, column: columnName(card?.columnId ?? '') } },
              `card:${cardId}`,
            );
          } else if (change.action === 'delete') {
            recorder.record(
              { boardId, actorId, type: 'card.deleted', payload: { cardId, title: cardTitles.get(cardId) ?? 'a card' } },
              `card:${cardId}`,
            );
            cardTitles.delete(cardId);
          }
        }
      } else if (event.path.length === 1 && event instanceof Y.YMapEvent) {
        const cardId = String(event.path[0]);
        const m = cards.get(cardId);
        if (!m) continue;
        const card = readCard(m);
        const pos = event.changes.keys.get('position');
        if (pos?.action === 'update') {
          const fromId = (pos.oldValue as { columnId?: string } | undefined)?.columnId ?? '';
          if (fromId !== card.columnId) {
            recorder.record(
              {
                boardId,
                actorId,
                type: 'card.moved',
                payload: { cardId, title: card.title, from: columnName(fromId), fromId, to: columnName(card.columnId), toId: card.columnId },
              },
              `move:${cardId}`,
            );
          }
        }
        const title = event.changes.keys.get('title');
        if (title?.action === 'update') {
          recorder.record(
            { boardId, actorId, type: 'card.renamed', payload: { cardId, title: card.title, oldTitle: String(title.oldValue ?? '') } },
            `card:${cardId}`,
          );
          cardTitles.set(cardId, card.title);
        }
      }
    }
  };

  const onColumns = (events: Y.YEvent<Y.AbstractType<unknown>>[], tr: Y.Transaction) => {
    const actorId = actorOf(tr.origin);
    for (const event of events) {
      if (event.target !== columns) {
        if (event.path.length === 1) {
          const id = String(event.path[0]);
          columnTitles.set(id, String(columns.get(id)?.get('title') ?? ''));
        }
        continue;
      }
      for (const [columnId, change] of event.changes.keys) {
        if (change.action === 'add') {
          const title = String(columns.get(columnId)?.get('title') ?? '');
          columnTitles.set(columnId, title);
          if (actorId) recorder.record({ boardId, actorId, type: 'column.created', payload: { columnId, title } });
        } else if (change.action === 'delete') {
          if (actorId) recorder.record({ boardId, actorId, type: 'column.deleted', payload: { columnId, title: columnTitles.get(columnId) ?? '' } });
          columnTitles.delete(columnId);
        }
      }
    }
  };

  cards.observeDeep(onCards);
  columns.observeDeep(onColumns);
  return () => {
    cards.unobserveDeep(onCards);
    columns.unobserveDeep(onColumns);
  };
}
