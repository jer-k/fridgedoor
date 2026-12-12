import type { Occurrence } from "@fridgedoor/calendar/model";
import type { MemberDetails } from "@fridgedoor/domain/calendar";
import { DateTime } from "effect";
import type { Html } from "effect/ui/html";
import { MemberAvatar } from "./member-avatar.ts";
import "./up-next-card.css";

/** An expanded occurrence with resolved UTC start and end instants. */
export type UpNextOccurrence = Extract<Occurrence, { readonly startInstant: string }>;

/** The parent selects the occurrence and supplies the display's clock and time zone. */
export interface UpNextCardOptions {
  readonly occurrence: UpNextOccurrence;
  /** Current instant in epoch milliseconds. */
  readonly now: number;
  /** Display time zone, already validated as an IANA zone by the caller. */
  readonly timeZone: string;
  /** Locale used to format times and durations. Defaults to the runtime locale. */
  readonly locale?: string | undefined;
  /** The calendar's owner, when known. A household member may be passed directly. */
  readonly owner?: MemberDetails | null | undefined;
}

const minute = 60_000;

function durationLabel(elapsed: number, locale: string | undefined) {
  const format = (value: number, unit: string) =>
    new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short" }).format(value);

  if (elapsed < minute) return format(Math.floor(elapsed / 1_000), "second");

  const minutes = Math.floor(elapsed / minute);
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;

  if (hours === 0) return format(remainder, "minute");

  if (remainder === 0) return format(hours, "hour");

  return new Intl.ListFormat(locale, { style: "narrow", type: "unit" }).format([
    format(hours, "hour"),
    format(remainder, "minute"),
  ]);
}

/** Render today's selected timed event as a standalone panel under the page heading. */
export function UpNextCard<M>(
  h: Html.H<M>,
  { occurrence, now, timeZone, locale, owner }: UpNextCardOptions,
) {
  const { event, startInstant, endInstant } = occurrence;
  const current = DateTime.makeZonedUnsafe(now, { timeZone });
  const start = DateTime.makeZonedUnsafe(startInstant, { timeZone });
  const end = DateTime.makeZonedUnsafe(endInstant, { timeZone });
  const untilStart = start.epochMilliseconds - now;
  const duration = end.epochMilliseconds - start.epochMilliseconds;
  const upcoming = untilStart > 0;
  const ongoing = !upcoming && now < end.epochMilliseconds;

  const showOffset =
    DateTime.zonedOffset(current) !== DateTime.zonedOffset(start) ||
    DateTime.zonedOffset(start) !== DateTime.zonedOffset(end);

  const today = DateTime.formatIsoDate(current);

  const clockLabel = (instant: DateTime.Zoned) => {
    const day = DateTime.formatIsoDate(instant);
    const sameDay = day === today;

    return DateTime.format(instant, {
      locale,
      hour: "numeric",
      minute: "2-digit",
      month: sameDay ? undefined : "short",
      day: sameDay ? undefined : "numeric",
      year: day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
      timeZoneName: showOffset ? "shortOffset" : undefined,
    });
  };

  let status = "Ended";
  let timing;

  if (upcoming) {
    const roundedWait = Math.ceil(untilStart / minute) * minute;

    status = "Up next";
    timing = h.span.children(
      untilStart < minute ? "In under a minute" : `In ${durationLabel(roundedWait, locale)}`,
    );
  } else if (ongoing) {
    status = "Happening now";
    timing = h.span.children(
      "Until ",
      h.time.attr("datetime", endInstant).children(clockLabel(end)),
    );
  } else if (untilStart === 0) {
    status = "Starting now";
  }

  const location = event.location?.trim();
  const ownerName = owner?.name.trim();

  return h.article.class("fd-up-next-card").children(
    h.header.children(
      h.p.class("fd-up-next-card-status").children(h.strong.children(status), " ", timing),
      h.h2
        .class("fd-up-next-card-title")
        .attr("dir", "auto")
        .children(event.title.trim() || "Untitled event"),
    ),
    h.div
      .class("fd-up-next-card-meta")
      .children(
        h.p
          .class("fd-up-next-card-details")
          .children(
            h.time
              .class("fd-up-next-card-start")
              .attr("datetime", startInstant)
              .children(clockLabel(start)),
            " ",
            duration > 0 &&
              h.span.children(
                h.span.class("fd-up-next-card-label").children("Duration "),
                durationLabel(duration, locale),
              ),
            " ",
            location && h.bdi.children(location),
          ),
        owner &&
          ownerName &&
          h.p
            .class("fd-up-next-card-owner")
            .children(
              MemberAvatar(h, { member: owner, size: "compact", decorative: true }),
              h.span.class("fd-up-next-card-label").children("Calendar owner: "),
              h.bdi.children(ownerName),
            ),
      ),
  );
}
