import { BoardReadFailed } from "#tasks/queries/board-read-failed";
import { ReadTaskStreaks } from "#tasks/queries/read-task-streaks";
import type { Member } from "@fridgedoor/domain/members";
import type { TaskStreaks } from "@fridgedoor/domain/tasks";
import { Effect, Layer } from "effect";
import { Case } from "effect/ui/testing";
import {
  RefreshTaskStreaks,
  TaskStreakAudience,
  TaskStreaksNoDeps,
} from "#tasks/components/task-streaks";

export const streakMembers = [
  { id: "ada", name: "Ada", colour: "#367951", version: "1" },
  { id: "max", name: "Maximiliana Rivera-Hernández", colour: "#6961bd", version: "1" },
  { id: "sam", name: "Sam", colour: "#167586", version: "1" },
] satisfies ReadonlyArray<typeof Member.Type>;

interface StreakRead {
  readonly day: string;
  readonly memberId?: string;
}

export const streakSnapshot = (
  { day, memberId }: StreakRead,
  members: ReadonlyArray<typeof Member.Type> = streakMembers,
): TaskStreaks => ({
  today: day,
  streaks: members.flatMap(({ id }) =>
    memberId !== undefined && id !== memberId
      ? []
      : [
          {
            memberId: id,
            current: id === "ada" ? 3 : 0,
            best: id === "ada" ? 12 : 0,
            todayQualified: id === "ada",
          },
        ],
  ),
});

export const streakReads = (
  fetch: (query: StreakRead) => Effect.Effect<TaskStreaks, BoardReadFailed>,
) => Layer.merge(RefreshTaskStreaks.layer, ReadTaskStreaks.toLayer(fetch));

const props = { timeZone: "UTC", day: "2026-12-01" };

const personal = {
  ...props,
  target: TaskStreakAudience.Personal({ memberId: "ada", version: "1" }),
};

const available = streakReads((query) => Effect.succeed(streakSnapshot(query)));

export const TaskStreakCases = Case.make(TaskStreaksNoDeps, {
  defaults: { props: personal, layer: available },
  household: {
    props: { ...props, target: TaskStreakAudience.Household({ members: streakMembers }) },
    layer: available,
  },
  unavailable: {
    props: personal,
    layer: streakReads(() => Effect.fail(new BoardReadFailed())),
  },
});
