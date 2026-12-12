import type { Occurrence } from "@fridgedoor/calendar/model";
import type { MemberDetails } from "@fridgedoor/domain/calendar";
import { type Renderer, View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { EventCard } from "./event-card.ts";
import "./calendar-details.css";

type Details<M> = { readonly content: View.Content<M> } & (
  | { readonly title: string }
  | { readonly headingId: string }
);

/** Show the selected occurrence in the display's locale and time zone. */
export function eventDetails<M>(
  h: Html.H<M>,
  occurrence: Occurrence,
  locale: string,
  timeZone: string,
  metadata: {
    readonly calendarName?: string | undefined;
    readonly owner?: MemberDetails | null | undefined;
  } = {},
): Details<M> {
  const headingId = h.id("calendar-event-details-title");

  return {
    headingId,
    content: EventCard(h, {
      occurrence,
      locale,
      timeZone,
      calendarName: metadata.calendarName,
      owner: metadata.owner,
      labels: { unknownOwner: "Owner unknown" },
      headingId,
    }),
  };
}

/** Summarize the visible occurrences for the selected day. */
export function dayDetails<M>(
  h: Html.H<M>,
  dateLabel: string,
  occurrences: ReadonlyArray<Occurrence>,
  schedule?: View.Content<M>,
): Details<M> {
  const summary = h.p.children(
    `${occurrences.length} scheduled · ${occurrences.filter((item) => !("startInstant" in item)).length} all day`,
  );

  return {
    title: `Schedule for ${dateLabel}`,
    content: schedule === undefined ? summary : h.div(summary, schedule),
  };
}

/** The stable popup ID shared by this dialog and its triggers. */
export function calendarDetailsId<M>(h: Html.H<M>) {
  return h.id("calendar-details");
}

/** An event or day summary with optional actions and opener and close-button focus targets. */
export function CalendarDetails<M, Actions extends View.Children<M> = []>(
  h: Html.H<M>,
  details: Details<M> | null,
  onClose: M,
  triggerId?: string,
  closeRef?: Renderer.Ref<HTMLButtonElement>,
  actions?: Actions,
  disablePointerDismissal?: boolean,
) {
  const close = h.button.class("calendar-action");

  return Dialog(h, {
    props: {
      id: calendarDetailsId(h),
      open: details !== null,
      ...(triggerId !== undefined && { triggerId }),
      ...(disablePointerDismissal && { disablePointerDismissal }),
    },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => onClose,
      Settled: () => undefined,
    },
    view: (dialog) =>
      dialog
        .portal(h.div)
        ?.children(
          dialog.backdrop(h.div.class("calendar-backdrop")),
          dialog
            .viewport(h.div.class("calendar-viewport"))
            .children(
              dialog
                .popup(
                  h.div
                    .class("calendar-details")
                    .attr(
                      "aria-labelledby",
                      details && "headingId" in details ? details.headingId : undefined,
                    ),
                )
                .children(
                  details && "title" in details && dialog.title(h.h2).children(details.title),
                  details?.content,
                  actions,
                  dialog
                    .initialFocus(
                      dialog.close(closeRef === undefined ? close : close.ref(closeRef)),
                    )
                    .children("Close"),
                ),
            ),
        ) ?? View.text(""),
  });
}
