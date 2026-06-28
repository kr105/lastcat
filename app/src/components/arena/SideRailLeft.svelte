<script lang="ts">
	import { isConnected, publicKey } from '$lib/stores/wallet';
	import { bufferedFeed } from '$lib/stores/feed';
	import { playerBalanceRaw } from '$lib/stores/balance';
	import { isActive } from '$lib/stores/game';
	import { formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';

	let yourEntries = $derived(
		$publicKey
			? $bufferedFeed.filter((e) => e.player === $publicKey!.toBase58()).length
			: 0
	);

	let yourStreak = $derived.by(() => {
		const me = $publicKey?.toBase58();
		if (!me) return 0;
		let n = 0;
		for (const e of $bufferedFeed) {
			if (e.player === me) n++; else break;
		}
		return n;
	});
</script>

{#if $isActive && $isConnected}
<div class="rail">
	<div class="rail-row">
		<div class="rail-label">your entries</div>
		<div class="rail-value">{yourEntries}</div>
	</div>
	<div class="rail-row">
		<div class="rail-label">your balance</div>
		<div class="rail-value">{formatTokenAmountFull($playerBalanceRaw, DECIMALS)}</div>
	</div>
	{#if yourStreak >= 2}
		<div class="rail-row streak">
			<div class="rail-label">your streak</div>
			<div class="rail-value">{yourStreak} 🔥</div>
		</div>
	{/if}
</div>
{/if}

<style>
	/* Inscriptions etched into the field's left margin, left-aligned.
	   "Your" stats read in bone; the streak burns ember. */
	.rail { display: flex; flex-direction: column; padding: 24px 0; }
	.rail-row {
		padding: 11px 2px;
		text-align: left;
		border-top: 1px solid rgba(236, 225, 207, 0.12);
	}
	.rail-row:last-child { border-bottom: 1px solid rgba(236, 225, 207, 0.12); }
	.rail-label {
		font-family: var(--font-display);
		font-style: italic;
		font-size: 11px;
		letter-spacing: 0.3px;
		color: var(--text-muted);
	}
	.rail-value {
		font-family: var(--font-numeral);
		font-weight: 700;
		font-size: 24px;
		line-height: 1;
		margin-top: 1px;
		color: var(--text-primary);
		font-variant-numeric: lining-nums tabular-nums;
	}
	.rail-row.streak { border-color: rgba(240, 83, 28, 0.4); }
	.rail-row.streak .rail-value { color: var(--ember); }
</style>
