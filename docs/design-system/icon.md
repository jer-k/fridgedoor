# Icon

Use a familiar symbol to help someone spot an action or recognize a status.

## When to use

A pencil beside a list name suggests editing. Give the [Button](button.md)
the name “Rename list” and leave its pencil decorative. An [Alert](alert.md)
can label its triangle “Warning” when the message alone leaves out the severity.

## When to avoid

Keep words for actions like **Save**, **Discard** and **Delete**. If the
symbol needs an explanation, put that explanation on screen. Use an icon-only Button
when the symbol itself is the action.

## Anatomy and spacing

Orchard draws each glyph on a 24×24 grid with a 2-unit stroke, rounded
ends and joins. The stroke inherits the surrounding text color. Icon adds
no margin, padding or border. The parent sets the gap to adjacent text.
A Button provides its own spacing and hit area.

## Variants and states

- **Default** uses 1.2em and scales with the surrounding text.
- **Numeric size** uses em units. A size of `1` matches the font size.
- **Control** follows the control icon token. At the default browser font
  size, that means 16px on compact desktops, 20px at standard density and
  28px on a wall display.

Use the Playground to compare glyphs and sizes. Import each glyph from
its own module so a screen only bundles the icons it uses.

## Interaction and accessibility

Without a label, the SVG is hidden from assistive technology. Leave it
that way when nearby text or the control already supplies its meaning.
For a standalone image, give it a short, meaningful label such as “Warning”.
Describe the meaning a person needs. Omit the filename and shape.

Check that the name appears once in the accessibility tree and that the
control receives keyboard focus. The icon itself needs no Tab stop.

[Implementation](../../apps/web/src/components/ui/icon.ts) · [Glyphs](../../apps/web/src/components/ui/icons) · [Cases](../../apps/web/test/components/ui/icon.cases.ts) · [Foundations](foundations.md)
