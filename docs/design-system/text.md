# Text

Show a sentence, a supporting detail or a changing value.

## When to use

The [reminder inbox](../../apps/web/src/reminders/components/reminder-inbox.ts) uses
Text for due dates and times. [Kitchen timers](../../apps/web/src/kitchen-timers/components/kitchen-timers.ts)
use it for names and remaining time. Compare sizes and tones in **Gallery**,
then try your own wording in **Playground**.

## When to avoid

Use [Heading](heading.md) for text that names a page section. Let
[Field](field.md) supply the label, hint and error for a form control. Use a
[Badge](badge.md) for a compact status beside other content, or an
[Alert](alert.md) when someone needs to understand and recover from a problem.

## Anatomy and spacing

Text uses Figtree with a line height of 1.4 and follows the reading direction.
It adds no margin, padding, border or background. Put it in a [Stack](stack.md), [Row](row.md) or
[Grid](grid.md) to control its position and spacing. It wraps at spaces and
can break an unbroken value before it pushes an action off screen.

Text draws a paragraph by default. Pass a semantic element such as `span`,
`time`, `dt`, `dd` or `code` when the words have another role. Give a `time`
element its machine-readable `datetime` value.

## Variants and states

- **Body** is the default for sentences, names and values. It is 16px in
  standard density and 22–28px on a wall.
- **Caption** is supporting text that remains useful, such as an attribution
  or “Stale reading”. It is 14px standard and 18–23px on a wall.
- **Label** is short semibold text within a component. It is 14px standard
  and 18–23px on a wall. A form control still gets its label from Field.
- **Metadata** is a nonessential timestamp or update detail. It is 12px
  standard and 16–20px on a wall, and defaults to the muted tone.

Use ink for ordinary copy and muted for supporting information. Accent marks
a positive or active result. Warning calls attention to a condition such as a
late task. Danger identifies an error or destructive consequence. Keep the
words meaningful without color, as the Gallery examples do.

Set `strong` for a name, total or value that needs emphasis among nearby text.
It does not create a heading. Set `numbers` for times, amounts and counts that
change or line up, so every digit occupies the same width. Compare
**Proportional** and **Tabular** in Gallery.

## Interaction and accessibility

Text has no interaction of its own. When its element is a link or live region,
provide the native attributes and behavior on that element. Use
[Hidden Text](hidden-text.md) for an update intended only for assistive
technology. For a visible update, keep a Text element with `role="status"`
mounted while its words change.

Use a tone with sufficient contrast on its surface. Do not communicate status
through tone alone. At enlarged text sizes, let sentences wrap and keep amounts
or times together when splitting them would make the value ambiguous.

[Implementation](../../apps/web/src/components/ui/text.ts) · [Cases](../../apps/web/test/components/ui/text.cases.ts) · [Foundations](foundations.md)
