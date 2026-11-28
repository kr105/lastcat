/**
 * Postgres access for the indexer.
 *
 * Several loops write concurrently in one process (live subscription,
 * reconcile sweep, stats refresh, cursor heartbeat, settlement cranker),
 * so the indexer holds a small client-side `pg.Pool`. Single statements
 * run straight on the pool; a multi-statement transaction must go through
 * `inTx`, which checks out a dedicated client so its BEGIN/COMMIT cannot
 * interleave with another loop's statements.
 *
 * DATABASE_URL is Neon's direct endpoint, not its pgBouncer pooler: the
 * process is long-lived and pools its own connections.
 */

import pg from "pg";

export type Pool = pg.Pool;

/** Anything that can run a query: the pool or a client checked out by `inTx`. */
export type Queryable = Pick<pg.ClientBase, "query">;

export async function connect(
  databaseUrl: string,
  log: (msg: string) => void,
): Promise<Pool> {
  const pool = new pg.Pool({
    // Neon requires SSL, which the connection string already sets with
    // sslmode=require. pg picks that up automatically.
    connectionString: databaseUrl,
    application_name: "lastcat-indexer",
    max: 5,
  });
  // An idle client that loses its connection emits on the pool; without a
  // listener Node treats it as an uncaught error and exits.
  pool.on("error", (err) => log(`postgres: idle client error: ${err.message}`));
  await pool.query("SELECT 1");
  return pool;
}

/**
 * Run `fn` inside a BEGIN/COMMIT transaction on a client checked out from
 * `pool`. On any thrown error the transaction is rolled back and the error
 * is re-thrown. The client is always released; one whose ROLLBACK failed
 * is discarded instead of going back to the pool mid-transaction.
 */
export async function inTx<T>(
  pool: Pool,
  fn: (c: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK").catch((rollbackErr: Error) => {
      broken = rollbackErr;
    });
    throw err;
  } finally {
    client.release(broken);
  }
}
