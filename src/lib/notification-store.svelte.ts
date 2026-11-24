import { createQueries, createQuery } from '@tanstack/svelte-query';
import {
	buildInbox,
	markThreadsRead,
	NOTIFICATION_KINDS,
	type NotificationKind,
	type Thread
} from './notifications';
import { notificationsQuery, queryClient, threadActivityQuery } from './queries';
import { settings } from './settings.svelte';

/**
 * Unread GitHub notifications for the configured repos, sorted into inbox
 * categories. Create during component init: the queries subscribe through the
 * component's QueryClient context.
 */
export class NotificationStore {
	private list = createQuery(notificationsQuery);

	threads = $derived(this.list.data ?? []);
	loading = $derived(this.list.isPending && this.list.isFetching);
	error = $derived(this.list.error?.message ?? '');
	/** Last failure to mark threads read. */
	markError = $state('');

	// Who commented or reviewed since the last read, per PR or issue thread id.
	private activity = createQueries(() => {
		const threads = this.threads.filter((t) => t.number !== null);
		return {
			queries: threads.map(threadActivityQuery),
			combine: (results) => Object.fromEntries(threads.map((t, i) => [t.id, results[i]?.data]))
		};
	});

	private inbox = $derived(buildInbox(this.threads, this.activity));
	quietCiThreadIds = $derived(this.inbox.quietCiThreadIds);

	counts = $derived.by(() => {
		const counts = Object.fromEntries(
			Object.keys(NOTIFICATION_KINDS).map((k) => [k, 0])
		) as Record<NotificationKind, number>;
		for (const item of this.inbox.items) counts[item.kind]++;
		return counts;
	});

	items = $derived(
		this.inbox.items.filter((i) => !settings.current.hiddenNotificationKinds.includes(i.kind))
	);

	/** Mark threads read on GitHub, dropping them from the list right away. */
	async markRead(ids: string[]) {
		if (ids.length === 0) return;
		const { queryKey } = notificationsQuery();
		// An in-flight poll would bring the threads back.
		await queryClient.cancelQueries({ queryKey });
		const drop = new Set(ids);
		queryClient.setQueryData(queryKey, (old: Thread[] | undefined) =>
			old?.filter((t) => !drop.has(t.id))
		);
		this.markError = '';
		try {
			await markThreadsRead(ids, settings.current.token);
		} catch (e) {
			this.markError = e instanceof Error ? e.message : String(e);
			await queryClient.invalidateQueries({ queryKey });
		}
	}

	markAllRead() {
		return this.markRead(this.items.flatMap((i) => i.threadIds));
	}
}
