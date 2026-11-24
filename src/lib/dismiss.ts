import type { Attachment } from 'svelte/attachments';

/**
 * While `isOpen()`, calls `close` on Escape or on a pointerdown outside the
 * element. Attach it to the wrapper holding both the trigger and its popover,
 * so pressing the trigger toggles instead of closing and immediately reopening.
 *
 * A handled Escape is `preventDefault`ed so window-level shortcuts (closing the
 * PR pane) skip it: one press closes only the topmost thing.
 */
export function dismissable(isOpen: () => boolean, close: () => void): Attachment<HTMLElement> {
	return (node) => {
		const onPointerDown = (e: PointerEvent) => {
			if (isOpen() && !node.contains(e.target as Node)) close();
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== 'Escape' || !isOpen()) return;
			e.preventDefault();
			close();
		};
		document.addEventListener('pointerdown', onPointerDown);
		document.addEventListener('keydown', onKeyDown);
		return () => {
			document.removeEventListener('pointerdown', onPointerDown);
			document.removeEventListener('keydown', onKeyDown);
		};
	};
}
