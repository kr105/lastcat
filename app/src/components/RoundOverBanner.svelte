<script lang="ts">
	import {
		isActive,
		round,
		seedAmount,
		hasGameState,
		potAmount,
	} from '$lib/stores/game';
	import { latestSettlement } from '$lib/stores/settlement';
	import { historyStore } from '$lib/stores/history';
	import {
		truncateAddress,
		formatTokenAmountFull,
		solscanAddress,
	} from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';

	let { hidden = false }: { hidden?: boolean } = $props();

	// CRITICAL: `game.round` in chain state is the NEXT round to be
	// played. claim_pot emits `RoundWon{round: N}` and THEN bumps to
	// N+1 on the same instruction, so after settlement the on-chain
	// `round` field is one ahead of the round that just ended. The
	// banner's "ROUND X OVER" title and the lookup key both have to
	// use (chain round - 1), otherwise we'd mislabel the round and
	// the settled-row match would always fail ("Loading from indexer"
	// forever).
	let justEndedRound = $derived($round > 0 ? $round - 1 : 0);

	// Settled-round data sources, in priority order:
	//   1. `latestSettlement`. decoded directly from the `RoundWon`
	//      event log via the WS subscription. Arrives within ~1-2s of
	//      claim_pot confirming, and is identical on every client.
	//   2. `historyStore` row. the indexer's Postgres write, exposed
	//      via /api/rounds. Slightly slower (indexer has to flush) but
	//      survives a page refresh where the in-memory WS store
	//      doesn't.
	//
	// We deliberately never read the *live* GameState for settled-round
	// numbers: post-claim_pot the vault is drained and last_buyer /
	// entry_count are reset to zero, which would render all zeros and
	// a "…" winner for a second or two before historyStore catches up.
	interface SettledView {
		round: number;
		winner: string;
		winnerPayout: number;
		finalPot: number;
		seedAmount: number;
		seedCut: number;
		poolCut: number;
		burnCut: number;
		totalEntries: number;
	}

	let settledView = $derived<SettledView | undefined>(
		(() => {
			const ls = $latestSettlement;
			if (ls && ls.round === justEndedRound) {
				return {
					round: ls.round,
					winner: ls.winner,
					winnerPayout: ls.winnerPayout,
					finalPot: ls.finalPot,
					seedAmount: ls.seedAmount,
					seedCut: ls.seedCut,
					// RoundWon carries seedCut/burnCut directly, so the held-time
					// pool is exactly whatever's left of finalPot. See
					// settlement.ts:16-20.
					poolCut: Math.max(0, ls.finalPot - ls.winnerPayout - ls.seedCut - ls.burnCut),
					burnCut: ls.burnCut,
					totalEntries: ls.totalEntries,
				};
			}
			const h = $historyStore.rounds.find((r) => r.round === justEndedRound);
			if (h) {
				return {
					round: h.round,
					winner: h.winner,
					winnerPayout: h.winnerPayout,
					finalPot: h.finalPot,
					seedAmount: h.seedAmount,
					// The indexer API only persists a combined seed+pool
					// remainder (PastRound has no discrete seedCut/poolCut
					// columns), so this fallback can't split the two apart.
					// Attribute the whole remainder to "seed" and show pool
					// as 0 rather than guess a split -- still reconciles
					// exactly to finalPot. This path is rare (page refresh
					// mid-grace while the indexer lags); the live
					// `latestSettlement` branch above has the real numbers.
					seedCut: Math.max(0, h.finalPot - h.winnerPayout - h.burned),
					poolCut: 0,
					burnCut: h.burned,
					totalEntries: h.totalEntries,
				};
			}
			return undefined;
		})()
	);

	// Any tokens that have been sent directly to the vault PDA while
	// the game is between rounds. The vault is an SPL token account so
	// anyone can transfer into it; start_round absorbs whatever is
	// there into the new pot. Show it here so manual "pot boost"
	// deposits are visible to players instead of looking like they
	// vanished.
	//
	// $potAmount is already `max(live vault balance, gameState.pot_amount)`
	// and gameState.pot_amount is 0 between rounds, so this is just the
	// live vault balance.
	let pendingBoost = $derived($potAmount);

	// Gate the settled variant on having a real GameState AND a round
	// that actually finished (round > 0). Without these guards the
	// initial null state (isActive=false, round=0) shows "ROUND 0 OVER"
	// on first paint.
	//
	// Note: we no longer render an "awaiting settlement" variant here.
	// While the round is active-but-past-deadline the CountdownTimer
	// owns the "Waiting for network confirmation…" state; once the
	// chain flips is_active=false the banner takes over with the real
	// numbers from latestSettlement / historyStore.
	let settled = $derived($hasGameState && !$isActive && $round > 0);
	let visible = $derived(!hidden && settled);

	let winnerAddr = $derived(
		settledView?.winner ? truncateAddress(settledView.winner, 6) : '…'
	);

	// Retry the history load while we're in the settled state but
	// neither latestSettlement nor historyStore has a row yet. This is
	// the rare case where the user refreshed mid-grace (losing the
	// in-memory settlement record) AND the indexer is lagging. The
	// subscription.ts fires a single load() after claim_pot; this
	// backs it up with a 3s retry loop.
	let retryTimer: ReturnType<typeof setTimeout> | null = null;
	$effect(() => {
		if (!settled || settledView) {
			if (retryTimer) {
				clearTimeout(retryTimer);
				retryTimer = null;
			}
			return;
		}
		if (retryTimer !== null) return;
		const poll = () => {
			historyStore.load().catch(() => {});
			retryTimer = setTimeout(poll, 3000);
		};
		retryTimer = setTimeout(poll, 3000);
		return () => {
			if (retryTimer) {
				clearTimeout(retryTimer);
				retryTimer = null;
			}
		};
	});
</script>

{#if visible}
	<section class="round-over animate-fade-in" aria-live="polite">
		<div class="header">
			<div class="label">ROUND {justEndedRound} OVER</div>
			<div class="title">The cat has been crowned 👑</div>
		</div>

		{#if settledView}
			<div class="winner-row">
				<div class="winner-block">
					<div class="hint">Winner</div>
					{#if settledView.winner}
						<a
							class="winner-addr mono"
							href={solscanAddress(settledView.winner)}
							target="_blank"
							rel="noopener noreferrer"
							title="View winner on Solscan"
						>
							{winnerAddr} ↗
						</a>
					{:else}
						<div class="winner-addr mono">{winnerAddr}</div>
					{/if}
				</div>
				<div class="winner-block right">
					<div class="hint">Payout</div>
					<div class="winner-amount mono text-gold">
						{formatTokenAmountFull(settledView.winnerPayout, DECIMALS)} $CATCOIN
					</div>
				</div>
			</div>

			<div class="breakdown">
				<div class="breakdown-row">
					<span>⏳ Held-time pool (up to 20%)</span>
					<span class="mono">{formatTokenAmountFull(settledView.poolCut, DECIMALS)} $CATCOIN</span>
				</div>
				<div class="breakdown-row">
					<span>🌱 Next round seed (min 10%)</span>
					<span class="mono">{formatTokenAmountFull(settledView.seedCut, DECIMALS)} $CATCOIN</span>
				</div>
				<div class="breakdown-row">
					<span>🔥 Burned (10%)</span>
					<span class="mono">{formatTokenAmountFull(settledView.burnCut, DECIMALS)} $CATCOIN</span>
				</div>
				<div class="breakdown-row muted">
					<span>Total entries</span>
					<span class="mono">{settledView.totalEntries}</span>
				</div>
			</div>
		{:else}
			<!--
				Neither the in-memory RoundWon event nor the indexer
				Postgres row is available yet. Rare. usually means a
				page refresh mid-settle combined with indexer lag. Show
				a compact placeholder instead of stale zeros from the
				reset GameState.
			-->
			<div class="awaiting-row">
				<div class="hint">Finalizing results…</div>
				<div class="winner-addr mono">Loading from indexer</div>
			</div>
		{/if}

		<div class="stay-tuned">
			<span class="pulse-dot" aria-hidden="true"></span>
			{#if $seedAmount > 0}
				Next round seeded with
				<span class="mono text-gold">{formatTokenAmountFull($seedAmount, DECIMALS)} $CATCOIN</span>
				- starting soon
			{:else}
				Stay tuned - a new round will begin soon
			{/if}
		</div>

		{#if pendingBoost > 0}
			<!--
				Direct transfers to the vault PDA (anyone can "pot boost"
				the next round by sending $CATCOIN to it). start_round will
				absorb this into the new pot. Show it so the deposit
				doesn't look like it disappeared into the void.
			-->
			<div class="boost-row">
				<span class="boost-icon" aria-hidden="true">⚡</span>
				<span class="boost-text">
					Pot boost waiting in vault:
					<span class="mono text-gold">{formatTokenAmountFull(pendingBoost, DECIMALS)} $CATCOIN</span>
				</span>
				<span class="boost-sub">rolls into next round</span>
			</div>
		{/if}
	</section>
{/if}

<style>
	.round-over {
		max-width: 560px;
		margin: 16px auto 32px;
		padding: 24px 28px;
		background: linear-gradient(135deg,
			rgba(15, 18, 30, 0.85),
			rgba(20, 14, 30, 0.85));
		border: 1px solid rgba(250, 204, 21, 0.35);
		border-radius: 14px;
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		box-shadow:
			0 0 32px rgba(250, 204, 21, 0.08),
			0 8px 28px rgba(0, 0, 0, 0.4);
	}

	.header {
		text-align: center;
		margin-bottom: 18px;
	}

	.label {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 2px;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.title {
		font-size: 22px;
		font-weight: 700;
		margin-top: 6px;
		color: var(--accent-gold, #facc15);
	}

	.winner-row {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 16px;
		padding: 14px 0;
		border-top: 1px solid rgba(255, 255, 255, 0.06);
		border-bottom: 1px solid rgba(255, 255, 255, 0.06);
		margin-bottom: 14px;
	}

	.winner-block.right { text-align: right; }

	/* Awaiting-settlement variant (and post-settle "finalizing"
	   placeholder): same border treatment as winner-row but centered,
	   since we only show a single line. */
	.awaiting-row {
		text-align: center;
		padding: 14px 0;
		border-top: 1px solid rgba(255, 255, 255, 0.06);
		border-bottom: 1px solid rgba(255, 255, 255, 0.06);
		margin-bottom: 14px;
	}

	.hint {
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 1px;
		color: var(--text-muted);
		margin-bottom: 4px;
	}

	.winner-addr {
		display: inline-block;
		font-size: 16px;
		color: var(--text-secondary);
		text-decoration: underline;
		text-decoration-color: rgba(255, 255, 255, 0.15);
		text-underline-offset: 3px;
	}

	a.winner-addr:hover {
		color: var(--text-primary);
		text-decoration-color: currentColor;
	}

	.winner-amount {
		font-size: 22px;
		font-weight: 700;
	}

	.breakdown {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-bottom: 18px;
	}

	.breakdown-row {
		display: flex;
		justify-content: space-between;
		font-size: 12px;
		color: var(--text-secondary);
	}

	.breakdown-row.muted {
		color: var(--text-muted);
		padding-top: 6px;
		border-top: 1px dashed rgba(255, 255, 255, 0.06);
	}

	.boost-row {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		margin-top: 10px;
		padding: 10px 14px;
		background: rgba(250, 204, 21, 0.08);
		border: 1px dashed rgba(250, 204, 21, 0.4);
		border-radius: 8px;
		font-size: 13px;
		color: var(--text-secondary);
		text-align: center;
	}

	.boost-icon {
		font-size: 16px;
	}

	.boost-text {
		font-weight: 600;
		color: var(--text-primary);
	}

	.boost-sub {
		font-size: 11px;
		color: var(--text-muted);
		font-style: italic;
	}

	.stay-tuned {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		padding: 10px;
		background: rgba(103, 232, 249, 0.06);
		border: 1px dashed rgba(103, 232, 249, 0.3);
		border-radius: 8px;
		color: var(--accent-cyan, #67e8f9);
		font-size: 13px;
		font-weight: 600;
		text-align: center;
	}

	.pulse-dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--accent-cyan, #67e8f9);
		box-shadow: 0 0 12px var(--accent-cyan, #67e8f9);
		animation: pulse-dot 1.4s ease-in-out infinite;
	}

	@keyframes pulse-dot {
		0%, 100% { opacity: 1; transform: scale(1); }
		50% { opacity: 0.5; transform: scale(1.4); }
	}

	@media (max-width: 640px) {
		.round-over {
			margin: 12px 16px 24px;
			padding: 20px 18px;
		}
		.title { font-size: 18px; }
		.winner-amount { font-size: 18px; }
	}
</style>
