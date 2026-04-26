<script lang="ts">
	import { fly } from 'svelte/transition';
	import { flip } from 'svelte/animate';
	import { recentFeed, feedLoading } from '$lib/stores/feed';
	import { entryCount, isActive } from '$lib/stores/game';
	import { secondsLeft } from '$lib/stores/clock';
	import { publicKey } from '$lib/stores/wallet';
	import { truncateAddress, formatTimeAgo, formatTimerReset, formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import { playEntryChime } from '$lib/utils/tick';
	import { profileStore } from '$lib/stores/profile';
	import PubkeyAvatar from './PubkeyAvatar.svelte';

	let roundLive = $derived($isActive && $secondsLeft > 0);

	// Track whether the component has finished its first paint. During
	// the initial render we suppress enter transitions so the feed
	// doesn't slide-in all 6 rows at once on load — only live additions
	// after mount should animate.
	let mounted = $state(false);
	$effect(() => {
		// Fires once after the first paint, then never again.
		mounted = true;
	});

	function isYou(playerAddr: string): boolean {
		return $publicKey?.toBase58() === playerAddr;
	}

	// Streak detection: count consecutive entries by the same player
	// starting from the most recent. Triggered once the feed shows 3+
	// in a row by the same wallet.
	let streakInfo = $derived.by(() => {
		const list = $recentFeed;
		if (list.length === 0) return null;
		const top = list[0].player;
		let n = 1;
		for (let i = 1; i < list.length; i++) {
			if (list[i].player === top) n++;
			else break;
		}
		return n >= 3 ? { player: top, count: n } : null;
	});

	// Per-entry chime: when a brand new entry arrives at the top of
	// the feed, play a deterministic tone keyed on the player's
	// pubkey. We track last-known head signature instead of length so
	// we don't double-fire if the buffer trims.
	let lastHeadSig: string | null = null;
	$effect(() => {
		if (!mounted) return; // suppress chime during initial paint
		const list = $recentFeed;
		if (list.length === 0) {
			lastHeadSig = null;
			return;
		}
		const head = list[0];
		if (head.txSignature === lastHeadSig) return;
		const isFirstObservation = lastHeadSig === null;
		lastHeadSig = head.txSignature;
		if (isFirstObservation) return; // don't chime for the initial backfill
		playEntryChime(head.player);
	});
</script>

{#if roundLive}
<div class="feed-container">
	<div class="feed-header">
		<div class="feed-title">
			<span class="live-dot"></span>
			<span>LIVE FEED</span>
		</div>
		<span class="feed-count">{$entryCount} entries</span>
	</div>

	{#if streakInfo}
		<div class="streak-banner" in:fly|global={{ y: -8, duration: 220 }}>
			<span class="streak-flame" aria-hidden="true">🔥</span>
			<span class="streak-text">
				<span class="mono">{truncateAddress(streakInfo.player)}</span>
				ON A STREAK · {streakInfo.count} IN A ROW
			</span>
		</div>
	{/if}

	<div class="feed-list">
		{#each $recentFeed as entry, i (entry.txSignature)}
			<button
				type="button"
				class="feed-item"
				class:feed-you={isYou(entry.player)}
				class:feed-streak={streakInfo && entry.player === streakInfo.player && i < streakInfo.count}
				onclick={() => profileStore.show(entry.player)}
				in:fly|global={{ y: -20, duration: mounted ? 320 : 0, opacity: 0 }}
				out:fly|global={{ y: 20, duration: 240, opacity: 0 }}
				animate:flip={{ duration: 260 }}
			>
				<div class="feed-left">
					<PubkeyAvatar pubkey={entry.player} size={22} />
					<span class="feed-icon">{entry.entryCount === $entryCount ? '👑' : '🐱'}</span>
					<span class="feed-addr mono">{truncateAddress(entry.player)}</span>
				</div>
				<div class="feed-right">
					<span class="feed-reset mono">{formatTimerReset(entry.timerReset)}</span>
					<span class="feed-time">{formatTimeAgo(entry.timestamp)}</span>
				</div>
			</button>
		{/each}

		{#if $recentFeed.length === 0}
			<div class="feed-empty">
				<span class="feed-empty-pulse" aria-hidden="true"></span>
				{#if $feedLoading}
					Loading entries…
				{:else}
					Waiting for the first cat to enter...
				{/if}
			</div>
		{/if}
	</div>
</div>
{/if}

<style>
	.feed-container {
		max-width: 560px;
		margin: 0 auto 24px;
		padding: 0 24px;
	}

	.feed-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 12px;
	}

	.feed-title {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 1px;
		color: var(--text-muted);
	}

	.live-dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--success-green);
		animation: pulse 2s ease-in-out infinite;
	}

	.feed-count {
		font-size: 12px;
		color: var(--text-muted);
		font-family: var(--font-mono);
	}

	.feed-list {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.feed-item {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 10px 14px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
		transition: background 0.2s, border-color 0.2s;
		cursor: pointer;
		width: 100%;
		text-align: left;
		font: inherit;
		color: inherit;
	}

	.feed-item:hover {
		background: rgba(255, 255, 255, 0.04);
		border-color: rgba(103, 232, 249, 0.35);
	}

	.feed-you {
		border-color: var(--accent-gold);
		background: rgba(250, 204, 21, 0.05);
	}

	.feed-left {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.feed-icon {
		font-size: 14px;
	}

	.feed-addr {
		font-size: 13px;
		color: var(--text-secondary);
	}

	.feed-right {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.feed-reset {
		font-size: 12px;
		color: var(--accent-cyan);
	}

	.feed-time {
		font-size: 11px;
		color: var(--text-muted);
		min-width: 52px;
		text-align: right;
	}

	.feed-empty {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		text-align: center;
		padding: 24px;
		color: var(--text-secondary);
		font-size: 14px;
		font-style: italic;
	}

	.feed-empty-pulse {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--accent-cyan);
		box-shadow: 0 0 10px var(--accent-cyan);
		animation: pulse 1.6s ease-in-out infinite;
	}

	.streak-banner {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		margin-bottom: 8px;
		padding: 8px 14px;
		font-size: 11px;
		font-weight: 800;
		letter-spacing: 1.5px;
		color: #fff7ed;
		background: linear-gradient(135deg, rgba(249, 115, 22, 0.22), rgba(239, 68, 68, 0.18));
		border: 1px solid rgba(249, 115, 22, 0.55);
		border-radius: var(--radius-sm);
		text-transform: uppercase;
		box-shadow: 0 0 18px rgba(249, 115, 22, 0.25);
	}

	.streak-flame {
		font-size: 14px;
		filter: drop-shadow(0 0 6px rgba(249, 115, 22, 0.7));
	}

	.feed-item.feed-streak {
		border-color: rgba(249, 115, 22, 0.55);
		background: rgba(249, 115, 22, 0.06);
	}
</style>
