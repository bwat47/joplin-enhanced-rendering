import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

import { AbcWidget, clearAbcRenderCache } from './abcRenderer';

const TUNE = "X:1\nT: Cooley's\nM: 4/4\nL: 1/8\nK: G\n|:D2|EB{c}BA B2 EB|";

function mountWidget(widget: AbcWidget): { view: EditorView; dom: HTMLElement; cleanup: () => void } {
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new EditorView({ parent, state: EditorState.create({ doc: '' }) });
    const dom = widget.toDOM(view);
    return {
        view,
        dom,
        cleanup: () => {
            view.destroy();
            parent.remove();
        },
    };
}

describe('AbcWidget', () => {
    beforeEach(() => {
        clearAbcRenderCache();
    });

    it('renders ABC notation to a themed SVG with viewBox and leaves no hidden container behind', () => {
        const widget = new AbcWidget(TUNE, 7);
        const { dom, cleanup } = mountWidget(widget);
        try {
            const svg = dom.querySelector('svg');
            expect(svg).not.toBeNull();
            expect(svg?.getAttribute('fill')).toBe('currentColor');
            expect(svg?.getAttribute('viewBox')).toMatch(/^0 0 \d+(\.\d+)? \d+(\.\d+)?$/);
            expect(svg?.querySelectorAll('path').length).toBeGreaterThan(0);
            // abcjs's drag-editing stylesheet is dead in serialized output and would apply document-wide.
            expect(svg?.querySelector('style')).toBeNull();
            expect(dom.getAttribute('aria-label')).toBe('Rendered ABC sheet music');
            expect(widget.estimatedHeight).toBeGreaterThan(16);
        } finally {
            cleanup();
        }
        expect(document.body.children).toHaveLength(0);
    });

    it('keeps notation paths themeable when block options specify a foreground color', () => {
        const source = `{ foregroundColor: '#ffffff' }\n---\n${TUNE}`;
        const { dom, cleanup } = mountWidget(new AbcWidget(source, 7));
        try {
            expect(dom.querySelector('path[fill="currentColor"]')).not.toBeNull();
            expect(dom.querySelector('[fill="#ffffff"], [stroke="#ffffff"]')).toBeNull();
        } finally {
            cleanup();
        }
    });

    it('applies per-block JSON5 options before --- and normalizes scale and responsive', () => {
        const source = `{ staffwidth: 300, scale: 0.5, responsive: 'resize', oneSvgPerLine: true }\n---\n${TUNE}\nGABc d2 cB|`;
        const { dom, cleanup } = mountWidget(new AbcWidget(source, 7));
        try {
            const svgs = dom.querySelectorAll('svg');
            expect(svgs).toHaveLength(1);
            const svg = svgs[0]!;
            const width = Number(svg.getAttribute('width'));
            const height = Number(svg.getAttribute('height'));
            const viewBox = svg.getAttribute('viewBox')?.split(' ').map(Number);

            expect(width).toBeCloseTo(330);
            expect(height).toBeGreaterThan(0);
            expect(viewBox?.[2]).toBeCloseTo(width / 0.5);
            expect(viewBox?.[3]).toBeCloseTo(height / 0.5);
            expect(svg.getAttribute('style') ?? '').not.toMatch(/transform:/);
        } finally {
            cleanup();
        }
    });

    it('shows an error widget when JSON5 options are invalid', () => {
        const source = `{ not valid json5\n---\n${TUNE}`;
        const { dom, cleanup } = mountWidget(new AbcWidget(source, 7));
        try {
            expect(dom.dataset.renderError).toBe('true');
            expect(dom.querySelector('.cm-enhanced-rendering-error')?.textContent).toContain(
                'Could not parse ABC options'
            );
            expect(dom.querySelector('svg')).toBeNull();
        } finally {
            cleanup();
        }
    });

    it('shows an empty-block error when nothing follows a trailing --- separator', () => {
        const { dom, cleanup } = mountWidget(new AbcWidget('{ scale: 0.5 }\n---', 7));
        try {
            expect(dom.dataset.renderError).toBe('true');
            expect(dom.querySelector('.cm-enhanced-rendering-error')?.textContent).toContain(
                'ABC notation block is empty'
            );
            expect(dom.querySelector('svg')).toBeNull();
        } finally {
            cleanup();
        }
    });

    it('preserves ABC markup after a second --- separator', () => {
        const source = `{ staffwidth: 300 }\n---\nX:1\nT: Demo\n---\nK:C\nW: After second separator\nCDEF|`;
        const { dom, cleanup } = mountWidget(new AbcWidget(source, 7));
        try {
            expect(dom.dataset.renderError).toBeUndefined();
            expect(dom.textContent).toContain('After second separator');
        } finally {
            cleanup();
        }
    });

    it('marks live previews with the preview class and aria-label', () => {
        const { dom, cleanup } = mountWidget(new AbcWidget(TUNE, 0, undefined, true));
        try {
            expect(dom.classList.contains('cm-enhanced-rendering-preview')).toBe(true);
            expect(dom.getAttribute('aria-label')).toBe('ABC sheet music preview');
        } finally {
            cleanup();
        }
    });

    it('compares widgets by source, editOffset, maxWidth, and preview flag', () => {
        const base = new AbcWidget(TUNE, 7, 640, false);
        expect(base.eq(new AbcWidget(TUNE, 7, 640, false))).toBe(true);
        expect(base.eq(new AbcWidget(TUNE, 8, 640, false))).toBe(false);
        expect(base.eq(new AbcWidget(TUNE, 7, 320, false))).toBe(false);
        expect(base.eq(new AbcWidget(TUNE, 7, 640, true))).toBe(false);
        expect(base.eq(new AbcWidget('X:1\nK:C\nCDEF|', 7, 640, false))).toBe(false);
    });

    it('estimates the scaled-to-fit height from the natural SVG size and width bucket', () => {
        clearAbcRenderCache(1);
        const natural = new AbcWidget(TUNE, 7);
        expect(natural.estimatedHeight).toBe(-1);
        const { dom, cleanup } = mountWidget(natural);
        try {
            const svg = dom.querySelector('svg')!;
            const width = Number(svg.getAttribute('width'));
            const height = Number(svg.getAttribute('height'));
            expect(natural.estimatedHeight).toBe(Math.ceil(height) + 16);

            // Narrower than the score: CSS scales it down proportionally.
            const half = Math.floor(width / 2);
            expect(new AbcWidget(TUNE, 7, half).estimatedHeight).toBe(Math.ceil((height * half) / width) + 16);
            // Wider than the score: never scaled up.
            expect(new AbcWidget(TUNE, 7, width * 2).estimatedHeight).toBe(Math.ceil(height) + 16);

            // After the render cache evicts the tune, the last known size still drives estimates.
            mountWidget(new AbcWidget('X:1\nK:C\nCDEF|', 0)).cleanup();
            expect(new AbcWidget(TUNE, 7, half).estimatedHeight).toBe(Math.ceil((height * half) / width) + 16);
        } finally {
            cleanup();
        }
    });

    it('keeps mounted DOM after a width change and declines when the click target differs', () => {
        const wide = new AbcWidget(TUNE, 7, 640);
        const { view, dom, cleanup } = mountWidget(wide);
        try {
            const svg = dom.querySelector('svg');
            expect(new AbcWidget(TUNE, 7, 320).updateDOM(dom, view, wide)).toBe(true);
            expect(dom.querySelector('svg')).toBe(svg);
            expect(new AbcWidget(TUNE, 8, 320).updateDOM(dom, view, wide)).toBe(false);
            expect(new AbcWidget(TUNE, 7, 320, true).updateDOM(dom, view, wide)).toBe(false);
        } finally {
            cleanup();
        }
    });
});
