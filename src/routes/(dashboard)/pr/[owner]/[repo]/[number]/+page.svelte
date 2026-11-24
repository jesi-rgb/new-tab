<script lang="ts">
	import { page } from '$app/state';
	import { createQuery } from '@tanstack/svelte-query';
	import { relativeTime, type PullRequestDetail, type CiStatus } from '$lib/github';
	import { ciStatusQuery, dashboardUrlQuery, prCommentsQuery, prCommitsQuery, prDetailQuery } from '$lib/queries';
	import { ChevronRight, GitCommitHorizontal, MessageSquare } from '@lucide/svelte';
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

	// Kept across PR switches (j/k). Commits and comments are fetched on first expand
	// only; the counts in the summaries come from the detail query.
	let checksOpen = $state(false);
	let commitsOpen = $state(false);
	let commentsOpen = $state(false);
	const commitsQuery = createQuery(() => ({
		...prCommitsQuery(`${owner}/${repo}`, number, pr?.headSha ?? ''),
		enabled: pr !== null && commitsOpen
	}));
	const commentsQuery = createQuery(() => ({
		...prCommentsQuery(`${owner}/${repo}`, number, pr?.updatedAt ?? ''),
		enabled: pr !== null && commentsOpen
	}));
	const commentCount = $derived(pr ? pr.comments + pr.reviewComments : 0);

	type Day<T> = { key: string; label: string; items: T[] };

	function dayKey(d: Date): string {
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	}

	// Items arrive newest first, so groups come out newest day first.
	function groupByDay<T extends { date: string }>(items: T[]): Day<T>[] {
		const now = new Date();
		const today = dayKey(now);
		const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
		const days: Day<T>[] = [];
		for (const item of items) {
			const d = new Date(item.date);
			const valid = !Number.isNaN(d.getTime());
			const key = valid ? dayKey(d) : 'unknown';
			const last = days.at(-1);
			if (last?.key === key) {
				last.items.push(item);
				continue;
			}
			let label = 'Unknown date';
			if (key === today) label = 'Today';
			else if (key === yesterday) label = 'Yesterday';
			else if (valid)
				label = d.toLocaleDateString(undefined, {
					weekday: 'short',
					month: 'short',
					day: 'numeric',
					year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric'
				});
			days.push({ key, label, items: [item] });
		}
		return days;
	}

	const commitDays = $derived(commitsQuery.data ? groupByDay(commitsQuery.data) : []);
	const commentDays = $derived(commentsQuery.data ? groupByDay(commentsQuery.data) : []);

	function fileName(path: string): string {
		return path.slice(path.lastIndexOf('/') + 1);
	}

	function clockTime(iso: string): string {
		const d = new Date(iso);
		return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	}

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

			<div class="disclosures">
				{#if ciQuery.isLoading}
					<div class="pill pill-neutral">Loading CI status…</div>
				{:else if ci && ci.state !== 'none'}
					<details class="disclosure" bind:open={checksOpen}>
						<summary class="pill ci-{ci.state}">
							<span class="chevron" aria-hidden="true"><ChevronRight size={14} strokeWidth={2.5} /></span>
							<CiIcon status={ci.state} size={16} strokeWidth={2.25} />
							{ciSummaryLabel(ci)}
							<span class="pill-count">{ci.checks.length}</span>
						</summary>

						<ul class="rows">
							{#each ci.checks as check (check.id + check.name)}
								{@const icon = checkIcon(check.conclusion, check.status)}
								<li class="row">
									<span class="check-icon check-{icon}" aria-hidden="true">
										<CiIcon status={icon} size={15} strokeWidth={2.25} />
									</span>
									<span class="row-title">{check.name}</span>
									{#if check.conclusion}
										<span class="check-conclusion">{check.conclusion.replace('_', ' ')}</span>
									{/if}
									{#if check.url}
										<a class="row-link" href={check.url} target="_blank" rel="noopener noreferrer">
											Details
										</a>
									{/if}
								</li>
							{/each}
						</ul>
					</details>
				{/if}

				{#if pr.commits > 0}
					<details class="disclosure" bind:open={commitsOpen}>
						<summary class="pill pill-neutral">
							<span class="chevron" aria-hidden="true"><ChevronRight size={14} strokeWidth={2.5} /></span>
							<GitCommitHorizontal size={16} strokeWidth={2.25} />
							Commit history
							<span class="pill-count">{pr.commits}</span>
						</summary>

						{#if commitsQuery.isPending}
							<p class="rows-notice">Loading commits…</p>
						{:else if commitsQuery.isError}
							<p class="rows-notice error">{commitsQuery.error.message}</p>
						{:else}
							<ol class="timeline">
								{#each commitDays as day (day.key)}
									<li class="timeline-day">
										<h3 class="timeline-row timeline-date">
											{#if day.key === 'unknown'}
												{day.label}
											{:else}
												<time datetime={day.key}>{day.label}</time>
											{/if}
										</h3>
										<ol class="timeline-items">
											{#each day.items as commit (commit.sha)}
												<li class="timeline-row timeline-item" class:head={commit.sha === pr.headSha}>
													<span class="timeline-node" aria-hidden="true"></span>
													<div class="commit-body">
														<a class="commit-title" href={commit.url} target="_blank" rel="noopener noreferrer">
															{commit.title}
														</a>
														<span class="commit-meta">
															{#if commit.authorAvatar}
																<img class="avatar" src={commit.authorAvatar} alt="" width="16" height="16" />
															{/if}
															{commit.author}
															{#if commit.date}
																<span aria-hidden="true">·</span>
																<time datetime={commit.date} title={relativeTime(commit.date)}>{clockTime(commit.date)}</time>
															{/if}
														</span>
													</div>
													<code class="commit-sha">{commit.sha.slice(0, 7)}</code>
												</li>
											{/each}
										</ol>
									</li>
								{/each}
							</ol>
							{#if commitsQuery.data.length < pr.commits}
								<a class="rows-more" href="{pr.url}/commits" target="_blank" rel="noopener noreferrer">
									View all {pr.commits} commits on GitHub
								</a>
							{/if}
						{/if}
					</details>
				{/if}

				{#if commentCount > 0}
					<details class="disclosure" bind:open={commentsOpen}>
						<summary class="pill pill-neutral">
							<span class="chevron" aria-hidden="true"><ChevronRight size={14} strokeWidth={2.5} /></span>
							<MessageSquare size={16} strokeWidth={2.25} />
							Comments
							<span class="pill-count">{commentCount}</span>
						</summary>

						{#if commentsQuery.isPending}
							<p class="rows-notice">Loading comments…</p>
						{:else if commentsQuery.isError}
							<p class="rows-notice error">{commentsQuery.error.message}</p>
						{:else}
							<ol class="timeline">
								{#each commentDays as day (day.key)}
									<li class="timeline-day">
										<h3 class="timeline-row timeline-date">
											{#if day.key === 'unknown'}
												{day.label}
											{:else}
												<time datetime={day.key}>{day.label}</time>
											{/if}
										</h3>
										<ol class="timeline-items">
											{#each day.items as comment (comment.url)}
												<li class="timeline-row timeline-item">
													<span class="timeline-node" aria-hidden="true"></span>
													<div class="commit-body">
														<span class="comment-author">
															{#if comment.authorAvatar}
																<img class="avatar" src={comment.authorAvatar} alt="" width="16" height="16" />
															{/if}
															<strong>{comment.author}</strong>
															<span aria-hidden="true">·</span>
															<time datetime={comment.date} title={relativeTime(comment.date)}>{clockTime(comment.date)}</time>
														</span>
														<a class="comment-text" href={comment.url} target="_blank" rel="noopener noreferrer">
															{comment.text || 'View comment'}
														</a>
													</div>
													{#if comment.path}
														<code class="commit-sha" title={comment.path}>{fileName(comment.path)}</code>
													{/if}
												</li>
											{/each}
										</ol>
									</li>
								{/each}
							</ol>
							{#if commentsQuery.data.length < commentCount}
								<a class="rows-more" href={pr.url} target="_blank" rel="noopener noreferrer">
									View all {commentCount} comments on GitHub
								</a>
							{/if}
						{/if}
					</details>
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
		/* Extra top room clears the pane's floating prev/next/close toolbar. */
		padding: 3.75rem 2rem 2rem;
		text-align: center;
		color: var(--text-muted);
	}

	.notice.error {
		color: #cf222e;
	}

	.pr-detail {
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

	/* Checks, commit history, and comments: each a pill that expands into a list. */
	.disclosures {
		--ease-out: cubic-bezier(0.23, 1, 0.32, 1);
		display: grid;
		/* minmax(0) lets rows ellipsize instead of widening the column. */
		grid-template-columns: minmax(0, 1fr);
		gap: 0.6rem;
		margin: 1.25rem 0 0;
	}

	.pill {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.92rem;
		font-weight: 600;
		padding: 0.5rem 0.9rem;
		border-radius: 8px;
	}

	summary.pill {
		list-style: none;
		cursor: pointer;
		user-select: none;
		transition: filter 0.12s;
	}

	summary.pill::-webkit-details-marker {
		display: none;
	}

	summary.pill:hover {
		filter: brightness(0.96);
	}

	summary.pill:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.pill-neutral {
		color: var(--text-muted);
		background: var(--surface-hover);
	}

	.pill.ci-success {
		color: #1a7f37;
		background: rgba(26, 127, 55, 0.12);
	}

	.pill.ci-failure {
		color: #cf222e;
		background: rgba(207, 34, 46, 0.12);
	}

	.pill.ci-pending {
		color: var(--attention);
		background: color-mix(in srgb, var(--attention) 14%, transparent);
	}

	.pill-count {
		font-size: 0.78rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		padding: 0.05rem 0.45rem;
		border-radius: 999px;
		background: color-mix(in srgb, currentColor 14%, transparent);
	}

	.chevron {
		display: inline-flex;
		margin-left: -0.2rem;
		transition:
			transform 200ms var(--ease-out),
			scale 120ms ease-out;
	}

	.disclosure[open] .chevron {
		transform: rotate(90deg);
	}

	summary.pill:active .chevron {
		scale: 0.85;
	}

	@media (prefers-reduced-motion: reduce) {
		.chevron {
			transition: none;
		}
	}

	.rows {
		list-style: none;
		margin: 0.75rem 0 0;
		padding: 0;
		border: 1px solid var(--border);
		border-radius: 10px;
		overflow: hidden;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.65rem 0.9rem;
		font-size: 0.88rem;
		border-bottom: 1px solid var(--border);
	}

	.row:last-child {
		border-bottom: none;
	}

	.rows-notice {
		margin: 0.75rem 0 0;
		color: var(--text-muted);
		font-size: 0.88rem;
	}

	.rows-notice.error {
		color: #cf222e;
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

	.row-title {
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

	.row-link,
	.rows-more {
		flex-shrink: 0;
		font-size: 0.82rem;
		color: var(--accent);
		text-decoration: none;
	}

	.row-link:hover,
	.commit-title:hover,
	.comment-text:hover,
	.rows-more:hover {
		text-decoration: underline;
	}

	/* Commits and comments: a vertical rail through day headings, one node per item. */
	.timeline,
	.timeline-items {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.timeline {
		--rail-x: 0.45rem;
		--rail-w: 2px;
		--node: 0.7rem;
		--row-pad: 0.4rem;
		margin-top: 0.75rem;
	}

	.timeline-row {
		position: relative;
		display: flex;
		align-items: flex-start;
		gap: 0.6rem;
		padding: var(--row-pad) 0 var(--row-pad) 1.6rem;
		font-size: 0.88rem;
		line-height: 1.4;
	}

	/* Rail segment per row; `lh` keeps each node centered on its row's first line. */
	.timeline-row::before {
		content: '';
		position: absolute;
		left: calc(var(--rail-x) - var(--rail-w) / 2);
		top: 0;
		bottom: 0;
		width: var(--rail-w);
		background: var(--border);
	}

	/* The rail starts at the first day heading and ends at the oldest commit's node. */
	.timeline > li:first-child > .timeline-date::before {
		top: calc(var(--row-pad) + 0.5lh);
	}

	.timeline > li:last-child .timeline-item:last-child::before {
		bottom: auto;
		height: calc(var(--row-pad) + 0.5lh);
	}

	.timeline-date {
		margin: 0;
		padding-top: calc(var(--row-pad) + 0.35rem);
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--text-muted);
	}

	.timeline > li:first-child > .timeline-date {
		padding-top: var(--row-pad);
	}

	.timeline-date::after {
		content: '';
		position: absolute;
		left: calc(var(--rail-x) - 0.2rem);
		top: calc(var(--row-pad) + 0.5lh - 0.2rem);
		width: 0.4rem;
		height: 0.4rem;
		border-radius: 999px;
		background: var(--text-muted);
	}

	.timeline > li:not(:first-child) > .timeline-date::after {
		top: calc(var(--row-pad) + 0.35rem + 0.5lh - 0.2rem);
	}

	.timeline-node {
		position: absolute;
		left: calc(var(--rail-x) - var(--node) / 2);
		top: calc(var(--row-pad) + 0.5lh - var(--node) / 2);
		width: var(--node);
		height: var(--node);
		box-sizing: border-box;
		border-radius: 999px;
		border: 2px solid var(--text-muted);
		background: var(--surface);
	}

	.timeline-item.head .timeline-node {
		border-color: var(--accent);
		background: var(--accent);
	}

	.commit-body {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
	}

	.commit-title {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text);
		font-weight: 500;
		text-decoration: none;
	}

	.commit-meta {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		font-size: 0.78rem;
		color: var(--text-muted);
		overflow: hidden;
		white-space: nowrap;
	}

	.commit-meta .avatar,
	.comment-author .avatar {
		flex-shrink: 0;
	}

	.comment-author {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		color: var(--text-muted);
		overflow: hidden;
		white-space: nowrap;
	}

	.comment-author strong {
		color: var(--text);
		font-weight: 600;
	}

	.comment-text {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
		overflow-wrap: anywhere;
		color: var(--text);
		text-decoration: none;
	}

	.commit-sha {
		flex-shrink: 0;
		font-size: 0.78rem;
		color: var(--text-muted);
		background: var(--surface-hover);
		padding: 0.1rem 0.4rem;
		border-radius: 4px;
	}

	/* File chip on review comments; the full path is in its title. */
	.commit-sha[title] {
		max-width: 40%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rows-more {
		display: inline-block;
		margin-top: 0.5rem;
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
