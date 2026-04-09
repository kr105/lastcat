<script lang="ts">
	// Only ever shown in dev builds — stripped from production bundles by Vite.
	const enabled = import.meta.env.DEV;

	const modes: { value: string; label: string }[] = [
		{ value: '', label: 'default' },
		{ value: 'live', label: 'live' },
		{ value: 'win-live', label: 'win live' },
		{ value: 'lose-live', label: 'lose live' },
		{ value: 'ended', label: 'ended' },
		{ value: 'error', label: 'error' },
	];

	let current = $state<string>('');

	$effect(() => {
		if (!enabled || typeof window === 'undefined') return;
		current = new URLSearchParams(window.location.search).get('devtest') ?? '';
	});

	function href(value: string) {
		return value ? `/?devtest=${value}` : '/';
	}
</script>

{#if enabled}
<div class="devtest-bar" role="navigation" aria-label="Dev test scenarios">
	<span class="label">DEV</span>
	{#each modes as m (m.value)}
		<a
			class="pill"
			class:active={current === m.value}
			href={href(m.value)}
			data-sveltekit-reload
		>
			{m.label}
		</a>
	{/each}
</div>
{/if}

<style>
	.devtest-bar {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 8px 16px;
		background: rgba(255, 0, 128, 0.06);
		border-bottom: 1px dashed rgba(255, 0, 128, 0.35);
		overflow-x: auto;
		scrollbar-width: none;
	}

	.devtest-bar::-webkit-scrollbar {
		display: none;
	}

	.label {
		font-family: var(--font-mono);
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 1px;
		color: #ff66b3;
		padding-right: 6px;
		flex-shrink: 0;
	}

	.pill {
		flex-shrink: 0;
		padding: 4px 10px;
		font-family: var(--font-mono);
		font-size: 11px;
		font-weight: 600;
		color: var(--text-secondary);
		background: rgba(255, 255, 255, 0.04);
		border: 1px solid rgba(255, 255, 255, 0.08);
		border-radius: 999px;
		text-decoration: none;
		transition: background 0.12s, color 0.12s, border-color 0.12s;
	}

	.pill:hover {
		background: rgba(255, 255, 255, 0.08);
		color: var(--text-primary);
		text-decoration: none;
	}

	.pill.active {
		background: rgba(255, 0, 128, 0.18);
		border-color: #ff0080;
		color: #ff66b3;
	}

	@media (max-width: 640px) {
		.devtest-bar {
			padding: 6px 12px;
		}
		.pill {
			font-size: 10px;
			padding: 4px 8px;
		}
	}
</style>
