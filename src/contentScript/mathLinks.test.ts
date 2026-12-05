import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { vi } from 'vitest';

import { mathFragmentNavigator, mathLinkHandler } from './mathLinks';
import { MathWidget } from './mathRenderer';

type ClickInit = Pick<MouseEventInit, 'button' | 'ctrlKey' | 'metaKey'>;

interface SetUpOptions {
    preview?: boolean;
    withHandlers?: boolean;
    /** What the fragment navigator reports, i.e. whether the fragment has a target. */
    fragmentFound?: boolean;
}

function setUp(tex: string, { preview = false, withHandlers = true, fragmentFound = true }: SetUpOptions = {}) {
    const handler = vi.fn<(url: string) => void>();
    const navigate = vi.fn((_view: EditorView, _id: string) => fragmentFound);
    const view = new EditorView({
        parent: document.createElement('div'),
        state: EditorState.create({
            doc: `$${tex}$`,
            extensions: withHandlers ? [mathLinkHandler.of(handler), mathFragmentNavigator.of(navigate)] : [],
        }),
    });
    const element = new MathWidget(tex, false, 0, preview).toDOM(view);
    const link = element.querySelector<HTMLAnchorElement>('a[href]');
    // Clicks land on KaTeX's inner spans, not on the anchor itself.
    const target = link?.querySelector('span') ?? link;
    const dispatchSelection = vi.spyOn(view, 'dispatch');

    const click = (init: ClickInit = {}, type = 'click'): MouseEvent => {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init });
        target!.dispatchEvent(event);
        return event;
    };

    return { view, element, link, handler, navigate, dispatchSelection, click };
}

describe('math links', () => {
    it.each([
        ['Ctrl', { ctrlKey: true }],
        ['Cmd', { metaKey: true }],
    ])('opens external links on %s+click without revealing the source', (_name, modifier) => {
        const { view, link, handler, dispatchSelection, click } = setUp(String.raw`\href{https://example.com}{x}`);
        expect(link).not.toBeNull();

        const event = click(modifier);

        expect(event.defaultPrevented).toBe(true);
        expect(handler).toHaveBeenCalledExactlyOnceWith('https://example.com');
        expect(dispatchSelection).not.toHaveBeenCalled();
        view.destroy();
    });

    it('opens \\url links in preview widgets', () => {
        const { view, handler, click } = setUp(String.raw`\url{mailto:user@example.com}`, { preview: true });

        click({ ctrlKey: true });

        expect(handler).toHaveBeenCalledExactlyOnceWith('mailto:user@example.com');
        view.destroy();
    });

    it('keeps plain clicks inert and lets them reach click-to-edit', () => {
        const { view, handler, dispatchSelection, click } = setUp(String.raw`\href{https://example.com}{x}`);

        const event = click();

        expect(event.defaultPrevented).toBe(true);
        expect(handler).not.toHaveBeenCalled();
        expect(dispatchSelection).toHaveBeenCalled();
        view.destroy();
    });

    it('blocks middle-click navigation without opening the link', () => {
        const { view, handler, click } = setUp(String.raw`\href{https://example.com}{x}`);

        const event = click({ button: 1, ctrlKey: true }, 'auxclick');

        expect(event.defaultPrevented).toBe(true);
        expect(handler).not.toHaveBeenCalled();
        view.destroy();
    });

    it('navigates to fragment targets on Ctrl+click without revealing the source', () => {
        const { view, handler, navigate, dispatchSelection, click } = setUp(String.raw`\href{#eq-1}{x}`);

        const event = click({ ctrlKey: true });

        expect(event.defaultPrevented).toBe(true);
        expect(navigate).toHaveBeenCalledExactlyOnceWith(view, 'eq-1');
        expect(handler).not.toHaveBeenCalled();
        expect(dispatchSelection).not.toHaveBeenCalled();
        view.destroy();
    });

    it('does not navigate to fragments on plain clicks', () => {
        const { view, navigate, dispatchSelection, click } = setUp(String.raw`\href{#eq-1}{x}`);

        click();

        expect(navigate).not.toHaveBeenCalled();
        expect(dispatchSelection).toHaveBeenCalled();
        view.destroy();
    });

    it('falls through to click-to-edit when a fragment has no target', () => {
        const { view, navigate, dispatchSelection, click } = setUp(String.raw`\href{#missing}{x}`, {
            fragmentFound: false,
        });

        const event = click({ ctrlKey: true });

        expect(event.defaultPrevented).toBe(true);
        expect(navigate).toHaveBeenCalledOnce();
        expect(dispatchSelection).toHaveBeenCalled();
        view.destroy();
    });

    it('falls through to click-to-edit when no handlers are registered', () => {
        const { view, link, dispatchSelection, click } = setUp(String.raw`\href{https://example.com}{x}`, {
            withHandlers: false,
        });
        expect(link).not.toBeNull();

        const event = click({ ctrlKey: true });

        expect(event.defaultPrevented).toBe(true);
        expect(dispatchSelection).toHaveBeenCalled();
        view.destroy();
    });
});
