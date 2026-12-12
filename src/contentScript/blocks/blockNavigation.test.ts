import { ensureSyntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState, type Extension, type TransactionSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

import { clearFrozenSelectionEffect, pointerRevealFreezeExtension } from '../shared/pointerRevealFreeze';
import { createJoplinMarkdownExtension } from '../testing/joplinMarkdownMath';
import { blockNavigationFilter } from './blockNavigation';
import { blockRenderingExtension } from './blockRenderingField';

const MERMAID = '```mermaid\nflowchart LR\n  A --> B\n```';
const MATH = '$$\nE = mc^2\n$$';

const DEFAULT_EXTENSIONS = [pointerRevealFreezeExtension, blockRenderingExtension, blockNavigationFilter];

function createState(doc: string, anchor = 0, extensions: Extension[] = DEFAULT_EXTENSIONS): EditorState {
    const state = EditorState.create({
        doc,
        selection: { anchor },
        extensions: [createJoplinMarkdownExtension(), ...extensions],
    });
    ensureSyntaxTree(state, doc.length, 5000);
    return state.update({}).state;
}

/** Moves the caret vertically to `pos` as vertical cursor motion does, with a goal column. */
function moveVerticallyToPos(state: EditorState, pos: number, userEvent = 'select'): number {
    return state.update({
        selection: EditorSelection.create([EditorSelection.cursor(pos, 0, undefined, 0)]),
        userEvent,
    }).state.selection.main.head;
}

/** Moves the caret to the start of `line` as vertical cursor motion does, with a goal column. */
function moveVertically(state: EditorState, line: number, userEvent = 'select'): number {
    return moveVerticallyToPos(state, state.doc.line(line).from, userEvent);
}

describe('blockNavigationFilter', () => {
    describe('vertical navigation', () => {
        // Line 1: Top, lines 2-5: Mermaid, line 6: Middle, lines 7-9: math, line 10: Bottom.
        const doc = `Top\n${MERMAID}\nMiddle\n${MATH}\nBottom`;
        const mermaidFrom = doc.indexOf(MERMAID);
        const mathTo = doc.indexOf(MATH) + MATH.length;

        it('enters a block from above at its start instead of skipping it', () => {
            expect(moveVertically(createState(doc, 0), 6)).toBe(mermaidFrom);
        });

        it('enters a block from below at its end instead of skipping it', () => {
            const bottom = doc.indexOf('Bottom');
            expect(moveVertically(createState(doc, bottom), 6)).toBe(mathTo);
        });

        it('leaves moves that land inside a block instead of past it alone', () => {
            const top = createState(doc, 0);
            expect(moveVertically(top, 4)).toBe(top.doc.line(4).from);

            const middle = createState(doc, doc.indexOf('Middle'));
            expect(moveVertically(middle, 3)).toBe(middle.doc.line(3).from);
        });

        it('leaves pointer, programmatic, and goal-column-free selections alone', () => {
            const state = createState(doc, 0);
            const middle = state.doc.line(6).from;

            expect(moveVertically(state, 6, 'select.pointer')).toBe(middle);
            expect(state.update({ selection: { anchor: middle } }).state.selection.main.head).toBe(middle);
            expect(state.update({ selection: { anchor: middle }, userEvent: 'select' }).state.selection.main.head).toBe(
                middle
            );
        });

        it('leaves multi-range and non-empty selections alone', () => {
            const state = createState(doc, 0, [EditorState.allowMultipleSelections.of(true), ...DEFAULT_EXTENSIONS]);
            const middle = state.doc.line(6).from;

            const twoCarets = state.update({
                selection: EditorSelection.create([EditorSelection.cursor(0), EditorSelection.cursor(1)]),
            }).state;
            expect(moveVertically(twoCarets, 6)).toBe(middle);

            const range = state.update({ selection: EditorSelection.range(0, 2) }).state;
            expect(moveVertically(range, 6)).toBe(middle);
        });

        it('does nothing without the block rendering field', () => {
            const state = createState(doc, 0, [blockNavigationFilter]);
            expect(moveVertically(state, 6)).toBe(state.doc.line(6).from);
        });
    });

    describe('adjacent blocks', () => {
        // Line 1: Top, lines 2-5: Mermaid, lines 6-8: math, line 9: Bottom.
        const doc = `Top\n${MERMAID}\n${MATH}\nBottom`;

        it('enters the first block of a run when moving down past all of it', () => {
            expect(moveVertically(createState(doc, 0), 9)).toBe(doc.indexOf(MERMAID));
        });

        it('enters the last block of a run when moving up past all of it', () => {
            expect(moveVertically(createState(doc, doc.indexOf('Bottom')), 1)).toBe(doc.indexOf(MATH) + MATH.length);
        });

        it('leaves a move that stops between blocks of the run alone', () => {
            const state = createState(doc, 0);
            expect(moveVertically(state, 6)).toBe(state.doc.line(6).from);
        });
    });

    describe('document boundaries', () => {
        it('enters a final block at its start when moving down to document end', () => {
            const doc = `Top\n${MERMAID}`;
            const state = createState(doc, 0);
            expect(moveVerticallyToPos(state, doc.length)).toBe(doc.indexOf(MERMAID));
        });

        it('enters the first block of a final adjacent run when moving down to document end', () => {
            const doc = `Top\n${MERMAID}\n${MATH}`;
            const state = createState(doc, 0);
            expect(moveVerticallyToPos(state, doc.length)).toBe(doc.indexOf(MERMAID));
        });

        it('leaves a move landing on the final closing line before document end alone', () => {
            const doc = `Top\n${MERMAID}`;
            const state = createState(doc, 0);
            const closingLineStart = state.doc.line(state.doc.lines).from;
            expect(moveVerticallyToPos(state, closingLineStart)).toBe(closingLineStart);
        });

        it('enters a leading block at its end when moving up to document start', () => {
            const doc = `${MERMAID}\nBottom`;
            const state = createState(doc, doc.indexOf('Bottom'));
            expect(moveVerticallyToPos(state, 0)).toBe(MERMAID.length);
        });

        it('enters the last block of a leading adjacent run when moving up to document start', () => {
            const doc = `${MERMAID}\n${MATH}\nBottom`;
            const state = createState(doc, doc.indexOf('Bottom'));
            expect(moveVerticallyToPos(state, 0)).toBe(doc.indexOf(MATH) + MATH.length);
        });

        it('leaves a move landing on the leading opening line after document start alone', () => {
            const doc = `${MERMAID}\nBottom`;
            const state = createState(doc, doc.indexOf('Bottom'));
            expect(moveVerticallyToPos(state, 1)).toBe(1);
        });
    });

    describe('boundary click', () => {
        const doc = `Top\n${MERMAID}\nMiddle\n${MATH}\nBottom`;
        const mermaidFrom = doc.indexOf(MERMAID);
        const mermaidTo = mermaidFrom + MERMAID.length;
        const mermaidBody = doc.indexOf('flowchart LR');
        const mathFrom = doc.indexOf(MATH);
        const mathTo = mathFrom + MATH.length;
        const mathBody = doc.indexOf('E = mc^2');

        function releaseFrozenSelection(
            pointerSelection: EditorSelection,
            releaseSpec: TransactionSpec = { effects: clearFrozenSelectionEffect() },
            extensions: Extension[] = DEFAULT_EXTENSIONS
        ): EditorSelection {
            const view = new EditorView({ state: createState(doc, 0, extensions) });
            try {
                view.dom.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, buttons: 1 }));
                view.dispatch({ selection: pointerSelection, userEvent: 'select.pointer' });
                view.dispatch(releaseSpec);
                return view.state.selection;
            } finally {
                view.destroy();
            }
        }

        it('redirects a collapsed cursor on a block opening or closing boundary to its first source line', () => {
            expect(releaseFrozenSelection(EditorSelection.single(mermaidFrom)).main.head).toBe(mermaidBody);
            expect(releaseFrozenSelection(EditorSelection.single(mermaidTo)).main.head).toBe(mermaidBody);
            expect(releaseFrozenSelection(EditorSelection.single(mathFrom)).main.head).toBe(mathBody);
            expect(releaseFrozenSelection(EditorSelection.single(mathTo)).main.head).toBe(mathBody);
        });

        it('leaves non-empty and multi-range selections on a boundary alone', () => {
            const nonEmpty = EditorSelection.single(0, mermaidFrom);
            expect(releaseFrozenSelection(nonEmpty).eq(nonEmpty)).toBe(true);

            const multiCaret = EditorSelection.create([EditorSelection.cursor(0), EditorSelection.cursor(mermaidFrom)]);
            const result = releaseFrozenSelection(multiCaret, undefined, [
                EditorState.allowMultipleSelections.of(true),
                ...DEFAULT_EXTENSIONS,
            ]);
            expect(result.eq(multiCaret)).toBe(true);
        });

        it('leaves non-release transactions and releases with an explicit selection alone', () => {
            expect(releaseFrozenSelection(EditorSelection.single(mermaidFrom), {}).main.head).toBe(mermaidFrom);
            expect(
                releaseFrozenSelection(EditorSelection.single(mermaidFrom), {
                    selection: EditorSelection.cursor(mermaidFrom),
                    effects: clearFrozenSelectionEffect(),
                }).main.head
            ).toBe(mermaidFrom);

            const unfrozen = createState(doc, mermaidFrom).update({ effects: clearFrozenSelectionEffect() }).state;
            expect(unfrozen.selection.main.head).toBe(mermaidFrom);
        });
    });
});
