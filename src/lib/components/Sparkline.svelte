<script lang="ts">
	type Props = {
		values: number[];
		/** Fractional index of "now"; the line is solid before it and faded after. */
		marker: number;
		width?: number;
		height?: number;
	};

	let { values, marker, width = 64, height = 20 }: Props = $props();

	const uid = $props.id();
	// Keeps the stroke and the marker dot inside the viewBox at the extremes.
	const PAD = 3;

	const geometry = $derived.by(() => {
		const n = values.length;
		const min = Math.min(...values);
		const span = Math.max(...values) - min || 1;
		const x = (i: number) => PAD + (i / (n - 1)) * (width - 2 * PAD);
		const y = (v: number) => PAD + (1 - (v - min) / span) * (height - 2 * PAD);

		const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');

		const m = Math.min(Math.max(marker, 0), n - 1);
		const i0 = Math.floor(m);
		const i1 = Math.min(i0 + 1, n - 1);
		const v = values[i0] + (values[i1] - values[i0]) * (m - i0);
		return { line, mx: x(m), my: y(v) };
	});
</script>

{#if values.length > 1}
	<svg class="sparkline" {width} {height} viewBox="0 0 {width} {height}" aria-hidden="true">
		<defs>
			<clipPath id="{uid}-past">
				<rect x="0" y="0" width={geometry.mx} {height} />
			</clipPath>
		</defs>
		<path class="future" d={geometry.line} />
		<path class="past" d={geometry.line} clip-path="url(#{uid}-past)" />
		<circle cx={geometry.mx} cy={geometry.my} r="2.75" />
	</svg>
{/if}

<style>
	.sparkline {
		display: block;
		flex-shrink: 0;
		overflow: visible;
	}

	path {
		fill: none;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.past {
		stroke: var(--text-muted);
	}

	.future {
		stroke: var(--text-subtle);
		stroke-dasharray: 2 3.5;
	}

	circle {
		fill: var(--text);
		stroke: var(--surface);
		stroke-width: 1.5;
	}
</style>
