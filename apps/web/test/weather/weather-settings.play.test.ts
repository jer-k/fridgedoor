import { expect, it } from "@effect/vitest";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { WeatherSettingsWrite, type WeatherSettings as Settings } from "@fridgedoor/domain/weather";
import { Effect, Layer, Predicate, Queue, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { WeatherSettings } from "../../src/weather/weather-settings.ts";

const latitude = HtmlLocator.role("textbox", { name: "Latitude" });

const longitude = HtmlLocator.role("textbox", { name: "Longitude" });

const unit = HtmlLocator.role("combobox", { name: "Temperature" });

const save = HtmlLocator.role("button", { name: "Save weather settings" });

const alert = (text: string) =>
  Locator.text(text, { exact: true }).pipe(Locator.inside(HtmlLocator.role("alert")));

const decodeWrite = Schema.decodeUnknownSync(Schema.fromJsonString(WeatherSettingsWrite));

const coordinates = { latitudeTenths: 0, longitudeTenths: -1401 };

const start = { version: 0, unit: "celsius", location: null, canConfigure: true } as const;

const fixture = Effect.gen(function* () {
  let settings: typeof Settings.Type = start;
  let loseResponse = false;
  const writes: Array<typeof WeatherSettingsWrite.Type> = [];
  const changes = yield* Queue.unbounded<Uint8Array>();

  const http = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const respond = (response: Response) => HttpClientResponse.fromWeb(request, response);

      if (url.pathname === "/api/changes") {
        const body = yield* Stream.toReadableStreamEffect(Stream.fromQueue(changes));

        return respond(new Response(body, { headers: { "content-type": "text/event-stream" } }));
      }

      if (url.pathname !== "/api/weather/settings") {
        return yield* Effect.die(`Unexpected request: ${url.pathname}`);
      }

      if (!Predicate.isTagged("Uint8Array")(request.body)) return respond(Response.json(settings));

      const write = decodeWrite(new TextDecoder().decode(request.body.body));
      writes.push(write);

      if (write.version === settings.version)
        settings = { ...write, version: settings.version + 1, canConfigure: true };
      else if (
        write.version !== settings.version - 1 ||
        write.unit !== settings.unit ||
        write.location?.latitudeTenths !== settings.location?.latitudeTenths ||
        write.location?.longitudeTenths !== settings.location?.longitudeTenths
      )
        return respond(Response.json(new Conflict({ id: "weather" }), { status: 409 }));

      if (loseResponse) {
        loseResponse = false;

        return respond(Response.json(new DatabaseUnavailable(), { status: 503 }));
      }

      return respond(Response.json(settings));
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  return {
    writes,
    layer: Layer.succeed(HttpClient.HttpClient, http),
    update: (value: typeof Settings.Type) => {
      settings = value;
    },
    loseResponse: () => {
      loseResponse = true;
    },
    changed: Queue.offer(changes, new TextEncoder().encode('data: "changed"\n\n')),
  };
});

it.effect("saves only tenths, retries an ambiguous write unchanged, and clears the location", () =>
  Effect.gen(function* () {
    const api = yield* fixture;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(WeatherSettings, {});
      yield* play.expect(Locator.text("Weather is off.", { exact: true })).toExist();
      yield* play.expect(Locator.text("unauthenticated API can see and change")).toExist();

      yield* play.type(latitude, "0");
      yield* play.type(longitude, "-140.15");
      yield* play.click(unit);
      yield* play.click(HtmlLocator.role("option", { name: "Fahrenheit (°F)" }));
      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
      expect(api.writes).toEqual([]);

      api.loseResponse();
      yield* play.type(longitude, "−140,1");
      yield* play.submit(save);
      yield* play.expect(alert("Couldn’t confirm the save.")).toExist();
      yield* play.click(HtmlLocator.role("button", { name: "Retry save" }));

      const firstWrite = { version: 0, unit: "fahrenheit", location: coordinates };
      expect(api.writes).toEqual([firstWrite, firstWrite]);
      yield* play.expect(latitude).toHaveValue("0.0");
      yield* play.expect(unit).toHaveText("Fahrenheit (°F)");

      yield* play.click(HtmlLocator.role("button", { name: "Clear weather location" }));
      expect(api.writes[2]).toEqual({ version: 1, unit: "fahrenheit", location: null });
      yield* play.expect(Locator.text("Weather is off.", { exact: true })).toExist();
    }).pipe(Effect.provide(api.layer));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "keeps a conflicting draft until reset and hides controls when configuration is disabled",
  () =>
    Effect.gen(function* () {
      const api = yield* fixture;
      const enabled = { ...start, version: 1, location: coordinates };

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(WeatherSettings, {});
        yield* play.type(latitude, "-1.2");
        yield* play.type(longitude, "-140.1");

        api.update(enabled);
        yield* play.submit(save);
        yield* play.expect(alert("Weather settings changed on another display.")).toExist();
        yield* play.expect(latitude).toHaveValue("-1.2");
        expect(api.writes).toHaveLength(1);

        yield* play.click(HtmlLocator.role("button", { name: "Use saved settings" }));
        yield* play.expect(latitude).toHaveValue("0.0");

        api.update({ ...enabled, location: null, canConfigure: false });
        yield* api.changed;
        yield* TestHost.settle;
        yield* play.expect(latitude).toBeAbsent();
        yield* play.expect(unit).toBeAbsent();
      }).pipe(Effect.provide(api.layer));
    }).pipe(Effect.provide(TestHost.layer())),
);
