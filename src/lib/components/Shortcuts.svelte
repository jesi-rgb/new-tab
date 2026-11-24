<script lang="ts">
	import { Plus, X } from '@lucide/svelte';
	import { settings } from '$lib/settings.svelte';
	import { dismissable } from '$lib/dismiss';

	let adding = $state(false);
	let label = $state('');
	let url = $state('');

	function normalizeUrl(value: string): string {
		const trimmed = value.trim();
		if (!/^https?:\/\//i.test(trimmed)) return `https://${trimmed}`;
		return trimmed;
	}

	function close() {
		adding = false;
		label = '';
		url = '';
	}

	function add(event: SubmitEvent) {
		event.preventDefault();
		if (!label.trim() || !url.trim()) return;
		settings.addShortcut(label.trim(), normalizeUrl(url));
		close();
	}

	function faviconFor(url: string): string {
		try {
			const host = new URL(url).hostname;
			return `https://www.google.com/s2/favicons?domain=${host}&sz=64`;
		} catch {
			return '';
		}
	}
</script>

<nav class="shortcuts" aria-label="Shortcuts">
	<ul>
		{#each settings.current.shortcuts as sc (sc.id)}
			<li>
				<a href={sc.url} class="shortcut" title={sc.url}>
					<img src={faviconFor(sc.url)} alt="" width="16" height="16" loading="lazy" />
					<span>{sc.label}</span>
				</a>
				<button
					class="remove"
					title="Remove"
					aria-label="Remove {sc.label}"
					onclick={() => settings.removeShortcut(sc.id)}
				>
					<X size={10} strokeWidth={3} />
				</button>
			</li>
		{/each}
		<li class="add" {@attach dismissable(() => adding, close)}>
			<button
				class="add-btn"
				title="Add shortcut"
				aria-label="Add shortcut"
				aria-expanded={adding}
				onclick={() => (adding ? close() : (adding = true))}
			>
				<Plus size={15} />
				{#if settings.current.shortcuts.length === 0}<span>Add shortcut</span>{/if}
			</button>

			{#if adding}
				<form class="popover" onsubmit={add}>
					<input
						type="text"
						placeholder="Name"
						aria-label="Name"
						bind:value={label}
						required
						{@attach (node) => node.focus()}
					/>
					<input type="text" placeholder="example.com" aria-label="URL" bind:value={url} required />
					<div class="form-actions">
						<button type="button" class="ghost" onclick={close}>Cancel</button>
						<button type="submit" class="solid">Save</button>
					</div>
				</form>
			{/if}
		</li>
	</ul>
</nav>

<style>
	.shortcuts {
		min-width: 0;
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem;
	}

	li {
		position: relative;
	}

	.shortcut {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		height: 2.25rem;
		padding: 0 0.7rem;
		border-radius: 10px;
		text-decoration: none;
		font-size: 0.9rem;
		font-weight: 500;
		white-space: nowrap;
		transition:
			background 0.15s,
			transform 120ms ease-out;
	}

	.shortcut:hover {
		background: var(--surface-hover);
	}

	.shortcut:active {
		transform: scale(0.97);
	}

	.shortcut img {
		border-radius: 4px;
		flex-shrink: 0;
	}

	.remove {
		position: absolute;
		top: -0.2rem;
		right: -0.2rem;
		display: grid;
		place-items: center;
		width: 1.05rem;
		height: 1.05rem;
		padding: 0;
		border-radius: 50%;
		border: 1px solid var(--border-strong);
		background: var(--surface);
		color: var(--text-muted);
		opacity: 0;
		transition: opacity 0.15s;
	}

	li:hover .remove,
	.remove:focus-visible {
		opacity: 1;
	}

	.remove:hover {
		color: var(--text);
	}

	.add-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		height: 2.25rem;
		min-width: 2.25rem;
		justify-content: center;
		padding: 0 0.55rem;
		background: none;
		border: 1px dashed var(--border-strong);
		border-radius: 10px;
		font-size: 0.85rem;
		color: var(--text-muted);
		transition:
			background 0.15s,
			color 0.15s,
			transform 120ms ease-out;
	}

	.add-btn:hover,
	.add-btn[aria-expanded='true'] {
		color: var(--text);
		background: var(--surface-hover);
	}

	.add-btn:active {
		transform: scale(0.97);
	}

	.popover {
		position: absolute;
		top: calc(100% + 0.5rem);
		left: 0;
		z-index: 10;
		width: 16rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 0.75rem;
		box-shadow: var(--shadow-lg);
		transform-origin: top left;
		transition:
			opacity 150ms ease-out,
			transform 150ms cubic-bezier(0.23, 1, 0.32, 1);

		@starting-style {
			opacity: 0;
			transform: translateY(-4px) scale(0.98);
		}
	}

	.popover input {
		border: 1px solid transparent;
		background: var(--surface-hover);
		border-radius: 10px;
		padding: 0.55rem 0.75rem;
		font-size: 0.9rem;
		color: var(--text);
	}

	.popover input:focus {
		outline: none;
		border-color: var(--accent);
	}

	.form-actions {
		display: flex;
		gap: 0.5rem;
		justify-content: flex-end;
	}

	.ghost,
	.solid {
		border-radius: 9px;
		padding: 0.4rem 0.85rem;
		font-size: 0.85rem;
		font-weight: 500;
		border: 1px solid var(--border-strong);
		background: var(--surface);
		color: var(--text);
	}

	.solid {
		background: var(--text);
		color: var(--bg);
		border-color: var(--text);
	}

	@media (prefers-reduced-motion: reduce) {
		.popover {
			transition-property: opacity;
		}
	}
</style>
