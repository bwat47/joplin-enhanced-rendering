import { syntaxTree } from '@codemirror/language';
import { StateField, type EditorState, type Extension } from '@codemirror/state';

import { extractBlockMath, extractInlineMath } from './mathExtraction';

/**
 * Global macro definitions (`\gdef`, `\xdef`, `\global\def`, ...) that precede a math expression.
 * KaTeX replays `definitions` in order into a fresh `macros` object before rendering it.
 */
export interface MathMacroScope {
    /** Identifies the definitions for render caches and widget `eq`; empty when there are none. */
    readonly key: string;
    readonly definitions: readonly string[];
}

export const EMPTY_MACRO_SCOPE: MathMacroScope = { key: '', definitions: [] };

interface ScopeBoundary {
    /** Document position of the defining expression. */
    readonly pos: number;
    /** Definitions up to and including the one at `pos`. */
    readonly scope: MathMacroScope;
}

const KEY_SEPARATOR = '\u0000';

/**
 * Matches TeX that can define a macro outside its own expression. KaTeX only keeps top-level
 * definitions made with these commands; `\def` and `\newcommand` stay local to one expression,
 * as in Joplin's viewer.
 *
 * Matches `\gdef\R{\mathbb{R}}`, `\xdef\x{1}`, and `\global\def\y{2}`, but not `\gdefault`.
 */
const GLOBAL_DEFINITION_PATTERN = /\\(?:gdef|xdef|global)(?![a-zA-Z])/;

function collectScopeBoundaries(state: EditorState): readonly ScopeBoundary[] {
    const boundaries: ScopeBoundary[] = [];
    let scope = EMPTY_MACRO_SCOPE;

    syntaxTree(state).iterate({
        enter(node) {
            if (node.name !== 'InlineMath' && node.name !== 'BlockMath') {
                return undefined;
            }

            if (!GLOBAL_DEFINITION_PATTERN.test(state.sliceDoc(node.from, node.to))) {
                return false;
            }

            const expr = node.name === 'InlineMath' ? extractInlineMath(state, node) : extractBlockMath(state, node);
            if (expr) {
                const definitions = [...scope.definitions, expr.tex];
                scope = { key: definitions.join(KEY_SEPARATOR), definitions };
                boundaries.push({ pos: expr.from, scope });
            }
            return false;
        },
    });

    return boundaries;
}

/**
 * Positions of math expressions that define global macros, in document order. Joplin's viewer
 * shares one KaTeX `macros` object across a note's math in document order, so a macro defined in
 * one expression is available to every expression after it.
 */
const mathMacroField = StateField.define<readonly ScopeBoundary[]>({
    create: collectScopeBoundaries,
    update(value, transaction) {
        const { state, startState } = transaction;
        return transaction.docChanged || syntaxTree(state) !== syntaxTree(startState)
            ? collectScopeBoundaries(state)
            : value;
    },
});

/**
 * Returns the macro definitions made by math expressions before `pos`. Without the field
 * installed, math renders without shared macros.
 */
export function getMathMacroScope(state: EditorState, pos: number): MathMacroScope {
    const boundaries = state.field(mathMacroField, false) ?? [];
    let scope = EMPTY_MACRO_SCOPE;
    for (const boundary of boundaries) {
        if (boundary.pos >= pos) {
            break;
        }
        scope = boundary.scope;
    }
    return scope;
}

export const mathMacroExtension: Extension = mathMacroField;
