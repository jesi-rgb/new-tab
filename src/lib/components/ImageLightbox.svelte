<script lang="ts">
	import { fade, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { dismissable } from '$lib/dismiss';

	let { src, alt, onclose }: { src: string; alt: string; onclose: () => void } = $props();

	// Reduced motion keeps the fade but drops the zoom.
	const zoomFrom = $derived(prefersReducedMotion.current ? 1 : 0.96);

	const focusOnMount = (node: HTMLElement) => node.focus();

	// Mounted inside the sticky PR pane, whose stacking context would cap our
	// z-index below the list's raised rows (branch, indicators). Escape to <body>.
	const portal = (node: HTMLElement) => {
		document.body.appendChild(node);
		return () => node.remove();
	};
</script>

<!-- Modal: keys never reach the window-level PR shortcuts (j/k/arrows) underneath. -->
<svelte:document onkeydown={(e) => e.stopPropagation()} />

<div
	class="backdrop"
	{@attach portal}
	role="dialog"
	aria-modal="true"
	aria-label={alt || 'Image'}
	in:fade={{ duration: 200, easing: cubicOut }}
	out:fade={{ duration: 140, easing: cubicOut }}
>
	<!-- Escape or a press anywhere outside the image closes. -->
	<img
		{src}
		{alt}
		{@attach dismissable(() => true, onclose)}
		in:scale={{ start: zoomFrom, duration: 200, easing: cubicOut }}
		out:scale={{ start: zoomFrom, duration: 140, easing: cubicOut }}
	/>
	<button class="close" type="button" aria-label="Close image" onclick={onclose} {@attach focusOnMount}>
		<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75">
			<path d="M4 4l8 8M12 4l-8 8" stroke-linecap="round" />
		</svg>
	</button>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: 100;
		display: grid;
		place-items: center;
		padding: 2rem;
		/* Darkening alone leaves the page text sharp enough to compete with the image. */
		backdrop-filter: blur(6px);
		background: rgba(0, 0, 0, 0.72);
		cursor: zoom-out;
	}

	img {
		max-width: 100%;
		max-height: calc(100dvh - 4rem);
		object-fit: contain;
		border-radius: 8px;
		box-shadow: var(--shadow-lg);
		cursor: default;
	}

	.close {
		position: absolute;
		top: 1rem;
		right: 1rem;
		display: grid;
		place-items: center;
		width: 2.25rem;
		height: 2.25rem;
		border-radius: 50%;
		color: #fff;
		background: rgba(255, 255, 255, 0.12);
		transition:
			background 0.15s,
			transform 120ms ease-out;
	}

	.close:hover {
		background: rgba(255, 255, 255, 0.22);
	}

	.close:active {
		transform: scale(0.94);
	}
</style>
