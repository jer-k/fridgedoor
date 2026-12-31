import { describe, expect, it } from "@effect/vitest";
import type { TaskView } from "@fridgedoor/domain/tasks";
import * as fc from "fast-check";
import { groupBoard, type Slot } from "#domain/tasks/group-board";
import {
  day,
  exampleOccurrence,
  household,
  personView,
  routinesView,
} from "../../tasks/components/board-fixtures.ts";

const options = {
  today: day,
  days: [day],
  timeZone: "UTC",
  positions: new Map([
    ["first", 1],
    ["second", 2],
  ]),
};

const status = fc.constantFrom<Slot["status"]>("pending", "late", "missed", "done", "skipped");

const ids = household.map(({ id }) => id);

const slots = fc
  .uniqueArray(fc.record({ memberId: fc.constantFrom(...ids), status }), {
    minLength: 1,
    selector: ({ memberId }) => memberId,
  })
  .map((slots) => slots.map((slot) => ({ ...slot, at: null, completedBy: null })));

const occurrences = fc
  .array(
    fc.record({
      partOfDay: fc.constantFrom(
        null,
        "morning" as const,
        "afternoon" as const,
        "evening" as const,
      ),
      slots,
    }),
    { maxLength: 16 },
  )
  .map((items) =>
    items.map((item, index) =>
      exampleOccurrence(String(index), {
        ...item,
        completion: "each",
        assignees: item.slots.map(({ memberId }) => memberId),
      }),
    ),
  );

const filters = fc.record({
  members: fc.option(fc.subarray(ids)),
  includeUnassigned: fc.boolean(),
  partsOfDay: fc.option(fc.subarray(["morning", "afternoon", "evening"] as const)),
  showCompleted: fc.boolean(),
  showSkipped: fc.boolean(),
});

describe("task grouping", () => {
  it("duplicates a shared slot for each assignee and preserves member order and empty groups", () => {
    const shared = exampleOccurrence("shared", { assignees: ["max", "ada"] });
    const unassigned = exampleOccurrence("free");
    const groups = groupBoard(personView, [shared, unassigned], household, options);

    expect(groups.map(({ title }) => title)).toEqual(["Ada", "Max", "Sam", "Rosa", "Up for Grabs"]);
    expect(
      groups.flatMap(({ rows }) =>
        rows.map(({ occurrence, credit, slots }) => [
          occurrence.id,
          credit?.id,
          slots[0]?.memberId,
        ]),
      ),
    ).toEqual([
      ["shared", "ada", null],
      ["shared", "max", null],
      ["free", undefined, null],
    ]);
  });

  it("puts carried tasks first, then uses the manual position across dates", () => {
    const items = [
      exampleOccurrence("second", { title: "A task" }),
      exampleOccurrence("first", { title: "Z task" }),
      exampleOccurrence("carried", { day: "2026-11-30" }),
    ];

    const group = groupBoard(routinesView, items, household, options).find(
      ({ id }) => id === "anytime",
    );

    expect(group?.rows.map(({ occurrence, late }) => [occurrence.id, late])).toEqual([
      ["carried", true],
      ["first", false],
      ["second", false],
    ]);
  });

  it("settles only fully finished visible rows, keeping late and manually ordered rows in their tiers", () => {
    const row = (id: string, statuses: ReadonlyArray<Slot["status"]>) =>
      exampleOccurrence(id, {
        assignees: ["ada", "max"],
        completion: "each",
        slots: statuses.map((status, index) => ({
          memberId: index === 0 ? "ada" : "max",
          status,
          at: null,
          completedBy: null,
        })),
      });

    const items = [
      row("first", ["done", "done"]),
      row("second", ["pending", "done"]),
      row("late", ["late"]),
      row("missed", ["missed"]),
      row("skipped", ["skipped"]),
    ];

    const view = { ...routinesView, settled: true };

    const names = (view: TaskView) =>
      groupBoard(view, items, household, options)
        .find(({ id }) => id === "anytime")
        ?.rows.map(({ occurrence }) => occurrence.id);

    expect(names(view)).toEqual(["late", "second", "missed", "skipped", "first"]);
    expect(names({ ...view, filter: { ...view.filter, members: ["max"] } })).toEqual([
      "first",
      "second",
    ]);
  });

  it("places every visible personal slot in its member's group exactly once", () => {
    fc.assert(
      fc.property(occurrences, filters, (items, filter) => {
        const groups = groupBoard({ ...personView, filter }, items, household, options);

        const actual = groups.flatMap(({ member, rows }) =>
          rows.flatMap(({ occurrence, slots }) =>
            slots.map((slot) => [occurrence.id, member?.id, slot.memberId]),
          ),
        );

        const expected = items.flatMap((item) =>
          item.slots.flatMap(({ memberId, status }) =>
            memberId !== null &&
            (filter.members === null || filter.members.includes(memberId)) &&
            (filter.partsOfDay === null ||
              (item.partOfDay !== null && filter.partsOfDay.includes(item.partOfDay))) &&
            (filter.showCompleted || status !== "done") &&
            (filter.showSkipped || status !== "skipped")
              ? [[item.id, memberId, memberId]]
              : [],
          ),
        );

        expect(actual.sort()).toEqual(expected.sort());
      }),
      { numRuns: 100 },
    );
  });

  it("is total, deterministic and never displays a filtered status across saved view settings", () => {
    const groupings: ReadonlyArray<TaskView["groupBy"]> = ["member", "partOfDay", "due", "none"];
    const layouts: ReadonlyArray<TaskView["layout"]> = ["columns", "list"];
    const sorts: ReadonlyArray<TaskView["sort"]> = ["manual", "title", "due"];
    const ranges: ReadonlyArray<TaskView["range"]> = ["today", "week"];

    fc.assert(
      fc.property(occurrences, filters, (items, filter) => {
        const mixed = [
          ...items,
          ...(["done", "skipped", "missed"] as const).map((status) =>
            exampleOccurrence(`shared-${status}`, {
              slots: [{ memberId: null, status, completedBy: null, at: null }],
            }),
          ),
        ];

        for (const groupBy of groupings) {
          for (const layout of layouts) {
            for (const sort of sorts) {
              for (const range of ranges) {
                const view = { ...personView, groupBy, layout, sort, range, filter };
                const groups = groupBoard(view, mixed, household, options);
                expect(groups).toEqual(groupBoard(view, mixed.toReversed(), household, options));

                const visible = groups.flatMap(({ rows }) =>
                  rows.flatMap(({ slots }) => slots.map(({ status }) => status)),
                );

                if (!filter.showCompleted) expect(visible).not.toContain("done");

                if (!filter.showSkipped) expect(visible).not.toContain("skipped");
              }
            }
          }
        }
      }),
      { numRuns: 25 },
    );
  });
});
