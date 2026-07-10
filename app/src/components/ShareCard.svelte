<script lang="ts">
	import { onMount } from 'svelte';
	import { formatTokenAmountFull, truncateAddress } from '$lib/utils/format';
	import { DECIMALS } from '$lib/solana/constants';
	import { track } from '$lib/analytics/events';

	interface Props {
		round: number;
		winner: string;
		winnerPayout: number;
		totalEntries: number;
	}

	let { round, winner, winnerPayout, totalEntries }: Props = $props();

	let canvasEl: HTMLCanvasElement | undefined = $state();
	let downloading = $state(false);
	let copied = $state(false);

	const W = 1200;
	const H = 630;

	function drawCard() {
		const c = canvasEl;
		if (!c) return;
		const ctx = c.getContext('2d');
		if (!ctx) return;
		c.width = W;
		c.height = H;

		// Background gradient
		const bg = ctx.createLinearGradient(0, 0, W, H);
		bg.addColorStop(0, '#0f1015');
		bg.addColorStop(1, '#1a1410');
		ctx.fillStyle = bg;
		ctx.fillRect(0, 0, W, H);

		// Subtle gold radial glow
		const glow = ctx.createRadialGradient(W * 0.5, H * 0.32, 0, W * 0.5, H * 0.32, 600);
		glow.addColorStop(0, 'rgba(250, 204, 21, 0.22)');
		glow.addColorStop(1, 'rgba(250, 204, 21, 0)');
		ctx.fillStyle = glow;
		ctx.fillRect(0, 0, W, H);

		// Crown emoji
		ctx.font = '120px system-ui, sans-serif';
		ctx.textAlign = 'center';
		ctx.fillText('👑', W / 2, 180);

		// Headline
		ctx.fillStyle = '#facc15';
		ctx.font = 'bold 64px system-ui, sans-serif';
		ctx.fillText('LAST CAT STANDING', W / 2, 260);

		// Subline
		ctx.fillStyle = '#fafafa';
		ctx.font = 'bold 44px system-ui, sans-serif';
		ctx.fillText(`I won round #${round}`, W / 2, 330);

		// Pot
		ctx.fillStyle = '#facc15';
		ctx.font = 'bold 88px ui-monospace, monospace';
		const potText = `${formatTokenAmountFull(winnerPayout, DECIMALS)} $CATCOIN`;
		ctx.fillText(potText, W / 2, 440);

		// Stats line
		ctx.fillStyle = '#a1a1aa';
		ctx.font = '24px ui-monospace, monospace';
		ctx.fillText(
			`${truncateAddress(winner, 6)}  ·  ${totalEntries} entries  ·  60% of the pot`,
			W / 2,
			500
		);

		// Footer
		ctx.fillStyle = '#facc15';
		ctx.font = 'bold 28px system-ui, sans-serif';
		ctx.fillText('lastcatstanding.net', W / 2, 580);
	}

	onMount(() => {
		queueMicrotask(drawCard);
	});

	async function downloadPng() {
		const c = canvasEl;
		if (!c) return;
		downloading = true;
		track('share_card_download', { round });
		try {
			c.toBlob((blob) => {
				if (!blob) return;
				const url = URL.createObjectURL(blob);
				const a = document.createElement('a');
				a.href = url;
				a.download = `lastcat-win-round-${round}.png`;
				document.body.appendChild(a);
				a.click();
				a.remove();
				setTimeout(() => URL.revokeObjectURL(url), 1000);
			}, 'image/png');
		} finally {
			downloading = false;
		}
	}

	async function copyImage() {
		const c = canvasEl;
		if (!c) return;
		// ClipboardItem + image is supported in Chrome/Edge/Safari but not
		// Firefox. Fall through silently if it fails: the download button
		// is the universal fallback.
		try {
			const blob: Blob | null = await new Promise((resolve) =>
				c.toBlob((b) => resolve(b), 'image/png')
			);
			if (!blob) return;
			const Item = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
			if (!Item || !navigator.clipboard?.write) return;
			await navigator.clipboard.write([new Item({ 'image/png': blob })]);
			copied = true;
			track('share_card_copy', { round });
			setTimeout(() => (copied = false), 2200);
		} catch (err) {
			console.warn('clipboard image copy not supported', err);
		}
	}

	function shareToX() {
		track('share_card_x', { round });
		const text =
			`I just won round #${round} of @lastcat_gg with ` +
			`${formatTokenAmountFull(winnerPayout, DECIMALS)} $CATCOIN 👑`;
		const url = 'https://lastcatstanding.net';
		const intent =
			`https://x.com/intent/tweet?text=${encodeURIComponent(text)}` +
			`&url=${encodeURIComponent(url)}`;
		window.open(intent, '_blank', 'noopener');
	}
</script>

<div class="share-card-block">
	<canvas bind:this={canvasEl} class="share-canvas"></canvas>
	<div class="share-actions">
		<button class="share-btn share-x" onclick={shareToX}>
			Share on X
		</button>
		<button class="share-btn share-copy" onclick={copyImage}>
			{copied ? 'Copied!' : 'Copy image'}
		</button>
		<button class="share-btn share-dl" onclick={downloadPng} disabled={downloading}>
			{downloading ? 'Saving...' : 'Save PNG'}
		</button>
	</div>
	<div class="share-hint">
		Share on X opens the tweet draft. Paste the copied image (or attach
		the saved PNG) so the win shows up in the post.
	</div>
</div>

<style>
	.share-card-block {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin-top: 8px;
		margin-bottom: 18px;
	}

	.share-canvas {
		width: 100%;
		height: auto;
		border-radius: var(--radius-sm);
		border: 1px solid rgba(250, 204, 21, 0.35);
		box-shadow: 0 0 32px rgba(250, 204, 21, 0.18);
	}

	.share-actions {
		display: grid;
		grid-template-columns: 1fr 1fr 1fr;
		gap: 8px;
	}

	.share-btn {
		padding: 9px 6px;
		border-radius: var(--radius-sm);
		font-size: 12px;
		font-weight: 700;
		letter-spacing: 0.5px;
		cursor: pointer;
		border: 1px solid var(--surface-border);
	}

	.share-x {
		background: #fff;
		color: #000;
		border-color: #fff;
	}
	.share-x:hover { filter: brightness(0.95); }

	.share-copy, .share-dl {
		background: rgba(255, 255, 255, 0.06);
		color: var(--text-primary);
	}
	.share-copy:hover, .share-dl:hover {
		background: rgba(255, 255, 255, 0.1);
	}

	.share-btn:disabled { opacity: 0.55; cursor: not-allowed; }

	.share-hint {
		font-size: 10px;
		color: var(--text-muted);
		line-height: 1.4;
		text-align: center;
	}

	@media (max-width: 480px) {
		.share-actions { grid-template-columns: 1fr 1fr; }
		.share-x { grid-column: 1 / -1; }
	}
</style>
