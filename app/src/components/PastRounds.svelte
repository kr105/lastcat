<script lang="ts">
	import { onMount } from 'svelte';
	import { historyStore } from '$lib/stores/history';
	import { publicKey } from '$lib/stores/wallet';
	import {
		truncateAddress,
		formatTokenAmountFull,
		formatTimeAgo,
	} from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';

	onMount(() => {
		historyStore.load();
	});

	let rounds = $derived($historyStore.rounds);
	let loading = $derived($historyStore.loading);
	let error = $derived($historyStore.error);

	let recent = $derived(rounds.slice(0, 5));
	let topJuicy = $derived(
		[...rounds].sort((a, b) => b.winnerPayout - a.winnerPayout).slice(0, 5)
	);

	function isYou(addr: string): boolean {
		return $publicKey?.toBase58() === addr;
	}
</script>

<section class="history">
	<div class="section-header">
		<span class="trophy" aria-hidden="true">🏆</span>
		<span class="section-title">HALL OF CATS</span>
	</div>

	{#if loading}
		<div class="state">Loading recent rounds...</div>
	{:else if error}
		<div class="state error">Couldn't load history: {error}</div>
	{:else if rounds.length === 0}
		<div class="state">No rounds finished yet — be the first cat to win.</div>
	{:else}
		<div class="tables">
			<div class="table">
				<div class="table-header">
					<span class="table-label">LATEST ROUNDS</span>
					<span class="table-hint">last 5</span>
				</div>
				<ul class="list">
					{#each recent as r (r.round)}
						<li>
							<a class="row" class:you={isYou(r.winner)} href="/round/{r.round}">
								<span class="round-num mono">#{r.round}</span>
								<span class="winner mono">
									{isYou(r.winner) ? 'YOU' : truncateAddress(r.winner)}
								</span>
								<span class="payout mono text-gold">
									{formatTokenAmountFull(r.winnerPayout, DECIMALS)} $CAT
								</span>
								<span class="time mono">{formatTimeAgo(r.endedAt)}</span>
							</a>
						</li>
					{/each}
				</ul>
			</div>

			<div class="table">
				<div class="table-header">
					<span class="table-label">TOP JUICIEST</span>
					<span class="table-hint">biggest payouts</span>
				</div>
				<ul class="list">
					{#each topJuicy as r, i (r.round)}
						<li>
							<a class="row" class:you={isYou(r.winner)} href="/round/{r.round}">
								<span class="rank mono" class:gold={i === 0}>
									{i === 0 ? '👑' : `#${i + 1}`}
								</span>
								<span class="winner mono">
									{isYou(r.winner) ? 'YOU' : truncateAddress(r.winner)}
								</span>
								<span class="payout mono text-gold">
									{formatTokenAmountFull(r.winnerPayout, DECIMALS)} $CAT
								</span>
								<span class="round-tag mono">round #{r.round}</span>
							</a>
						</li>
					{/each}
				</ul>
			</div>
		</div>
	{/if}
</section>

<style>
	.history {
		max-width: 560px;
		margin: 0 auto 24px;
		padding: 0 24px;
	}

	.section-header {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 16px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 1px;
		color: var(--text-muted);
	}

	.trophy {
		font-size: 13px;
	}

	.section-title {
		font-weight: 700;
	}

	.tables {
		display: flex;
		flex-direction: column;
		gap: 24px;
	}

	.table-header {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		margin-bottom: 8px;
		padding: 0 4px;
	}

	.table-label {
		font-family: var(--font-mono);
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 1.2px;
		color: var(--accent-cyan);
	}

	.table-hint {
		font-family: var(--font-mono);
		font-size: 10px;
		color: var(--text-muted);
	}

	.state {
		padding: 24px;
		text-align: center;
		color: var(--text-muted);
		font-size: 13px;
		font-style: italic;
		background: var(--surface);
		border: 1px dashed var(--surface-border);
		border-radius: var(--radius-sm);
	}

	.state.error {
		color: var(--critical-red);
		border-color: rgba(248, 113, 113, 0.4);
	}

	.list {
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.list li {
		list-style: none;
	}

	.row {
		display: grid;
		grid-template-columns: 36px 1fr auto auto;
		align-items: center;
		gap: 12px;
		padding: 10px 14px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
		transition: background 0.18s, border-color 0.18s, transform 0.18s;
		text-decoration: none;
		color: inherit;
	}

	.row:hover {
		border-color: var(--accent-cyan);
		background: rgba(103, 232, 249, 0.04);
		text-decoration: none;
	}

	.row.you {
		border-color: var(--accent-gold);
		background: rgba(250, 204, 21, 0.06);
	}

	.row.you:hover {
		border-color: var(--accent-gold);
		background: rgba(250, 204, 21, 0.1);
	}

	.round-num,
	.rank {
		font-size: 12px;
		color: var(--text-muted);
		text-align: left;
	}

	.rank.gold {
		color: var(--accent-gold);
		font-size: 14px;
	}

	.winner {
		font-size: 13px;
		color: var(--text-secondary);
		text-align: left;
	}

	.row.you .winner {
		color: var(--accent-gold);
		font-weight: 700;
	}

	.payout {
		font-size: 13px;
		font-weight: 700;
		text-align: right;
		white-space: nowrap;
	}

	.time,
	.round-tag {
		font-size: 11px;
		color: var(--text-muted);
		text-align: right;
		min-width: 64px;
		white-space: nowrap;
	}

	@media (max-width: 480px) {
		.history {
			padding: 0 16px;
		}
		.row {
			grid-template-columns: 30px 1fr auto auto;
			gap: 8px;
			padding: 9px 12px;
		}
		.payout {
			font-size: 12px;
		}
		.time,
		.round-tag {
			font-size: 10px;
			min-width: 52px;
		}
	}
</style>
