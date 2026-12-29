# Which Orchard rules cost space?

Orchard reserves a 44px hit area for standard touch controls. The
visible shape, the area that responds to input and the space reserved in
the layout can all differ. Change the one causing the problem.

## How big is a button?

These are CSS pixels at a 16px root with the default themes. The examples
compare control boxes. Component libraries allow customization and a box
alone cannot establish accessibility.

| System                                                                                                        | Default | Other sizes             | How the size is chosen                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------- | ------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| [Orchard](../../apps/web/src/components/orchard.css)                                                          | 44px    | 36px compact, 56px wall | Standard actions reserve a 44px target around a 40px face. [Icon buttons](../../apps/web/src/components/ui/icon-button.ts) get a square. |
| [shadcn/ui New York v4](https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/new-york-v4/ui/button.tsx) | 36px    | 24, 32, 40px            | The caller picks a size. A standard icon button also measures 36px.                                                                      |
| [daisyUI](https://github.com/saadeghi/daisyui/blob/master/packages/daisyui/src/components/button.css)         | 40px    | 24, 32, 48, 56px        | Size classes multiply the theme’s [field unit](https://github.com/saadeghi/daisyui/blob/master/packages/daisyui/src/themes/light.css).   |

[WCAG 2.2 AA](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
generally calls for a 24×24 CSS pixel target. Exceptions include inline
links and sufficient separation of smaller targets. For the spacing
exception, a 24px diameter circle centered on each undersized target must
avoid other targets and the corresponding circles around smaller neighbors.
[Enhanced AAA](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html)
uses 44×44 with exceptions but has no spacing exception. Neither criterion
specifies a minimum font size or visible button height.

[Android Compose](https://developer.android.com/develop/ui/compose/accessibility/api-defaults)
uses 48dp and can expand the hit area around small controls. Native dp
and web CSS pixels are different units. The transferable idea is to reserve
enough space to avoid ambiguous taps.

## Where the room goes

- **Button padding sets a floor.** A standard one-line
  [Button](../../apps/web/src/components/ui/internal/button-look.ts) has a
  22px line and at least 8px of vertical padding per side. Transparent
  borders add 2px above and below the 40px face for a 44px target. Longer labels can wrap.
  On a wall the action label stays at 22px as the surrounding body grows
  from 22px to 28px. This keeps the button usable at both reading distances.
- **The checkmark can stay small.** A standard [checkbox](../../apps/web/src/components/ui/checkbox.ts)
  is visibly 24px square with a 44px target. A [wall chip](../component-library.md#density)
  is 44px tall with a 56px hit area. Rows need 12px between them for the two
  6px extensions. A [segmented option](../../apps/web/src/components/ui/segmented-control.ts)
  insets the highlight by 2px above and below at standard density.
- **Seven columns compound the cost.** [Mini Month](../../apps/web/src/components/mini-month.css),
  [navigation and task titles](../../apps/web/src/styles.css) use the shared
  `--fd-orchard-target-size`. At standard density seven 44px days and two
  borders take 310px of a 320px screen before outside margins. Check taps
  at both edges after changing the [target size](../../apps/web/src/components/orchard.css).
- **Wrapping may add a whole row.** The [Row](../../apps/web/src/components/ui/row.ts)
  growing slot starts at 28 spacing units. [Grid](../../apps/web/src/components/ui/grid.css)
  uses 28, 44 or 104 units as column thresholds. Those are 112, 176 and
  416px at either reading distance. A segmented
  control groups four or more choices into halves so that a narrow layout
  can wrap them together.

## What else Orchard decides for us

| Decision                  | Where Orchard sets the rule                                                                                                                                                                                                                                                                                                    | What the comparison suggests                                                                                                                                                                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Margins and gaps          | [Page](../../apps/web/src/components/ui/page.ts) starts with four units of top padding and six units between sections, eight on a wall. The [layout API](../component-library.md#layout-and-text) offers eight gaps from 2px through 48px.                                                                                     | Inspect stacked section gaps before downsizing controls. [Carbon](https://carbondesignsystem.com/elements/spacing/overview/) offers 13 steps from 2px through 160px for details and larger layouts.                                                                                        |
| Card shape                | [Card](../../apps/web/src/components/ui/card.ts) has 16px padding, a 12px gap, a 1px border, 16px corners and no shadow at standard density.                                                                                                                                                                                   | The [shadcn example](https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/new-york-v4/ui/card.tsx) uses 24px padding and gaps with a shadow. [daisyUI](https://daisyui.com/components/card/) offers five sizes. Orchard already packs content more closely than this shadcn example. |
| Type and labels           | [Theme](../../apps/web/src/components/ui/theme.css) sets eight content roles. Standard titles stay 36px on tablets. Standard buttons use 16px text, 16px side padding and a 6px icon gap. Long labels wrap.                                                                                                                    | [shadcn buttons](https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/new-york-v4/ui/button.tsx) use small text and prevent wrapping. Keep wrapping for enlarged text and household names.                                                                                           |
| Focus and disabled states | [Buttons](../component-library.md#closed-api) use a 3px outline with 2px offset. Disabled buttons use native disabled behavior by default. Pending actions preserve width and focus.                                                                                                                                           | shadcn uses a 3px ring. The [ARIA guidance](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/#focusabilityofdisabledcontrols) treats discoverability as a trade-off. Check long runs of disabled controls with Tab.                                                            |
| Dialog actions            | [Lint](../component-library.md#lint) limits readable dialog and sheet footers to two actions, exit first and primary or destructive last. [Small dialogs](../../apps/web/src/components/ui/internal/dialog-panel.css) move to the bottom below 40rem.                                                                          | [shadcn](https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/new-york-v4/ui/dialog.tsx) lays out arbitrary footer children. [daisyUI](https://daisyui.com/components/modal/) offers placement classes. Orchard standardizes both decisions.                                         |
| Motion and popup spacing  | [Motion](../component-library.md#motion) uses 120ms for presses, 160/120ms for menus and 240/180ms for dialogs. [Popups](../../apps/web/src/components/ui/internal/popup-look.ts) use the [small gap](../../apps/web/src/components/ui/internal/spacing.ts) for offset and collision clearance. Keyboard popups are immediate. | The shadcn dialog example uses 200ms. Preserve input-specific behavior when adjusting timing.                                                                                                                                                                                              |
| Choice of actions         | [Review conventions](../../AGENTS.md#conventions) allow one green button per screen or dialog. Keep labels short, use icons only when clear and align repeated actions.                                                                                                                                                        | The [shadcn button API](https://ui.shadcn.com/docs/components/radix/button) offers variants. Orchard also specifies when to use each. These are review judgments.                                                                                                                          |
| Customization             | [Layout utilities](../component-library.md#layout-utilities) allow custom grid tracks, positions and dimensions. [Lint](../component-library.md#lint) protects visual tokens and prohibits component overrides. Shared changes require Jeremy’s explicit approval.                                                             | [shadcn](https://ui.shadcn.com/docs/theming) accepts local classes and [daisyUI](https://daisyui.com/docs/utilities/) exposes theme variables. Request a shared change when the library lacks a needed option.                                                                             |

## Choosing a smaller layout

For a crowded list, try the small gap between repeated rows. Compare the
number of complete rows and whether the labels still read as one group.
If each group has its own surface, try a compact Card.

For a dense desktop toolbar, request compact secondary actions. The
[control sizes](../component-library.md#density) keep standard tap areas
on hybrid devices. Check adjacent hits, wrapping at 200% text, keyboard
focus and the narrowest calendar before adopting a denser layout.
