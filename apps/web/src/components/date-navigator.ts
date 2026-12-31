import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Heading } from "#components/ui/heading";
import { chevronLeft } from "#components/ui/icons/chevron-left";
import { chevronRight } from "#components/ui/icons/chevron-right";
import { Row } from "#components/ui/row";

export interface DateNavigatorOptions<M, Action> {
  readonly label: string;
  /**
   * Set while `label` stands in for a date that isn't known yet. The first
   * date then appears unannounced, and only later changes are read out: a live
   * region says nothing about what it holds when it is inserted.
   */
  readonly loading?: boolean | undefined;
  readonly previousLabel: string;
  readonly nextLabel: string;
  readonly todayLabel?: string | undefined;
  readonly previousDisabled?: boolean | undefined;
  readonly nextDisabled?: boolean | undefined;
  readonly todayDisabled?: boolean | undefined;
  readonly onPrevious: M;
  readonly onNext: M;
  readonly onToday: M;
  readonly action?: Action | undefined;
}

/**
 * Render a controlled date navigation header. The parent handles each press and
 * supplies the new label and boundaries. The previous and next arrows retain focus at a range boundary.
 * The control order follows the surrounding direction.
 */
export function DateNavigator<M, S, const Action extends View.Input<M, S> = never>(
  h: Html.H<M>,
  options: DateNavigatorOptions<M, Action>,
): View.Element<M, NoInfer<View.Requirements<Action>>> {
  const heading = Heading(h, {
    level: 2,
    children: [h.bdi.attr("dir", "auto").children(options.label)],
  });

  const label = h.div
    .key(options.loading ? "waiting" : "date")
    .class(
      "min-w-0 @lg/navigator:min-h-button-hit @lg/navigator:basis-44 @lg/navigator:grow @lg/navigator:content-center",
    )
    .attrs(options.loading ? {} : { "aria-live": "polite", "aria-atomic": "true" })
    .children(heading);

  const controls = Row(h, {
    gap: "small",
    children: [
      h.span.class("flex rtl:-scale-x-100").children(
        Button(h, {
          iconOnly: true,
          icon: chevronLeft,
          label: options.previousLabel,
          disabled: options.previousDisabled,
          keepFocusWhenDisabled: true,
          onPress: options.onPrevious,
        }),
      ),
      h.span.class("flex rtl:-scale-x-100").children(
        Button(h, {
          iconOnly: true,
          icon: chevronRight,
          label: options.nextLabel,
          disabled: options.nextDisabled,
          keepFocusWhenDisabled: true,
          onPress: options.onNext,
        }),
      ),
      Button(h, {
        label: options.todayLabel ?? "Today",
        disabled: options.todayDisabled,
        onPress: options.onToday,
      }),
      options.action,
    ],
  });

  return Card(h, {
    children: [
      h.div
        .class("@container/navigator")
        .children(
          h.div
            .class(
              "flex flex-col-reverse gap-related @lg/navigator:flex-row @lg/navigator:items-start @lg/navigator:gap-4",
            )
            .children(label, controls),
        ),
    ],
  });
}
