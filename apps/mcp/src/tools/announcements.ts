import { area } from "../endpoint-tool.ts";

const announcement = area("announcements");

const target = {
  announcementId: "Announcement ID from announcements_list.",
  version: "Last-read version. Keep the original version and arguments when retrying a request.",
};

const text = "Nonblank plain text of up to 1,000 UTF-16 code units. Line breaks are allowed.";

const review = "Call announcements_list and review the current announcement before retrying.";

export const announcementTools = [
  announcement("list", "announcements_list", {
    description: "List shared household announcements, pinned first, with their versions.",
    output: "announcements",
  }),
  announcement("create", "announcements_create", {
    description: "Post an unpinned announcement for the household. Reuse the ID and text on retry.",
    fields: { id: "Fresh client-generated ID, preferably a UUID. Use each ID once.", text },
    conflictAdvice:
      "Call announcements_list to check this ID. Deleted IDs stay reserved and do not appear in the list. If this was a retry, confirm before reposting. Use a fresh ID for a new announcement.",
    idempotent: true,
  }),
  announcement("update", "announcements_update", {
    description: "Replace the text of an existing household announcement.",
    fields: { ...target, text },
    destructive: true,
    conflictAdvice: review,
    idempotent: true,
  }),
  announcement("setPinned", "announcements_set_pinned", {
    description: "Pin or unpin a household announcement using its observed version.",
    fields: { ...target, pinned: "Set to true to pin or false to unpin." },
    conflictAdvice: review,
    idempotent: true,
  }),
  announcement("remove", "announcements_delete", {
    description: "Delete a household announcement using its observed version.",
    fields: target,
    conflictAdvice: review,
    destructive: true,
    idempotent: true,
  }),
];
