<script lang="ts">
	import {
		isActive,
		potAmount,
		winnerAmount,
		lastBuyer,
		entryCount,
		round,
		seedAmount,
		deadline,
		hasGameState,
	} from '$lib/stores/game';
	import { secondsLeft } from '$lib/stores/clock';
	import {
		truncateAddress,
		formatTokenAmountFull,
		solscanAddress,
	} from '$lib/utils/format';
	import { DECIMALS, BURN_FEE_BPS, SEED_FEE_BPS } from '$lib/solana/constants';
	import { PublicKey } from '@solana/web3.js';

	let { hidden = false }: { hidden?: boolean } = $props();

	// Two distinct end-of-round states the spec requires us to render
	// differently:
	//   - Expired but not yet settled on-chain (is_active=true, deadline>0
	//     AND now passed it): show a passive "awaiting settlement" status.
	//     No winner crowning, no payout amount finalized — claim_pot still
	//     has to run.
	//   - Already settled (is_active=false): show the full crowning UI with
	//     winner, payout breakdown, and seed for the next round.
	//
	// Important: `$secondsLeft` returns -1 when `deadline=0` (a freshly
	// started round waiting for the first entry). We must NOT treat that
	// sentinel as "expired" — otherwise the banner flashes "ROUND N
	// EXPIRED" the moment start_round lands.
	let deadlinePassed = $derived($deadline > 0 && $secondsLeft <= 0);
	let awaitingSettle = $derived($isActive && deadlinePassed);
	// Gate the "settled" variant on having a real GameState AND a
	// round that actually finished (round > 0). Without these guards
	// the initial null state (isActive=false, round=0) shows "ROUND 0
	// OVER" on first paint.
	let settled = $derived($hasGameState && !$isActive && $round > 0);
	let visible = $derived(!hidden && (awaitingSettle || settled));

	let winnerB58 = $derived(
		$lastBuyer && !$lastBuyer.equals(PublicKey.default)
			? $lastBuyer.toBase58()
			: ''
	);
	let winnerAddr = $derived(
		winnerB58 ? truncateAddress(winnerB58, 6) : '…'
	);

	let burned = $derived(Math.floor(($potAmount * BURN_FEE_BPS) / 10000));
	let seed = $derived(Math.floor(($potAmount * SEED_FEE_BPS) / 10000));
</script>

{#if visible}
	<section class="round-over animate-fade-in" aria-live="polite">
		{#if awaitingSettle}
			<div class="header">
				<div class="label">ROUND {$round} EXPIRED</div>
				<div class="title">Awaiting on-chain settlement…</div>
			</div>

			<div class="awaiting-row">
				<div class="hint">Provisional Last Cat</div>
				{#if winnerB58}
					<a
						class="winner-addr mono"
						href={solscanAddress(winnerB58)}
						target="_blank"
						rel="noopener noreferrer"
						title="View on Solscan"
					>
						{winnerAddr} ↗
					</a>
				{:else}
					<div class="winner-addr mono">{winnerAddr}</div>
				{/if}
			</div>

			<div class="stay-tuned">
				<span class="pulse-dot" aria-hidden="true"></span>
				The pot is locked while <span class="mono">claim_pot</span> runs on-chain. Final payout will appear once the transaction confirms.
			</div>
		{:else}
			<div class="header">
				<div class="label">ROUND {$round} OVER</div>
				<div class="title">The cat has been crowned 👑</div>
			</div>

			<div class="winner-row">
				<div class="winner-block">
					<div class="hint">Winner</div>
					{#if winnerB58}
						<a
							class="winner-addr mono"
							href={solscanAddress(winnerB58)}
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
						{formatTokenAmountFull($winnerAmount, DECIMALS)} $CAT
					</div>
				</div>
			</div>

			<div class="breakdown">
				<div class="breakdown-row">
					<span>🔥 Burned (5%)</span>
					<span class="mono">{formatTokenAmountFull(burned, DECIMALS)} $CAT</span>
				</div>
				<div class="breakdown-row">
					<span>🌱 Next round seed (5%)</span>
					<span class="mono">{formatTokenAmountFull(seed, DECIMALS)} $CAT</span>
				</div>
				<div class="breakdown-row muted">
					<span>Total entries</span>
					<span class="mono">{$entryCount}</span>
				</div>
			</div>

			<div class="stay-tuned">
				<span class="pulse-dot" aria-hidden="true"></span>
				{#if $seedAmount > 0}
					Next round seeded with
					<span class="mono text-gold">{formatTokenAmountFull($seedAmount, DECIMALS)} $CAT</span>
					- starting soon
				{:else}
					Stay tuned - a new round will begin soon
				{/if}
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

	/* Awaiting-settlement variant: same border treatment as winner-row but
	   centered, since we only show the provisional Last Cat — no payout
	   number yet. */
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
