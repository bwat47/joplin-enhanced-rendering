import type { EditorState } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';

/**
 * Matches Lezer Markdown heading nodes: `ATXHeading1`-`ATXHeading6` and `SetextHeading1`-`SetextHeading2`.
 */
const HEADING_NODE_PATTERN = /^(?:ATXHeading[1-6]|SetextHeading[12])$/;

/**
 * Nodes inside a heading whose source text isn't part of its title. Nodes whose names end in
 * `Mark` (`HeaderMark`, `EmphasisMark`, `CodeMark`, `LinkMark`, ...) are skipped too. `Entity` is
 * skipped rather than decoded: only numeric entities can decode to the ASCII letters and digits
 * that fragment links can target.
 */
const SKIPPED_TITLE_NODES = new Set([
    'Comment',
    'Entity',
    'HTMLTag',
    'Image',
    'InlineMath',
    'LinkLabel',
    'LinkTitle',
    'ProcessingInstruction',
]);

/**
 * Characters fork-uslug keeps: Unicode letters, numbers, and marks, plus `_`, `~`, and `-`.
 *
 * Examples: `a`, `É`, `7`, `中`, `_` match; `!`, `.`, `:`, `*` do not.
 */
const KEPT_SLUG_CHARACTER = /^[\p{L}\p{N}\p{M}_~-]$/u;

/**
 * Characters fork-uslug turns into spaces: Unicode separators and CJK ideographic punctuation.
 *
 * Examples: ` `, U+00A0, U+3000 (ideographic space), U+3001 `、`, and U+3002 `。` match.
 */
const SPACE_SLUG_CHARACTER = /^[\p{Z}\u3000-\u3002]$/u;

export function isHeadingNode(name: string): boolean {
    return HEADING_NODE_PATTERN.test(name);
}

function isSkippedTitleNode(node: SyntaxNode): boolean {
    if (SKIPPED_TITLE_NODES.has(node.name) || node.name.endsWith('Mark')) {
        return true;
    }
    // Link destinations aren't title text, but autolinks (`<https://...>`) and bare URLs are.
    return node.name === 'URL' && node.parent?.name === 'Link';
}

function appendTitleText(state: EditorState, parent: SyntaxNode, parts: string[]): void {
    let pos = parent.from;
    for (let child = parent.firstChild; child; child = child.nextSibling) {
        parts.push(state.sliceDoc(pos, child.from));
        if (!isSkippedTitleNode(child)) {
            appendTitleText(state, child, parts);
        }
        pos = child.to;
    }
    parts.push(state.sliceDoc(pos, parent.to));
}

/**
 * Returns a heading's title as Joplin's viewer sees it when generating the heading's anchor.
 * markdown-it-anchor joins the heading's `text` and `code_inline` tokens, so markup characters,
 * link destinations, images, inline math, and HTML tags are left out.
 *
 * Example: `## The *Pythagorean* [theorem](https://example.com) $a^2$` → `The Pythagorean theorem `
 * (plus the leading space after `##`).
 */
export function getHeadingTitle(state: EditorState, heading: SyntaxNode): string {
    const parts: string[] = [];
    appendTitleText(state, heading, parts);
    return parts.join('');
}

/**
 * Slugifies a heading title like `@joplin/fork-uslug`, which Joplin's viewer uses for heading
 * anchors: NFKC-normalizes the title, keeps letters, numbers, marks, `_`, `~`, and `-`, turns
 * separators into spaces, drops everything else, joins words with `-`, and lowercases.
 * Unlike fork-uslug, emoji are dropped rather than replaced by their names.
 *
 * Examples: `The Pythagorean theorem` → `the-pythagorean-theorem`; `What's new? (v2.0)` →
 * `whats-new-v20`; `snake_case - and more` → `snake_case-and-more`.
 */
export function slugifyHeading(title: string): string {
    let slug = '';
    // Iterates UTF-16 code units like fork-uslug, so astral characters (e.g. emoji) are dropped.
    for (const char of title.normalize('NFKC').split('')) {
        if (KEPT_SLUG_CHARACTER.test(char)) {
            slug += char;
        } else if (SPACE_SLUG_CHARACTER.test(char)) {
            slug += ' ';
        }
    }

    return slug
        .replace(/^\s+|\s+$/g, '')
        .replace(/[\s-]+/g, '-')
        .toLowerCase();
}
