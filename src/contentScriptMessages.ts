/**
 * Message contracts between the CodeMirror content script and the plugin's main process.
 */

/** ID the CodeMirror content script is registered under; also the `onMessage` channel. */
export const CONTENT_SCRIPT_ID = 'enhancedRendering';

/** Content kind displayed in the full-screen viewer dialog. */
export type FullscreenContentKind = 'mermaid' | 'abc';

/** Opens a Mermaid diagram or ABC sheet music score in the full-screen dialog. */
export interface OpenFullscreenMessage {
    type: 'openFullscreen';
    /** SVG markup rendered at natural size. */
    svg: string;
    /** Whether the editor uses a dark theme, selecting the dialog's theme fallbacks. */
    dark: boolean;
    /** Selects the dialog's labels and the export file name and alt-text fallbacks. */
    kind: FullscreenContentKind;
}

/** Opens an external link from rendered math (`\href` / `\url`). */
export interface OpenMathLinkMessage {
    type: 'openMathLink';
    url: string;
}

function isMessageObject(message: unknown): message is Record<string, unknown> {
    return typeof message === 'object' && message !== null;
}

/** Narrows an untyped value to a {@link FullscreenContentKind}. */
export function isFullscreenContentKind(value: unknown): value is FullscreenContentKind {
    return value === 'mermaid' || value === 'abc';
}

/** Narrows an untyped content script message to an {@link OpenFullscreenMessage}. */
export function isOpenFullscreenMessage(message: unknown): message is OpenFullscreenMessage {
    return (
        isMessageObject(message) &&
        message.type === 'openFullscreen' &&
        typeof message.svg === 'string' &&
        typeof message.dark === 'boolean' &&
        isFullscreenContentKind(message.kind)
    );
}

/**
 * Narrows an untyped content script message to an {@link OpenMathLinkMessage}. Only checks the
 * shape; the receiver must still validate the URL.
 */
export function isOpenMathLinkMessage(message: unknown): message is OpenMathLinkMessage {
    return isMessageObject(message) && message.type === 'openMathLink' && typeof message.url === 'string';
}
