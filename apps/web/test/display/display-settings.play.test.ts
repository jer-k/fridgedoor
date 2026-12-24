// @vitest-environment happy-dom
import { assert, expect, it } from "@effect/vitest";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import {
  DisplayWrite,
  defaultDisplayDetails,
  type DisplayPreferences,
} from "@fridgedoor/domain/displays";
import { Effect, Predicate, Scheduler, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { vi } from "vitest";
import {
  displayCacheStorageKey,
  displayIdStorageKey,
  readCachedDisplay,
} from "../../src/display/display-preferences.ts";
import { DisplaySettings } from "../../src/display/display-settings.ts";
import { wallIdleStorageKey } from "../../src/display/wall-idle-preference.ts";

const settle = Effect.promise(() => setImmediate());

const decodeWrite = Schema.decodeUnknownSync(Schema.fromJsonString(DisplayWrite));

function displayServer() {
  let record: typeof DisplayPreferences.Type | undefined;
  let online = true;

  const http = HttpClient.make((request, url) =>
    Effect.sync(() => {
      const id = url.pathname.slice("/api/displays/".length);
      const respond = (response: Response) => HttpClientResponse.fromWeb(request, response);

      if (url.pathname === "/api/changes") {
        return respond(new Response(null, { status: 503 }));
      }

      if (!online) return respond(Response.json(new DatabaseUnavailable(), { status: 503 }));

      const current = record ?? { id, version: 0, ...defaultDisplayDetails };

      if (Predicate.isTagged("Uint8Array")(request.body)) {
        const write = decodeWrite(new TextDecoder().decode(request.body.body));

        if (write.version !== current.version) {
          return respond(Response.json(new Conflict({ id }), { status: 409 }));
        }

        record = { ...write, version: current.version + 1, id };
      }

      return respond(Response.json(record ?? current));
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  return {
    http,
    record: () => record,
    connect: (connected: boolean) => {
      online = connected;
    },
    changeElsewhere: () => {
      if (record !== undefined) record = { ...record, version: record.version + 1 };
    },
  };
}

const resetStorage = Effect.sync(() => {
  for (const key of [displayIdStorageKey, displayCacheStorageKey, wallIdleStorageKey]) {
    localStorage.removeItem(key);
  }
});

const mountSettings = Effect.fnUntraced(function* (http: HttpClient.HttpClient) {
  const container = document.createElement("div");
  document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

  yield* BrowserHost.mountEffect(DisplaySettings, { id: null }, container, { head: false }).pipe(
    Effect.provideService(HttpClient.HttpClient, http),
    Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
  );

  yield* settle;
  const toggle = container.querySelector<HTMLButtonElement>('button[role="switch"]');
  assert.isNotNull(toggle);

  return {
    toggle,
    firstAlertRegion: container.querySelector('[role="alert"]'),
    alert: () =>
      Array.from(container.querySelectorAll('[role="alert"]'), (region) => region.textContent).find(
        (text) => text !== "",
      ),
  };
});

it.effect(
  "migrates a previously enabled idle choice and saves subsequent changes through the API",
  () =>
    Effect.gen(function* () {
      yield* resetStorage;
      yield* Effect.addFinalizer(() => resetStorage);
      localStorage.setItem(wallIdleStorageKey, "true");
      const server = displayServer();

      yield* Effect.scoped(
        Effect.gen(function* () {
          const { toggle } = yield* mountSettings(server.http);
          const id = localStorage.getItem(displayIdStorageKey);
          expect(server.record()).toEqual({
            id,
            version: 1,
            ...defaultDisplayDetails,
            wallIdleReturn: true,
          });
          expect(toggle.getAttribute("aria-checked")).toBe("true");

          server.connect(false);
          window.dispatchEvent(new Event("online"));
          yield* settle;
          expect(toggle.disabled).toBe(true);
          expect(toggle.getAttribute("aria-checked")).toBe("true");

          server.connect(true);
          window.dispatchEvent(new Event("online"));
          yield* settle;
          expect(toggle.disabled).toBe(false);
          toggle.click();
          yield* settle;
          expect(toggle.getAttribute("aria-checked")).toBe("false");
          expect(server.record()).toEqual({
            id,
            version: 2,
            ...defaultDisplayDetails,
          });
          expect(readCachedDisplay()?.wallIdleReturn).toBe(false);
        }),
      );

      const { toggle } = yield* mountSettings(server.http);
      expect(toggle.getAttribute("aria-checked")).toBe("false");
      expect(server.record()?.version).toBe(2);
    }),
);

it.effect("keeps controls off when the browser blocks install storage", () =>
  Effect.gen(function* () {
    const storage = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("Blocked storage", "SecurityError");
    });

    yield* Effect.addFinalizer(() => Effect.sync(() => storage.mockRestore()));

    const server = displayServer();
    const { toggle, alert } = yield* mountSettings(server.http);

    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(alert()).toBe("Display preferences are unavailable in this browser.");
    expect(server.record()).toBeUndefined();
  }),
);

it.effect("recovers after reconnecting and only migrates once the server confirms the write", () =>
  Effect.gen(function* () {
    yield* resetStorage;
    yield* Effect.addFinalizer(() => resetStorage);
    localStorage.setItem(wallIdleStorageKey, "false");
    const server = displayServer();
    server.connect(false);
    const { toggle, alert } = yield* mountSettings(server.http);
    const id = localStorage.getItem(displayIdStorageKey);
    assert.isNotNull(id);

    expect(toggle.disabled).toBe(true);
    expect(alert()).toBe("Couldn’t load display preferences.");
    expect(readCachedDisplay()).toBeNull();

    server.connect(true);
    window.dispatchEvent(new Event("online"));
    yield* settle;

    expect(toggle.disabled).toBe(false);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(alert()).toBeUndefined();
    expect(server.record()).toEqual({ id, version: 1, ...defaultDisplayDetails });
  }),
);

it.effect("announces save problems in an alert region that was already on the page", () =>
  Effect.gen(function* () {
    yield* resetStorage;
    yield* Effect.addFinalizer(() => resetStorage);
    localStorage.setItem(wallIdleStorageKey, "false");
    const server = displayServer();
    const { toggle, firstAlertRegion } = yield* mountSettings(server.http);
    assert.isNotNull(firstAlertRegion);
    expect(firstAlertRegion.textContent).toBe("");

    server.changeElsewhere();
    toggle.click();
    yield* settle;
    expect(firstAlertRegion.textContent).toBe(
      "This display changed elsewhere. Review the current settings and try again.",
    );

    server.connect(false);
    toggle.click();
    yield* settle;
    expect(firstAlertRegion.isConnected).toBe(true);
    expect(firstAlertRegion.textContent).toBe(
      "Couldn’t confirm the save. Try again when connected.",
    );
  }),
);
