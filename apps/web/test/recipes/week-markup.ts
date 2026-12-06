import type { Component, Renderer } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { TimeGrid } from "@fridgedoor/calendar/ui/time-grid";
import type { DragArea } from "@fridgedoor/components/dnd";

interface WeekDrag {
  readonly area: Component.Headless.Parts<typeof DragArea>;
  readonly movable: ReadonlySet<string>;
}

interface WeekMarkupOptions {
  readonly drag?: WeekDrag;
  readonly focusRef?: (day: string, minutes?: number) => Renderer.Ref<HTMLButtonElement>;
}

/** Compose the grid with optional drag parts and consumer focus refs. */
export function WeekMarkup<M>(
  h: Html.Tags<M>,
  grid: Component.Headless.Parts<typeof TimeGrid>,
  { drag, focusRef }: WeekMarkupOptions = {},
) {
  const focusableButton = (key: string, day: string, minutes?: number) => {
    const button = h.button.key(key);

    return focusRef === undefined ? button : button.ref(focusRef(day, minutes));
  };

  const eventButton = (event: (typeof grid.allDayEvents)[number]) => {
    const button = h.button.key(event.key);

    const item = drag?.movable.has(event.occurrenceId)
      ? drag.area.item(button, event.occurrenceId)
      : button;

    return event
      .button(item)
      .children(
        event.allDay ? null : event.timePart(h.span).children(event.time),
        event.titlePart(h.span).children(event.title),
      );
  };

  return grid.root(h.section).children(
    grid.frame(h.div).children(
      grid.schedule(h.div).children(
        grid.dayBand(h.div).children(
          grid
            .dayHeaders(h.div)
            .children(
              grid.days.map(({ day, label, header }) =>
                header(focusableButton(day, day)).children(label),
              ),
            ),
          (drag !== undefined || grid.allDayEvents.length > 0) &&
            grid.allDayStrip(h.div).children(
              grid.allDayLabelPart(h.span).children(grid.allDayLabel),
              drag === undefined
                ? null
                : grid.days.map(({ day, allDayCell }) =>
                    allDayCell(drag.area.zone(h.div.key(day), `${day}/all-day`)).attr(
                      "aria-hidden",
                      "true",
                    ),
                  ),
              grid.allDayEvents.map(eventButton),
              grid.days.map(({ day, overflow }) =>
                overflow?.button(h.button.key(day)).children(overflow.label),
              ),
            ),
        ),
        grid.scroller(h.div).children(
          grid.timeline(h.div).children(
            grid
              .timeAxis(h.div)
              .children(
                grid.hours.map(({ hour, label, labelPart }) =>
                  labelPart(h.span.key(String(hour))).children(label),
                ),
              ),
            grid.days.map(({ day, column, slots, events, nowLine }) =>
              column(h.div.key(day)).children(
                slots.map(({ key, minutes, button }) => {
                  const slot = focusableButton(key, day, minutes);

                  return drag === undefined
                    ? button(slot)
                    : button(drag.area.zone(slot, `${day}/${minutes}`));
                }),
                events.map(eventButton),
                nowLine?.(h.div),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
