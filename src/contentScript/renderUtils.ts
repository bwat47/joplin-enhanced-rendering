import type { EditorSelection, EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { SyntaxNodeRef } from '@lezer/common';

import { clearFrozenSelectionEffect } from './pointerRevealFreeze';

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
 * Capacity for caches of measured widget heights. Heights are small numbers, so these hold more
 * entries than the render caches and keep off-screen estimates for notes with many blocks.
 */
export const HEIGHT_CACHE_SIZE = 500;

/**
 * Small bounded LRU cache used to memoize rendered SVG/HTML outputs across editor updates.
 */
export class LruCache<K, V> {
    private readonly entries = new Map<K, V>();

    public constructor(private readonly maxEntries = 200) {}

    public get(key: K): V | undefined {
        const value = this.entries.get(key);
        if (value !== undefined) {
            this.entries.delete(key);
            this.entries.set(key, value);
        }
        return value;
    }

    /** Reads a value without refreshing its recency. */
    public peek(key: K): V | undefined {
        return this.entries.get(key);
    }

    public set(key: K, value: V): void {
        if (this.entries.has(key)) {
            this.entries.delete(key);
        } else if (this.entries.size >= this.maxEntries) {
            const oldestKey = this.entries.keys().next().value;
            if (oldestKey !== undefined) {
                this.entries.delete(oldestKey);
            }
        }
        this.entries.set(key, value);
    }

    public clear(): void {
        this.entries.clear();
    }
}

/**
 * Returns true if any range in `selection` touches or overlaps `[from, to]` (inclusive).
 */
export function rangeIntersectsSelection(selection: EditorSelection, from: number, to: number): boolean {
    for (const range of selection.ranges) {
        if (range.from <= to && range.to >= from) {
            return true;
        }
    }
    return false;
}

const CLICK_DRAG_THRESHOLD_PX = 5;

function isOnHorizontalScrollbar(element: HTMLElement, event: MouseEvent): boolean {
    if (element.scrollWidth <= element.clientWidth) {
        return false;
    }

    const rect = element.getBoundingClientRect();
    return event.clientY >= rect.top + element.clientTop + element.clientHeight;
}

/**
 * Moves the CodeMirror selection inside the widget's replaced document range when clicked,
 * causing the live-preview decoration to expand back into raw Markdown for editing.
 */
export function attachEditOnClick(element: HTMLElement, view: EditorView, editOffset: number): void {
    let pointerDownPoint: { x: number; y: number } | null = null;

    element.addEventListener('mousedown', (event: MouseEvent) => {
        if (event.button !== 0 || isOnHorizontalScrollbar(element, event)) {
            pointerDownPoint = null;
            return;
        }

        // Prevent native contenteditable caret placement and accidental SVG/KaTeX text selection
        // so the widget stays mounted until release and clicks land reliably at `editOffset`.
        event.preventDefault();
        pointerDownPoint = { x: event.clientX, y: event.clientY };
    });

    element.addEventListener('click', (event: MouseEvent) => {
        if (event.button !== 0 || isOnHorizontalScrollbar(element, event)) {
            return;
        }

        if (pointerDownPoint) {
            const dx = Math.abs(event.clientX - pointerDownPoint.x);
            const dy = Math.abs(event.clientY - pointerDownPoint.y);
            pointerDownPoint = null;
            if (dx > CLICK_DRAG_THRESHOLD_PX || dy > CLICK_DRAG_THRESHOLD_PX) {
                return;
            }
        }

        event.preventDefault();
        const basePos = view.posAtDOM(element);
        const anchor = Math.max(0, Math.min(basePos + editOffset, view.state.doc.length));
        view.dispatch({
            selection: { anchor },
            effects: clearFrozenSelectionEffect(),
            scrollIntoView: false,
        });
        view.focus();
    });
}

/**
 * Makes a read-only preview widget inert to left-button presses: the editor keeps its selection and
 * focus, and the browser does not place a caret or start a native selection inside the widget.
 */
export function attachPreviewPointerGuard(element: HTMLElement): void {
    element.addEventListener('mousedown', (event: MouseEvent) => {
        if (event.button === 0 && !isOnHorizontalScrollbar(element, event)) {
            event.preventDefault();
        }
    });
}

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
