# Mainnet deploy and operations

How the mainnet stack is deployed and operated. Every step can be redone
from this page plus the operator keys.

## Inventory

| Piece | Where | Source |
|-|-|-|
| Program | Solana mainnet-beta, `9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286` | `programs/last-cat-standing/` |
| Token | $CATCOIN, Token-2022 mint `5gTPspC2ricuGWiYQ4Ghausg8fsq7uCrGgSVACatcoin` (no mint authority held) | On-chain |
| Game PDAs | `game_state` `4qfvS1ChjBvcwyQLUzqcRDKZsYDBx5pVv7NM8qRzm9c4`, `vault` `78kUVQ5MwzAyv9vYSQMAVyCA4Sw48jJgdGLuiLZ2MnWB`, `seed_vault` `Bb36nTh15xr5ekoWeNZT5WNLHucUKu6ozpQ5BbKZhrhD` | Derived from the mint |
| Database | Neon Postgres, one branch per cluster | `backend/db/migrations/` |
| API | Cloudflare Worker `lastcat-api-mainnet` on `api.lastcatstanding.net` | `backend/api/` |
| Indexer and bots | Railway service, one per cluster | `backend/indexer/` |
| Web app | Cloudflare Pages project `lastcatstanding`, deployed manually with Wrangler | `app/` |

## Keys

| Key | Pubkey | Role |
|-|-|-|
| Operator primary | `AjZgcsNNgq1kH6HL7otNQiVhXFtHUievHUmrdv6aVtif` | Deploy payer and upgrade authority. Kept offline. |
| Operator backup | `6LGma71VXG5Fu9LjhccKiNGFYtxXEKDUShxVxx3vFR44` | Second signer for `rotate_operators`. Cold. |
| Operator tertiary | `BKf7yFUUSmtWRKDquiSehw7nDEWgJXPE4ZzdyWFZyLgC` | Hot key for the settlement bot and scheduler on Railway. |
| Program keypair | `9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286` | Only needed for the first deploy. |

Keys live in `ops/keys/` (gitignored) and in an offline backup. The
program keypair exists only in the backup: the
`target/deploy/last_cat_standing-keypair.json` that `anchor build`
generates is a different, throwaway key.

Secrets never enter the repo. A local `.env` holds the Helius mainnet RPC
URL and the two Neon connection strings. The pooled string goes to the
Worker; the direct one goes to the indexer.

## First deploy

### 1. Build and check the binary

```bash
anchor build
```

Without `--features testing`, the build compiles in the mainnet mint and
operator keys. To confirm which mint is in the binary:

```bash
node -e "
const bs58=require('bs58'),fs=require('fs');
const so=fs.readFileSync('target/deploy/last_cat_standing.so');
const dec=b=>Buffer.from((bs58.default||bs58).decode(b));
const check=p=>{let f=0;for(let i=0;i<32;i+=4)if(so.indexOf(p.subarray(i,i+4))!==-1)f++;return f+'/8'};
console.log('mainnet mint:',check(dec('5gTPspC2ricuGWiYQ4Ghausg8fsq7uCrGgSVACatcoin')));
console.log('testing mint:',check(dec('CM4Xh7XWb1dQY2BRYpb8qiiR4UsH6wVrsPJfnJNWTWr5')));
"
```

Expect `8/8` for mainnet and `0/8` for testing. eBPF loads a 32-byte
constant as eight 4-byte immediates, so the check searches chunks rather
than the whole key.

### 2. Deploy the program

Fund the operator primary with about 2.8 SOL. The ProgramData rent is
the bulk of it.

```bash
solana program deploy \
  --url "$HELIUS_RPC_URL" \
  --keypair ops/keys/operator-primary.json \
  --program-id <offline-backup>/last_cat_standing-keypair.json \
  target/deploy/last_cat_standing.so
```

Leave out `--final` so the program stays upgradeable. Then run
`solana program show 9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286` and
check that the authority is the operator primary.

### 3. Initialize the game

```bash
npx tsx ops/scripts/mainnet-init.ts
```

This calls `initialize_game` with the operator primary and creates the
three game PDAs. Running it again only prints the existing state.

### 4. Database

Apply every file in `backend/db/migrations/` in order, using the direct
(non-pooled) connection string. See `backend/db/README.md`.

### 5. API

```bash
cd backend/api
npx wrangler secret put DATABASE_URL --env mainnet   # pooled connection string
npx wrangler deploy --env mainnet
```

`wrangler.toml` routes the custom domain and turns off `workers.dev` for
mainnet. Check it with `curl https://api.lastcatstanding.net/api/health`.

### 6. Indexer

Create a Railway service from this repo with **Root Directory**
`backend/indexer`. The Dockerfile expects that directory as its build
context; a repo-root build is detected as Rust and fails. Railway
redeploys on every push to `master`.

Set the variables listed in `backend/indexer/.env.example` for mainnet.
Three independent switches control what the process does beyond indexing:

| Variable | Effect |
|-|-|
| `ENABLE_SETTLEMENT_BOT` | Calls `claim_pot` when a round expires. Needs the operator key (`OPERATOR_HOT_KEY_B58` or `OPERATOR_HOT_KEY_PATH`). |
| `ENABLE_AUTO_START_ROUND` | After settling, also calls `start_round`. Off by default, so rounds start only when someone starts them. |
| `ENABLE_SCHEDULER` | Starts rounds at the UTC times in `SCHEDULED_STARTS_UTC`, with Telegram announcements before each one. |

### 7. Web app

`app/.env.production` is committed with placeholder RPC URLs. Put the
real values in `app/.env.production.local` (gitignored), which Vite
loads with higher priority. Then build and deploy:

```bash
cd app
npm run build
npx wrangler pages deploy build --project-name=lastcatstanding --branch=main
```

Custom domains are attached in the Pages dashboard. The `www` to apex
redirect is a zone-level Redirect Rule, because a Pages `_redirects`
file cannot redirect across hosts.

The CSP in `svelte.config.js` allows the Cloudflare Web Analytics beacon
that Pages injects. Without that, the beacon is blocked silently.

## Running rounds

`start_round` needs `seed_vault` to hold at least `min_buy` (1,000
$CATCOIN). It moves everything above `min_buy` into the pot and always
leaves `min_buy` behind. Because `claim_pot` only adds to the seed, the
floor holds once it has been funded.

**Fund the seed.** Send $CATCOIN plus a little SOL to a deposit wallet
at `ops/keys/seed-deposit.json`, then run:

```bash
npx tsx ops/scripts/mainnet-seed.ts
```

The script calls `deposit` with the wallet's whole balance. The program
routes a deposit to `vault` only while a round is live and its timer
has started; otherwise the deposit goes to `seed_vault`.

**Start a round** manually with
`npx tsx ops/scripts/mainnet-start-round.ts`, or let the scheduler or
auto-start do it. The timer only begins at the first `enter_round`.

**Add to a live pot.** `deposit` does this once the timer is running. To
add to an active round with no entries yet, use
`ops/scripts/mainnet-boost-pot.ts`, which transfers straight to the
`vault` PDA. The web app shows the vault balance live.

**Check state.** Use `curl https://api.lastcatstanding.net/api/health`,
or query the `rounds` table with `psql`.

## Upgrades

1. Run `anchor build`.
2. Compare the new `.so` size with the on-chain `Data Length`
   (`solana program show 9MNao…`). If the binary grew, extend the
   program first:

   ```bash
   solana program extend 9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286 <extra_bytes> \
     --url "$HELIUS_RPC_URL" -k ops/keys/operator-primary.json
   ```

3. Deploy by **program address**, never with the `target/deploy`
   keypair. That keypair is a throwaway, and passing it creates a new
   program instead of upgrading this one.

   ```bash
   solana program deploy \
     --url "$HELIUS_RPC_URL" \
     --keypair ops/keys/operator-primary.json \
     --program-id 9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286 \
     --upgrade-authority ops/keys/operator-primary.json \
     target/deploy/last_cat_standing.so
   ```

4. Check that the deployed bytes match the build:

   ```bash
   solana program dump 9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286 /tmp/onchain.so --url "$HELIUS_RPC_URL"
   cmp <(head -c "$(wc -c < target/deploy/last_cat_standing.so)" /tmp/onchain.so) \
       target/deploy/last_cat_standing.so && echo "on-chain == built .so"
   ```

5. If the IDL changed, run `npm run sync-idl` in `backend/indexer` and
   commit `src/idl.json`.

**Order matters when account lists change.** The web app, the indexer
bots and the program must agree on every instruction's accounts. Deploy
in this order: program, then bots, then web app. Do it when no round is
live. Roll back in the reverse order. A client built for a different
account list fails every transaction it sends, though no funds are put
at risk.

## Costs

| Item | Approximate cost |
|-|-|
| Program deploy (ProgramData rent) | 2.68 SOL |
| `initialize_game` (three PDAs) | 0.007 SOL |
| Per round (`start_round` + `claim_pot`) | 0.00001 SOL |
