/** Escapes a value for use inside a double-quoted HTML attribute, e.g. `a "b"` → `a &quot;b&quot;`. */
export function escapeAttribute(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
