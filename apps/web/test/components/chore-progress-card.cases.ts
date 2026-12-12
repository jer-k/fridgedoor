import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { TaskCompletionTarget, TaskOccurrence } from "@fridgedoor/domain/tasks";
import { ChoreProgressCard } from "../../src/components/chore-progress-card.ts";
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

export const ChoreProgressCardExampleMessage = UiSchema.TaggedEnum({
  ToggledChore: { target: TaskCompletionTarget, checked: Schema.Boolean },
});

export const ChoreProgressCardExample = Html.component({
  name: "ChoreProgressCardExample",
  props: Schema.Struct({
    sample: Schema.Literals(["mixed", "saving", "empty"]),
    density: Schema.optionalKey(Schema.Literal("wall")),
  }),
  model: Schema.Struct({ occurrences: Schema.Array(TaskOccurrence) }),
  message: ChoreProgressCardExampleMessage,
  events: ChoreProgressCardExampleMessage,
}).make({
  init: ({ props }) => ({ occurrences: props.sample === "empty" ? [] : mixed }),
  update: {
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
  view: (h, { occurrences }) =>
    h.div
      .attr("data-density", h.props.density)
      .style({ maxWidth: "30rem", margin: "1rem" })
      .children(
        ChoreProgressCard(h, {
          occurrences,
          unfinishedFirst: h.props.density === "wall",
          members: household,
          onToggle: (target, checked) =>
            ChoreProgressCardExampleMessage.ToggledChore({ target, checked }),
          isPending: ({ taskId }) => h.props.sample === "saving" && taskId === table.taskId,
          taskBoardHref: "/tasks",
        }),
      ),
});

export const ChoreProgressCardCases = Case.make(ChoreProgressCardExample, {
  mixed: { props: { sample: "mixed" } },
  saving: { props: { sample: "saving" } },
  empty: { props: { sample: "empty" } },
  wall: { props: { sample: "mixed", density: "wall" } },
});
