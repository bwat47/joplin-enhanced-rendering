import { renderAbc, type AbcVisualParams } from 'abcjs';
import JSON5 from 'json5';

import { logger } from '../../logger';
import { LruCache } from '../shared/lruCache';

export type AbcRenderResult = { ok: true; svg: string; width: number; height: number } | { ok: false; error: string };

type ParsedAbcContent = { ok: true; markup: string; options: AbcVisualParams } | { ok: false; error: string };

const SVG_NS = 'http://www.w3.org/2000/svg';
// Matches Joplin's ABC rule separator between optional JSON5 options and ABC markup, e.g.
// `{ scale: 0.5 }\n---\nX:1...` or `{ scale: 0.5 }\n---` (when no markup follows yet).
const OPTIONS_SEPARATOR_PATTERN = /\n---(?:\n|$)/;

// Matches abcjs's inline CSS scale transform, e.g. `scale(0.5,0.5)` or `scale(0.5)`.
const SCALE_TRANSFORM_PATTERN = /^scale\(([^,)]+)(?:,([^)]+))?\)$/;

let abcCache = new LruCache<string, AbcRenderResult>();

/**
 * Clears the cached abcjs render outputs (useful in tests).
 *
 * @param renderCacheSize Capacity of the fresh render cache; omit for the default.
 */
export function clearAbcRenderCache(renderCacheSize?: number): void {
    abcCache = new LruCache(renderCacheSize);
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
 * Renders ABC notation to SVG synchronously via `abcjs`, caching results by source text.
 *
 * `abcjs` measures text with `getBBox()`, so tunes are rendered inside a hidden off-screen
 * container attached to `doc.body` and then serialized.
 */
export function renderAbcSource(source: string, doc: Document): AbcRenderResult {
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

/** Reads a cached score for height estimation without rendering or changing LRU order. */
export function peekAbcRender(source: string): AbcRenderResult | undefined {
    return abcCache.peek(source);
}
