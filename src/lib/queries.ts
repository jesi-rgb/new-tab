import { QueryClient, keepPreviousData, queryOptions } from '@tanstack/svelte-query';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { browser } from '$app/environment';
import {
	fetchCiStatus,
	fetchDashboardUrl,
	fetchPrRefs,
	fetchPullRequestCommits,
	fetchPullRequestDetail,
	fetchPullRequests,
	fetchStamped
} from './github';
import { fetchWeather, searchLocation } from './weather';
import { settings } from './settings.svelte';

const MINUTE = 60_000;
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

export function prListQuery() {
	const { username, token, repos, prRange } = settings.current;
	return queryOptions({
		queryKey: [GITHUB, 'prs', username, [...repos], prRange],
		queryFn: () => fetchPullRequests(username, token, repos, prRange),
		enabled: settings.configured,
		// Keep the current list on screen while another range loads.
		placeholderData: keepPreviousData
	});
}

export function prRefsQuery(pullUrl: string) {
	const { token } = settings.current;
	return queryOptions({
		queryKey: [GITHUB, 'refs', pullUrl],
		queryFn: () => fetchPrRefs(pullUrl, token)
	});
}

export function ciStatusQuery(repo: string, sha: string) {
	const { token } = settings.current;
	const [owner, name] = repo.split('/') as [string, string];
	return queryOptions({
		queryKey: [GITHUB, 'ci', repo, sha],
		queryFn: () => fetchCiStatus(owner, name, sha, token)
	});
}

export function dashboardUrlQuery(repo: string, number: number) {
	const { token } = settings.current;
	const [owner, name] = repo.split('/') as [string, string];
	return queryOptions({
		queryKey: [GITHUB, 'dashboard', repo, number],
		queryFn: () => fetchDashboardUrl(owner, name, number, token)
	});
}

export function stampedQuery(repo: string, number: number) {
	const { token } = settings.current;
	const [owner, name] = repo.split('/') as [string, string];
	return queryOptions({
		queryKey: [GITHUB, 'stamped', repo, number],
		queryFn: () => fetchStamped(owner, name, number, token)
	});
}

export function prDetailQuery(owner: string, repo: string, number: number) {
	const { token } = settings.current;
	return queryOptions({
		queryKey: [GITHUB, 'detail', `${owner}/${repo}`, number],
		queryFn: () => fetchPullRequestDetail(owner, repo, number, token)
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
