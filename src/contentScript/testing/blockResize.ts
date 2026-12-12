import type { EditorView } from '@codemirror/view';
import { expect, vi } from 'vitest';

import { getBlockMaxWidth } from '../blocks/blockWidth';

/**
 * Sets `container`'s width and waits for the debounced block width bucket to change, then for
 * the view to redraw. The new width must fall in a different bucket than the current one.
 */
export async function resizeAndWaitForBlockWidth(
    view: EditorView,
    container: HTMLElement,
    width: string
): Promise<void> {
    const previousBucket = getBlockMaxWidth(view.state);
    container.style.width = width;
    await vi.waitFor(() => expect(getBlockMaxWidth(view.state)).not.toBe(previousBucket), { interval: 10 });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined))));
}
