# Orchard components

The app, workbench and Storybook load the `--fd-orchard-*` tokens through
`apps/web/src/styles.css`. Use `canvas` for the cream page, `surface` for
cards and `tint` for warm interaction states. Reserve `line` for dividers
and use `control-border` for edges that identify interactive controls.

| Tokens                                            | Use                                                              |
| ------------------------------------------------- | ---------------------------------------------------------------- |
| `canvas`, `surface`, `tint`, `line`               | Page, card and highlighted backgrounds and dividers              |
| `ink`, `muted`, `accent`, `accent-surface`        | Text, secondary text and evergreen accents                       |
| `on-accent`, `control-border`, `focus`, `warning` | Text on accent fills, control edges, focus outlines and warnings |
| `font`, `heading-font`, `heading-spacing`         | Figtree body copy and Fraunces headings                          |
| `panel-radius`, `control-radius`, `panel-shadow`  | Rounded panels and controls with soft shadows on cards           |
| `target-size`, `text-size`, `gap`                 | Inherited dimensions for standard and wall density               |

Colours follow the system preference. Set `data-theme="light"` or
`data-theme="dark"` on a container to select a scheme. Set
`data-density="wall"` to increase spacing, type and control sizes. A nested
`data-density="standard"` restores standard density. The app sets wall
density on its wall layout and Storybook exposes both settings in the toolbar.
The Orchard canvas applies to Storybook's App, Display, Household and Tasks groups.
Set `data-palette` to `cider`, `plum` or `slate` to change the accent and
surfaces together. Omit it at the root for Orchard or set it to `orchard`
on a preview to show the default palette inside another one.

The normal Latin variable WOFF2 files come from `@fontsource-variable/figtree`
and `@fontsource-variable/fraunces` version 5.3.1. Vite bundles them from
`apps/web/src/fonts/`. Names and content beyond the bundled characters use
the browser's fallback fonts. Both families use the SIL Open Font License
1.1. The app, static workbench and Storybook distribute the license texts.
[Figtree license](../../public/licenses/figtree-ofl.txt) ·
[Fraunces license](../../public/licenses/fraunces-ofl.txt)

The shared component library in `ui/` copies some of its icons from Lucide,
under the ISC license (some shapes from Feather, under MIT).
[Lucide license](../../public/licenses/lucide-isc.txt) ·
[Component library guide](../../../../docs/component-library.md)

## MemberAvatar

```ts
MemberAvatar(h, { member });
h.span.children(MemberAvatar(h, { member, decorative: true, size: "compact" }), member.name);
```

Pass a member or a `{ name, colour }` object. The standalone marker exposes
the full display name. Use `decorative` alongside a visible name or inside
a control with its own accessible label. The marker inherits the surrounding
density by default. Set `size` to `compact`, `touch` or `wall` to override it.
When putting a compact marker inside a control, use Orchard's `target-size`
for the control's hit area.

The avatar takes graphemes from the first and last words containing letters or
numbers. A one-word name uses a single initial. A name without letters or
numbers uses its first emoji or `?`. Blank names use “Household member” as their
accessible label. The tint accepts opaque three- and six-digit hex colours,
with Orchard evergreen as the fallback.
