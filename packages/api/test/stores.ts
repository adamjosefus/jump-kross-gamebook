import { PGlite } from '@electric-sql/pglite';
import { Effect } from 'effect';

import { makeMemoryStore } from '../src/server/store-memory.ts';
import { makePostgresStore } from '../src/server/store-postgres.ts';
import type { StoreShape } from '../src/server/store.ts';
import { pgliteClient } from './pglite.ts';

/** A store for tests that run on every store: set up once, then opened empty for each test. */
export interface StoreBackend {
  readonly name: string;
  readonly setup: () => Promise<void>;
  readonly open: () => Promise<StoreShape>;
  readonly teardown: () => Promise<void>;
}

const memory: StoreBackend = {
  name: 'memory store',
  setup: async () => undefined,
  open: async () => makeMemoryStore(),
  teardown: async () => undefined,
};

/** The store of the deployment, on an embedded Postgres; the tables are emptied for each test. */
const postgres = (): StoreBackend => {
  let db: PGlite | undefined;
  return {
    name: 'postgres store',
    setup: async () => {
      db = new PGlite();
      await db.waitReady;
    },
    open: async () => {
      const store = makePostgresStore(pgliteClient(db!));
      // The first query applies the schema.
      await Effect.runPromise(store.listTeams());
      await db!.exec(
        'truncate team, action_log, session, game, game_pause, admin_login, device_ban restart identity cascade',
      );
      return store;
    },
    teardown: async () => {
      await db?.close();
    },
  };
};

/**
 * The memory store of development and tests and the Postgres store of the deployment, which have
 * to behave the same way; fresh ones for each test file.
 */
export const storeBackends = (): readonly StoreBackend[] => [memory, postgres()];
