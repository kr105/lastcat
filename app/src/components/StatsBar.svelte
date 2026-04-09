<script lang="ts">
	import { ENTRY_FEE_DISPLAY } from '$lib/solana/constants';
</script>

<div class="stats-bar">
	<div class="stat">
		<span class="stat-label">ENTRY</span>
		<span class="stat-value mono">{ENTRY_FEE_DISPLAY}</span>
	</div>
	<div class="stat-sep"></div>
	<div class="stat">
		<span class="stat-label">WINNER</span>
		<span class="stat-value text-gold">90%</span>
	</div>
	<div class="stat-sep"></div>
	<div class="stat">
		<span class="stat-label">BURNED</span>
		<span class="stat-value text-red">5%</span>
	</div>
	<div class="stat-sep"></div>
	<div class="stat">
		<span class="stat-label">SEED</span>
		<span class="stat-value">5%</span>
	</div>
</div>

<style>
	.stats-bar {
		display: flex;
		justify-content: center;
		align-items: center;
		gap: 0;
		padding: 16px 24px;
		max-width: 560px;
		margin: 0 auto 24px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
	}

	.stat {
		flex: 1;
		text-align: center;
	}

	.stat-label {
		display: block;
		font-size: 10px;
		font-weight: 600;
		letter-spacing: 1px;
		color: var(--text-muted);
		margin-bottom: 2px;
	}

	.stat-value {
		font-size: 16px;
		font-weight: 700;
		color: var(--text-primary);
	}

	.stat-sep {
		width: 1px;
		height: 32px;
		background: var(--surface-border);
	}

	@media (max-width: 640px) {
		.stats-bar {
			margin: 0 16px 16px;
		}
	}
</style>
