import { REVALIDATE, githubHeaders } from './github';

/**
 * Inbox categories. `ci` holds failed workflow runs only: passing, cancelled and
 * skipped runs are noise and never listed.
 */
export type NotificationKind = 'review' | 'comment' | 'ci' | 'update';

export const NOTIFICATION_KINDS: Record<NotificationKind, string> = {
	review: 'Reviews',
	comment: 'Comments',
	ci: 'Failed CI',
	update: 'Updates'
};

/** A workflow run, parsed from a CheckSuite notification title. */
export type WorkflowRun = {
	workflow: string;
	branch: string;
	/** `failed`, `succeeded`, `cancelled`, `skipped`, … as GitHub words it. */
	outcome: string;
	attempt: number | null;
};

/** One unread notification thread on a pull request, issue, or workflow run. */
export type Thread = {
	id: string;
	repo: string;
	reason: string;
	type: 'PullRequest' | 'Issue' | 'CheckSuite';
	title: string;
	/** PR or issue number; null for workflow runs. */
	number: number | null;
	/** Set for CheckSuite threads whose title parses. */
	run: WorkflowRun | null;
	updatedAt: string;
	lastReadAt: string | null;
};

type ThreadResponse = {
	id: string;
	reason: string;
	updated_at: string;
	last_read_at: string | null;
	subject: { title: string; url: string | null; type: string };
	repository: { full_name: string };
}[];

// "pr-environment workflow run, Attempt #3 failed for jesus/tool-1787 branch"
const RUN_TITLE = /^(.+?) workflow run(?:, Attempt #(\d+))? (.+?) for (.+) branch$/;

export function parseWorkflowRun(title: string): WorkflowRun | null {
	const m = RUN_TITLE.exec(title);
	if (!m) return null;
	return { workflow: m[1], attempt: m[2] ? Number(m[2]) : null, outcome: m[3], branch: m[4] };
}

const SUBJECT_TYPES: Record<string, true> = { PullRequest: true, Issue: true, CheckSuite: true };

function toThread(t: ThreadResponse[number]): Thread | null {
	if (!Object.hasOwn(SUBJECT_TYPES, t.subject.type)) return null;
	const type = t.subject.type as Thread['type'];
	// https://api.github.com/repos/o/r/pulls/123 (or /issues/123)
	const number = t.subject.url ? Number(t.subject.url.slice(t.subject.url.lastIndexOf('/') + 1)) : NaN;
	return {
		id: t.id,
		repo: t.repository.full_name,
		reason: t.reason,
		type,
		title: t.subject.title,
		number: Number.isInteger(number) ? number : null,
		run: type === 'CheckSuite' ? parseWorkflowRun(t.subject.title) : null,
		updatedAt: t.updated_at,
		lastReadAt: t.last_read_at
	};
}

// Unread lists run long (CI alone posts hundreds a week) and come newest first.
// Every page refetches when a new notification shifts the page boundaries, so
// the cap bounds both the history shown and the cost of each poll.
const PAGE_SIZE = 50;
const MAX_PAGES = 4;

const NEXT_LINK = /<([^>]+)>;\s*rel="next"/;

async function loadThreads(url: string, token: string): Promise<ThreadResponse> {
	const threads: ThreadResponse = [];
	let next: string | null = `${url}?per_page=${PAGE_SIZE}`;
	for (let page = 0; next && page < MAX_PAGES; page++) {
		const res: Response = await fetch(next, { ...REVALIDATE, headers: githubHeaders(token) });
		// A repo that is gone or misspelled in settings shouldn't blank the inbox.
		if (res.status === 404) return threads;
		if (!res.ok) {
			if (res.status === 401) throw new Error('Invalid access token.');
			// Fine-grained tokens can't read notifications at all.
			if (res.status === 403)
				throw new Error('Notifications need a classic token with the notifications or repo scope.');
			throw new Error(`Could not load notifications (${res.status}).`);
		}
		threads.push(...((await res.json()) as ThreadResponse));
		next = res.headers.get('Link')?.match(NEXT_LINK)?.[1] ?? null;
	}
	return threads;
}

/**
 * Unread notification threads for `repos`, newest first; every repo the token
 * sees when `repos` is empty. Only PR, issue and workflow-run threads are kept.
 */
export async function fetchNotifications(repos: string[], token: string): Promise<Thread[]> {
	const urls =
		repos.length > 0
			? repos.map((r) => `https://api.github.com/repos/${r}/notifications`)
			: ['https://api.github.com/notifications'];
	const lists = await Promise.all(urls.map((url) => loadThreads(url, token)));
	return lists
		.flat()
		.map(toThread)
		.filter((t) => t !== null)
		.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Mark threads read; GitHub drops them from the unread list. */
export async function markThreadsRead(ids: string[], token: string): Promise<void> {
	const results = await Promise.all(
		ids.map((id) =>
			fetch(`https://api.github.com/notifications/threads/${id}`, {
				method: 'PATCH',
				headers: githubHeaders(token)
			})
		)
	);
	const failed = results.find((r) => !r.ok);
	if (failed) throw new Error(`Could not mark notifications read (${failed.status}).`);
}

/** Something that happened on a PR or issue since the user last read its thread. */
export type ThreadEvent = {
	kind: 'comment' | 'approved' | 'changes_requested';
	author: string;
	authorAvatar: string | null;
	/** Plain text; empty for approvals without a body and image-only comments. */
	text: string;
	url: string;
	date: string;
	/** File a diff comment sits on. */
	path: string | null;
};

/** Where a PR or issue stands now, plus what happened since the last read. */
export type ThreadActivity = {
	state: 'open' | 'closed' | 'merged';
	/** The user, or a team, is still asked to review; false for issues. */
	reviewPending: boolean;
	events: ThreadEvent[];
};

type ActivityResponse = {
	html_url: string;
	body_text?: string;
	user: { login: string; avatar_url: string } | null;
	created_at?: string;
	submitted_at?: string;
	state?: string;
	path?: string;
}[];

type SubjectResponse = {
	state: 'open' | 'closed';
	merged?: boolean;
	requested_reviewers?: { login: string }[];
	requested_teams?: unknown[];
};

// A never-read thread has no `last_read_at`; look back this far from its last update.
const UNREAD_LOOKBACK_MS = 24 * 60 * 60 * 1000;

/**
 * The PR or issue's current state, and comments and reviews by other people since
 * `lastReadAt`, newest first. Reviews are only fetched for pull requests.
 */
export async function fetchThreadActivity(
	thread: Pick<Thread, 'repo' | 'number' | 'type' | 'lastReadAt' | 'updatedAt'>,
	username: string,
	token: string
): Promise<ThreadActivity> {
	const since =
		thread.lastReadAt ??
		new Date(new Date(thread.updatedAt).getTime() - UNREAD_LOOKBACK_MS).toISOString();
	// The text media type returns `body_text`: plain text, safe to render as-is.
	const headers = { ...githubHeaders(token), Accept: 'application/vnd.github.text+json' };
	const base = `https://api.github.com/repos/${thread.repo}`;
	const load = async <T>(url: string): Promise<T> => {
		const res = await fetch(url, { ...REVALIDATE, headers });
		if (!res.ok) throw new Error(`Could not load activity (${res.status}).`);
		return (await res.json()) as T;
	};
	const isPull = thread.type === 'PullRequest';
	const sinceParam = `per_page=100&since=${encodeURIComponent(since)}`;
	const none: ActivityResponse = [];

	const [subject, conversation, diff, reviews] = await Promise.all([
		load<SubjectResponse>(`${base}/${isPull ? 'pulls' : 'issues'}/${thread.number}`),
		load<ActivityResponse>(`${base}/issues/${thread.number}/comments?${sinceParam}`),
		isPull ? load<ActivityResponse>(`${base}/pulls/${thread.number}/comments?${sinceParam}`) : none,
		// No `since` here; a PR rarely collects more than a page of reviews.
		isPull ? load<ActivityResponse>(`${base}/pulls/${thread.number}/reviews?per_page=100`) : none
	]);

	const me = username.toLowerCase();
	const events: ThreadEvent[] = [];
	const push = (c: ActivityResponse[number], kind: ThreadEvent['kind'], date: string) => {
		const author = c.user?.login ?? 'ghost';
		// `since` filters by last update; edits to old comments don't count as new.
		if (author.toLowerCase() === me || date <= since) return;
		events.push({
			kind,
			author,
			authorAvatar: c.user?.avatar_url ?? null,
			text: c.body_text?.trim() ?? '',
			url: c.html_url,
			date,
			path: c.path ?? null
		});
	};

	for (const c of [...conversation, ...diff]) push(c, 'comment', c.created_at ?? '');
	for (const r of reviews) {
		const date = r.submitted_at ?? '';
		if (r.state === 'APPROVED') push(r, 'approved', date);
		else if (r.state === 'CHANGES_REQUESTED') push(r, 'changes_requested', date);
		// A bare COMMENTED review only wraps diff comments, which are listed already.
		else if (r.state === 'COMMENTED' && r.body_text?.trim()) push(r, 'comment', date);
	}

	return {
		state: subject.merged ? 'merged' : subject.state,
		reviewPending:
			(subject.requested_reviewers ?? []).some((u) => u.login.toLowerCase() === me) ||
			(subject.requested_teams ?? []).length > 0,
		// ISO timestamps sort lexically.
		events: events.sort((a, b) => b.date.localeCompare(a.date))
	};
}

/** Inbox row for a pull request or issue thread. */
export type SubjectItem = {
	key: string;
	kind: Exclude<NotificationKind, 'ci'>;
	threadIds: string[];
	repo: string;
	number: number;
	isPull: boolean;
	title: string;
	reason: string;
	updatedAt: string;
	/** Undefined while loading or when the fetch failed. */
	activity: ThreadActivity | undefined;
};

/** Inbox row for the failed workflow runs of one branch. */
export type CiItem = {
	key: string;
	kind: 'ci';
	/** Every unread run thread on the branch, passing ones included, so done clears them all. */
	threadIds: string[];
	repo: string;
	branch: string;
	updatedAt: string;
	failed: WorkflowRun[];
};

export type InboxItem = SubjectItem | CiItem;

const COMMENT_REASONS: Record<string, true> = { comment: true, mention: true, team_mention: true };

/**
 * Category of a PR or issue thread. GitHub's `reason` is sticky (a thread that once
 * requested your review keeps saying so), so the subject's current state wins.
 */
function subjectKind(thread: Thread, activity: ThreadActivity | undefined): SubjectItem['kind'] {
	if (!activity) {
		if (thread.reason === 'review_requested') return 'review';
		return Object.hasOwn(COMMENT_REASONS, thread.reason) ? 'comment' : 'update';
	}
	if (activity.state !== 'open') return 'update';
	if (activity.reviewPending) return 'review';
	if (activity.events.some((e) => e.kind !== 'comment')) return 'review';
	if (activity.events.length > 0) return 'comment';
	return 'update';
}

export type Inbox = {
	items: InboxItem[];
	/** Unread run threads whose latest run on their branch didn't fail. */
	quietCiThreadIds: string[];
};

/**
 * Turn threads into inbox rows: one per PR or issue, and one per branch whose
 * latest run of some workflow failed. A workflow that failed and then passed
 * drops out; its threads count as quiet.
 */
export function buildInbox(
	threads: Thread[],
	activity: Record<string, ThreadActivity | undefined>
): Inbox {
	const items: InboxItem[] = [];
	const branches = new Map<string, Thread[]>();
	const quietCiThreadIds: string[] = [];

	for (const t of threads) {
		if (t.type === 'CheckSuite') {
			if (!t.run) {
				quietCiThreadIds.push(t.id);
				continue;
			}
			const key = `${t.repo}:${t.run.branch}`;
			const list = branches.get(key);
			if (list) list.push(t);
			else branches.set(key, [t]);
		} else if (t.number !== null) {
			const threadActivity = activity[t.id];
			items.push({
				key: t.id,
				kind: subjectKind(t, threadActivity),
				threadIds: [t.id],
				repo: t.repo,
				number: t.number,
				isPull: t.type === 'PullRequest',
				title: t.title,
				reason: t.reason,
				updatedAt: t.updatedAt,
				activity: threadActivity
			});
		}
	}

	for (const [key, runs] of branches) {
		// Threads arrive newest first, so the first run seen per workflow is its latest.
		const latest = new Map<string, WorkflowRun>();
		for (const t of runs) if (!latest.has(t.run!.workflow)) latest.set(t.run!.workflow, t.run!);
		const failed = [...latest.values()].filter((r) => r.outcome === 'failed');
		const ids = runs.map((t) => t.id);
		if (failed.length === 0) {
			quietCiThreadIds.push(...ids);
			continue;
		}
		items.push({
			key,
			kind: 'ci',
			threadIds: ids,
			repo: runs[0].repo,
			branch: runs[0].run!.branch,
			updatedAt: runs[0].updatedAt,
			failed
		});
	}

	items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	return { items, quietCiThreadIds };
}
