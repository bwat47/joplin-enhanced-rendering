import { Facet } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { isExternalMathLinkUrl } from '../mathLinkUrl';

export type MathLinkHandler = (url: string) => void;

/**
 * Receives external links opened from rendered math. Without a handler (e.g. in tests), math
 * links stay inert and Ctrl/Cmd+click falls through to click-to-edit.
 */
export const mathLinkHandler = Facet.define<MathLinkHandler, MathLinkHandler | null>({
    combine: (handlers) => handlers[0] ?? null,
});

function findLink(event: MouseEvent, container: HTMLElement): HTMLAnchorElement | null {
    const target = event.target as Element | null;
    const link = target?.closest<HTMLAnchorElement>('a[href]') ?? null;
    return link && container.contains(link) ? link : null;
}

/**
 * Handles clicks on `<a href>` links rendered by KaTeX `\href` / `\url` inside a math widget:
 * - Ctrl/Cmd+click on an external link passes its URL to the {@link mathLinkHandler} and stops
 *   the click from also revealing the source, matching how Joplin's editor opens links.
 * - Every other click (and middle-click) on a link is kept from navigating, so plain clicks still
 *   reach click-to-edit. `#fragment` links are never opened.
 *
 * The click listener uses the capture phase so it runs before `attachEditOnClick`'s listener on
 * the same container.
 */
export function attachMathLinkHandler(container: HTMLElement, view: EditorView): void {
    if (!container.querySelector('a[href]')) {
        return;
    }

    container.addEventListener(
        'click',
        (event: MouseEvent) => {
            const link = findLink(event, container);
            if (!link) {
                return;
            }

            event.preventDefault();
            const url = link.getAttribute('href') ?? '';
            const handler = view.state.facet(mathLinkHandler);
            if (event.button === 0 && (event.ctrlKey || event.metaKey) && handler && isExternalMathLinkUrl(url)) {
                event.stopImmediatePropagation();
                handler(url);
            }
        },
        { capture: true }
    );

    container.addEventListener('auxclick', (event: MouseEvent) => {
        if (findLink(event, container)) {
            event.preventDefault();
        }
    });
}
