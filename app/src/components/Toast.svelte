<script lang="ts">
	import { toastStore } from '$lib/stores/toast';
</script>

<div class="toast-container">
	{#each $toastStore as toast (toast.id)}
		<div
			class="toast toast-{toast.type} animate-slide-in"
		>
			<span class="toast-text">{toast.text}</span>
			{#if toast.action}
				<button class="toast-action" onclick={toast.action.callback}>
					{toast.action.label}
				</button>
			{/if}
			<button class="toast-close" onclick={() => toastStore.dismiss(toast.id)}>×</button>
		</div>
	{/each}
</div>

<style>
	.toast-container {
		position: fixed;
		top: 72px;
		right: 16px;
		left: auto;
		z-index: 320;
		display: flex;
		flex-direction: column;
		gap: 8px;
		max-width: 360px;
	}

	@media (max-width: 480px) {
		.toast-container {
			top: 64px;
			left: 12px;
			right: 12px;
			max-width: none;
		}
	}

	.toast {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 12px 16px;
		border-radius: var(--radius-sm);
		font-size: 14px;
		font-weight: 500;
		box-shadow: 0 4px 24px rgba(0, 0, 0, 0.4);
	}

	.toast-success {
		background: var(--success-green);
		color: #000;
	}

	.toast-error {
		background: var(--critical-red);
		color: #000;
	}

	.toast-info {
		background: var(--accent-cyan);
		color: #000;
	}

	.toast-warning {
		background: var(--warning-orange);
		color: #000;
	}

	.toast-text {
		flex: 1;
	}

	.toast-action {
		padding: 4px 10px;
		border-radius: 4px;
		background: rgba(0, 0, 0, 0.2);
		color: inherit;
		font-size: 12px;
		font-weight: 700;
	}

	.toast-close {
		background: none;
		color: inherit;
		font-size: 18px;
		opacity: 0.7;
		padding: 0 2px;
	}

	.toast-close:hover {
		opacity: 1;
	}
</style>
