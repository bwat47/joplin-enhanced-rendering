import { WidgetType, type EditorView } from '@codemirror/view';
import { renderAbc, type AbcVisualParams } from 'abcjs';
import JSON5 from 'json5';

import { logger } from '../logger';
import { createFullscreenButton } from './fullscreenButton';
import { HEIGHT_CACHE_SIZE, LruCache } from './lruCache';
import { attachEditOnClick, attachPreviewPointerGuard } from './widgetInteraction';

type AbcRenderResult = { ok: true; svg: string; width: number; height: number } | { ok: false; error: string };

type AbcSize = { width: number; height: number };

type ParsedAbcContent = { ok: true; markup: string; options: AbcVisualParams } | { ok: false; error: string };

const SVG_NS = 'http://www.w3.org/2000/svg';
const ABC_WIDGET_PADDING_PX = 16;

// Matches Joplin's ABC rule separator between optional JSON5 options and ABC markup, e.g.
// `{ scale: 0.5 }\n---\nX:1...` or `{ scale: 0.5 }\n---` (when no markup follows yet).
const OPTIONS_SEPARATOR_PATTERN = /\n---(?:\n|$)/;

// Matches abcjs's inline CSS scale transform, e.g. `scale(0.5,0.5)` or `scale(0.5)`.
const SCALE_TRANSFORM_PATTERN = /^scale\(([^,)]+)(?:,([^)]+))?\)$/;

let abcCache = new LruCache<string, AbcRenderResult>();
// Natural SVG size per source, kept after the render cache evicts an entry so off-screen tunes
// can still be estimated at the current width.
const lastKnownSizes = new LruCache<string, AbcSize>(HEIGHT_CACHE_SIZE);

/**
 * Clears the cached abcjs render outputs (useful in tests).
 *
 * @param renderCacheSize Capacity of the fresh render cache; omit for the default.
 */
// fallow-ignore-next-line test-only-export -- tests reset the module-level abcjs render and height caches between cases
export function clearAbcRenderCache(renderCacheSize?: number): void {
    abcCache = new LruCache(renderCacheSize);
    lastKnownSizes.clear();
}

function parseAbcOptions(rawOptions: string): { ok: true; options: AbcVisualParams } | { ok: false; error: string } {
    const trimmed = rawOptions.trim();
    if (!trimmed) {
        return { ok: true, options: {} };
    }

    let parsed: unknown;
    try {
        parsed = JSON5.parse(trimmed);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, error: `Could not parse ABC options: ${message}` };
    }

    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'ABC options must be a JSON5 object' };
    }

    return { ok: true, options: parsed };
}

/**
 * Splits a Joplin ABC block into optional JSON5 `abcjs` options (before the first `---` line) and
 * the ABC notation markup. Mirrors Joplin's built-in `abc` Markdown rule.
 */
function parseAbcContent(source: string): ParsedAbcContent {
    const match = OPTIONS_SEPARATOR_PATTERN.exec(source);
    if (!match) {
        return { ok: true, markup: source.trim(), options: {} };
    }

    const parsedOptions = parseAbcOptions(source.slice(0, match.index));
    if (!parsedOptions.ok) {
        return parsedOptions;
    }

    return {
        ok: true,
        markup: source.slice(match.index + match[0].length).trim(),
        options: parsedOptions.options,
    };
}

function positiveNumber(value: string | null): number {
    const num = Number(value);
    return value !== null && Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Ensures the SVG has explicit `xmlns`, `width`, `height`, and `viewBox`, moving any `abcjs` CSS
 * `transform: scale(...)` into the SVG viewport so scale-to-fit CSS and standalone export work
 * consistently.
 *
 * Also drops the `<style>` abcjs always inserts for drag editing (`.abcjs-dragging-in-progress`).
 * Serialization discards abcjs's listeners, so the rule can never match, and a `<style>` in inline
 * SVG applies to the whole editor document.
 */
function normalizeAbcSvg(svg: SVGSVGElement): { width: number; height: number } {
    for (const style of svg.querySelectorAll(':scope > style')) {
        style.remove();
    }

    if (!svg.getAttribute('xmlns')) {
        svg.setAttribute('xmlns', SVG_NS);
    }

    let width = positiveNumber(svg.getAttribute('width'));
    let height = positiveNumber(svg.getAttribute('height'));

    const match = SCALE_TRANSFORM_PATTERN.exec(svg.style.transform);
    const scale = match ? Number(match[1]) : Number.NaN;
    const scaleY = match ? Number(match[2] ?? match[1]) : Number.NaN;

    if (match && Number.isFinite(scale) && scale > 0 && scale === scaleY && width > 0 && height > 0) {
        // Below 1x, abcjs puts the scaled dimensions on the parent div instead.
        const displayWidth = width * Math.min(scale, 1);
        const displayHeight = height * Math.min(scale, 1);
        svg.setAttribute('width', String(displayWidth));
        svg.setAttribute('height', String(displayHeight));
        svg.setAttribute('viewBox', `0 0 ${displayWidth / scale} ${displayHeight / scale}`);
        for (const property of [
            'transform',
            '-webkit-transform',
            '-ms-transform',
            'transform-origin',
            '-webkit-transform-origin-x',
            '-webkit-transform-origin-y',
            '-ms-transform-origin-x',
            '-ms-transform-origin-y',
        ]) {
            svg.style.removeProperty(property);
        }
        if (!svg.getAttribute('style')?.trim()) {
            svg.removeAttribute('style');
        }
        width = displayWidth;
        height = displayHeight;
    } else if (width > 0 && height > 0 && !svg.getAttribute('viewBox')) {
        svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    }

    return { width, height };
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
 * Renders ABC notation to SVG synchronously via `abcjs`, caching results by source text.
 *
 * `abcjs` measures text with `getBBox()`, so tunes are rendered inside a hidden off-screen
 * container attached to `doc.body` and then serialized.
 */
function renderAbcSource(source: string, doc: Document): AbcRenderResult {
    const cached = abcCache.get(source);
    if (cached) {
        return cached;
    }

    const parsed = parseAbcContent(source);
    if (!parsed.ok) {
        abcCache.set(source, parsed);
        return parsed;
    }

    if (!parsed.markup) {
        const emptyResult: AbcRenderResult = { ok: false, error: 'ABC notation block is empty' };
        abcCache.set(source, emptyResult);
        return emptyResult;
    }

    let result: AbcRenderResult;
    const container = doc.createElement('div');
    container.style.cssText = 'position: absolute; left: -10000px; top: 0; visibility: hidden;';
    doc.body.appendChild(container);
    try {
        const renderOptions: AbcVisualParams = {
            ...parsed.options,
            // Let the editor theme and export palette control the notation color.
            foregroundColor: 'currentColor',
            // Keep the full score in one SVG for scale-to-fit, full-screen viewing, and export.
            oneSvgPerLine: false,
        };
        // Responsive output omits width/height and uses absolute positioning; CSS scales the SVG instead.
        delete renderOptions.responsive;

        renderAbc(container, parsed.markup, renderOptions);
        const svg = container.querySelector('svg');
        if (!svg) {
            result = { ok: false, error: 'Could not render ABC notation' };
        } else {
            const { width, height } = normalizeAbcSvg(svg);
            result = {
                ok: true,
                svg: new XMLSerializer().serializeToString(svg),
                width,
                height,
            };
        }
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.debug('Error rendering ABC notation', error);
        result = { ok: false, error: message };
    } finally {
        container.remove();
    }

    abcCache.set(source, result);
    return result;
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
        const result = this.renderedResult ?? abcCache.peek(this.source);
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
