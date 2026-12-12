import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState, Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { SyntaxNodeRef } from '@lezer/common';

import { logger } from '../../logger';
import { getHeadingTitle, isHeadingNode, slugifyHeading } from './headingSlug';
import { extractBlockMath, extractInlineMath } from './mathExtraction';
import { mathFragmentNavigator } from './mathLinks';
import { getMathMacroScope, type MathMacroScope } from './mathMacros';
import { mathHasHtmlId } from './mathRenderer';

/** How long to wait for the parser to reach the end of a long note before using the partial tree. */
const PARSE_TIMEOUT_MS = 100;

/** Only math that mentions `\htmlId` (directly or through a shared macro) can produce an `id`. */
const HTML_ID_COMMAND = '\\htmlId';

/**
 * Makes `slug` unique among `usedSlugs` like markdown-it-anchor 5.3.0 (used by Joplin's viewer):
 * the first duplicate gets `-2`, the next `-3`, and so on.
 */
function uniqueSlug(slug: string, usedSlugs: Set<string>): string {
    let unique = slug;
    for (let i = 2; usedSlugs.has(unique); i++) {
        unique = `${slug}-${i}`;
    }
    usedSlugs.add(unique);
    return unique;
}

function mayDefineHtmlId(tex: string, scope: MathMacroScope): boolean {
    return (
        tex.includes(HTML_ID_COMMAND) || scope.definitions.some((definition) => definition.includes(HTML_ID_COMMAND))
    );
}

/** Returns where `node` should scroll to if it is math whose rendered output has the `id`. */
function findMathTarget(state: EditorState, node: SyntaxNodeRef, id: string): number | null {
    const expr = node.name === 'InlineMath' ? extractInlineMath(state, node) : extractBlockMath(state, node);
    if (!expr) {
        return null;
    }

    const scope = getMathMacroScope(state, expr.from);
    return mayDefineHtmlId(expr.tex, scope) && mathHasHtmlId(expr, scope, id) ? expr.replaceFrom : null;
}

/**
 * Finds the document position of the element a `#id` fragment link points to, as Joplin's viewer
 * would: the first heading whose anchor is `id` or the first math whose `\htmlId` is `id`, in
 * document order (like `getElementById`). Returns `null` when nothing matches.
 *
 * Heading anchors follow the viewer: fork-uslug slugs of the heading titles, de-duplicated in
 * document order, and no anchor for headings with an empty title. Math only renders when it
 * contains `\htmlId` or has shared macros that do, so the lookup stays cheap on long notes.
 */
// fallow-ignore-next-line test-only-export -- heading and \htmlId lookup edge cases are tested on state, without a mounted view
export function findFragmentTarget(state: EditorState, id: string): number | null {
    const tree = ensureSyntaxTree(state, state.doc.length, PARSE_TIMEOUT_MS) ?? syntaxTree(state);
    const usedSlugs = new Set<string>();
    let target: number | null = null;

    tree.iterate({
        enter(node) {
            if (target !== null) {
                return false;
            }

            if (isHeadingNode(node.name)) {
                const title = getHeadingTitle(state, node.node);
                const slug = uniqueSlug(slugifyHeading(title), usedSlugs);
                if (title.trim() !== '' && slug === id) {
                    target = node.from;
                    return false;
                }
                // Math inside a heading comes after the heading in document order.
                return undefined;
            }

            if (node.name === 'InlineMath' || node.name === 'BlockMath') {
                target = findMathTarget(state, node, id);
                return false;
            }

            return undefined;
        },
    });

    return target;
}

/** Scrolls the editor to the target of a `#id` fragment link. Returns whether a target was found. */
function scrollToFragment(view: EditorView, id: string): boolean {
    const target = findFragmentTarget(view.state, id);
    if (target === null) {
        logger.debug(`No heading or \\htmlId matches fragment link #${id}; editing the math instead.`);
        return false;
    }

    view.dispatch({ effects: EditorView.scrollIntoView(target, { y: 'start' }) });
    return true;
}

/** Lets Ctrl/Cmd+click on `#fragment` links in rendered math scroll to their targets. */
export const fragmentNavigationExtension: Extension = mathFragmentNavigator.of(scrollToFragment);
