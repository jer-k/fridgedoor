# Avatar

Help people recognize a household member by their photo or initials.

## When to use

Use a small avatar beside a calendar owner in [Agenda](agenda.md) or
Up Next. Use medium when someone is choosing a person in My routine
or checking a household streak. Keep names visible because people can
share initials and colors. Compare **Image** and **Broken image fallback** below.

## When to avoid

If the name is enough, leave out the avatar. In a compact person filter,
a color dot beside the name can save space. Use [Member Picker](member-picker.md) to
handle selection.

## Anatomy and spacing

Keep the circle round and let the surrounding row set the gap to the name.
Both sizes grow with the text so wide initials like MW stay centered
inside the circle. Medium starts at 44px, or 56px on the wall. A centered
photo fills the circle. Initials sit on a tint of the member’s color.

## Variants and states

Pass an image URL as `src`. Initials appear while the image loads and
remain if it fails. A missing or invalid member color falls back to the
accent. Try **Non-Latin name**, **Emoji** and **Long name** to check
the fallback and the space beside it.

## Interaction and accessibility

The avatar has no action of its own. Give a standalone avatar a name.
With the name already visible beside it, set `decorative: true` so the
person is announced once. If pressing the row opens a profile, name the
row’s action and keep the avatar decorative.

[Implementation](../../apps/web/src/components/ui/avatar.ts) · [Cases](../../apps/web/test/components/ui/avatar.cases.ts) · [Foundations](foundations.md)
