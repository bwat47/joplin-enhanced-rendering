import { renderFullscreenDialogHtml } from './dialogHtml';

function mount(html: string): HTMLElement {
    const container = document.createElement('div');
    container.innerHTML = html;
    return container;
}

describe('renderFullscreenDialogHtml', () => {
    it('places the SVG on a stage inside the themed viewport', () => {
        const root = mount(
            renderFullscreenDialogHtml({
                svg: '<svg class="pele"></svg>',
                dark: false,
                kind: 'mermaid',
                openId: 1,
                exportConfig: null,
            })
        );
        const viewport = root.querySelector<HTMLElement>('.er-fullscreen__viewport');

        expect(viewport?.querySelector('.er-fullscreen__stage > svg.pele')).not.toBeNull();
        expect(viewport?.style.getPropertyValue('--pele-bg')).toBe('var(--joplin-background-color, #ffffff)');
    });

    it('uses dark fallbacks for dark themes', () => {
        const viewport = mount(
            renderFullscreenDialogHtml({
                svg: '<svg></svg>',
                dark: true,
                kind: 'mermaid',
                openId: 1,
                exportConfig: null,
            })
        ).querySelector<HTMLElement>('.er-fullscreen__viewport');

        expect(viewport?.style.getPropertyValue('--pele-bg')).toBe('var(--joplin-background-color, #1d2024)');
    });

    it('renders zoom controls and a unique root per opening', () => {
        const root = mount(
            renderFullscreenDialogHtml({
                svg: '<svg></svg>',
                dark: false,
                kind: 'mermaid',
                openId: 7,
                exportConfig: null,
            })
        );
        const actions = [...root.querySelectorAll<HTMLElement>('[data-action]')].map((el) => el.dataset.action);

        expect(actions).toEqual(['zoom-out', 'zoom-in', 'fit']);
        expect(root.querySelector<HTMLElement>('.er-fullscreen')?.dataset.openId).toBe('7');
        expect(
            renderFullscreenDialogHtml({
                svg: '<svg></svg>',
                dark: false,
                kind: 'mermaid',
                openId: 8,
                exportConfig: null,
            })
        ).not.toBe(
            renderFullscreenDialogHtml({
                svg: '<svg></svg>',
                dark: false,
                kind: 'mermaid',
                openId: 7,
                exportConfig: null,
            })
        );
    });

    it('omits the Export menu without an export config', () => {
        const root = mount(
            renderFullscreenDialogHtml({
                svg: '<svg></svg>',
                dark: false,
                kind: 'mermaid',
                openId: 1,
                exportConfig: null,
            })
        );

        expect(root.querySelector('[popover]')).toBeNull();
        expect(root.querySelector<HTMLElement>('.er-fullscreen')?.dataset.exportAppearance).toBeUndefined();
    });

    it('renders the Export menu with its options as data attributes', () => {
        const html = renderFullscreenDialogHtml({
            svg: '<svg></svg>',
            dark: false,
            kind: 'mermaid',
            openId: 1,
            exportConfig: { options: { appearance: 'dark', pngScale: 3 }, fileName: 'A "quoted" <title> & more' },
        });
        const root = mount(html).querySelector<HTMLElement>('.er-fullscreen')!;
        const menu = root.querySelector<HTMLElement>('[popover]')!;
        const items = [...menu.querySelectorAll<HTMLElement>('[data-export]')];

        expect(root.dataset).toMatchObject({
            exportAppearance: 'dark',
            exportPngScale: '3',
            exportFileName: 'A "quoted" <title> & more',
        });
        expect(root.querySelector(`[popovertarget="${menu.id}"]:not([data-export])`)?.textContent).toBe('Export');
        expect(items.map((item) => [item.dataset.export, item.textContent])).toEqual([
            ['save-svg', 'Save as SVG…'],
            ['save-png', 'Save as PNG…'],
            ['copy-html-svg', 'Copy as HTML (SVG)'],
            ['copy-html-png', 'Copy as HTML (PNG)'],
        ]);
    });

    it('themes and labels ABC sheet music with the shared palette', () => {
        const html = renderFullscreenDialogHtml({
            svg: '<svg fill="currentColor"></svg>',
            dark: true,
            kind: 'abc',
            openId: 2,
            exportConfig: { options: { appearance: 'light', pngScale: 2 }, fileName: 'Cooleys' },
        });
        const root = mount(html).querySelector<HTMLElement>('.er-fullscreen')!;
        const viewport = root.querySelector<HTMLElement>('.er-fullscreen__viewport')!;

        expect(root.dataset.contentKind).toBe('abc');
        expect(viewport.getAttribute('aria-label')).toBe('Sheet music');
        expect(viewport.style.getPropertyValue('--pele-fg')).toBe('var(--joplin-color, #dddddd)');
        expect(viewport.style.getPropertyValue('--pele-bg')).toBe('var(--joplin-background-color, #1d2024)');
        expect(root.querySelector('.er-fullscreen__export')?.getAttribute('aria-label')).toBe('Export sheet music');
    });
});
