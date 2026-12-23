import { ListMembers } from "#queries/list-members";
import { expect, it } from "@effect/vitest";
import { Member, MemberDetails } from "@fridgedoor/domain/members";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import type { Observation } from "everystate";
import {
  HouseholdSettingsNoDeps,
  RefreshMembers,
  RemoveMember,
  SaveMember,
} from "../../src/household/household-settings.ts";
import { MembersApi } from "../../src/services/api.ts";
import { HouseholdChanges } from "../../src/services/household-changes.ts";
import { ada } from "./household-settings.cases.ts";
import { conformHousehold } from "./members-time-zone-spec.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const nameField = HtmlLocator.role("textbox", { name: "Name" });

const create = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ id: Member.fields.id, ...MemberDetails.fields })),
);

const edit = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ ...MemberDetails.fields, version: Member.fields.version })),
);

function fixture(initial: ReadonlyArray<typeof Member.Type>) {
  const members = new Map(initial.map((member) => [member.id, member]));
  const writes: { id: string; version: string | null }[] = [];
  let failure: "reject" | "timeout" | "lost" | undefined;
  let revision = 1;

  const http = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const id = url.pathname.split("/").at(-1) ?? "";

      const response = (value: Schema.Json, status = 200) =>
        HttpClientResponse.fromWeb(request, Response.json(value, { status }));

      if (request.method === "GET") return response(Array.from(members.values()));

      const body = Predicate.isTagged(request.body, "Uint8Array")
        ? new TextDecoder().decode(request.body.body)
        : "";

      const fault = failure;
      failure = undefined;

      if (fault === "reject" || fault === "timeout")
        return response({}, fault === "timeout" ? 504 : 503);

      const current = members.get(id);

      switch (request.method) {
        case "POST": {
          const data = create(body);
          writes.push({ id: data.id, version: null });

          if (members.has(data.id))
            return response(Schema.encodeSync(Conflict)(new Conflict({ id: data.id })), 409);
          const created = { ...data, version: String(++revision) };
          members.set(data.id, created);

          if (fault !== "lost") return response(created, 201);
          break;
        }

        case "PUT": {
          const data = edit(body);
          writes.push({ id, version: data.version });

          if (current === undefined)
            return response(Schema.encodeSync(NotFound)(new NotFound({ id })), 404);

          if (current.version !== data.version)
            return response(Schema.encodeSync(Conflict)(new Conflict({ id })), 409);
          const updated = { ...data, id, version: String(++revision) };
          members.set(id, updated);

          if (fault !== "lost") return response(updated);
          break;
        }

        case "DELETE": {
          const version = url.searchParams.get("version");
          writes.push({ id, version });

          if (current === undefined)
            return response(Schema.encodeSync(NotFound)(new NotFound({ id })), 404);

          if (current.version !== version)
            return response(Schema.encodeSync(Conflict)(new Conflict({ id })), 409);
          members.delete(id);

          if (fault !== "lost")
            return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }));
          break;
        }
      }

      return yield* new HttpClientError.HttpClientError({
        reason: new HttpClientError.TransportError({
          request,
          description: "Reply lost after commit",
        }),
      });
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  return {
    members,
    writes,
    failNext: (value: typeof failure) => {
      failure = value;
    },
    layer: Layer.mergeAll(
      ListMembers.layer,
      SaveMember.layer,
      RemoveMember.layer,
      RefreshMembers.layer,
      Layer.succeed(HouseholdChanges, Stream.never),
    ).pipe(
      Layer.provide(MembersApi.layer),
      Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
      Layer.provideMerge(TestHost.layer()),
    ),
  };
}

it.effect("submits the reviewed member even when the server has a newer version", () => {
  const f = fixture([ada]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(HouseholdSettingsNoDeps, { live: false });
    yield* play.click(button("Edit Ada"));
    yield* play.type(nameField, "My draft");
    const peer = { ...ada, name: "Peer edit", version: "42" };
    f.members.set(ada.id, peer);

    yield* play.click(button("Save member"));
    expect(f.writes).toEqual([{ id: ada.id, version: ada.version }]);
    expect(f.members.get(ada.id)).toEqual(peer);
    yield* play.expect(button("Edit Peer edit")).toExist();
  }).pipe(Effect.provide(f.layer));
});

it.effect("keeps a member draft after a failed save or a gateway timeout", () => {
  const f = fixture([ada]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(HouseholdSettingsNoDeps, { live: false });
    yield* play.click(button("Edit Ada"));
    yield* play.type(nameField, "My draft");

    for (const failure of ["reject", "timeout"] as const) {
      f.failNext(failure);
      yield* play.click(button("Save member"));
      yield* play.expect(HtmlLocator.role("alert")).toExist();
      yield* play.expect(nameField).toHaveValue("My draft");
      expect(f.members.get(ada.id)).toEqual(ada);
    }
  }).pipe(Effect.provide(f.layer));
});

it.effect("retries a lost edit and removal reply without a second mutation", () => {
  const f = fixture([ada]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(HouseholdSettingsNoDeps, { live: false });

    const trace: Observation[] = [
      { state: { rows: 0 } },
      { action: "WebLoaded", state: { rows: f.members.size } },
    ];

    yield* play.click(button("Edit Ada"));
    trace.push({ action: "OpenEdit", state: { rows: f.members.size } });
    yield* play.type(nameField, "Adeline");
    f.failNext("lost");
    yield* play.click(button("Save member"));
    yield* play.expect(nameField).toHaveValue("Adeline");
    trace.push({ action: "LostEdit", state: { rows: f.members.size } });
    yield* play.click(button("Save member"));
    trace.push({ action: "RetryEdit", state: { rows: f.members.size } });
    expect(f.writes).toEqual([
      { id: ada.id, version: ada.version },
      { id: ada.id, version: ada.version },
    ]);
    const edited = f.members.get(ada.id);
    expect(edited?.name).toBe("Adeline");
    expect(f.members.size).toBe(1);

    yield* play.click(button("Edit Adeline"));
    trace.push({ action: "OpenEdit", state: { rows: f.members.size } });
    f.failNext("lost");
    yield* play.click(button("Remove member"));
    yield* play.click(button("Confirm removal"));
    yield* play.expect(HtmlLocator.role("alert")).toExist();
    trace.push({ action: "LostRemoval", state: { rows: f.members.size } });
    yield* play.click(button("Remove member"));
    yield* play.click(button("Confirm removal"));
    expect(f.writes.slice(2)).toEqual([
      { id: ada.id, version: edited?.version },
      { id: ada.id, version: edited?.version },
    ]);
    expect(f.members.size).toBe(0);
    yield* play.expect(button("Edit Adeline")).toBeAbsent();
    trace.push({ action: "RetryRemoval", state: { rows: f.members.size } });

    const result = yield* Effect.promise(() => conformHousehold("Members", trace));
    expect(result.status, JSON.stringify(result)).toBe("conforms");
    expect(result.matched).toBe(trace.length);
  }).pipe(Effect.provide(f.layer));
});

it.effect("locates the known duplicate on a lost create reply in the mounted trace", () => {
  const f = fixture([]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(HouseholdSettingsNoDeps, { live: false });
    const trace: Observation[] = [{ state: { rows: f.members.size } }];
    yield* play.click(button("Add member"));
    yield* play.type(nameField, "Ada");
    trace.push({ action: "Open", state: { rows: f.members.size } });

    f.failNext("lost");
    yield* play.click(button("Save member"));
    yield* play.expect(nameField).toHaveValue("Ada");
    trace.push({ action: "LostCreate", state: { rows: f.members.size } });

    yield* play.click(button("Save member"));
    trace.push({ action: "RetryCreate", state: { rows: f.members.size } });
    expect(f.writes).toHaveLength(2);

    const result = yield* Effect.promise(() => conformHousehold("Members", trace));
    expect(result.status, JSON.stringify({ result, trace })).toBe("mismatch");
    expect(result.line).toBe(4);
    expect(new Set(f.writes.map(({ id }) => id)).size).toBe(2);
  }).pipe(Effect.provide(f.layer));
});
