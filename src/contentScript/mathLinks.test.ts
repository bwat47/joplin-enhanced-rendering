import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { vi } from 'vitest';

import { mathLinkHandler } from './mathLinks';
import { MathWidget } from './mathRenderer';

type ClickInit = Pick<MouseEventInit, 'button' | 'ctrlKey' | 'metaKey'>;

function setUp(tex: string, preview = false, withHandler = true) {
    const handler = vi.fn<(url: string) => void>();
    const view = new EditorView({
        parent: document.createElement('div'),
        state: EditorState.create({
            doc: `$${tex}$`,
            extensions: withHandler ? [mathLinkHandler.of(handler)] : [],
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

    return { view, element, link, handler, dispatchSelection, click };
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
        const { view, handler, click } = setUp(String.raw`\url{mailto:user@example.com}`, true);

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

    it('never opens fragment links', () => {
        const { view, link, handler, dispatchSelection, click } = setUp(String.raw`\href{#eq-1}{x}`);
        expect(link).not.toBeNull();

        const event = click({ ctrlKey: true });

        expect(event.defaultPrevented).toBe(true);
        expect(handler).not.toHaveBeenCalled();
        expect(dispatchSelection).toHaveBeenCalled();
        view.destroy();
    });

    it('falls through to click-to-edit when no handler is registered', () => {
        const { view, link, dispatchSelection, click } = setUp(String.raw`\href{https://example.com}{x}`, false, false);
        expect(link).not.toBeNull();

        const event = click({ ctrlKey: true });

        expect(event.defaultPrevented).toBe(true);
        expect(dispatchSelection).toHaveBeenCalled();
        view.destroy();
    });
});
