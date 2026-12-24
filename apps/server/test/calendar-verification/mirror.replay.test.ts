import { describe, expect, it } from "@effect/vitest";
import { serialize } from "@fridgedoor/calendar/ics";
import { CalendarStore, RemoteMaster, StaleWrite } from "@fridgedoor/calendar/sql";
import { calendar, event } from "@fridgedoor/calendar/testing";
import { Effect, Result } from "effect";
import type { Observation } from "everystate";
import { layerUrl } from "../../src/node/database.ts";
import { databases } from "../admin/admin-fixture.ts";
import { replay } from "./calendar-spec.ts";

describe.each(databases)("calendar sync commits on $dialect", ({ database }) => {
  for (const protocol of ["ics", "remote"]) {
    it.effect("replays " + protocol + " snapshots, stale responses and unchanged reads", () =>
      Effect.gen(function* () {
        const url = yield* database;
        yield* Effect.gen(function* () {
          const store = yield* CalendarStore;
          const id = crypto.randomUUID();
          const agenda = calendar({ id });
          const initial = yield* store.createCalendar(agenda);
          const trace: Observation[] = [{ state: { a: 0, b: 0, epoch: 0, rev: 0 } }];
          const revisions = new Set([initial.version]);
          const epochs = new Set<string>();

          const step = Effect.fnUntraced(function* (
            mode: "full" | "delta" | "metadata",
            value: number,
            calendarOK = true,
            cursorOK = true,
          ) {
            const previous = yield* store.getCalendar(id);
            const checkpoint = yield* store.getSyncState(id);
            const version = calendarOK ? previous.version : initial.version;
            const cursor = cursorOK ? (checkpoint?.version ?? null) : null;
            const state = { cursor: "step-" + trace.length, etag: null, lastSyncAt: null };

            const events = (value === 0 ? [] : mode === "full" ? ["a", "b"] : ["a"]).map((uid) =>
              event({ uid, calendarId: id, title: String(value) }),
            );

            const writes = events.map((item) => ({
              id: item.uid,
              seriesId: item.uid,
              etag: null,
              entry: RemoteMaster.make({ event: item }),
            }));

            const result =
              protocol === "ics"
                ? yield* Effect.result(
                    store.applyIcsFeed(
                      id,
                      version,
                      cursor,
                      state,
                      mode === "metadata"
                        ? undefined
                        : serialize({ calendars: [agenda], events, overrides: [] }),
                    ),
                  )
                : yield* Effect.result(
                    store.applyRemoteChanges(
                      id,
                      version,
                      cursor,
                      state,
                      mode === "metadata"
                        ? undefined
                        : {
                            replace: mode === "full",
                            upserts: writes,
                            removals: mode === "delta" && value === 0 ? ["a"] : [],
                          },
                    ),
                  );

            const rejected = Result.isFailure(result);

            if (rejected) expect(result.failure).toBeInstanceOf(StaleWrite);
            const next = yield* store.getCalendar(id);
            const after = yield* store.getSyncState(id);
            const rows = yield* store.listEvents(id);

            if (!after) throw new Error("Missing sync metadata");

            if (rejected) expect(after).toEqual(checkpoint);
            else {
              expect(after.value.cursor).toBe(state.cursor);
              expect(result.success.changed).toBe(previous.version !== next.version);
            }

            revisions.add(next.version);
            epochs.add(after.version);

            const read = (uid: string) =>
              Number(rows.find((row) => row.value.event.uid === uid)?.value.event.title ?? 0);

            trace.push({
              action: "Apply",
              params: [mode, value, calendarOK, cursorOK],
              state: {
                a: read("a"),
                b: read("b"),
                rev: revisions.size - 1,
                epoch: epochs.size,
                rejected,
              },
            });
          });

          yield* step("full", 1);
          yield* step("full", 0, false);
          yield* step("full", 0, true, false);
          yield* step("full", 1);
          yield* step("metadata", 0);
          yield* step(protocol === "ics" ? "full" : "delta", 0);
          yield* step(protocol === "ics" ? "full" : "delta", 2);
          yield* Effect.promise(() => replay("Mirror", trace, 3, { epoch: 2 }));
        }).pipe(Effect.provide(layerUrl(url)));
      }),
    );
  }
});
