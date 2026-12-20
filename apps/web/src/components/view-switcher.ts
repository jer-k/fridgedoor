import { Schema } from "effect";
import type { Html } from "effect/ui/html";
import { makeRadioGroup } from "effect/ui/kit";
import "./view-switcher.css";

/** The calendar presentations in reading and keyboard navigation order. */
export const CalendarView = Schema.Literals(["agenda", "day", "week", "month", "people"]);

/** The presentation selected by the calendar's owner. */
export type CalendarView = typeof CalendarView.Type;

const CalendarViewGroup = makeRadioGroup({ value: CalendarView });

const labels = { agenda: "Agenda", day: "Day", week: "Week", month: "Month", people: "People" };

const items = CalendarView.literals.map((value) => ({ value }));

/** A controlled selection and the message to send when the user picks a view. */
export interface ViewSwitcherOptions<M> {
  /** Stable instance key. Give each switcher under the same parent a distinct key. */
  readonly key: string;
  /** The calendar owner's current selection. */
  readonly value: CalendarView;
  /** Views available here, in reading and keyboard navigation order. */
  readonly views?: ReadonlyArray<CalendarView> | undefined;
  /** Accessible group name. Defaults to “Calendar view” when omitted or blank. */
  readonly label?: string | undefined;
  /** Map a pick to a parent message. The parent decides when to update `value`. */
  readonly onPick: (value: CalendarView) => M | undefined;
}

/**
 * Draw an Orchard radio group that follows the surrounding density and reading direction.
 * The four- and five-view layouts wrap in groups based on the available space.
 * Set `data-density="wall"` on the surrounding region for larger text and touch targets.
 *
 * @example
 * ```ts
 * ViewSwitcher(h, {
 *   key: "household-calendar",
 *   value: model.view,
 *   onPick: (view) => Message.PickedCalendarView({ view }),
 * })
 * ```
 */
export function ViewSwitcher<M>(h: Html.H<M>, options: ViewSwitcherOptions<M>) {
  const label = options.label?.trim() || "Calendar view";
  const availableItems = options.views?.map((value) => ({ value })) ?? items;

  return CalendarViewGroup(h, {
    key: options.key,
    props: { value: options.value, items: availableItems },
    onEmit: { Picked: ({ value }) => options.onPick(value) },
    view: (group) => {
      const radios = availableItems.map(({ value }) =>
        group
          .radio({ element: h.button.class("fd-view-switcher-radio"), value })
          .children(labels[value]),
      );

      const root = group.root(h.div.class("fd-view-switcher").attr("aria-label", label));

      if (radios.length !== 4 && radios.length !== 5) return root.children(radios);

      const split = Math.ceil(radios.length / 2);

      return root.children(
        h.div.class("fd-view-switcher-row").children(radios.slice(0, split)),
        h.div.class("fd-view-switcher-row").children(radios.slice(split)),
      );
    },
  });
}
