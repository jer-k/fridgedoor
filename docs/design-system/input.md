# Input

Let someone enter one line of text, such as a dinner name or a recipe search.

## When to use

Use Input inside a [Field](field.md). Give it a short, visible label.
Use a placeholder for an example and a hint for anything people still
need to know once they start typing.

## When to avoid

Use [Textarea](textarea.md) for notes or instructions, [Number Input](number-input.md) to
step a quantity up or down, and [Date Input](date-input.md) for a calendar date. Show
plain text when the value is only there to be read.

## Anatomy and spacing

Input fills its Field. It has a 1px border, an 8px corner radius and a
minimum height that leaves room for the text to grow.

| Density         | Minimum height | Side padding | Vertical padding | Text |
| --------------- | -------------: | -----------: | ---------------: | ---: |
| Standard        |           44px |         16px |              8px | 16px |
| Compact desktop |           36px |         12px |              6px | 14px |
| Wall            |           56px |         24px |             10px | 22px |

Long values stay on one line. Focus the box and move the caret to see
the rest of the value.

## Variants and states

- Use text for names and titles. Choose search, email, URL or password
  to tell the browser what the person is entering.
- A populated, editable search field shows a Clear search button.
  It clears the query and returns focus to the field so you can type
  another search immediately.
- Numeric and decimal request different keyboards. Both keep the string
  as typed. Parse and validate it in the form.
- Use read-only when someone may still need to select and copy a value.
  The tinted box keeps focus during a save. Disabled fields are dimmed
  and skipped by Tab.
- Use an error on Field to explain how to fix a value. Set `required`
  or `maxLength` on Input when the browser should enforce that constraint.

## Interaction and accessibility

Text and search follow the direction of the typed text. Amounts stay
left to right. Search requests a Search key by default. An `enterKey`
hint changes the keyboard label. The form handles the action.

Apply each edit to the model immediately. For a pairing code, use
`formOnly` to keep the entry in the browser until submission. Change
`resetKey` to clear it. Use sample values in Storybook.

[Implementation](../../apps/web/src/components/ui/input.ts) · [Cases](../../apps/web/test/components/ui/input.cases.ts) · [Foundations](foundations.md)
