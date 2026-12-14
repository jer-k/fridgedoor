import type { IcsFeedAlias } from "@fridgedoor/domain/ics-feed-aliases";
import { Context, type Redacted } from "effect";

export type PrivateIcsFeedAlias = typeof IcsFeedAlias.Type & {
  readonly url: Redacted.Redacted<string>;
  readonly secretTokens: ReadonlyArray<Redacted.Redacted<string>>;
};

export const icsAliasReferencePrefix = "ics-alias:";

export const icsAliasUnavailable = "Private ICS feed alias is unavailable";

const calendarPrefix = "ics-alias-";

export const icsAliasCalendarId = (id: string) => calendarPrefix + id;

export const icsAliasIdForCalendar = (calendarId: string) =>
  calendarId.startsWith(calendarPrefix) ? calendarId.slice(calendarPrefix.length) : undefined;

export const IcsFeedAliases = Context.Reference<ReadonlyMap<string, PrivateIcsFeedAlias>>(
  "@fridgedoor/server/IcsFeedAliases",
  { defaultValue: () => new Map() },
);
