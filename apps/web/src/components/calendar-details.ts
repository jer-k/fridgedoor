import { DiscardQuestion } from "./discard-question.ts";
import type { Occurrence } from "@fridgedoor/calendar/model";
import type { MemberDetails } from "@fridgedoor/domain/members";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { EventCard } from "./event-card.ts";
import { Button, type ButtonOptions } from "./ui/button.ts";
import { Dialog } from "./ui/dialog.ts";
import { Stack } from "./ui/stack.ts";
import { Text } from "./ui/text.ts";
import "./calendar-details.css";

type Details<M, R = never> = { readonly title: string; readonly content: View.Input<M, R> };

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
  return {
    title: occurrence.event.title.trim() || "Untitled event",
    content: EventCard(h, {
      occurrence,
      locale,
      timeZone,
      calendarName: metadata.calendarName,
      owner: metadata.owner,
      labels: { unknownOwner: "Owner unknown" },
    }),
  };
}

/** Summarize the visible occurrences for the selected day. */
export function dayDetails<M, R = never>(
  h: Html.H<M>,
  dateLabel: string,
  occurrences: ReadonlyArray<Occurrence>,
  schedule?: View.Content<M, R>,
): Details<M, R> {
  const summary = Text(h, {
    children: [
      `${occurrences.length} scheduled · ${occurrences.filter((item) => !("startInstant" in item)).length} all day`,
    ],
  });

  return {
    title: `Schedule for ${dateLabel}`,
    content: [summary, schedule],
  };
}

/** The stable popup ID shared by this dialog and its triggers. */
export function calendarDetailsId<M>(h: Html.H<M>) {
  return h.id("calendar-details");
}

/** What surrounds the details, and how focus finds its way into and out of them. */
export interface CalendarDetailsOptions<M, Content, RE = never> {
  /** The `id` of the control the details are open for, which gets focus back. */
  readonly triggerId?: string | undefined;
  /** For focusing "Close" after the content that had focus is replaced. */
  readonly closeRef?: ButtonOptions<M, never, "Close">["ref"];
  /** Status, secondary actions and editors, under the details. */
  readonly content?: Content | undefined;
  /** The one action beside "Close". */
  readonly edit?: View.Content<M, RE> | false | undefined;
  /** A nested question so Keep editing returns to the same details. */
  readonly discard?: Parameters<typeof DiscardQuestion<M>>[1];
  /** For details that hold a draft, which a stray press must not close. */
  readonly keepOpenOnOutsidePress?: boolean | undefined;
}

/** An event or day summary in a dialog. */
export function CalendarDetails<
  M,
  RD = never,
  const Content extends View.Children<M> = [],
  RE = never,
>(
  h: Html.H<M>,
  details: Details<M, RD> | null,
  onClose: M,
  options: CalendarDetailsOptions<M, Content, RE> = {},
) {
  const content = Stack(h, { children: [details?.content, options.content] });
  const question = options.discard && DiscardQuestion(h, options.discard);

  return Dialog<M, View.Requirements<typeof content | typeof question>, RE>(h, {
    id: calendarDetailsId(h),
    open: details !== null,
    title: details?.title ?? "",
    onClose,
    focusTitle: true,
    ...(options.triggerId !== undefined && { triggerId: options.triggerId }),
    ...(options.keepOpenOnOutsidePress && { keepOpenOnOutsidePress: true }),
    children: [content, question],
    actions: (close) => [
      Button(h, { label: "Close", part: close, ref: options.closeRef }),
      options.edit,
    ],
  });
}
