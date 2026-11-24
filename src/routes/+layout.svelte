<script lang="ts">
	import favicon from '$lib/assets/favicon.svg';
	import 'allo-font/allo-friendly.css';
	import '@fontsource-variable/azeret-mono';
	import '../app.css';
	import { PersistQueryClientProvider } from '@tanstack/svelte-query-persist-client';
	import { queryClient, persistOptions } from '$lib/queries';

	let { children } = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<PersistQueryClientProvider client={queryClient} {persistOptions}>
	{@render children()}
</PersistQueryClientProvider>
