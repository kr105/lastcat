<!--
	The hero tagline is shown to every visitor regardless of wallet
	state. Previously it was gated on `!isConnected` so it vanished
	after connecting, which left an awkward blank slab at the top of
	the page. Same full copy for everyone — the sticky CTA is what
	differentiates the connected vs not-connected experience.
-->
<section class="hero">
	<!--
		Mobile-only BETA disclaimer. The desktop navbar shows the same
		information in a centered pill; on phones there is no room for
		it up there, so we surface it here just above the hero lines.
	-->
	<div class="hero-beta" role="status" aria-label="Beta disclaimer">
		<span class="hero-beta-badge">BETA</span>
		<span class="hero-beta-note">
			UI may have quirks. All game logic runs on-chain.
		</span>
	</div>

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

	/* Shown only on narrow screens — the desktop navbar carries the
	   same disclaimer in its center pill. */
	.hero-beta {
		display: none;
		align-items: center;
		justify-content: center;
		gap: 8px;
		padding: 6px 12px;
		margin: 0 auto 20px;
		max-width: fit-content;
		border-radius: 999px;
		background: rgba(250, 204, 21, 0.07);
		border: 1px solid rgba(250, 204, 21, 0.28);
	}

	.hero-beta-badge {
		display: inline-block;
		padding: 2px 8px;
		border-radius: 6px;
		background: linear-gradient(135deg, var(--accent-gold, #facc15), #f59e0b);
		color: #000;
		font-family: var(--font-mono);
		font-size: 10px;
		font-weight: 800;
		letter-spacing: 1px;
	}

	.hero-beta-note {
		font-size: 12px;
		font-weight: 500;
		color: var(--text-secondary);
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
		.hero-beta {
			display: inline-flex;
		}
	}
</style>
