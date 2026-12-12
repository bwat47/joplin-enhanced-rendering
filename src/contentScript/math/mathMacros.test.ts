import { EditorState } from '@codemirror/state';

import { createJoplinMarkdownExtension } from '../testing/joplinMarkdownMath';
import { getMathMacroScope, mathMacroExtension } from './mathMacros';

function createState(doc: string): EditorState {
    return EditorState.create({ doc, extensions: [createJoplinMarkdownExtension(), mathMacroExtension] });
}

describe('getMathMacroScope', () => {
    it('collects global definitions from earlier block and inline math in document order', () => {
        const doc = [
            '$$\\gdef\\R{\\mathbb{R}}$$',
            '',
            'Inline $\\global\\def\\N{\\mathbb{N}}$ and $x \\in \\R$.',
            '',
            '$$\n\\xdef\\Z{\\mathbb{Z}}\n$$',
            '',
            'End',
        ].join('\n');
        const state = createState(doc);

        expect(getMathMacroScope(state, 0).definitions).toEqual([]);
        expect(getMathMacroScope(state, doc.indexOf('$x')).definitions).toEqual([
            '\\gdef\\R{\\mathbb{R}}',
            '\\global\\def\\N{\\mathbb{N}}',
        ]);
        expect(getMathMacroScope(state, doc.length).definitions).toHaveLength(3);
    });

    it('excludes the defining expression from its own scope', () => {
        const doc = '$$\\gdef\\a{1}$$\n\n$$\\gdef\\b{2}$$';
        const state = createState(doc);
        const second = doc.lastIndexOf('$$\\gdef');

        expect(getMathMacroScope(state, second).definitions).toEqual(['\\gdef\\a{1}']);
    });

    it('ignores local definitions, lookalike commands, and math that KaTeX does not render', () => {
        const doc = [
            '$$\\def\\a{1} \\newcommand\\b{2} \\gdefault$$',
            '',
            '> $$\\gdef\\quoted{1}$$',
            '',
            '`$\\gdef\\code{1}$`',
            '',
            'End',
        ].join('\n');
        const state = createState(doc);

        expect(getMathMacroScope(state, doc.length)).toEqual({ key: '', definitions: [] });
    });

    it('updates when a definition is edited', () => {
        const doc = '$$\\gdef\\a{1}$$\n\nEnd';
        let state = createState(doc);
        const before = getMathMacroScope(state, doc.length);

        state = state.update({ changes: { from: doc.indexOf('1'), to: doc.indexOf('1') + 1, insert: '2' } }).state;
        const after = getMathMacroScope(state, state.doc.length);

        expect(after.definitions).toEqual(['\\gdef\\a{2}']);
        expect(after.key).not.toBe(before.key);
    });

    it('returns an empty scope without the field installed', () => {
        const state = EditorState.create({
            doc: '$$\\gdef\\a{1}$$\n\nEnd',
            extensions: [createJoplinMarkdownExtension()],
        });
        expect(getMathMacroScope(state, state.doc.length).definitions).toEqual([]);
    });
});
