import { syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';

import { createJoplinMarkdownExtension } from '../testing/joplinMarkdownMath';
import { extractBlockMath, extractInlineMath, type MathExpression } from './mathExtraction';

function collectMath(doc: string): { inline: MathExpression[]; block: MathExpression[] } {
    const state = EditorState.create({
        doc,
        extensions: [createJoplinMarkdownExtension()],
    });
    const inline: MathExpression[] = [];
    const block: MathExpression[] = [];
    syntaxTree(state).iterate({
        enter(node) {
            const inlineExpr = extractInlineMath(state, node);
            if (inlineExpr) {
                inline.push(inlineExpr);
            }
            const blockExpr = extractBlockMath(state, node);
            if (blockExpr) {
                block.push(blockExpr);
            }
        },
    });
    return { inline, block };
}

describe('extractInlineMath & extractBlockMath', () => {
    it('extracts inline math expressions and ignores inline code and escaped dollars', () => {
        const doc = 'Energy $E = mc^2$, code `$x$`, escaped \\$5 and $a + b$.';
        const { inline, block } = collectMath(doc);

        expect(block).toEqual([]);
        expect(inline.map((item) => item.tex)).toEqual(['E = mc^2', 'a + b']);
        expect(inline.every((item) => !item.displayMode)).toBe(true);
    });

    it('extracts multi-line and single-line display block math', () => {
        const doc = 'Before\n\n$$\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n$$\n\n$$a^2 + b^2 = c^2$$\n\nAfter';
        const { inline, block } = collectMath(doc);

        expect(inline).toEqual([]);
        expect(block).toHaveLength(2);
        expect(block[0]?.tex).toBe('\\int_0^1 x^2\\,dx = \\frac{1}{3}');
        expect(block[1]?.tex).toBe('a^2 + b^2 = c^2');
        expect(block.every((item) => item.displayMode)).toBe(true);
    });

    it('ignores unclosed, empty, and blockquoted block math', () => {
        const cases = ['$$\nx + 1', '$$   $$', '> $$\n> x + 1\n> $$'];
        for (const doc of cases) {
            expect(collectMath(doc).block).toEqual([]);
        }
    });
});
