import { isFullscreenContentKind, type FullscreenContentKind } from '../contentScriptMessages';

/** User-facing text for one kind of full-screen content. */
interface ContentKindText {
    /** Accessible name of the viewer, and alt text for exports without their own label. */
    label: string;
    /** Accessible name of the Export button. */
    exportLabel: string;
    /** Base export file name used when the note title gives none. */
    fallbackFileName: string;
}

export const CONTENT_KIND_TEXT: Record<FullscreenContentKind, ContentKindText> = {
    mermaid: { label: 'Mermaid diagram', exportLabel: 'Export diagram', fallbackFileName: 'mermaid-diagram' },
    abc: { label: 'Sheet music', exportLabel: 'Export sheet music', fallbackFileName: 'sheet-music' },
};

/** Reads a content kind from untrusted input (e.g. a data attribute), defaulting to `'mermaid'`. */
export function parseContentKind(value: unknown): FullscreenContentKind {
    return isFullscreenContentKind(value) ? value : 'mermaid';
}
