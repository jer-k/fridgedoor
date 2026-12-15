import { area } from "../endpoint-tool.ts";

const google = area("google");

const caldav = area("caldav");

const alias = area("icsFeedAliases");

export const feedTools = [
  google("status", "google_status", {
    description:
      "Check whether Google Calendar integration and its web authorization flow are enabled.",
  }),
  google("listCalendars", "google_calendars_list", {
    description: "Discover readable calendars for a known connected Google account ID.",
    output: "calendars",
    openWorld: true,
  }),
  caldav("listCalendars", "caldav_calendars_list", {
    description: "Discover calendars for a known connected CalDAV account ID.",
    output: "calendars",
    openWorld: true,
  }),
  alias("list", "ics_feed_aliases_list", {
    description: "List the IDs and labels of provisioned ICS feed aliases.",
    output: "aliases",
  }),
];
