import { area } from "../endpoint-tool.ts";

const display = area("displays");

const displayId = "Lowercase UUID v4 from Settings → Display on the target browser.";

export const displayTools = [
  display("get", "displays_get", {
    description: "Read a display's preferences and revision by UUID v4 display ID.",
  }),
  display("update", "displays_update", {
    description: "Replace a display's preferences using its current revision.",
  }),
  display("getNightSchedule", "displays_get_night_schedule", {
    description:
      "Read a display's night schedule and revision. Times are local wall-clock times in the display's current time zone.",
  }),
  display("updateNightSchedule", "displays_set_night_schedule", {
    description:
      "Replace a display's night schedule using its current revision. Use HH:mm in the display's current time zone.",
    fields: {
      start: "Local HH:mm when the night schedule begins.",
      end: "Local HH:mm when the night schedule ends.",
    },
  }),
  display("getTodayLayout", "displays_get_today_layout", {
    description:
      "Read a display’s effective Today widget order, visibility, sizes and revision. The catalog includes rewards-progress, hidden by default. Older typed clients must reload or upgrade to read the expanded layout.",
    fields: { id: "UUID v4 Display ID shown in the target browser’s Display settings." },
  }),
  display("updateTodayLayout", "displays_set_today_layout", {
    description:
      "Replace a display’s Today layout or restore its default. Read displays_get_today_layout first and preserve widgets the user did not ask to change.",
    fields: {
      id: "UUID v4 Display ID shown in the target browser’s Display settings.",
      widgets:
        "Ordered entries from displays_get_today_layout, each with id, visible and size (standard or wide). Include each ID once, even if hidden. Set rewards-progress visible to opt in on a display with the renderer. Legacy nine-widget writes preserve that slot and return the expanded layout. Send null to restore the default layout.",
    },
    destructive: true,
    idempotent: true,
    conflictAdvice:
      "Call displays_get_today_layout with this display ID and review the current widget order, visibility and sizes before retrying with its version. If the same revision still conflicts, the saved layout may be unreadable. Ask before resetting with widgets: null, then use the returned revision.",
  }),
  display("getAppearance", "displays_get_appearance", {
    description:
      "Read a display's color scheme, Orchard palette and appearance revision. A display without saved appearance returns system, orchard and revision zero.",
    fields: { id: displayId },
  }),
  display("updateAppearance", "displays_set_appearance", {
    description:
      "Replace a display's color scheme and Orchard palette using its appearance revision. Read with displays_get_appearance first and reuse the original arguments on retry.",
    fields: {
      id: displayId,
      version: "Appearance revision from displays_get_appearance.",
      colorScheme: "Follow the display's device preference with system, or choose light or dark.",
      palette: "Choose orchard (default), cider, plum or slate.",
    },
    destructive: true,
    idempotent: true,
    conflictAdvice:
      "Call displays_get_appearance for this ID, review the latest appearance and use its revision if you still intend to make the change.",
  }),
  display("getScreensaver", "displays_get_screensaver", {
    description:
      "Read a display's demo photo screensaver settings and revision. A display without saved settings returns disabled with a 300-second idle delay and 30-second slide interval.",
    fields: { id: displayId },
  }),
  display("getScreensaverCapability", "displays_get_screensaver_capability", {
    description:
      "Read a display's current screensaver revision, enabled setting and the operator's permission for device-local photos. Permission is separate from the device's consent, photo selection and playback.",
    fields: { id: displayId },
  }),
  display("updateScreensaver", "displays_set_screensaver", {
    description:
      "Replace a display's demo photo screensaver settings using its screensaver revision. Call displays_get_screensaver first, preserve choices the user did not ask to change and reuse the original arguments on retry.",
    fields: {
      id: displayId,
      version: "Screensaver revision from displays_get_screensaver.",
      enabled: "True to opt into the built-in demo photos, or false to turn the screensaver off.",
      idleSeconds:
        "Whole seconds of inactivity before showing the screensaver, from 120 to 3600 inclusive.",
      slideSeconds: "Whole seconds per demo photo, from 10 to 120 inclusive.",
    },
    destructive: true,
    idempotent: true,
    conflictAdvice:
      "Call displays_get_screensaver for this ID, review the latest settings and use their revision if you still intend to make the change.",
  }),
];
