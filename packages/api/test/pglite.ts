import type { PGlite } from '@electric-sql/pglite';

import type { Row, SqlClient } from '../src/server/store-postgres.ts';

/**
 * The store's SQL on a real Postgres, embedded: the same statements the Neon driver sends, run by
 * PGlite in this process. What the driver itself does (HTTP, pooling) is Neon's to test.
 */
export const pgliteClient = (db: PGlite): SqlClient => ({
  query: async ({ text, params }) => (await db.query<Row>(text, [...params])).rows,
  transaction: (statements) =>
    db.transaction(async (transaction) => {
      for (const { text, params } of statements) {
        await transaction.query(text, [...params]);
      }
    }),
});
