<script lang="ts">
	import { gameStore } from '$lib/stores/game';

	let error = $derived($gameStore.error);

	function dismiss() {
		gameStore.setError(null);
	}
</script>

{#if error}
	<div class="error-banner" role="alert" aria-live="assertive">
		<span class="icon" aria-hidden="true">⚠️</span>
		<div class="text">
			<div class="title">Connection problem</div>
			<div class="detail">{error}</div>
		</div>
		<button class="dismiss" onclick={dismiss} aria-label="Dismiss error">×</button>
	</div>
{/if}

<style>
	.error-banner {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 20px;
		background: linear-gradient(180deg, rgba(248, 113, 113, 0.95), rgba(220, 38, 38, 0.95));
		color: #fff;
		font-size: 13px;
		z-index: 300;
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
		animation: slideDown 0.25s ease-out;
	}

	.icon {
		font-size: 18px;
		flex-shrink: 0;
	}

	.text {
		flex: 1;
		line-height: 1.3;
	}

	.title {
		font-weight: 700;
	}

	.detail {
		opacity: 0.92;
		font-size: 12px;
		margin-top: 1px;
	}

	.dismiss {
		background: rgba(0, 0, 0, 0.18);
		color: #fff;
		border-radius: 6px;
		width: 28px;
		height: 28px;
		font-size: 18px;
		line-height: 1;
		flex-shrink: 0;
	}

	.dismiss:hover {
		background: rgba(0, 0, 0, 0.32);
	}

	@keyframes slideDown {
		from { transform: translateY(-100%); }
		to { transform: translateY(0); }
	}
</style>
