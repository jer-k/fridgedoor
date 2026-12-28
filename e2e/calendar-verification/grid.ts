import { chromium, type BrowserType } from "@playwright/test";
import { Schema } from "effect";
import { GoogleUpdate } from "../../packages/domain/src/calendar.ts";
import { isDeepStrictEqual } from "node:util";
import type { AgendaInput } from "./run.ts";
import { timeBox } from "../support/pick-controls.ts";

interface GridInput {
  readonly http: AgendaInput["http"];
  readonly origin: string;
  readonly date: string;
  readonly timeZone: string;
  readonly title: string;
  readonly endpoint: string;
  readonly resize: boolean;
  readonly expected: typeof GoogleUpdate.Type;
  readonly prepareUndo?: () => Promise<typeof GoogleUpdate.Type>;
  readonly save: (payload: typeof GoogleUpdate.Type) => Promise<Response>;
  readonly deadline: AbortSignal;
}

/** Drive the production grid offline. Allow only the separately predicted update for each reviewed action. */
export async function dragSchedule(input: GridInput, engine: BrowserType = chromium) {
  const browser = await engine.launch({ timeout: 8000 });
  let armed: typeof GoogleUpdate.Type | undefined;
  let attempts = 0;
  let refused = false;
  let reads = 0;

  try {
    const context = await browser.newContext({
      acceptDownloads: false,
      offline: true,
      serviceWorkers: "block",
      timezoneId: input.timeZone,
      locale: "en-US",
      viewport: { width: 1180, height: 900 },
    });

    await context.routeWebSocket("**/*", (socket) => socket.close());
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());

      try {
        input.deadline.throwIfAborted();

        if (url.origin !== input.origin || url.pathname === "/api/changes")
          return await route.abort();

        if (request.method() === "GET" && ++reads <= 80) {
          const { body, status, contentType } = await input.http.read(url, "GET", 3 * 1024 * 1024);

          return await route.fulfill({ status, contentType, body });
        }

        attempts++;

        const payload = Schema.decodeUnknownSync(GoogleUpdate, { onExcessProperty: "error" })(
          request.postDataJSON(),
        );

        if (
          attempts > (input.prepareUndo ? 2 : 1) ||
          !armed ||
          request.method() !== "PUT" ||
          url.href !== input.origin + input.endpoint ||
          !isDeepStrictEqual(payload, armed)
        ) {
          refused = true;

          return await route.abort();
        }

        armed = undefined;
        const response = await input.save(payload);
        await route.fulfill({
          status: response.status,
          contentType: "application/json",
          body: Buffer.from(await response.arrayBuffer()),
        });
      } catch {
        if (request.method() !== "GET") refused = true;
        await route.abort().catch(() => {});
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    await page.goto(
      input.origin +
        "/calendar?date=" +
        input.date +
        "&calendarView=" +
        (input.resize ? "day" : "week"),
      { waitUntil: "domcontentloaded" },
    );

    const event = page.getByRole("button", {
      name: ", " + input.title,
    });

    const dialog = page.getByRole("dialog", {
      name: input.resize ? "Resize event" : "Move event",
      exact: true,
    });

    const propose = async () => {
      await event.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await event.focus();
      const handle = page.getByRole("button", { name: "Resize " + input.title, exact: true });
      await handle.waitFor({ state: "visible" });
      const source = await (input.resize ? handle : event).boundingBox();
      const bounds = await event.boundingBox();

      if (!source || !bounds) throw new Error("Missing grid target");
      const x = source.x + source.width / 2;
      const y = source.y + source.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + bounds.height / (input.resize ? 2 : 3), { steps: 8 });
      await page.mouse.up();

      const clock = await timeBox(
        dialog,
        input.resize ? "New end time" : "New start time",
      ).innerText();

      const wanted = input.resize ? input.expected.event.end : input.expected.event.start;

      const [hour, minute] = wanted.value.slice(11, 16).split(":").map(Number);
      const shown = `${(hour ?? 0) % 12 || 12}:${String(minute).padStart(2, "0")} ${(hour ?? 0) < 12 ? "AM" : "PM"}`;

      if (clock.replace(/\s+/gu, " ").trim() !== shown || Number(attempts) !== 0)
        throw new Error("Unexpected proposal");
    };

    await propose();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await propose();
    armed = input.expected;
    await dialog.getByRole("button", { name: "Save change", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Schedule saved", exact: true })
      .waitFor({ timeout: 20000 });

    if (refused || attempts !== 1) throw new Error("Unexpected grid mutation");

    if (input.prepareUndo) {
      armed = await input.prepareUndo();

      const undo = page
        .getByRole("dialog", { name: "Schedule saved", exact: true })
        .getByRole("button", { name: "Undo", exact: true });

      await undo.press("Enter");
      await page
        .getByRole("dialog", { name: "Original schedule restored", exact: true })
        .waitFor({ timeout: 20000 });

      if (refused || Number(attempts) !== 2) throw new Error("Unexpected undo mutation");
    }
  } finally {
    await browser.close();
  }
}
