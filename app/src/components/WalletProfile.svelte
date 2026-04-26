<script lang="ts">
	import { onMount } from 'svelte';
	import { profileStore } from '$lib/stores/profile';
	import { truncateAddress, solscanAddress, formatTokenAmountFull, formatTimeAgo } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import PubkeyAvatar from './PubkeyAvatar.svelte';

	let dialogEl: HTMLDivElement | undefined = $state();

	function close() {
		profileStore.hide();
	}

	function copyAddr(addr: string) {
		if (typeof navigator === 'undefined' || !navigator.clipboard) return;
		navigator.clipboard.writeText(addr).catch(() => {});
	}

	$effect(() => {
		if ($profileStore.visiblePubkey) {
			queueMicrotask(() => dialogEl?.focus());
		}
	});

	onMount(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && $profileStore.visiblePubkey) close();
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	});

	// Convert the totalWonCat string (raw token units, no decimals
	// applied) into a Number for formatTokenAmountFull. JS numbers
	// hold integers up to 2^53, plenty for the foreseeable lifetime
	// of this game.
	function rawToNumber(s: string): number {
		const n = Number(s);
		return Number.isFinite(n) ? n : 0;
	}
</script>

{#if $profileStore.visiblePubkey}
	<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
	<div class="overlay" role="presentation" onclick={close}>
		<div
			bind:this={dialogEl}
			class="card"
			role="dialog"
			aria-modal="true"
			aria-labelledby="profile-title"
			tabindex="-1"
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => e.stopPropagation()}
		>
			<button class="close" onclick={close} aria-label="Close">×</button>

			<header class="head">
				<PubkeyAvatar pubkey={$profileStore.visiblePubkey} size={56} />
				<div class="head-text">
					<div id="profile-title" class="addr mono">
						{truncateAddress($profileStore.visiblePubkey, 6)}
					</div>
					<div class="links">
						<button class="link-btn" onclick={() => copyAddr($profileStore.visiblePubkey ?? '')}>copy</button>
						<a
							class="link-btn"
							href={solscanAddress($profileStore.visiblePubkey)}
							target="_blank"
							rel="noopener noreferrer"
						>solscan ↗</a>
					</div>
				</div>
			</header>

			{#if $profileStore.loading}
				<div class="loading">
					<span class="spinner" aria-hidden="true"></span>
					Loading profile...
				</div>
			{:else if $profileStore.notFound}
				<div class="empty">
					{#if $profileStore.error}
						<div class="empty-line">{$profileStore.error}</div>
					{:else}
						<div class="empty-line">No entries yet. This wallet hasn't played a round.</div>
					{/if}
				</div>
			{:else if $profileStore.error}
				<div class="empty">
					<div class="empty-line">Couldn't load profile: {$profileStore.error}</div>
				</div>
			{:else if $profileStore.data}
				{@const d = $profileStore.data}
				<div class="grid">
					<div class="stat">
						<div class="stat-num mono text-gold">{d.roundsWon.toLocaleString('en-US')}</div>
						<div class="stat-lbl">wins</div>
					</div>
					<div class="stat">
						<div class="stat-num mono">{d.roundsPlayed.toLocaleString('en-US')}</div>
						<div class="stat-lbl">rounds</div>
					</div>
					<div class="stat">
						<div class="stat-num mono">{d.totalEntries.toLocaleString('en-US')}</div>
						<div class="stat-lbl">entries</div>
					</div>
					<div class="stat wide">
						<div class="stat-num mono text-gold">
							{formatTokenAmountFull(rawToNumber(d.totalWonCat), DECIMALS)} <span class="unit">$CATCOIN</span>
						</div>
						<div class="stat-lbl">total winnings</div>
					</div>
				</div>

				{#if d.recentRounds.length > 0}
					<div class="recent-head">RECENT ROUNDS</div>
					<ul class="recent">
						{#each d.recentRounds as r (r.round)}
							{@const userWon = r.winner === d.player}
							<li class="recent-row">
								<a class="recent-link" href="/round/{r.round}">
									<span class="recent-num mono">#{r.round}</span>
									<span class="recent-result mono" class:recent-won={userWon}>
										{userWon ? '👑 won' : 'played'}
									</span>
									<span class="recent-pot mono">
										{formatTokenAmountFull(r.finalPot, DECIMALS)}
									</span>
								</a>
							</li>
						{/each}
					</ul>
				{/if}

				{#if d.lastSeen}
					<div class="last-seen mono">last seen {formatTimeAgo(d.lastSeen)}</div>
				{/if}
			{/if}
		</div>
	</div>
{/if}

<style>
	.overlay {
		position: fixed;
		inset: 0;
		background: rgba(9, 9, 11, 0.82);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 260;
		backdrop-filter: blur(6px);
		padding: 16px;
	}

	.card {
		position: relative;
		width: 100%;
		max-width: 460px;
		background: var(--surface);
		border: 1px solid var(--surface-border);
		border-radius: var(--radius);
		padding: 26px 26px 22px;
		max-height: 86vh;
		overflow-y: auto;
	}

	.card:focus { outline: none; }
	.card:focus-visible {
		outline: 2px solid var(--accent-cyan);
		outline-offset: 4px;
	}

	.close {
		position: absolute;
		top: 8px;
		right: 12px;
		background: transparent;
		border: none;
		color: var(--text-muted);
		font-size: 24px;
		line-height: 1;
		width: 32px;
		height: 32px;
		cursor: pointer;
	}
	.close:hover { color: var(--text-primary); }

	.head {
		display: flex;
		align-items: center;
		gap: 14px;
		margin-bottom: 18px;
	}

	.head-text { display: flex; flex-direction: column; gap: 4px; }

	.addr {
		font-size: 16px;
		color: var(--text-primary);
		font-weight: 700;
		letter-spacing: 0.4px;
	}

	.links { display: flex; gap: 12px; }

	.link-btn {
		font-size: 11px;
		color: var(--text-muted);
		background: transparent;
		border: none;
		padding: 0;
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 2px;
		font-family: var(--font-mono);
	}
	.link-btn:hover { color: var(--text-primary); }

	.loading {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		padding: 36px 0;
		color: var(--text-muted);
		font-size: 13px;
	}

	.spinner {
		width: 18px;
		height: 18px;
		border: 2px solid rgba(103, 232, 249, 0.3);
		border-top-color: var(--accent-cyan);
		border-radius: 50%;
		animation: profile-spin 0.9s linear infinite;
	}

	@keyframes profile-spin { to { transform: rotate(360deg); } }

	.empty { padding: 28px 4px; text-align: center; color: var(--text-muted); font-size: 13px; }
	.empty-line { line-height: 1.5; }

	.grid {
		display: grid;
		grid-template-columns: 1fr 1fr 1fr;
		gap: 10px;
		margin-bottom: 22px;
	}

	.stat {
		text-align: center;
		padding: 14px 8px;
		border-radius: var(--radius-sm);
		background: rgba(255, 255, 255, 0.03);
		border: 1px solid var(--surface-border);
	}

	.stat.wide {
		grid-column: 1 / -1;
	}

	.stat-num {
		font-size: 22px;
		font-weight: 800;
		letter-spacing: 0.5px;
	}
	.unit {
		font-size: 12px;
		color: var(--accent-gold);
		font-weight: 700;
		margin-left: 4px;
	}

	.stat-lbl {
		font-size: 10px;
		letter-spacing: 1.2px;
		color: var(--text-muted);
		text-transform: uppercase;
		margin-top: 4px;
	}

	.recent-head {
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 1.5px;
		color: var(--text-muted);
		margin-bottom: 8px;
	}

	.recent {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.recent-row { padding: 0; }

	.recent-link {
		display: grid;
		grid-template-columns: 60px 1fr auto;
		gap: 10px;
		align-items: center;
		padding: 8px 10px;
		border-radius: var(--radius-sm);
		background: rgba(255, 255, 255, 0.025);
		border: 1px solid var(--surface-border);
		text-decoration: none;
		color: var(--text-primary);
		font-size: 13px;
	}

	.recent-link:hover { background: rgba(255, 255, 255, 0.05); }

	.recent-num { color: var(--text-muted); }

	.recent-result { color: var(--text-secondary); }
	.recent-result.recent-won { color: var(--accent-gold); font-weight: 700; }

	.recent-pot { color: var(--text-muted); font-size: 12px; }

	.last-seen {
		margin-top: 14px;
		text-align: center;
		font-size: 11px;
		color: var(--text-muted);
	}
</style>
