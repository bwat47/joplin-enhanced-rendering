import { syntaxTree } from '@codemirror/language';
import type { Range } from '@codemirror/state';
import {
    Decoration,
    ViewPlugin,
    type DecorationSet,
    type EditorView,
    type PluginValue,
    type ViewUpdate,
} from '@codemirror/view';

import { extractInlineMath } from './mathExtraction';
import { getMathMacroScope } from './mathMacros';
import { MathWidget } from './mathWidget';
import { getRevealSelection, hasRevealSelectionChanged } from './pointerRevealFreeze';
import { rangeIntersectsSelection } from './renderUtils';

function buildInlineMathDecorations(view: EditorView): DecorationSet {
    const state = view.state;
    const revealSelection = getRevealSelection(state);
    const tree = syntaxTree(state);
    const decorations: Range<Decoration>[] = [];
    const seen = new Set<number>();

    for (const { from, to } of view.visibleRanges) {
        tree.iterate({
            from,
            to,
            enter(node) {
                if (node.name !== 'InlineMath' || seen.has(node.from)) {
                    return;
                }
                seen.add(node.from);

                const expr = extractInlineMath(state, node);
                if (!expr || rangeIntersectsSelection(revealSelection, expr.replaceFrom, expr.replaceTo)) {
                    return;
                }

                const widget = new MathWidget(
                    expr.tex,
                    false,
                    expr.editOffset,
                    false,
                    getMathMacroScope(state, expr.from)
                );
                decorations.push(Decoration.replace({ widget }).range(expr.replaceFrom, expr.replaceTo));
            },
        });
    }

    return Decoration.set(decorations, true);
}

class InlineMathPlugin implements PluginValue {
    public decorations: DecorationSet;

    public constructor(view: EditorView) {
        this.decorations = buildInlineMathDecorations(view);
    }

    public update(update: ViewUpdate): void {
        const revealSelectionChanged = hasRevealSelectionChanged(update.startState, update.state);
        const treeChanged = syntaxTree(update.state) !== syntaxTree(update.startState);
        if (update.docChanged || update.viewportChanged || revealSelectionChanged || treeChanged) {
            this.decorations = buildInlineMathDecorations(update.view);
        }
    }
}

/**
 * CodeMirror 6 ViewPlugin replacing visible single-line `$...$` math nodes with KaTeX widgets
 * whenever the editor selection does not intersect the expression.
 */
export const inlineMathPlugin = ViewPlugin.fromClass(InlineMathPlugin, {
    decorations: (plugin) => plugin.decorations,
});
