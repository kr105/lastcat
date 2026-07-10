<script lang="ts">
	let open = $state(false);

	const steps = [
		{ num: '1', title: 'Connect your wallet', desc: 'Use Phantom, Solflare, or Backpack to connect.' },
		{ num: '2', title: 'Pay 1,000 $CATCOIN to enter', desc: 'Each entry makes you the "Last Cat" and resets the countdown timer.' },
		{ num: '3', title: 'Timer shrinks with each entry', desc: 'The more players enter, the shorter the reset becomes (from about 3 minutes down to 5 seconds).' },
		{ num: '4', title: 'Timer hits zero', desc: "When nobody enters in time, the round ends. The last person who entered wins." },
		{ num: '5', title: 'Winner takes 60%', desc: 'The pot is split: 60% to the winner, 20% to the longest-holding cats, 10% seeds the next round, and 10% is burned forever.' },
	];
</script>

<div class="how-container">
	<button class="how-toggle" onclick={() => (open = !open)}>
		<span>How It Works</span>
		<span class="arrow" class:open>{open ? '▲' : '▼'}</span>
	</button>

	{#if open}
		<div class="how-steps">
			{#each steps as step}
				<div class="step">
					<div class="step-num">{step.num}</div>
					<div class="step-content">
						<div class="step-title">{step.title}</div>
						<div class="step-desc">{step.desc}</div>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.how-container {
		max-width: 560px;
		margin: 0 auto 24px;
		padding: 0 24px;
	}

	.how-toggle {
		display: flex;
		justify-content: space-between;
		align-items: center;
		width: 100%;
		padding: 14px 18px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
		color: var(--text-primary);
		font-size: 15px;
		font-weight: 600;
	}

	.arrow {
		font-size: 12px;
		color: var(--text-muted);
		transition: transform 0.2s;
	}

	.how-steps {
		margin-top: 12px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.step {
		display: flex;
		gap: 14px;
		padding: 14px 18px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius-sm);
	}

	.step-num {
		width: 28px;
		height: 28px;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--accent-gold);
		color: #000;
		font-weight: 700;
		font-size: 14px;
		border-radius: 50%;
	}

	.step-content {
		flex: 1;
	}

	.step-title {
		font-weight: 600;
		font-size: 14px;
		color: var(--text-primary);
		margin-bottom: 2px;
	}

	.step-desc {
		font-size: 13px;
		color: var(--text-muted);
		line-height: 1.4;
	}
</style>
