import { ParseError, renderToString, type KatexOptions, type TrustContext } from 'katex';

import { logger } from '../../logger';
import { isSafeMathLinkUrl } from '../../mathLinkUrl';
import { LruCache } from '../shared/lruCache';
import type { MathExpression } from './mathExtraction';
import type { MathMacroScope } from './mathMacros';

export type MathRenderResult = { ok: true; html: string } | { ok: false; error: string };
type KatexMacros = NonNullable<KatexOptions['macros']>;

const EMPTY_MACROS: Readonly<KatexMacros> = {};

/**
 * Allows KaTeX commands that are safe for inline editor rendering:
 * - `\htmlId`, whose `id` attribute is stripped from the editor DOM after rendering so note
 *   content cannot collide with Joplin UI IDs, and
 * - `\href` / `\url` with the same URLs Joplin's viewer accepts ({@link isSafeMathLinkUrl}), so
 *   links render as link text instead of as KaTeX's unsupported-command fallback. Clicks are
 *   handled by `attachMathLinkHandler`: Ctrl/Cmd+click opens external links or scrolls to a
 *   `#fragment` link's heading or `\htmlId` target, and other clicks edit. Fragment targets are
 *   found from the note's source (`fragmentNavigation.ts`), since the `id`s are stripped here.
 *   Joplin's viewer also lists `:/<id>` note links, but KaTeX rejects their empty URL scheme
 *   before calling `trust`, so they fall back to source text in both views.
 *
 * Blocks `\htmlStyle`, `\htmlData`, `\includegraphics`, and unsafe URL schemes such as
 * `javascript:` or `file:`. `\htmlClass` is also blocked: math renders inside the editor DOM,
 * so note content could otherwise add editor or app classes (e.g. `cm-editor`) and pick up
 * their styles or be matched by their selectors.
 */
function isTrustedKatexCommand(context: TrustContext): boolean {
    if (context.command === '\\htmlId') {
        return true;
    }

    return (context.command === '\\href' || context.command === '\\url') && isSafeMathLinkUrl(context.url);
}

const mathCache = new LruCache<string, MathRenderResult>();
const macroCache = new LruCache<string, Readonly<KatexMacros>>();

/**
 * Clears the cached KaTeX render outputs and replayed macros.
 */
export function clearMathRenderCache(): void {
    mathCache.clear();
    macroCache.clear();
}

/**
 * Returns the macros a scope's definitions produce, replaying them in order through KaTeX.
 * Errors in a definition are ignored, keeping whatever it defined before the error, as in
 * Joplin's viewer. Callers must copy the result, since KaTeX adds `\gdef` macros to it.
 */
function getScopeMacros(scope: MathMacroScope): Readonly<KatexMacros> {
    if (scope.definitions.length === 0) {
        return EMPTY_MACROS;
    }

    const cached = macroCache.get(scope.key);
    if (cached) {
        return cached;
    }

    const macros: KatexMacros = {};
    for (const definition of scope.definitions) {
        try {
            // Display mode accepts every environment, so a definition is never rejected by mode.
            renderToString(definition, {
                displayMode: true,
                output: 'mathml',
                macros,
                throwOnError: true,
                trust: isTrustedKatexCommand,
                strict: 'ignore',
            });
        } catch (error) {
            if (!(error instanceof ParseError)) {
                logger.debug('Unexpected error replaying KaTeX macro definitions', error);
            }
        }
    }

    macroCache.set(scope.key, macros);
    return macros;
}

/** Cache key for math rendered with `scope`'s macros. The length prefix keeps keys unambiguous. */
export function scopedKey(tex: string, scope: MathMacroScope): string {
    return `${scope.key.length}:${scope.key}${tex}`;
}

/**
 * Renders LaTeX math synchronously via KaTeX, caching results by mode, macro scope, and source.
 */
export function renderMath(tex: string, displayMode: boolean, scope: MathMacroScope): MathRenderResult {
    const cacheKey = `${displayMode ? 'B' : 'I'}:${scopedKey(tex, scope)}`;
    const cached = mathCache.get(cacheKey);
    if (cached) {
        return cached;
    }

    let result: MathRenderResult;
    try {
        const html = renderToString(tex, {
            displayMode,
            macros: { ...getScopeMacros(scope) },
            throwOnError: true,
            trust: isTrustedKatexCommand,
            strict: 'ignore',
        });
        result = { ok: true, html };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!(error instanceof ParseError)) {
            logger.debug('Unexpected error rendering KaTeX math', error);
        }
        result = { ok: false, error: message };
    }

    mathCache.set(cacheKey, result);
    return result;
}

/**
 * Whether `expr`, rendered with `scope`'s macros, contains an element with the given `id` (from
 * `\htmlId`, possibly via a macro). Reuses the render cache, so it is cheap for math that has
 * already been shown. `id` must be fragment-safe (letters, digits, and `-`), so it needs no escaping.
 */
export function mathHasHtmlId(expr: MathExpression, scope: MathMacroScope, id: string): boolean {
    const result = renderMath(expr.tex, expr.displayMode, scope);
    return result.ok && result.html.includes(` id="${id}"`);
}
