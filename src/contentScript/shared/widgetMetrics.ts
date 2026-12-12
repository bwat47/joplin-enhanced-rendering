/**
 * Shared height-estimation constants for rendered block widgets.
 */

/**
 * Capacity for caches of measured widget heights. Heights are small numbers, so these hold more
 * entries than the render caches and keep off-screen estimates for notes with many blocks.
 */
export const HEIGHT_CACHE_SIZE = 500;

/**
 * Approximate vertical padding and border chrome of `.cm-enhanced-rendering-block`, added to
 * rendered SVG heights when estimating off-screen Mermaid and ABC widget heights.
 */
export const BLOCK_WIDGET_PADDING_PX = 16;
