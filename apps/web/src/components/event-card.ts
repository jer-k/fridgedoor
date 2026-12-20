import type { Occurrence } from "@fridgedoor/calendar/model";
import type { MemberDetails } from "@fridgedoor/domain/members";
import { DateTime } from "effect";
import type { Html } from "effect/ui/html";
import { MemberAvatar } from "./member-avatar.ts";
import "./event-card.css";

/** The selected calendar occurrence and its display settings. */
export interface EventCardOptions {
  readonly occurrence: Occurrence;
  /** A valid display time zone. All-day dates keep their original calendar days. */
  readonly timeZone: string;
  /** Defaults to the runtime locale. */
  readonly locale?: string | undefined;
  /** The calendar's resolved owner. Pass null to show the unowned label. */
  readonly owner?: MemberDetails | null | undefined;
  readonly calendarName?: string | undefined;
  /** A document-unique ID if the caller uses the heading to label a container. */
  readonly headingId?: string | undefined;
  readonly labels?: {
    readonly allDay?: string;
    readonly untitled?: string;
    readonly unknownOwner?: string;
  };
}

function EventTiming<M>(h: Html.H<M>, { occurrence, locale, timeZone, labels }: EventCardOptions) {
  if (!("startInstant" in occurrence)) {
    const start = DateTime.makeUnsafe(occurrence.start.value);
    const end = DateTime.makeUnsafe(occurrence.end.value);
    const last = DateTime.max(start, DateTime.subtract(end, { days: 1 }));
    const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });

    return h.p
      .class("fd-event-card-timing")
      .children(
        h.span
          .class("fd-event-card-date")
          .attr("dir", "auto")
          .children(date.formatRange(start.epochMilliseconds, last.epochMilliseconds)),
        h.bdi.children(labels?.allDay ?? "All day"),
      );
  }

  const { startInstant, endInstant } = occurrence;
  const start = DateTime.makeZonedUnsafe(startInstant, { timeZone });
  const end = DateTime.makeZonedUnsafe(endInstant, { timeZone });
  const startDate = DateTime.formatIsoDate(start);
  const sameDay = startDate === DateTime.formatIsoDate(end);
  const singleInstant = startInstant === endInstant;
  const separateOffsets = DateTime.zonedOffset(start) !== DateTime.zonedOffset(end);
  const hasSeconds = start.epochMilliseconds % 60_000 !== 0 || end.epochMilliseconds % 60_000 !== 0;

  const clockOptions: Intl.DateTimeFormatOptions = {
    timeZone,
    year: sameDay ? undefined : "numeric",
    month: sameDay ? undefined : "short",
    day: sameDay ? undefined : "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: hasSeconds ? "2-digit" : undefined,
  };

  const clockWithOffset = new Intl.DateTimeFormat(locale, {
    ...clockOptions,
    timeZoneName: "shortOffset",
  });

  const startClock =
    singleInstant || separateOffsets
      ? clockWithOffset
      : new Intl.DateTimeFormat(locale, clockOptions);

  const clock = (formatter: Intl.DateTimeFormat, milliseconds: number) =>
    formatter.formatToParts(milliseconds).map(({ type, value }, index, parts) => {
      if (type === "timeZoneName") return h.span.class("fd-event-card-offset").children(value);

      if (type !== "literal" || value !== " ") return value;

      const before = parts[index - 1]?.type;
      const after = parts[index + 1]?.type;

      const joinsClock =
        (before === "dayPeriod" && after === "hour") ||
        (after === "dayPeriod" && (before === "minute" || before === "second"));

      return joinsClock ? "\u00a0" : value;
    });

  return h.p.class("fd-event-card-timing").children(
    sameDay &&
      h.time
        .class("fd-event-card-date")
        .attrs({ datetime: startDate, dir: "auto" })
        .children(
          new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(
            start.epochMilliseconds,
          ),
        ),
    h.time
      .attrs({ datetime: startInstant, dir: "auto" })
      .children(clock(startClock, start.epochMilliseconds)),
    !singleInstant && [
      " – ",
      h.time
        .attrs({ datetime: endInstant, dir: "auto" })
        .children(clock(clockWithOffset, end.epochMilliseconds)),
    ],
  );
}

/**
 * Render the full details for a selected occurrence. Pass the expanded occurrence and display zone.
 * In a detail dialog, give the card a `headingId` and set the popup's `aria-labelledby` to that ID
 * so the card's visible heading names the dialog.
 */
export function EventCard<M>(h: Html.H<M>, options: EventCardOptions) {
  const { occurrence, owner, headingId, labels } = options;
  const { event } = occurrence;
  const location = event.location?.trim();
  const description = event.description?.trim();
  const ownerName = owner?.name.trim();
  const calendarName = options.calendarName?.trim();
  const ownerFallback = owner === null ? "Unowned" : labels?.unknownOwner;

  return h.article.class("fd-event-card").children(
    h.h2
      .class("fd-event-card-title")
      .attrs({ id: headingId, dir: "auto" })
      .children(event.title.trim() || (labels?.untitled ?? "Untitled event")),
    EventTiming(h, options),
    location && h.p.attr("dir", "auto").children(location),
    owner && ownerName
      ? h.p
          .class("fd-event-card-owner")
          .children(
            MemberAvatar(h, { member: owner, size: "compact", decorative: true }),
            h.bdi.children(ownerName),
          )
      : ownerFallback && h.p.class("fd-event-card-owner").children(ownerFallback),
    calendarName && h.p.children("Calendar: ", h.bdi.children(calendarName)),
    description && h.p.class("fd-event-card-description").attr("dir", "auto").children(description),
  );
}
