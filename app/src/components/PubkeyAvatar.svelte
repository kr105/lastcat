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

	// Heraldic metal, not rainbow: every avatar is a distinct shade of
	// struck gold/bronze/ember. Hues are clamped to a warm 14..58deg band
	// and saturation kept low so the identicons read as minted coins on
	// the battlefield rather than a beach-ball spectrum.
	let h = $derived(hash(pubkey));
	let hue1 = $derived(20 + (h % 36)); // 20..56  amber -> gold
	let hue2 = $derived(14 + ((h * 7) % 30)); // 14..44  ember -> bronze
	let hue3 = $derived(28 + ((h * 13) % 30)); // 28..58  gold -> brass
	let rot = $derived(h % 360);
	// Show 3 characters of the address when the avatar is large enough
	// to read them comfortably; fall back to a single initial below 28px
	// (e.g. tiny in-line uses).
	let charCount = $derived(size >= 28 ? 3 : 1);
	let initial = $derived(pubkey ? pubkey.slice(0, charCount).toUpperCase() : '?');
	let fontScale = $derived(charCount === 3 ? 0.3 : 0.42);
	let style = $derived(
		`width:${size}px;height:${size}px;background:` +
			`conic-gradient(from ${rot}deg, ` +
			`hsl(${hue1} 60% 52%) 0deg, ` +
			`hsl(${hue2} 56% 38%) 120deg, ` +
			`hsl(${hue3} 68% 58%) 240deg, ` +
			`hsl(${hue1} 60% 52%) 360deg);` +
			`font-size:${Math.max(9, Math.round(size * fontScale))}px;`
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
		color: #2a1c0c;
		text-shadow: 0 1px 0 rgba(255, 226, 170, 0.4);
		font-family: var(--font-mono, monospace);
		flex-shrink: 0;
		box-shadow: inset 0 0 0 1.5px rgba(40, 26, 10, 0.4), inset 0 0 10px rgba(0, 0, 0, 0.3);
		letter-spacing: -0.02em;
	}
</style>
