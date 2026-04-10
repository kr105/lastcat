/**
 * Database client for the API worker.
 *
 * Uses @neondatabase/serverless' HTTP driver — purpose-built for
 * Cloudflare Workers, no TCP pooling required. One fetch per query,
 * compatible with the Workers request model.
 */

import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

export type Sql = NeonQueryFunction<false, false>;

export function getSql(databaseUrl: string): Sql {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL not configured on this worker");
  }
  return neon(databaseUrl);
}
