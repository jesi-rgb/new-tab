<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { settings } from '$lib/settings.svelte';
	import { PrStore } from '$lib/pr-store.svelte';
	import SetupModal from '$lib/components/SetupModal.svelte';
	import PrItem from '$lib/components/PrItem.svelte';
	import { ChevronDown, ChevronRight, ChevronUp, Layers, X } from '@lucide/svelte';
	import type { PrGroup } from '$lib/stacks';
	import Shortcuts from '$lib/components/Shortcuts.svelte';
	import WeatherWidget from '$lib/components/WeatherWidget.svelte';
	import Notifications from '$lib/components/Notifications.svelte';
	import { PR_RANGES, prPath, type PrRange } from '$lib/github';
	import { prefersReducedMotion } from 'svelte/motion';
	import type { TransitionConfig } from 'svelte/transition';

	let { children } = $props();

	const prStore = new PrStore();

	let setupOpen = $state(!settings.configured);
	let now = $state(new Date());

	// Gmail-style split: a PR route renders in a side pane beside the list.
	const detailOpen = $derived(page.params.number !== undefined);
	let pane = $state<HTMLElement>();

	// The widening list pushes the pane out through the grid (see main/.detail
	// CSS); this only fades it over that same 170ms, so it stays visible while
	// it's pushed rather than vanishing first. Linear: the push sets the pace.
	function paneOut(_node: Element): TransitionConfig {
		const still = prefersReducedMotion.current;
		return {
			duration: 170,
			css: (t, u) => (still ? `opacity: ${t}` : `opacity: ${t}; filter: blur(${u * 3}px)`)
		};
	}

	// Prev/next follow what's on screen: review requests first, then the main
	// list, skipping PRs folded inside collapsed stacks.
	const order = $derived.by(() => {
		const paths = [...prStore.reviewRequestedGroups, ...prStore.filteredGroups]
			.filter((g) => !(g.prs.length > 1 && prStore.collapsedStacks.has(g.key)))
			.flatMap((g) => g.prs.map(prPath));
		return [...new Set(paths)];
	});
	const index = $derived(order.indexOf(page.url.pathname));
	const prevPath = $derived(index > 0 ? order[index - 1] : null);
	// An open PR that isn't listed (filtered out, deep link) steps to the first one.
	const nextPath = $derived(order[index + 1] ?? null);

	// The pane persists across PR switches: start each PR at its top, and keep
	// the selected row in view when stepping with the keyboard.
	$effect(() => {
		void page.url.pathname;
		// Closing: the outgoing pane stays where it was while it animates away.
		if (!detailOpen) return;
		pane?.scrollTo({ top: 0 });
		document.querySelector('.pr.active')?.scrollIntoView({ block: 'nearest' });
	});

	const NAV = { noScroll: true, keepFocus: true } as const;

	// Gmail-style keys while a PR is open. A popover or the settings modal gets
	// Escape first, and typing in a field is never hijacked.
	function onKeydown(e: KeyboardEvent) {
		if (!detailOpen || setupOpen || e.defaultPrevented) return;
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;

		let path: string | null;
		switch (e.key) {
			case 'Escape':
				path = '/';
				break;
			case 'ArrowDown':
			case 'j':
				path = nextPath;
				break;
			case 'ArrowUp':
			case 'k':
				path = prevPath;
				break;
			default:
				return;
		}
		// Swallow arrows even at the ends, so they never scroll the page instead.
		e.preventDefault();
		if (path) goto(path, NAV);
	}

	$effect(() => {
		const t = setInterval(() => (now = new Date()), 30_000);
		return () => clearInterval(t);
	});

	const dateLabel = $derived(
		now.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
	);

	const timeLabel = $derived(
		now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
	);

	const rangeLabel = $derived(PR_RANGES[settings.current.prRange].label);

	function changeRange(range: PrRange) {
		settings.setPrRange(range);
	}

	// Failed-CI notifications name a branch; open its PR when the list has it.
	const prsByBranch = $derived.by(() => {
		const map = new Map<string, (typeof prStore.prs)[number]>();
		for (const pr of prStore.prs) {
			const head = prStore.refs[pr.id]?.head;
			if (head) map.set(`${pr.repo}:${head}`, pr);
		}
		return map;
	});
</script>

<svelte:head>
	<title>New Tab</title>
</svelte:head>

<svelte:window onkeydown={onKeydown} />

<SetupModal bind:open={setupOpen} onsaved={() => prStore.refresh()} />

{#snippet prGroups(groups: PrGroup[])}
	{#each groups as group (group.key)}
		{#if group.prs.length === 1}
			{@const pr = group.prs[0]}
			<PrItem {pr} ci={prStore.ciStatuses[pr.id]} branch={prStore.refs[pr.id]?.head}
				dashboardUrl={prStore.dashboardUrls[pr.id]} stamped={prStore.stamped[pr.id]}
			/>
		{:else}
			{@const collapsed = prStore.collapsedStacks.has(group.key)}
			<li class="stack" class:collapsed>
				<button
					type="button"
					class="stack-head"
					aria-expanded={!collapsed}
					aria-controls="stack-{group.key}"
					onclick={() => prStore.toggleStack(group.key)}
				>
					<span class="chevron"><ChevronRight size={14} strokeWidth={2.5} /></span>
					<Layers size={14} strokeWidth={2.25} />
					<span>Stack of {group.prs.length}</span>
					{#if group.base}
						<span class="stack-base">into <code>{group.base}</code></span>
					{/if}
					<!-- Collapsed digest: the stack's PRs in merge order, each with its CI dot. -->
					<span class="stack-summary" aria-hidden={!collapsed}>
						{#each group.prs as pr (pr.id)}
							<span class="stack-chip ci-{prStore.ciStatuses[pr.id]?.state ?? 'none'}" title={pr.title}>
								#{pr.number}
							</span>
						{/each}
					</span>
				</button>
				<div class="stack-body" id="stack-{group.key}" inert={collapsed}>
					<ol class="stack-list">
						{#each group.prs as pr, i (pr.id)}
							<PrItem {pr} ci={prStore.ciStatuses[pr.id]} branch={prStore.refs[pr.id]?.head}
								dashboardUrl={prStore.dashboardUrls[pr.id]} stamped={prStore.stamped[pr.id]}
								stack={{ index: i + 1, size: group.prs.length }}
							/>
						{/each}
					</ol>
				</div>
			</li>
		{/if}
	{/each}
{/snippet}

<main class:blurred={setupOpen} class:split={detailOpen}>
	<header class="topbar">
		<div class="when">
			<span class="time">{timeLabel}</span>
			<span class="date">{dateLabel}</span>
		</div>
		<span class="divider" aria-hidden="true"></span>
		<Shortcuts />
		<div class="end">
			{#if settings.current.weather.enabled}
				<WeatherWidget />
			{/if}
			<Notifications prForBranch={(repo, branch) => prsByBranch.get(`${repo}:${branch}`)} />
			<button class="icon-btn" title="Settings" aria-label="Settings" onclick={() => (setupOpen = true)}>
				<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
					<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" />
				</svg>
			</button>
		</div>
	</header>

	<section class="prs">
		<div class="section-head">
			<h2>
				Pull requests from
				<select
					class="range"
					aria-label="Time range"
					value={settings.current.prRange}
					onchange={(e) => changeRange(e.currentTarget.value as PrRange)}
				>
					{#each Object.entries(PR_RANGES) as [value, { label }] (value)}
						<option {value}>{label}</option>
					{/each}
				</select>
			</h2>
			<button class="refresh" onclick={() => prStore.refresh()} disabled={prStore.loading}>
				<svg
					width="15"
					height="15"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class:spinning={prStore.loading}
				>
					<path d="M23 4v6h-6M1 20v-6h6" />
					<path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
				</svg>
				Refresh
			</button>
		</div>

		<div class="stats">
			<button
				type="button"
				class="stat"
				class:active={prStore.filter === 'open'}
				aria-pressed={prStore.filter === 'open'}
				onclick={() => prStore.toggleFilter('open')}
			>
				<span class="stat-label">Open PRs</span>
				<span class="stat-value">{prStore.stats.open}</span>
			</button>
			<button
				type="button"
				class="stat"
				class:active={prStore.filter === 'drafts'}
				aria-pressed={prStore.filter === 'drafts'}
				onclick={() => prStore.toggleFilter('drafts')}
			>
				<span class="stat-label">Drafts</span>
				<span class="stat-value">{prStore.stats.drafts}</span>
			</button>
			<button
				type="button"
				class="stat"
				class:active={prStore.filter === 'merged'}
				aria-pressed={prStore.filter === 'merged'}
				onclick={() => prStore.toggleFilter('merged')}
			>
				<span class="stat-label">Merged</span>
				<span class="stat-value">{prStore.stats.merged}</span>
			</button>
			<button
				type="button"
				class="stat"
				class:active={prStore.filter === 'closed'}
				aria-pressed={prStore.filter === 'closed'}
				onclick={() => prStore.toggleFilter('closed')}
			>
				<span class="stat-label">Closed</span>
				<span class="stat-value">{prStore.stats.closed}</span>
			</button>
		</div>

		{#if prStore.repoList.length > 0}
			<div class="repo-badges">
				{#each prStore.repoList as repo (repo)}
					<button
						type="button"
						class="repo-badge"
						class:active={prStore.repoFilter === repo}
						aria-pressed={prStore.repoFilter === repo}
						onclick={() => prStore.toggleRepoFilter(repo)}
					>
						{repo}
					</button>
				{/each}
			</div>
		{/if}

		{#if prStore.reviewRequestedPrs.length > 0}
			<div class="review-section">
				<div class="review-head">
					<span class="review-dot"></span>
					<h3>Needs your review</h3>
					<span class="review-count">{prStore.reviewRequestedPrs.length}</span>
				</div>
				<ul class="pr-list review-list">
					{@render prGroups(prStore.reviewRequestedGroups)}
				</ul>
			</div>
		{/if}

		{#if prStore.error}
			<div class="notice error">{prStore.error}</div>
		{/if}

		{#if prStore.loading && prStore.prs.length === 0}
			<div class="notice">Loading pull requests…</div>
		{:else if prStore.prs.length === 0 && !prStore.error}
			<div class="notice">
				No pull requests{settings.current.prRange === 'all' ? '' : ` in ${rangeLabel}`}.
			</div>
		{:else if prStore.filteredPrs.length === 0}
			<div class="notice">No matching pull requests.</div>
		{:else}
			<ul class="pr-list">
				{@render prGroups(prStore.filteredGroups)}
			</ul>
		{/if}
	</section>

	{#if detailOpen}
		<aside
			class="detail"
			aria-label="Pull request details"
			bind:this={pane}
			out:paneOut
		>
			<div class="pane-tools">
				<nav class="tools" aria-label="Pull request navigation">
					<a
						class="tool"
						href={prevPath ?? undefined}
						aria-disabled={!prevPath}
						aria-label="Previous pull request"
						title="Previous (K or ↑)"
						data-sveltekit-noscroll
						data-sveltekit-keepfocus
					>
						<ChevronUp size={18} />
					</a>
					<a
						class="tool"
						href={nextPath ?? undefined}
						aria-disabled={!nextPath}
						aria-label="Next pull request"
						title="Next (J or ↓)"
						data-sveltekit-noscroll
						data-sveltekit-keepfocus
					>
						<ChevronDown size={18} />
					</a>
					<span class="tools-divider" aria-hidden="true"></span>
					<a class="tool" href="/" aria-label="Close pull request" title="Close (Esc)" data-sveltekit-noscroll>
						<X size={18} />
					</a>
				</nav>
			</div>
			{@render children()}
		</aside>
	{/if}
</main>

<style>
	/* Closed and split both use two tracks summing to 5fr, so the list's width
	   interpolates linearly instead of snapping. The pane rides the second
	   track's leading edge (see .detail): opening, it pushes the list over;
	   closing, the widening list pushes it back out. */
	main {
		max-width: 1600px;
		margin: 0 auto;
		padding: 1rem 2.5rem 4rem;
		display: grid;
		grid-template-columns: minmax(0, 5fr) minmax(0, 0fr);
		align-items: start;
		column-gap: 0;
		/* Lets .detail size itself to its settled column via cqw. */
		container-type: inline-size;
		/* The pane's not-yet-arrived part hangs past the edge: hide it without a
		   horizontal scrollbar. `clip` (not `hidden`) keeps the pane sticky. */
		overflow-x: clip;
		transition:
			filter 0.2s,
			grid-template-columns 170ms cubic-bezier(0.32, 0.72, 0, 1),
			column-gap 170ms cubic-bezier(0.32, 0.72, 0, 1);
	}

	/* The list gets the larger share: its rows carry title, branch and three
	   action buttons, while the detail pane is mostly a single column. */
	main.split {
		grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
		column-gap: 1.5rem;
		transition-duration: 0.2s, 200ms, 200ms;
	}

	.detail {
		position: sticky;
		top: 1rem;
		/* Above the list rows' raised controls (z-index 1) wherever the pane
		   overlaps the list instead of riding beside it (narrow, reduced motion). */
		z-index: 2;
		/* Always the settled split width (the 2fr track), pinned to the track's
		   start: the grid moves it in lockstep with the list's edge, in the same
		   layout pass, and its content never re-wraps. */
		justify-self: start;
		width: calc((100cqw - 1.5rem) * 0.4);
		max-height: calc(100dvh - 2rem);
		overflow-y: auto;
		/* No overscroll containment: once the pane hits its end, scrolling must
		   chain to the page so the sticky pane can rise fully into view. */
		/* The card chrome lives on the scroll container itself: on an inner
		   element the border and shadow would scroll away and be clipped. */
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		/* The grid supplies the motion; the card itself only resolves from a
		   soft blur. Keyboard PR switches reuse this element and never replay it. */
		transition:
			opacity 160ms cubic-bezier(0.23, 1, 0.32, 1),
			filter 160ms cubic-bezier(0.23, 1, 0.32, 1);

		@starting-style {
			opacity: 0;
			filter: blur(3px);
		}
	}

	/* Zero-height sticky row: the buttons float over the card's top-right
	   corner and stay reachable while the pane scrolls. */
	.pane-tools {
		position: sticky;
		top: 0.75rem;
		z-index: 2;
		height: 0;
		display: flex;
		justify-content: flex-end;
		padding-right: 0.75rem;
	}

	.tools {
		display: flex;
		align-items: center;
		gap: 2px;
		height: fit-content;
		padding: 3px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 11px;
		box-shadow: var(--shadow);
	}

	.tool {
		display: grid;
		place-items: center;
		width: 2rem;
		height: 2rem;
		border-radius: 8px;
		color: var(--text-muted);
		transition:
			background 0.15s,
			color 0.15s,
			transform 120ms ease-out;
	}

	.tool:hover:not([aria-disabled='true']) {
		color: var(--text);
		background: var(--surface-hover);
	}

	.tool:active:not([aria-disabled='true']) {
		transform: scale(0.94);
	}

	.tool[aria-disabled='true'] {
		opacity: 0.35;
	}

	.tools-divider {
		width: 1px;
		height: 1.1rem;
		margin: 0 2px;
		background: var(--border);
	}

	main.blurred {
		filter: blur(6px);
		pointer-events: none;
		user-select: none;
	}

	.topbar {
		grid-column: 1 / -1;
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin-bottom: 1.75rem;
		padding: 0.4rem 0.5rem 0.4rem 1rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
	}

	.when {
		display: flex;
		align-items: baseline;
		gap: 0.6rem;
		white-space: nowrap;
	}

	.time {
		font-size: 1.05rem;
		font-weight: 700;
		letter-spacing: -0.01em;
		font-variant-numeric: tabular-nums;
	}

	.date {
		font-size: 0.9rem;
		color: var(--text-muted);
	}

	.divider {
		align-self: stretch;
		width: 1px;
		margin: 0.35rem 0.25rem;
		background: var(--border);
	}

	.end {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		margin-left: auto;
	}

	.icon-btn {
		background: none;
		border: none;
		color: var(--text-muted);
		display: grid;
		place-items: center;
		width: 2.25rem;
		height: 2.25rem;
		border-radius: 10px;
	}

	.icon-btn:hover {
		color: var(--text);
		background: var(--surface-hover);
	}

	.section-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 1.25rem;
	}

	.section-head h2 {
		margin: 0;
		font-size: 1.5rem;
		letter-spacing: -0.02em;
	}

	.range {
		font: inherit;
		letter-spacing: inherit;
		color: inherit;
		background: none;
		border: none;
		border-bottom: 2px dashed var(--border-strong);
		padding: 0;
		field-sizing: content;
		cursor: pointer;
	}

	.range:hover,
	.range:focus-visible {
		border-bottom-color: var(--accent);
		outline: none;
	}

	.refresh {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: 10px;
		padding: 0.5rem 0.9rem;
		font-size: 0.9rem;
		font-weight: 500;
		color: var(--text);
		box-shadow: var(--shadow);
	}

	.refresh:hover:not(:disabled) {
		background: var(--surface-hover);
	}

	.refresh:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.spinning {
		animation: spin 0.9s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.stats {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		margin-bottom: 1.5rem;
		overflow: hidden;
	}

	.stat {
		padding: 1.25rem 1.5rem;
		border-right: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		background: none;
		border-top: none;
		border-bottom: none;
		border-left: none;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
		transition: background 0.15s;
	}

	.stat:hover {
		background: var(--surface-hover);
	}

	.stat.active {
		background: var(--surface-hover);
		box-shadow: inset 0 -2px 0 var(--text);
	}

	.stat:last-child {
		border-right: none;
	}

	.stat-label {
		color: var(--text-muted);
		font-size: 0.92rem;
	}

	.stat-value {
		font-size: 1.7rem;
		font-weight: 700;
		letter-spacing: -0.02em;
	}

	.repo-badges {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: 1.5rem;
	}

	.repo-badge {
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: 999px;
		padding: 0.35rem 0.85rem;
		font-size: 0.82rem;
		font-weight: 500;
		color: var(--text-muted);
		cursor: pointer;
		transition:
			background 0.15s,
			color 0.15s,
			border-color 0.15s;
	}

	.repo-badge:hover {
		color: var(--text);
		background: var(--surface-hover);
	}

	.repo-badge.active {
		color: var(--text);
		background: var(--surface-hover);
		border-color: var(--text);
	}

	.review-section {
		margin-bottom: 1.5rem;
	}

	.review-head {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		margin-bottom: 0.75rem;
	}

	.review-head h3 {
		margin: 0;
		font-size: 1.05rem;
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.review-dot {
		width: 8px;
		height: 8px;
		border-radius: 999px;
		background: var(--attention);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--attention) 18%, transparent);
	}

	.review-count {
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--text-muted);
		background: var(--surface-hover);
		border-radius: 999px;
		padding: 0.1rem 0.55rem;
	}

	.review-list {
		border-color: color-mix(in srgb, var(--attention) 45%, transparent);
		box-shadow:
			0 0 0 1px color-mix(in srgb, var(--attention) 15%, transparent),
			var(--shadow);
	}

	.pr-list {
		list-style: none;
		margin: 0;
		padding: 0;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		overflow: hidden;
	}

	/* A stack renders as one collapsible pack: a disclosure header, then its
	   PRs in merge order behind an accent rail. */
	.stack {
		--ease-out: cubic-bezier(0.23, 1, 0.32, 1);
		list-style: none;
		border-left: 3px solid var(--accent);
		background: color-mix(in oklch, var(--accent) 4%, transparent);
	}

	.stack:not(:last-child) {
		border-bottom: 1px solid var(--border);
	}

	.stack-head {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		width: 100%;
		min-height: 2.4rem;
		padding: 0.55rem 1.35rem 0.55rem 1rem;
		background: none;
		border: none;
		font: inherit;
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--accent);
		text-align: left;
		transition: background 0.12s ease;
	}

	.stack-head:hover {
		background: color-mix(in oklch, var(--accent) 7%, transparent);
	}

	.stack-head:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}

	.chevron {
		display: inline-flex;
		transform: rotate(90deg);
		transition:
			transform 200ms var(--ease-out),
			scale 120ms ease-out;
	}

	.collapsed .chevron {
		transform: rotate(0deg);
	}

	.stack-head:active .chevron {
		scale: 0.85;
	}

	.stack-base {
		font-weight: 400;
		color: var(--text-muted);
	}

	.stack-base code {
		font-size: 0.78rem;
	}

	.stack-summary {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 0.3rem;
		margin-left: auto;
		opacity: 0;
		visibility: hidden;
		transition:
			opacity 150ms ease,
			visibility 0s 150ms;
	}

	.collapsed .stack-summary {
		opacity: 1;
		visibility: visible;
		transition: opacity 200ms ease 60ms;
	}

	.stack-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.1rem 0.45rem;
		border-radius: 999px;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		font-size: 0.72rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--text-muted);
	}

	.stack-chip::before {
		content: '';
		width: 6px;
		height: 6px;
		border-radius: 999px;
		background: var(--border-strong);
	}

	.stack-chip.ci-success::before {
		background: #1a7f37;
	}

	.stack-chip.ci-failure::before {
		background: #cf222e;
	}

	.stack-chip.ci-pending::before {
		background: var(--attention);
	}

	/* 0fr <-> 1fr animates to the content's real height; a transition (not a
	   keyframe) so rapid toggles reverse mid-flight. */
	.stack-body {
		display: grid;
		grid-template-rows: 1fr;
		transition:
			grid-template-rows 220ms var(--ease-out),
			opacity 180ms ease;
	}

	.collapsed .stack-body {
		grid-template-rows: 0fr;
		opacity: 0;
	}

	.stack-list {
		min-height: 0;
		overflow: hidden;
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--border);
	}

	/* The 0fr track still lays out the list's 1px border; hide it so the
	   collapsed pack doesn't show a double rule. */
	.collapsed .stack-list {
		border-top-color: transparent;
	}

	@media (prefers-reduced-motion: reduce) {
		.stack-body,
		.chevron {
			transition-property: opacity;
		}
	}

	.notice {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		padding: 2rem;
		text-align: center;
		color: var(--text-muted);
		box-shadow: var(--shadow);
	}

	.notice.error {
		color: #cf222e;
		border-color: #f5c6cb;
	}

	@media (prefers-reduced-motion: reduce) {
		main {
			transition-property: filter;
		}

		/* The grid snaps, so a closing pane would vanish past the edge at once:
		   keep it in place to fade over the list instead. */
		.detail {
			justify-self: end;
			transition-property: opacity;
		}
	}

	/* Too narrow for two columns: the open PR takes the whole width. */
	@media (max-width: 1100px) {
		main.split {
			grid-template-columns: minmax(0, 1fr);
		}

		main.split .prs {
			display: none;
		}

		/* In flow with the page, but still positioned so z-index keeps a closing
		   pane above the list it fades over. The grid snaps between one and two
		   tracks here, so the pane stays put instead of riding the track edge. */
		.detail {
			position: relative;
			top: auto;
			justify-self: end;
			width: 100cqw;
			max-height: none;
			overflow: visible;
		}
	}

	@media (max-width: 900px) {
		main {
			padding: 0.75rem 1.25rem 3rem;
		}

		.topbar {
			flex-wrap: wrap;
		}

		.divider {
			display: none;
		}

		/* Time and weather share the first row; links wrap below. */
		.topbar :global(.shortcuts) {
			order: 1;
			flex-basis: 100%;
		}

		.stats {
			grid-template-columns: repeat(2, 1fr);
		}

		.stat:nth-child(2) {
			border-right: none;
		}

		.stat:nth-child(1),
		.stat:nth-child(2) {
			border-bottom: 1px solid var(--border);
		}
	}
</style>
