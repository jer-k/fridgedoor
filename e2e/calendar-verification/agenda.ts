import { chromium, type Browser, type BrowserType, type ViewportSize } from "@playwright/test";
import { Schema } from "effect";
import type { AgendaInput } from "./run.ts";

const maxBytes = 10 * 1024 * 1024;

const maxAssetBytes = 3 * 1024 * 1024;

const maxRequests = 40;

const browserTimeout = 5000;

const readItems = Schema.decodeUnknownSync(
  Schema.Array(
    Schema.Struct({
      id: Schema.String,
      uid: Schema.String,
      startInstant: Schema.optionalKey(Schema.String),
      start: Schema.optionalKey(Schema.Struct({ _tag: Schema.String, value: Schema.String })),
      event: Schema.Struct({ calendarId: Schema.String, title: Schema.String }),
    }),
  ),
);

const normalizeTitle = (title: string) =>
  title
    .replace(/[\u200b\u00ad]/gu, "")
    .trim()
    .replace(/\s+/gu, " ");

function hasPinnedOccurrence(body: Buffer, input: AgendaInput) {
  const items = readItems(JSON.parse(body.toString("utf8")));
  const title = normalizeTitle(input.occurrence.title);
  const matches = items.filter(({ event }) => normalizeTitle(event.title) === title);
  const match = matches[0];

  return (
    matches.length === 1 &&
    match?.id === input.occurrenceId &&
    match.uid === input.occurrence.uid &&
    ("startDate" in input.occurrence
      ? match.startInstant === undefined &&
        match.start?._tag === "Date" &&
        match.start.value === input.occurrence.startDate &&
        input.date === input.occurrence.startDate
      : match.startInstant === input.occurrence.startInstant) &&
    match.event.calendarId === input.calendarId &&
    match.event.title === input.occurrence.title
  );
}

export async function verifyAgenda(
  input: AgendaInput,
  deadline: AbortSignal,
  engine: BrowserType = chromium,
  viewport?: ViewportSize | null,
) {
  let browser: Browser | undefined;
  let verified = false;
  let clean = true;
  const signal = AbortSignal.any([deadline, AbortSignal.timeout(browserTimeout)]);

  try {
    signal.throwIfAborted();
    browser = await engine.launch({ headless: true, timeout: browserTimeout });

    const context = await browser.newContext({
      acceptDownloads: false,
      offline: true,
      ...(viewport !== undefined && { viewport }),
      serviceWorkers: "block",
      timezoneId: input.occurrence.timeZone,
      locale: "en-US",
    });

    let sawPinnedOccurrence = false;
    let unexpectedOccurrenceResponse = false;
    let requests = 0;
    let bytesRemaining = maxBytes;

    await context.routeWebSocket("**/*", (socket) => socket.close());
    await context.route("**/*", async (route) => {
      try {
        const request = route.request();
        const url = new URL(request.url());

        if (
          request.method() !== "GET" ||
          url.origin !== input.origin ||
          url.pathname === "/api/changes" ||
          ++requests > maxRequests
        ) {
          await route.abort();

          return;
        }

        signal.throwIfAborted();
        const response = await input.http.read(url, "GET", maxAssetBytes);

        if (response.status !== 200) throw new Error("Unexpected browser response");

        bytesRemaining -= response.body.length;

        if (bytesRemaining < 0) throw new Error("Browser response budget exhausted");

        if (url.pathname === "/api/occurrences") {
          const pinned = hasPinnedOccurrence(response.body, input);
          sawPinnedOccurrence ||= pinned;
          unexpectedOccurrenceResponse ||= !pinned;
        }

        await route.fulfill({
          status: response.status,
          contentType: response.contentType,
          body: response.body,
        });
      } catch {
        await route.abort().catch(() => {});
      }
    });

    const page = await context.newPage();
    const params = new URLSearchParams({ date: input.date, calendarView: "agenda" });
    await page.goto(`${input.origin}/calendar?${params}`, {
      waitUntil: "domcontentloaded",
      timeout: browserTimeout,
    });

    const agenda = page.getByRole("region", { name: "Agenda", exact: true });

    const title = page
      .locator('[data-part="event-title"] bdi')
      .and(page.getByText(input.occurrence.title, { exact: true }));

    const event = agenda.getByRole("button").filter({ has: title });
    await event.waitFor({ state: "visible", timeout: browserTimeout });

    const allDay = "startDate" in input.occurrence;

    const clock = allDay
      ? "All day"
      : new Intl.DateTimeFormat("en-US", {
          timeStyle: "short",
          timeZone: input.occurrence.timeZone,
        }).format(Date.parse(input.occurrence.startInstant));

    const startClock = allDay
      ? event.locator('[data-part="event-time"]')
      : event.locator('[data-part="event-time"] bdi.fd-agenda-clock').first();

    await startClock.waitFor({
      state: "visible",
      timeout: browserTimeout,
    });
    signal.throwIfAborted();
    verified =
      sawPinnedOccurrence &&
      !unexpectedOccurrenceResponse &&
      (await event.count()) === 1 &&
      (await startClock.textContent()) === clock;
  } catch {
    verified = false;
  } finally {
    try {
      await browser?.close();
    } catch {
      clean = false;
    }
  }

  return { verified, clean };
}
