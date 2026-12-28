import { expect, it } from "@effect/vitest";
import { PairingLimited, type NamedDisplay } from "@fridgedoor/domain/display-pairing";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect, Layer, Predicate, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { NamedDisplays } from "../../src/household/named-displays.ts";

const display: NamedDisplay = {
  name: "Den",
  linkId: "10000000-1234-4000-8000-000000000001",
  revision: 3,
  lastSeen: 1797790400000,
  preferences: {
    id: "20000000-1234-4000-8000-000000aaaaaa",
    version: 7,
    launch: "tasks",
    density: "standard",
    wallIdleReturn: false,
  },
};

const replacement = { ...display, linkId: "10000000-1234-4000-8000-000000000002" };

const button = (name: string) => HtmlLocator.role("button", { name });

const manage = button("Manage displays");

const refresh = button("Refresh displays");

const approve = button("Approve display");

const edit = button("Edit Den · aaaaaa");

const save = button("Save display");

const unlink = button("Unlink Den · aaaaaa");

const confirm = button("Confirm unlink");

const name = HtmlLocator.label("Display name");

const approvalForm = Locator.attr("method", "post");

const submission = (code: string) => ({ fields: { code }, entries: [["code", code]] });

const decode = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown));

function fixture(...responses: Response[]) {
  const requests: string[] = [];
  const writes: unknown[] = [];

  const client = HttpClient.make((request, url) =>
    Effect.sync(() => {
      expect(url.search).toBe("");
      expect(request.headers["authorization"]).toBeUndefined();
      expect(request.headers["x-fridgedoor-admin"]).toBe(
        request.method === "GET" ? undefined : "1",
      );
      requests.push(`${request.method} ${url.pathname}`);

      if (Predicate.isTagged(request.body, "Uint8Array"))
        writes.push(decode(new TextDecoder().decode(request.body.body)));
      const response = responses.shift();

      if (!response) throw new Error("Unexpected display request");

      return HttpClientResponse.fromWeb(request, response);
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  return { requests, writes, layer: Layer.succeed(HttpClient.HttpClient, client) };
}

it.effect("approves only a valid code on explicit submit and keeps it out of the UI log", () => {
  const api = fixture(Response.json([]), Response.json(display));

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(NamedDisplays, {});
    expect(api.requests).toEqual([]);
    yield* play.click(manage);
    yield* play.type(name, " ");
    yield* play.expect(approve).toHaveAttribute("aria-disabled", "true");
    yield* play.type(name, "  Den  ");
    yield* play.fire(approvalForm, "submit", submission("ABCD-01IO"));
    yield* play.expect(Locator.text("Enter all 8 characters")).toExist();
    yield* play.expect(HtmlLocator.label("Pairing code")).toBeFocused();
    expect(api.writes).toEqual([]);
    yield* play.fire(approvalForm, "submit", submission(" abcd-2e 3f "));
    yield* play.expect(edit).toExist();
    yield* play.expect(Locator.text("Display approved.")).toExist();
    expect(api.requests).toEqual(["GET /api/admin/displays", "POST /api/admin/displays/approve"]);
    expect(api.writes).toEqual([{ name: "Den", code: "ABCD2E3F" }]);
    expect(JSON.stringify(play.root.log())).not.toMatch(/abcd-01io|abcd-2e 3f|abcd2e3f/iu);
  }).pipe(Effect.provide([api.layer, TestHost.layer()]));
});

it.effect(
  "handles limited and expired codes and checks an uncertain approval by reading the list",
  () => {
    const api = fixture(
      Response.json([]),
      Response.json(new PairingLimited(), { status: 429 }),
      Response.json(new Conflict({ id: "display" }), { status: 409 }),
      Response.json([]),
      Response.json(new DatabaseUnavailable(), { status: 503 }),
      Response.json([display]),
    );

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(NamedDisplays, {});
      yield* play.click(manage);
      yield* play.type(name, "Den");
      yield* play.fire(approvalForm, "submit", submission("abcd2345"));
      yield* play.expect(Locator.text("Too many pairing attempts")).toExist();
      yield* play.fire(approvalForm, "submit", submission("abcd2345"));
      yield* play.expect(Locator.text("expired or already used")).toExist();
      yield* play.expect(approve).toHaveAttribute("aria-disabled", "true");
      yield* play.click(refresh);
      yield* play.fire(approvalForm, "submit", submission("abcd5678"));
      yield* play.expect(Locator.text("Couldn’t confirm approval")).toExist();
      yield* play.expect(refresh).toBeFocused();
      yield* play.expect(approve).toHaveAttribute("aria-disabled", "true");
      yield* play.click(refresh);
      yield* play.expect(edit).toExist();
      expect(api.writes).toHaveLength(3);
    }).pipe(Effect.provide([api.layer, TestHost.layer()]));
  },
);

it.effect(
  "distinguishes names and saves only the reviewed link, revision and preference version",
  () => {
    const other = {
      ...replacement,
      preferences: { ...display.preferences, id: "20000000-1234-4000-8000-000000bbbbbb" },
    };

    const settings = { launch: "today", density: "wall", wallIdleReturn: true };

    const api = fixture(
      Response.json([display, other]),
      Response.json({
        ...display,
        name: "Hall",
        revision: 4,
        preferences: { ...display.preferences, ...settings, version: 8 },
      }),
    );

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(NamedDisplays, {});
      yield* play.click(manage);
      yield* play.expect(button("Edit Den · bbbbbb")).toExist();

      const seen = new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(display.lastSeen);

      yield* play.expect(Locator.text(`Last seen around ${seen}`)).toExist();
      yield* play.click(edit);
      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
      yield* play.type(name, " Hall ");
      yield* play.expect(HtmlLocator.role("radiogroup", { name: "Open from home" })).toExist();
      yield* play.click(HtmlLocator.role("radio", { name: "Today" }));
      yield* play.expect(HtmlLocator.role("radiogroup", { name: "Home layout" })).toExist();
      yield* play.click(HtmlLocator.role("radio", { name: "Wall" }));
      yield* play.click(HtmlLocator.role("checkbox"));
      expect(api.writes).toEqual([]);
      yield* play.click(save);
      yield* play.expect(button("Edit Hall · aaaaaa")).toBeFocused();
      expect(api.requests).toEqual(["GET /api/admin/displays", "PUT /api/admin/displays"]);
      expect(api.writes).toEqual([
        {
          linkId: display.linkId,
          revision: 3,
          name: "Hall",
          preferences: { version: 7, ...settings },
        },
      ]);
    }).pipe(Effect.provide([api.layer, TestHost.layer()]));
  },
);

it.effect(
  "preserves a conflicted draft without retargeting on peer edits or a new link for the same browser",
  () => {
    const api = fixture(
      Response.json([display]),
      Response.json(new Conflict({ id: "display" }), { status: 409 }),
      Response.json([{ ...display, preferences: { ...display.preferences, version: 8 } }]),
      Response.json([replacement]),
    );

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(NamedDisplays, {});
      yield* play.click(manage);
      yield* play.click(edit);
      yield* play.type(name, "Draft");
      yield* play.click(save);
      yield* play.expect(Locator.text("changed or was unlinked elsewhere")).toExist();
      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
      yield* play.click(refresh);
      yield* play.expect(Locator.text("Compare your draft")).toExist();
      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
      yield* play.click(refresh);
      yield* play.expect(Locator.text("The original link is gone")).toExist();
      yield* play.expect(name).toHaveValue("Draft");
      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
      yield* play.click(button("Cancel"));
      yield* play.click(edit);
      yield* play.expect(name).toHaveValue("Den");
      expect(api.writes).toHaveLength(1);
    }).pipe(Effect.provide([api.layer, TestHost.layer()]));
  },
);

it.effect("requires a fresh unlink confirmation after a peer replaces the link", () => {
  const api = fixture(
    Response.json([display]),
    Response.json([{ ...display, revision: 4 }]),
    Response.json([replacement]),
    new Response(null, { status: 204 }),
  );

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(NamedDisplays, {});
    yield* play.click(manage);
    yield* play.click(unlink);
    yield* play.click(refresh);
    yield* play.expect(confirm).toHaveAttribute("aria-disabled", "true");
    yield* play.expect(Locator.text("review the current link before unlinking")).toExist();
    yield* play.click(refresh);
    yield* play.expect(confirm).toHaveAttribute("aria-disabled", "true");
    yield* play.expect(Locator.text("The original link is gone")).toExist();
    yield* play.click(button("Cancel"));
    yield* play.click(unlink);
    expect(api.writes).toEqual([]);
    yield* play.click(confirm);
    yield* play.expect(Locator.text("Display unlinked.")).toExist();
    yield* play.expect(unlink).toBeAbsent();
    expect(api.writes).toEqual([{ linkId: replacement.linkId, revision: 3 }]);
    expect(api.requests.at(-1)).toBe("POST /api/admin/displays/unlink");
  }).pipe(Effect.provide([api.layer, TestHost.layer()]));
});
