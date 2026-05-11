<script lang="ts">
	import { page } from '$app/state';
	import { recentFeed, feedLoading } from '$lib/stores/feed';
	import { isActive } from '$lib/stores/game';
	import { publicKey } from '$lib/stores/wallet';
	import { profileStore } from '$lib/stores/profile';
	import { playEntryChime } from '$lib/utils/tick';
	import { truncateAddress } from '$lib/utils/format';
	import PubkeyAvatar from '../PubkeyAvatar.svelte';
	import { fly } from 'svelte/transition';

	let simMode = $derived(page.url.searchParams.get('sim') === '1');
	let simYouKey = $state<string>('');
	$effect(() => {
		if (!simMode) return;
		import('$lib/dev/simulate').then(({ SIM_YOU_KEY }) => {
			simYouKey = SIM_YOU_KEY;
		});
	});

	// Streak detection. Mirrors the logic in LiveFeed.svelte: count
	// consecutive entries by the same player starting from the most
	// recent. 3-in-a-row triggers the streak chip.
	let streak = $derived.by(() => {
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

	// Per-entry chime, deterministic on player pubkey. Same gating as
	// LiveFeed.svelte: skip the initial backfill, only chime live arrivals.
	let mounted = $state(false);
	let lastHeadSig: string | null = null;
	$effect(() => { mounted = true; });
	$effect(() => {
		if (!mounted) return;
		const list = $recentFeed;
		if (list.length === 0) { lastHeadSig = null; return; }
		const head = list[0];
		if (head.txSignature === lastHeadSig) return;
		const firstObservation = lastHeadSig === null;
		lastHeadSig = head.txSignature;
		if (firstObservation) return;
		playEntryChime(head.player);
	});

	let visible = $derived($isActive);

	function isYou(addr: string): boolean {
		if (simMode) return addr === simYouKey;
		return $publicKey?.toBase58() === addr;
	}
</script>

{#if visible}
<div class="queue-wrap">
	{#if streak}
		<div class="streak mono">
			🔥 <span>{truncateAddress(streak.player)} ON A STREAK · {streak.count} IN A ROW</span>
		</div>
	{/if}

	{#if $recentFeed.length === 0}
		<div class="empty mono">
			{#if $feedLoading}Loading...{:else}Waiting for the first cat to enter{/if}
		</div>
	{:else}
		<div class="queue">
			{#each $recentFeed.slice(0, 7) as entry, i (entry.txSignature)}
				<button
					type="button"
					class="seat"
					class:seat-you={isYou(entry.player)}
					class:seat-streak={streak && entry.player === streak.player && i < streak.count}
					style="--rank: {i};"
					onclick={() => profileStore.show(entry.player)}
					title={truncateAddress(entry.player)}
					aria-label={truncateAddress(entry.player)}
					in:fly|global={{ y: 24, duration: mounted && i === 0 ? 280 : 0, opacity: 0 }}
					out:fly|global={{ y: 12, duration: 200, opacity: 0 }}
				>
					<PubkeyAvatar pubkey={entry.player} size={32} />
				</button>
			{/each}
		</div>
	{/if}
</div>
{/if}

<style>
	.queue-wrap {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		width: 100%;
		min-height: 60px;
	}
	.streak {
		font-size: 10px;
		font-weight: 800;
		letter-spacing: 1.5px;
		color: #fff7ed;
		padding: 5px 12px;
		border-radius: 999px;
		background: linear-gradient(135deg, rgba(249, 115, 22, 0.22), rgba(239, 68, 68, 0.18));
		border: 1px solid rgba(249, 115, 22, 0.55);
		box-shadow: 0 0 18px rgba(249, 115, 22, 0.25);
		text-transform: uppercase;
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.queue {
		display: flex;
		gap: 6px;
		align-items: end;
		justify-content: center;
		padding: 0 4px;
		width: 100%;
	}
	.seat {
		background: transparent;
		border: 2px solid transparent;
		border-radius: 50%;
		padding: 0;
		cursor: pointer;
		/* Most-recent (rank 0) sits highest. The next two are slightly
		   below, the older ones lower still. Caps at the 7th visible
		   slot per task spec. */
		transform: translateY(calc(var(--rank) * 4px));
		transition: transform 0.2s ease-out, border-color 0.2s;
	}
	.seat:hover { border-color: var(--accent-cyan); }
	.seat-you { border-color: var(--accent-gold); }
	.seat-streak { border-color: rgba(249, 115, 22, 0.7); }

	.empty {
		font-size: 11px;
		color: var(--text-muted);
		letter-spacing: 1px;
	}
</style>
