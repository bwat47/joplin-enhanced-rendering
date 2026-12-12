import { EditorState } from '@codemirror/state';

import { createJoplinMarkdownExtension } from '../testing/joplinMarkdownMath';
import { findFragmentTarget } from './fragmentNavigation';
import { mathMacroExtension } from './mathMacros';
import { clearMathRenderCache } from './mathRenderer';

function targetLine(doc: string, id: string): string | null {
    const state = EditorState.create({ doc, extensions: [createJoplinMarkdownExtension(), mathMacroExtension] });
    const pos = findFragmentTarget(state, id);
    return pos === null ? null : state.doc.lineAt(pos).text;
}

const EQTAG = String.raw`$\gdef\eqtag#1{\tag{\htmlId{#1}{\text{#1}}}}$`;

describe('findFragmentTarget', () => {
    beforeEach(() => {
        clearMathRenderCache();
    });

    it('finds headings by their Joplin anchor', () => {
        const doc = 'Intro\n\n## The *Pythagorean* theorem\n\nText';

        expect(targetLine(doc, 'the-pythagorean-theorem')).toBe('## The *Pythagorean* theorem');
    });

    it('matches anchors case-sensitively, like getElementById', () => {
        expect(targetLine('# Intro', 'Intro')).toBeNull();
        expect(targetLine('# Intro', 'intro')).toBe('# Intro');
    });

    it('de-duplicates repeated headings with -2, -3, ...', () => {
        const doc = '# Notes\n\n# Notes\n\n# Notes\n\n# Notes 2';
        const state = EditorState.create({ doc, extensions: [createJoplinMarkdownExtension()] });

        expect(state.doc.lineAt(findFragmentTarget(state, 'notes')!).number).toBe(1);
        expect(state.doc.lineAt(findFragmentTarget(state, 'notes-2')!).number).toBe(3);
        expect(state.doc.lineAt(findFragmentTarget(state, 'notes-3')!).number).toBe(5);
        // The literal "Notes 2" heading collides with the generated slug, so it gets the next free one.
        expect(state.doc.lineAt(findFragmentTarget(state, 'notes-2-2')!).number).toBe(7);
    });

    it('finds display math by its \\htmlId, including through shared macros', () => {
        const doc = [EQTAG, '', '$$', String.raw`\eqtag{udq} x^2 + y^2`, '$$', '', 'After'].join('\n');

        expect(targetLine(doc, 'udq')).toBe('$$');
    });

    it('finds inline math by its \\htmlId', () => {
        const doc = String.raw`Some text $\htmlId{inline-x}{x}$ here`;

        expect(targetLine(doc, 'inline-x')).toBe(doc);
    });

    it('returns the first target in document order', () => {
        const doc = ['$$', String.raw`\htmlId{intro}{x}`, '$$', '', '# Intro'].join('\n');

        expect(targetLine(doc, 'intro')).toBe('$$');
    });

    it('gives headings with an empty title no anchor', () => {
        const doc = '# $x$\n\n# ?';

        expect(targetLine(doc, '')).toBeNull();
    });

    it('returns null when nothing matches', () => {
        expect(targetLine(`# Intro\n\n${EQTAG}\n\n$$\n\\eqtag{a} x\n$$`, 'missing')).toBeNull();
    });
});
