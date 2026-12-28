import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Text } from "#components/ui/text";
import type { Html } from "effect/ui/html";

/**
 * Say that a calendar read is under way. A view that draws this below its grid keeps drawing it
 * with a non-breaking space afterwards, so that nothing moves when the events arrive.
 */
export const calendarStatus = <M>(h: Html.H<M>, message: string) =>
  Text(h, { element: h.p.attr("role", "status"), tone: "muted", children: [message] });

/** A failed calendar read, with its way to try again. */
export const calendarFailure = <M>(h: Html.H<M>, message: string, retry: M) =>
  Alert(h, {
    tone: "danger",
    live: true,
    message,
    action: Button(h, { label: "Try again", onPress: retry }),
  });
