<script lang="ts">
	import { createQuery } from '@tanstack/svelte-query';
	import { Droplet, MapPin } from '@lucide/svelte';
	import Sparkline from './Sparkline.svelte';
	import RainBars from './RainBars.svelte';
	import { settings } from '$lib/settings.svelte';
	import { dismissable } from '$lib/dismiss';
	import { weatherEmoji, type GeoResult } from '$lib/weather';
	import { locationSearchQuery, weatherQuery } from '$lib/queries';

	const weatherResult = createQuery(weatherQuery);
	const weather = $derived(weatherResult.data ?? null);
	const loading = $derived(weatherResult.isLoading);
	const error = $derived(weatherResult.error?.message ?? '');

	// Below this daily chance (%), rain isn't worth the chip's space.
	const RAIN_THRESHOLD = 30;
	const rain = $derived(weather && weather.rain.chance >= RAIN_THRESHOLD ? weather.rain : null);

	let editing = $state(false);
	let query = $state('');
	// Trimmed query, updated 300ms after typing stops.
	let searchTerm = $state('');

	const search = createQuery(() => locationSearchQuery(searchTerm));
	const results = $derived(search.data ?? []);
	const searching = $derived(search.isFetching);

	let searchTimer: ReturnType<typeof setTimeout>;
	function onQueryInput() {
		clearTimeout(searchTimer);
		const term = query.trim();
		if (term.length < 2) {
			searchTerm = '';
			return;
		}
		searchTimer = setTimeout(() => (searchTerm = term), 300);
	}

	function close() {
		editing = false;
		query = '';
		searchTerm = '';
	}

	function pick(r: GeoResult) {
		settings.setWeather(true, r.latitude, r.longitude, locationLabel(r));
		close();
	}

	function locationLabel(r: GeoResult) {
		return [r.name, r.admin1, r.country].filter(Boolean).join(', ');
	}
</script>

<div class="weather" {@attach dismissable(() => editing, close)}>
	<button
		class="chip"
		onclick={() => (editing ? close() : (editing = true))}
		title={settings.current.weather.latitude === null ? 'Set weather location' : 'Change weather location'}
		aria-expanded={editing}
	>
		{#if settings.current.weather.latitude === null}
			<MapPin size={15} />
			<span class="muted">Set location</span>
		{:else if loading}
			<span class="muted">Loading weather…</span>
		{:else if error}
			<span class="muted error">{error}</span>
		{:else if weather}
			<span class="emoji">{weatherEmoji(weather.code, weather.isDay)}</span>
			<span class="temp">{weather.temperature}°</span>
			<Sparkline values={weather.hourly} marker={weather.nowHour} />
			<span class="range">H:{weather.high}° L:{weather.low}°</span>
			{#if rain}
				<span class="rain" title="{rain.chance}% chance of rain · {rain.total.toFixed(1)} mm today">
					<RainBars chance={rain.hourlyChance} amount={rain.hourlyAmount} nowHour={weather.nowHour} />
					<span class="rain-chance">
						<Droplet size={12} fill="currentColor" strokeWidth={0} />{rain.chance}%
					</span>
				</span>
			{/if}
		{/if}
	</button>

	{#if editing}
		<div class="popover">
			{#if weather && settings.current.weather.latitude !== null}
				<p class="summary">
					{weather.description} · feels like {weather.apparentTemperature}°
				</p>
			{/if}
			<input
				type="text"
				placeholder="Search a city…"
				aria-label="Weather location"
				bind:value={query}
				oninput={onQueryInput}
				{@attach (node) => node.focus()}
			/>
			{#if searching}
				<p class="muted small">Searching…</p>
			{:else if results.length > 0}
				<ul class="results">
					{#each results as r (r.latitude + '' + r.longitude)}
						<li>
							<button onclick={() => pick(r)}>{locationLabel(r)}</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{/if}
</div>

<style>
	.weather {
		position: relative;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		height: 2.25rem;
		padding: 0 0.75rem;
		background: none;
		border: none;
		border-radius: 10px;
		font-size: 0.9rem;
		color: var(--text);
		white-space: nowrap;
		transition:
			background 0.15s,
			transform 120ms ease-out;
	}

	.chip:hover,
	.chip[aria-expanded='true'] {
		background: var(--surface-hover);
	}

	.chip:active {
		transform: scale(0.97);
	}

	.emoji {
		font-size: 1.15rem;
		line-height: 1;
	}

	.temp {
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}

	.range {
		font-size: 0.8rem;
		color: var(--text-subtle);
		font-variant-numeric: tabular-nums;
	}

	.rain {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		margin-left: 0.15rem;
		padding-left: 0.6rem;
		border-left: 1px solid var(--border);
	}

	.rain-chance {
		display: inline-flex;
		align-items: center;
		gap: 0.15rem;
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--rain);
		font-variant-numeric: tabular-nums;
	}

	.error {
		max-width: 16rem;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.popover {
		position: absolute;
		top: calc(100% + 0.5rem);
		right: 0;
		z-index: 10;
		width: 18rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 0.75rem;
		box-shadow: var(--shadow-lg);
		transform-origin: top right;
		transition:
			opacity 150ms ease-out,
			transform 150ms cubic-bezier(0.23, 1, 0.32, 1);

		@starting-style {
			opacity: 0;
			transform: translateY(-4px) scale(0.98);
		}
	}

	.summary {
		margin: 0 0 0.6rem;
		font-size: 0.85rem;
		color: var(--text-muted);
	}

	input {
		width: 100%;
		border: 1px solid transparent;
		background: var(--surface-hover);
		border-radius: 10px;
		padding: 0.6rem 0.8rem;
		font-size: 0.9rem;
		color: var(--text);
	}

	input:focus {
		outline: none;
		border-color: var(--accent);
	}

	.results {
		list-style: none;
		margin: 0.5rem 0 0;
		padding: 0;
	}

	.results button {
		display: block;
		width: 100%;
		text-align: left;
		background: none;
		border: none;
		padding: 0.5rem;
		border-radius: 8px;
		font-size: 0.88rem;
		color: var(--text);
	}

	.results button:hover {
		background: var(--surface-hover);
	}

	.muted {
		color: var(--text-muted);
	}

	.small {
		font-size: 0.85rem;
		margin: 0.5rem 0 0;
	}

	@media (prefers-reduced-motion: reduce) {
		.popover {
			transition-property: opacity;
		}
	}
</style>
