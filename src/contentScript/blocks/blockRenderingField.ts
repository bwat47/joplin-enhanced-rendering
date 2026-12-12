import { syntaxTree } from '@codemirror/language';
import { StateField, type EditorSelection, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet, type WidgetType } from '@codemirror/view';

import { AbcWidget } from '../abc/abcWidget';
import { extractBlockMath } from '../math/mathExtraction';
import { getMathMacroScope, type MathMacroScope } from '../math/mathMacros';
import { MathWidget } from '../math/mathWidget';
import { MermaidWidget } from '../mermaid/mermaidWidget';
import { getRevealSelection, hasRevealSelectionChanged, rangeIntersectsSelection } from '../shared/pointerRevealFreeze';
import { getBlockMaxWidth, hasBlockMaxWidthChanged } from './blockWidth';
import { extractFencedBlock, type FencedBlock } from './fencedBlock';

interface BlockEntryBase {
    readonly source: string;
    readonly replaceFrom: number;
    readonly replaceTo: number;
    readonly editOffset: number;
    /** False while the selection reveals the block's source. */
    readonly rendered: boolean;
}

type BlockEntry =
    | (BlockEntryBase & { readonly kind: FencedBlock['language'] })
    | (BlockEntryBase & { readonly kind: 'math'; readonly macroScope: MathMacroScope });

interface BlockRenderingState {
    readonly blocks: readonly BlockEntry[];
    readonly decorations: DecorationSet;
}

function createBlockWidget(block: BlockEntry, maxWidth: number | null): WidgetType {
    const editOffset = block.rendered ? block.editOffset : 0;
    const preview = !block.rendered;

    switch (block.kind) {
        case 'math':
            return new MathWidget(block.source, true, editOffset, preview, block.macroScope);
        case 'mermaid':
            return new MermaidWidget(block.source, editOffset, maxWidth ?? undefined, preview);
        case 'abc':
            return new AbcWidget(block.source, editOffset, maxWidth ?? undefined, preview);
        default: {
            const exhaustive: never = block;
            throw new Error(`Unsupported block kind: ${String(exhaustive)}`);
        }
    }
}

/**
 * Creates the widget decoration for a block: a click-to-edit replacement while rendered, or a
 * read-only live preview after the closing line while revealed.
 *
 * Decorations are rebuilt freely. Widgets render lazily when mounted, the renderers cache their
 * output, and CodeMirror keeps the mounted DOM when a new widget is `eq` to the old one.
 */
function createBlockDecoration(block: BlockEntry, maxWidth: number | null): Range<Decoration> {
    const widget = createBlockWidget(block, maxWidth);
    return block.rendered
        ? Decoration.replace({ widget, block: true }).range(block.replaceFrom, block.replaceTo)
        : Decoration.widget({ widget, block: true, side: 1 }).range(block.replaceTo);
}

function createBlockState(blocks: readonly BlockEntry[], maxWidth: number | null): BlockRenderingState {
    const decorations = blocks.map((block) => createBlockDecoration(block, maxWidth));
    return { blocks, decorations: Decoration.set(decorations, true) };
}

function collectBlocks(state: EditorState): BlockEntry[] {
    const blocks: BlockEntry[] = [];
    const revealSelection = getRevealSelection(state);
    const isRendered = (from: number, to: number): boolean => !rangeIntersectsSelection(revealSelection, from, to);

    syntaxTree(state).iterate({
        enter(node) {
            if (node.name === 'FencedCode') {
                const block = extractFencedBlock(state, node);
                if (block) {
                    blocks.push({
                        kind: block.language,
                        source: block.source,
                        replaceFrom: block.replaceFrom,
                        replaceTo: block.replaceTo,
                        editOffset: block.editOffset,
                        rendered: isRendered(block.replaceFrom, block.replaceTo),
                    });
                }
                return false;
            }

            if (node.name === 'BlockMath') {
                const expr = extractBlockMath(state, node);
                if (expr) {
                    blocks.push({
                        kind: 'math',
                        source: expr.tex,
                        replaceFrom: expr.replaceFrom,
                        replaceTo: expr.replaceTo,
                        editOffset: expr.editOffset,
                        macroScope: getMathMacroScope(state, expr.from),
                        rendered: isRendered(expr.replaceFrom, expr.replaceTo),
                    });
                }
                return false;
            }

            return undefined;
        },
    });

    return blocks;
}

/** Returns `blocks` itself when the selection change doesn't reveal or render any block. */
function applyRevealSelection(blocks: readonly BlockEntry[], revealSelection: EditorSelection): readonly BlockEntry[] {
    const next = blocks.map((block) => {
        const rendered = !rangeIntersectsSelection(revealSelection, block.replaceFrom, block.replaceTo);
        return rendered === block.rendered ? block : { ...block, rendered };
    });
    return next.some((block, i) => block !== blocks[i]) ? next : blocks;
}

/**
 * CodeMirror 6 StateField providing block replacement and live-preview decorations for Mermaid
 * fences, ABC music notation fences, and display (`$$...$$`) math blocks. Must be a StateField
 * because CM6 forbids ViewPlugins from supplying `block: true` or multi-line replacement decorations.
 */
const blockRenderingField = StateField.define<BlockRenderingState>({
    create(state): BlockRenderingState {
        return createBlockState(collectBlocks(state), getBlockMaxWidth(state));
    },
    update(value, transaction): BlockRenderingState {
        const state = transaction.state;
        const maxWidth = getBlockMaxWidth(state);
        if (transaction.docChanged || syntaxTree(state) !== syntaxTree(transaction.startState)) {
            return createBlockState(collectBlocks(state), maxWidth);
        }

        const widthChanged = hasBlockMaxWidthChanged(transaction.startState, state);
        if (!widthChanged && !hasRevealSelectionChanged(transaction.startState, state)) {
            return value;
        }

        const blocks = applyRevealSelection(value.blocks, getRevealSelection(state));
        return widthChanged || blocks !== value.blocks ? createBlockState(blocks, maxWidth) : value;
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

/** Document range a rendered block widget replaces. */
export interface RenderedBlockSpan {
    readonly from: number;
    readonly to: number;
    /** Offset from `from` where click-to-edit places the cursor. */
    readonly editOffset: number;
}

/** Returns the replaced ranges of every block currently drawn as a widget, in document order. */
export function getRenderedBlockSpans(state: EditorState): readonly RenderedBlockSpan[] {
    const field = state.field(blockRenderingField, false);
    if (!field) {
        return [];
    }

    return field.blocks
        .filter((block) => block.rendered)
        .map((block) => ({ from: block.replaceFrom, to: block.replaceTo, editOffset: block.editOffset }));
}

export const blockRenderingExtension: Extension = blockRenderingField;
