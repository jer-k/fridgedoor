# Orchard components

The app, workbench and Storybook load Orchard through `apps/web/src/styles.css`.
Use the `--fd-orchard-*` tokens in app wrappers. Existing navigation and
task screens retain their original palette. Reserve `line` for dividers
and use `control-border` for edges that identify interactive controls.

| Tokens                                            | Use                                                              |
| ------------------------------------------------- | ---------------------------------------------------------------- |
| `canvas`, `surface`, `line`                       | Page and panel backgrounds and borders                           |
| `ink`, `muted`, `accent`, `accent-surface`        | Text, secondary text and evergreen accents                       |
| `on-accent`, `control-border`, `focus`, `warning` | Text on accent fills, control edges, focus outlines and warnings |
| `font`, `heading-font`                            | System sans-serif for body copy and a system serif for headings  |
| `panel-radius`, `control-radius`                  | Rounded panels and controls                                      |
| `target-size`, `text-size`, `gap`                 | Inherited dimensions for standard and wall density               |

Colours follow the system preference. Set `data-theme="light"` or
`data-theme="dark"` on a container to select a scheme. Set
`data-density="wall"` to increase spacing, type and control sizes. A nested
`data-density="standard"` restores standard density. The app sets wall
density on its wall layout and Storybook exposes both settings in the toolbar.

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
