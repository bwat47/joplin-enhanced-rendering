import { syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';

import { createJoplinMarkdownExtension } from '../testing/joplinMarkdownMath';
import { dedentLines, extractFencedBlock, type FencedBlock } from './fencedBlock';

describe('dedentLines', () => {
    it('strips a matching leading prefix from each line', () => {
        expect(dedentLines('  A --> B\n  B --> C\nC --> D', '  ')).toBe('A --> B\nB --> C\nC --> D');
        expect(dedentLines('A --> B', '')).toBe('A --> B');
    });
});

describe('extractFencedBlock', () => {
    function collectFences(doc: string): FencedBlock[] {
        const state = EditorState.create({ doc, extensions: [createJoplinMarkdownExtension()] });
        const blocks: FencedBlock[] = [];
        syntaxTree(state).iterate({
            enter(node) {
                const block = extractFencedBlock(state, node);
                if (block) {
                    blocks.push(block);
                }
            },
        });
        return blocks;
    }

    it('identifies both languages in document order and skips unrelated fences', () => {
        const abc = '```ABC\nX:1\nK:C\nCDEF|\n```';
        const mermaid = '~~~MERMAID title="Flow"\nflowchart LR\n  A --> B\n~~~';
        const doc = ['Intro', abc, '```js\nconst x = 1;\n```', mermaid, 'Outro'].join('\n\n');
        const blocks = collectFences(doc);

        expect(blocks).toMatchObject([
            { language: 'abc', source: 'X:1\nK:C\nCDEF|', editOffset: '```ABC\n'.length },
            { language: 'mermaid', source: 'flowchart LR\n  A --> B', editOffset: '~~~MERMAID title="Flow"\n'.length },
        ]);
        expect(blocks.map(({ replaceFrom, replaceTo }) => doc.slice(replaceFrom, replaceTo))).toEqual([abc, mermaid]);
    });

    describe.each(['mermaid', 'abc'])('%s', (language) => {
        const opener = '```' + language;

        it('dedents list items while preserving relative indentation', () => {
            const doc = ['- Item', '', '  ' + opener, '  first', '    second', '  ```'].join('\n');
            expect(collectFences(doc)).toMatchObject([{ language, source: 'first\n  second' }]);
        });

        it('skips unclosed, empty, and blockquoted fences', () => {
            expect(collectFences(opener + '\nbody')).toEqual([]);
            expect(collectFences(opener + '\n\n```')).toEqual([]);
            expect(collectFences(opener + '\n   \n```')).toEqual([]);
            expect(collectFences('> ' + opener + '\n> body\n> ```')).toEqual([]);
        });
    });
});
