import { presentRead, shownReadValue } from "#domain/api/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { readWaiting } from "#api/queries/retry-failed-read";
import { Alert } from "#components/ui/alert";
import { Avatar } from "#components/ui/avatar";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Grid } from "#components/ui/grid";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { ReadTaskStreaks } from "../queries/read-task-streaks.ts";
import { Member } from "@fridgedoor/domain/members";
import { Id } from "@fridgedoor/domain/shared";
import { TaskRoutineQuery, type TaskStreak } from "@fridgedoor/domain/tasks";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { TasksApi } from "#api/services/api";
import "./task-streaks.css";

export const TaskStreakAudience = UiSchema.TaggedEnum({
  Personal: { memberId: Id, version: Member.fields.version },
  Household: { members: Schema.Array(Member) },
});

const isPersonal = Predicate.isTagged("Personal");

const Message = UiSchema.TaggedEnum({
  ClickedRetry: {},
  FinishedRetryRead: {},
  FocusedRetry: {},
  BlurredRetry: {},
  LoadedStreaks: {},
  WaitedForServerDay: {},
});

const Heading = Html.ref("TaskStreaksHeading", "h3");

export class RefreshTaskStreaks extends Command.Service<RefreshTaskStreaks>()(
  "tasks/RefreshTaskStreaks",
  { invalidates: () => [ReadTaskStreaks] },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

export const TaskStreaksNoDeps = Html.component({
  name: "TaskStreaks",
  props: Schema.Struct({
    target: TaskStreakAudience,
    timeZone: TaskRoutineQuery.fields.timeZone,
    day: Schema.NullOr(TaskRoutineQuery.fields.day),
    zoneVersion: Schema.optional(Schema.Natural),
    density: Schema.optional(Schema.Literal("wall")),
  }),
  model: Schema.Struct({ retryFocused: Schema.Boolean, retrying: Schema.Boolean }),
  message: Message,
  restore: false,
  queries: {
    streaks: {
      query: ReadTaskStreaks,
      dropPrevious: true,
      args: ({ props: { day, timeZone, target, zoneVersion } }) => {
        if (day === null) return undefined;

        const memberRevisions = isPersonal(target)
          ? target.version
          : JSON.stringify(target.members.map(({ id, version }) => [id, version]));

        const args = { day, timeZone, zoneVersion, memberRevisions };

        return isPersonal(target) ? { ...args, memberId: target.memberId } : args;
      },
      onChange: (result) => (AsyncResult.isSuccess(result) ? Message.LoadedStreaks() : undefined),
    },
  },
}).make({
  init: () => ({ retryFocused: false, retrying: false }),
  update: {
    ClickedRetry: ($) =>
      $.model.retrying
        ? $.model
        : $.evolve({ retrying: true }).run(
            RefreshTaskStreaks.make().pipe(
              Command.as(Message.FinishedRetryRead()),
              Command.afterRefetch("30 seconds"),
            ),
          ),
    FinishedRetryRead: ($) => $.evolve({ retrying: false }),
    WaitedForServerDay: ($) =>
      AsyncResult.isSuccess($.queries.streaks) &&
      !$.queries.streaks.waiting &&
      $.props.day !== null &&
      $.queries.streaks.value.today !== $.props.day
        ? $.run(RefreshTaskStreaks.make())
        : $.model,
    FocusedRetry: ($) => $.evolve({ retryFocused: true }),
    BlurredRetry: ($) => $.evolve({ retryFocused: false }),
    LoadedStreaks: ($) =>
      $.model.retryFocused
        ? $.evolve({ retryFocused: false }).run(HtmlCommand.focus(Heading, () => Component.noop))
        : $.model,
  },
  subscriptions: ({ props, queries: { streaks } }) => [
    props.day !== null &&
      AsyncResult.isSuccess(streaks) &&
      streaks.value.today !== props.day &&
      Subscription.make("server-day", props.day, () =>
        Stream.tick("30 seconds").pipe(Stream.drop(1), Stream.as(Message.WaitedForServerDay())),
      ),
  ],
  view: (h, { retrying }) => {
    const { target, density } = h.props;
    const { streaks } = h.queries;
    const last = shownReadValue(streaks);
    const failed = presentRead(streaks).state === "error";
    const personal = isPersonal(target);
    const headingId = h.id("task-streaks-heading");
    const heading = personal ? h.h3 : h.h2;

    const count = (name: string, value: string, basis: "days" | "today") =>
      h.div
        .class(`task-streak-${basis}`)
        .children(
          Text(h, { element: h.dt, size: "caption", tone: "muted", children: [name] }),
          Text(h, { element: h.dd, strong: true, numbers: true, children: [value] }),
        );

    const counts = ({ current, best, todayQualified }: TaskStreak) =>
      Row(h, {
        element: h.dl,
        align: "start",
        gap: "xsmall",
        children: [
          count("Current", days(current), "days"),
          count("Best", days(best), "days"),
          count("Today", todayQualified ? "Qualified" : "Not yet", "today"),
        ],
      });

    const rows = (entries: ReadonlyArray<TaskStreak>) => {
      if (isPersonal(target)) {
        const streak = entries.find(({ memberId }) => memberId === target.memberId);

        return streak === undefined ? Text(h, { children: ["No streak yet."] }) : counts(streak);
      }

      const byMember = new Map(entries.map((streak) => [streak.memberId, streak]));
      const members = target.members.filter(({ id }) => byMember.has(id));

      return members.length === 0
        ? Text(h, { children: ["No household members to show."] })
        : Grid(h, {
            element: h.ul,
            minColumn: "medium",
            children: members.map((member) => {
              const streak = byMember.get(member.id);

              return h.li.key(member.id).children(
                Card(h, {
                  children: [
                    Row(h, {
                      element: h.h3,
                      grow: "last",
                      gap: "small",
                      children: [
                        Avatar(h, {
                          name: member.name,
                          color: member.colour,
                          decorative: true,
                        }),
                        Text(h, {
                          element: h.span.attr("dir", "auto"),
                          strong: true,
                          children: [member.name],
                        }),
                      ],
                    }),
                    streak === undefined ? null : counts(streak),
                  ],
                }),
              );
            }),
          });
    };

    const loadingLine = () => {
      const line = Text(h, { children: ["Loading chore streaks…"] });

      return isPersonal(target)
        ? h.div.class("task-streak-loading").children(
            h.div.attr("aria-hidden", "true").children(
              counts({
                memberId: target.memberId,
                current: 0,
                best: 0,
                todayQualified: false,
              }),
            ),
            line,
          )
        : line;
    };

    const retryButton = Button(h, {
      label: "Try again",
      accessibleLabel: "Try again to load chore streaks",
      pending: retrying,
      onPress: Message.ClickedRetry(),
    });

    return h.section
      .class("task-streaks")
      .attrs({
        "aria-labelledby": headingId,
        "data-density": density,
        "data-audience": personal ? "personal" : "household",
      })
      .children(
        last?.today === h.props.day && reportReadOutage(h, [streaks]),
        Card(h, {
          children: [
            Stack(h, {
              gap: "xsmall",
              children: [
                Text(h, {
                  element: heading.ref(Heading).attrs({ id: headingId, tabindex: "-1" }),
                  strong: true,
                  children: [personal ? "Chore streak" : "Household chore streaks"],
                }),
                Text(h, {
                  tone: "muted",
                  children: ["One personal chore marked done makes today count."],
                }),
              ],
            }),
            h.div
              .attrs({
                "aria-busy": readWaiting(streaks) ? "true" : undefined,
                "aria-live": personal ? "polite" : undefined,
              })
              .children(
                last !== undefined &&
                  (last.today === h.props.day
                    ? rows(last.streaks)
                    : Text(h, { children: ["Waiting for the board and server dates to match…"] })),
                AsyncResult.isInitial(streaks) && loadingLine(),
                Alert(h, {
                  tone: "warning",
                  live: true,
                  message: failed ? "Couldn’t load chore streaks." : undefined,
                }),
              ),
            failed &&
              h.div
                .on("focusin", Message.FocusedRetry())
                .on("focusout", Message.BlurredRetry())
                .children(retryButton),
            retrying &&
              Text(h, {
                element: h.p.attr("role", "status"),
                children: ["Retrying chore streaks…"],
              }),
          ],
        }),
      );
  },
});

export const taskStreaksLayer = Layer.merge(RefreshTaskStreaks.layer, ReadTaskStreaks.layer);

export const TaskStreaks = TaskStreaksNoDeps.pipe(
  Component.provide(taskStreaksLayer.pipe(Layer.provide(TasksApi.layer))),
);
