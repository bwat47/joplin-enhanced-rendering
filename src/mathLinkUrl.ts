/**
 * URL allowlists for KaTeX `\href` / `\url` links, shared by the content script (rendering and
 * click handling) and the plugin's main process (which re-validates before opening a link).
 */

const EXTERNAL_URL_PREFIXES = ['https://', 'http://', 'mailto:', 'joplin://'];

/**
 * Same-page fragment links, matching Joplin's viewer.
 *
 * Examples: `#eq-1` and `#Section2` match; `#sec:intro`, `#a_b`, and `#` do not.
 */
const FRAGMENT_URL_PATTERN = /^#[a-zA-Z0-9-]+$/;

/**
 * Whether `url` is an external link that may be opened: `http(s)`, `mailto`, or `joplin://`
 * (case-insensitive). Rejects everything else, including `javascript:` and `file:`.
 */
export function isExternalMathLinkUrl(url: string): boolean {
    const lowerUrl = url.toLowerCase();
    return EXTERNAL_URL_PREFIXES.some((prefix) => lowerUrl.startsWith(prefix));
}

/**
 * Returns the target ID of a same-page fragment link (`#eq-1` → `eq-1`), or `null` if `url` isn't
 * one Joplin's viewer accepts.
 */
export function getMathLinkFragment(url: string): string | null {
    return FRAGMENT_URL_PATTERN.test(url) ? url.slice(1) : null;
}

/**
 * Whether KaTeX may render `url` as a link: the external links of {@link isExternalMathLinkUrl}
 * plus same-page `#fragment` links, mirroring the URLs Joplin's viewer accepts.
 */
export function isSafeMathLinkUrl(url: string): boolean {
    return isExternalMathLinkUrl(url) || getMathLinkFragment(url) !== null;
}
