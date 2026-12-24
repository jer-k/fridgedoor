import { expect, it } from "@effect/vitest";
import {
  cancelOccurrence,
  editFollowing,
  editOccurrence,
  expand,
  type EditedSeries,
} from "@fridgedoor/calendar";
import { event, zoned } from "@fridgedoor/calendar/testing";
import { Result } from "effect";
import { replay } from "./calendar-spec.ts";

const zone = "America/Los_Angeles";

const range = { timeZone: zone, from: "2025-10-30T00:00:00Z", to: "2025-11-05T00:00:00Z" };

const slots = [1, 2, 3, 4];

const day = (i: number) => Temporal.PlainDate.from("2025-10-30").add({ days: i }).toString();

const time = (i: number, hour = "09") => zoned(day(i) + "T" + hour + ":00:00", zone);

const original = event({
  start: time(1),
  end: time(1, "10"),
  rrule: { freq: "DAILY", count: 4 },
  title: "Original",
});

const rows = (part?: EditedSeries) =>
  part ? Result.getOrThrow(expand(part.event, part.overrides, range)) : [];

const resized = (part?: EditedSeries) =>
  rows(part).filter((r) => r.end.value.endsWith("T13:00:00")).length;

const moves = (part?: EditedSeries) =>
  rows(part).filter((r) => r.start.value.endsWith("T11:00:00")).length;

it("replays all 36 splits across Pacific fall-back with a moved and a cancelled slot", async () => {
  let cases = 0;

  for (const moved of slots)
    for (const cancelled of slots) {
      if (cancelled === moved) continue;

      const shifted = Result.getOrThrow(
        editOccurrence(
          original,
          [],
          time(moved),
          { start: time(moved, "11"), end: time(moved, "13") },
          range,
        ),
      );

      const prepared = Result.getOrThrow(
        cancelOccurrence(shifted.event, shifted.overrides, time(cancelled), range),
      );

      for (const boundary of slots) {
        if (boundary === cancelled) continue;

        const { original: before, following } = Result.getOrThrow(
          editFollowing(
            prepared.event,
            prepared.overrides,
            time(boundary),
            { title: "Following" },
            range,
          ),
        );

        const earlier = rows(before);
        const later = rows(following);
        const all = [...earlier, ...later];
        expect(
          all.map((r) => [r.recurrenceId.value, r.start.value, r.end.value, r.event.title]),
        ).toEqual(
          slots
            .values()
            .filter((i) => i !== cancelled)
            .map((i) => [
              time(i).value,
              time(i, i === moved ? "11" : "09").value,
              time(i, i === moved ? "13" : "10").value,
              i < boundary ? "Original" : "Following",
            ])
            .toArray(),
        );
        await replay(
          "Following",
          [
            { state: { earlier: rows({ event: original, overrides: [] }).length } },
            {
              action: "Prepare",
              params: [moved, cancelled],
              state: {
                earlier: rows(prepared).length,
                resized: resized(prepared),
                translated: moves(prepared),
              },
            },
            {
              action: "Split",
              params: [boundary],
              state: {
                earlier: earlier.length,
                later: later.length,
                resized: resized(before) + resized(following),
                translated: moves(before) + moves(following),
                fresh: before === undefined || following.event.uid !== before.event.uid,
              },
            },
          ],
          3,
          { later: later.length + 1 },
        );
        cases++;
      }
    }

  expect(cases).toBe(36);
});
