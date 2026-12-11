import { createQueries, createQuery } from '@tanstack/svelte-query';
import {
	computeStats,
	prCategory,
	type PullRequest,
	type PrCategory
} from './github';
import { browser } from '$app/environment';
import { groupStacks } from './stacks';
import {
	ciStatusQuery,
	dashboardUrlQuery,
	invalidateGitHub,
	prListQuery,
	prRefsQuery,
	stampedQuery
} from './queries';

// Collapsed stacks, keyed by the bottom PR's id (PrGroup.key). Kept across
// new tabs so a stack you folded away stays folded.
const COLLAPSED_KEY = 'new-tab:collapsed-stacks';

function loadCollapsed(): Set<number> {
	if (!browser) return new Set();
	try {
		const ids: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]');
		return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'number') : []);
	} catch {
		return new Set();
	}
}

function isLive(pr: PullRequest): boolean {
	const cat = prCategory(pr);
	return cat === 'open' || cat === 'drafts';
}

/** Map per-PR query results (same order as `prs`) to a lookup by PR id. */
function byPrId<T>(
	prs: PullRequest[],
	results: { data: T | null | undefined }[]
): Record<number, T | undefined> {
	const out: Record<number, T | undefined> = {};
	prs.forEach((pr, i) => (out[pr.id] = results[i]?.data ?? undefined));
	return out;
}

/**
 * PR list plus per-PR details for the dashboard. Create during component
 * init: the queries subscribe through the component's QueryClient context.
 */
export class PrStore {
	private list = createQuery(prListQuery);

	prs = $derived(this.list.data ?? []);
	stats = $derived(computeStats(this.prs));
	private refreshing = $state(false);
	// Spin for a first load, a range change, or Refresh; background polls stay quiet.
	loading = $derived(
		this.list.isFetching && (this.list.isPending || this.list.isPlaceholderData || this.refreshing)
	);
	error = $derived(this.list.error?.message ?? '');
	filter = $state<PrCategory | null>(null);
	repoFilter = $state<string | null>(null);
	collapsedStacks = $state(loadCollapsed());

	// Branch names and stack links for every PR with an API URL.
	refs = createQueries(() => {
		const prs = this.prs.filter((pr) => pr.pullUrl);
		return {
			queries: prs.map((pr) => prRefsQuery(pr.pullUrl!)),
			combine: (results) => byPrId(prs, results)
		};
	});

	// CI for live PRs, keyed by head SHA, so it runs once refs are in.
	ciStatuses = createQueries(() => {
		const prs = this.prs.filter((pr) => isLive(pr) && this.refs[pr.id]);
		return {
			queries: prs.map((pr) => ciStatusQuery(pr.repo, this.refs[pr.id]!.sha)),
			combine: (results) => byPrId(prs, results)
		};
	});

	// Preview dashboard link posted by CI; absent on most PRs.
	dashboardUrls = createQueries(() => {
		const prs = this.prs.filter(isLive);
		return {
			queries: prs.map((pr) => dashboardUrlQuery(pr.repo, pr.number)),
			combine: (results) => byPrId(prs, results)
		};
	});

	// Reviewed-by + approved-by stamp from a teammate's review on the current head,
	// so it runs once refs are in.
	stamped = createQueries(() => {
		const prs = this.prs.filter((pr) => isLive(pr) && this.refs[pr.id]);
		return {
			queries: prs.map((pr) => stampedQuery(pr.repo, pr.number, this.refs[pr.id]!.sha)),
			combine: (results) => byPrId(prs, results)
		};
	});

	repoList = $derived.by(() => {
		const seen = new Set<string>();
		for (const pr of this.prs) seen.add(pr.repo);
		return [...seen].sort();
	});

	filteredPrs = $derived(
		this.prs.filter((pr) => {
			const cat = prCategory(pr);
			if (this.filter) return cat === this.filter && (!this.repoFilter || pr.repo === this.repoFilter);
			// By default, hide merged/closed PRs unless explicitly selected via the filter.
			return cat !== 'merged' && cat !== 'closed' && (!this.repoFilter || pr.repo === this.repoFilter);
		})
	);

	/**
	 * PRs where a review is still pending from the user ("needs my attention").
	 * Only surfaces still-open PRs, and respects the active repo filter.
	 */
	reviewRequestedPrs = $derived(
		this.prs.filter(
			(pr) =>
				pr.reviewRequested &&
				pr.state === 'open' &&
				!pr.merged &&
				(!this.repoFilter || pr.repo === this.repoFilter)
		)
	);

	filteredGroups = $derived(groupStacks(this.filteredPrs, this.refs));
	reviewRequestedGroups = $derived(groupStacks(this.reviewRequestedPrs, this.refs));

	async refresh() {
		this.refreshing = true;
		try {
			await invalidateGitHub();
		} finally {
			this.refreshing = false;
		}
	}

	toggleFilter(category: PrCategory) {
		this.filter = this.filter === category ? null : category;
	}

	toggleRepoFilter(repo: string) {
		this.repoFilter = this.repoFilter === repo ? null : repo;
	}

	toggleStack(key: number) {
		const next = new Set(this.collapsedStacks);
		if (!next.delete(key)) next.add(key);
		this.collapsedStacks = next;
		localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
	}
}
