# Mainnet deploy runbook

Written after the first mainnet bring-up on 2026-04-10. Purpose: let
future-you (or a new operator) redo any part of this without re-deriving
everything from scratch, and reason about what each step costs and why.

## Inventory of what lives where

| Piece | Host | Source of truth |
|-|-|-|
| Anchor program | Solana mainnet-beta, id `9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286` | `programs/last-cat-standing/` |
| $CATCOIN mint | `5gTPspC2ricuGWiYQ4Ghausg8fsq7uCrGgSVACatcoin` (existing token, we do not own mint authority) | On-chain |
| Neon Postgres | `lastcat` DB on `ep-xxx.eastus2.azure.neon.tech` | `backend/db/migrations/0001_init.sql` |
| API worker | `api.lastcat.gg` (Cloudflare Worker `lastcat-api-mainnet`) | `backend/api/` |
| Indexer + settlement bot | Railway project `lastcat-mainnet`, service `lastcat-indexer-mainnet` | `backend/indexer/` |
| Frontend | `lastcatstanding.net` (Cloudflare Pages project `lastcatstanding`, branch `main`, **not** git-connected → deploy manually with `wrangler pages deploy`) | `app/` |
| Operator keypairs | `ops/keys/*.json` (gitignored) + Desktop backup folder | Local + encrypted backup |

## Keys and their roles

| Keypair | Pubkey | Used for | Heat |
|-|-|-|-|
| `ops/keys/operator-primary.json` | `AjZgcsNNgq1kH6HL7otNQiVhXFtHUievHUmrdv6aVtif` | Deploy payer, upgrade authority, signs `initialize_game` and `start_round` | Hot, store offline outside daily use |
| `ops/keys/operator-backup.json` | `6LGma71VXG5Fu9LjhccKiNGFYtxXEKDUShxVxx3vFR44` | Fallback operator (not upgrade authority) | Cold |
| `ops/keys/operator-tertiary.json` | `BKf7yFUUSmtWRKDquiSehw7nDEWgJXPE4ZzdyWFZyLgC` | Settlement bot / cranker hot key on Railway | Warm (always online) |
| `target/deploy/last_cat_standing-keypair.json` | `9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286` | Defines the program ID only | Cold, archival |

All four were copied to the Desktop backup folder the day of the first
deploy, with a README explaining each. See
`$KEYS_BACKUP_DIR`.

The tertiary key also has a base58 copy (`tertiary-base58.txt`) so it
can be pasted into Railway's `OPERATOR_HOT_KEY_B58` env var without
re-encoding.

## .env at repo root

Not committed. Contains the only secrets that drive every other step:

```
helius mainnet rpc = https://mainnet.helius-rpc.com/?api-key=REPLACE_ME
neon pooled        = postgresql://...@ep-xxx-pooler.../lastcat?sslmode=require&channel_binding=require
neon non pooled    = postgresql://...@ep-xxx.../lastcat?sslmode=require&channel_binding=require
```

The pooled URL goes into the Cloudflare Worker (short-lived queries).
The non-pooled URL goes into the Railway indexer (long-lived pg
subscriptions + DDL-ish workloads).

## One-time deploy, in order

### 1. Build the program for mainnet

```
anchor build
```

No `--features testing` flag. The `#[cfg(not(feature = "testing"))]`
branches bake in the mainnet mint and operator keys. Verify the binary
is clean:

```
node -e "
const bs58=require('bs58'),fs=require('fs');
const so=fs.readFileSync('target/deploy/last_cat_standing.so');
const dec=b=>Buffer.from(bs58.default?bs58.default.decode(b):bs58.decode(b));
const mk=dec('5gTPspC2ricuGWiYQ4Ghausg8fsq7uCrGgSVACatcoin');
const dk=dec('9mJhuGLvmHRXg2SgQS1K1mowf2TAuLUTCxx4zhHTWy1c');
const check=p=>{let f=0;for(let i=0;i<32;i+=4)if(so.indexOf(p.subarray(i,i+4))!==-1)f++;return f+'/8'};
console.log('mainnet mint chunks:',check(mk));
console.log('devnet  mint chunks:',check(dk));
"
```

Expect `8/8` for mainnet and `0/8` for devnet. eBPF splits 32-byte
constants into eight 4-byte mov immediates, so a contiguous search
would falsely report absent.

### 2. Deploy the program

Ensure `operator-primary` has at least **2.8 SOL** (current rent for
the ProgramData account is ~2.68 SOL and you want headroom for the
`initialize_game` tx + one upgrade worth of redeploy without
refunding).

```
solana program deploy \
  --url https://mainnet.helius-rpc.com/?api-key=REPLACE_ME \
  --keypair ops/keys/operator-primary.json \
  --program-id target/deploy/last_cat_standing-keypair.json \
  target/deploy/last_cat_standing.so
```

Do **not** pass `--final`. Upgrade authority stays with primary so
future upgrades are possible. If the deploy aborts with
`insufficient funds for spend`, the CLI prints a 12-word phrase to
recover a buffer; usually the buffer was never created so the phrase is
a no-op and a simple top-up and retry is enough.

Verify:

```
solana program show 9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286 --url <mainnet>
```

Expect `Authority: AjZgcsNNgq1kH6HL7otNQiVhXFtHUievHUmrdv6aVtif` and
`Data Length: ~384728` bytes.

### 3. Initialize the game

```
npx tsx ops/scripts/mainnet-init.ts
```

This script reads the Helius URL from `.env`, signs with
`operator-primary`, and calls `initialize_game`. Creates three PDAs:

- `game_state` = `4qfvS1ChjBvcwyQLUzqcRDKZsYDBx5pVv7NM8qRzm9c4`
- `vault`      = `78kUVQ5MwzAyv9vYSQMAVyCA4Sw48jJgdGLuiLZ2MnWB`
- `seed_vault` = `Bb36nTh15xr5ekoWeNZT5WNLHucUKu6ozpQ5BbKZhrhD`

These three PDAs are derived from `[b"game", mint]` etc. Because the
$CATCOIN mint changed from `HzrKQ...` (Token Classic) to
`5gTPsp...Catcoin` (Token-2022), the new PDAs are different from
the first-deploy ones. The legacy PDAs (`7gL8gQjT...`,
`HXdvJJv2...`, `ENsrZErL...`) still exist on-chain and hold the
abandoned game's old-mint balance. They are not reachable from this
program anymore because every instruction validates the mint stored
in GameState.

Idempotent: re-running after the game is initialized just prints state.

### 4. Apply Neon migrations

```
NON_POOLED=$(grep '^neon non pooled' .env | sed 's/^neon non pooled *= *//')
psql "$NON_POOLED" -f backend/db/migrations/0001_init.sql
```

Schema is cluster-scoped via a CHECK constraint, so the same DB can
hold both devnet and mainnet rows in principle. For this project we
use one Neon branch per cluster anyway.

### 5. Deploy the API worker

```
cd backend/api
POOLED=$(grep '^neon pooled' ../../.env | sed 's/^neon pooled *= *//')
printf '%s' "$POOLED" | npx wrangler secret put DATABASE_URL --env mainnet
npx wrangler deploy --env mainnet
```

The first time creates the Worker `lastcat-api-mainnet`. The second
time reuses it. `wrangler.toml` already has:

- `workers_dev = false` (so `lastcat-api-mainnet.<account>.workers.dev`
  returns 404; only the custom domain serves traffic)
- `routes = [{ pattern = "api.lastcat.gg", custom_domain = true }]`
  (Wrangler sets up the DNS and cert automatically because the zone is
  in the same Cloudflare account)

Smoke test:

```
curl https://api.lastcat.gg/api/health
curl https://api.lastcat.gg/api/rounds
```

Health should return `{"ok":true,"dbOk":true,...}` once the indexer has
written at least one cursor row.

### 6. Set up the Railway indexer

Railway's `add --repo` path via CLI is currently broken for us (returns
`Unauthorized` even with the GitHub App correctly installed on
`kr105/lastcat`). The working flow is hybrid CLI + one dashboard click:

```
railway init --name lastcat-mainnet
railway add --service lastcat-indexer-mainnet   # empty service, no repo yet
NON_POOLED=$(grep '^neon non pooled' .env | sed 's/^neon non pooled *= *//')
railway variables --service lastcat-indexer-mainnet \
  --set "CLUSTER=mainnet" \
  --set "HELIUS_RPC_URL=https://mainnet.helius-rpc.com/?api-key=REPLACE_ME" \
  --set "HELIUS_RPC_WS_URL=wss://mainnet.helius-rpc.com/?api-key=REPLACE_ME" \
  --set "PROGRAM_ID=9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286" \
  --set "TOKEN_MINT=5gTPspC2ricuGWiYQ4Ghausg8fsq7uCrGgSVACatcoin" \
  --set "ENABLE_SETTLEMENT_BOT=false" \
  --set "SETTLEMENT_GRACE_SEC=10" \
  --set "RECONCILE_INTERVAL_MS=30000" \
  --set "STATS_REFRESH_INTERVAL_MS=30000" \
  --set "DATABASE_URL=$NON_POOLED"
```

Then in the Railway dashboard for this service:

1. **Settings** → **Source** → **Connect Repo** → `kr105/lastcat`, branch `master`
2. **Root Directory** = `backend/indexer` (critical: if left empty, Railpack auto-detects Rust from the Anchor program at repo root and fails the build; also the Dockerfile's `COPY src ./src` assumes the build context is `backend/indexer/`)

Railway auto-deploys on every push to `master` thereafter.

Verify via CLI:

```
railway logs --service lastcat-indexer-mainnet --deployment
```

Healthy startup sequence:

```
starting indexer for cluster=mainnet
postgres: connected
cursor at startup: ... (or "empty. first run")
backfill: N signatures to scan
backfill done: scanned=N, events=N, cursor=...
live: subscribed to onLogs(9MNaoNo2…) id=0
cranker: disabled (set ENABLE_SETTLEMENT_BOT=true to enable)
indexer online. ctrl-c to stop
```

### 7. Deploy the frontend

```
cd app
rm -rf build
npm run build                    # reads .env.production (committed)
npx wrangler pages deploy build \
  --project-name=lastcat \
  --branch=master \
  --commit-dirty=true
```

The Pages project `lastcat` is pre-created with production branch
`master`. The first deploy creates `lastcat.pages.dev`. Custom domains
`lastcat.gg` and `www.lastcat.gg` have to be added via the Pages
dashboard (Custom domains tab) because wrangler does not expose a CLI
command for Pages custom domains.

Redirect `www.lastcat.gg` → `lastcat.gg`: Cloudflare **Rules → Redirect
Rules** at the zone level, not a `_redirects` file in the Pages build
(that format is path-based within a single host and cannot do
cross-host 301s). Rule:

```
When:   (http.host eq "www.lastcat.gg")
Then:   Static redirect → https://lastcat.gg${http.request.uri.path}
        Status 301, preserve query string on
```

### 8. Seed and start the first round

`start_round` requires `seed_vault.amount >= min_buy` (1000 $CATCOIN). On
devnet the bring-up script used the default wallet which already held
the entire mint supply. On mainnet we need someone to `deposit` real
$CATCOIN tokens.

Pattern used the first time: single-use throwaway deposit wallet.

```
solana-keygen new --no-bip39-passphrase --outfile ops/keys/seed-deposit.json --force
solana address -k ops/keys/seed-deposit.json
```

Send the chosen seed amount (we used 25,000 $CATCOIN for visual effect on
the UI, any amount >= 1000 works) plus ~0.001 SOL for tx fees to the
printed address. Then:

```
npx tsx ops/scripts/mainnet-seed.ts
```

This deposits the full $CATCOIN balance of the throwaway wallet into
`seed_vault` and verifies the balance on-chain.

Once `seed_vault >= min_buy`, the cranker will call `start_round` on
its next poll tick **automatically** (this is by design, not a manual
step). To stop surprising yourself:

- Either enable the cranker **first** and let it fire `start_round`
  whenever it next polls, OR
- Keep `ENABLE_SETTLEMENT_BOT=false` until the exact moment you want
  the round to go live, then set `ENABLE_SETTLEMENT_BOT=true` + the
  hot key and Railway redeploys. The cranker starts the round at the
  end of its first poll cycle.

The round's timer only begins on the first `enter_round`, not on
`start_round`. So there is no "dead time" between start_round and the
first player.

### 9. Enable the settlement bot

```
B58=$(cat $KEYS_BACKUP_DIR/tertiary-base58.txt)
railway variables --service lastcat-indexer-mainnet \
  --set "ENABLE_SETTLEMENT_BOT=true" \
  --set "OPERATOR_HOT_KEY_B58=$B58"
```

Railway auto-redeploys on variable change. Verify in logs:

```
cranker: operator BKf7yFUUSmtWRKDquiSehw7nDEWgJXPE4ZzdyWFZyLgC
cranker: online (poll=5000ms grace=10s)
```

If the cranker is enabled after a seeded-but-inactive game exists, it
will fire `start_round` on its first tick. Log line:

```
cranker: start_round (previous=N, seed=...)
cranker: start_round ok <tx>
live: <tx> → 1 event(s)
```

End-to-end verification that the data path works:

```
NON_POOLED=$(grep '^neon non pooled' .env | sed 's/^neon non pooled *= *//')
psql "$NON_POOLED" -c "SELECT round,status,started_tx_signature FROM rounds;"
psql "$NON_POOLED" -c "SELECT * FROM indexer_cursor;"
curl https://api.lastcat.gg/api/health
```

Expect:
- one row in `rounds` with `status='active'` and the cranker's
  start_round signature
- `indexer_cursor.last_signature` matches the same signature
- API health returns `ok:true` with `indexerLagSec` under ~60s

## Operations: seed_vault below min_buy

### What happens on-chain

Every round, `claim_pot` splits the settled pot 60 / 20 / 10 / 10:
60% to the winner, up to 20% to the held-time incentive pool (paid to
the top-5 longest holders), 10% burned, and the rest rolls into
`seed_vault` as this round's seed cut. Seed is a **runtime
remainder**, not a fixed percentage — it absorbs rounding dust and
whatever the held-time pool did not distribute, so it is often a bit
above 10% and never gets stranded.

`start_round` retains a permanent `min_buy` floor in `seed_vault`: it
only ever moves the balance *above* `min_buy` into the new round's
pot, always leaving at least `min_buy` behind. `claim_pot` only adds
to `seed_vault` on top of that floor, never below it. Net effect: the
stall this section originally documented — a small round's seed cut
leaving `seed_vault` under `min_buy`, so `start_round` fails with
`InsufficientSeedToStart` on every attempt until a manual top-up —
**can no longer happen from normal round play** post the "Pacing +
incentive upgrade" below. The rest of this section is kept as
reference: the top-up mechanics still apply if you need to raise the
floor manually (e.g. the bootstrap step in that upgrade's runbook) or
recover from an operational anomaly.

The scheduler respects this. At each configured slot (T+0 of
`SCHEDULED_STARTS_UTC`, UTC) it checks `seed_vault.amount` and, if
below `min_buy`, posts a skip notification to Telegram and moves on.
It will keep doing that every slot until the operator intervenes.

### What you see in Telegram

```
⚠️ Scheduled round (21:00 UTC) skipped.

seed balance 122.15 $CATCOIN is below min_buy 1,000 $CATCOIN. Top up the
seed vault and reschedule.
```

The same message shape fires for any other scheduler skip reason
(`start_round failed: ...`, `seed_vault not found`, etc.). The first
line's slot (`21:00 UTC` in the example above) tells you which
scheduled slot was skipped.

### Fix: top up the seed vault

`start_round` reads the **live** SPL balance of the `seed_vault`
token account (`lib.rs` fn `start_round`, after `.reload()`), not the
stored `game.seed_amount` field. The same is true of the scheduler's
pre-check. That makes any top-up method work as long as the $CATCOIN
ends up in the `seed_vault` PDA token account. Two ways to do that:

**Option A (preferred): `deposit` instruction via the seed-deposit wallet.**

The contract's `deposit` instruction routes to `seed_vault`
automatically whenever there is no live round with a started timer
(`is_active=false`, OR `is_active=true` but `deadline=0` because no
one has entered yet). It also keeps `game.seed_amount` in sync, so
the GameState field is never stale. Two-step:

1. Transfer $CATCOIN to the throwaway wallet at
   `A373ZKnoMSkv6cMcrEper1jLaUGiQYUV4rz7kAtetFUT`
   (private key at `ops/keys/seed-deposit.json`), plus ~0.001 SOL for
   the tx fee.
2. From the repo root:
   ```
   npx tsx ops/scripts/mainnet-seed.ts
   ```
   The script reads the throwaway wallet's full $CATCOIN balance and
   calls `deposit`. Routing is done by the program (see `lib.rs` fn
   `deposit`).

**Option B: direct SPL transfer to the `seed_vault` PDA.**

The PDA is a Token-2022 account at:

```
seed_vault = Bb36nTh15xr5ekoWeNZT5WNLHucUKu6ozpQ5BbKZhrhD
```

Consumer wallet UIs (Phantom, Solflare, Backpack) **will not** send
to this address. Their send flow only accepts wallet addresses (a
System account or owner) and derives the recipient ATA; a destination
that is itself a token account fails the validation. Use a CLI or
custody flow that lets you target a token account directly:

```
spl-token transfer 5gTPspC2ricuGWiYQ4Ghausg8fsq7uCrGgSVACatcoin <amount> \
  Bb36nTh15xr5ekoWeNZT5WNLHucUKu6ozpQ5BbKZhrhD \
  --program-id TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb \
  --recipient-is-ata true \
  --fund-recipient false \
  --owner <signer.json>
```

`--recipient-is-ata true` is the flag that bypasses ATA derivation
and treats the destination as the token account itself; without it
the CLI behaves like Phantom and refuses.

Send at least enough to cover the shortfall (`min_buy` minus current
`seed_vault` balance). In practice send more than the minimum so the
next round's initial pot is visibly meaningful; the first mainnet
seed used 25,000 $CATCOIN.

Caveat on the stored state field: `game.seed_amount` in the program
state stays stale until the next instruction that does `.reload()` +
reassignment. The stale window is bounded to "between the direct-SPL
transfer and the next `start_round` / `claim_pot` / `deposit` call".
The next `start_round` itself refreshes the field (lib.rs:241), so
the first round after a top-up is always correct. Nothing functional
depends on the stored field for the top-up path; it is only a display
nit for anyone peering at the GameState account between the transfer
and the next state-touching instruction.

### Boost a live round (different from seeding)

If a round is already live with the timer running, deposits should
land in `vault` instead of `seed_vault`. The same routing applies:

- **Via `deposit`:** the program reads `game.deadline >= now` and
  routes to `vault`. Any wallet can call this; for the operator the
  symmetric script is `ops/scripts/mainnet-seed.ts` (it calls the
  same instruction; routing is on the program side).
- **Via direct SPL transfer:** if the round is "active but no entries"
  (deadline=0), `deposit` would route to `seed_vault`, not `vault`.
  The bypass for that edge case is `ops/scripts/mainnet-boost-pot.ts`,
  which does a raw `transfer_checked` straight to the `vault` PDA at
  `78kUVQ5MwzAyv9vYSQMAVyCA4Sw48jJgdGLuiLZ2MnWB`. The pot display
  reads `game.pot_amount` from state, so the boost becomes visible
  only after the next `enter_round` / `claim_pot` / `start_round`
  refreshes the field; the underlying balance is in the vault from
  the moment the transfer confirms.

### Start the next round

Once `seed_vault >= min_buy`, either:

- **Wait for the next scheduled slot.** The scheduler will read the
  state at T+0 and fire `start_round` automatically. The Telegram
  channel gets a pre-announce at T-30, T-5, and a `🚦 Scheduled round
  firing` on fire.
- **Start immediately**, if you don't want to wait:
  ```
  npx tsx ops/scripts/mainnet-start-round.ts
  ```
  This signs with `operator-primary.json` and emits `RoundStarted`.
  The live subscription picks it up and posts a `🎬 Round N is live`
  message to Telegram through the normal lifecycle path.

### Verify the recovery

```
npx tsx ops/scripts/mainnet-start-round.ts   # prints state before + after
```

Or straight from `psql`:

```
NON_POOLED=$(grep '^neon non pooled' .env | sed 's/^neon non pooled *= *//')
psql "$NON_POOLED" -c "SELECT round, status, started_at FROM rounds ORDER BY round DESC LIMIT 3;"
```

The newest row should be `status='active'` with a fresh `started_at`.

## Gotchas that cost time

**The 1.8 SOL deploy estimate is stale.** Current mainnet rent for the
ProgramData account is ~2.68 SOL. Fund operator-primary to at least
2.8 SOL before `solana program deploy` or it aborts client-side (no
lamports spent, just annoying).

**`RAILWAY_DOCKERFILE_PATH` alone is not enough.** Setting it to
`backend/indexer/Dockerfile` makes Railway use the right builder but
the **build context** is still the repo root, so `COPY src ./src`
inside the Dockerfile looks for `/src` (nonexistent). The fix is
Root Directory in the service's Source settings, not an env var.
`RAILWAY_ROOT_DIRECTORY` as an env var does nothing.

**`railway add --repo` fails with `Unauthorized` even when GitHub is
connected.** Workaround: create the service empty via CLI, then link
the repo in the dashboard (Settings → Source → Connect Repo).

**TypeScript tests in the indexer build.** `src/events.test.ts`
imports `bn.js` which has no type declarations. Local builds succeed
because of ambient types from transitive deps; Docker builds fail.
`tsconfig.json` now excludes `src/**/*.test.ts` from the prod build.
Tests are still runnable via `npx tsx src/events.test.ts`.

**Cloudflare Web Analytics beacon trips CSP.** Pages auto-injects
`static.cloudflareinsights.com/beacon.min.js` on every site in the
zone. The CSP in `svelte.config.js` has to allow both
`https://static.cloudflareinsights.com` in `script-src` and
`https://cloudflareinsights.com` in `connect-src`, or the script is
silently blocked and you lose the only free observability.

**`_redirects` in Pages cannot do cross-host redirects.** The format
only does path-based rules within a single host. For `www → apex` use
a Cloudflare **Redirect Rule** at the zone level (Rules section).

**Browser caches 403s aggressively.** During the custom domain
provisioning window, the API can briefly return 403 before the Worker
route is live. Chrome will hold on to that 403 past the point where
every curl/node test comes back 200. Symptom: a working API from the
terminal plus a `No 'Access-Control-Allow-Origin' header ... 403
Forbidden` in DevTools console. Fix: DevTools → Application → Clear
site data, or in extreme cases the browser's full cache clear dialog.
Incognito is a reliable diagnostic: if it works there, suspect cache
before CORS.

**Cranker is autonomous.** It does not wait for manual approval to
fire `start_round`. Enable it AFTER deciding when to start the first
round, or accept that enabling the bot is the same as starting the
round.

## Future upgrades

The program is upgradeable. To push a new version:

```
anchor build
```

**Critical: pass the program ADDRESS to `--program-id`, not the
keypair in `target/deploy/`.** `anchor build` (re)generates
`target/deploy/last_cat_standing-keypair.json` as a throwaway keypair
whose pubkey is NOT the mainnet program id — the real program keypair
only lives in the Desktop backup. Passing that keypair makes
`solana program deploy` create a brand-new junk program at *its*
address and never touch `9MNa…` (the deploy output's `Program Id:`
line will show the wrong address). An upgrade needs only the program
address plus the upgrade authority:

```
solana program deploy \
  --url https://mainnet.helius-rpc.com/?api-key=REPLACE_ME \
  --keypair ops/keys/operator-primary.json \
  --program-id 9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286 \
  --upgrade-authority ops/keys/operator-primary.json \
  target/deploy/last_cat_standing.so
```

**If the binary grew past the allocated ProgramData size, extend
first** or the upgrade fails. Compare the new `.so` size to the current
`Data Length` from `solana program show 9MNaoNo… -k
ops/keys/operator-primary.json`; if the `.so` is larger:

```
solana program extend 9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286 <extra_bytes> \
  --url https://mainnet.helius-rpc.com/?api-key=REPLACE_ME -k ops/keys/operator-primary.json
```

(The 2026-07 pacing+pool upgrade was 446080 bytes vs a 399192-byte
ProgramData — it needed `extend … 50000` before the deploy.)

Cost is proportional to the size delta. Same-size or smaller redeploys
are effectively free (just the tx fee). Growing the binary pays the
extend rent (permanent); the deploy buffer rent is refunded when the
deploy completes.

**Verify the upgrade landed on `9MNa…`** by dumping and comparing:

```
solana program dump 9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286 /tmp/onchain.so --url <mainnet>
cmp <(head -c "$(wc -c < target/deploy/last_cat_standing.so)" /tmp/onchain.so) \
    target/deploy/last_cat_standing.so && echo "on-chain == built .so"
```

**If you did accidentally deploy a junk program**, close it to reclaim
the ~3 SOL of ProgramData rent (operator-primary is its authority):

```
solana program close <JUNK_PROGRAM_ID> \
  --recipient AjZgcsNNgq1kH6HL7otNQiVhXFtHUievHUmrdv6aVtif \
  --authority ops/keys/operator-primary.json --bypass-warning \
  --url https://mainnet.helius-rpc.com/?api-key=REPLACE_ME
```

**Upgrade that changes `OFFICIAL_MINT`:** between `solana program
deploy` (which loads the new binary) and `ops/scripts/mainnet-init.ts`
(which creates the new game_state/vault/seed_vault PDAs derived from
the new mint), the program is live with the new `OFFICIAL_MINT` but no
new GameState exists. During this window every instruction except
`initialize_game` fails on the game_state PDA lookup, and
`initialize_game` is operator-gated. The window is safe by
construction, but the UI will show empty/zero state until the init
script has completed. Run the init script as the immediate next step
after `solana program deploy`.

If the IDL changed (new events, new accounts), also run:

```
cd backend/indexer && npm run sync-idl
git commit backend/indexer/src/idl.json -m "indexer: sync IDL"
git push
```

Railway redeploys the indexer on push.

To make the program immutable (forfeit the ability to upgrade forever):

```
solana program set-upgrade-authority \
  9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286 \
  --new-upgrade-authority none \
  -k ops/keys/operator-primary.json \
  --url https://mainnet.helius-rpc.com/?api-key=REPLACE_ME
```

Only do this after the program has been battle-tested for a long time.

## Cost summary of the first deploy

| Item | Cost |
|-|-|
| Program deploy (rent for ProgramData account) | ~2.679 SOL |
| `initialize_game` (3 PDAs rent + tx fees) | ~0.007 SOL |
| `deposit` tx from throwaway wallet | ~0.000005 SOL |
| Cranker `start_round` tx from tertiary | ~0.000005 SOL |
| Operator primary balance after bring-up | ~0.127 SOL |
| Tertiary balance after bring-up | ~0.1 SOL (unchanged) |

Running cost per round, once live: one `claim_pot` (settle) + one
`start_round` tx, both signed by tertiary. At current fees that is
roughly 0.000010 SOL per round. Tertiary's 0.1 SOL is good for tens
of thousands of rounds.

## Pacing + incentive upgrade (faster timer / held-time pool / seed floor)

Bundled mainnet upgrade covering three changes in one program deploy:
faster round pacing (180s / 12% decay / cap 40), a 60/20/10/10 fee
split with a new held-time pool paid to the top-5 longest holders
(new `RoundStats` PDA, `GameState` itself is unchanged), and a
permanent `min_buy` seed floor so the game can never stall. Full
rationale: `docs/superpowers/specs/2026-07-06-contract-pacing-incentive-design.md`
(§Rollout). This section is the copy-pasteable checklist derived from
that spec, folding in what the implementation actually landed.

This is an extension of "Future upgrades" above, not a replacement —
follow the general upgrade shape there, with the extra steps below
because this upgrade adds a new account (`RoundStats`) and changes the
`enter_round`/`claim_pot` account lists.

### 0. Rehearse on devnet/localnet

Required before touching mainnet — this is the largest change shipped
to this program to date. Deploy the new `.so` over a state snapshot
that mimics mainnet (existing `GameState`, seed below `min_buy`), then
run the full sequence end to end:

- bootstrap `deposit` to bring the seed up to `min_buy`,
- the first `start_round` after the upgrade (this is what creates
  `RoundStats` — confirm it does not error on the fresh account),
- a multi-entry round where the throne changes hands at least once
  (so the held-time board actually has eligible entries), and
- settlement (`claim_pot`) with real pool payouts, confirming the
  `HeldTimePoolPaid` events fire and the top-5 ATAs are credited.

`ops/scripts/devnet-bringup.ts` drives most of this. **Known follow-up:**
its `enter_round` call does not pass `round_stats` explicitly — it
relies on Anchor's account resolver to derive the PDA from the IDL
seeds. Verify during this rehearsal that the resolver actually fills
it in; if it doesn't, the script needs an explicit `round_stats:
roundStatsPDA` added to the `.accounts({...})` call before it's safe
to reuse against mainnet-shaped state.

### 1. Deploy during no live round (strongly recommended)

A mid-round deploy is **fund-safe** — `claim_pot` degrades gracefully
(pool→seed) so the in-flight round still settles and `is_active`
clears — but it **freezes `enter_round`** until that round expires:
the new `enter_round` hard-requires an initialized `RoundStats` for
the *current* round, and only the next `start_round` creates one. So
entries pause between the deploy and the round's natural expiry.
Picking a moment with no live round (or waiting one out) avoids the
freeze entirely. Check `game.is_active` / the live round state before
proceeding.

### 2. Stop the scheduler/cranker

Stop `backend/indexer/src/scheduler.ts` (and the settlement bot) for
the deploy window. An old-shape cranker calling `start_round`
mid-sequence (before the new program understands `RoundStats` +
`system_program` in that instruction, or before the seed bootstrap in
step 5 below has run) is exactly the failure mode this step avoids.

### 3. Build

```
anchor build
```

No `--features testing` — that flag is only for the local suite
(`anchor test -- --features testing`); the deployed artifact never
carries it. Same chunk-verification approach as the "Build the
program for mainnet" section above applies if you want to double-check
the binary before shipping it.

### 4. Deploy the program

Use the corrected upgrade command from "Future upgrades" above — pass
the program **address** (not the `target/deploy` keypair, which is a
throwaway that would deploy a junk program), add `--upgrade-authority`,
and `extend` first because this upgrade grows the binary
(446080 bytes) past the pre-upgrade ProgramData `Data Length`:

```
# extend once (skip if on-chain Data Length already >= new .so size)
solana program extend 9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286 50000 \
  --url https://mainnet.helius-rpc.com/?api-key=REPLACE_ME -k ops/keys/operator-primary.json

solana program deploy \
  --url https://mainnet.helius-rpc.com/?api-key=REPLACE_ME \
  --keypair ops/keys/operator-primary.json \
  --program-id 9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286 \
  --upgrade-authority ops/keys/operator-primary.json \
  target/deploy/last_cat_standing.so
```

Confirm the deploy output's `Program Id:` is `9MNa…` (not a junk
address) and dump-and-compare to verify (see "Future upgrades").

**No re-init.** `GameState`'s on-chain layout is unchanged by this
upgrade — do not run `mainnet-init.ts` or any re-initialization step.
The new `RoundStats` account is a *separate* PDA created later, by
`start_round` (step 7), not by an init script.

### 5. Bootstrap the seed floor

Read the **live** on-chain values first — do not assume the literal
numbers from a previous deploy:

- `game.min_buy`
- `seed_vault.amount`
- `game.is_active`

If `seed_vault.amount < game.min_buy`, `deposit` the difference so the
seed holds at least `game.min_buy`. This is the permanent floor
bootstrap: after this top-up, `start_round` always leaves exactly
`min_buy` behind (see the spec's §4), so the vault should never need a
manual top-up again barring an operational anomaly. Use the same
`deposit`-routing pattern as "Operations: seed_vault below min_buy"
above (`ops/scripts/mainnet-seed.ts`, Option A) — `deposit` routes to
`seed_vault` whenever there's no live round with a started timer.

### 6. Deploy the cranker

Deploy the updated cranker (`backend/indexer/`) with the re-synced IDL
(`npm run sync-idl`, commit `backend/indexer/src/idl.json`) and restart
the service.

Note from the implementation: the cranker now **pre-creates any
missing top-5 recipient ATAs in a separate transaction before
settlement** (`backend/indexer/src/cranker.ts`, `runClaimPot`) — a
pool recipient with no canonical ATA would otherwise revert
`claim_pot` entirely (mandatory full distribution), so the cranker
idempotently creates missing ATAs first and only then sends the
settlement tx, which is prepended with
`ComputeBudgetProgram.setComputeUnitLimit(400_000)`. This is handled
automatically by the cranker; no separate operator action needed here.

### 7. Start the round

```
npx tsx ops/scripts/mainnet-start-round.ts
```

Or let the cranker fire it on its next poll/scheduled slot. This
`start_round` call **creates and resets `RoundStats`** for the new
round (`round`, `last_entry_ts = 0`, cleared `top` board) and retains
the `min_buy` floor per step 5/§4 of the spec.

### 8. Deploy the frontend

Update `app/src/lib/solana/constants.ts` (timer + split constants),
`app/src/lib/solana/actions.ts` (`sendEnterRound` now includes the
`round_stats` account), and the hardcoded split copy (the "70%"
references called out in the design's Frontend ripple section — now
60/20/10/10). Then:

```
cd app
npm run check
rm -rf build
npm run build
npx wrangler pages deploy build \
  --project-name=lastcatstanding \
  --branch=main \
  --commit-dirty=true
```

(Post-relaunch the live Pages project is `lastcatstanding`, branch
`main` — see `docs/RELAUNCH_DEPLOY.md` Phase 4 — not the original
`lastcat` project referenced earlier in this doc's "Deploy the
frontend" section.)

Deploy the frontend **after** the contract and cranker (steps 1–7),
never before — a frontend that references rules the chain hasn't
adopted yet is worse than one lagging briefly behind.

### Rollback

The program is upgradeable: redeploy the prior `.so`. State is
compatible either direction (`GameState` layout is unchanged by this
upgrade, and `RoundStats` is additive — an old program simply never
reads it). The frontend rolls back via Cloudflare Pages deployment
history.

**Ordering matters if you roll the program back.** This upgrade's
frontend calls `enter_round` with a new account list that includes
`round_stats` at position 6. The prior (pre-upgrade) program has no
concept of `RoundStats` and parses whatever account sits at position 6
as `token_program` instead — so a new frontend talking to an old
program sends a malformed account list and every entry fails. If you
roll the PROGRAM back to the prior `.so`, you MUST roll the FRONTEND
back to its pre-upgrade Cloudflare Pages deployment in the same
window — frontend first, or at minimum no later than the program.
Never leave the new frontend live against the old program.

The same applies to the **cranker**: the upgraded cranker sends
`round_stats` + `system_program` on `start_round` and the pool
`remaining_accounts` on `claim_pot`, which the old program rejects — so
a rolled-back program with the new cranker still running makes every
`start_round`/`claim_pot` fail (loud, non-fund-losing: the game stalls
until reconciled). On a program rollback, also roll back (or stop) the
cranker in the same window.
