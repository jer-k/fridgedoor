import { Predicate, Schema } from "effect";
import { mkdir, rmdir, writeFile, unlink, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  confirmDestination,
  observer,
  trialApp,
  type Destination,
  type TrialOptions,
} from "../../apps/server/test/calendar-verification/google-trial.ts";
import { TimedOccurrence, ZonedValue } from "../../packages/calendar/src/model-entry.ts";
import { StoredCalendar, StoredEvent } from "../../packages/domain/src/calendar.ts";
import type { AgendaInput } from "./run.ts";
import type { dragSchedule } from "./grid.ts";
import type { Pin } from "./config.ts";

import { seriesTrial } from "./series-trial.ts";

const origin = "http://trial.invalid";

function requireCheck(ok: unknown): asserts ok {
  if (!ok) throw new Error("Unconfirmed calendar check");
}

function browserReads(app: ReturnType<typeof trialApp>): AgendaInput["http"] {
  return {
    read: async (url, method, maxBytes) => {
      requireCheck(url.origin === origin && method === "GET");
      const path = url.pathname;

      if (path.startsWith("/api/")) {
        requireCheck(!path.startsWith("/api/google") && path !== "/api/changes");
        const response = await app.request(path + url.search);
        const body = Buffer.from(await response.arrayBuffer());
        requireCheck(body.length <= maxBytes);

        return {
          status: response.status,
          body,
          contentType: response.headers.get("content-type") ?? "application/json",
        };
      }

      const file = path === "/calendar" ? "index.html" : path.slice(1);
      requireCheck(file === "index.html" || /^assets\/[\w.-]+$/u.test(file));
      const body = await readFile(new URL("../../apps/web/dist/" + file, import.meta.url));
      requireCheck(body.length <= maxBytes);

      const contentType = file.endsWith(".js")
        ? "text/javascript"
        : file.endsWith(".css")
          ? "text/css"
          : file.endsWith(".woff2")
            ? "font/woff2"
            : "text/html";

      return { body, contentType, status: 200 };
    },
  };
}

interface Options extends TrialOptions {
  readonly series?: "timed" | "all-day";
  readonly grid?: typeof dragSchedule;
  readonly directory: string;
  readonly pin: Destination & Pick<Pin, "occurrence">;
  readonly agenda: (
    input: AgendaInput,
    deadline: AbortSignal,
  ) => Promise<{ verified: boolean; clean: boolean }>;
}

export async function roundTrip(options: Options) {
  const { pin, directory } = options;
  const { calendarId, linkId, occurrence } = pin;
  const { timeZone } = occurrence;
  const lock = join(directory, "run.lock");
  const marker = join(lock, "request-id");
  const path = "/api/calendars/" + encodeURIComponent(calendarId);
  const requestId = crypto.randomUUID();
  const inspect = observer(options, pin, requestId);
  const deadline = AbortSignal.timeout(100_000);
  let stage = "lock";
  let locked = false;
  let uncertain = false;
  let marked = false;
  let browserOK = true;
  const checks: string[] = [];

  try {
    await mkdir(lock, { mode: 0o700 });
    locked = true;
    stage = "preflight";
    const app = trialApp(options, pin);

    try {
      const date = Temporal.Instant.from(occurrence.startInstant)
        .toZonedDateTimeISO(timeZone)
        .toPlainDate();

      const query = new URLSearchParams({
        calendars: calendarId,
        timeZone,
        from: date.toZonedDateTime(timeZone).toInstant().toString(),
        to: date.add({ days: 1 }).toZonedDateTime(timeZone).toInstant().toString(),
      });

      const guard = async () => {
        deadline.throwIfAborted();
        await confirmDestination(app, pin, timeZone);
      };

      async function refresh() {
        await guard();
        const calendar = await app.api(path + "/refresh", StoredCalendar, "POST");
        requireCheck(calendar.sync?.lastError === null && calendar.sync.lastSyncAt);
      }

      const originalVersion = async () =>
        (await app.api(path + "/events/" + encodeURIComponent(occurrence.uid), StoredEvent))
          .version;

      await refresh();
      const initial = await originalVersion();

      const show = async (target: Pin["occurrence"], count: number, end?: string) => {
        const rows = await app.api("/api/occurrences?" + query, Schema.Array(TimedOccurrence));

        const matches = (expected: Pin["occurrence"]) =>
          rows.filter(
            (row) =>
              row.uid === expected.uid &&
              row.startInstant === expected.startInstant &&
              row.event.calendarId === calendarId &&
              row.event.title === expected.title,
          );

        const [hit] = matches(target);
        requireCheck(
          rows.length === count &&
            matches(occurrence).length === 1 &&
            hit &&
            matches(target).length === 1 &&
            (end === undefined || hit.endInstant === end) &&
            (await originalVersion()) === initial,
        );

        const result = await options.agenda(
          {
            http: browserReads(app),
            origin,
            date: date.toString(),
            calendarId,
            occurrenceId: hit.id,
            occurrence: target,
          },
          deadline,
        );

        browserOK &&= result.verified && result.clean;
      };

      await show(occurrence, 1);
      requireCheck(browserOK && !(await inspect()));
      const label = "FD round trip " + requestId.slice(0, 8);

      const local = (minute: number) =>
        ZonedValue.make({
          value: date
            .toPlainDateTime({ hour: 9 })
            .add({ minutes: minute })
            .toString({ smallestUnit: "second" }),
          timeZone,
        });

      const instant = (minute: number) =>
        Temporal.PlainDateTime.from(local(minute).value)
          .toZonedDateTime(timeZone, { disambiguation: "reject" })
          .toInstant()
          .toString();

      const details = { location: "Test studio", description: "Disposable calendar verification" };

      const event = (minute: number, title: string) => ({
        title,
        ...details,
        start: local(minute),
        end: local(minute + 60),
      });

      requireCheck(
        Date.parse(instant(135)) < Date.now() &&
          (Date.parse(occurrence.startInstant) < Date.parse(instant(0)) ||
            Date.parse(occurrence.startInstant) >= Date.parse(instant(135))),
      );
      await guard();

      const arm = async () => {
        deadline.throwIfAborted();
        await writeFile(marker, requestId, { mode: 0o600, flag: "wx" });
        marked = true;
        uncertain = true;
        checks.push(stage);
        stage = "create";
      };

      if (options.series) {
        await seriesTrial({
          options,
          app,
          pin,
          requestId,
          kind: options.series,
          arm,
          guard,
          refresh,
          observe: async (occurrenceId, event, on) => {
            const result = await options.agenda(
              {
                http: browserReads(app),
                origin,
                date: on,
                calendarId,
                occurrenceId,
                occurrence: event,
              },
              deadline,
            );

            browserOK &&= result.verified && result.clean;
          },
          step: (next) => {
            checks.push(stage);
            stage = next;
          },
        });
        await show(occurrence, 1);
        uncertain = false;
        checks.push(stage);
        stage = "agenda";
        requireCheck(browserOK);
        checks.push(stage);
        stage = "finished";
      } else {
        await arm();

        const created = await app.api(path + "/google-events", StoredEvent, "POST", {
          requestId,
          linkId,
          event: event(0, label),
        });

        const uid = created.value.event.uid;
        requireCheck(uid !== occurrence.uid);
        const endpoint = path + "/google-events/" + encodeURIComponent(uid);

        async function confirm(title: string, minute: number, finish = minute + 60) {
          const remote = await inspect();
          requireCheck(
            remote?.uid === uid &&
              remote.title === title &&
              remote.location === details.location &&
              remote.description === details.description &&
              remote.start &&
              remote.end &&
              Date.parse(remote.start) === Date.parse(instant(minute)) &&
              Date.parse(remote.end) === Date.parse(instant(finish)),
          );
          await show({ uid, title, startInstant: instant(minute), timeZone }, 2, instant(finish));

          return remote.etag;
        }

        const first = await confirm(label, 0);
        checks.push(stage);

        stage = "outbound";
        await guard();

        const edited = await app.api(endpoint, StoredEvent, "PUT", {
          linkId,
          version: created.version,
          event: event(15, label + " edited"),
        });

        requireCheck(edited.value.event.uid === uid && edited.version !== created.version);
        let second = await confirm(label + " edited", 15);
        requireCheck(first !== second);
        checks.push(stage);

        let lastVersion = edited.version;
        let start = 15;

        if (options.grid) {
          for (const resize of [true, false]) {
            stage = resize ? "resize" : "move";
            const minute = resize ? 15 : 45;

            const expected = {
              linkId,
              version: lastVersion,
              event: {
                ...details,
                title: label + " edited",
                start: local(minute),
                end: local(minute + 90),
              },
            };

            const verifyGridChange = async (offset: number) => {
              const revised = await app.api(
                path + "/events/" + encodeURIComponent(uid),
                StoredEvent,
              );

              const etag = await confirm(expected.event.title, offset, offset + 90);
              requireCheck(etag !== second && revised.version !== lastVersion);
              lastVersion = revised.version;
              second = etag;
              start = offset;
              checks.push(stage);
            };

            await options.grid({
              http: browserReads(app),
              origin,
              date: date.toString(),
              timeZone,
              title: expected.event.title,
              endpoint,
              resize,
              expected,
              ...(!resize && {
                prepareUndo: async () => {
                  await verifyGridChange(minute);
                  stage = "undo";

                  return {
                    ...expected,
                    version: lastVersion,
                    event: { ...expected.event, start: local(15), end: local(105) },
                  };
                },
              }),
              deadline,
              save: async (payload) => {
                await guard();
                requireCheck((await inspect())?.etag === second);

                return app.request(endpoint, "PUT", payload);
              },
            });
            await verifyGridChange(15);
          }
        }

        stage = "inbound";
        await guard();
        const title = label + " from Google";

        const changed = await inspect({
          etag: second,
          summary: title,
          end: { dateTime: instant(start + 45), timeZone },
        });

        requireCheck(changed?.uid === uid && changed.title === title && changed.etag !== second);
        await refresh();
        const mirrored = await app.api(path + "/events/" + encodeURIComponent(uid), StoredEvent);
        requireCheck(
          mirrored.version !== lastVersion &&
            mirrored.value.event.uid === uid &&
            mirrored.value.event.title === title,
        );
        requireCheck((await confirm(title, start, start + 45)) === changed.etag);
        checks.push(stage);

        stage = "delete";
        await guard();
        requireCheck((await inspect())?.etag === changed.etag);

        const removed = await app.request(
          endpoint + "?" + new URLSearchParams({ linkId, version: mirrored.version }),
          "DELETE",
        );

        requireCheck(removed.status === 204);
        await refresh();
        requireCheck(
          !(await inspect()) &&
            (await app.request(path + "/events/" + encodeURIComponent(uid))).status === 404,
        );
        await show(occurrence, 1);
        uncertain = false;
        checks.push(stage);
        stage = "agenda";
        requireCheck(browserOK);
        checks.push(stage);
        stage = "finished";
      }
    } finally {
      await app.dispose();
    }
  } catch (error) {
    if (stage === "lock" && Predicate.hasProperty(error, "code") && error.code === "EEXIST")
      return { status: "failed", stage, checks, lockRetained: true };

    if (deadline.aborted) stage = "deadline";
    else if (stage === "finished") stage = "dispose";
  } finally {
    if (locked && !uncertain) {
      try {
        if (marked) await unlink(marker);
        await rmdir(lock);
        locked = false;
      } catch {
        stage = "unlock";
      }
    }
  }

  return {
    status: stage === "finished" ? "passed" : "failed",
    stage,
    checks,
    lockRetained: locked,
  };
}
