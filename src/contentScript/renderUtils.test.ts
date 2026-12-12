import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';

import { dedentLines, extractFencedBlock, LruCache, rangeIntersectsSelection, type FencedBlock } from './renderUtils';
import { createJoplinMarkdownExtension } from './testing/joplinMarkdownMath';

describe('LruCache', () => {
    it('stores and retrieves values and evicts the least recently used entry', () => {
        const cache = new LruCache<string, number>(2);
        cache.set('a', 1);
        cache.set('b', 2);

        // Refresh 'a' so 'b' becomes least recently used.
        expect(cache.get('a')).toBe(1);

        cache.set('c', 3);
        expect(cache.get('b')).toBeUndefined();
        expect(cache.get('a')).toBe(1);
        expect(cache.get('c')).toBe(3);

        cache.clear();
        expect(cache.get('a')).toBeUndefined();
    });

    it('updates existing keys without exceeding capacity', () => {
        const cache = new LruCache<string, number>(2);
        cache.set('a', 1);
        cache.set('b', 2);
        cache.set('a', 10);

        expect(cache.get('a')).toBe(10);
        expect(cache.get('b')).toBe(2);
    });
});

describe('rangeIntersectsSelection', () => {
    it('detects inclusive boundary and interior cursor overlap', () => {
        expect(rangeIntersectsSelection(EditorSelection.single(10), 10, 20)).toBe(true);
        expect(rangeIntersectsSelection(EditorSelection.single(20), 10, 20)).toBe(true);
        expect(rangeIntersectsSelection(EditorSelection.single(15), 10, 20)).toBe(true);
        expect(rangeIntersectsSelection(EditorSelection.single(9), 10, 20)).toBe(false);
        expect(rangeIntersectsSelection(EditorSelection.single(21), 10, 20)).toBe(false);
    });

    it('detects overlap across multi-range selections', () => {
        const selection = EditorSelection.create([EditorSelection.cursor(0), EditorSelection.range(18, 25)]);
        expect(rangeIntersectsSelection(selection, 10, 20)).toBe(true);
    });
});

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
