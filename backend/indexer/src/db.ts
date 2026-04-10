/**
 * Postgres connection for the indexer.
 *
 * The indexer uses the *direct* (non-pooled) Neon connection because it
 * holds a long-lived client for sequential writes. Pooled connections
 * (pgBouncer transaction mode) don't support all statements cleanly and
 * add needless complexity for a single-writer workload.
 */

import pg from "pg";

const { Client } = pg;

export type PgClient = pg.Client;

export async function connect(databaseUrl: string): Promise<PgClient> {
  const client = new Client({
    connectionString: databaseUrl,
    // Neon requires SSL, which the connection string already sets with
    // sslmode=require — pg picks that up automatically.
    application_name: "lastcat-indexer",
  });
  await client.connect();
  return client;
}

/**
 * Run `fn` inside a BEGIN/COMMIT transaction. On any thrown error, the
 * transaction is rolled back and the error is re-thrown.
 */
export async function inTx<T>(
  client: PgClient,
  fn: (c: PgClient) => Promise<T>,
): Promise<T> {
  await client.query("BEGIN");
  try {
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  }
}
