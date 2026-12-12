import { WidgetType, type EditorView } from '@codemirror/view';

import { createFullscreenButton } from '../shared/fullscreenButton';
import { HEIGHT_CACHE_SIZE, LruCache } from '../shared/lruCache';
import { attachEditOnClick, attachPreviewPointerGuard } from '../shared/widgetInteraction';
import {
    clearMermaidRenderCache,
    normalizeMaxWidth,
    peekMermaidRender,
    renderMermaid,
    withIdPrefix,
    type MermaidRenderResult,
} from './mermaidRenderer';

// The full-screen dialog shows one diagram in its own document, so a fixed ID prefix is unique there.
const FULLSCREEN_ID_PREFIX = 'er-fs-';
const MERMAID_WIDGET_PADDING_PX = 16;

// Last rendered widget height per source at any width, used to estimate off-screen diagrams
// whose render at the current width has not happened yet.
const lastKnownHeights = new LruCache<string, number>(HEIGHT_CACHE_SIZE);

let widgetInstanceCounter = 0;

// fallow-ignore-next-line test-only-export -- reset height and render caches between tests
export function clearMermaidWidgetCache(renderCacheSize?: number): void {
    lastKnownHeights.clear();
    clearMermaidRenderCache(renderCacheSize);
}

function widgetHeight(result: MermaidRenderResult): number {
    return result.ok ? Math.ceil(result.height) + MERMAID_WIDGET_PADDING_PX : -1;
}

function renderResultsEqual(previous: MermaidRenderResult | null, next: MermaidRenderResult): boolean {
    if (!previous) {
        return false;
    }

    if (previous.ok && next.ok) {
        return previous.svg === next.svg;
    }

    return !previous.ok && !next.ok && previous.error === next.error;
}

/**
 * Renders `source` at its natural size for the full-screen dialog, without the editor's adaptive
 * `maxWidth`. Returns `null` for invalid diagrams.
 */
function renderFullscreenSvg(source: string): string | null {
    const result = renderMermaid(source);
    return result.ok ? withIdPrefix(result.svg, FULLSCREEN_ID_PREFIX) : null;
}

/**
 * Block widget for a Mermaid diagram. Rendering is deferred until CodeMirror mounts the widget
 * (`toDOM`/`updateDOM`), so width-bucket changes only re-render diagrams in or near the viewport.
 */
export class MermaidWidget extends WidgetType {
    private readonly maxWidth: number | undefined;

    private renderedResult: MermaidRenderResult | null = null;

    /**
     * @param preview Renders a read-only live preview shown below revealed source instead of a
     *   click-to-edit replacement for it.
     */
    public constructor(
        private readonly source: string,
        public readonly editOffset: number,
        maxWidth?: number,
        private readonly preview = false
    ) {
        super();
        this.maxWidth = normalizeMaxWidth(maxWidth);
    }

    private get result(): MermaidRenderResult {
        if (!this.renderedResult) {
            this.renderedResult = renderMermaid(this.source, this.maxWidth);
            if (this.renderedResult.ok) {
                lastKnownHeights.set(this.source, widgetHeight(this.renderedResult));
            }
        }
        return this.renderedResult;
    }

    /** Equality is identity-based so CodeMirror's document-wide decoration diff never forces a render. */
    public override eq(other: WidgetType): boolean {
        return (
            other instanceof MermaidWidget &&
            other.source === this.source &&
            other.editOffset === this.editOffset &&
            other.maxWidth === this.maxWidth &&
            other.preview === this.preview
        );
    }

    /**
     * Updates a mounted diagram in place after a width-bucket change. Keeps the existing DOM when the
     * re-rendered SVG is identical, and declines (forcing `toDOM`) when the source or click target differs.
     */
    public override updateDOM(dom: HTMLElement, view: EditorView, from: MermaidWidget): boolean {
        if (from.source !== this.source || from.editOffset !== this.editOffset || from.preview !== this.preview) {
            return false;
        }

        if (renderResultsEqual(from.renderedResult, this.result)) {
            return true;
        }

        dom.replaceChildren();
        delete dom.dataset.renderError;
        this.fillContainer(dom, view);
        return true;
    }

    public override get estimatedHeight(): number {
        const result = this.renderedResult ?? peekMermaidRender(this.source, this.maxWidth);
        return result ? widgetHeight(result) : (lastKnownHeights.peek(this.source) ?? -1);
    }

    public override toDOM(view: EditorView): HTMLElement {
        const container = view.dom.ownerDocument.createElement('div');
        container.className = 'cm-enhanced-rendering-block cm-enhanced-rendering-mermaid';
        container.setAttribute('role', 'region');
        this.fillContainer(container, view);
        if (this.preview) {
            container.classList.add('cm-enhanced-rendering-preview');
            container.setAttribute('aria-label', 'Mermaid diagram preview');
            attachPreviewPointerGuard(container);
        } else {
            container.setAttribute('aria-label', 'Rendered Mermaid diagram');
            attachEditOnClick(container, view, this.editOffset);
        }
        return container;
    }

    public override ignoreEvent(): boolean {
        return true;
    }

    private fillContainer(container: HTMLElement, view: EditorView): void {
        const result = this.result;
        if (result.ok) {
            const uniquePrefix = `er-m${++widgetInstanceCounter}-`;
            container.innerHTML = withIdPrefix(result.svg, uniquePrefix);
            const button = createFullscreenButton(view, () => renderFullscreenSvg(this.source), 'mermaid');
            if (button) {
                container.appendChild(button);
            }
            return;
        }

        container.dataset.renderError = 'true';
        const errorBox = view.dom.ownerDocument.createElement('div');
        errorBox.className = 'cm-enhanced-rendering-error';
        errorBox.textContent = `Mermaid syntax error: ${result.error}`;
        container.appendChild(errorBox);
    }
}
