import type { EditorView } from '@codemirror/view';
import { expect, vi } from 'vitest';

import { getMermaidMaxWidth } from '../mermaidWidth';

/**
 * Sets `container`'s width and waits for the debounced Mermaid width bucket to change, then for
 * the view to redraw. The new width must fall in a different bucket than the current one.
 */
export async function resizeAndWaitForMermaidWidth(
    view: EditorView,
    container: HTMLElement,
    width: string
): Promise<void> {
    const previousBucket = getMermaidMaxWidth(view.state);
    container.style.width = width;
    await vi.waitFor(() => expect(getMermaidMaxWidth(view.state)).not.toBe(previousBucket), { interval: 10 });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined))));
}
