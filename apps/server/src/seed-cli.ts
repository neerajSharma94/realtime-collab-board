import pino from 'pino';
import { loadConfig } from './config.js';
import { createPool, migrate } from './db/pool.js';
import { seedDemo } from './seed.js';
import { Persistence } from './sync/persistence.js';

const config = loadConfig();
const log = pino({ level: 'info' });
const pool = createPool(config.DATABASE_URL);
await migrate(pool, log);
const persistence = new Persistence(pool, { debounceMs: 0, compactThreshold: config.COMPACT_THRESHOLD, log });
const created = await seedDemo(pool, persistence, log);
log.info(created ? 'demo workspace created' : 'demo workspace already exists');
await pool.end();
