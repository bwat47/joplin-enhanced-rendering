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

    it('marks live previews with the preview class and aria-label', () => {
        const { dom, cleanup } = mountWidget(new AbcWidget(TUNE, 0, true));
        try {
            expect(dom.classList.contains('cm-enhanced-rendering-preview')).toBe(true);
            expect(dom.getAttribute('aria-label')).toBe('ABC sheet music preview');
        } finally {
            cleanup();
        }
    });

    it('compares widgets by source, editOffset, and preview flag', () => {
        const base = new AbcWidget(TUNE, 7, false);
        expect(base.eq(new AbcWidget(TUNE, 7, false))).toBe(true);
        expect(base.eq(new AbcWidget(TUNE, 8, false))).toBe(false);
        expect(base.eq(new AbcWidget(TUNE, 7, true))).toBe(false);
        expect(base.eq(new AbcWidget('X:1\nK:C\nCDEF|', 7, false))).toBe(false);
    });
});
