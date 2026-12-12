import {
    EditorSelection,
    EditorState,
    type Extension,
    type Text,
    type Transaction,
    type TransactionSpec,
} from '@codemirror/state';

import { isReleasingFrozenSelection } from '../shared/pointerRevealFreeze';
import { getRenderedBlockSpans, type RenderedBlockSpan } from './blockRenderingField';

interface BlockLineSpan extends RenderedBlockSpan {
    readonly startLine: number;
    readonly endLine: number;
}

function collectBlockLineSpans(doc: Text, blocks: readonly RenderedBlockSpan[]): BlockLineSpan[] {
    return blocks.map((block) => ({
        ...block,
        startLine: doc.lineAt(block.from).number,
        endLine: doc.lineAt(block.to).number,
    }));
}

/**
 * Moving down from `oldLine` skips the run of adjacent blocks starting on the next line when it
 * lands on the line after the run (or at document end when the run ends the document); the cursor
 * then enters the run's first block at its start.
 */
function findDownwardEntryPos(
    spans: readonly BlockLineSpan[],
    oldLine: number,
    newLine: number,
    atDocEnd: boolean
): number | null {
    const firstIndex = spans.findIndex((span) => span.startLine === oldLine + 1);
    if (firstIndex === -1) {
        return null;
    }

    const first = spans[firstIndex]!;
    let endLine = first.endLine;
    for (let i = firstIndex + 1; i < spans.length && spans[i]!.startLine === endLine + 1; i++) {
        endLine = spans[i]!.endLine;
    }

    // With no line after the run, ArrowDown lands at the end of the closing fence.
    return newLine === endLine + 1 || (atDocEnd && newLine === endLine) ? first.from : null;
}

/** Mirror of {@link findDownwardEntryPos}: enters the run's last block at its end. */
function findUpwardEntryPos(
    spans: readonly BlockLineSpan[],
    oldLine: number,
    newLine: number,
    atDocStart: boolean
): number | null {
    const lastIndex = spans.findIndex((span) => span.endLine === oldLine - 1);
    if (lastIndex === -1) {
        return null;
    }

    const last = spans[lastIndex]!;
    let startLine = last.startLine;
    for (let i = lastIndex - 1; i >= 0 && spans[i]!.endLine === startLine - 1; i--) {
        startLine = spans[i]!.startLine;
    }

    // With no line before the run, ArrowUp lands at the start of the opening fence.
    return newLine === startLine - 1 || (atDocStart && newLine === startLine) ? last.to : null;
}

function findBoundaryClickEditPos(
    blocks: readonly RenderedBlockSpan[],
    cursorPos: number,
    docLength: number
): number | null {
    for (const block of blocks) {
        if ((cursorPos === block.from || cursorPos === block.to) && block.editOffset > 0) {
            return Math.min(block.from + block.editOffset, docLength);
        }
    }
    return null;
}

/**
 * When a pointer click releases the reveal freeze with the cursor on a block's boundary (e.g. a
 * click in the side margin next to a block), moves the cursor to the block's first source line.
 */
function redirectBlockBoundaryClick(transaction: Transaction): TransactionSpec | readonly TransactionSpec[] | null {
    if (transaction.docChanged || transaction.selection || !isReleasingFrozenSelection(transaction)) {
        return null;
    }

    const selection = transaction.startState.selection;
    if (selection.ranges.length !== 1 || !selection.main.empty) {
        return null;
    }

    const editPos = findBoundaryClickEditPos(
        getRenderedBlockSpans(transaction.startState),
        selection.main.head,
        transaction.startState.doc.length
    );
    if (editPos === null) {
        return null;
    }

    return [transaction, { selection: EditorSelection.cursor(editPos) }];
}

/**
 * When keyboard vertical movement (ArrowDown/ArrowUp, Vim j/k) jumps a caret over rendered
 * blocks, redirects it into the nearest skipped block.
 */
function redirectSkippedBlockSelection(transaction: Transaction): TransactionSpec | readonly TransactionSpec[] {
    if (
        transaction.docChanged ||
        !transaction.selection ||
        !transaction.isUserEvent('select') ||
        transaction.isUserEvent('select.pointer')
    ) {
        return transaction;
    }

    const oldSelection = transaction.startState.selection;
    const newSelection = transaction.selection;
    if (
        oldSelection.ranges.length !== 1 ||
        newSelection.ranges.length !== 1 ||
        !oldSelection.main.empty ||
        !newSelection.main.empty ||
        newSelection.main.goalColumn === undefined
    ) {
        return transaction;
    }

    const doc = transaction.startState.doc;
    const oldLine = doc.lineAt(oldSelection.main.head).number;
    const newLine = doc.lineAt(newSelection.main.head).number;
    if (Math.abs(newLine - oldLine) <= 1) {
        return transaction;
    }

    const spans = collectBlockLineSpans(doc, getRenderedBlockSpans(transaction.startState));
    const entryPos =
        newLine > oldLine
            ? findDownwardEntryPos(spans, oldLine, newLine, newSelection.main.head === doc.length)
            : findUpwardEntryPos(spans, oldLine, newLine, newSelection.main.head === 0);
    if (entryPos === null) {
        return transaction;
    }

    return [transaction, { selection: EditorSelection.cursor(entryPos) }];
}

/**
 * Lets the cursor enter rendered blocks, which are otherwise atomic `block: true` widgets:
 * - Keyboard vertical movement that would skip a block enters it,
 *   so it expands into raw Markdown for editing.
 * - A pointer click that leaves the cursor on a block's boundary moves it to the block's
 *   first source line.
 *
 * Reads the blocks rendered in the start state, so it must come after `blockRenderingExtension`
 * and `pointerRevealFreezeExtension`.
 */
export const blockNavigationFilter: Extension = EditorState.transactionFilter.of(
    (transaction) => redirectBlockBoundaryClick(transaction) ?? redirectSkippedBlockSelection(transaction)
);
