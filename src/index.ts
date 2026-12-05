import joplin from 'api';
import { ContentScriptType } from 'api/types';
import { CONTENT_SCRIPT_ID, isOpenMathLinkMessage, isOpenMermaidFullscreenMessage } from './contentScriptMessages';
import { openFullscreenDialog, registerFullscreenDialog } from './fullscreenDialog/dialog';
import { logger } from './logger';
import { isExternalMathLinkUrl } from './mathLinkUrl';
import { registerExportSettings } from './settings';

/**
 * Registers the export settings on desktop, the only platform with the clipboard and file save
 * support diagram export needs. Returns whether export is available.
 */
async function setUpExport(): Promise<boolean> {
    try {
        const { platform } = await joplin.versionInfo();
        if (platform !== 'desktop') {
            return false;
        }
        await registerExportSettings();
        return true;
    } catch (error) {
        logger.error('Could not register the diagram export settings.', error);
        return false;
    }
}

/**
 * Opens an external link clicked in rendered math the same way Joplin opens links from its
 * viewer. The URL is validated again because messages from the content script are untrusted.
 */
function openMathLink(url: string): void {
    if (!isExternalMathLinkUrl(url)) {
        logger.warn('Refusing to open a math link with a disallowed URL.', url);
        return;
    }

    joplin.commands.execute('openItem', url).catch((error: unknown) => {
        logger.error('Could not open the math link.', error);
    });
}

void joplin.plugins.register({
    onStart: async function () {
        await registerFullscreenDialog({ exportEnabled: await setUpExport() });

        await joplin.contentScripts.register(
            ContentScriptType.CodeMirrorPlugin,
            CONTENT_SCRIPT_ID,
            './contentScript/enhancedRendering.js'
        );

        await joplin.contentScripts.onMessage(CONTENT_SCRIPT_ID, (message: unknown) => {
            if (isOpenMermaidFullscreenMessage(message)) {
                // Not awaited: the content script's postMessage resolves now, not when the dialog closes.
                void openFullscreenDialog(message);
            } else if (isOpenMathLinkMessage(message)) {
                openMathLink(message.url);
            }
        });
    },
});
