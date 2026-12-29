/**
 * Seeding and "Reset demo data". Both run under a Web Lock so several open
 * tabs never seed concurrently.
 */
import { PREFIX, hasDb } from './db';
import { emit } from './events';

const RESET_KEY = `${PREFIX}resetting`;
/** Preferences that survive "Reset demo data". */
const KEEP = new Set(['user', 'signed-out', 'bots', 'banner-dismissed'].map((k) => PREFIX + k));

/** Wipe every board database and stored row, then reload into a freshly seeded demo. */
export function resetDemo(): void {
  localStorage.setItem(RESET_KEY, '1');
  emit({ type: 'reset' });
  location.reload();
}

async function deleteDatabases(): Promise<void> {
  if (!('databases' in indexedDB)) return;
  const dbs = await indexedDB.databases();
  await Promise.all(
    dbs
      .map((d) => d.name ?? '')
      .filter((name) => name.startsWith('corkloom:') || name.startsWith(PREFIX))
      .map(
        // Resolve once the delete is queued; if another tab still has the database
        // open, IndexedDB holds later opens until the delete has gone through.
        (name) =>
          new Promise<void>((resolve) => {
            const req = indexedDB.deleteDatabase(name);
            req.onsuccess = req.onerror = req.onblocked = () => resolve();
          }),
      ),
  );
}

function clearStorage(): void {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith('corkloom') && !KEEP.has(key)) localStorage.removeItem(key);
  }
}

/** Seed on first visit (or after a reset). Serialised across tabs with a Web Lock. */
export async function prepareData(): Promise<void> {
  const work = async () => {
    if (localStorage.getItem(RESET_KEY)) {
      await deleteDatabases();
      clearStorage();
    }
    if (!hasDb()) {
      const { seedDemo } = await import('./seed');
      await seedDemo();
    }
    localStorage.removeItem(RESET_KEY);
  };
  if (navigator.locks) await navigator.locks.request(`${PREFIX}seed`, work);
  else await work();
}

