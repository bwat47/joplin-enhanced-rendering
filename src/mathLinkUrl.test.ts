import { isExternalMathLinkUrl, isSafeMathLinkUrl } from './mathLinkUrl';

describe('math link URLs', () => {
    it.each([
        'https://example.com/page',
        'HTTP://example.com',
        'mailto:user@example.com',
        'joplin://x-callback-url/openNote?id=abc',
    ])('treats %s as an external link', (url) => {
        expect(isExternalMathLinkUrl(url)).toBe(true);
        expect(isSafeMathLinkUrl(url)).toBe(true);
    });

    it.each(['#eq-1', '#Section2'])('allows rendering but not opening fragment %s', (url) => {
        expect(isSafeMathLinkUrl(url)).toBe(true);
        expect(isExternalMathLinkUrl(url)).toBe(false);
    });

    it.each([
        'javascript:alert(1)',
        ' https://example.com',
        'file:///etc/passwd',
        'vscode://foo',
        'https:example.com',
        ':/0123456789abcdef0123456789abcdef',
        '#sec:intro',
        '#a_b',
        '#',
        '',
    ])('rejects %j', (url) => {
        expect(isSafeMathLinkUrl(url)).toBe(false);
        expect(isExternalMathLinkUrl(url)).toBe(false);
    });
});
