import { StateEffect, StateField, type EditorState, type Extension, type Transaction } from '@codemirror/state';
import { ViewPlugin, type EditorView, type PluginValue } from '@codemirror/view';

import { BLOCK_BORDER_WIDTH_PX, BLOCK_HORIZONTAL_PADDING_PX } from './blockStyle';

const WIDTH_BUCKET_STEP_PX = 64;
const MIN_BLOCK_WIDTH_PX = 256;
const BLOCK_HORIZONTAL_CHROME_PX = 2 * (BLOCK_HORIZONTAL_PADDING_PX + BLOCK_BORDER_WIDTH_PX);
const RESIZE_DEBOUNCE_MS = 150;
/**
 * Extra width required above a larger bucket before growing into it. Exceeds classic scrollbar
 * widths (~17px), so a re-render that toggles the vertical scrollbar cannot flip buckets back and forth.
 */
const GROW_HYSTERESIS_PX = 24;

/**
 * Sets the active block width bucket. Dispatched by the width plugin after measuring; exported so
 * state-only tests can drive width changes without a mounted view.
 */
// fallow-ignore-next-line test-only-export -- state-only tests drive width changes without a mounted view
export const setBlockMaxWidthEffect = StateEffect.define<number | null>();

let lastKnownWidthBucket: number | null = null;

/**
 * Quantizes an available editor content width (in CSS pixels) down to a coarse bucket
 * for block layout and height estimation (Pele's `maxWidth` and ABC scaled height estimates).
 * Returns `null` when width cannot be measured yet.
 *
 * When `currentBucket` is given, growing into a larger bucket requires `GROW_HYSTERESIS_PX` of
 * headroom above it; shrinking applies immediately so rendered blocks never exceed the available width.
 * For example, with a current bucket of 640, an inner width of 720 stays at 640 (only 16px above
 * 704), while 728 grows to 704.
 */
// fallow-ignore-next-line test-only-export -- pure bucket/hysteresis logic is tested directly; edge cases are impractical through the resize plugin
export function quantizeBlockWidth(contentWidth: number, currentBucket: number | null = null): number | null {
    if (!Number.isFinite(contentWidth) || contentWidth <= 0) {
        return null;
    }

    const innerWidth = contentWidth - BLOCK_HORIZONTAL_CHROME_PX;
    if (innerWidth <= 0) {
        return MIN_BLOCK_WIDTH_PX;
    }

    const bucket = Math.max(MIN_BLOCK_WIDTH_PX, Math.floor(innerWidth / WIDTH_BUCKET_STEP_PX) * WIDTH_BUCKET_STEP_PX);
    // `bucket > currentBucket` implies `bucket` is above the floor, so the step below is still valid.
    if (currentBucket !== null && bucket > currentBucket && innerWidth - bucket < GROW_HYSTERESIS_PX) {
        return bucket - WIDTH_BUCKET_STEP_PX;
    }

    return bucket;
}

/**
 * Resets the module-level width bucket seed (useful in tests).
 */
// fallow-ignore-next-line test-only-export -- tests reset the module-level width seed between cases
export function resetLastKnownBlockWidth(): void {
    lastKnownWidthBucket = null;
}

function updateBlockMaxWidth(value: number | null, transaction: Transaction): number | null {
    for (const effect of transaction.effects) {
        if (effect.is(setBlockMaxWidthEffect)) {
            return effect.value;
        }
    }

    return value;
}

const blockWidthField = StateField.define<number | null>({
    create: (): number | null => lastKnownWidthBucket,
    update: updateBlockMaxWidth,
});

/**
 * Returns the active quantized `maxWidth` bucket for rendered blocks, or `null` if unmeasured.
 */
export function getBlockMaxWidth(state: EditorState): number | null {
    return state.field(blockWidthField, false) ?? null;
}

/**
 * Returns true if the active block width bucket changed between `startState` and `nextState`.
 */
export function hasBlockMaxWidthChanged(startState: EditorState, nextState: EditorState): boolean {
    return getBlockMaxWidth(startState) !== getBlockMaxWidth(nextState);
}

function measureHorizontalPadding(element: HTMLElement): number {
    const win = element.ownerDocument.defaultView;
    const style = win?.getComputedStyle(element);
    return (parseFloat(style?.paddingLeft ?? '') || 0) + (parseFloat(style?.paddingRight ?? '') || 0);
}

function measureScrollViewportWidth(scrollDOM: HTMLElement): number {
    const clientWidth = scrollDOM.clientWidth;
    if (clientWidth <= 0) {
        return 0;
    }

    const gutters = scrollDOM.querySelector<HTMLElement>('.cm-gutters');
    const guttersWidth = gutters?.offsetWidth ?? 0;
    return Math.max(0, clientWidth - guttersWidth);
}

function measureEditorAvailableWidth(view: EditorView): number {
    const contentWidth = view.contentDOM.clientWidth;
    const viewportWidth = measureScrollViewportWidth(view.scrollDOM);
    const outerWidth =
        contentWidth > 0 && viewportWidth > 0
            ? // `.cm-content` expands past `.cm-scroller` when wide diagrams or unwrapped lines overflow,
              // while centered editor themes can make `.cm-content` narrower than `.cm-scroller`.
              Math.min(contentWidth, viewportWidth)
            : Math.max(contentWidth, viewportWidth);

    if (outerWidth <= 0) {
        return 0;
    }

    return Math.max(0, outerWidth - measureHorizontalPadding(view.contentDOM));
}

class BlockWidthPlugin implements PluginValue {
    private destroyed = false;

    private hasMeasured = false;

    private pendingBucket: number | null = null;

    private debounceTimer: ReturnType<typeof setTimeout> | null = null;

    private readonly resizeObserver: ResizeObserver | null;

    private readonly lastObservedWidths = new Map<Element, number>();

    private readonly measureKey = {};

    public constructor(private readonly view: EditorView) {
        const win = view.dom.ownerDocument.defaultView;
        if (win?.ResizeObserver) {
            this.resizeObserver = new win.ResizeObserver((entries) => {
                if (this.hasObservedWidthChanged(entries)) {
                    this.scheduleMeasure();
                }
            });
            this.resizeObserver.observe(view.scrollDOM);
            this.resizeObserver.observe(view.contentDOM);
        } else {
            this.resizeObserver = null;
        }

        this.scheduleMeasure();
    }

    public destroy(): void {
        this.destroyed = true;
        this.resizeObserver?.disconnect();
        this.lastObservedWidths.clear();
        this.cancelPending();
    }

    private hasObservedWidthChanged(entries: readonly ResizeObserverEntry[]): boolean {
        let widthChanged = false;
        for (const entry of entries) {
            const width = entry.contentRect.width;
            if (this.lastObservedWidths.get(entry.target) !== width) {
                this.lastObservedWidths.set(entry.target, width);
                widthChanged = true;
            }
        }
        return widthChanged;
    }

    private cancelPending(): void {
        this.pendingBucket = null;
        if (this.debounceTimer !== null) {
            globalThis.clearTimeout(this.debounceTimer);
            this.debounceTimer = null;
        }
    }

    private applyBucket(bucket: number): void {
        if (this.destroyed || bucket === getBlockMaxWidth(this.view.state)) {
            return;
        }

        this.view.dispatch({
            effects: setBlockMaxWidthEffect.of(bucket),
        });
    }

    private scheduleDebouncedBucket(bucket: number): void {
        if (this.pendingBucket === bucket && this.debounceTimer !== null) {
            return;
        }

        this.cancelPending();
        this.pendingBucket = bucket;
        this.debounceTimer = globalThis.setTimeout(() => {
            this.debounceTimer = null;
            this.pendingBucket = null;
            this.applyBucket(bucket);
        }, RESIZE_DEBOUNCE_MS);
    }

    private handleMeasuredBucket(bucket: number | null): void {
        if (this.destroyed || bucket === null) {
            return;
        }

        lastKnownWidthBucket = bucket;
        const currentBucket = getBlockMaxWidth(this.view.state);

        if (!this.hasMeasured) {
            this.hasMeasured = true;
            if (bucket !== currentBucket) {
                this.pendingBucket = bucket;
                queueMicrotask(() => {
                    if (this.pendingBucket === bucket) {
                        this.pendingBucket = null;
                        this.applyBucket(bucket);
                    }
                });
            }
            return;
        }

        if (bucket === currentBucket) {
            this.cancelPending();
            return;
        }

        this.scheduleDebouncedBucket(bucket);
    }

    private scheduleMeasure(): void {
        this.view.requestMeasure({
            key: this.measureKey,
            read: (view): number | null =>
                quantizeBlockWidth(measureEditorAvailableWidth(view), getBlockMaxWidth(view.state)),
            write: (bucket): void => {
                this.handleMeasuredBucket(bucket);
            },
        });
    }
}

const blockWidthPlugin = ViewPlugin.fromClass(BlockWidthPlugin);

/**
 * Tracks a coarse, debounced editor width bucket for adaptive Mermaid layout and ABC height estimates.
 */
export const blockWidthExtension: Extension = [blockWidthField, blockWidthPlugin];
