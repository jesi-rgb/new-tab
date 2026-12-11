import { QueryClient, keepPreviousData, queryOptions } from '@tanstack/svelte-query';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { browser } from '$app/environment';
import {
	fetchCiStatus,
	fetchDashboardUrl,
	fetchPrRefs,
	fetchPullRequestComments,
	fetchPullRequestCommits,
	fetchPullRequestDetail,
	fetchPullRequests,
	fetchStamped
} from './github';
import { fetchNotifications, fetchThreadActivity, type Thread } from './notifications';
import { fetchWeather, searchLocation } from './weather';
import { settings } from './settings.svelte';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			// Refetch on tab focus (TanStack default) only once data is older than this.
			staleTime: MINUTE,
			// Must outlive the persisted cache, or restored entries are dropped right away.
			gcTime: DAY,
			retry: 1,
			// svelte-query drops updates to result keys not yet tracked when the query
			// settles (TanStack/query#12485); notify on every change instead.
			notifyOnChangeProps: 'all'
		}
	}
});

// Persisted so every new tab renders the last known data immediately, then revalidates.
export const persistOptions = {
	persister: createAsyncStoragePersister({
		storage: browser ? localStorage : undefined,
		key: 'new-tab:query-cache'
	}),
	maxAge: DAY,
	// Bump when a persisted query's data shape changes, so stale shapes are discarded.
	buster: '4'
};

// Every GitHub query lives under this prefix. The token is read at fetch time and is
// not part of any key; call `invalidateGitHub()` after it changes.
const GITHUB = 'github';

export function invalidateGitHub() {
	return queryClient.invalidateQueries({ queryKey: [GITHUB] });
}

// Live GitHub data refetches every 30s while the tab is visible; hidden tabs pause
// (`refetchIntervalInBackground` defaults off). Tokenless requests get 60 core and
// 10 search calls an hour/minute, too few to poll, so only the Refresh button works.
function pollInterval() {
	return settings.current.token ? 30 * SECOND : false;
}

export function prListQuery() {
	const { username, token, repos, prRange } = settings.current;
	return queryOptions({
		queryKey: [GITHUB, 'prs', username, [...repos], prRange],
		queryFn: () => fetchPullRequests(username, token, repos, prRange),
		enabled: settings.configured,
		// Keep the current list on screen while another range loads.
		placeholderData: keepPreviousData,
		refetchInterval: pollInterval
	});
}

export function prRefsQuery(pullUrl: string) {
	const { token } = settings.current;
	return queryOptions({
		queryKey: [GITHUB, 'refs', pullUrl],
		queryFn: () => fetchPrRefs(pullUrl, token),
		refetchInterval: pollInterval
	});
}

export function ciStatusQuery(repo: string, sha: string) {
	const { token } = settings.current;
	const [owner, name] = repo.split('/') as [string, string];
	return queryOptions({
		queryKey: [GITHUB, 'ci', repo, sha],
		queryFn: () => fetchCiStatus(owner, name, sha, token),
		refetchInterval: pollInterval
	});
}

export function dashboardUrlQuery(repo: string, number: number) {
	const { token } = settings.current;
	const [owner, name] = repo.split('/') as [string, string];
	return queryOptions({
		queryKey: [GITHUB, 'dashboard', repo, number],
		queryFn: () => fetchDashboardUrl(owner, name, number, token),
		refetchInterval: pollInterval
	});
}

// Keyed by head SHA: a push voids earlier stamps.
export function stampedQuery(repo: string, number: number, headSha: string) {
	const { token } = settings.current;
	const [owner, name] = repo.split('/') as [string, string];
	return queryOptions({
		queryKey: [GITHUB, 'stamped', repo, number, headSha],
		queryFn: () => fetchStamped(owner, name, number, headSha, token),
		refetchInterval: pollInterval
	});
}

export function prDetailQuery(owner: string, repo: string, number: number) {
	const { token } = settings.current;
	return queryOptions({
		queryKey: [GITHUB, 'detail', `${owner}/${repo}`, number],
		queryFn: () => fetchPullRequestDetail(owner, repo, number, token),
		refetchInterval: pollInterval
	});
}

// Keyed by head SHA so a push refetches the list.
export function prCommitsQuery(repo: string, number: number, headSha: string) {
	const { token } = settings.current;
	const [owner, name] = repo.split('/') as [string, string];
	return queryOptions({
		queryKey: [GITHUB, 'commits', repo, number, headSha],
		queryFn: () => fetchPullRequestCommits(owner, name, number, token)
	});
}

// Keyed by the PR's `updatedAt`, which moves when someone comments.
export function prCommentsQuery(repo: string, number: number, updatedAt: string) {
	const { token } = settings.current;
	const [owner, name] = repo.split('/') as [string, string];
	return queryOptions({
		queryKey: [GITHUB, 'comments', repo, number, updatedAt],
		queryFn: () => fetchPullRequestComments(owner, name, number, token)
	});
}

// Notifications need a token. GitHub asks for no more than one poll a minute
// (`X-Poll-Interval: 60`).
export function notificationsQuery() {
	const { token, repos } = settings.current;
	return queryOptions({
		queryKey: [GITHUB, 'notifications', [...repos]],
		queryFn: () => fetchNotifications(repos, token),
		enabled: token.length > 0,
		refetchInterval: MINUTE
	});
}

// Keyed by the thread's read and update times, which move on new activity or a read.
// Not polled: the subject's state (merged, review still requested) revalidates on
// focus once a minute old, like other queries.
export function threadActivityQuery(thread: Thread) {
	const { username, token } = settings.current;
	return queryOptions({
		queryKey: [GITHUB, 'thread-activity', thread.id, thread.lastReadAt, thread.updatedAt],
		queryFn: () => fetchThreadActivity(thread, username, token)
	});
}

export function weatherQuery() {
	const { enabled, latitude, longitude } = settings.current.weather;
	return queryOptions({
		queryKey: ['weather', latitude, longitude],
		queryFn: () => fetchWeather(latitude!, longitude!),
		enabled: enabled && latitude !== null && longitude !== null,
		staleTime: 10 * MINUTE
	});
}

export function locationSearchQuery(query: string) {
	return queryOptions({
		queryKey: ['geocode', query],
		queryFn: () => searchLocation(query),
		enabled: query.length >= 2,
		staleTime: Infinity
	});
}
