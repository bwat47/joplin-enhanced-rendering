import { LruCache } from './lruCache';

describe('LruCache', () => {
    it('stores and retrieves values and evicts the least recently used entry', () => {
        const cache = new LruCache<string, number>(2);
        cache.set('a', 1);
        cache.set('b', 2);

        // Refresh 'a' so 'b' becomes least recently used.
        expect(cache.get('a')).toBe(1);

        cache.set('c', 3);
        expect(cache.get('b')).toBeUndefined();
        expect(cache.get('a')).toBe(1);
        expect(cache.get('c')).toBe(3);

        cache.clear();
        expect(cache.get('a')).toBeUndefined();
    });

    it('updates existing keys without exceeding capacity', () => {
        const cache = new LruCache<string, number>(2);
        cache.set('a', 1);
        cache.set('b', 2);
        cache.set('a', 10);

        expect(cache.get('a')).toBe(10);
        expect(cache.get('b')).toBe(2);
    });
});
