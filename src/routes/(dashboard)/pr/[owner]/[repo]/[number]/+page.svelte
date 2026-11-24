<script lang="ts">
	import { page } from '$app/state';
	import { createQuery } from '@tanstack/svelte-query';
	import { relativeTime, type PullRequestDetail, type CiStatus } from '$lib/github';
	import { ciStatusQuery, dashboardUrlQuery, prDetailQuery } from '$lib/queries';
	import DOMPurify from 'dompurify';
	import CiIcon from '$lib/components/CiIcon.svelte';
	import ImageLightbox from '$lib/components/ImageLightbox.svelte';

	function resolveRelativeUrl(url: string, owner: string, repo: string, ref: string): string {
		if (/^([a-z][a-z\d+.-]*:|#|\/\/)/i.test(url)) return url;
		const base = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/`;
		try {
			return new URL(url, base).toString();
		} catch {
			return url;
		}
	}

	function renderBody(html: string, owner: string, repo: string, ref: string): string {
		const clean = DOMPurify.sanitize(html);
		const container = document.createElement('div');
		container.innerHTML = clean;
		container.querySelectorAll('img').forEach((img) => {
			const src = img.getAttribute('src');
			if (src) img.setAttribute('src', resolveRelativeUrl(src, owner, repo, ref));
		});
		container.querySelectorAll('a').forEach((a) => {
			const href = a.getAttribute('href');
			if (href) a.setAttribute('href', resolveRelativeUrl(href, owner, repo, ref));
		});
		return container.innerHTML;
	}

	let lightbox = $state<{ src: string; alt: string } | null>(null);
	let opener: HTMLElement | null = null;

	// Body images open in the lightbox instead of a new tab. GitHub wraps each image in a
	// link to itself (or, for proxied images, to `data-canonical-src`); images linking
	// elsewhere, like CI badges, keep following their link. Modified clicks still open tabs.
	function openImage(e: MouseEvent) {
		if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		const target = e.target as Element;
		const link = target.closest('a');
		const img = target.closest('img') ?? link?.querySelector('img');
		if (!img) return;
		if (link && link.href !== img.src && link.href !== img.dataset.canonicalSrc) return;
		e.preventDefault();
		opener = link ?? null;
		lightbox = { src: img.currentSrc || img.src, alt: img.alt };
	}

	function closeImage() {
		lightbox = null;
		opener?.focus();
		opener = null;
	}

	// Switching PRs (j/k) while the lightbox is open drops it with the old body.
	$effect(() => {
		void page.url.pathname;
		return () => {
			lightbox = null;
			opener = null;
		};
	});

	const owner = $derived(page.params.owner ?? '');
	const repo = $derived(page.params.repo ?? '');
	const number = $derived(Number(page.params.number ?? ''));

	const detail = createQuery(() => prDetailQuery(owner, repo, number));
	const pr = $derived(detail.data ?? null);

	// Waits for the head SHA from the detail query.
	const ciQuery = createQuery(() => ({
		...ciStatusQuery(`${owner}/${repo}`, pr?.headSha ?? ''),
		enabled: pr !== null
	}));
	const ci = $derived(ciQuery.data ?? null);

	// The preview deployment comment is absent on most PRs; then the button stays hidden.
	const dashboard = createQuery(() => dashboardUrlQuery(`${owner}/${repo}`, number));
	const dashboardUrl = $derived(dashboard.data ?? null);

	function statusLabel(pr: PullRequestDetail): string {
		if (pr.merged) return 'Merged';
		if (pr.state === 'closed') return 'Closed';
		if (pr.draft) return 'Draft';
		return 'Open';
	}

	function statusColor(pr: PullRequestDetail): string {
		if (pr.merged) return 'var(--merged, #8957e5)';
		if (pr.state === 'closed') return 'var(--closed, #cf222e)';
		if (pr.draft) return 'var(--draft, #8a8a8f)';
		return 'var(--accent)';
	}

	function ciSummaryLabel(ci: CiStatus): string {
		if (ci.state === 'success') return 'All checks passed';
		if (ci.state === 'failure') {
			const count = ci.checks.filter(
				(c) => c.conclusion && ['failure', 'timed_out', 'cancelled', 'action_required'].includes(c.conclusion)
			).length;
			return `${count} check${count === 1 ? '' : 's'} failing`;
		}
		if (ci.state === 'pending') return 'Checks running';
		return 'No checks';
	}

	function checkIcon(conclusion: string | null, status: string): 'success' | 'failure' | 'pending' {
		if (status !== 'completed') return 'pending';
		if (conclusion === 'success' || conclusion === 'neutral' || conclusion === 'skipped') return 'success';
		return 'failure';
	}
</script>

<svelte:head>
	<title>{pr ? `${pr.title} · ${pr.repo}` : 'Pull request'}</title>
</svelte:head>

<div class="pane">
	{#if detail.isPending}
		<div class="notice">Loading pull request…</div>
	{:else if detail.isError}
		<div class="notice error">{detail.error.message}</div>
	{:else if pr}
		<article class="pr-detail">
			<header>
				<span class="status" style:color={statusColor(pr)} style:border-color={statusColor(pr)}>
					{statusLabel(pr)}
				</span>
				<h1>{pr.title}</h1>
				<p class="branches">
					<code>{pr.baseRef}</code>
					<span class="arrow" aria-label="from">←</span>
					<code>{pr.headRef}</code>
				</p>
				<p class="meta">
					<img class="avatar" src={pr.authorAvatar} alt="" width="20" height="20" />
					<strong>{pr.author}</strong>
					<span aria-hidden="true">·</span>
					<time datetime={pr.updatedAt}>updated {relativeTime(pr.updatedAt)}</time>
				</p>
			</header>

			{#if pr.labels.length > 0}
				<div class="labels">
					{#each pr.labels as label (label)}
						<span class="label">{label}</span>
					{/each}
				</div>
			{/if}

			<a class="github-link" href={pr.url} target="_blank" rel="noopener noreferrer">
				View on GitHub
				<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
					<path d="M6 3.5H3.5v9h9V10M9.5 3.5h3v3M12 4L7 9" stroke-linecap="round" stroke-linejoin="round" />
				</svg>
			</a>

			{#if dashboardUrl}
				<a class="dashboard-btn" href={dashboardUrl} target="_blank" rel="noopener noreferrer">
					<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
						<circle cx="8" cy="8" r="6.25" />
						<ellipse cx="8" cy="8" rx="3" ry="6.25" />
						<path d="M1.9 6h12.2M1.9 10h12.2" stroke-linecap="round" />
					</svg>
					Open deployment
				</a>
			{/if}

			<div class="ci-section">
				{#if ciQuery.isLoading}
					<div class="ci-summary ci-loading">Loading CI status…</div>
				{:else if ci && ci.state !== 'none'}
					<div class="ci-summary ci-{ci.state}">
						<CiIcon status={ci.state} size={16} strokeWidth={2.25} />
						{ciSummaryLabel(ci)}
					</div>

					<ul class="checks">
						{#each ci.checks as check (check.id + check.name)}
							{@const icon = checkIcon(check.conclusion, check.status)}
							<li class="check">
								<span class="check-icon check-{icon}" aria-hidden="true">
									<CiIcon status={icon} size={15} strokeWidth={2.25} />
								</span>
								<span class="check-name">{check.name}</span>
								{#if check.conclusion}
									<span class="check-conclusion">{check.conclusion.replace('_', ' ')}</span>
								{/if}
								{#if check.url}
									<a class="check-link" href={check.url} target="_blank" rel="noopener noreferrer">
										Details
									</a>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</div>

			<div class="stats">
				<div class="stat">
					<span class="stat-label">Commits</span>
					<span class="stat-value">{pr.commits}</span>
				</div>
				<div class="stat">
					<span class="stat-label">Files changed</span>
					<span class="stat-value">{pr.changedFiles}</span>
				</div>
				<div class="stat">
					<span class="stat-label">Additions</span>
					<span class="stat-value additions">+{pr.additions}</span>
				</div>
				<div class="stat">
					<span class="stat-label">Deletions</span>
					<span class="stat-value deletions">-{pr.deletions}</span>
				</div>
				<div class="stat">
					<span class="stat-label">Comments</span>
					<span class="stat-value">{pr.comments + pr.reviewComments}</span>
				</div>
			</div>

			{#if pr.bodyHtml}
				<!-- Delegated: the focusable targets are the links inside, and Enter on them fires click. -->
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<div class="body markdown-body" onclick={openImage}>
					{@html renderBody(pr.bodyHtml, owner, repo, pr.baseRef)}
				</div>
			{/if}
		</article>
	{/if}
</div>

{#if lightbox}
	<ImageLightbox src={lightbox.src} alt={lightbox.alt} onclose={closeImage} />
{/if}

<style>
	.notice {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		/* Extra top room clears the pane's floating prev/next/close toolbar. */
		padding: 3.75rem 2rem 2rem;
		text-align: center;
		color: var(--text-muted);
		box-shadow: var(--shadow);
	}

	.notice.error {
		color: #cf222e;
		border-color: #f5c6cb;
	}

	.pr-detail {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 2rem 2.25rem;
	}

	.status {
		display: inline-block;
		font-size: 0.8rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.03em;
		border: 1px solid;
		border-radius: 999px;
		padding: 0.2rem 0.7rem;
		margin-bottom: 0.75rem;
	}

	h1 {
		margin: 0 0 0.75rem;
		font-size: 1.75rem;
		font-weight: 700;
		letter-spacing: -0.02em;
	}

	.branches {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		margin: 0 0 0.6rem;
		overflow-x: auto;
		scrollbar-width: thin;
	}

	.branches > * {
		flex-shrink: 0;
	}

	.branches code {
		white-space: nowrap;
		background: var(--surface-hover);
		color: var(--text-muted);
		padding: 0.15rem 0.45rem;
		border-radius: 4px;
		font-size: 0.85rem;
	}

	.arrow {
		color: var(--text-subtle, var(--text-muted));
	}

	.meta {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		margin: 0;
		color: var(--text-muted);
		font-size: 0.88rem;
	}

	.meta strong {
		color: var(--text);
		font-weight: 600;
	}

	.avatar {
		border-radius: 999px;
	}

	.labels {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin: 1.25rem 0 0;
	}

	.label {
		font-size: 0.78rem;
		background: var(--surface-hover);
		color: var(--text-muted);
		padding: 0.2rem 0.55rem;
		border-radius: 6px;
	}

	.ci-section {
		margin: 1.25rem 0 0;
	}

	.ci-summary {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.92rem;
		font-weight: 600;
		padding: 0.5rem 0.9rem;
		border-radius: 8px;
	}

	.ci-summary.ci-loading {
		color: var(--text-muted);
		background: var(--surface-hover);
	}

	.ci-summary.ci-success {
		color: #1a7f37;
		background: rgba(26, 127, 55, 0.12);
	}

	.ci-summary.ci-failure {
		color: #cf222e;
		background: rgba(207, 34, 46, 0.12);
	}

	.ci-summary.ci-pending {
		color: var(--attention);
		background: color-mix(in srgb, var(--attention) 14%, transparent);
	}

	.checks {
		list-style: none;
		margin: 0.75rem 0 0;
		padding: 0;
		border: 1px solid var(--border);
		border-radius: 10px;
		overflow: hidden;
	}

	.check {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.65rem 0.9rem;
		font-size: 0.88rem;
		border-bottom: 1px solid var(--border);
	}

	.check:last-child {
		border-bottom: none;
	}

	.check-icon {
		flex-shrink: 0;
		display: flex;
	}

	.check-icon.check-success {
		color: #1a7f37;
	}

	.check-icon.check-failure {
		color: #cf222e;
	}

	.check-icon.check-pending {
		color: var(--attention);
	}

	.check-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text);
		font-weight: 500;
	}

	.check-conclusion {
		font-size: 0.78rem;
		color: var(--text-muted);
		text-transform: capitalize;
		flex-shrink: 0;
	}

	.check-link {
		flex-shrink: 0;
		font-size: 0.82rem;
		color: var(--accent);
		text-decoration: none;
	}

	.check-link:hover {
		text-decoration: underline;
	}

	.stats {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: 0.5rem;
		margin: 1.5rem 0;
		border-top: 1px solid var(--border);
		border-bottom: 1px solid var(--border);
		padding: 1.25rem 0;
	}

	.stat {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
	}

	.stat-label {
		color: var(--text-muted);
		font-size: 0.8rem;
	}

	.stat-value {
		font-size: 1.15rem;
		font-weight: 700;
	}

	.additions {
		color: #1a7f37;
	}

	.deletions {
		color: #cf222e;
	}

	.body {
		color: var(--text);
		font-size: 0.95rem;
		line-height: 1.55;
		margin: 1.5rem 0;
	}

	.markdown-body :global(p) {
		margin: 0 0 0.8em;
	}

	.markdown-body :global(p:last-child) {
		margin-bottom: 0;
	}

	.markdown-body :global(h1),
	.markdown-body :global(h2),
	.markdown-body :global(h3),
	.markdown-body :global(h4),
	.markdown-body :global(h5),
	.markdown-body :global(h6) {
		margin: 1em 0 0.5em;
		font-weight: 600;
		line-height: 1.3;
	}

	.markdown-body :global(h1) {
		font-size: 1.5em;
	}

	.markdown-body :global(h2) {
		font-size: 1.3em;
	}

	.markdown-body :global(h3) {
		font-size: 1.15em;
	}

	.markdown-body :global(a) {
		color: var(--accent);
		text-decoration: none;
	}

	.markdown-body :global(a:hover) {
		text-decoration: underline;
	}

	.markdown-body :global(ul),
	.markdown-body :global(ol) {
		margin: 0 0 0.8em;
		padding-left: 1.5em;
	}

	.markdown-body :global(li) {
		margin: 0.2em 0;
	}

	.markdown-body :global(li > input[type='checkbox']) {
		margin-right: 0.4em;
	}

	.markdown-body :global(code) {
		background: var(--surface-2, rgba(127, 127, 127, 0.15));
		border-radius: 4px;
		padding: 0.15em 0.35em;
		font-size: 0.88em;
	}

	.markdown-body :global(pre) {
		background: var(--surface-2, rgba(127, 127, 127, 0.15));
		border-radius: 8px;
		padding: 0.8em 1em;
		overflow-x: auto;
		margin: 0 0 0.8em;
	}

	.markdown-body :global(pre code) {
		background: none;
		padding: 0;
	}

	.markdown-body :global(blockquote) {
		margin: 0 0 0.8em;
		padding: 0.2em 1em;
		border-left: 3px solid var(--border, rgba(127, 127, 127, 0.4));
		color: var(--text-secondary, inherit);
	}

	.markdown-body :global(img) {
		max-width: 100%;
		border-radius: 6px;
		cursor: zoom-in;
	}

	.markdown-body :global(table) {
		border-collapse: collapse;
		margin: 0 0 0.8em;
		width: 100%;
	}

	.markdown-body :global(th),
	.markdown-body :global(td) {
		border: 1px solid var(--border, rgba(127, 127, 127, 0.3));
		padding: 0.4em 0.7em;
		text-align: left;
	}

	.markdown-body :global(hr) {
		border: none;
		border-top: 1px solid var(--border, rgba(127, 127, 127, 0.3));
		margin: 1em 0;
	}

	.github-link {
		display: flex;
		align-items: center;
		justify-content: center;
		margin-top: 0.75rem;
		gap: 0.5rem;
		width: 100%;
		padding: 0.85rem 1rem;
		border-radius: 10px;
		color: #fff;
		background: var(--accent);
		border: 1px solid var(--accent);
		text-decoration: none;
		font-weight: 600;
		font-size: 1rem;
		transition: filter 0.12s;
	}

	.github-link:hover {
		filter: brightness(1.1);
	}

	.dashboard-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.45rem;
		width: 100%;
		margin-top: 0.6rem;
		padding: 0.7rem 1rem;
		border-radius: 10px;
		font-family: inherit;
		font-size: 0.92rem;
		font-weight: 600;
		cursor: pointer;
		text-decoration: none;
		color: var(--accent);
		background: var(--surface);
		border: 1px solid color-mix(in oklch, var(--accent) 40%, transparent);
		transition:
			background 0.12s,
			color 0.12s;
	}

	.dashboard-btn:hover {
		background: color-mix(in oklch, var(--accent) 12%, transparent);
	}

	@media (max-width: 700px) {
		.pr-detail {
			padding: 1.5rem 1.25rem;
		}

		.stats {
			grid-template-columns: repeat(2, 1fr);
		}
	}
</style>
