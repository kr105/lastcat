<!--
	The hero tagline is shown to every visitor regardless of wallet
	state. Previously it was gated on `!isConnected` so it vanished
	after connecting, which left an awkward blank slab at the top of
	the page. Same full copy for everyone — the sticky CTA is what
	differentiates the connected vs not-connected experience.
-->
<section class="hero">
	<h1 class="hero-line1">Be the last one standing.</h1>
	<h1 class="hero-line2">Win the entire pot.</h1>
	<p class="hero-sub">
		Pay 1,000 $CAT to become the Last Cat. Each entry resets a shrinking countdown.
		When it hits zero, the last player wins 90% of everything, with 5% burned and 5% rolling into the next round.
	</p>
</section>

<style>
	.hero {
		text-align: center;
		padding: 48px 24px 32px;
		max-width: 600px;
		margin: 0 auto;
	}

	.hero-line1 {
		font-size: 36px;
		font-weight: 800;
		color: var(--text-primary);
		line-height: 1.1;
		margin-bottom: 4px;
	}

	.hero-line2 {
		font-size: 36px;
		font-weight: 800;
		color: var(--accent-gold);
		line-height: 1.1;
		margin-bottom: 20px;
	}

	.hero-sub {
		font-size: 16px;
		color: var(--text-secondary);
		line-height: 1.6;
		max-width: 480px;
		margin: 0 auto;
	}

	@media (max-width: 640px) {
		.hero {
			padding: 32px 16px 24px;
		}
		.hero-line1, .hero-line2 {
			font-size: 28px;
		}
		.hero-sub {
			font-size: 14px;
		}
	}
</style>
