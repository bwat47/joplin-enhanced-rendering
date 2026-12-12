import type { EditorState } from '@codemirror/state';
import type { SyntaxNodeRef } from '@lezer/common';

export interface MathExpression {
    from: number;
    to: number;
    replaceFrom: number;
    replaceTo: number;
    editOffset: number;
    tex: string;
    displayMode: boolean;
}

const INLINE_MATH_NODE = 'InlineMath';
const BLOCK_MATH_NODE = 'BlockMath';

/** Returns true if `name` is Joplin's Lezer `InlineMath` or `BlockMath` node. */
export function isMathNode(name: string): boolean {
    return name === INLINE_MATH_NODE || name === BLOCK_MATH_NODE;
}

/**
 * Extracts either an inline `$...$` or display `$$...$$` expression from a Lezer math node.
 */
export function extractMath(state: EditorState, node: SyntaxNodeRef): MathExpression | null {
    if (node.name === INLINE_MATH_NODE) {
        return extractInlineMath(state, node);
    }
    if (node.name === BLOCK_MATH_NODE) {
        return extractBlockMath(state, node);
    }
    return null;
}

/**
 * Extracts a single-line `$...$` expression from Joplin's Lezer `InlineMath` node.
 */
export function extractInlineMath(state: EditorState, node: SyntaxNodeRef): MathExpression | null {
    if (node.name !== INLINE_MATH_NODE || node.to - node.from < 3) {
        return null;
    }

    const startLine = state.doc.lineAt(node.from);
    const endLine = state.doc.lineAt(node.to);
    if (startLine.number !== endLine.number) {
        return null;
    }

    const raw = state.sliceDoc(node.from, node.to);
    if (!raw.startsWith('$') || !raw.endsWith('$')) {
        return null;
    }

    const tex = raw.slice(1, -1);
    if (tex.trim() === '') {
        return null;
    }

    return {
        from: node.from,
        to: node.to,
        replaceFrom: node.from,
        replaceTo: node.to,
        editOffset: 1,
        tex,
        displayMode: false,
    };
}

/**
 * Extracts a closed `$$...$$` expression from Joplin's Lezer `BlockMath` node.
 * Skips unclosed blocks (which Joplin extends to EOF) and blockquoted math (`> $$`).
 */
export function extractBlockMath(state: EditorState, node: SyntaxNodeRef): MathExpression | null {
    if (node.name !== BLOCK_MATH_NODE || node.to - node.from < 4) {
        return null;
    }

    const raw = state.sliceDoc(node.from, node.to);
    if (!raw.startsWith('$$') || !raw.endsWith('$$')) {
        return null;
    }

    const openLine = state.doc.lineAt(node.from);
    const closeLine = state.doc.lineAt(node.to);
    const textBefore = state.sliceDoc(openLine.from, node.from);
    const textAfter = state.sliceDoc(node.to, closeLine.to);

    if (textBefore.trim() !== '' || textAfter.trim() !== '') {
        return null;
    }

    const tex = raw.slice(2, -2).trim();
    if (tex === '') {
        return null;
    }

    const editOffset =
        openLine.number === closeLine.number ? node.from - openLine.from + 2 : openLine.to + 1 - openLine.from;

    return {
        from: node.from,
        to: node.to,
        replaceFrom: openLine.from,
        replaceTo: closeLine.to,
        editOffset,
        tex,
        displayMode: true,
    };
}
