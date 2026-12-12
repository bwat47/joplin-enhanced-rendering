import type { EditorState } from '@codemirror/state';
import type { SyntaxNodeRef } from '@lezer/common';

/** Extracted metadata for a closed top-level or indented fenced code block. */
export interface FencedBlock {
    language: 'mermaid' | 'abc';
    from: number;
    to: number;
    replaceFrom: number;
    replaceTo: number;
    editOffset: number;
    source: string;
}

// Matches the first whitespace-delimited token of a fenced code info string, e.g. `mermaid` in `mermaid title="Demo"`.
const INFO_LANGUAGE_PATTERN = /^\s*(\S+)/;

/**
 * Strips up to `indent` characters of leading indentation matching `prefix` from each line.
 * Used for fenced code blocks indented inside list items.
 *
 * Examples:
 * - `dedentLines('  A --> B\n  B --> C', '  ')` → `'A --> B\nB --> C'`
 * - `dedentLines('A --> B', '')` → `'A --> B'`
 */
// fallow-ignore-next-line test-only-export -- tested directly for fence indentation edge cases
export function dedentLines(text: string, prefix: string): string {
    if (prefix.length === 0) {
        return text;
    }

    return text
        .split('\n')
        .map((line) => (line.startsWith(prefix) ? line.slice(prefix.length) : line))
        .join('\n');
}

function getFenceChildren(node: SyntaxNodeRef): {
    info: { from: number; to: number } | null;
    openMark: { from: number; to: number } | null;
    closeMark: { from: number; to: number } | null;
} {
    let info: { from: number; to: number } | null = null;
    let openMark: { from: number; to: number } | null = null;
    let closeMark: { from: number; to: number } | null = null;

    for (let child = node.node.firstChild; child; child = child.nextSibling) {
        if (child.name === 'CodeInfo' && !info) {
            info = { from: child.from, to: child.to };
        } else if (child.name === 'CodeMark') {
            if (!openMark) {
                openMark = { from: child.from, to: child.to };
            } else {
                closeMark = { from: child.from, to: child.to };
            }
        }
    }

    return { info, openMark, closeMark };
}

/**
 * Extracts a closed Mermaid or ABC fence using the case-insensitive first info token.
 * Skips unsupported languages, unclosed fences, blockquoted fences, and empty blocks.
 */
export function extractFencedBlock(state: EditorState, node: SyntaxNodeRef): FencedBlock | null {
    if (node.name !== 'FencedCode') {
        return null;
    }

    const { info, openMark, closeMark } = getFenceChildren(node);
    if (!info || !openMark || !closeMark) {
        return null;
    }

    const language = INFO_LANGUAGE_PATTERN.exec(state.sliceDoc(info.from, info.to))?.[1]?.toLowerCase();
    if (language !== 'mermaid' && language !== 'abc') {
        return null;
    }

    const openLine = state.doc.lineAt(openMark.from);
    const closeLine = state.doc.lineAt(closeMark.from);
    const leadingText = state.sliceDoc(openLine.from, openMark.from);

    // Skip blockquoted or inline-prefixed fences (e.g. `> ```mermaid`) so replacing the lines
    // never drops or orphans leading Markdown container markers.
    if (leadingText.trim() !== '') {
        return null;
    }

    const bodyStart = openLine.to + 1;
    const bodyEnd = closeLine.from;
    if (bodyStart >= bodyEnd) {
        return null;
    }

    const rawBody = state.sliceDoc(bodyStart, bodyEnd).replace(/\n$/, '');
    const source = dedentLines(rawBody, leadingText);
    if (source.trim() === '') {
        return null;
    }

    return {
        language,
        from: node.from,
        to: node.to,
        replaceFrom: openLine.from,
        replaceTo: closeLine.to,
        editOffset: bodyStart - openLine.from,
        source,
    };
}
