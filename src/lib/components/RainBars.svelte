<script lang="ts">
	type Props = {
		/** Chance of precipitation per local hour, 0-100, starting at 00:00. */
		chance: number[];
		/** Precipitation per local hour in mm, aligned with `chance`. */
		amount: number[];
		/** Current local time as a fractional hour. */
		nowHour: number;
	};

	let { chance, amount, nowHour }: Props = $props();

	// Two-hour bars, like Apple Weather's day row.
	const HOURS = 2;
	const BAR = 4;
	const GAP = 2;
	const HEIGHT = 18;

	const bars = $derived(
		Array.from({ length: Math.ceil(chance.length / HOURS) }, (_, i) => {
			const from = i * HOURS;
			const to = from + HOURS;
			const p = Math.max(...chance.slice(from, to));
			const mm = amount.slice(from, to).reduce((a, b) => a + b, 0);
			const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;
			return {
				x: i * (BAR + GAP),
				fill: (p / 100) * HEIGHT,
				past: to <= nowHour,
				now: from <= nowHour && nowHour < to,
				label: `${hh(from)}–${hh(to)} · ${p}% · ${mm.toFixed(1)} mm`
			};
		})
	);

	const width = $derived(bars.length * (BAR + GAP) - GAP);
</script>

<svg class="rain-bars" {width} height={HEIGHT} viewBox="0 0 {width} {HEIGHT}" role="img" aria-label="Chance of rain through the day">
	{#each bars as bar (bar.x)}
		<g class:past={bar.past} class:now={bar.now}>
			<title>{bar.label}</title>
			<rect class="track" x={bar.x} y="0" width={BAR} height={HEIGHT} rx="1.5" />
			{#if bar.fill > 0}
				<rect class="fill" x={bar.x} y={HEIGHT - bar.fill} width={BAR} height={bar.fill} rx="1.5" />
			{/if}
		</g>
	{/each}
</svg>

<style>
	.rain-bars {
		display: block;
		flex-shrink: 0;
	}

	.track {
		fill: var(--border-strong);
	}

	.fill {
		fill: var(--rain);
	}

	.past {
		opacity: 0.4;
	}

	.now .track {
		fill: var(--text-subtle);
	}
</style>
