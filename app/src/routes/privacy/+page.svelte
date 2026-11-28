<svelte:head>
	<title>Privacy Policy · Last Cat Standing</title>
	<meta name="description" content="Privacy Policy for Last Cat Standing, an on-chain countdown game on Solana." />
</svelte:head>

<main class="legal">
	<a class="back" href="/">&larr; Last Cat Standing</a>
	<h1>Privacy Policy</h1>
	<p class="updated">Last updated: 28 November 2026</p>

	<p>
		Last Cat Standing is a non-custodial, on-chain game. We collect as
		little as possible and never ask for anything sensitive.
	</p>

	<h2>What we do not collect</h2>
	<p>
		No accounts, no emails, no names, no KYC. We never ask for and never
		store your seed phrase or private keys. Connecting a wallet only shares
		its public address with the page so it can build transactions you sign
		yourself.
	</p>

	<h2>On-chain data is public</h2>
	<p>
		Every entry, win, and balance lives on the Solana blockchain and is
		public by design. Your wallet address and its activity are visible to
		anyone on a block explorer. That is a property of public blockchains,
		not something this site creates.
	</p>

	<h2>Analytics</h2>
	<p>
		We use privacy-respecting product analytics (PostHog) to understand
		aggregate usage: errors, page views, and clicks. Click tracking
		records the text of the element you click, which can include the
		shortened wallet address shown on the wallet button. We do not link
		it to any real-world identity and we do not sell data. PostHog sets a
		first-party cookie and a local storage entry holding a random
		anonymous ID, so it can tell repeat visits apart. We also use
		Cloudflare for hosting and basic, cookieless traffic insights.
	</p>

	<h2>Cookies and local storage</h2>
	<p>
		Besides the PostHog identifier above, the site stores small values in
		your browser (which wallet you last used and whether you chose to
		disconnect) so the experience works on reload. You can clear all of
		these any time from your browser settings.
	</p>

	<h2>Third parties</h2>
	<p>
		PostHog (analytics) and Cloudflare (hosting/CDN) process limited
		technical data on our behalf. Your wallet and RPC provider handle the
		on-chain side. We do not share data beyond what these services need to
		function.
	</p>

	<h2>Contact</h2>
	<p>
		Questions? See <a href="/.well-known/security.txt">security.txt</a> or
		reach out via the links in the footer.
	</p>

	<p class="foot"><a href="/terms">Terms of Service</a></p>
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
