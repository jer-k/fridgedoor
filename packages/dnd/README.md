# Drag and drop for Effect UI

Vendored from [Butch78/effect-ui-dnd at 65579446330173d2889d03e68f43cbbbd3b06d34](https://github.com/Butch78/effect-ui-dnd/tree/65579446330173d2889d03e68f43cbbbd3b06d34), dated 2026-11-26. The original copyright and MIT grant are in [LICENSE](LICENSE).

`DragArea` supplies parts for a root, items, handles, nested drop zones, a pointer preview and keyboard announcements. Render sections as plain zones and rows as sortable zones. It emits an item ID, zone ID and placement on drop. Consumers own data changes. The pure `reorder` and `moveBetween` functions cover ordered lists and boards.

Local changes from upstream:

- Switched snapshot imports to Effect 4.2's `effect/ui` exports. Kept the upstream API and used the workspace Effect catalog.
- Lowercased filenames, added declaration JSDoc, moved explanatory comments to declarations, and applied repository lint and formatting. The original tests run with the workspace Vitest and Happy DOM setup.
- Made announcements polite. Cleared capture and temporary listeners on window blur or lost capture and cancelled a pending touch hold if the area became disabled.
- Included clipped drop zones in keyboard navigation and scrolled each selected target into view, with instant scrolling for reduced motion.

The root mount accepts the untagged Effect UI part’s host node as `unknown` and checks it for `HTMLElement` before attaching listeners. Its parameter has a one-line lint exception.
