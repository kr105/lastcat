/**
 * Last Cat Standing: public read-only HTTP API.
 *
 * A Hono app, exported as the Cloudflare Worker entry (wrangler.toml
 * `main`). Routes use only Hono and the Neon HTTP driver, so moving to
 * another runtime means a Hono adapter plus supplying DATABASE_URL,
 * CLUSTER and API_VERSION, which here come from Worker bindings.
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

// Permissive CORS: the frontend is a static site on a different origin
// and hits this API directly from the browser. The API has no
// credentials and no auth, so a wildcard origin is safe.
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
  return c.json({ error: "internal error" }, 500);
});

export default app;
