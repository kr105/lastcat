<script lang="ts">
	// Tiny deterministic identicon driven by the wallet pubkey. No
	// external dependency: a 4-color conic-gradient with rotation +
	// hue shift derived from the address. Same wallet always renders
	// the same avatar across the app (feed, dethrone alert, profile).

	interface Props {
		pubkey: string;
		size?: number;
	}

	let { pubkey, size = 32 }: Props = $props();

	// fnv-1a-ish 32-bit hash. Cheap, deterministic, no crypto needed.
	function hash(str: string): number {
		let h = 0;
		for (let i = 0; i < str.length; i++) {
			h = ((h << 5) - h + str.charCodeAt(i)) | 0;
		}
		return Math.abs(h);
	}

	let h = $derived(hash(pubkey));
	let hue1 = $derived(h % 360);
	let hue2 = $derived((h * 7) % 360);
	let hue3 = $derived((h * 13) % 360);
	let rot = $derived(h % 360);
	let initial = $derived(pubkey ? pubkey.slice(0, 1).toUpperCase() : '?');
	let style = $derived(
		`width:${size}px;height:${size}px;background:` +
			`conic-gradient(from ${rot}deg, ` +
			`hsl(${hue1} 70% 55%) 0deg, ` +
			`hsl(${hue2} 70% 45%) 120deg, ` +
			`hsl(${hue3} 80% 60%) 240deg, ` +
			`hsl(${hue1} 70% 55%) 360deg);` +
			`font-size:${Math.max(10, Math.round(size * 0.42))}px;`
	);
</script>

<span class="avatar" style={style} aria-hidden="true">{initial}</span>

<style>
	.avatar {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border-radius: 50%;
		font-weight: 800;
		color: #fff;
		text-shadow: 0 0 4px rgba(0, 0, 0, 0.6);
		font-family: var(--font-mono, monospace);
		flex-shrink: 0;
		box-shadow: inset 0 0 0 1.5px rgba(0, 0, 0, 0.25);
	}
</style>
