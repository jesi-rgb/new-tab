<script lang="ts">
	import favicon from '$lib/assets/favicon.svg';
	import 'allo-font/allo-friendly.css';
	import '../app.css';

	let { children } = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}
