import type { EditorView } from '@codemirror/view';

import { clearFrozenSelectionEffect } from './pointerRevealFreeze';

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
function attachEditOnClick(element: HTMLElement, view: EditorView, editOffset: number): void {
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
function attachPreviewPointerGuard(element: HTMLElement): void {
    element.addEventListener('mousedown', (event: MouseEvent) => {
        if (event.button === 0 && !isOnHorizontalScrollbar(element, event)) {
            event.preventDefault();
        }
    });
}

/**
 * Configures pointer interaction on a rendered widget: read-only previews get the preview styling
 * class and an inert pointer guard, while replacement widgets reveal their source on click.
 */
export function attachWidgetInteraction(
    element: HTMLElement,
    view: EditorView,
    editOffset: number,
    preview: boolean
): void {
    if (preview) {
        element.classList.add('cm-enhanced-rendering-preview');
        attachPreviewPointerGuard(element);
    } else {
        attachEditOnClick(element, view, editOffset);
    }
}
