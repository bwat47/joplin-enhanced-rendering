import { WidgetType, type EditorView } from '@codemirror/view';

import { HEIGHT_CACHE_SIZE, LruCache } from '../shared/lruCache';
import { attachEditOnClick, attachPreviewPointerGuard } from '../shared/widgetInteraction';
import { attachMathLinkHandler } from './mathLinks';
import { EMPTY_MACRO_SCOPE, type MathMacroScope } from './mathMacros';
import { clearMathRenderCache, renderMath, scopedKey, type MathRenderResult } from './mathRenderer';

const mathHeightCache = new LruCache<string, number>(HEIGHT_CACHE_SIZE);

/**
 * Clears cached display math heights and the KaTeX render caches (useful in tests).
 */
// fallow-ignore-next-line test-only-export -- tests reset the module-level math caches between cases
export function clearMathWidgetCache(): void {
    mathHeightCache.clear();
    clearMathRenderCache();
}

/**
 * Wraps the last line of a tagged display equation and its `.katex-tag` in a grid row.
 *
 * KaTeX positions the tag absolutely at the right edge of `.katex-html`, so a wide equation
 * scrolls underneath the tag and the tag aligns with the whole equation rather than its last line.
 * Moving the tag out of `.katex-html`'s direct children disables that rule; the grid then keeps the
 * equation centered, places the tag after it, and lets both overflow and scroll together.
 *
 * Expects KaTeX's display markup: `.katex-html > (.katex-base | .katex-newline)* .katex-tag`.
 * Assumes KaTeX's `leqno` and `fleqn` options are off; the grid always centers the equation and
 * puts the tag on the right.
 */
function groupTaggedLine(container: HTMLElement): void {
    const html = container.querySelector('.katex-display > .katex > .katex-html');
    const tag = html?.lastElementChild;
    if (!html || !tag?.classList.contains('katex-tag')) {
        return;
    }

    const equation = container.ownerDocument.createElement('span');
    equation.className = 'cm-enhanced-rendering-tagged-equation';
    let part = tag.previousElementSibling;
    while (part && !part.classList.contains('katex-newline')) {
        equation.prepend(part);
        part = tag.previousElementSibling;
    }

    const taggedLine = container.ownerDocument.createElement('span');
    taggedLine.className = 'cm-enhanced-rendering-tagged-line';
    taggedLine.append(equation, tag);
    html.append(taggedLine);
}

/**
 * Shows `tex` as muted source text in place of KaTeX output that draws nothing, such as an
 * expression that only defines macros, so the expression stays visible and clickable.
 *
 * KaTeX leaves `.katex-html` without children when nothing is drawn. Invisible content such as
 * `\phantom{x}` or `\,` still produces struts there, so it keeps rendering normally.
 */
function showSourceIfEmpty(container: HTMLElement, tex: string): void {
    if (container.querySelector('.katex-html')?.childElementCount !== 0) {
        return;
    }

    const source = container.ownerDocument.createElement(container.tagName === 'DIV' ? 'div' : 'span');
    source.className = 'cm-enhanced-rendering-math-source';
    source.textContent = tex;
    container.replaceChildren(source);
}

/**
 * Removes `id` attributes emitted by `\htmlId` from Joplin's main editor DOM to prevent
 * DOM-clobbering and duplicate IDs.
 */
function stripMathIds(container: HTMLElement): void {
    for (const element of container.querySelectorAll('[id]')) {
        element.removeAttribute('id');
    }
}

/**
 * KaTeX math widget. Rendering is deferred until CodeMirror mounts the widget, so decorations for
 * off-screen math (e.g. every block revealed by a select-all) never run KaTeX.
 */
export class MathWidget extends WidgetType {
    private renderedResult: MathRenderResult | null = null;

    /**
     * @param preview Renders a read-only live preview shown below revealed display math source
     *   instead of a click-to-edit replacement for it.
     * @param macroScope Global macros defined by math earlier in the document.
     */
    public constructor(
        private readonly tex: string,
        private readonly displayMode: boolean,
        public readonly editOffset: number,
        private readonly preview = false,
        private readonly macroScope: MathMacroScope = EMPTY_MACRO_SCOPE
    ) {
        super();
    }

    private get result(): MathRenderResult {
        this.renderedResult ??= renderMath(this.tex, this.displayMode, this.macroScope);
        return this.renderedResult;
    }

    /** Compares inputs only, so CodeMirror's decoration diff never forces a render. */
    public override eq(other: WidgetType): boolean {
        return (
            other instanceof MathWidget &&
            other.tex === this.tex &&
            other.displayMode === this.displayMode &&
            other.editOffset === this.editOffset &&
            other.preview === this.preview &&
            other.macroScope.key === this.macroScope.key
        );
    }

    public override get estimatedHeight(): number {
        return this.displayMode ? (mathHeightCache.peek(scopedKey(this.tex, this.macroScope)) ?? -1) : -1;
    }

    public override toDOM(view: EditorView): HTMLElement {
        const doc = view.dom.ownerDocument;
        const container = doc.createElement(this.displayMode ? 'div' : 'span');
        container.className = this.displayMode
            ? 'cm-enhanced-rendering-block cm-enhanced-rendering-math-block'
            : 'cm-enhanced-rendering-inline cm-enhanced-rendering-math';

        const result = this.result;
        if (result.ok) {
            container.innerHTML = result.html;
            stripMathIds(container);
            attachMathLinkHandler(container, view);
            showSourceIfEmpty(container, this.tex);
            if (this.displayMode) {
                groupTaggedLine(container);
            }
        } else {
            container.dataset.renderError = 'true';
            const errorEl = doc.createElement(this.displayMode ? 'div' : 'span');
            errorEl.className = 'cm-enhanced-rendering-error';
            errorEl.title = result.error;
            errorEl.textContent = this.displayMode ? `KaTeX error: ${result.error}` : this.tex;
            container.appendChild(errorEl);
        }

        if (this.displayMode) {
            const win = doc.defaultView;
            win?.requestAnimationFrame(() => {
                if (container.isConnected && container.offsetHeight > 0) {
                    mathHeightCache.set(scopedKey(this.tex, this.macroScope), container.offsetHeight);
                }
            });
        }

        if (this.preview) {
            container.classList.add('cm-enhanced-rendering-preview');
            attachPreviewPointerGuard(container);
        } else {
            attachEditOnClick(container, view, this.editOffset);
        }
        return container;
    }

    public override ignoreEvent(): boolean {
        return true;
    }
}
