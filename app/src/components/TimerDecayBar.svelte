<script lang="ts">
	import { entryCount, isActive } from '$lib/stores/game';
	import { secondsLeft, timerUrgency } from '$lib/stores/clock';
	import { calcTimeExtension, timerPressurePercent } from '$lib/utils/timer';
	import { formatTimerReset } from '$lib/utils/format';

	let currentReset = $derived(calcTimeExtension($entryCount));
	let pressure = $derived(timerPressurePercent($entryCount));
	let barWidth = $derived(100 - pressure);
	let urgency = $derived($timerUrgency);
	// Hide decay info when there's no live countdown to extend.
	let visible = $derived($isActive && $secondsLeft > 0);
</script>

{#if visible}
<div class="decay-container">
	<div class="decay-header">
		<span class="decay-label">TIMER RESET</span>
		<span class="decay-value mono">{formatTimerReset(currentReset)}</span>
	</div>

	<div class="decay-bar-track">
		<div
			class="decay-bar-fill"
			class:bar-cyan={urgency === 'safe'}
			class:bar-orange={urgency === 'warning'}
			class:bar-red={urgency === 'critical' || urgency === 'expired'}
			style="width: {barWidth}%"
		></div>
	</div>

	<div class="decay-footer">
		<span class="mono">30s</span>
		<span>{$entryCount} entries · pressure {pressure}%</span>
		<span class="mono">10m</span>
	</div>
</div>
{/if}

<style>
	.decay-container {
		padding: 0 24px 24px;
		max-width: 560px;
		margin: 0 auto;
	}

	.decay-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 8px;
	}

	.decay-label {
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 1px;
		color: var(--text-muted);
	}

	.decay-value {
		font-size: 14px;
		font-weight: 700;
		color: var(--text-primary);
	}

	.decay-bar-track {
		height: 6px;
		background: var(--surface);
		border-radius: 3px;
		overflow: hidden;
		border: 1px solid var(--surface-border);
	}

	.decay-bar-fill {
		height: 100%;
		border-radius: 3px;
		transition: width 0.5s ease, background 0.3s;
	}

	.bar-cyan { background: var(--accent-cyan); }
	.bar-orange { background: var(--warning-orange); }
	.bar-red { background: var(--critical-red); }

	.decay-footer {
		display: flex;
		justify-content: space-between;
		font-size: 11px;
		color: var(--text-muted);
		margin-top: 4px;
	}
</style>
