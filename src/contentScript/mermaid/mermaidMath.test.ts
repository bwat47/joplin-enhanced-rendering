import { clearMermaidMathCache, renderMermaidMath } from './mermaidMath';

describe('renderMermaidMath', () => {
    beforeEach(() => {
        clearMermaidMathCache();
    });

    it('renders MathML markup with positive dimensions and caches results', () => {
        const first = renderMermaidMath('\\frac{a}{b}', 16);
        const second = renderMermaidMath('\\frac{a}{b}', 16);

        expect(first).not.toBeNull();
        expect(first && 'html' in first ? first.html : '').toContain('<math');
        expect(first?.width).toBeGreaterThan(0);
        expect(first?.height).toBeGreaterThan(0);
        expect(second).toBe(first);
    });

    it('returns null for invalid LaTeX so Pele falls back to raw text', () => {
        expect(renderMermaidMath('\\frac{1}', 16)).toBeNull();
    });

    it('renders \\htmlId bodies without id attributes and keeps \\href disabled', () => {
        const withId = renderMermaidMath(String.raw`\htmlId{eq1}{a + b}`, 16);
        const withIdHtml = withId && 'html' in withId ? withId.html : '';
        expect(withIdHtml).toContain('<mi>a</mi>');
        expect(withIdHtml).toContain('<mi>b</mi>');
        expect(withIdHtml).not.toContain('id=');

        const withHref = renderMermaidMath(String.raw`\href{https://example.com}{link}`, 16);
        expect(withHref).not.toBeNull();
        const withHrefHtml = withHref && 'html' in withHref ? withHref.html : '';
        expect(withHrefHtml).toContain(String.raw`<mtext>\href</mtext>`);
        expect(withHrefHtml).not.toContain('href=');
    });
});
