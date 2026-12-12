import { Facet } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

import { getMathLinkFragment, isExternalMathLinkUrl } from '../../mathLinkUrl';

export type MathLinkHandler = (url: string) => void;

/** Scrolls `view` to the target of a `#id` fragment link. Returns whether a target was found. */
export type MathFragmentNavigator = (view: EditorView, id: string) => boolean;

/**
 * Receives external links opened from rendered math. Without a handler (e.g. in tests), external
 * math links stay inert and Ctrl/Cmd+click falls through to click-to-edit.
 */
export const mathLinkHandler = Facet.define<MathLinkHandler, MathLinkHandler | null>({
    combine: (handlers) => handlers[0] ?? null,
});

/**
 * Navigates to `#fragment` link targets within the note. Without a navigator, fragment links stay
 * inert and Ctrl/Cmd+click falls through to click-to-edit.
 */
export const mathFragmentNavigator = Facet.define<MathFragmentNavigator, MathFragmentNavigator | null>({
    combine: (navigators) => navigators[0] ?? null,
});

function findLink(event: MouseEvent, container: HTMLElement): HTMLAnchorElement | null {
    const target = event.target as Element | null;
    const link = target?.closest<HTMLAnchorElement>('a[href]') ?? null;
    return link && container.contains(link) ? link : null;
}

function isOpenLinkClick(event: MouseEvent): boolean {
    return event.button === 0 && (event.ctrlKey || event.metaKey);
}

/** Follows a math link with the registered handlers. Returns whether the link was followed. */
function followLink(view: EditorView, url: string): boolean {
    const fragment = getMathLinkFragment(url);
    if (fragment !== null) {
        return view.state.facet(mathFragmentNavigator)?.(view, fragment) ?? false;
    }

    const handler = view.state.facet(mathLinkHandler);
    if (!handler || !isExternalMathLinkUrl(url)) {
        return false;
    }
    handler(url);
    return true;
}

/**
 * Handles clicks on `<a href>` links rendered by KaTeX `\href` / `\url` inside a math widget:
 * - Ctrl/Cmd+click follows the link, matching how Joplin's editor opens links: external links go
 *   to the {@link mathLinkHandler}, and `#fragment` links scroll to their target in the note via
 *   the {@link mathFragmentNavigator}. A followed link doesn't also reveal the source.
 * - Every other click (and middle-click) on a link is kept from navigating, so plain clicks still
 *   reach click-to-edit, as do Ctrl/Cmd+clicks on links that can't be followed (such as a
 *   fragment with no matching heading or `\htmlId`).
 *
 * The click listener uses the capture phase so it runs before `attachWidgetInteraction`'s
 * click-to-edit listener on the same container.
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
            if (isOpenLinkClick(event) && followLink(view, link.getAttribute('href') ?? '')) {
                event.stopImmediatePropagation();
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
