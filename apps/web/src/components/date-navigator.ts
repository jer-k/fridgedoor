import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Heading } from "#components/ui/heading";
import { IconButton } from "#components/ui/icon-button";
import { chevronLeft } from "#components/ui/icons/chevron-left";
import { chevronRight } from "#components/ui/icons/chevron-right";
import { Row } from "#components/ui/row";

/** The caller's localized labels, navigation boundaries and messages. */
export interface DateNavigatorOptions<M, Action> {
  /** The formatted day or range to display and announce. */
  readonly label: string;
  /**
   * Set while `label` stands in for a date that isn't known yet. The first
   * date then appears unannounced, and only later changes are read out: a live
   * region says nothing about what it holds when it is inserted.
   */
  readonly loading?: boolean | undefined;
  /** The localized name of the backward action, such as “Previous week”. */
  readonly previousLabel: string;
  /** The localized name of the forward action, such as “Next week”. */
  readonly nextLabel: string;
  /** The localized Today action label. Defaults to “Today”. */
  readonly todayLabel?: string | undefined;
  readonly previousDisabled?: boolean | undefined;
  readonly nextDisabled?: boolean | undefined;
  readonly todayDisabled?: boolean | undefined;
  readonly onPrevious: M;
  readonly onNext: M;
  readonly onToday: M;
  /** An additional action alongside the day controls. */
  readonly action?: Action | undefined;
}

/**
 * Render a controlled date navigation header. The parent handles each press and
 * supplies the new label and boundaries. Disabled buttons retain keyboard focus.
 * The control order follows the surrounding direction.
 */
export function DateNavigator<M, S, const Action extends View.Input<M, S> = never>(
  h: Html.H<M>,
  options: DateNavigatorOptions<M, Action>,
): View.Element<M, NoInfer<View.Requirements<Action>>> {
  const heading = Heading(h, {
    level: 2,
    size: "subtitle",
    children: [h.bdi.attr("dir", "auto").children(options.label)],
  });

  const label = options.loading
    ? h.div.key("waiting").children(heading)
    : h.div.key("date").attrs({ "aria-live": "polite", "aria-atomic": "true" }).children(heading);

  const controls = Row(h, {
    gap: "small",
    children: [
      IconButton(h, {
        icon: chevronLeft,
        label: options.previousLabel,
        disabled: options.previousDisabled,
        keepFocusWhenDisabled: true,
        onPress: options.onPrevious,
      }),
      IconButton(h, {
        icon: chevronRight,
        label: options.nextLabel,
        disabled: options.nextDisabled,
        keepFocusWhenDisabled: true,
        onPress: options.onNext,
      }),
      Button(h, {
        label: options.todayLabel ?? "Today",
        disabled: options.todayDisabled,
        onPress: options.onToday,
      }),
      options.action,
    ],
  });

  return Card(h, {
    children: [Row(h, { justify: "between", children: [label, controls] })],
  });
}
