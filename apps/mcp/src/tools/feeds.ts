import { area } from "../endpoint-tool.ts";

const google = area("google");

const alias = area("icsFeedAliases");

export const feedTools = [
  google("status", "google_status", {
    description:
      "Check whether Google Calendar integration and its web authorization flow are enabled.",
  }),
  alias("list", "ics_feed_aliases_list", {
    description: "List the IDs and labels of provisioned ICS feed aliases.",
    output: "aliases",
  }),
];
