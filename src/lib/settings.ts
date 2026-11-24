import { browser } from '$app/environment';
import { PR_RANGES, type PrRange } from './github';
import { NOTIFICATION_KINDS, type NotificationKind } from './notifications';

export type Shortcut = {
	id: string;
	label: string;
	url: string;
};

export type Settings = {
	username: string;
	token: string;
	repos: string[];
	shortcuts: Shortcut[];
	prRange: PrRange;
	/** Inbox categories filtered out of the notifications menu. */
	hiddenNotificationKinds: NotificationKind[];
	weather: {
		enabled: boolean;
		latitude: number | null;
		longitude: number | null;
		place: string;
	};
};

const STORAGE_KEY = 'new-tab:settings';

export const defaultSettings: Settings = {
	username: '',
	token: '',
	repos: [],
	shortcuts: [
		{ id: crypto.randomUUID(), label: 'GitHub', url: 'https://github.com' }
	],
	prRange: '7d',
	// Merged/closed threads and activity that is neither a review nor a comment.
	hiddenNotificationKinds: ['update'],
	weather: {
		enabled: true,
		latitude: null,
		longitude: null,
		place: ''
	}
};

export function loadSettings(): Settings {
	if (!browser) return structuredClone(defaultSettings);
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return structuredClone(defaultSettings);
		const parsed = JSON.parse(raw) as Partial<Settings>;
		return {
			...structuredClone(defaultSettings),
			...parsed,
			prRange:
				parsed.prRange && Object.hasOwn(PR_RANGES, parsed.prRange)
					? parsed.prRange
					: defaultSettings.prRange,
			hiddenNotificationKinds: Array.isArray(parsed.hiddenNotificationKinds)
				? parsed.hiddenNotificationKinds.filter((k) => Object.hasOwn(NOTIFICATION_KINDS, k))
				: [...defaultSettings.hiddenNotificationKinds],
			weather: { ...defaultSettings.weather, ...(parsed.weather ?? {}) }
		};
	} catch {
		return structuredClone(defaultSettings);
	}
}

export function saveSettings(settings: Settings): void {
	if (!browser) return;
	localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}
