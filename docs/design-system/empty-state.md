# Empty State

Tell someone what belongs in an empty space and, when useful, give them
one way to get started.

## When to use

Use Empty State when a list has loaded and there’s nothing to show.
“No events today” can stand alone. If a search found nothing, explain
how to get results again. Try **Clear search** in the gallery.

## When to avoid

On first load, reserve space for results with a [Skeleton](skeleton.md). If the request
fails, use an [Alert](alert.md) with a way to retry. A failed request
can’t tell you whether the list is empty.

## Anatomy and spacing

The parent supplies the surface, border and side padding. Empty State
centers its content with 24px above and below. Text wraps within 17rem
or the available width, whichever is smaller.

- Leave 8px between an optional icon and the title.
- Put the message 4px below the title. Use it to explain what to do next.
- Leave 16px before the optional [Button](button.md).

## Variants and states

- **Title only** works for a quiet day in the [people view](../../apps/web/src/calendars/components/people-view.ts).
- **With action** helps someone add the first item or clear a filter.
  If the page already offers the same action, keep it in one place.
- **In a card** uses the existing [Card](card.md) surface. Keep its heading
  in place so the section stays recognizable when items appear.

## Interaction and accessibility

The title is a paragraph. Let the page or section heading name the region.
The icon is decorative, so the text should make sense on its own.
Only the action takes focus. Empty State doesn’t announce changes. If a
search needs a result count announced, let the search own that message.

[Implementation](../../apps/web/src/components/ui/empty-state.ts) · [Cases](../../apps/web/test/components/ui/empty-state.cases.ts) · [Foundations](foundations.md)
