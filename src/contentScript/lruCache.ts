/**
 * Capacity for caches of measured widget heights. Heights are small numbers, so these hold more
 * entries than the render caches and keep off-screen estimates for notes with many blocks.
 */
export const HEIGHT_CACHE_SIZE = 500;

/**
 * Small bounded LRU cache used to memoize rendered SVG/HTML outputs across editor updates.
 */
export class LruCache<K, V> {
    private readonly entries = new Map<K, V>();

    public constructor(private readonly maxEntries = 200) {}

    public get(key: K): V | undefined {
        const value = this.entries.get(key);
        if (value !== undefined) {
            this.entries.delete(key);
            this.entries.set(key, value);
        }
        return value;
    }

    /** Reads a value without refreshing its recency. */
    public peek(key: K): V | undefined {
        return this.entries.get(key);
    }

    public set(key: K, value: V): void {
        if (this.entries.has(key)) {
            this.entries.delete(key);
        } else if (this.entries.size >= this.maxEntries) {
            const oldestKey = this.entries.keys().next().value;
            if (oldestKey !== undefined) {
                this.entries.delete(oldestKey);
            }
        }
        this.entries.set(key, value);
    }

    public clear(): void {
        this.entries.clear();
    }
}
