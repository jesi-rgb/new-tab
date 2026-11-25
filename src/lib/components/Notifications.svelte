<script lang="ts">
	import {
		Bell,
		Check,
		CheckCheck,
		CircleDot,
		CircleX,
		Eye,
		GitPullRequest,
		MessageSquare
	} from '@lucide/svelte';
	import { dismissable } from '$lib/dismiss';
	import { settings } from '$lib/settings.svelte';
	import { NotificationStore } from '$lib/notification-store.svelte';
	import {
		NOTIFICATION_KINDS,
		type CiItem,
		type NotificationKind,
		type SubjectItem
	} from '$lib/notifications';
	import { prPath, relativeTime, type PullRequest } from '$lib/github';

	let {
		prForBranch
	}: {
		/** The listed PR whose head is `branch`, to open a failed run's PR in the pane. */
		prForBranch: (repo: string, branch: string) => PullRequest | undefined;
	} = $props();

	const store = new NotificationStore();
	let open = $state(false);

	const kinds = Object.keys(NOTIFICATION_KINDS) as NotificationKind[];
	const hasToken = $derived(settings.current.token.length > 0);
	const hiddenCount = $derived(
		settings.current.hiddenNotificationKinds.reduce((n, k) => n + store.counts[k], 0)
	);

	// Newest events shown per row; the rest collapse into "+N more".
	const EVENTS_SHOWN = 2;

	// What a thread is about when no comment or review since the last read explains it.
	const REASON_SUMMARY: Record<string, string> = {
		comment: 'New comments',
		mention: 'You were mentioned',
		team_mention: 'Your team was mentioned',
		author: 'New activity on your pull request',
		state_change: 'Merged, closed or reopened',
		assign: 'Assigned to you',
		subscribed: 'New activity on a thread you watch',
		manual: 'New activity on a thread you watch'
	};

	function summary(item: SubjectItem): string {
		const activity = item.activity;
		// `review_requested` is sticky; once loaded, trust whether a review is still pending.
		if (activity ? activity.state === 'open' && activity.reviewPending : item.reason === 'review_requested')
			return 'Your review was requested';
		return REASON_SUMMARY[item.reason] ?? 'New activity';
	}

	function repoName(repo: string): string {
		return repo.slice(repo.indexOf('/') + 1);
	}

	function subjectLink(item: SubjectItem): { href: string; external: boolean } {
		if (item.isPull) return { href: prPath(item), external: false };
		return { href: `https://github.com/${item.repo}/issues/${item.number}`, external: true };
	}

	function ciLink(item: CiItem, pr: PullRequest | undefined): { href: string; external: boolean } {
		if (pr) return { href: prPath(pr), external: false };
		const query = encodeURIComponent(`branch:${item.branch} is:failure`);
		return { href: `https://github.com/${item.repo}/actions?query=${query}`, external: true };
	}

	function close() {
		open = false;
	}
</script>

<div class="notifications" {@attach dismissable(() => open, close)}>
	<button
		class="bell"
		class:unread={store.items.length > 0}
		title="Notifications"
		aria-label="Notifications, {store.items.length} unread"
		aria-expanded={open}
		onclick={() => (open = !open)}
	>
		<Bell size={18} strokeWidth={1.75} />
		{#if store.items.length > 0}
			<span class="badge">{store.items.length > 99 ? '99+' : store.items.length}</span>
		{/if}
	</button>

	{#if open}
		<div class="panel" role="dialog" aria-label="Notifications">
			<header class="panel-head">
				<h2>Notifications</h2>
				{#if store.items.length > 0}
					<button class="text-btn" onclick={() => store.markAllRead()}>
						<CheckCheck size={15} />
						Mark all read
					</button>
				{/if}
			</header>

			{#if hasToken}
				<div class="filters" role="group" aria-label="Categories to show">
					{#each kinds as kind (kind)}
						{@const shown = !settings.current.hiddenNotificationKinds.includes(kind)}
						<button
							type="button"
							class="filter"
							class:shown
							aria-pressed={shown}
							onclick={() => settings.toggleNotificationKind(kind)}
						>
							{NOTIFICATION_KINDS[kind]}
							<span class="filter-count">{store.counts[kind]}</span>
						</button>
					{/each}
				</div>
			{/if}

			{#if !hasToken}
				<p class="notice">Add an access token in settings to see notifications.</p>
			{:else if store.error}
				<p class="notice error">{store.error}</p>
			{:else if store.loading}
				<p class="notice">Loading notifications…</p>
			{:else if store.items.length === 0}
				<p class="notice">
					All caught up.{#if hiddenCount > 0}
						{hiddenCount} more in hidden categories.{/if}
				</p>
			{:else}
				<ul class="list">
					{#each store.items as item (item.key)}
						<li class="item">
							{#if item.kind === 'ci'}
								{@const pr = prForBranch(item.repo, item.branch)}
								{@const link = ciLink(item, pr)}
								<a
									class="item-link"
									href={link.href}
									target={link.external ? '_blank' : undefined}
									rel={link.external ? 'noopener noreferrer' : undefined}
									onclick={close}
								>
									<span class="kind-icon kind-ci" aria-hidden="true"><CircleX size={18} /></span>
									<span class="item-body">
										<span class="meta">
											{repoName(item.repo)}{#if pr}&nbsp;#{pr.number}{/if} · {relativeTime(item.updatedAt)}
										</span>
										<span class="title">{pr?.title ?? item.branch}</span>
										<span class="runs">
											{#each item.failed as run (run.workflow)}
												<span class="run">
													{run.workflow}{#if run.attempt}<span class="attempt">#{run.attempt}</span>{/if}
												</span>
											{/each}
											<span class="run-verb">failed</span>
										</span>
									</span>
								</a>
							{:else}
								{@const link = subjectLink(item)}
								{@const events = item.activity?.events ?? []}
								<a
									class="item-link"
									href={link.href}
									target={link.external ? '_blank' : undefined}
									rel={link.external ? 'noopener noreferrer' : undefined}
									onclick={close}
								>
									<span class="kind-icon kind-{item.kind}" aria-hidden="true">
										{#if item.kind === 'review'}
											<Eye size={18} />
										{:else if item.kind === 'comment'}
											<MessageSquare size={18} />
										{:else if item.isPull}
											<GitPullRequest size={18} />
										{:else}
											<CircleDot size={18} />
										{/if}
									</span>
									<span class="item-body">
										<span class="meta">
											{repoName(item.repo)}&nbsp;#{item.number} · {relativeTime(item.updatedAt)}
											{#if item.activity && item.activity.state !== 'open'}
												<span class="state state-{item.activity.state}">{item.activity.state}</span>
											{/if}
										</span>
										<span class="title">{item.title}</span>
										{#if events.length === 0}
											<span class="summary">{summary(item)}</span>
										{:else}
											{#each events.slice(0, EVENTS_SHOWN) as event (event.url)}
												<span class="event">
													<span class="event-head">
														{#if event.authorAvatar}
															<img class="avatar" src={event.authorAvatar} alt="" width="18" height="18" />
														{/if}
														<strong>{event.author}</strong>
														{#if event.kind === 'approved'}
															<span class="verb approved">approved</span>
														{:else if event.kind === 'changes_requested'}
															<span class="verb changes">requested changes</span>
														{:else if event.path}
															<span class="verb">on <code>{event.path.slice(event.path.lastIndexOf('/') + 1)}</code></span>
														{/if}
													</span>
													{#if event.text}
														<span class="quote">{event.text}</span>
													{/if}
												</span>
											{/each}
											{#if events.length > EVENTS_SHOWN}
												<span class="more">+{events.length - EVENTS_SHOWN} more</span>
											{/if}
										{/if}
									</span>
								</a>
							{/if}
							<button
								type="button"
								class="done"
								title="Mark read"
								aria-label="Mark read"
								onclick={() => store.markRead(item.threadIds)}
							>
								<Check size={18} />
							</button>
						</li>
					{/each}
				</ul>
			{/if}

			{#if store.markError}
				<p class="mark-error">{store.markError}</p>
			{/if}

			{#if hasToken && store.quietCiThreadIds.length > 0}
				<footer class="panel-foot">
					<span>
						{store.quietCiThreadIds.length} passing or cancelled CI run{store.quietCiThreadIds.length === 1
							? ''
							: 's'} unread on GitHub
					</span>
					<button class="text-btn" onclick={() => store.markRead(store.quietCiThreadIds)}>
						Mark read
					</button>
				</footer>
			{/if}
		</div>
	{/if}
</div>

<style>
	.notifications {
		position: relative;
	}

	.bell {
		position: relative;
		display: grid;
		place-items: center;
		width: 2.25rem;
		height: 2.25rem;
		background: none;
		border: none;
		border-radius: 10px;
		color: var(--text-muted);
		transition:
			background 0.15s,
			color 0.15s,
			transform 120ms ease-out;
	}

	.bell:hover,
	.bell[aria-expanded='true'] {
		color: var(--text);
		background: var(--surface-hover);
	}

	.bell.unread {
		color: var(--text);
	}

	.bell:active {
		transform: scale(0.94);
	}

	.badge {
		position: absolute;
		top: 2px;
		right: 0;
		min-width: 1rem;
		height: 1rem;
		padding: 0 0.25rem;
		border-radius: 999px;
		background: var(--attention);
		color: #fff;
		font-size: 0.62rem;
		font-weight: 700;
		line-height: 1rem;
		font-variant-numeric: tabular-nums;
		box-shadow: 0 0 0 2px var(--surface);
	}

	/* The panel is read, not glanced at: its secondary text (meta, quotes,
	   counts, footer) runs one step darker than the app-wide grays. */
	.panel {
		--text-muted: #636369;
		--text-subtle: #8a8a8f;
		position: absolute;
		top: calc(100% + 0.5rem);
		right: 0;
		z-index: 10;
		width: min(37rem, calc(100vw - 2rem));
		display: flex;
		flex-direction: column;
		max-height: min(85dvh, 56rem);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		box-shadow: var(--shadow-lg);
		overflow: hidden;
		transform-origin: top right;
		transition:
			opacity 150ms ease-out,
			transform 150ms cubic-bezier(0.23, 1, 0.32, 1);

		@starting-style {
			opacity: 0;
			transform: translateY(-4px) scale(0.98);
		}
	}

	@media (prefers-color-scheme: dark) {
		.panel {
			--text-muted: #a8a8ae;
			--text-subtle: #8a8a8f;
		}
	}

	.panel-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 1rem 1rem 0.75rem 1.25rem;
	}

	.panel-head h2 {
		margin: 0;
		font-size: 1.15rem;
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.text-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		background: none;
		border: none;
		border-radius: 8px;
		padding: 0.3rem 0.5rem;
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--text-muted);
		transition:
			background 0.15s,
			color 0.15s,
			transform 120ms ease-out;
	}

	.text-btn:hover {
		color: var(--text);
		background: var(--surface-hover);
	}

	.text-btn:active {
		transform: scale(0.97);
	}

	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		padding: 0 1.25rem 0.9rem;
		border-bottom: 1px solid var(--border);
	}

	.filter {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.3rem 0.75rem;
		background: none;
		border: 1px dashed var(--border-strong);
		border-radius: 999px;
		font-size: 0.85rem;
		font-weight: 500;
		color: var(--text-subtle);
		transition:
			background 0.15s,
			color 0.15s,
			border-color 0.15s,
			transform 120ms ease-out;
	}

	.filter.shown {
		border-style: solid;
		color: var(--text);
		background: var(--surface-hover);
	}

	.filter:hover {
		border-color: var(--text-muted);
	}

	.filter:active {
		transform: scale(0.97);
	}

	.filter-count {
		font-variant-numeric: tabular-nums;
		color: var(--text-muted);
	}

	.notice {
		margin: 0;
		padding: 2rem 1rem;
		text-align: center;
		font-size: 0.95rem;
		color: var(--text-muted);
	}

	.notice.error,
	.mark-error {
		color: #cf222e;
	}

	.mark-error {
		margin: 0;
		padding: 0.5rem 1rem;
		font-size: 0.85rem;
		border-top: 1px solid var(--border);
	}

	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.item {
		display: flex;
		align-items: flex-start;
		border-bottom: 1px solid var(--border);
		transition: background 0.12s;
	}

	.item:last-child {
		border-bottom: none;
	}

	.item:hover {
		background: var(--surface-hover);
	}

	.item-link {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: flex-start;
		gap: 0.9rem;
		padding: 1rem 0 1rem 1.25rem;
		color: inherit;
		text-decoration: none;
	}

	.kind-icon {
		flex-shrink: 0;
		display: grid;
		place-items: center;
		width: 2.1rem;
		height: 2.1rem;
		border-radius: 10px;
		color: var(--text-muted);
		background: var(--surface-hover);
	}

	.item:hover .kind-icon {
		background: var(--surface);
	}

	.kind-review {
		color: var(--attention);
	}

	.kind-comment {
		color: var(--rain);
	}

	.kind-ci {
		color: #cf222e;
	}

	.item-body {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}

	.meta {
		font-size: 0.82rem;
		color: var(--text-muted);
		font-variant-numeric: tabular-nums;
	}

	.state {
		margin-left: 0.25rem;
		padding: 0 0.4rem;
		border-radius: 999px;
		font-size: 0.74rem;
		font-weight: 600;
		background: var(--surface-hover);
	}

	.state-merged {
		color: var(--merged, #8957e5);
	}

	.state-closed {
		color: #cf222e;
	}

	.title {
		font-size: 1.02rem;
		font-weight: 600;
		letter-spacing: -0.01em;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.item-link:hover .title {
		text-decoration: underline;
	}

	.summary,
	.more {
		font-size: 0.9rem;
		color: var(--text-muted);
	}

	.event {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		margin-top: 0.3rem;
		font-size: 0.9rem;
		line-height: 1.45;
	}

	.event-head {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		min-width: 0;
	}

	.avatar {
		border-radius: 999px;
		flex-shrink: 0;
	}

	.verb {
		color: var(--text-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.verb code {
		font-size: 0.8rem;
	}

	.verb.approved {
		color: var(--accent);
		font-weight: 600;
	}

	.verb.changes {
		color: #cf222e;
		font-weight: 600;
	}

	.quote {
		color: var(--text-muted);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
	}

	.runs {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem;
		margin-top: 0.25rem;
		font-size: 0.85rem;
	}

	.run {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		padding: 0.1rem 0.5rem;
		border-radius: 999px;
		border: 1px solid color-mix(in srgb, #cf222e 35%, transparent);
		color: #cf222e;
		font-family: var(--font-mono);
		font-size: 0.78rem;
	}

	.attempt {
		color: var(--text-muted);
	}

	.run-verb {
		color: var(--text-muted);
	}

	.done {
		flex-shrink: 0;
		display: grid;
		place-items: center;
		width: 2.25rem;
		height: 2.25rem;
		margin: 0.85rem 0.75rem 0 0.25rem;
		background: none;
		border: none;
		border-radius: 8px;
		color: var(--text-subtle);
		opacity: 0;
		transition:
			opacity 0.12s,
			background 0.15s,
			color 0.15s,
			transform 120ms ease-out;
	}

	.item:hover .done,
	.done:focus-visible {
		opacity: 1;
	}

	@media (hover: none) {
		.done {
			opacity: 1;
		}
	}

	.done:hover {
		color: var(--accent);
		background: var(--surface);
	}

	.done:active {
		transform: scale(0.92);
	}

	.panel-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.6rem 0.75rem 0.6rem 1.25rem;
		border-top: 1px solid var(--border);
		font-size: 0.85rem;
		color: var(--text-muted);
	}

	@media (prefers-reduced-motion: reduce) {
		.panel {
			transition-property: opacity;
		}
	}
</style>
