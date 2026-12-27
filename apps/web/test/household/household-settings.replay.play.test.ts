import { ListMembers } from "#queries/list-members";
import { expect, it } from "@effect/vitest";
import { Member, MemberDetails } from "@fridgedoor/domain/members";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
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

const swatch = (name: string) => HtmlLocator.role("radio", { name });

/** An alert with something to say: the card's live regions stay, empty. */
const alert = Locator.and(
  HtmlLocator.role("alert"),
  Locator.make("with text", (root) =>
    Locator.elements(root).filter((node) => Locator.textOf(node) !== ""),
  ),
);

const create = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ id: Member.fields.id, ...MemberDetails.fields })),
);

const edit = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ ...MemberDetails.fields, version: Member.fields.version })),
);

function fixture(initial: ReadonlyArray<typeof Member.Type>) {
  const members = new Map(initial.map((member) => [member.id, member]));
  const writes: { id: string; version: string | null }[] = [];
  let failure: "reject" | "timeout" | "lost" | "stall" | undefined;
  let readFailure: "reject" | "stall" | undefined;
  let writeDelay = false;
  let revision = 1;

  const http = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const id = url.pathname.split("/").at(-1) ?? "";

      const response = (value: Schema.Json, status = 200) =>
        HttpClientResponse.fromWeb(request, Response.json(value, { status }));

      if (request.method === "GET") {
        if (url.pathname === "/api/members") return response(Array.from(members.values()));
        const fault = readFailure;
        readFailure = undefined;

        if (fault === "stall") return yield* Effect.never;

        if (fault === "reject") return response({}, 503);

        const current = members.get(id);

        return current === undefined
          ? response(Schema.encodeSync(NotFound)(new NotFound({ id })), 404)
          : response(current);
      }

      const body = Predicate.isTagged(request.body, "Uint8Array")
        ? new TextDecoder().decode(request.body.body)
        : "";

      const fault = failure;
      failure = undefined;

      if (fault === "reject" || fault === "timeout")
        return response({}, fault === "timeout" ? 504 : 503);

      if (fault === "stall") return yield* Effect.never;

      if (writeDelay) {
        writeDelay = false;
        yield* Effect.sleep("4 seconds");
      }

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
    failNextRead: (value: typeof readFailure) => {
      readFailure = value;
    },
    delayNextWrite: () => {
      writeDelay = true;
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
    yield* play
      .expect(alert)
      .toHaveText("This member changed on another device. Reopen their details to try again.");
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
      yield* play.expect(alert).toExist();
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
    yield* play.expect(alert).toBeAbsent();
    yield* play.expect(button("Add member")).toExist();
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
    yield* play.expect(alert).toExist();
    trace.push({ action: "LostRemoval", state: { rows: f.members.size } });
    yield* play.click(button("Remove member"));
    yield* play.click(button("Confirm removal"));
    expect(f.writes.slice(2)).toEqual([
      { id: ada.id, version: edited?.version },
      { id: ada.id, version: edited?.version },
    ]);
    expect(f.members.size).toBe(0);
    yield* play.expect(button("Edit Adeline")).toBeAbsent();
    yield* play.expect(alert).toBeAbsent();
    yield* play.expect(button("Add member")).toExist();
    trace.push({ action: "RetryRemoval", state: { rows: f.members.size } });

    if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
    const result = yield* Effect.promise(() => conformHousehold("Members", trace));
    expect(result.status, JSON.stringify(result)).toBe("conforms");
    expect(result.matched).toBe(trace.length);
  }).pipe(Effect.provide(f.layer));
});

it.effect("reuses a create ID after a lost reply and conforms to the member model", () => {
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

    expect(f.writes[1]?.id).toBe(f.writes[0]?.id);
    yield* play.expect(button("Edit Ada")).toExist();
    yield* play.expect(button("Add member")).toExist();
    yield* play.expect(alert).toBeAbsent();

    if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
    const result = yield* Effect.promise(() => conformHousehold("Members", trace));
    expect(result.status, JSON.stringify({ result, trace })).toBe("conforms");
    expect(result.matched).toBe(trace.length);
    const corrupted = [...trace.slice(0, -1), { action: "RetryCreate", state: { rows: 2 } }];
    const mismatch = yield* Effect.promise(() => conformHousehold("Members", corrupted));
    expect(mismatch.status).toBe("mismatch");
    expect(mismatch.line).toBe(trace.length);
  }).pipe(Effect.provide(f.layer));
});

it.effect.each([
  { field: "name", name: "Adeline", colour: "#27634c", choice: "Forest" },
  { field: "colour", name: "Ada", colour: "#c2557b", choice: "Rose" },
])("keeps an amended create draft when only the $field changed", ({ name, colour, choice }) => {
  const f = fixture([]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(HouseholdSettingsNoDeps, { live: false });
    yield* play.click(button("Add member"));
    yield* play.type(nameField, "Ada");
    f.failNext("lost");
    yield* play.click(button("Save member"));

    const [original] = Array.from(f.members.values());
    expect(original?.name).toBe("Ada");
    yield* play.type(nameField, name);
    yield* play.click(swatch(choice));
    yield* play.click(button("Save member"));
    yield* play
      .expect(alert)
      .toHaveText("This member was already added, and saving again will update their details.");
    yield* play.expect(nameField).toHaveValue(name);
    yield* play.expect(swatch(choice)).toHaveAttribute("aria-checked", "true");
    expect(Array.from(f.members.values())).toEqual([original]);

    yield* play.click(button("Save member"));
    expect(f.writes).toEqual([
      { id: original?.id, version: null },
      { id: original?.id, version: null },
      { id: original?.id, version: original?.version },
    ]);
    expect(Array.from(f.members.values())).toMatchObject([{ id: original?.id, name, colour }]);
    yield* play.expect(alert).toBeAbsent();
    yield* play.expect(button(`Edit ${name}`)).toExist();
  }).pipe(Effect.provide(f.layer));
});

it.effect("keeps a create retry safe when its read-back fails", () => {
  const f = fixture([]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(HouseholdSettingsNoDeps, { live: false });
    yield* play.click(button("Add member"));
    yield* play.type(nameField, "Ada");
    f.failNext("lost");
    yield* play.click(button("Save member"));

    f.failNextRead("reject");
    yield* play.click(button("Save member"));
    yield* play.expect(alert).toHaveText("Couldn’t save this member. Try again.");
    yield* play.expect(nameField).toHaveValue("Ada");

    yield* play.click(button("Save member"));
    expect(f.writes).toEqual(
      Array.from({ length: 3 }, () => ({ id: f.writes[0]?.id, version: null })),
    );
    expect(f.members.size).toBe(1);
    yield* play.expect(alert).toBeAbsent();
    yield* play.expect(button("Add member")).toExist();
  }).pipe(Effect.provide(f.layer));
});

it.effect("allocates a new member ID for each form opened after Cancel or success", () => {
  const f = fixture([]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(HouseholdSettingsNoDeps, { live: false });
    yield* play.click(button("Add member"));
    yield* play.type(nameField, "Ada");
    f.failNext("lost");
    yield* play.click(button("Save member"));
    yield* play.click(button("Cancel"));

    for (const name of ["Grace", "Lin"]) {
      yield* play.click(button("Add member"));
      yield* play.type(nameField, name);
      yield* play.click(button("Save member"));
      yield* play.expect(button(`Edit ${name}`)).toExist();
    }

    expect(new Set(f.writes.map(({ id }) => id)).size).toBe(3);
    expect(Array.from(f.members.values(), ({ name }) => name)).toEqual(["Ada", "Grace", "Lin"]);
  }).pipe(Effect.provide(f.layer));
});

it.effect.each(["save", "remove"] as const)("keeps the draft when a %s never replies", (action) => {
  const f = fixture([ada]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(HouseholdSettingsNoDeps, { live: false });
    yield* play.click(button("Edit Ada"));
    yield* play.type(nameField, "Adeline");
    f.failNext("stall");

    if (action === "save") {
      yield* play.click(button("Save member"));
    } else {
      yield* play.click(button("Remove member"));
      yield* play.click(button("Confirm removal"));
    }

    yield* TestClock.adjust("4999 millis");
    yield* play.expect(alert).toBeAbsent();
    yield* TestClock.adjust("1 millis");
    yield* play
      .expect(alert)
      .toHaveText(
        action === "save"
          ? "Couldn’t save this member. Try again."
          : "Couldn’t remove this member. Check the member list and try again.",
      );
    yield* play.expect(nameField).toHaveValue("Adeline");
    yield* play.expect(button("Save member")).toBeDisabled(false);
    expect(f.members.get(ada.id)).toEqual(ada);
  }).pipe(Effect.provide(f.layer));
});

it.effect.each(["save", "remove"] as const)(
  "includes conflict read-back in the %s deadline",
  (action) => {
    const f = fixture([ada]);

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(HouseholdSettingsNoDeps, { live: false });
      yield* play.click(button("Edit Ada"));
      yield* play.type(nameField, "Adeline");
      f.members.set(ada.id, { ...ada, version: "42" });
      f.delayNextWrite();
      f.failNextRead("stall");

      if (action === "save") {
        yield* play.click(button("Save member"));
      } else {
        yield* play.click(button("Remove member"));
        yield* play.click(button("Confirm removal"));
      }

      yield* TestClock.adjust("4 seconds");
      expect(f.writes).toEqual([{ id: ada.id, version: ada.version }]);
      yield* play.expect(alert).toBeAbsent();
      yield* TestClock.adjust("1 second");
      yield* play
        .expect(alert)
        .toHaveText(
          action === "save"
            ? "Couldn’t save this member. Try again."
            : "Couldn’t remove this member. Check the member list and try again.",
        );
      yield* play.expect(nameField).toHaveValue("Adeline");
    }).pipe(Effect.provide(f.layer));
  },
);

it.effect("keeps the existing notice when a removal finds a newer member", () => {
  const f = fixture([ada]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(HouseholdSettingsNoDeps, { live: false });
    yield* play.click(button("Edit Ada"));
    const peer = { ...ada, name: "Peer edit", version: "42" };
    f.members.set(ada.id, peer);
    yield* play.click(button("Remove member"));
    yield* play.click(button("Confirm removal"));

    expect(f.members.get(ada.id)).toEqual(peer);
    yield* play
      .expect(alert)
      .toHaveText("This member changed on another device. Reopen their details to try again.");
    yield* play.expect(button("Edit Peer edit")).toExist();
  }).pipe(Effect.provide(f.layer));
});

it.effect("keeps a saved custom color intact when renaming a member", () => {
  const colour = "#aB4F7D";
  const f = fixture([{ ...ada, colour }]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(HouseholdSettingsNoDeps, { live: false });

    yield* play.click(button("Edit Ada"));
    yield* play.expect(swatch("Custom color")).toHaveAttribute("aria-checked", "true");
    yield* play.type(nameField, "Adeline");
    yield* play.click(button("Save member"));
    yield* play.expect(button("Edit Adeline")).toExist();
    expect(f.members.get(ada.id)).toMatchObject({ name: "Adeline", colour });
  }).pipe(Effect.provide(f.layer));
});
