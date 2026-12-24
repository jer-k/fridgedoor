import { Schema } from "effect";
import { mkdir, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { TimedOccurrence } from "../../packages/calendar/src/model-entry.ts";
import {
  CalendarFeedUnavailable,
  GoogleNotConfigured,
  InvalidCalendarRequest,
  StoredCalendar,
  StoredEvent,
  SubscriptionFeedError,
} from "../../packages/domain/src/calendar.ts";
import { CalDavAccount } from "../../packages/domain/src/caldav.ts";
import { GoogleAccount } from "../../packages/domain/src/google.ts";
import { Health } from "../../packages/domain/src/health.ts";
import { Conflict, NotFound } from "../../packages/domain/src/shared.ts";
import { decodeConfig, validatedPin, type Configuration, type Job, type Pin } from "./config.ts";
import { approvedHttp, type ApprovedHttp } from "./http.ts";
import type { Check, Report, Stage } from "./report.ts";

const workTimeout = 20_000;

const GoogleAccounts = Schema.Array(GoogleAccount);

const RefreshError = Schema.Union([
  Schema.Struct({ status: Schema.Literal(400), data: InvalidCalendarRequest }),
  Schema.Struct({ status: Schema.Literal(404), data: NotFound }),
  Schema.Struct({ status: Schema.Literal(409), data: Conflict }),
  Schema.Struct({ status: Schema.Literal(422), data: SubscriptionFeedError }),
  Schema.Struct({ status: Schema.Literal(500), data: CalendarFeedUnavailable }),
  Schema.Struct({ status: Schema.Literal(503), data: GoogleNotConfigured }),
]);

const readRefreshError = Schema.decodeUnknownSync(RefreshError);

const CalDavAccounts = Schema.Array(CalDavAccount);

const OccurrenceIDs = Schema.Array(
  Schema.Struct({ uid: Schema.String, event: Schema.Struct({ calendarId: Schema.String }) }),
);

export interface AgendaInput {
  readonly http: Pick<ApprovedHttp, "read">;
  readonly origin: string;
  readonly date: string;
  readonly calendarId: string;
  readonly occurrenceId: string;
  readonly occurrence:
    | Pin["occurrence"]
    | (Omit<Pin["occurrence"], "startInstant"> & { readonly startDate: string });
}

interface Options {
  readonly load: () => Promise<Configuration>;
  readonly directory: string;
  readonly agenda: (
    input: AgendaInput,
    deadline: AbortSignal,
  ) => Promise<{
    readonly verified: boolean;
    readonly clean: boolean;
  }>;
}

async function checkIdentity(http: ApprovedHttp, path: string, job: Job, pin: Pin) {
  const calendar = await http.json(path, StoredCalendar);

  if (calendar.value.id !== pin.calendarId || calendar.value.timeZone !== pin.occurrence.timeZone) {
    throw new Error("Calendar identity changed");
  }

  if (job === "verify-google") {
    const accounts = await http.json("/api/google/accounts", GoogleAccounts);
    const pinned = accounts.filter(({ id }) => id === pin.accountId);

    if (
      calendar.source !== "google" ||
      calendar.google?.accountId !== pin.accountId ||
      calendar.google.calendarId !== pin.remoteId ||
      pinned.length !== 1 ||
      pinned[0]?.updatedAt !== pin.accountUpdatedAt
    )
      throw new Error("Google identity changed");

    return;
  }

  const accounts = await http.json("/api/caldav/accounts", CalDavAccounts);
  const pinned = accounts.filter(({ id }) => id === pin.accountId);

  if (
    calendar.source !== "caldav" ||
    calendar.caldav?.accountId !== pin.accountId ||
    calendar.caldav.href !== pin.remoteId ||
    pinned.length !== 1 ||
    pinned[0]?.kind !== "icloud" ||
    pinned[0].baseUrl !== "https://caldav.icloud.com/" ||
    pinned[0].updatedAt !== pin.accountUpdatedAt
  )
    throw new Error("iCloud identity changed");
}

async function readOccurrence(http: ApprovedHttp, path: string, query: URLSearchParams, pin: Pin) {
  const stored = await http.json(
    `${path}/events/${encodeURIComponent(pin.occurrence.uid)}`,
    StoredEvent,
  );

  const occurrences = await http.json(`/api/occurrences?${query}`, Schema.Array(Schema.Json));
  const indexes = Schema.decodeUnknownSync(OccurrenceIDs)(occurrences);

  const matches = indexes.flatMap(({ uid, event }, index) =>
    uid === pin.occurrence.uid && event.calendarId === pin.calendarId ? [occurrences[index]] : [],
  );

  if (
    stored.value.event.uid !== pin.occurrence.uid ||
    stored.value.event.calendarId !== pin.calendarId ||
    matches.length !== 1
  )
    throw new Error("Synthetic event missing or duplicated");

  const occurrence = Schema.decodeUnknownSync(TimedOccurrence)(matches[0]);

  if (
    occurrence.event.title !== pin.occurrence.title ||
    occurrence.startInstant !== pin.occurrence.startInstant
  ) {
    throw new Error("Synthetic occurrence changed");
  }

  return { version: stored.version, id: occurrence.id, end: occurrence.endInstant };
}

export async function runVerification(job: Job, options: Options): Promise<Report> {
  const start = performance.now();
  const deadline = AbortSignal.timeout(workTimeout);
  const lock = join(options.directory, "run.lock");
  const checks: Check[] = [];
  let stage: Stage = "configuration";
  let build: string | null = null;
  let acquired = false;
  let refreshUncertain = false;
  let cleanup: Report["cleanup"] = "not-needed";

  try {
    const config = decodeConfig(await options.load());
    const { pin, date } = validatedPin(config, job);
    const http = approvedHttp(config, deadline);
    const path = `/api/calendars/${encodeURIComponent(pin.calendarId)}`;
    const { timeZone } = pin.occurrence;

    const query = new URLSearchParams({
      from: date.toZonedDateTime(timeZone).toInstant().toString(),
      to: date.add({ days: 1 }).toZonedDateTime(timeZone).toInstant().toString(),
      timeZone,
      calendars: pin.calendarId,
    });

    const refresh = async () => {
      deadline.throwIfAborted();
      refreshUncertain = true;
      const { status, data } = await http.jsonResponse(`${path}/refresh`, "POST");

      if (status !== 200) {
        readRefreshError({ status, data });
        refreshUncertain = false;

        throw new Error("Refresh reported a failure");
      }

      const result = Schema.decodeUnknownSync(StoredCalendar)(data);

      if (result.value.id !== pin.calendarId || !result.sync)
        throw new Error("Unexpected refresh response");

      refreshUncertain = false;

      if (result.sync.lastError !== null || !result.sync.lastSyncAt)
        throw new Error("Refresh did not complete");
    };

    stage = "lock";
    deadline.throwIfAborted();
    await mkdir(lock, { mode: 0o700 });
    acquired = true;
    cleanup = "unconfirmed";

    stage = "build";
    await http.json("/api/health", Health);
    build = config.approvedBuild;
    checks.push(stage);

    stage = "identity";
    await checkIdentity(http, path, job, pin);
    checks.push(stage);

    stage = "first-refresh";
    await refresh();
    checks.push(stage);

    stage = "first-occurrence";
    const first = await readOccurrence(http, path, query, pin);
    checks.push(stage);

    stage = "second-identity";
    await checkIdentity(http, path, job, pin);
    checks.push(stage);

    stage = "second-refresh";
    await refresh();
    checks.push(stage);

    stage = "stability";
    const second = await readOccurrence(http, path, query, pin);

    if (first.version !== second.version || first.id !== second.id || first.end !== second.end) {
      throw new Error("Synthetic occurrence was unstable");
    }

    checks.push(stage);
    stage = "agenda";

    const agenda = await options.agenda(
      {
        http,
        origin: config.origin,
        date: date.toString(),
        calendarId: pin.calendarId,
        occurrenceId: second.id,
        occurrence: pin.occurrence,
      },
      deadline,
    );

    if (!agenda.clean) stage = "cleanup";

    if (agenda.clean && agenda.verified) {
      checks.push("agenda");
      stage = "finished";
    }
  } catch {
    if (deadline.aborted) stage = "deadline";
  } finally {
    if (acquired && stage !== "cleanup" && !refreshUncertain) {
      try {
        await rmdir(lock);

        cleanup = "complete";
      } catch {
        stage = "cleanup";
      }
    }
  }

  return {
    job,
    build,
    status: stage === "finished" ? "passed" : "failed",
    stage,
    checks,
    elapsedMs: Math.min(30_000, Math.round(performance.now() - start)),
    cleanup,
  };
}
