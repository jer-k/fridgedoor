import { expect, it } from "@effect/vitest";
import {
  changesSectionOrder,
  dropPlacement,
  positionChanges,
  projectMove,
  sectionMove,
} from "#domain/tasks/board-order";
import { groupBoard } from "#domain/tasks/group-board";
import {
  day,
  definitions,
  exampleOccurrence,
  initialTime,
  routinesView,
} from "../../tasks/components/board-fixtures.ts";

const [wash, feed, fold] = definitions([
  exampleOccurrence("wash", { assignees: ["ada", "max"] }),
  exampleOccurrence("feed"),
  exampleOccurrence("fold"),
]);

const ada = { id: "member:ada", title: "Ada" };

const max = { id: "member:max", title: "Max" };

const sam = { id: "member:sam", title: "Sam" };

const free = { id: "unassigned", title: "Up for Grabs" };

const morning = { id: "morning", title: "Morning" };

const afternoon = { id: "afternoon", title: "Afternoon" };

const evening = { id: "evening", title: "Evening" };

const anytime = { id: "anytime", title: "Anytime" };

it("replaces only the source assignee, rejects duplicates and handles either side of Up for Grabs", () => {
  expect(sectionMove(wash!, "member", ada, sam)).toEqual({ assignees: ["max", "sam"] });
  expect(sectionMove(wash!, "member", ada, max)).toBe("Max already has this chore.");
  expect(sectionMove(wash!, "member", ada, free)).toEqual({ assignees: [] });
  expect(sectionMove(feed!, "member", free, sam)).toEqual({ assignees: ["sam"] });
});

it("replaces a single part, rejects duplicates and clears the schedule's parts for Anytime", () => {
  const task = { ...wash!, partsOfDay: ["morning", "afternoon"] as const };
  expect(sectionMove(task, "partOfDay", morning, evening)).toEqual({
    partsOfDay: ["afternoon", "evening"],
  });
  expect(sectionMove(task, "partOfDay", morning, afternoon)).toBe(
    "This chore is already in Afternoon.",
  );
  expect(sectionMove(task, "partOfDay", morning, anytime)).toEqual({ partsOfDay: [] });
  expect(sectionMove(feed!, "partOfDay", anytime, evening)).toEqual({ partsOfDay: ["evening"] });
  expect(sectionMove(task, "due", morning, evening)).toBe(
    "This view only supports reordering within a section.",
  );
});

it("rotates global positions around the drop anchor with a version check on every changed task", () => {
  expect(
    positionChanges(
      [fold!, feed!, wash!],
      wash!,
      { id: fold!.id, after: true },
      { assignees: ["max"] },
    ),
  ).toEqual([
    { id: "feed", version: "1", position: 0 },
    { id: "fold", version: "1", position: 1 },
    { id: "wash", version: "1", position: 2, assignees: ["max"] },
  ]);
  expect(positionChanges([wash!, feed!, fold!], wash!, { id: feed!.id, after: false }, {})).toEqual(
    [],
  );
  expect(positionChanges([wash!, feed!, fold!], wash!, null, { assignees: [] })).toEqual([
    { id: "wash", version: "1", position: 0, assignees: [] },
  ]);
});

it("resolves legacy position ties without changing the relative order of other chores", () => {
  const tied = [wash!, feed!, fold!].map((task) => ({ ...task, position: 0 }));
  expect(positionChanges(tied, tied[0]!, { id: "feed", after: false }, {})).toEqual([
    { id: "wash", version: "1", position: 0 },
    { id: "feed", version: "1", position: 1 },
    { id: "fold", version: "1", position: 2 },
  ]);
});

it("checks the anchor version when a cross-section move keeps both positions", () => {
  expect(
    positionChanges([wash!, feed!], wash!, { id: "feed", after: false }, { assignees: [] }),
  ).toEqual([
    { id: "wash", version: "1", position: 0, assignees: [] },
    { id: "feed", version: "1", position: 1 },
  ]);
});

it("projects a personal move without transferring credit to the replacement member", () => {
  const item = exampleOccurrence("wash", {
    assignees: ["ada", "max"],
    completion: "each",
    slots: ["ada", "max"].map((memberId) => ({
      memberId,
      status: "done",
      at: null,
      completedBy: memberId,
    })),
  });

  expect(
    projectMove(
      [item],
      { ...wash!, completion: "each" },
      { assignees: ["max", "sam"] },
      initialTime,
      "UTC",
    )[0]?.slots,
  ).toEqual([
    {
      memberId: "max",
      status: "done",
      at: null,
      completedBy: "max",
      slotVersion: item.slots[1]!.slotVersion,
    },
    { memberId: "sam", status: "pending", at: null, completedBy: null },
  ]);
});

it("keeps the global order when a drop leaves the section order unchanged", () => {
  const items = [exampleOccurrence("wash"), exampleOccurrence("fold")];

  const section = groupBoard(routinesView, items, [], {
    today: day,
    days: [day],
    timeZone: "UTC",
    positions: new Map([
      ["wash", 0],
      ["feed", 1],
      ["fold", 2],
    ]),
  }).find(({ id }) => id === "anytime");

  expect(section).toBeDefined();

  if (section === undefined) return;

  const target = { sectionId: section.id, rowId: "wash", after: true };
  const placement = dropPlacement(section, "fold", 0, target);

  expect(changesSectionOrder(section, "fold", 0, placement.anchor)).toBe(false);
  expect(changesSectionOrder(section, "fold", 0, { id: "wash", after: false })).toBe(true);
});
