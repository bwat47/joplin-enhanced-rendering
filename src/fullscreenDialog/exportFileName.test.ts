import { diagramFileName } from './exportFileName';

describe('diagramFileName', () => {
    it('uses the note title', () => {
        expect(diagramFileName('Release plan', 'mermaid')).toBe('Release plan');
    });

    it('replaces characters that are invalid in file names', () => {
        expect(diagramFileName('Q1/Q2: plan?\t"draft"', 'mermaid')).toBe('Q1 Q2 plan draft');
    });

    it('drops trailing dots and caps the length', () => {
        expect(diagramFileName('Notes...', 'mermaid')).toBe('Notes');
        expect(diagramFileName('a'.repeat(150), 'mermaid')).toHaveLength(100);
    });

    it('falls back when the title gives no usable name', () => {
        expect(diagramFileName(undefined, 'mermaid')).toBe('mermaid-diagram');
        expect(diagramFileName('  ', 'mermaid')).toBe('mermaid-diagram');
        expect(diagramFileName('...', 'mermaid')).toBe('mermaid-diagram');
        expect(diagramFileName('???', 'mermaid')).toBe('mermaid-diagram');
    });

    it('uses the sheet music fallback for ABC', () => {
        expect(diagramFileName(undefined, 'abc')).toBe('sheet-music');
    });
});
