import { PeleError, render as renderPele } from 'pele';

import { logger } from '../../logger';
import { LruCache } from '../shared/lruCache';
import { clearMermaidMathCache, renderMermaidMath } from './mermaidMath';

export type MermaidRenderResult =
    | { ok: true; svg: string; width: number; height: number }
    | { ok: false; error: string };

const MERMAID_CACHE_SENTINEL = '__joplin_er_pele_id__';
let mermaidCache = new LruCache<string, MermaidRenderResult>();

/**
 * Clears the cached Pele render outputs (useful in tests).
 *
 * @param renderCacheSize Capacity of the fresh render cache; omit for the default. Tests pass a
 * small value to overflow the cache without building hundreds of diagrams.
 */
export function clearMermaidRenderCache(renderCacheSize?: number): void {
    mermaidCache = new LruCache(renderCacheSize);
    clearMermaidMathCache();
}

export function normalizeMaxWidth(maxWidth: number | undefined): number | undefined {
    return maxWidth !== undefined && Number.isFinite(maxWidth) && maxWidth > 0 ? Math.floor(maxWidth) : undefined;
}

function mermaidCacheKey(source: string, normalizedMaxWidth: number | undefined): string {
    return normalizedMaxWidth === undefined ? source : `${normalizedMaxWidth}:${source}`;
}

/**
 * Renders Mermaid source to SVG synchronously via Pele, caching results by source text
 * and optional adaptive `maxWidth` constraint.
 */
export function renderMermaid(source: string, maxWidth?: number): MermaidRenderResult {
    const normalizedMaxWidth = normalizeMaxWidth(maxWidth);
    const cacheKey = mermaidCacheKey(source, normalizedMaxWidth);
    const cached = mermaidCache.get(cacheKey);
    if (cached) {
        return cached;
    }

    let result: MermaidRenderResult;
    try {
        const rendered = renderPele(source, {
            idPrefix: MERMAID_CACHE_SENTINEL,
            responsive: true,
            images: false,
            links: false,
            math: renderMermaidMath,
            ...(normalizedMaxWidth !== undefined ? { maxWidth: normalizedMaxWidth } : {}),
        });
        result = {
            ok: true,
            svg: rendered.svg,
            width: rendered.width,
            height: rendered.height,
        };
    } catch (error) {
        const message = error instanceof PeleError ? error.message : String(error);
        if (!(error instanceof PeleError)) {
            logger.debug('Unexpected error rendering Mermaid diagram', error);
        }
        result = { ok: false, error: message };
    }

    mermaidCache.set(cacheKey, result);
    return result;
}

/** Reads a cached diagram for height estimation without rendering or changing LRU order. */
export function peekMermaidRender(source: string, maxWidth?: number): MermaidRenderResult | undefined {
    return mermaidCache.peek(mermaidCacheKey(source, normalizeMaxWidth(maxWidth)));
}

/** Gives each mounted copy of a cached diagram its own SVG IDs. */
export function withIdPrefix(svg: string, prefix: string): string {
    return svg.split(MERMAID_CACHE_SENTINEL).join(prefix);
}
