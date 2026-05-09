<!--
	Decorative only. Sits behind the cat and queue layers via
	z-index 0. Provides a sense of place without competing
	visually. CSS only, no interaction, no animation.
-->
<div class="hill" aria-hidden="true"></div>

<style>
	.hill {
		position: absolute;
		bottom: 0;
		left: 50%;
		transform: translateX(-50%);
		width: 0;
		height: 0;
		border-left: 200px solid transparent;
		border-right: 200px solid transparent;
		border-bottom: 130px solid rgba(103, 232, 249, 0.08);
		pointer-events: none;
		z-index: 0;
	}
	@media (max-width: 480px) {
		.hill {
			border-left-width: 160px;
			border-right-width: 160px;
			border-bottom-width: 110px;
		}
	}
</style>
