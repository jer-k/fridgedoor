import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { TaskCompletionTarget, TaskOccurrence } from "@fridgedoor/domain/tasks";
import { ChoreProgressCard } from "../../src/components/chore-progress-card.ts";
import { Button } from "#components/ui/button";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { Row } from "#components/ui/row";
import { Text } from "#components/ui/text";
import { exampleOccurrence, household } from "../tasks/board-fixtures.ts";

const table = exampleOccurrence("table", { title: "Set the table", assignees: ["ada", "max"] });

const bag = exampleOccurrence("swim-bag", {
  title: "Pack swim bag",
  partOfDay: "morning",
  completion: "each",
  assignees: ["ada", "max"],
});

const slot = (
  status: TaskOccurrence["slots"][number]["status"],
  memberId: string | null = null,
) => ({
  status,
  memberId,
  at: null,
  completedBy: status === "done" ? memberId : null,
});

const mixed = [
  table,
  { ...bag, slots: [slot("done", "ada")] },
  table,
  { ...bag, slots: [slot("pending", "max")] },
  exampleOccurrence("herbs", { title: "Water the herbs", slots: [slot("skipped")] }),
  exampleOccurrence("towels", { title: "Hang up the towels", slots: [slot("missed")] }),
  exampleOccurrence("recycling", { title: "Take out recycling", slots: [slot("late")] }),
];

const samples = {
  mixed,
  saving: [table, { ...bag, slots: [slot("pending", "max")] }],
  empty: [],
  long: [
    exampleOccurrence("porch", {
      title: "Sweep the front porch and shake out the doormat",
      assignees: ["ada", "max"],
      partOfDay: "afternoon",
      slots: [slot("late")],
    }),
    exampleOccurrence("library", {
      title: "Put the library books and returns by the front door",
      assignees: ["rosa"],
      partOfDay: "evening",
    }),
  ],
  done: [
    exampleOccurrence("pets", {
      title: "Fill the dog’s water bowl",
      assignees: ["sam"],
      slots: [slot("done")],
    }),
    exampleOccurrence("dishwasher", {
      title: "Unload the dishwasher",
      assignees: ["max"],
      slots: [slot("done")],
    }),
  ],
  "read-only": [
    exampleOccurrence("plants", {
      title: "Water the porch plants",
      assignees: ["ada"],
      partOfDay: "evening",
      slots: [slot("done")],
    }),
    exampleOccurrence("lunch", {
      title: "Put tomorrow’s lunch boxes in the fridge",
      assignees: ["rosa"],
    }),
  ],
} satisfies Record<string, ReadonlyArray<TaskOccurrence>>;

export const ChoreProgressCardExampleMessage = UiSchema.TaggedEnum({
  ToggledChore: { target: TaskCompletionTarget, checked: Schema.Boolean },
  RetriedChores: {},
});

export const choreProgressCardExampleProps = Schema.Struct({
  sample: Schema.Literals(["mixed", "saving", "empty", "long", "done", "read-only"]),
  density: Schema.optionalKey(Schema.Literal("wall")),
  accessibleLabel: Schema.optionalKey(Schema.String),
  inStory: Schema.optionalKey(Schema.Boolean),
});

export const ChoreProgressCardExample = Html.component({
  name: "ChoreProgressCardExample",
  props: choreProgressCardExampleProps,
  model: Schema.Struct({ occurrences: Schema.Array(TaskOccurrence), readOnly: Schema.Boolean }),
  message: ChoreProgressCardExampleMessage,
  events: ChoreProgressCardExampleMessage,
}).make({
  init: ({ props }) => ({
    occurrences: samples[props.sample],
    readOnly: props.sample === "read-only",
  }),
  update: {
    RetriedChores: ($) => $.evolve({ readOnly: false }),
    ToggledChore: ($, message) => {
      const { target, checked } = message;

      return $.evolve({
        occurrences: $.model.occurrences.map((occurrence) =>
          occurrence.taskId === target.taskId &&
          occurrence.occurrenceKey === target.occurrenceKey &&
          occurrence.partOfDay === target.partOfDay
            ? {
                ...occurrence,
                slots: occurrence.slots.map((current) =>
                  current.memberId === target.memberId
                    ? slot(checked ? "done" : "pending", current.memberId)
                    : current,
                ),
              }
            : occurrence,
        ),
      }).emit(message);
    },
  },
  view: (h, { occurrences, readOnly }) =>
    h.div
      .attr("data-density", h.props.density)
      .class("max-w-[30rem] min-w-0")
      .class(!h.props.inStory && "mx-4 my-4")
      .children(
        ChoreProgressCard(h, {
          occurrences,
          wall: h.props.density === "wall",
          accessibleLabel: h.props.accessibleLabel,
          members: household,
          onToggle: (target, checked) =>
            ChoreProgressCardExampleMessage.ToggledChore({ target, checked }),
          isPending: ({ taskId }) => h.props.sample === "saving" && taskId === table.taskId,
          readOnly: () => readOnly,
          feedback: [
            readOnly &&
              Row(h, {
                grow: "first",
                gap: "small",
                children: [
                  Text(h, {
                    element: h.p.attr("role", "alert"),
                    children: ["Chore saved. The list hasn’t refreshed yet."],
                  }),
                  Button(h, {
                    iconOnly: true,
                    icon: refreshCw,
                    label: "Retry chores",
                    onPress: ChoreProgressCardExampleMessage.RetriedChores(),
                  }),
                ],
              }),
          ],
          taskBoardHref: "/tasks",
        }),
      ),
});

export const ChoreProgressCardCases = Case.make(ChoreProgressCardExample, {
  mixed: { props: { sample: "mixed" } },
  saving: { props: { sample: "saving" } },
  empty: { props: { sample: "empty" } },
  wall: { props: { sample: "mixed", density: "wall" } },
  "wall-long": { props: { sample: "long", density: "wall" } },
  done: { props: { sample: "done" } },
  "read-only": { props: { sample: "read-only" } },
});
