import type { Extension } from '@codemirror/state';
import 'katex/dist/katex.min.css';

import type { CodeMirrorControl, ContentScriptContext, MarkdownEditorContentScriptModule } from 'api/types';
import type { OpenFullscreenMessage, OpenMathLinkMessage } from '../contentScriptMessages';
import { logger } from '../logger';
import { blockNavigationFilter } from './blocks/blockNavigation';
import { blockRenderingExtension } from './blocks/blockRenderingField';
import { blockSelectionSnapFilter } from './blocks/blockSelectionSnap';
import { blockWidthExtension } from './blocks/blockWidth';
import { fragmentNavigationExtension } from './math/fragmentNavigation';
import { inlineMathPlugin } from './math/inlineMathPlugin';
import { mathLinkHandler } from './math/mathLinks';
import { mathMacroExtension } from './math/mathMacros';
import { fullscreenHandler, type FullscreenRequest } from './shared/fullscreenButton';
import { pointerRevealFreezeExtension } from './shared/pointerRevealFreeze';
import { enhancedRenderingTheme } from './theme';

/**
 * Combined CodeMirror 6 extension for enhanced rendering.
 *
 * Extension order matters: `blockRenderingExtension` reads `pointerRevealFreezeExtension`,
 * `blockWidthExtension`, and `mathMacroExtension` via `state.field(..., false)` during
 * `create`/`update`, so all three must precede it. `blockNavigationFilter` and
 * `blockSelectionSnapFilter` read the blocks it renders. CodeMirror runs transaction filters
 * in reverse registration order, so snapping runs before navigation.
 */
export const enhancedRenderingExtension: Extension = [
    pointerRevealFreezeExtension,
    blockWidthExtension,
    mathMacroExtension,
    blockRenderingExtension,
    blockNavigationFilter,
    blockSelectionSnapFilter,
    inlineMathPlugin,
    fragmentNavigationExtension,
    enhancedRenderingTheme,
];

export default (context: ContentScriptContext): MarkdownEditorContentScriptModule => {
    const openFullscreen = ({ svg, dark, kind }: FullscreenRequest): void => {
        const message: OpenFullscreenMessage = { type: 'openFullscreen', svg, dark, kind };
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Joplin's content script channel, not window.postMessage.
        context.postMessage(message).catch((error: unknown) => {
            logger.error('Could not open the full-screen dialog.', error);
        });
    };

    const openMathLink = (url: string): void => {
        const message: OpenMathLinkMessage = { type: 'openMathLink', url };
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Joplin's content script channel, not window.postMessage.
        context.postMessage(message).catch((error: unknown) => {
            logger.error('Could not open the math link.', error);
        });
    };

    return {
        plugin: (codeMirrorWrapper: CodeMirrorControl) => {
            if (!codeMirrorWrapper.cm6) {
                return;
            }

            codeMirrorWrapper.addExtension([
                enhancedRenderingExtension,
                fullscreenHandler.of(openFullscreen),
                mathLinkHandler.of(openMathLink),
            ]);
        },
        assets: () => [{ name: './enhancedRendering.css' }],
    };
};
