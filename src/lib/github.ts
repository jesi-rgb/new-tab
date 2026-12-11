export type PullRequest = {
	id: number;
	number: number;
	title: string;
	url: string;
	repo: string;
	state: 'open' | 'closed';
	draft: boolean;
	merged: boolean;
	updatedAt: string;
	labels: string[];
	pullUrl: string | null;
	reviewRequested: boolean;
};

/** In-app route of a PR's detail pane. */
export function prPath(pr: Pick<PullRequest, 'repo' | 'number'>): string {
	return `/pr/${pr.repo}/${pr.number}`;
}

export type CheckConclusion =
	| 'success'
	| 'failure'
	| 'neutral'
	| 'cancelled'
	| 'timed_out'
	| 'action_required'
	| 'skipped'
	| 'stale'
	| null;

export type CheckRun = {
	id: number;
	name: string;
	status: 'queued' | 'in_progress' | 'completed';
	conclusion: CheckConclusion;
	url: string | null;
};

export type CiState = 'success' | 'failure' | 'pending' | 'none';

export type CiStatus = {
	state: CiState;
	checks: CheckRun[];
};

export type PullRequestStats = {
	open: number;
	drafts: number;
	merged: number;
	closed: number;
};

type SearchItem = {
	id: number;
	number: number;
	title: string;
	html_url: string;
	repository_url: string;
	state: 'open' | 'closed';
	draft?: boolean;
	updated_at: string;
	pull_request?: { url: string; merged_at: string | null };
	labels: { name: string }[];
};

type SearchResponse = {
	items: SearchItem[];
};

// GitHub sends `Cache-Control: private, max-age=60`, so plain fetches come from the
// browser cache for up to a minute, hiding updates from polls and Refresh. `no-cache`
// revalidates by ETag instead; an unchanged resource costs a 304, which doesn't count
// against the token's rate limit.
export const REVALIDATE: RequestInit = { cache: 'no-cache' };

function repoFromUrl(repositoryUrl: string): string {
	// https://api.github.com/repos/owner/name -> owner/name
	return repositoryUrl.replace('https://api.github.com/repos/', '');
}

export type PrRange = '1d' | '7d' | '30d' | 'all';

/** Window options for the PR list; `days: null` means no date filter. */
export const PR_RANGES: Record<PrRange, { label: string; days: number | null }> = {
	'1d': { label: 'the last day', days: 1 },
	'7d': { label: 'the last 7 days', days: 7 },
	'30d': { label: 'the last 30 days', days: 30 },
	all: { label: 'all time', days: null }
};

function updatedSinceQuery(range: PrRange): string {
	const { days } = PR_RANGES[range];
	if (days === null) return '';
	const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
	// Search accepts ISO 8601 timestamps; drop milliseconds.
	return ` updated:>=${since.toISOString().slice(0, 19)}Z`;
}

function repoScopeQuery(repos: string[]): string {
	if (repos.length === 0) return '';
	return ' ' + repos.map((r) => `repo:${r}`).join(' ');
}

async function searchIssues(query: string, token: string): Promise<SearchItem[]> {
	const url = `https://api.github.com/search/issues?q=${encodeURIComponent(
		query
	)}&sort=updated&order=desc&per_page=50`;

	const headers: Record<string, string> = {
		Accept: 'application/vnd.github+json',
		'X-GitHub-Api-Version': '2022-11-28'
	};
	if (token) headers.Authorization = `Bearer ${token}`;

	const res = await fetch(url, { ...REVALIDATE, headers });

	if (!res.ok) {
		let message = `GitHub API error (${res.status})`;
		if (res.status === 401) message = 'Invalid access token.';
		else if (res.status === 403) message = 'Rate limit reached. Add a token to raise the limit.';
		else if (res.status === 422) message = 'Invalid search query. Check the username and repos.';
		throw new Error(message);
	}

	const data = (await res.json()) as SearchResponse;
	return data.items;
}

/**
 * Fetch pull requests involving the user (author, assignee, mentions, review requests)
 * updated within `range`. Optionally scope to specific repos.
 *
 * A second search identifies PRs where a review is still pending from the user
 * (`review-requested:`), which is used to flag `reviewRequested` on each result.
 */
export async function fetchPullRequests(
	username: string,
	token: string,
	repos: string[],
	range: PrRange
): Promise<PullRequest[]> {
	const filters = updatedSinceQuery(range) + repoScopeQuery(repos);

	const involvesQuery = `is:pr involves:${username}${filters}`;
	const reviewQuery = `is:pr review-requested:${username}${filters}`;

	const [involvesItems, reviewItems] = await Promise.all([
		searchIssues(involvesQuery, token),
		searchIssues(reviewQuery, token)
	]);

	const reviewRequestedIds = new Set(reviewItems.map((item) => item.id));

	// Merge both result sets (review-requested PRs may fall outside the
	// involves list in edge cases), deduping by id.
	const byId = new Map<number, SearchItem>();
	for (const item of [...involvesItems, ...reviewItems]) {
		byId.set(item.id, item);
	}

	return [...byId.values()].map((item) => ({
		id: item.id,
		number: item.number,
		title: item.title,
		url: item.html_url,
		repo: repoFromUrl(item.repository_url),
		state: item.state,
		draft: item.draft ?? false,
		merged: Boolean(item.pull_request?.merged_at),
		updatedAt: item.updated_at,
		labels: item.labels.map((l) => l.name),
		pullUrl: item.pull_request?.url ?? null,
		reviewRequested: reviewRequestedIds.has(item.id)
	}));
}

export type PrCategory = 'open' | 'drafts' | 'merged' | 'closed';

export function prCategory(pr: PullRequest): PrCategory {
	if (pr.merged) return 'merged';
	if (pr.state === 'closed') return 'closed';
	if (pr.draft) return 'drafts';
	return 'open';
}

export function computeStats(prs: PullRequest[]): PullRequestStats {
	const stats: PullRequestStats = { open: 0, drafts: 0, merged: 0, closed: 0 };
	for (const pr of prs) {
		stats[prCategory(pr)]++;
	}
	return stats;
}

export type PullRequestDetail = PullRequest & {
	/** GitHub-rendered HTML; private attachment images carry signed URLs that expire after ~5 minutes. */
	bodyHtml: string | null;
	author: string;
	authorAvatar: string;
	baseRef: string;
	headRef: string;
	headSha: string;
	comments: number;
	reviewComments: number;
	commits: number;
	additions: number;
	deletions: number;
	changedFiles: number;
};

type PullDetailResponse = {
	id: number;
	number: number;
	title: string;
	html_url: string;
	state: 'open' | 'closed';
	draft: boolean;
	merged: boolean;
	body_html?: string;
	user: { login: string; avatar_url: string };
	base: { ref: string };
	head: { ref: string; sha: string };
	updated_at: string;
	labels: { name: string }[];
	comments: number;
	review_comments: number;
	commits: number;
	additions: number;
	deletions: number;
	changed_files: number;
};

/**
 * Fetch full detail for a single pull request.
 */
export async function fetchPullRequestDetail(
	owner: string,
	repo: string,
	number: number,
	token: string
): Promise<PullRequestDetail> {
	const url = `https://api.github.com/repos/${owner}/${repo}/pulls/${number}`;

	// The html media type returns `body_html`, where `github.com/user-attachments` images are
	// rewritten to signed `private-user-images.githubusercontent.com` URLs. The raw markdown URLs
	// need a github.com session cookie, which cross-site <img> requests never send.
	const headers: Record<string, string> = {
		Accept: 'application/vnd.github.html+json',
		'X-GitHub-Api-Version': '2022-11-28'
	};
	if (token) headers.Authorization = `Bearer ${token}`;

	const res = await fetch(url, { ...REVALIDATE, headers });

	if (!res.ok) {
		let message = `GitHub API error (${res.status})`;
		if (res.status === 401) message = 'Invalid access token.';
		else if (res.status === 403) message = 'Rate limit reached. Add a token to raise the limit.';
		else if (res.status === 404) message = 'Pull request not found.';
		throw new Error(message);
	}

	const item = (await res.json()) as PullDetailResponse;

	return {
		id: item.id,
		number: item.number,
		title: item.title,
		url: item.html_url,
		repo: `${owner}/${repo}`,
		state: item.state,
		draft: item.draft,
		merged: item.merged,
		updatedAt: item.updated_at,
		labels: item.labels.map((l) => l.name),
		pullUrl: null,
		reviewRequested: false,
		bodyHtml: item.body_html || null,
		author: item.user.login,
		authorAvatar: item.user.avatar_url,
		baseRef: item.base.ref,
		headRef: item.head.ref,
		headSha: item.head.sha,
		comments: item.comments,
		reviewComments: item.review_comments,
		commits: item.commits,
		additions: item.additions,
		deletions: item.deletions,
		changedFiles: item.changed_files
	};
}

export type PrCommit = {
	sha: string;
	/** First line of the commit message. */
	title: string;
	url: string;
	/** GitHub login, or the git author name when the email maps to no account. */
	author: string;
	authorAvatar: string | null;
	date: string;
};

type PullCommitsResponse = {
	sha: string;
	html_url: string;
	commit: {
		message: string;
		author: { name: string; date: string } | null;
		committer: { date: string } | null;
	};
	author: { login: string; avatar_url: string } | null;
}[];

/** Commits fetched per PR; GitHub lists them oldest first and caps the endpoint at 250. */
const PR_COMMITS_PAGE = 100;

/**
 * Fetch a pull request's commits, newest first. Only the first `PR_COMMITS_PAGE`
 * commits are fetched; compare against `PullRequestDetail.commits` to detect more.
 */
export async function fetchPullRequestCommits(
	owner: string,
	repo: string,
	number: number,
	token: string
): Promise<PrCommit[]> {
	const res = await fetch(
		`https://api.github.com/repos/${owner}/${repo}/pulls/${number}/commits?per_page=${PR_COMMITS_PAGE}`,
		{ ...REVALIDATE, headers: githubHeaders(token) }
	);
	if (!res.ok) throw new Error(`Could not load commits (${res.status}).`);

	const commits = (await res.json()) as PullCommitsResponse;
	return commits
		.map((c) => ({
			sha: c.sha,
			title: c.commit.message.split('\n', 1)[0],
			url: c.html_url,
			author: c.author?.login ?? c.commit.author?.name ?? 'unknown',
			authorAvatar: c.author?.avatar_url ?? null,
			// The committer date moves on rebase, so it matches the order the branch holds.
			date: c.commit.committer?.date ?? c.commit.author?.date ?? ''
		}))
		.reverse();
}

export type PrComment = {
	/** `review` comments sit on a diff line; `conversation` ones on the PR thread. */
	kind: 'conversation' | 'review';
	/** Plain text of the comment; empty for image-only comments. */
	text: string;
	url: string;
	author: string;
	authorAvatar: string | null;
	date: string;
	/** File a review comment is attached to. */
	path: string | null;
};

type CommentResponse = {
	html_url: string;
	body_text?: string;
	user: { login: string; avatar_url: string } | null;
	created_at: string;
	path?: string;
}[];

/** Comments fetched per kind; compare against the detail counts to detect more. */
const PR_COMMENTS_PAGE = 100;

/**
 * Fetch a pull request's conversation and review comments, newest first. Only the
 * first `PR_COMMENTS_PAGE` of each kind are fetched.
 */
export async function fetchPullRequestComments(
	owner: string,
	repo: string,
	number: number,
	token: string
): Promise<PrComment[]> {
	// The text media type returns `body_text`: plain text, safe to render as-is.
	const headers = { ...githubHeaders(token), Accept: 'application/vnd.github.text+json' };
	const base = `https://api.github.com/repos/${owner}/${repo}`;
	const load = async (url: string, kind: PrComment['kind']): Promise<PrComment[]> => {
		const res = await fetch(`${url}?per_page=${PR_COMMENTS_PAGE}`, { ...REVALIDATE, headers });
		if (!res.ok) throw new Error(`Could not load comments (${res.status}).`);
		const comments = (await res.json()) as CommentResponse;
		return comments.map((c) => ({
			kind,
			text: c.body_text?.trim() ?? '',
			url: c.html_url,
			author: c.user?.login ?? 'ghost',
			authorAvatar: c.user?.avatar_url ?? null,
			date: c.created_at,
			path: c.path ?? null
		}));
	};

	const [conversation, review] = await Promise.all([
		load(`${base}/issues/${number}/comments`, 'conversation'),
		load(`${base}/pulls/${number}/comments`, 'review')
	]);
	// ISO timestamps sort lexically.
	return [...conversation, ...review].sort((a, b) => b.date.localeCompare(a.date));
}

type CheckRunsResponse = {
	check_runs: {
		id: number;
		name: string;
		status: 'queued' | 'in_progress' | 'completed';
		conclusion: string | null;
		html_url: string | null;
	}[];
};

type CombinedStatusResponse = {
	state: 'success' | 'failure' | 'pending' | 'error';
	statuses: {
		context: string;
		state: 'success' | 'failure' | 'pending' | 'error';
		target_url: string | null;
	}[];
};

const FAILURE_CONCLUSIONS = new Set(['failure', 'timed_out', 'cancelled', 'action_required']);

/**
 * Fetch combined CI status (GitHub Actions check runs + legacy commit statuses)
 * for a given commit SHA.
 */
export async function fetchCiStatus(
	owner: string,
	repo: string,
	sha: string,
	token: string
): Promise<CiStatus> {
	const headers: Record<string, string> = {
		Accept: 'application/vnd.github+json',
		'X-GitHub-Api-Version': '2022-11-28'
	};
	if (token) headers.Authorization = `Bearer ${token}`;

	const [checkRunsRes, statusRes] = await Promise.allSettled([
		fetch(`https://api.github.com/repos/${owner}/${repo}/commits/${sha}/check-runs`, {
			...REVALIDATE,
			headers
		}),
		fetch(`https://api.github.com/repos/${owner}/${repo}/commits/${sha}/status`, {
			...REVALIDATE,
			headers
		})
	]);

	const checks: CheckRun[] = [];

	if (checkRunsRes.status === 'fulfilled' && checkRunsRes.value.ok) {
		const data = (await checkRunsRes.value.json()) as CheckRunsResponse;
		for (const run of data.check_runs) {
			checks.push({
				id: run.id,
				name: run.name,
				status: run.status,
				conclusion: run.conclusion as CheckConclusion,
				url: run.html_url
			});
		}
	}

	if (statusRes.status === 'fulfilled' && statusRes.value.ok) {
		const data = (await statusRes.value.json()) as CombinedStatusResponse;
		for (const s of data.statuses) {
			const status: 'completed' | 'pending' = s.state === 'pending' ? 'pending' : 'completed';
			const conclusion: CheckConclusion =
				s.state === 'success' ? 'success' : s.state === 'error' ? 'failure' : (s.state as CheckConclusion);
			checks.push({
				id: checks.length,
				name: s.context,
				status: status === 'pending' ? 'in_progress' : 'completed',
				conclusion: s.state === 'pending' ? null : conclusion,
				url: s.target_url
			});
		}
	}

	let state: CiState = 'none';
	if (checks.length > 0) {
		const hasFailure = checks.some((c) => c.conclusion && FAILURE_CONCLUSIONS.has(c.conclusion));
		const hasPending = checks.some((c) => c.status !== 'completed');
		if (hasFailure) state = 'failure';
		else if (hasPending) state = 'pending';
		else state = 'success';
	}

	return { state, checks };
}

/** Branch refs of a pull request; `headRepo` is null when the fork is gone. */
export type PrRefs = {
	sha: string;
	head: string;
	base: string;
	headRepo: string | null;
};

/**
 * Fetch the head commit SHA plus head/base branch names for a pull request
 * given its API URL (as returned by the search API's `pull_request.url` field).
 */
export async function fetchPrRefs(pullUrl: string, token: string): Promise<PrRefs | null> {
	const headers: Record<string, string> = {
		Accept: 'application/vnd.github+json',
		'X-GitHub-Api-Version': '2022-11-28'
	};
	if (token) headers.Authorization = `Bearer ${token}`;

	const res = await fetch(pullUrl, { ...REVALIDATE, headers });
	if (!res.ok) return null;

	const data = (await res.json()) as {
		head?: { sha?: string; ref?: string; repo?: { full_name?: string } | null };
		base?: { ref?: string };
	};
	if (!data.head?.sha || !data.head.ref || !data.base?.ref) return null;
	return {
		sha: data.head.sha,
		head: data.head.ref,
		base: data.base.ref,
		headRepo: data.head.repo?.full_name ?? null
	};
}

type IssueCommentResponse = {
	body: string | null;
}[];

// The deploy bot marks its comment with an HTML comment; the visible heading
// is "## 🔐 Dashboard". The legacy system used "access password"; the EKS
// environments use "eks-environment".
const DASHBOARD_MARKERS = ['<!-- access password -->', '<!-- eks-environment -->'];

// The sign-in link carries the password as a query param. Stop at characters
// that can only come from the surrounding markdown (backtick, pipe, paren).
const SIGNIN_URL = /https?:\/\/[^\s)|`]*[?&]password=[^\s)|`]+/;

/**
 * Pull the ready-to-open dashboard URL out of the bot comment, whose body
 * looks like:
 *   <!-- access password -->   (or <!-- eks-environment -->)
 *   ## 🔐 Dashboard
 *   https://…/auth/signin?password=<password>
 */
export function parseDashboardUrl(body: string): string | null {
	if (!DASHBOARD_MARKERS.some((marker) => body.includes(marker))) return null;
	return body.match(SIGNIN_URL)?.[0] ?? null;
}

export function githubHeaders(token: string): Record<string, string> {
	const headers: Record<string, string> = {
		Accept: 'application/vnd.github+json',
		'X-GitHub-Api-Version': '2022-11-28'
	};
	if (token) headers.Authorization = `Bearer ${token}`;
	return headers;
}

/**
 * Look for the bot comment carrying the preview dashboard URL.
 * Returns null when no such comment exists (most PRs).
 */
export async function fetchDashboardUrl(
	owner: string,
	repo: string,
	number: number,
	token: string
): Promise<string | null> {
	const res = await fetch(
		`https://api.github.com/repos/${owner}/${repo}/issues/${number}/comments?per_page=100`,
		{ ...REVALIDATE, headers: githubHeaders(token) }
	);
	if (!res.ok) return null;

	const comments = (await res.json()) as IssueCommentResponse;

	// Walk newest first so redeploys that post a fresh URL win.
	for (let i = comments.length - 1; i >= 0; i--) {
		const parsed = comments[i].body ? parseDashboardUrl(comments[i].body!) : null;
		if (parsed) return parsed;
	}
	return null;
}

type PullReviewResponse = {
	body: string | null;
	/** PR head when the review was submitted; null if that commit is gone. */
	commit_id: string | null;
}[];

// Teammates stamp a PR by submitting a review whose body carries both
// trailers, e.g. "Reviewed-by: Name <email>" and "Approved-by: Name <email>".
const REVIEWED_BY = /reviewed-by/i;
const APPROVED_BY = /approved-by/i;

export function isStampBody(body: string): boolean {
	return REVIEWED_BY.test(body) && APPROVED_BY.test(body);
}

/**
 * Whether a submitted review on the PR's current head carries a reviewed-by +
 * approved-by stamp. Any commit pushed after the stamp, a rebase included, moves
 * the head and voids it. Plain PR comments never count.
 */
export async function fetchStamped(
	owner: string,
	repo: string,
	number: number,
	headSha: string,
	token: string
): Promise<boolean> {
	const res = await fetch(
		`https://api.github.com/repos/${owner}/${repo}/pulls/${number}/reviews?per_page=100`,
		{ ...REVALIDATE, headers: githubHeaders(token) }
	);
	if (!res.ok) return false;

	const reviews = (await res.json()) as PullReviewResponse;
	return reviews.some((r) => r.commit_id === headSha && r.body && isStampBody(r.body));
}

export function relativeTime(iso: string): string {
	const then = new Date(iso).getTime();
	const now = Date.now();
	const diff = Math.max(0, now - then);
	const mins = Math.floor(diff / 60000);
	if (mins < 1) return 'just now';
	if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
	const hours = Math.floor(mins / 60);
	if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
	const days = Math.floor(hours / 24);
	return `${days} day${days === 1 ? '' : 's'} ago`;
}
