<script lang="ts">
	import { page } from '$app/state';
	import { lastBuyer, isActive } from '$lib/stores/game';
	import { publicKey } from '$lib/stores/wallet';
	import { timerUrgency, secondsLeft } from '$lib/stores/clock';
	import { recentFeed } from '$lib/stores/feed';
	import { truncateAddress, solscanAddress } from '$lib/utils/format';
	import { PublicKey } from '@solana/web3.js';
	import PubkeyAvatar from '../PubkeyAvatar.svelte';

	// Same defensive check as PrizePoolCard.svelte: the on-chain
	// last_buyer is Pubkey::default between rounds and at the start of
	// a fresh round, which renders as a valid base58 string but means
	// "no one yet". Always compare to PublicKey.default before showing.
	let hasLeader = $derived(
		$lastBuyer && !$lastBuyer.equals(PublicKey.default)
	);
	let leaderKey = $derived(hasLeader ? $lastBuyer!.toBase58() : '');
	// Sim mode: the human's clicks come through as SIM_YOU_KEY. Treat
	// the leader as "you" when it matches that pseudo-pubkey, without
	// needing the real wallet store to be connected.
	let simMode = $derived(page.url.searchParams.get('sim') === '1');
	let simYouKey = $state<string>('');
	$effect(() => {
		if (!simMode) return;
		import('$lib/dev/simulate').then(({ SIM_YOU_KEY }) => {
			simYouKey = SIM_YOU_KEY;
		});
	});

	let isYou = $derived(
		hasLeader
			? simMode
				? leaderKey === simYouKey
				: $publicKey
					? $publicKey.equals($lastBuyer!)
					: false
			: false
	);

	// Count *your* entries this round. Re-derived from the recentFeed
	// buffer the same way the LiveFeed component does. With a 50-entry
	// buffer this undercounts only on rounds with >50 entries; that is
	// the same trade-off accepted elsewhere in the app.
	let yourEntries = $derived(
		$publicKey
			? $recentFeed.filter((e) => e.player === $publicKey!.toBase58()).length
			: 0
	);

	// Visible during waiting and active states. Between-rounds renders
	// a different view via the parent, not this component.
	let visible = $derived($isActive);
	let critical = $derived($timerUrgency === 'critical' && $secondsLeft > 0);

	// Track the previous leader to detect a transition. When the
	// connected user WAS the leader and is no longer, fire a 600ms
	// dethrone flash on the throne. prevLeader is intentionally a
	// plain let (not $state): reading + writing it inside the effect
	// would create a reactive loop. Same for dethroneTimer.
	let prevLeader = '';
	let dethroned = $state(false);
	let dethroneTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		const cur = leaderKey;
		const me = $publicKey?.toBase58() ?? '';
		if (prevLeader && prevLeader === me && cur && cur !== me) {
			dethroned = true;
			if (dethroneTimer) clearTimeout(dethroneTimer);
			dethroneTimer = setTimeout(() => { dethroned = false; }, 600);
		}
		prevLeader = cur;
	});
	$effect(() => () => { if (dethroneTimer) clearTimeout(dethroneTimer); });

	// Brief scale pulse when the leader changes to anyone (not just on
	// dethrone). Web Animations API so the avatar element keeps its
	// identity (no DOM remount); the previous {#key} approach
	// destroyed and recreated the PubkeyAvatar on every entry which
	// produced a visible blink. The avatar prop change is handled by
	// PubkeyAvatar internally, the bounce plays on top.
	let wrapEl: HTMLDivElement | undefined = $state();
	let lastPulseKey = '';
	$effect(() => {
		const cur = leaderKey;
		if (!cur || !wrapEl) return;
		if (cur === lastPulseKey) return;
		lastPulseKey = cur;
		wrapEl.animate(
			[
				{ transform: 'scale(1)' },
				{ transform: 'scale(1.08)' },
				{ transform: 'scale(1)' }
			],
			{ duration: 280, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }
		);
	});
</script>

{#if visible}
<div class="throne" class:throne-you={isYou} class:throne-empty={!hasLeader} class:throne-critical={critical}>
	<div class="halo" aria-hidden="true"></div>
	<div class="crown" aria-hidden="true">👑</div>

	<div class="avatar-wrap" class:dethroned bind:this={wrapEl}>
		{#if hasLeader}
			<PubkeyAvatar pubkey={leaderKey} size={96} />
		{:else}
			<img class="empty-cat" src="/catlogo.jpg" alt="Catcoin logo" />
		{/if}
	</div>

	<div class="label">
		{#if isYou}
			<div class="you mono">YOU ARE THE LAST CAT</div>
			{#if yourEntries > 0}
				<div class="sub mono">your entries this round: {yourEntries}</div>
			{/if}
		{:else if hasLeader}
			<a class="addr mono" href={solscanAddress(leaderKey)} target="_blank" rel="noopener noreferrer">
				{truncateAddress(leaderKey)} ↗
			</a>
			<div class="sub mono muted">current king</div>
		{:else}
			<div class="empty">be the first to plant your flag</div>
		{/if}
	</div>
</div>
{/if}

<style>
	.throne {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 10px;
		padding: 8px 0;
	}
	.halo {
		position: absolute;
		top: 50%; left: 50%;
		transform: translate(-50%, -50%);
		width: 200px;
		height: 200px;
		background: radial-gradient(circle, rgba(217, 164, 65, 0.16), transparent 60%);
		pointer-events: none;
	}
	.throne-you .halo {
		background: radial-gradient(circle, rgba(217, 164, 65, 0.3), transparent 62%);
		animation: throne-pulse 2s ease-in-out infinite;
	}
	.throne-empty .halo {
		background: radial-gradient(circle, rgba(233, 196, 106, 0.1), transparent 60%);
	}

	.crown {
		font-size: 28px;
		filter:
			drop-shadow(0 2px 3px rgba(0, 0, 0, 0.7))
			drop-shadow(0 0 10px rgba(217, 164, 65, 0.6));
		position: relative;
		z-index: 2;
		margin-bottom: -12px; /* the crown sits forged onto the coin's rim */
	}
	.throne-empty .crown { opacity: 0.25; filter: none; }

	/* The King is a struck medallion: a forged metallic rim (conic gold)
	   around the avatar, bevelled and lit by the fire. */
	.avatar-wrap {
		position: relative;
		z-index: 1;
		border-radius: 50%;
		padding: 4px;
		background: conic-gradient(from 210deg,
			#f4d27a, #b9842f, #f0c668, #8a5a1e, #f4d27a);
		box-shadow:
			0 0 26px rgba(217, 164, 65, 0.3),
			inset 0 0 0 1px rgba(0, 0, 0, 0.45),
			0 4px 14px rgba(0, 0, 0, 0.6);
	}
	.throne-empty .avatar-wrap {
		background: conic-gradient(from 210deg, #6b6052, #463d31, #7d7160, #3a3228, #6b6052);
		box-shadow: none;
	}

	.empty-cat {
		width: 96px;
		height: 96px;
		border-radius: 50%;
		object-fit: cover;
		opacity: 0.85;
		filter: grayscale(0.2);
	}

	/* Fixed-height label slot so the swap between "YOU ARE THE LAST
	   CAT" + entries (two lines, gold + muted) and the address +
	   "current king" (two lines, cyan + muted, different font sizes)
	   does not push the timer / queue / CTA below it up and down on
	   every entry. */
	.label {
		min-height: 38px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		position: relative;
		z-index: 1;
		gap: 2px;
	}
	.you {
		font-family: var(--font-display);
		color: var(--accent-gold);
		font-weight: 900;
		font-size: 15px;
		letter-spacing: 0.4px;
		line-height: 1.05;
		text-shadow: 0 1px 0 var(--gold-deep);
	}
	.sub {
		font-size: 11px;
		color: var(--text-muted);
		letter-spacing: 0.6px;
		line-height: 1.1;
	}
	.sub.muted {
		font-family: var(--font-display);
		font-style: italic;
		font-weight: 500;
		font-size: 13px;
		text-transform: lowercase;
		letter-spacing: 0.3px;
		color: var(--accent-gold);
		opacity: 0.85;
	}
	.addr {
		color: var(--accent-cyan);
		font-size: 13px;
		font-weight: 600;
		text-decoration: none;
		line-height: 1.1;
	}
	.addr:hover { text-decoration: underline; }
	.empty {
		color: var(--text-muted);
		font-style: italic;
		font-size: 12px;
		line-height: 1.1;
	}

	@keyframes throne-pulse {
		0%, 100% { opacity: 1; }
		50% { opacity: 0.7; }
	}
	.throne-critical .avatar-wrap {
		animation: shake 0.3s ease-in-out infinite;
	}
	.avatar-wrap.dethroned {
		animation: dethrone-flash 0.6s ease-out;
	}
	@keyframes dethrone-flash {
		0%   { box-shadow: 0 0 0 0 rgba(248, 113, 113, 0.6); }
		30%  { box-shadow: 0 0 28px 6px rgba(248, 113, 113, 0.7); }
		100% { box-shadow: 0 0 0 0 rgba(248, 113, 113, 0); }
	}
</style>
