<script lang="ts">
	import { PROGRAM_ID } from '$lib/solana/constants';
	import { solscanAddress } from '$lib/utils/format';
	import { track } from '$lib/analytics/events';

	const programUrl = solscanAddress(PROGRAM_ID.toBase58());
	// Catcoin Project landing lives elsewhere; swap when it's live.
	const catcoinProjectUrl = '#';
</script>

<footer class="footer">
	Fully on-chain · Solana ·
	<a
		href={programUrl}
		target="_blank"
		rel="noopener noreferrer"
		onclick={() => track('footer_link_click', { target: 'smart_contract' })}
	>Verifiable smart contract</a>
	· built by
	<a
		href="https://github.com/kr105"
		target="_blank"
		rel="noopener noreferrer"
		onclick={() => track('footer_link_click', { target: 'kr105_github' })}
	>kr105</a>
	for
	<a
		href={catcoinProjectUrl}
		target="_blank"
		rel="noopener noreferrer"
		onclick={() => track('footer_link_click', { target: 'catcoin_project' })}
	>The Catcoin Project</a>
	<span class="legal-line">
		<a href="/terms">Terms</a> · <a href="/privacy">Privacy</a>
	</span>
</footer>

<style>
	.footer {
		text-align: center;
		padding: 40px 24px 112px; /* extra bottom padding for sticky CTA */
		font-size: 13px;
		color: var(--text-secondary);
		letter-spacing: 0.4px;
		line-height: 1.8;
		border-top: 1px solid var(--surface-border);
		margin-top: 40px;
	}

	.legal-line {
		display: block;
		margin-top: 10px;
		font-size: 12px;
		color: var(--text-muted);
	}

	.footer a {
		color: var(--text-primary);
		font-weight: 600;
		text-decoration: underline;
		text-decoration-color: rgba(250, 204, 21, 0.4);
		text-underline-offset: 3px;
		transition: all 0.2s;
	}

	.footer a:hover {
		color: var(--accent-gold, #facc15);
		text-decoration-color: currentColor;
	}
</style>
