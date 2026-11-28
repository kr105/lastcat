<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { PublicKey } from '@solana/web3.js';
	import {
		potAmount,
		winnerAmount,
		lastBuyer,
		entryCount,
		round,
		isActive,
		deadline,
	} from '$lib/stores/game';
	import { recentFeed, uniquePlayerCount } from '$lib/stores/feed';
	import { historyStore } from '$lib/stores/history';
	import { clockStore, secondsLeft, inGracePeriod, timerUrgency } from '$lib/stores/clock';
	import {
		formatTimer,
		formatTokenAmountFull,
		truncateAddress,
	} from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';

	// Broadcaster overlay page. No navbar, no wallet, no CTA. Intended
	// to be captured full-screen for a Pump.fun / Twitch / X livestream
	// feed. Everything here is read-only: all state comes from the
	// live on-chain subscription that +layout.svelte already bootstraps.
	onMount(() => {
		clockStore.start();
		// Kick an initial history load in case the layout one hasn't
		// completed yet by the time the page mounts.
		historyStore.load().catch(() => {});
	});

	onDestroy(() => {
		clockStore.stop();
	});

	// The hero timer. Grace shows 00:00 + "Waiting for network
	// confirmation" so late-entry races look right on stream too.
	let timerText = $derived.by(() => {
		if ($isActive && $deadline === 0) return '--:--';
		if ($secondsLeft < 0) return '--:--';
		return formatTimer($secondsLeft);
	});

	let timerLabel = $derived.by(() => {
		if (!$isActive) return 'Between rounds';
		if ($deadline === 0) return 'Waiting for first entry';
		if ($inGracePeriod) return 'Waiting for network confirmation';
		if ($timerUrgency === 'critical') return 'FINAL SECONDS';
		if ($timerUrgency === 'warning') return 'Running low';
		return 'Countdown';
	});

	let timerColorClass = $derived.by(() => {
		if ($inGracePeriod) return 'tone-cyan';
		if ($timerUrgency === 'critical' || $timerUrgency === 'expired') return 'tone-red';
		if ($timerUrgency === 'warning') return 'tone-orange';
		return 'tone-cyan';
	});

	let lastBuyerB58 = $derived(
		$lastBuyer && !$lastBuyer.equals(PublicKey.default)
			? $lastBuyer.toBase58()
			: ''
	);
	let lastBuyerShort = $derived(
		lastBuyerB58 ? truncateAddress(lastBuyerB58, 6) : '-'
	);

	let pastRounds = $derived($historyStore.rounds.slice(0, 3));
</script>

<svelte:head>
	<title>Last Cat Standing - Live</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="stage">
	<header class="top">
		<div class="brand">
			<img src="/icon-192.png" alt="" class="brand-logo" />
			<div class="brand-text">
				<div class="brand-title-row">
					<span class="brand-title">Last Cat Standing</span>
					<span class="beta-pill">BETA</span>
				</div>
				<div class="brand-url mono">lastcatstanding.net</div>
			</div>
		</div>
		<div class="top-meta">
			<div class="tagline mono">
				Pay 1,000 $CATCOIN. Survive the timer. Win the pot.
			</div>
			<div class="live-chip">
				<span class="live-dot" aria-hidden="true"></span>
				<span class="live-label">LIVE</span>
			</div>
		</div>
	</header>

	<main class="main">
		<div class="hero-row">
			<div class="hero-left">
				<div class="round-pill">ROUND #{$round}</div>
				<div class="timer-wrap {timerColorClass}">
					<div class="timer-glow"></div>
					<div class="timer">{timerText}</div>
					<div class="timer-label">{timerLabel}</div>
				</div>
			</div>

			<div class="hero-right">
				<div class="stat-card pot">
					<div class="stat-label">PRIZE POOL</div>
					<div class="stat-value pot-value mono text-gold">
						{formatTokenAmountFull($potAmount, DECIMALS)}
					</div>
					<div class="stat-unit mono">$CATCOIN</div>
					<div class="stat-sub">
						Winner takes {formatTokenAmountFull($winnerAmount, DECIMALS)}
					</div>
				</div>

				<div class="stat-card">
					<div class="stat-label">CURRENT LAST CAT</div>
					<div class="stat-value mono">
						{#if lastBuyerB58}
							<span class="crown" aria-hidden="true">👑</span>
							{lastBuyerShort}
						{:else}
							<span class="stat-empty">No entries yet</span>
						{/if}
					</div>
					<div class="stat-sub">
						{$uniquePlayerCount} {$uniquePlayerCount === 1 ? 'player' : 'players'} · {$entryCount} {$entryCount === 1 ? 'entry' : 'entries'}
					</div>
				</div>
			</div>
		</div>

		<div class="feed-row">
			<div class="feed-col">
				<div class="col-header">RECENT ENTRIES</div>
				{#if $recentFeed.length === 0}
					<div class="empty">Waiting for the first entry...</div>
				{:else}
					<ul class="feed-list">
						{#each $recentFeed.slice(0, 5) as entry (entry.txSignature)}
							<li class="feed-row-item">
								<span class="mono feed-addr">
									<span class="feed-icon">{entry.entryCount === $entryCount ? '👑' : '🐱'}</span>
									{truncateAddress(entry.player, 4)}
								</span>
								<span class="feed-amount mono text-gold">#{entry.entryCount}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</div>

			<div class="feed-col">
				<div class="col-header">MECHANICS</div>
				<ul class="mech-list">
					<li class="mech-line">
						<span class="mech-ico">👑</span>
						<span class="mech-pct mono text-gold">60%</span>
						<span class="mech-desc">to the last cat standing</span>
					</li>
					<li class="mech-line">
						<span class="mech-ico">⏳</span>
						<span class="mech-pct mono text-gold">20%</span>
						<span class="mech-desc">to the longest-holding cats</span>
					</li>
					<li class="mech-line">
						<span class="mech-ico">🌱</span>
						<span class="mech-pct mono text-gold">10%</span>
						<span class="mech-desc">seeds the next round</span>
					</li>
					<li class="mech-line">
						<span class="mech-ico">🔥</span>
						<span class="mech-pct mono text-gold">10%</span>
						<span class="mech-desc">burned forever</span>
					</li>
				</ul>
			</div>

			<div class="feed-col">
				<div class="col-header">LAST WINNERS</div>
				{#if pastRounds.length === 0}
					<div class="empty">No history yet.</div>
				{:else}
					<ul class="feed-list">
						{#each pastRounds as r (r.round)}
							<li class="feed-row-item">
								<span class="mono feed-addr">
									<a class="round-link" href="/round/{r.round}">#{r.round}</a> {truncateAddress(r.winner, 4)}
								</span>
								<span class="feed-amount mono text-gold">
									{formatTokenAmountFull(r.winnerPayout, DECIMALS)}
								</span>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</div>
	</main>

	<footer class="bottom">
		<div class="foot-left">
			<span class="foot-label mono">ALL GAME LOGIC IS ON-CHAIN</span>
			<span class="foot-sep">·</span>
			<span class="foot-label mono">NO ADMIN · NO CUSTODY</span>
		</div>
		<div class="foot-right mono">lastcatstanding.net</div>
	</footer>
</div>

<style>
	/* Fullscreen broadcaster overlay. Designed to fill 1920x1080 cleanly
	   when the browser is captured by OBS / Pump.fun, with graceful
	   degradation down to ~1280x720. All sizing uses clamp() so the
	   layout stays readable whether the user captures a window or a
	   full display. */
	.stage {
		/* No max-height or overflow:hidden: let the content flow at
		   whatever viewport the browser is. When OBS / Pump.fun captures
		   at 1920x1080 fullscreen, everything fits in one screen; when
		   a dev previews at 800px tall, the page scrolls gracefully
		   instead of overlapping. */
		min-height: 100vh;
		padding: 56px 56px 20px;
		background:
			radial-gradient(ellipse at 50% 20%, rgba(250, 204, 21, 0.08), transparent 60%),
			radial-gradient(ellipse at 80% 80%, rgba(103, 232, 249, 0.06), transparent 60%),
			#0a0b12;
		color: var(--text-primary);
		display: flex;
		flex-direction: column;
		gap: 20px;
		position: relative;
	}

	.stage::before {
		content: '';
		position: absolute;
		inset: 0;
		background-image: radial-gradient(rgba(255,255,255,0.035) 1px, transparent 1px);
		background-size: 32px 32px;
		pointer-events: none;
	}

	/* ── top ─────────────────────────────────────────────────────── */

	.top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 32px;
		padding-bottom: 14px;
		border-bottom: 1px solid rgba(250, 204, 21, 0.18);
		z-index: 1;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 22px;
		min-width: 0;
	}

	.brand-logo {
		width: 96px;
		height: 96px;
		border-radius: 50%;
		object-fit: cover;
		box-shadow: 0 0 36px rgba(250, 204, 21, 0.45);
		flex-shrink: 0;
	}

	.brand-text {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.brand-title-row {
		display: flex;
		align-items: center;
		gap: 14px;
	}

	.brand-title {
		font-size: 30px;
		font-weight: 800;
		letter-spacing: -0.5px;
		line-height: 1;
	}

	.brand-url {
		font-size: clamp(48px, 5vw, 76px);
		font-weight: 900;
		letter-spacing: 1.5px;
		color: var(--accent-gold, #facc15);
		text-shadow: 0 0 32px rgba(250, 204, 21, 0.55);
		line-height: 0.95;
	}

	.top-meta {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 12px;
		flex-shrink: 0;
	}

	.tagline {
		font-size: 15px;
		font-weight: 600;
		color: var(--text-secondary);
		letter-spacing: 0.3px;
		text-align: right;
		max-width: 320px;
	}

	.beta-pill {
		padding: 6px 16px;
		border-radius: 999px;
		background: linear-gradient(135deg, var(--accent-gold, #facc15), #f59e0b);
		color: #000;
		font-family: var(--font-mono);
		font-size: 14px;
		font-weight: 800;
		letter-spacing: 2px;
		flex-shrink: 0;
	}

	.live-chip {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 14px;
		border-radius: 999px;
		background: rgba(239, 68, 68, 0.12);
		border: 1px solid rgba(239, 68, 68, 0.4);
	}

	.live-dot {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: #ef4444;
		box-shadow: 0 0 12px #ef4444;
		animation: live-pulse 1.6s ease-in-out infinite;
	}

	@keyframes live-pulse {
		0%, 100% { opacity: 1; transform: scale(1); }
		50% { opacity: 0.5; transform: scale(1.25); }
	}

	.live-label {
		font-family: var(--font-mono);
		font-size: 13px;
		font-weight: 800;
		letter-spacing: 2.5px;
		color: #ef4444;
	}

	/* ── main ────────────────────────────────────────────────────── */

	.main {
		display: flex;
		flex-direction: column;
		gap: 24px;
		z-index: 1;
		flex: 1;
		min-height: 0;
	}

	/* Hero row: timer on the left, stat cards stacked on the right.
	   flex: 1.4 vs feed-row flex: 1 distributes the available viewport
	   vertical space so nothing floats in dead air. */
	.hero-row {
		display: flex;
		gap: 40px;
		align-items: stretch;
		flex: 1.4;
		min-height: 0;
	}

	.hero-left {
		flex: 1.3;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 24px;
	}

	.hero-right {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 18px;
	}

	.round-pill {
		padding: 10px 26px;
		border-radius: 999px;
		background: rgba(250, 204, 21, 0.14);
		border: 1.5px solid rgba(250, 204, 21, 0.45);
		font-family: var(--font-mono);
		font-size: 18px;
		font-weight: 700;
		letter-spacing: 3.5px;
		color: var(--accent-gold, #facc15);
	}

	.timer-wrap {
		position: relative;
		text-align: center;
	}

	.timer-glow {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		width: 460px;
		height: 460px;
		border-radius: 50%;
		filter: blur(110px);
		opacity: 0.22;
		pointer-events: none;
	}

	.tone-cyan .timer { color: var(--accent-cyan, #67e8f9); }
	.tone-cyan .timer-glow { background: var(--accent-cyan, #67e8f9); }

	.tone-orange .timer { color: var(--warning-orange, #f59e0b); }
	.tone-orange .timer-glow { background: var(--warning-orange, #f59e0b); }

	.tone-red .timer { color: var(--critical-red, #ef4444); }
	.tone-red .timer-glow { background: var(--critical-red, #ef4444); }

	.timer {
		font-family: var(--font-mono);
		font-size: clamp(120px, 16vw, 240px);
		font-weight: 800;
		letter-spacing: 6px;
		line-height: 0.9;
		position: relative;
		text-shadow: 0 0 56px currentColor;
	}

	.timer-label {
		margin-top: 16px;
		font-family: var(--font-mono);
		font-size: 18px;
		font-weight: 700;
		letter-spacing: 3px;
		text-transform: uppercase;
		color: var(--text-muted);
	}

	.stat-card {
		padding: 32px 36px;
		background: rgba(20, 24, 36, 0.7);
		border: 1px solid rgba(255, 255, 255, 0.08);
		border-radius: 16px;
		backdrop-filter: blur(6px);
		text-align: center;
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
	}

	.stat-card.pot {
		border-color: rgba(250, 204, 21, 0.4);
		box-shadow: 0 0 36px rgba(250, 204, 21, 0.14);
	}

	.stat-label {
		font-family: var(--font-mono);
		font-size: 13px;
		font-weight: 700;
		letter-spacing: 2.5px;
		color: var(--text-muted);
		margin-bottom: 12px;
	}

	.stat-value {
		font-size: 44px;
		font-weight: 800;
		letter-spacing: -0.5px;
		line-height: 1.05;
	}

	.pot-value {
		font-size: 64px;
	}

	.stat-unit {
		font-size: 22px;
		font-weight: 700;
		color: var(--accent-gold, #facc15);
		margin-top: 4px;
	}

	.stat-sub {
		margin-top: 10px;
		font-size: 14px;
		color: var(--text-secondary);
	}

	.stat-empty {
		color: var(--text-muted);
		font-weight: 500;
		font-size: 28px;
	}

	.crown {
		margin-right: 8px;
	}

	/* ── feed row (three columns) ────────────────────────────────── */

	.feed-row {
		display: flex;
		gap: 20px;
		width: 100%;
		flex: 1;
		min-height: 0;
	}

	.feed-col {
		flex: 1;
		padding: 22px 28px;
		background: rgba(20, 24, 36, 0.65);
		border: 1px solid rgba(255, 255, 255, 0.08);
		border-radius: 14px;
		display: flex;
		flex-direction: column;
		min-height: 0;
	}

	.col-header {
		font-family: var(--font-mono);
		font-size: 14px;
		font-weight: 700;
		letter-spacing: 2.5px;
		color: var(--text-muted);
		margin-bottom: 16px;
		padding-bottom: 12px;
		border-bottom: 1px solid rgba(255, 255, 255, 0.08);
	}

	.feed-list, .mech-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
		flex: 1;
		justify-content: space-around;
	}

	.feed-row-item {
		display: flex;
		justify-content: space-between;
		align-items: center;
		font-size: 18px;
		padding: 4px 0;
	}

	.feed-addr {
		color: var(--text-primary);
		font-weight: 600;
		display: inline-flex;
		align-items: center;
		gap: 10px;
	}

	.feed-icon {
		font-size: 20px;
	}

	.feed-amount {
		font-weight: 700;
		font-size: 16px;
	}

	.empty {
		font-size: 15px;
		color: var(--text-muted);
		font-style: italic;
	}

	.mech-line {
		display: flex;
		align-items: center;
		gap: 14px;
		font-size: 16px;
		padding: 6px 0;
	}

	.mech-ico {
		font-size: 26px;
		width: 34px;
		text-align: center;
	}

	.mech-pct {
		font-size: 28px;
		font-weight: 800;
		letter-spacing: 0.5px;
		min-width: 72px;
	}

	.mech-desc {
		font-size: 15px;
		color: var(--text-secondary);
	}

	/* ── bottom ──────────────────────────────────────────────────── */

	.bottom {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding-top: 14px;
		border-top: 1px solid rgba(255, 255, 255, 0.08);
		z-index: 1;
	}

	.foot-left {
		display: flex;
		align-items: center;
		gap: 16px;
		font-size: 13px;
		color: var(--text-muted);
	}

	.foot-label {
		font-weight: 700;
		letter-spacing: 2px;
	}

	.foot-sep {
		opacity: 0.4;
	}

	.foot-right {
		font-size: 22px;
		color: var(--accent-gold, #facc15);
		font-weight: 800;
		letter-spacing: 1.5px;
	}

	/* Preview / phone fallback. The capture target in production is
	   1920x1080 so this is mainly for sanity during development. At
	   <1200 the hero collapses into a single column and the feed row
	   stacks vertically so nothing overlaps. */
	@media (max-width: 1200px) {
		.stage {
			padding: 20px 24px;
			gap: 18px;
		}
		.top {
			flex-direction: column;
			align-items: flex-start;
			gap: 16px;
		}
		.top-meta {
			flex-direction: row;
			align-items: center;
			align-self: stretch;
			justify-content: space-between;
		}
		.tagline { text-align: left; max-width: none; font-size: 13px; }
		.brand-title { font-size: 24px; }
		.brand-url { font-size: clamp(40px, 8vw, 64px); }
		.brand-logo { width: 72px; height: 72px; }
		.hero-row { flex-direction: column; gap: 20px; }
		.hero-right { width: 100%; flex-direction: row; }
		.hero-right .stat-card { flex: 1; }
		.timer { font-size: clamp(96px, 18vw, 160px); }
		.feed-row { flex-direction: column; }
		.pot-value { font-size: 48px; }
	}

	@media (max-width: 720px) {
		.hero-right { flex-direction: column; }
		.timer { font-size: clamp(72px, 22vw, 120px); }
		.brand-title-row { flex-wrap: wrap; }
	}
</style>
