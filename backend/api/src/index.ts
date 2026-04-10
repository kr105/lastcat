/**
 * Last Cat Standing — public read-only HTTP API.
 *
 * Runs on Cloudflare Workers via Hono, but the same module runs
 * unmodified on Node/Bun/Deno/Vercel Functions — Hono abstracts the
 * runtime. Portability is explicit here: if we have to leave Cloudflare
 * tomorrow, the entry shim changes, not the routes.
 *
 * Every route is idempotent, public, and read-only. No auth, no state,
 * no writes. The indexer is the only thing that mutates the DB.
 */

import { Hono } from "hono";
import { cors } from "hono/cors";
import rounds from "./routes/rounds.js";
import players from "./routes/players.js";
import leaderboard from "./routes/leaderboard.js";
import stats from "./routes/stats.js";
import health from "./routes/health.js";

interface Env {
  Bindings: {
    DATABASE_URL: string;
    CLUSTER: string;
    API_VERSION: string;
  };
}

const app = new Hono<Env>();

// Permissive CORS — the frontend is a static site on a different origin
// (Cloudflare Pages) and hits this API directly from the browser. The
// API has no credentials and no auth, so reflecting the origin is safe.
app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "OPTIONS"],
    maxAge: 86400,
  }),
);

app.get("/", (c) =>
  c.json({
    name: "lastcat-api",
    version: c.env.API_VERSION,
    cluster: c.env.CLUSTER,
  }),
);

app.route("/api/rounds", rounds);
app.route("/api/players", players);
app.route("/api/leaderboard", leaderboard);
app.route("/api/stats", stats);
app.route("/api/health", health);

app.notFound((c) => c.json({ error: "not found" }, 404));

app.onError((err, c) => {
  console.error("unhandled error:", err);
  return c.json(
    { error: "internal error", message: err.message },
    500,
  );
});

export default app;
