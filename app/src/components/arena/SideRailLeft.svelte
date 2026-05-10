<script lang="ts">
	import { isConnected, publicKey } from '$lib/stores/wallet';
	import { recentFeed } from '$lib/stores/feed';
	import { playerBalanceRaw } from '$lib/stores/balance';
	import { isActive } from '$lib/stores/game';
	import { formatTokenAmountFull } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';

	let yourEntries = $derived(
		$publicKey
			? $recentFeed.filter((e) => e.player === $publicKey!.toBase58()).length
			: 0
	);

	let yourStreak = $derived.by(() => {
		const me = $publicKey?.toBase58();
		if (!me) return 0;
		let n = 0;
		for (const e of $recentFeed) {
			if (e.player === me) n++; else break;
		}
		return n;
	});
</script>

{#if $isActive && $isConnected}
<div class="rail">
	<div class="rail-card">
		<div class="rail-label mono">YOUR ENTRIES</div>
		<div class="rail-value mono">{yourEntries}</div>
	</div>
	<div class="rail-card">
		<div class="rail-label mono">BALANCE</div>
		<div class="rail-value mono">{formatTokenAmountFull($playerBalanceRaw, DECIMALS)}</div>
	</div>
	{#if yourStreak >= 2}
		<div class="rail-card streak">
			<div class="rail-label mono">YOUR STREAK</div>
			<div class="rail-value mono">{yourStreak} 🔥</div>
		</div>
	{/if}
</div>
{/if}

<style>
	.rail { display: flex; flex-direction: column; gap: 10px; padding: 16px 0; }
	.rail-card { background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--radius-sm); padding: 10px 12px; }
	.rail-card.streak { border-color: rgba(249, 115, 22, 0.5); background: rgba(249, 115, 22, 0.06); }
	.rail-label { font-size: 10px; font-weight: 700; letter-spacing: 1.5px; color: var(--text-muted); }
	.rail-value { font-size: 18px; font-weight: 800; color: var(--text-primary); margin-top: 2px; }
</style>
