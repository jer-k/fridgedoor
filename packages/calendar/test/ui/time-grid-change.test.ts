import { describe, expect, it } from "@effect/vitest";
import { allDayChange, timedChange, TimeGridChange } from "../../src/ui/time-grid-change.ts";

const sunday = "2026-11-01";

const monday = "2026-11-02";

describe("TimeGrid changes", () => {
  it("preserves an off-grid start on a horizontal-only drag and leaves the origin alone", () => {
    const start = { day: sunday, minutes: 550 };

    expect(timedChange("move", start, sunday, 0)).toBeNull();
    expect(timedChange("move", start, monday, 0)).toEqual(
      TimeGridChange.MoveTimed({ day: monday, minutes: 550 }),
    );
  });

  it("snaps vertical drags to 15 minutes independently of the grid's slot size", () => {
    const start = { day: sunday, minutes: 550 };

    expect(timedChange("move", start, monday, 18)).toEqual(
      TimeGridChange.MoveTimed({ day: monday, minutes: 570 }),
    );
    expect(timedChange("resize", { day: sunday, minutes: 595 }, sunday, -16)).toEqual(
      TimeGridChange.ResizeTimed({ day: sunday, minutes: 585 }),
    );
  });

  it("allows an exclusive end at midnight without allowing a start past the last slot", () => {
    const late = { day: sunday, minutes: 1415 };

    expect(timedChange("resize", late, sunday, 40)).toEqual(
      TimeGridChange.ResizeTimed({ day: sunday, minutes: 1440 }),
    );
    expect(timedChange("move", late, sunday, 40)).toEqual(
      TimeGridChange.MoveTimed({ day: sunday, minutes: 1425 }),
    );
  });

  it("moves a date span by the columns crossed when grabbed after its first day", () => {
    const start = "2026-10-30";

    expect(allDayChange(start, sunday, monday)).toEqual(
      TimeGridChange.MoveAllDay({ day: "2026-10-31" }),
    );
    expect(allDayChange(start, sunday, sunday)).toBeNull();
  });
});
