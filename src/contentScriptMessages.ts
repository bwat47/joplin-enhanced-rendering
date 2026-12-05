/**
 * Message contracts between the CodeMirror content script and the plugin's main process.
 */

/** ID the CodeMirror content script is registered under; also the `onMessage` channel. */
export const CONTENT_SCRIPT_ID = 'enhancedRendering';

/** Opens a Mermaid diagram in the full-screen dialog. */
export interface OpenMermaidFullscreenMessage {
    type: 'openMermaidFullscreen';
    /** Pele SVG markup rendered without a width constraint. */
    svg: string;
    /** Whether the editor uses a dark theme, selecting the Pele color fallbacks. */
    dark: boolean;
}

/** Opens an external link from rendered math (`\href` / `\url`). */
export interface OpenMathLinkMessage {
    type: 'openMathLink';
    url: string;
}

function isMessageObject(message: unknown): message is Record<string, unknown> {
    return typeof message === 'object' && message !== null;
}

/** Narrows an untyped content script message to an {@link OpenMermaidFullscreenMessage}. */
export function isOpenMermaidFullscreenMessage(message: unknown): message is OpenMermaidFullscreenMessage {
    return (
        isMessageObject(message) &&
        message.type === 'openMermaidFullscreen' &&
        typeof message.svg === 'string' &&
        typeof message.dark === 'boolean'
    );
}

/**
 * Narrows an untyped content script message to an {@link OpenMathLinkMessage}. Only checks the
 * shape; the receiver must still validate the URL.
 */
export function isOpenMathLinkMessage(message: unknown): message is OpenMathLinkMessage {
    return isMessageObject(message) && message.type === 'openMathLink' && typeof message.url === 'string';
}
