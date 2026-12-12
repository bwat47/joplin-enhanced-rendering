# Architecture

A CodeMirror 6 content script plugin that renders Mermaid diagrams (via [Pele](https://github.com/bwat47/pele)), ABC music notation (via [abcjs](https://github.com/paulrosen/abcjs)), and LaTeX math (via [KaTeX](https://katex.org/)) inline inside Joplin's Markdown editor.

## Overview

Joplin loads `src/index.ts`, which registers `src/contentScript/enhancedRendering.ts` as a CodeMirror 6 content script and creates the full-screen diagram dialog. The content script attaches the plugin's editor extensions, theme styles, and bundled KaTeX stylesheet directly to Joplin's Markdown editor.

Instead of running its own Markdown parser, the plugin reads Joplin's existing Lezer syntax tree to find math, Mermaid, and ABC nodes, then swaps them for rendered DOM widgets whenever the cursor is outside them.

## Core Design

### Block vs. Inline Pipelines

CodeMirror 6 requires decorations that replace multi-line blocks to live in a `StateField`, while lightweight inline decorations can be scoped to the viewport in a `ViewPlugin`. The plugin splits rendering along that boundary:

- **Block rendering (`blockRenderingField.ts`)**: A `StateField` managing closed Mermaid fenced code blocks, ABC music notation fenced code blocks, and display math (`$$...$$`). It rebuilds its block list and widget decorations from the syntax tree on every edit, and on selection changes only when a block is revealed or rendered. Rebuilding is cheap: widgets render lazily when mounted, the renderers cache their output, and CodeMirror keeps a mounted widget's DOM when the new widget is `eq` to the old one, so unchanged blocks aren't re-rendered as the user types or moves the cursor. Revealed blocks get a live preview widget instead.
- **Inline math (`inlineMathPlugin.ts`)**: A `ViewPlugin` that inspects only the currently visible viewport for inline math (`$...$`) and replaces non-selected expressions with inline KaTeX widgets.

### Syntax Tree Integration

- **Math**: Relies on Joplin's built-in Lezer `InlineMath` and `BlockMath` nodes (active when KaTeX is enabled in Joplin).
- **Mermaid & ABC**: Match standard Lezer `FencedCode` blocks labeled `mermaid` or `abc` via the shared `extractFencedBlock` helper.
- **Safety guards**: Unclosed blocks and blockquoted math/diagrams are skipped so in-progress edits and quoted syntax stay intact.

### Editing & Selection Ergonomics

- **Reveal on selection**: Any block or inline expression intersecting the cursor or selection reverts to raw Markdown for editing; moving the cursor out renders it again.
- **Live block preview**: While a Mermaid, ABC, or display math block is revealed, a read-only block widget after its closing line keeps the rendered output visible below the source and updates as the source is edited. Clicks on the preview are inert so they don't move the cursor. Inline math has no preview.
- **Click-to-edit**: Clicking a rendered widget places the cursor inside its source.
- **Block entry (`blockNavigation.ts`)**: A transaction filter lets the cursor enter rendered blocks. Vertical arrow-key movement (including Vim `j`/`k`) that would jump over a run of blocks lands on the nearest block's boundary, including when a block starts or ends the document, and a pointer click that leaves the cursor on a block's boundary (such as a click in the side margin) moves it to the block's first source line.
- **Whole-block selection (`blockSelectionSnap.ts`)**: A transaction filter grows any non-empty user selection range that touches a rendered block so it covers the whole block. Dragging or Shift+Arrowing into a diagram or display math block therefore selects all of it instead of ending at a hidden boundary in its source. Blocks already revealed for editing are left alone, and so are document changes, search matches, and programmatic selections.
- **Drag stability (`pointerRevealFreeze.ts`)**: Freezes widget reveal/collapse transitions during mouse drags so dragging a selection across large diagrams or math blocks doesn't cause layout jumps mid-drag.

### Full-Screen Diagrams & Sheet Music

Rendered Mermaid diagrams, ABC sheet music blocks, and their live previews show a button in the top-right corner (revealed on hover where the device can hover). It swallows its own pointer events, so pressing it never triggers click-to-edit. On touch devices it handles the tap itself and cancels `touchend`, since the tap gesture would otherwise open the virtual keyboard (shifting the editor's scroll position) before the dialog opens.

1. **Content script (`fullscreenButton.ts`)**: On click, the widget produces its natural-size SVG (re-rendering Mermaid without the editor's `maxWidth`, or reusing the cached ABC SVG) and passes the SVG, dark-theme flag, and content kind (`'mermaid' | 'abc'`) to the handler in the `fullscreenHandler` facet. `enhancedRendering.ts` supplies a handler that forwards them to the plugin with `context.postMessage` (`contentScriptMessages.ts` defines the message). Without a handler, as in tests, no button is shown.
2. **Main process (`fullscreenDialog/dialog.ts`)**: `index.ts` receives the message through `joplin.contentScripts.onMessage` and opens a Joplin dialog with fit-to-content off, so it takes most of the window. `dialogHtml.ts` wraps the SVG in a toolbar and viewport, setting the shared `peleTheme.ts` variables on the viewport. The stage inherits these variables and the foreground color used by ABC.
3. **Webview (`fullscreenDialog/panZoom.ts`)**: Applies a CSS `translate()`/`scale()` transform to the diagram. A single pointer pans, two pointers pinch-zoom, the wheel zooms around the cursor, and double-click, the toolbar, or `0` fits the diagram to the window. The geometry lives in `panZoomMath.ts`. Joplin can set the dialog HTML before or after the script loads, so a `MutationObserver` attaches a fresh viewer to each new root.

### Diagram Export (desktop only)

On desktop the dialog toolbar has an Export menu: Save as SVG, Save as PNG, Copy as HTML (SVG), and Copy as HTML (PNG). Mobile has neither plugin clipboard HTML support nor downloads from plugin webviews, so `index.ts` checks `joplin.versionInfo()` and only registers the export settings and the menu on desktop.

1. **Settings (`settings.ts`, `exportOptions.ts`)**: The export appearance (light, dark, or as shown in Joplin) and PNG scale (1×–4×). `dialog.ts` reads them, plus the selected note's title for the suggested file name, each time the dialog opens and passes them to the webview as data attributes on the viewer root.
2. **Menu (`fullscreenDialog/exportMenu.ts`)**: A native `popover` anchored to the Export button (CSS anchor positioning), so toggling, outside clicks, and Escape need no script. A delegated click handler runs the chosen export.
3. **Standalone SVG (`standaloneSvg.ts`)**: Pele colors every element through `--pele-*` variables on the SVG root, and ABC uses `currentColor`, so export recolors a clone by setting those style declarations without re-rendering. Light and dark use the fixed palette from `peleTheme.ts`; "as shown" reads the values the dialog resolved from Joplin's theme. An opaque background rect is added and the result is serialized as XML.
4. **PNG (`rasterize.ts`)**: Draws the SVG from a `data:` URL onto a canvas at the configured scale (lowered if the canvas would exceed Chromium's limits). The `data:` URL keeps the canvas readable even with `<foreignObject>` math labels.
5. **Output**: Saving clicks an `<a download>` Blob link, which makes Joplin desktop show its Save As dialog. Copying builds an `<img>` with a base64 `data:` URL and posts it to the main process (`exportMessage.ts`), which writes it with `joplin.clipboard.writeHtml`; the result shows in place of the toolbar hint.

### Renderers & Caching

- **Mermaid (`mermaidRenderer.ts`, `mermaidWidget.ts`, `blockWidth.ts`)**: Synchronously renders diagrams to responsive SVGs via Pele (with external images/links disabled for safety) and shows inline error widgets on invalid syntax. An editor-level width tracker quantizes and debounces the available width into coarse `maxWidth` buckets (reused across note switches) so narrow panes and mobile viewports get adaptive layouts without resize thrashing. Widgets render lazily when mounted, so width changes only re-render visible diagrams and keep the existing DOM when the SVG is unchanged.
- **ABC Music (`abcRenderer.ts`, `abcWidget.ts`)**: Synchronously renders ABC notation to SVG via `abcjs` using `foregroundColor: 'currentColor'` so scores adapt to Joplin's light and dark themes, and normalizes `width`/`height`/`viewBox` (including any `scale` CSS transform) so CSS scales scores to fit the editor width while preserving the author's measure/line layout. Supports Joplin's per-block JSON5 options header separated by `---`, forces `oneSvgPerLine: false`, and renders into a temporary hidden container attached to `document.body` so `abcjs` can measure text with `getBBox()`. The SVG is width-independent, but widgets also take the block width bucket (`blockWidth.ts`) so off-screen height estimates match the scaled-to-fit size; a bucket change keeps the mounted DOM (`updateDOM`).
- **Math (`mathExtraction.ts`, `mathRenderer.ts`, `mathWidget.ts`)**: `mathExtraction.ts` finds `$...$` and `$$...$$` expressions in Joplin's Lezer tree. `mathRenderer.ts` renders LaTeX to an HTML string via KaTeX, and `mathWidget.ts` builds the editor DOM from it when a widget mounts, so off-screen math never runs KaTeX. A restrictive `trust` callback allows only `\htmlId` (whose `id` attribute is stripped from the editor DOM to avoid collisions with Joplin's UI) and `\href`/`\url` with the URLs Joplin's viewer accepts (`mathLinkUrl.ts`); `\htmlStyle`, `\htmlClass` (which could add editor classes to note content), `\htmlData`, and `\includegraphics` stay disabled. In the editor, Ctrl/Cmd+click on an external math link passes its URL to the `mathLinkHandler` facet (`mathLinks.ts`); `enhancedRendering.ts` forwards it with `context.postMessage`, and the plugin checks the URL again before opening it with Joplin's `openItem` command. Ctrl/Cmd+click on a `#fragment` link goes to the `mathFragmentNavigator` facet instead: `fragmentNavigation.ts` finds the target from the note's source, as Joplin's viewer would with `getElementById` (the first heading whose anchor matches, using fork-uslug slugs de-duplicated like markdown-it-anchor in `headingSlug.ts`, or the first math whose `\htmlId` matches, rendering only math that mentions `\htmlId` directly or through shared macros), and scrolls the editor to it. Other clicks on links, and Ctrl/Cmd+clicks on links that can't be followed, edit the source as usual. Math that draws nothing, such as a macro definition, is shown as muted source text instead.
- **Mermaid math (`mermaidMath.ts`)**: Typesets `$$...$$` labels inside Mermaid diagrams as KaTeX MathML, measured in a hidden probe element. Its `trust` callback allows only `\htmlId`, so links stay disabled in diagrams.
- **Shared macros (`mathMacros.ts`)**: Joplin's viewer shares one KaTeX `macros` object across a note's math in document order, so `\gdef` in one expression defines a macro for every later one. Because widgets render lazily and out of order, a `StateField` instead records which math expressions contain global definitions (`\gdef`, `\xdef`, `\global`). Each math widget gets the definitions that precede it (its macro scope), and the renderer replays them into a fresh `macros` object before rendering. Mermaid math labels don't use shared macros.
- **Caching**: All three renderers use bounded LRU caches keyed by source (plus macro scope for math, and width bucket for Mermaid). The replayed macros are cached per scope. These, plus widget `eq`, are the only render caches; the block field holds no decoration cache of its own.

## Module Map

| Module                                            | Responsibility                                                                                            |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `src/index.ts`                                    | Registers the CodeMirror 6 content script and the full-screen dialog with Joplin.                         |
| `src/contentScript/enhancedRendering.ts`          | Registers editor extensions, Joplin message handlers, and the KaTeX stylesheet.                           |
| `src/contentScript/theme.ts`                      | CodeMirror base theme for widgets, live previews, controls, and light/dark colors.                        |
| `src/contentScript/blocks/blockRenderingField.ts` | `StateField` for Mermaid, ABC, and display math block widgets and live previews.                          |
| `src/contentScript/blocks/blockNavigation.ts`     | Transaction filter letting vertical navigation and boundary clicks enter rendered blocks.                 |
| `src/contentScript/blocks/blockSelectionSnap.ts`  | Transaction filter snapping selections to cover whole rendered blocks.                                    |
| `src/contentScript/blocks/blockStyle.ts`          | Block padding and border widths shared by the editor theme and width tracker.                             |
| `src/contentScript/blocks/blockWidth.ts`          | Quantized, debounced width tracker feeding Pele's `maxWidth` and ABC height estimates.                    |
| `src/contentScript/blocks/fencedBlock.ts`         | Extracts Mermaid and ABC fenced code blocks, dedenting fences indented in list items.                     |
| `src/contentScript/math/inlineMathPlugin.ts`      | Viewport-scoped `ViewPlugin` for inline `$...$` math widgets.                                             |
| `src/contentScript/math/mathExtraction.ts`        | Extracts inline and display math expressions from Lezer `InlineMath`/`BlockMath` nodes.                   |
| `src/contentScript/math/mathLinks.ts`             | Click handling for `\href`/`\url` links in math, and the facets that follow external and fragment links.  |
| `src/contentScript/math/mathMacros.ts`            | `StateField` locating global KaTeX macro definitions and each expression's macro scope.                   |
| `src/contentScript/math/mathRenderer.ts`          | KaTeX rendering, `trust` policy, macro replay, and render caches.                                         |
| `src/contentScript/math/mathWidget.ts`            | `MathWidget` and its DOM presentation (ID stripping, tag layout, empty-output fallback, height cache).    |
| `src/contentScript/math/fragmentNavigation.ts`    | Finds `#fragment` link targets (headings and `\htmlId` math) and scrolls the editor to them.              |
| `src/contentScript/math/headingSlug.ts`           | Heading titles and anchor slugs matching Joplin's viewer.                                                 |
| `src/contentScript/mermaid/mermaidRenderer.ts`    | Pele SVG rendering, ID substitution, and width-aware caching.                                             |
| `src/contentScript/mermaid/mermaidWidget.ts`      | Diagram DOM, width updates, height estimates, and full-screen controls.                                   |
| `src/contentScript/mermaid/mermaidMath.ts`        | KaTeX MathML rendering and measurement for math labels in Mermaid diagrams.                               |
| `src/contentScript/abc/abcRenderer.ts`            | JSON5 option parsing, abcjs SVG rendering, normalization, and caching.                                    |
| `src/contentScript/abc/abcWidget.ts`              | Score DOM, scaled height estimates, and full-screen controls.                                             |
| `src/contentScript/shared/fullscreenButton.ts`    | Full-screen button on Mermaid and ABC widgets and the facet that receives its requests.                   |
| `src/contentScript/shared/lruCache.ts`            | Bounded LRU cache used by the render and height caches.                                                   |
| `src/contentScript/shared/pointerRevealFreeze.ts` | Freezes reveal/collapse state during pointer drag gestures and checks which ranges the selection reveals. |
| `src/contentScript/shared/widgetInteraction.ts`   | Click-to-edit for rendered widgets and the pointer guard for read-only previews.                          |
| `src/contentScript/shared/widgetMetrics.ts`       | Shared widget height-cache capacity and vertical padding estimate for block widgets.                      |
| `src/mathLinkUrl.ts`                              | URL allowlists for math links, shared by the content script and the plugin.                               |
| `src/contentScriptMessages.ts`                    | Content script → plugin messages (diagram full screen, math links).                                       |
| `src/peleTheme.ts`                                | Pele CSS variables mapped to Joplin theme variables, plus fixed light/dark export colors.                 |
| `src/fullscreenDialog/dialog.ts`                  | Creates and opens the full-screen diagram dialog.                                                         |
| `src/fullscreenDialog/dialogHtml.ts`              | Dialog markup: toolbar, viewport, and themed diagram stage.                                               |
| `src/fullscreenDialog/contentKind.ts`             | Per-kind (Mermaid/ABC) labels and fallback file names, and parsing the kind from untrusted input.         |
| `src/fullscreenDialog/escapeAttribute.ts`         | HTML attribute escaping shared by the dialog markup and export HTML.                                      |
| `src/fullscreenDialog/panZoom.ts`                 | Webview script for panning and zooming the diagram.                                                       |
| `src/fullscreenDialog/panZoomMath.ts`             | Pure fit, zoom, pinch, and wheel geometry.                                                                |
| `src/fullscreenDialog/exportMenu.ts`              | Webview script for the dialog's Export menu (desktop only).                                               |
| `src/fullscreenDialog/standaloneSvg.ts`           | Self-contained, recolored SVG for export, and base64 `data:` URLs.                                        |
| `src/fullscreenDialog/rasterize.ts`               | SVG to PNG canvas rendering and canvas size limits.                                                       |
| `src/fullscreenDialog/exportMessage.ts`           | Webview → plugin message for copying a diagram as HTML.                                                   |
| `src/fullscreenDialog/exportFileName.ts`          | Suggested export file name from the note title.                                                           |
| `src/exportOptions.ts`                            | Export appearance and PNG scale options, shared by settings and the webview.                              |
| `src/settings.ts`                                 | Registers and reads the plugin's export settings.                                                         |
| `src/logger.ts`                                   | Logging wrapper.                                                                                          |

## Build & Packaging

`npm run dist` runs TypeScript typechecking, then bundles `dist/` and packages `publish/*.jpl` via `@bwat47/joplin-plugin-scripts` (esbuild).

- Joplin's CodeMirror and Lezer packages are kept external and provided by the host app at runtime.
- `fullscreenDialog/panZoom.ts` and `fullscreenDialog/exportMenu.ts` are listed under `webviewScripts` and bundled as standalone scripts for the dialog; `fullscreenDialog/styles.css` is copied as a runtime asset.
- `plugin.config.json` configures esbuild to inline KaTeX `.woff2` fonts as data URIs into the emitted `enhancedRendering.css` (dropping legacy `.woff`/`.ttf` fallbacks) so fonts load reliably on both desktop and mobile when Joplin injects the CSS into a `<style>` tag.
