import type { Occurrence } from "@fridgedoor/calendar/model";
import type { MemberDetails } from "@fridgedoor/domain/members";
import { DateTime } from "effect";
import type { Html } from "effect/ui/html";
import { Avatar } from "./ui/avatar.ts";
import { Row } from "./ui/row.ts";
import { Stack } from "./ui/stack.ts";
import { Text } from "./ui/text.ts";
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
  readonly labels?: {
    readonly allDay?: string;
    readonly unknownOwner?: string;
  };
}

function EventTiming<M>(h: Html.H<M>, { occurrence, locale, timeZone, labels }: EventCardOptions) {
  if (!("startInstant" in occurrence)) {
    const start = DateTime.makeUnsafe(occurrence.start.value);
    const end = DateTime.makeUnsafe(occurrence.end.value);
    const last = DateTime.max(start, DateTime.subtract(end, { days: 1 }));
    const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });

    return [
      Text(h, {
        strong: true,
        element: h.p.attr("dir", "auto"),
        children: [date.formatRange(start.epochMilliseconds, last.epochMilliseconds)],
      }),
      Text(h, { tone: "muted", children: [h.bdi.children(labels?.allDay ?? "All day")] }),
    ];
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

  return [
    sameDay &&
      Text(h, {
        strong: true,
        children: [
          h.time
            .attrs({ datetime: startDate, dir: "auto" })
            .children(
              new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(
                start.epochMilliseconds,
              ),
            ),
        ],
      }),
    Text(h, {
      tone: "muted",
      children: [
        h.time
          .attrs({ datetime: startInstant, dir: "auto" })
          .children(clock(startClock, start.epochMilliseconds)),
        !singleInstant && " – ",
        !singleInstant &&
          h.time
            .attrs({ datetime: endInstant, dir: "auto" })
            .children(clock(clockWithOffset, end.epochMilliseconds)),
      ],
    }),
  ];
}

/**
 * Render the details of a selected occurrence, without its title or a box around them: whatever
 * holds the card, such as a dialog, names the event. Pass the expanded occurrence and display zone.
 */
export function EventCard<M>(h: Html.H<M>, options: EventCardOptions) {
  const { occurrence, owner, labels } = options;
  const { event } = occurrence;
  const location = event.location?.trim();
  const description = event.description?.trim();
  const ownerName = owner?.name.trim();
  const calendarName = options.calendarName?.trim();
  const ownerFallback = owner === null ? "Unowned" : labels?.unknownOwner;

  return Stack(h, {
    element: h.article,
    children: [
      Stack(h, { gap: "xsmall", children: [EventTiming(h, options)] }),
      location && Text(h, { element: h.p.attr("dir", "auto"), children: [location] }),
      owner && ownerName
        ? Row(h, {
            gap: "small",
            children: [
              Avatar(h, { name: ownerName, color: owner.colour, size: "small", decorative: true }),
              Text(h, { element: h.span, children: [h.bdi.children(ownerName)] }),
            ],
          })
        : ownerFallback && Text(h, { children: [ownerFallback] }),
      calendarName && Text(h, { children: ["Calendar: ", h.bdi.children(calendarName)] }),
      description &&
        Text(h, {
          element: h.p.attr("dir", "auto"),
          children: [h.span.class("fd-event-card-description").children(description)],
        }),
    ],
  });
}
