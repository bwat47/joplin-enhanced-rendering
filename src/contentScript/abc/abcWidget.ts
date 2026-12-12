import { WidgetType, type EditorView } from '@codemirror/view';

import { createFullscreenButton } from '../shared/fullscreenButton';
import { HEIGHT_CACHE_SIZE, LruCache } from '../shared/lruCache';
import { attachEditOnClick, attachPreviewPointerGuard } from '../shared/widgetInteraction';
import { clearAbcRenderCache, peekAbcRender, renderAbcSource, type AbcRenderResult } from './abcRenderer';

type AbcSize = { width: number; height: number };

const ABC_WIDGET_PADDING_PX = 16;

// Natural SVG size per source, kept after the render cache evicts an entry so off-screen tunes
// can still be estimated at the current width.
const lastKnownSizes = new LruCache<string, AbcSize>(HEIGHT_CACHE_SIZE);

// fallow-ignore-next-line test-only-export -- reset height and render caches between tests
export function clearAbcWidgetCache(renderCacheSize?: number): void {
    lastKnownSizes.clear();
    clearAbcRenderCache(renderCacheSize);
}

/**
 * Estimates the widget height for a score of natural `size` shown at most `maxWidth` wide. The SVG
 * is scaled down to fit by CSS (`max-width: 100%; height: auto`) but never scaled up, e.g. a
 * 800×200 score in a 400px bucket is estimated at `100 + padding`.
 */
function widgetHeight({ width, height }: AbcSize, maxWidth: number | undefined): number {
    if (height <= 0) {
        return -1;
    }

    const scale = maxWidth !== undefined && width > 0 ? Math.min(1, maxWidth / width) : 1;
    return Math.ceil(height * scale) + ABC_WIDGET_PADDING_PX;
}

/**
 * Block widget for ABC music notation. Rendering is deferred until CodeMirror mounts the widget
 * (`toDOM`), so off-screen tunes never run `abcjs`.
 *
 * The SVG does not depend on the editor width, but `maxWidth` (the active block width bucket) is
 * part of equality so width changes refresh CodeMirror's height estimates for off-screen tunes.
 */
export class AbcWidget extends WidgetType {
    private renderedResult: AbcRenderResult | null = null;

    private readonly maxWidth: number | undefined;

    /**
     * @param maxWidth Available width for the SVG, used only to estimate the scaled-to-fit height.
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
        this.maxWidth = maxWidth !== undefined && Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : undefined;
    }

    private render(doc: Document): AbcRenderResult {
        if (!this.renderedResult) {
            this.renderedResult = renderAbcSource(this.source, doc);
            if (this.renderedResult.ok && this.renderedResult.height > 0) {
                const { width, height } = this.renderedResult;
                lastKnownSizes.set(this.source, { width, height });
            }
        }
        return this.renderedResult;
    }

    /** Compares inputs only, so CodeMirror's document-wide decoration diff never forces a render. */
    public override eq(other: WidgetType): boolean {
        return (
            other instanceof AbcWidget &&
            other.source === this.source &&
            other.editOffset === this.editOffset &&
            other.maxWidth === this.maxWidth &&
            other.preview === this.preview
        );
    }

    /**
     * Keeps the mounted DOM after a width-bucket change, since the SVG is width-independent. Declines
     * (forcing `toDOM`) when the source or click target differs.
     */
    public override updateDOM(_dom: HTMLElement, _view: EditorView, from: AbcWidget): boolean {
        if (from.source !== this.source || from.editOffset !== this.editOffset || from.preview !== this.preview) {
            return false;
        }

        this.renderedResult = from.renderedResult;
        return true;
    }

    public override get estimatedHeight(): number {
        const result = this.renderedResult ?? peekAbcRender(this.source);
        if (result && !result.ok) {
            return -1;
        }

        const size = result ?? lastKnownSizes.peek(this.source);
        return size ? widgetHeight(size, this.maxWidth) : -1;
    }

    public override toDOM(view: EditorView): HTMLElement {
        const doc = view.dom.ownerDocument;
        const container = doc.createElement('div');
        container.className = 'cm-enhanced-rendering-block cm-enhanced-rendering-abc';
        container.setAttribute('role', 'region');
        this.fillContainer(container, view);
        if (this.preview) {
            container.classList.add('cm-enhanced-rendering-preview');
            container.setAttribute('aria-label', 'ABC sheet music preview');
            attachPreviewPointerGuard(container);
        } else {
            container.setAttribute('aria-label', 'Rendered ABC sheet music');
            attachEditOnClick(container, view, this.editOffset);
        }
        return container;
    }

    public override ignoreEvent(): boolean {
        return true;
    }

    private fillContainer(container: HTMLElement, view: EditorView): void {
        const result = this.render(view.dom.ownerDocument);
        if (result.ok) {
            container.innerHTML = result.svg;
            const button = createFullscreenButton(view, () => result.svg, 'abc');
            if (button) {
                container.appendChild(button);
            }
            return;
        }

        container.dataset.renderError = 'true';
        const errorBox = view.dom.ownerDocument.createElement('div');
        errorBox.className = 'cm-enhanced-rendering-error';
        errorBox.textContent = `ABC notation error: ${result.error}`;
        container.appendChild(errorBox);
    }
}
