import type { Html } from "effect/ui/html";

export interface EventChipOptions {
  readonly title: string;
  readonly time?: string | undefined;
  /** A CSS hex colour for the calendar marker. Other values use Orchard's accent. */
  readonly colour?: string | undefined;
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

  return h.span
    .class("fd-event-chip inline-flex min-w-0 max-w-full items-center text-start align-middle")
    .style({ gap: "0.4em" })
    .children(
      showMarker &&
        h.span
          .class("fd-event-chip-marker size-[0.5em] shrink-0 rounded-full bg-accent")
          .attr("aria-hidden", "true")
          .style({
            backgroundColor:
              markerColour && hexColour.test(markerColour) ? markerColour : undefined,
          }),
      h.bdi
        .class("fd-event-chip-title min-w-0 truncate")
        .style({ fontWeight: "650" })
        .children(displayTitle),
      timeLabel && " ",
      timeLabel &&
        h.bdi
          .class("fd-event-chip-time max-w-[45%] min-w-0 shrink-0 truncate tabular-nums")
          .style({ fontSize: "0.875em" })
          .children(timeLabel),
    );
}
