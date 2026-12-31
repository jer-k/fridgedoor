import type { Occurrence } from "@fridgedoor/calendar/model";
import type { MemberDetails } from "@fridgedoor/domain/members";
import { DateTime } from "effect";
import type { Html } from "effect/ui/html";
import { Avatar } from "#components/ui/avatar";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";

export interface EventCardOptions {
  readonly occurrence: Occurrence;
  /** A valid display time zone. All-day dates keep their original calendar days. */
  readonly timeZone: string;
  readonly locale?: string | undefined;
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
      if (type === "timeZoneName") return h.span.class("whitespace-nowrap").children(value);

      if (type !== "literal" || value !== " ") return value;

      const before = parts[index - 1]?.type;
      const after = parts[index + 1]?.type;

      const joinsClock =
        (before === "dayPeriod" && after === "hour") ||
        (after === "dayPeriod" && (before === "minute" || before === "second"));

      return joinsClock ? "\u00a0" : value;
    });

  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone });

  if (!sameDay) {
    const endpoint = (instant: string, milliseconds: number, formatter: Intl.DateTimeFormat) =>
      h.time
        .attrs({ datetime: instant, dir: "auto" })
        .class("col-span-full grid grid-cols-subgrid items-baseline")
        .children(
          Text(h, { element: h.span, strong: true, children: [date.format(milliseconds)] }),
          " ",
          Text(h, { element: h.span, tone: "muted", children: [clock(formatter, milliseconds)] }),
        );

    return h.div
      .class("@container/overnight")
      .children(
        h.div
          .class(
            "grid grid-cols-1 gap-x-related gap-y-1 @3xs/overnight:grid-cols-[fit-content(45%)_minmax(0,1fr)]",
          )
          .children(
            endpoint(startInstant, start.epochMilliseconds, startClock),
            endpoint(endInstant, end.epochMilliseconds, clockWithOffset),
          ),
      );
  }

  return [
    Text(h, {
      strong: true,
      children: [
        h.time
          .attrs({ datetime: startDate, dir: "auto" })
          .children(date.format(start.epochMilliseconds)),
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
          children: [h.span.class("whitespace-pre-wrap").children(description)],
        }),
    ],
  });
}
