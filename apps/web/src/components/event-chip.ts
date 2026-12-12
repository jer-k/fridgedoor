import type { Html } from "effect/ui/html";
import "./event-chip.css";

/** Display text for one event on a date chosen by the caller. */
export interface EventChipOptions {
  readonly title: string;
  /** A time label formatted by the caller for the display locale and time zone. */
  readonly time?: string | undefined;
  /** A CSS hex colour for the calendar marker. Other values use Orchard's accent. */
  readonly colour?: string | undefined;
  /** Show the marker, which defaults to visible when a colour is supplied. */
  readonly marker?: boolean | undefined;
}

const hexColour = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/iu;

/**
 * Render a compact event label in a date's overflow list or an existing event button.
 * Use `event(h.button.key(key)).children(EventChip(h, { title, time }))` with the
 * month grid's event part. The button owns its accessible name, focus and press
 * handling. A plain native button can derive its name from the full text, which
 * stays in the DOM when the chip truncates visually.
 */
export function EventChip<M>(h: Html.H<M>, { title, time, colour, marker }: EventChipOptions) {
  const displayTitle = title.trim() || "Untitled event";
  const timeLabel = time?.trim();
  const markerColour = colour?.trim();
  const showMarker = marker ?? Boolean(markerColour);

  return h.span.class("fd-event-chip").children(
    showMarker &&
      h.span
        .class("fd-event-chip-marker")
        .attr("aria-hidden", "true")
        .style({
          "--fd-event-chip-colour":
            markerColour && hexColour.test(markerColour) ? markerColour : undefined,
        }),
    h.bdi.class("fd-event-chip-title").children(displayTitle),
    timeLabel && " ",
    timeLabel && h.bdi.class("fd-event-chip-time").children(timeLabel),
  );
}
