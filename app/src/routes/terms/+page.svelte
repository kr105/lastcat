<script lang="ts">
	import { PROGRAM_ID, TOKEN_MINT } from '$lib/solana/constants';
	import { solscanAddress } from '$lib/utils/format';
</script>

<svelte:head>
	<title>Terms of Service · Last Cat Standing</title>
	<meta name="description" content="Terms of Service for Last Cat Standing, an on-chain countdown game on Solana." />
</svelte:head>

<main class="legal">
	<a class="back" href="/">&larr; Last Cat Standing</a>
	<h1>Terms of Service</h1>
	<p class="updated">Last updated: 27 June 2026</p>

	<p>
		Last Cat Standing is a game whose entire logic runs on-chain through a
		public, verifiable Solana smart contract. This website is only a
		frontend to that program. By using it you agree to these terms.
	</p>

	<h2>1. What this is</h2>
	<p>
		Players pay a fixed entry of 1,000 $CATCOIN to become the &ldquo;Last
		Cat.&rdquo; Each entry resets a shrinking countdown. When it reaches
		zero, the last player to enter wins 60% of the pot, 20% is split
		among the players who held the &ldquo;Last Cat&rdquo; spot the longest
		that round, 10% seeds the next round, and 10% is burned. All of this
		is enforced by the smart contract, not by us. You can read it
		on-chain:
		<a href={solscanAddress(PROGRAM_ID.toBase58())} target="_blank" rel="noopener noreferrer">program</a>
		and
		<a href={solscanAddress(TOKEN_MINT.toBase58())} target="_blank" rel="noopener noreferrer">$CATCOIN mint</a>.
	</p>

	<h2>2. Non-custodial</h2>
	<p>
		We never take custody of your funds or your keys. You connect your own
		Solana wallet and sign every transaction yourself. Transactions are
		irreversible. We cannot move, freeze, refund, or recover your tokens.
	</p>

	<h2>3. No financial advice</h2>
	<p>
		$CATCOIN is a meme token. Nothing here is investment, financial, legal,
		or tax advice. Cryptocurrency is volatile and you can lose everything
		you put in. Only play with what you can afford to lose.
	</p>

	<h2>4. Eligibility &amp; your responsibility</h2>
	<p>
		You are responsible for ensuring that playing an on-chain game of this
		kind is legal where you live, that you are of legal age, and for any
		taxes you owe. Do not use the game where it is prohibited.
	</p>

	<h2>5. Beta &amp; no warranty</h2>
	<p>
		The game is in beta. The site is provided &ldquo;as is,&rdquo; without
		warranty of any kind. It may have bugs, downtime, or display delays.
		The on-chain contract is the source of truth; if the UI and the chain
		ever disagree, the chain wins. To the maximum extent permitted by law,
		we are not liable for any loss arising from use of the site or the
		contract.
	</p>

	<h2>6. No phishing, ever</h2>
	<p>
		We will never ask for your seed phrase or private key, and we never
		send DMs asking you to &ldquo;verify,&rdquo; &ldquo;validate,&rdquo; or
		&ldquo;sync&rdquo; your wallet. Anyone who does is a scammer. The only
		official site is this domain.
	</p>

	<h2>7. Changes</h2>
	<p>
		We may update these terms. Continued use after a change means you
		accept it.
	</p>

	<p class="foot"><a href="/privacy">Privacy Policy</a></p>
</main>

<style>
	.legal {
		max-width: 680px;
		margin: 0 auto;
		padding: 48px 24px 96px;
		color: var(--text-secondary);
		line-height: 1.7;
		font-size: 15px;
	}
	.back {
		display: inline-block;
		margin-bottom: 28px;
		font-family: var(--font-display);
		letter-spacing: 1px;
		text-transform: uppercase;
		font-size: 13px;
		color: var(--accent-gold);
		text-decoration: none;
	}
	h1 {
		font-family: var(--font-display);
		font-weight: 900;
		font-size: 32px;
		color: var(--text-primary);
		letter-spacing: 0.5px;
	}
	.updated { font-size: 13px; color: var(--text-muted); margin: 4px 0 28px; }
	h2 {
		font-family: var(--font-display);
		font-weight: 600;
		font-size: 19px;
		color: var(--text-primary);
		margin: 28px 0 8px;
	}
	p { margin: 0 0 14px; }
	a { color: var(--accent-gold); }
	.foot { margin-top: 36px; padding-top: 20px; border-top: 1px solid var(--surface-border); }
</style>
