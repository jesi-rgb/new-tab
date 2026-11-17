<script lang="ts">
	import { CircleCheck, CircleFadingPlay, CircleX } from '@lucide/svelte';

	let {
		status,
		size = 20,
		strokeWidth = 2
	}: {
		status: 'success' | 'failure' | 'pending';
		size?: number;
		strokeWidth?: number;
	} = $props();
</script>

{#if status === 'success'}
	<CircleCheck {size} {strokeWidth} />
{:else if status === 'failure'}
	<CircleX {size} {strokeWidth} />
{:else}
	<span class="running"><CircleFadingPlay {size} {strokeWidth} /></span>
{/if}

<style>
	.running {
		display: inline-flex;
	}

	/* Spin the ring (solid arc + fading dashes) like a spinner, clockwise so the
	   dashes trail; the play triangle (2nd path) stays still. */
	.running :global(path:not(:nth-child(2))) {
		transform-box: view-box;
		transform-origin: center;
		animation: ci-spin 1.6s linear infinite;
	}

	@keyframes ci-spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.running :global(path) {
			animation: none;
		}
	}
</style>
