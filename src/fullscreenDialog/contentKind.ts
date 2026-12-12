import { isFullscreenContentKind, type FullscreenContentKind } from '../contentScriptMessages';

/** User-facing text for one kind of full-screen content. */
interface ContentKindText {
    /** Accessible name of the viewer, and alt text for exports without their own label. */
    label: string;
    /** Accessible name of the Export button. */
    exportLabel: string;
    /** Base export file name used when the note title gives none. */
    fallbackFileName: string;
    /** Status shown when copying to the clipboard fails. */
    copyError: string;
    /** Status shown when an export action throws. */
    exportError: string;
}

export const CONTENT_KIND_TEXT: Record<FullscreenContentKind, ContentKindText> = {
    mermaid: {
        label: 'Mermaid diagram',
        exportLabel: 'Export diagram',
        fallbackFileName: 'mermaid-diagram',
        copyError: 'Could not copy the diagram',
        exportError: 'Could not export the diagram',
    },
    abc: {
        label: 'Sheet music',
        exportLabel: 'Export sheet music',
        fallbackFileName: 'sheet-music',
        copyError: 'Could not copy the sheet music',
        exportError: 'Could not export the sheet music',
    },
};

/** Reads a content kind from untrusted input (e.g. a data attribute), defaulting to `'mermaid'`. */
export function parseContentKind(value: unknown): FullscreenContentKind {
    return isFullscreenContentKind(value) ? value : 'mermaid';
}
