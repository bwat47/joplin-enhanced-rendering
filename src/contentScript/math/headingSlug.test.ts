import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';

import { createJoplinMarkdownExtension } from '../testing/joplinMarkdownMath';
import { getHeadingTitle, isHeadingNode, slugifyHeading } from './headingSlug';

function headingTitles(doc: string): string[] {
    const state = EditorState.create({ doc, extensions: [createJoplinMarkdownExtension()] });
    const titles: string[] = [];
    ensureSyntaxTree(state, state.doc.length, 1000)!.iterate({
        enter(node) {
            if (isHeadingNode(node.name)) {
                titles.push(getHeadingTitle(state, node.node));
            }
        },
    });
    return titles;
}

describe('slugifyHeading', () => {
    it.each([
        ['The Pythagorean theorem', 'the-pythagorean-theorem'],
        ["What's new? (v2.0)", 'whats-new-v20'],
        ['snake_case - and ~more~', 'snake_case-and-~more~'],
        ['  Leading and   trailing  ', 'leading-and-trailing'],
        ['A — B', 'a-b'],
        ['Café Ｆｕｌｌ', 'café-full'],
        ['日本語、テスト。', '日本語-テスト'],
        ['Party 🎉 time', 'party-time'],
        ['!!!', ''],
    ])('slugifies %j as %j', (title, slug) => {
        expect(slugifyHeading(title)).toBe(slug);
    });
});

describe('getHeadingTitle', () => {
    it('keeps text and inline code but drops markup, link destinations, images, and math', () => {
        const [title] = headingTitles(
            '## The *Pythagorean* [theorem](https://example.com "Title") `a^2` ![alt](x.png) $a^2$ <b>bold</b> ##'
        );

        expect(slugifyHeading(title!)).toBe('the-pythagorean-theorem-a2-bold');
    });

    it('keeps autolink and escaped text', () => {
        const [title] = headingTitles(String.raw`# See <https://example.com> \_raw\_`);

        expect(slugifyHeading(title!)).toBe('see-httpsexamplecom-_raw_');
    });

    it('reads Setext headings and headings in blockquotes', () => {
        expect(headingTitles('Setext ~~title~~\n===\n\n> ### Quoted heading').map(slugifyHeading)).toEqual([
            'setext-title',
            'quoted-heading',
        ]);
    });
});
