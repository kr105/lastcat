<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { historyStore } from '$lib/stores/history';
	import type { PastRound } from '$lib/types';
	import {
		truncateAddress,
		formatTokenAmountFull,
		formatTimeAgo,
		formatDateTime,
		formatDuration,
		solscanAddress,
		solscanTx,
	} from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import Navbar from '../../../components/Navbar.svelte';
	import Footer from '../../../components/Footer.svelte';

	let round = $state<PastRound | null>(null);
	let loading = $state(true);
	let notFound = $state(false);

	let roundId = $derived(parseInt($page.params.id ?? '', 10));

	onMount(async () => {
		if (Number.isNaN(roundId) || roundId <= 0) {
			notFound = true;
			loading = false;
			return;
		}
		const r = await historyStore.fetchOne(roundId);
		if (!r) {
			notFound = true;
		} else {
			round = r;
		}
		loading = false;
	});
</script>

<svelte:head>
	<title>
		{round ? `Round #${round.round} — Last Cat Standing` : 'Round — Last Cat Standing'}
	</title>
</svelte:head>

<div class="app">
	<Navbar />

	<main>
		<div class="back">
			<a href="/">← Back to home</a>
		</div>

		{#if loading}
			<div class="state">Loading round...</div>
		{:else if notFound}
			<div class="state error">
				<div class="big">Round #{roundId} not found</div>
				<div class="sub">It may not have happened yet, or the indexer is still catching up.</div>
				<a class="cta" href="/">Back to the game →</a>
			</div>
		{:else if round}
			<header class="round-header">
				<div class="label">ROUND</div>
				<div class="number mono">#{round.round}</div>
				<div class="when">
					Won {formatTimeAgo(round.endedAt)}
					<span class="dot">·</span>
					{formatDateTime(round.endedAt)}
				</div>
			</header>

			<section class="hero-stat">
				<div class="hero-label">Winner took home</div>
				<div class="hero-amount mono text-gold">
					{formatTokenAmountFull(round.winnerPayout, DECIMALS)} $CAT
				</div>
				<a
					class="hero-winner mono"
					href={solscanAddress(round.winner)}
					target="_blank"
					rel="noopener noreferrer"
				>
					{truncateAddress(round.winner, 6)} ↗
				</a>
			</section>

			<section class="grid">
				<div class="card">
					<div class="card-label">Final pot</div>
					<div class="card-value mono">{formatTokenAmountFull(round.finalPot, DECIMALS)} $CAT</div>
				</div>
				<div class="card">
					<div class="card-label">Burned 🔥</div>
					<div class="card-value mono text-red">
						{formatTokenAmountFull(round.burnedAmount, DECIMALS)} $CAT
					</div>
				</div>
				<div class="card">
					<div class="card-label">Seed for next round 🌱</div>
					<div class="card-value mono text-cyan">
						{formatTokenAmountFull(round.seedAmount, DECIMALS)} $CAT
					</div>
				</div>
				<div class="card">
					<div class="card-label">Round duration</div>
					<div class="card-value mono">{formatDuration(round.durationSec)}</div>
				</div>
				<div class="card">
					<div class="card-label">Total entries</div>
					<div class="card-value mono">{round.totalEntries}</div>
				</div>
				<div class="card">
					<div class="card-label">Unique players</div>
					<div class="card-value mono">{round.uniquePlayers}</div>
				</div>
			</section>

			<section class="timeline">
				<div class="timeline-label">TIMELINE</div>
				<div class="timeline-rows">
					<div class="timeline-row">
						<span class="t-label">Started</span>
						<span class="t-value mono">{formatDateTime(round.startedAt)}</span>
					</div>
					<div class="timeline-row">
						<span class="t-label">Ended</span>
						<span class="t-value mono">{formatDateTime(round.endedAt)}</span>
					</div>
					<div class="timeline-row">
						<span class="t-label">Lasted</span>
						<span class="t-value mono">{formatDuration(round.durationSec)}</span>
					</div>
				</div>
			</section>

			<section class="proofs">
				<div class="timeline-label">ON-CHAIN PROOFS</div>
				<a
					class="proof"
					href={solscanTx(round.winningEntryTxSignature)}
					target="_blank"
					rel="noopener noreferrer"
				>
					<div class="proof-icon">🐱</div>
					<div class="proof-body">
						<div class="proof-title">Winning entry</div>
						<div class="proof-sub mono">{truncateAddress(round.winningEntryTxSignature, 8)}</div>
					</div>
					<div class="proof-arrow">↗</div>
				</a>
				<a
					class="proof"
					href={solscanTx(round.claimTxSignature)}
					target="_blank"
					rel="noopener noreferrer"
				>
					<div class="proof-icon">💸</div>
					<div class="proof-body">
						<div class="proof-title">Payout (claim_pot)</div>
						<div class="proof-sub mono">{truncateAddress(round.claimTxSignature, 8)}</div>
					</div>
					<div class="proof-arrow">↗</div>
				</a>
				<a
					class="proof"
					href={solscanAddress(round.winner)}
					target="_blank"
					rel="noopener noreferrer"
				>
					<div class="proof-icon">👑</div>
					<div class="proof-body">
						<div class="proof-title">Winner address</div>
						<div class="proof-sub mono">{truncateAddress(round.winner, 8)}</div>
					</div>
					<div class="proof-arrow">↗</div>
				</a>
			</section>
		{/if}
	</main>

	<Footer />
</div>

<style>
	.app {
		min-height: 100vh;
		max-width: 100vw;
		overflow-x: hidden;
	}

	main {
		max-width: 720px;
		margin: 0 auto;
		padding: 24px 24px 60px;
	}

	.back {
		margin-bottom: 16px;
	}

	.back a {
		font-size: 13px;
		color: var(--text-secondary);
		text-decoration: none;
	}

	.back a:hover {
		color: var(--accent-cyan);
	}

	.state {
		text-align: center;
		padding: 80px 24px;
		color: var(--text-muted);
	}

	.state .big {
		font-size: 22px;
		font-weight: 700;
		color: var(--text-primary);
		margin-bottom: 8px;
	}

	.state .sub {
		font-size: 14px;
		margin-bottom: 24px;
	}

	.state .cta {
		display: inline-block;
		padding: 12px 24px;
		background: var(--accent-gold);
		color: #000;
		border-radius: var(--radius-sm);
		font-weight: 700;
		text-decoration: none;
	}

	.round-header {
		text-align: center;
		padding: 24px 0 32px;
	}

	.label {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 2px;
		color: var(--text-muted);
	}

	.number {
		font-size: 56px;
		font-weight: 800;
		color: var(--accent-gold);
		line-height: 1.05;
		margin-top: 4px;
	}

	.when {
		margin-top: 8px;
		font-size: 13px;
		color: var(--text-muted);
	}

	.dot {
		opacity: 0.5;
		margin: 0 6px;
	}

	.hero-stat {
		text-align: center;
		padding: 28px 24px;
		margin-bottom: 24px;
		background: linear-gradient(135deg,
			rgba(250, 204, 21, 0.06),
			rgba(250, 204, 21, 0.02));
		border: 1px solid rgba(250, 204, 21, 0.35);
		border-radius: var(--radius);
		box-shadow: 0 0 32px rgba(250, 204, 21, 0.06);
	}

	.hero-label {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 1.4px;
		color: var(--text-muted);
	}

	.hero-amount {
		font-size: 38px;
		font-weight: 800;
		margin: 6px 0 8px;
	}

	.hero-winner {
		display: inline-block;
		font-size: 14px;
		color: var(--text-secondary);
		text-decoration: underline;
		text-decoration-color: rgba(255, 255, 255, 0.18);
		text-underline-offset: 3px;
	}

	.hero-winner:hover {
		color: var(--text-primary);
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 12px;
		margin-bottom: 28px;
	}

	.card {
		padding: 16px 14px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
		text-align: center;
	}

	.card-label {
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 1px;
		color: var(--text-muted);
		text-transform: uppercase;
	}

	.card-value {
		font-size: 16px;
		font-weight: 700;
		margin-top: 6px;
	}

	.timeline,
	.proofs {
		margin-bottom: 28px;
	}

	.timeline-label {
		font-family: var(--font-mono);
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 1.4px;
		color: var(--accent-cyan);
		margin-bottom: 10px;
		padding-left: 4px;
	}

	.timeline-rows {
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
	}

	.timeline-row {
		display: flex;
		justify-content: space-between;
		padding: 12px 16px;
		border-bottom: 1px solid var(--surface-border);
	}

	.timeline-row:last-child {
		border-bottom: none;
	}

	.t-label {
		font-size: 13px;
		color: var(--text-secondary);
	}

	.t-value {
		font-size: 13px;
		color: var(--text-primary);
	}

	.proofs {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.proof {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 14px 16px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
		text-decoration: none;
		color: inherit;
		transition: border-color 0.18s, background 0.18s;
	}

	.proof:hover {
		border-color: var(--accent-cyan);
		background: rgba(103, 232, 249, 0.04);
	}

	.proof-icon {
		font-size: 22px;
		flex-shrink: 0;
	}

	.proof-body {
		flex: 1;
		min-width: 0;
	}

	.proof-title {
		font-size: 13px;
		font-weight: 600;
		color: var(--text-primary);
	}

	.proof-sub {
		font-size: 11px;
		color: var(--text-muted);
		margin-top: 2px;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.proof-arrow {
		font-size: 16px;
		color: var(--text-muted);
	}

	@media (max-width: 640px) {
		main {
			padding: 16px 16px 48px;
		}
		.number {
			font-size: 44px;
		}
		.hero-amount {
			font-size: 28px;
		}
		.grid {
			grid-template-columns: repeat(2, 1fr);
		}
	}
</style>
