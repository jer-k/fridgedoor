# Select

Pick one value for a form and keep the current answer visible when the list closes.

## When to use

Use Select when the choices are familiar, take up too much space to show
together or change as the household adds more. In Settings, the **Time zone**
field offers hundreds of places. Try **Time zones**, open the list and
type “Asia” to jump to the matching choices.

A short list can work too. In the [task editor](../../apps/web/src/tasks/components/task-editor.ts),
**Who completes it** fits alongside other scheduling fields.

## When to avoid

- Use [Radio Cards](radio-cards.md) when people need to compare a few choices before deciding.
- Use [Segmented Control](segmented-control.md) to change the view of the same content, such as a calendar’s day or week view.
- Use a [Menu](menu.md) for actions like duplicating a task. Use a [Checkbox group](checkbox.md) to choose several people.

## Anatomy and spacing

- A [Field](field.md) supplies the label, hint and error. The closed box has a 1px border, 8px corners and a trailing chevron. At standard size it has 16px of horizontal padding and is at least 44px tall.
- The list opens above or below the field with an 8px gap when space allows. The list can grow to 20em as text gets larger. It matches a wider field when there’s room.
- Inside the 1px border, leave a 4px inset. Rows have 12px of horizontal padding and 8px of vertical padding. Each row reserves space for a checkmark so the labels stay aligned.
- Options are at least 44px tall, or 56px on the wall. Long labels wrap in the list and in the closed field. Keep the full answer visible so people can tell “Every week” from “Every month” without reopening the list.

## Variants and states

- **Nothing picked** shows a placeholder. In **Optional owner**, “No owner” is an answer someone can choose again.
- **Reward details** shows the cost below each reward. The field keeps just the reward name after a pick.
- **Disabled option** keeps an unavailable reward visible. Explain why in its detail, such as “Need 8 more”. **Disabled** prevents changes to the entire field.
- **Missing picked value** shows “No longer available” when the saved choice disappears. **No options** opens an empty list with “No choices”.
- Use **Validation error** to explain what the person needs to choose.

## Interaction and accessibility

Open with a tap, Enter, Space or an up or down arrow. The checkmark
identifies the current choice while focus moves through the options.

- Use the arrow keys, Home or End to explore. A disabled option can receive focus so its description can be read.
- Typing with the list open moves focus to a match. Typing with the field closed selects a match immediately.
- Enter or Space chooses the focused option. Escape closes the list without changing the value and returns focus to the field. Try **In dialog**. The first Escape closes the list and the next closes the dialog.

[Implementation](../../apps/web/src/components/ui/select.ts) · [Cases](../../apps/web/test/components/ui/select.cases.ts) · [Foundations](foundations.md)
