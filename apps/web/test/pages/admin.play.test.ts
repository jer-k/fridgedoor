import { expect, it } from "@effect/vitest";
import { AdminForbidden, AdminRequired, type AdminAccess } from "@fridgedoor/domain/admin";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect, Layer, Predicate, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { AdminPage } from "../../src/pages/admin.ts";

const props = {
  wall: false,
  householdTimeZone: {
    saved: { timeZone: null, version: 0 },
    deviceTimeZone: "UTC",
    waiting: false,
    failed: false,
  },
};

const name = HtmlLocator.role("textbox", { name: "Household name" });

const button = (label: string) => HtmlLocator.role("button", { name: label });

const save = button("Save name");

const refresh = button("Refresh access");

const decode = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ name: Schema.String, version: Schema.Natural })),
);

function fixture(mode: AdminAccess["mode"], responses: Response[]) {
  const requests: string[] = [];
  const writes: unknown[] = [];

  const http = HttpClient.make((request, url) =>
    Effect.sync(() => {
      const respond = (response: Response) => HttpClientResponse.fromWeb(request, response);
      const path = url.pathname;
      expect(request.headers["authorization"]).toBeUndefined();
      expect(request.headers["x-fridgedoor-admin"]).toBe(
        request.method === "GET" ? undefined : "1",
      );

      if (path === "/api/changes")
        return respond(new Response(null, { headers: { "content-type": "text/event-stream" } }));

      if (
        ["/api/members", "/api/calendars", "/api/ics-feed-aliases"].includes(path) &&
        request.method === "GET"
      )
        return respond(Response.json([]));
      requests.push(`${request.method} ${path}`);

      if (path === "/api/admin/access") return respond(Response.json({ mode }));

      if (path === "/api/admin" && Predicate.isTagged(request.body, "Uint8Array"))
        writes.push(decode(new TextDecoder().decode(request.body.body)));
      const next = responses.shift();

      if (next === undefined) throw new Error(`Unexpected request ${path}`);

      return respond(next);
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  return { requests, writes, layer: Layer.succeed(HttpClient.HttpClient, http) };
}

for (const mode of ["disabled", "misconfigured"] as const) {
  it.effect(`does not request a challenge or mount editors when ${mode}`, () => {
    const api = fixture(mode, []);

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AdminPage, props);
      yield* play
        .expect(
          Locator.text(
            mode === "disabled"
              ? "Administration is disabled"
              : "check the administrator credentials",
          ),
        )
        .toExist();
      yield* play.expect(name).toBeAbsent();
      yield* play.expect(button("Add member")).toBeAbsent();
      yield* play.expect(button("Save time zone")).toBeAbsent();
      yield* play.expect(button("Manage displays")).toBeAbsent();
      expect(api.requests).toEqual(["GET /api/admin/access"]);
    }).pipe(Effect.provide([api.layer, TestHost.layer()]));
  });
}

it.effect("waits for an explicit retry after a canceled browser prompt", () => {
  const api = fixture("protected", [
    Response.json(new AdminRequired(), { status: 401 }),
    Response.json({ name: "Home", version: 2 }),
    Response.json(new AdminRequired(), { status: 401 }),
    Response.json({ name: "Home", version: 2 }),
  ]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AdminPage, props);
    yield* play.expect(name).toBeAbsent();
    yield* play.expect(button("Manage displays")).toBeAbsent();
    yield* play.expect(button("Add member")).toBeAbsent();
    yield* TestHost.settle;
    expect(api.requests).toEqual(["GET /api/admin/access", "GET /api/admin"]);
    yield* play.click(button("Sign in again"));
    yield* play.expect(name).toHaveValue("Home");
    yield* play.type(name, "Green House");
    yield* play.click(save);
    yield* play.expect(button("Sign in again")).toExist();
    expect(api.requests.filter((path) => path === "GET /api/admin")).toHaveLength(2);
    yield* play.click(button("Sign in again"));
    yield* play.expect(name).toHaveValue("Green House");
  }).pipe(Effect.provide([api.layer, TestHost.layer()]));
});

it.effect(
  "validates trimmed names and requires review before saving against a peer revision",
  () => {
    const api = fixture("demo", [
      Response.json({ name: null, version: 0 }),
      Response.json(new Conflict({ id: "household" }), { status: 409 }),
      Response.json({ name: "Other", version: 1 }),
      Response.json({ name: "Other", version: 1 }),
      Response.json({ name: "Home", version: 2 }),
    ]);

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AdminPage, props);
      yield* play.expect(Locator.text("Open public demo")).toExist();
      yield* play.type(name, " ");
      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
      yield* play.type(name, "X".repeat(101));
      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
      yield* play.type(name, "X".repeat(100));
      yield* play.expect(save).toHaveAttribute("aria-disabled", false);
      yield* play.type(name, "  Home ");
      yield* play.click(save);
      yield* play.expect(Locator.text("changed on another device")).toExist();
      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
      yield* play.click(refresh);
      yield* play.click(refresh);
      yield* play.expect(Locator.text("Current name: Other")).toExist();
      yield* play.expect(name).toHaveValue("  Home ");
      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
      yield* play.click(button("Keep my draft"));
      yield* play.click(save);
      yield* play.expect(name).toHaveValue("Home");
      yield* play.expect(Locator.text("Household name saved.")).toExist();
      expect(api.writes).toEqual([
        { name: "Home", version: 0 },
        { name: "Home", version: 1 },
      ]);
    }).pipe(Effect.provide([api.layer, TestHost.layer()]));
  },
);

it.effect(
  "retains drafts after a denied or unconfirmed save and allows discarding after a change",
  () => {
    const api = fixture("protected", [
      Response.json({ name: "Home", version: 3 }),
      Response.json(new AdminForbidden(), { status: 403 }),
      Response.json({ name: "Home", version: 3 }),
      Response.json(new DatabaseUnavailable(), { status: 503 }),
      Response.json({ name: "New", version: 4 }),
    ]);

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AdminPage, props);
      yield* play.type(name, "Draft");
      yield* play.click(save);
      yield* play.expect(Locator.text("server denied this change")).toExist();
      yield* play.click(refresh);
      yield* play.expect(name).toHaveValue("Draft");
      yield* play.click(save);
      yield* play.expect(Locator.text("Couldn’t confirm the save")).toExist();
      yield* play.expect(name).toHaveValue("Draft");
      yield* play.click(refresh);
      yield* play.click(button("Discard draft"));
      yield* play.expect(name).toHaveValue("New");
      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
    }).pipe(Effect.provide([api.layer, TestHost.layer()]));
  },
);

it.effect(
  "keeps member and time zone drafts across access failures without automatically challenging",
  () => {
    const api = fixture("protected", [
      Response.json({ name: "Home", version: 1 }),
      Response.json(new AdminRequired(), { status: 401 }),
      Response.json(new AdminForbidden(), { status: 403 }),
      Response.json({ name: "Home", version: 1 }),
    ]);

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AdminPage, props);
      const zone = HtmlLocator.role("combobox", { name: "Time zone" });
      const member = HtmlLocator.role("textbox", { name: "Name" });
      yield* play.click(button("Add member"));
      yield* play.type(member, "Sample");
      yield* play.click(button("Save member"));
      yield* play.expect(Locator.text("Refresh access in Household administration")).toExist();
      yield* play.change(zone, "Asia/Tokyo");
      yield* play.click(button("Save time zone"));
      yield* play.expect(Locator.text("server denied this change")).toExist();
      expect(api.requests).toEqual([
        "GET /api/admin/access",
        "GET /api/admin",
        "POST /api/members",
        "PUT /api/household/time-zone",
      ]);
      yield* play.click(refresh);
      yield* play.expect(member).toHaveValue("Sample");
      yield* play.expect(zone).toHaveValue("Asia/Tokyo");
    }).pipe(Effect.provide([api.layer, TestHost.layer()]));
  },
);

it.effect("keeps name edits separate from saved setup values without another sign-in", () => {
  const api = fixture("protected", [Response.json({ name: "Elm House", version: 2 })]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(AdminPage, props);
    yield* play.type(name, "Birch House");
    yield* play.click(button("Guided setup"));
    yield* play.expect(Locator.text("Elm House")).toExist();
    yield* play.expect(Locator.text("Unsaved changes")).toExist();
    yield* play.expect(Locator.text("Finish and open Today")).toBeAbsent();
    yield* play.click(button("Close guide"));
    yield* play.expect(name).toHaveValue("Birch House");
    expect(api.requests).toEqual(["GET /api/admin/access", "GET /api/admin"]);
    expect(api.writes).toEqual([]);
  }).pipe(Effect.provide([api.layer, TestHost.layer()]));
});

it.effect(
  "loads displays only on demand outside the guide and preserves administration drafts",
  () => {
    const api = fixture("protected", [
      Response.json({ name: "Home", version: 3 }),
      Response.json([]),
    ]);

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(AdminPage, props);
      yield* play.type(name, "New name");
      yield* play.click(button("Manage displays"));
      yield* play.expect(Locator.text("No displays linked yet.")).toExist();
      const displayName = HtmlLocator.label("Display name");
      yield* play.type(displayName, "Den");
      yield* play.click(button("Guided setup"));
      yield* play.expect(button("Refresh displays")).toBeAbsent();
      yield* play.click(button("Close guide"));
      yield* play.expect(name).toHaveValue("New name");
      yield* play.expect(displayName).toHaveValue("Den");
      expect(api.requests).toEqual([
        "GET /api/admin/access",
        "GET /api/admin",
        "GET /api/admin/displays",
      ]);
    }).pipe(Effect.provide([api.layer, TestHost.layer()]));
  },
);
