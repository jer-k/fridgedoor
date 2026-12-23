import { expect, it } from "@effect/vitest";
import { PairingLimited } from "@fridgedoor/domain/display-pairing";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Deferred, Effect, Fiber, Layer, Predicate, Redacted, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { Component } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { conform, init, type Observation } from "everystate";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DisplayPairingClient } from "../../src/display/display-pairing.ts";
import { ChangeNotifications, PushMessage } from "../../src/display/push-settings.ts";
import { PairingSettingsNoDeps, RequestPairing } from "../../src/display/pairing-settings.ts";
import {
  beginPairing,
  PairingProofStore,
  type PairingProof,
} from "../../src/display/pairing-proof.ts";
import { DisplayPairingApi } from "../../src/services/api.ts";

const id = "60fceb7f-feba-47b6-9c3e-d90040d62bb4";

const linkId = "cb25c134-0812-4be7-bb23-925258827b35";

const linked = { state: "linked", linkId, name: "Kitchen" };

const pending = { state: "pending", expiresAt: 300_000, remainingMs: 300_000 };

const button = (name: string) => HtmlLocator.role("button", { name });

const start = button("Get pairing code");

const rotate = button("Get new pairing code");

const unlink = button("Unlink this display");

const confirm = button("Confirm unlink");

const code = Locator.text("ABCD 2345");

const Settings = PairingSettingsNoDeps.pipe(
  Component.provide(RequestPairing.layer),
  Component.provide(
    ChangeNotifications.toLayer(() =>
      Effect.succeed(
        PushMessage.FinishedNotificationAction({
          status: null,
          note: "",
          ready: false,
          allowed: false,
        }),
      ),
    ),
  ),
);

const decode = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      id: Schema.String,
      token: Schema.String,
      linkId: Schema.optionalKey(Schema.String),
    }),
  ),
);

function fixture(
  responses: (Response | (() => Response) | Effect.Effect<Response>)[],
  initial: PairingProof | null = null,
  writeDelay: (write: number) => Effect.Effect<void> = () => Effect.void,
) {
  let proof = initial;
  let writes = 0;
  const requests: string[] = [];
  const tokens: string[] = [];

  const store = Layer.succeed(PairingProofStore, {
    change: (displayId, edit) =>
      Effect.gen(function* () {
        expect(displayId).toBe(id);
        const saved = edit(proof);
        proof = saved;

        yield* writeDelay(++writes);

        return saved;
      }),
  });

  const http = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      expect(request.method).toBe("POST");
      expect(url.search).toBe("");
      expect(request.headers["x-fridgedoor-admin"]).toBe("1");

      if (!Predicate.isTagged("Uint8Array")(request.body) || proof === null)
        throw new Error("Missing proof");

      const payload = decode(new TextDecoder().decode(request.body.body));
      expect(payload.id).toBe(id);
      expect(payload.token).toMatch(/^[a-f0-9]{64}$/u);
      expect(payload.token).toBe(Redacted.value(proof.token));
      expect(payload.linkId).toBe(url.pathname.endsWith("/unlink") ? linkId : undefined);
      requests.push(url.pathname);
      tokens.push(payload.token);
      const response = responses.shift();

      if (response === undefined) throw new Error("Unexpected request");

      return HttpClientResponse.fromWeb(
        request,
        Effect.isEffect(response)
          ? yield* response
          : Predicate.isFunction(response)
            ? response()
            : response,
      );
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  const layer = DisplayPairingClient.layerNoDeps.pipe(
    Layer.provide([DisplayPairingApi.layer, store]),
    Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
    Layer.provideMerge(TestHost.layer()),
  );

  return {
    layer,
    requests,
    tokens,
    proof: () => proof,
    replace: (next: PairingProof) => {
      proof = next;
    },
  };
}

const challenge = () =>
  Response.json({
    code: "ABCD2345",
    expiresAt: pending.expiresAt,
    remainingMs: pending.remainingMs,
  });

const lost = () => Response.json(new DatabaseUnavailable(), { status: 503 });

it.effect(
  "starts only on request, rotates with the saved proof and confirms the current link before unlinking",
  () => {
    const api = fixture([
      challenge(),
      Response.json(pending),
      Response.json({ code: "WXYZ9876", expiresAt: 304_000, remainingMs: 300_000 }),
      Response.json(linked),
      lost(),
      Response.json({ state: "unlinked" }),
      challenge(),
    ]);

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Settings, { id, demo: true });
      yield* play.expect(Locator.text("Public demo")).toExist();
      yield* play.expect(start).toExist();
      expect(api.requests).toEqual([]);
      expect(api.proof()).toBeNull();

      yield* play.click(start);
      yield* play.expect(code).toExist();
      expect(JSON.stringify(play.root.log())).not.toContain("ABCD2345");
      yield* TestClock.adjust("4 seconds");
      yield* play.expect(code).toExist();
      yield* play.click(rotate);
      yield* play.expect(code).toBeAbsent();
      yield* play.expect(Locator.text("WXYZ 9876")).toExist();
      yield* TestClock.adjust("4 seconds");
      yield* play.expect(Locator.text("Kitchen")).toExist();
      yield* play.expect(rotate).toBeAbsent();
      yield* play.click(unlink);
      yield* play.click(button("Cancel"));
      yield* play.click(unlink);
      expect(api.requests).toHaveLength(4);
      yield* play.click(confirm);
      yield* play.expect(start).toExist();
      expect(api.proof()).toBeNull();
      expect(api.requests).toEqual(
        ["start", "status", "start", "status", "unlink", "status"].map(
          (path) => `/api/display-pairing/${path}`,
        ),
      );
      expect(new Set(api.tokens).size).toBe(1);
      yield* play.click(start);
      expect(new Set(api.tokens).size).toBe(2);
    }).pipe(Effect.provide(api.layer));
  },
);

it.effect(
  "hides a code at its deadline even if status fails and recovers a lost start without auto-rotating",
  () => {
    const api = fixture([
      Response.json({ code: "ABCD2345", expiresAt: 5_000, remainingMs: 5_000 }),
      lost(),
      lost(),
      Response.json(pending),
      Response.json(linked),
    ]);

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Settings, { id, demo: false });
      yield* TestClock.adjust("10 minutes");
      yield* play.click(start);
      yield* play.expect(code).toExist();
      yield* TestClock.adjust("5 seconds");
      yield* play.expect(code).toBeAbsent();
      yield* play.expect(Locator.text("Pairing code expired")).toExist();
      yield* play.click(rotate);
      yield* play.expect(Locator.text("Waiting for approval")).toExist();
      yield* TestClock.adjust("4 seconds");
      yield* play.expect(Locator.text("Kitchen")).toExist();
      expect(api.requests.filter((path) => path.endsWith("/start"))).toHaveLength(2);
    }).pipe(Effect.provide(api.layer));
  },
);

it.effect("recovers a new link on the same display after a stale unlink", () => {
  const proof = { ...beginPairing(null, 0), unconfirmedUntil: 0, startingUntil: 0 };

  const api = fixture(
    [
      Response.json(linked),
      Response.json(new Conflict({ id }), { status: 409 }),
      Response.json({ ...linked, linkId: id, name: "Office" }),
    ],
    proof,
  );

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(Settings, { id, demo: false });
    yield* play.click(unlink);
    yield* play.click(confirm);
    yield* play.expect(Locator.text("Office")).toExist();
    yield* play.expect(confirm).toBeAbsent();
    expect(api.proof()).toEqual(proof);
  }).pipe(Effect.provide(api.layer));
});

it.effect("reports presence quietly every 90 seconds and stops sending once unlinked", () => {
  const api = fixture([Response.json(linked), lost(), Response.json({ state: "unlinked" })], {
    ...beginPairing(null, 0),
    unconfirmedUntil: 0,
    startingUntil: 0,
  });

  return Effect.gen(function* () {
    const client = yield* DisplayPairingClient;
    yield* client.presence(id).pipe(Stream.runDrain, Effect.forkScoped);
    yield* TestClock.adjust("89 seconds");
    expect(api.requests).toEqual(["/api/display-pairing/status"]);
    yield* TestClock.adjust("4 minutes");
    expect(api.requests).toEqual(Array(3).fill("/api/display-pairing/status"));
    expect(api.proof()).toBeNull();
  }).pipe(Effect.provide(api.layer));
});

it.effect("keeps a newer tab’s proof when an older status reply reports unlinked", () => {
  const prior = { ...beginPairing(null, 0), unconfirmedUntil: 0, startingUntil: 0 };
  const newer = beginPairing(prior, 1);

  const api = fixture(
    [
      () => {
        api.replace(newer);

        return Response.json({ state: "unlinked" });
      },
    ],
    prior,
  );

  return Effect.gen(function* () {
    const client = yield* DisplayPairingClient;
    const stale = yield* client.request(id, { action: "status" });
    expect(stale.issue).toBe("changed");
    expect(api.proof()).toBe(newer);
    const overlapping = yield* client.request(id, { action: "start" });
    expect(overlapping.issue).toBe("changed");
    expect(api.requests).toEqual(["/api/display-pairing/status"]);
    expect(api.proof()).toBe(newer);
  }).pipe(Effect.provide(api.layer));
});

it.effect("never requests or restores a code on reload and explains a limited rotation", () => {
  const api = fixture(
    [
      Response.json(pending),
      Response.json(new PairingLimited(), { status: 429 }),
      Response.json(pending),
    ],
    { ...beginPairing(null, 0), unconfirmedUntil: 0, startingUntil: 0 },
  );

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(Settings, { id, demo: false });
    yield* play.expect(Locator.text("Waiting for approval")).toExist();
    yield* play.expect(Locator.text("Public demo")).toBeAbsent();
    expect(api.requests).toEqual(["/api/display-pairing/status"]);
    yield* play.click(rotate);
    yield* play.expect(Locator.text("Too many pairing attempts")).toExist();
    expect(new Set(api.tokens).size).toBe(1);
  }).pipe(Effect.provide(api.layer));
});

it.effect("keeps the active code visible through a limited rotation and the next poll", () => {
  const api = fixture([
    challenge(),
    Response.json(new PairingLimited(), { status: 429 }),
    Response.json(pending),
    Response.json(pending),
  ]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(Settings, { id, demo: false });
    yield* play.click(start);
    yield* play.expect(code).toExist();
    yield* play.click(rotate);
    yield* play.expect(Locator.text("Too many pairing attempts")).toExist();
    yield* TestClock.adjust("4 seconds");
    yield* play.expect(code).toExist();
    yield* play.expect(Locator.text("Too many pairing attempts")).toExist();
  }).pipe(Effect.provide(api.layer));
});

it.effect("keeps an expired code expired if rotation and status both fail", () => {
  const api = fixture([
    Response.json({ code: "ABCD2345", expiresAt: 3000, remainingMs: 3000 }),
    lost(),
    lost(),
  ]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(Settings, { id, demo: false });
    yield* play.click(start);
    yield* TestClock.adjust("3 seconds");
    yield* play.expect(Locator.text("Pairing code expired")).toExist();
    yield* play.click(rotate);
    yield* play.expect(Locator.text("Couldn’t confirm pairing")).toExist();
    yield* play.expect(Locator.text("Pairing code expired")).toExist();
    yield* play.expect(Locator.text("Waiting for approval")).toBeAbsent();
    yield* play.expect(code).toBeAbsent();
  }).pipe(Effect.provide(api.layer));
});

it.effect("hides a possibly replaced code until a rotation is confirmed", () => {
  const api = fixture([challenge(), lost(), lost()]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(Settings, { id, demo: false });
    yield* play.click(start);
    yield* play.expect(code).toExist();
    yield* play.click(rotate);
    yield* play.expect(Locator.text("Couldn’t confirm pairing")).toExist();
    yield* play.expect(code).toBeAbsent();
  }).pipe(Effect.provide(api.layer));
});

it.effect("reuses proof when a start can still commit after an unlinked read", () => {
  const api = fixture([
    lost(),
    Response.json({ state: "unlinked" }),
    Response.json({ state: "unlinked" }),
    challenge(),
  ]);

  return Effect.gen(function* () {
    const client = yield* DisplayPairingClient;
    yield* client.request(id, { action: "start" });
    yield* TestClock.adjust("20 seconds");
    yield* client.request(id, { action: "status" });
    const reply = yield* client.request(id, { action: "start" });
    expect(reply.status?.state).toBe("pending");
    expect(api.tokens).toHaveLength(4);
    expect(new Set(api.tokens).size).toBe(1);
  }).pipe(Effect.provide(api.layer));
});

it.effect("a failed manual status check leaves a valid code available", () => {
  const api = fixture([challenge(), lost(), lost()]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(Settings, { id, demo: false });
    yield* play.click(start);
    yield* TestClock.adjust("4 seconds");
    yield* play.expect(code).toExist();
    yield* play.click(button("Check pairing status"));
    yield* play.expect(Locator.text("Couldn’t confirm pairing")).toExist();
    yield* play.expect(code).toExist();
  }).pipe(Effect.provide(api.layer));
});

it.effect("keeps the proof when an uncertain rotation sees the previous pending row expire", () => {
  const api = fixture([
    challenge(),
    lost(),
    Response.json(pending),
    Response.json({ state: "unlinked" }),
    challenge(),
  ]);

  return Effect.gen(function* () {
    const client = yield* DisplayPairingClient;
    yield* client.request(id, { action: "start" });
    yield* client.request(id, { action: "start" });
    yield* client.request(id, { action: "status" });
    yield* client.request(id, { action: "start" });
    expect(api.tokens).toHaveLength(5);
    expect(new Set(api.tokens).size).toBe(1);
  }).pipe(Effect.provide(api.layer));
});

it.effect("refuses a start within the lease and stops a superseded fallback after it", () =>
  Effect.gen(function* () {
    const release = yield* Deferred.make<void>();
    const sent = yield* Deferred.make<void>();
    const old = { ...beginPairing(null, 0), startingUntil: 0 };

    const api = fixture(
      [
        Effect.sleep("5.5 seconds").pipe(
          Effect.as(Response.json(new Conflict({ id }), { status: 409 })),
        ),
        Effect.sleep("5.5 seconds").pipe(Effect.as(Response.json({ state: "unlinked" }))),
        Deferred.succeed(sent, undefined).pipe(
          Effect.andThen(Deferred.await(release)),
          Effect.as(challenge()),
        ),
        challenge(),
      ],
      old,
      (write) => (write === 1 ? Effect.sleep("4.5 seconds") : Effect.void),
    );

    yield* Effect.gen(function* () {
      const client = yield* DisplayPairingClient;
      const first = yield* client.request(id, { action: "start" }).pipe(Effect.forkChild);
      yield* TestClock.adjust("14.75 seconds");
      const initial = api.proof();

      const refused = yield* client
        .request(id, { action: "start" })
        .pipe(Effect.forkChild({ startImmediately: true }));

      yield* TestClock.adjust(0);
      expect(api.requests).toHaveLength(2);
      expect(api.proof()).toBe(initial);
      expect((yield* Fiber.join(refused)).issue).toBe("changed");

      yield* TestClock.adjust("500 millis");
      const second = yield* client.request(id, { action: "start" }).pipe(Effect.forkChild);
      yield* Deferred.await(sent);
      const newer = api.proof();
      expect(newer?.generation).not.toBe(initial?.generation);

      yield* TestClock.adjust("750 millis");
      expect(yield* Fiber.join(first)).toEqual({
        status: null,
        challenge: null,
        issue: "changed",
        generation: null,
      });
      expect(api.proof()).toBe(newer);
      expect(api.requests).toEqual([
        "/api/display-pairing/start",
        "/api/display-pairing/status",
        "/api/display-pairing/start",
      ]);

      yield* Deferred.succeed(release, undefined);
      const winner = yield* Fiber.join(second);
      expect(winner.challenge).not.toBeNull();
      expect(winner.generation).toBe(newer?.generation);
    }).pipe(Effect.provide(api.layer));
  }),
);

it.effect("releases the start lease after the fallback status read fails", () => {
  const old = { ...beginPairing(null, 0), startingUntil: 0 };

  const api = fixture(
    [Response.json(new Conflict({ id }), { status: 409 }), lost(), challenge()],
    old,
  );

  return Effect.gen(function* () {
    const client = yield* DisplayPairingClient;
    expect((yield* client.request(id, { action: "start" })).issue).toBe("unavailable");
    expect(api.proof()?.startingUntil).toBe(0);
    expect(api.proof()?.unconfirmedUntil).toBe(old.unconfirmedUntil);
    expect(api.proof()?.token).toBe(old.token);

    const retry = yield* client.request(id, { action: "start" });
    expect(retry.challenge).not.toBeNull();
    expect(api.requests).toHaveLength(3);
  }).pipe(Effect.provide(api.layer));
});

it.effect("releases only the owned lease when a fallback start is interrupted", () =>
  Effect.gen(function* () {
    for (const superseded of [false, true]) {
      const sent = yield* Deferred.make<void>();
      const old = { ...beginPairing(null, 0), startingUntil: 0 };

      const api = fixture(
        [
          Response.json(new Conflict({ id }), { status: 409 }),
          Response.json({ state: "unlinked" }),
          Deferred.succeed(sent, undefined).pipe(Effect.andThen(Effect.never)),
        ],
        old,
      );

      yield* Effect.gen(function* () {
        const client = yield* DisplayPairingClient;
        const request = yield* client.request(id, { action: "start" }).pipe(Effect.forkChild);
        yield* Deferred.await(sent);
        const owned = api.proof();
        expect(owned?.token).not.toBe(old.token);

        const newer = beginPairing(owned, 1);

        if (superseded) api.replace(newer);

        yield* Fiber.interrupt(request);

        if (superseded) expect(api.proof()).toBe(newer);
        else expect(api.proof()).toEqual({ ...owned, startingUntil: 0 });
      }).pipe(Effect.provide(api.layer));
    }
  }),
);

it.effect(
  "resynchronizes the expiry timer from a slow successful poll before later polls fail",
  () => {
    const api = fixture([
      challenge(),
      Effect.sleep("1 second").pipe(Effect.as(Response.json({ ...pending, remainingMs: 7_000 }))),
      lost(),
      lost(),
    ]);

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Settings, { id, demo: false });
      yield* play.click(start);
      yield* play.expect(code).toExist();
      yield* TestClock.adjust("4 seconds");
      expect(api.requests.filter((path) => path.endsWith("/status"))).toHaveLength(1);
      yield* TestClock.adjust("1 second");
      yield* play.expect(Locator.text("Code expires in under a minute.")).toExist();

      yield* TestClock.adjust("5.999 seconds");
      expect(api.requests.filter((path) => path.endsWith("/status"))).toHaveLength(2);
      yield* play.expect(code).toExist();

      yield* TestClock.adjust("1 millis");
      yield* play.expect(code).toBeAbsent();
      yield* play.expect(Locator.text("Pairing code expired")).toExist();
    }).pipe(Effect.provide(api.layer));
  },
);

it.effect("does not present a successful start reply delivered after its usable lifetime", () => {
  const api = fixture([
    Effect.sleep("5 seconds").pipe(
      Effect.as(Response.json({ code: "ABCD2345", expiresAt: 4_000, remainingMs: 4_000 })),
    ),
  ]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(Settings, { id, demo: false });
    yield* play.click(start);
    yield* TestClock.adjust("5 seconds");
    yield* play.expect(code).toBeAbsent();
    yield* play.expect(Locator.text("Pairing may still be finishing")).toExist();
    expect(api.proof()).not.toBeNull();
  }).pipe(Effect.provide(api.layer));
});

it.effect("rejects late success, fallback and unlink without changing the newer proof", () =>
  Effect.gen(function* () {
    const old = { ...beginPairing(null, 0), startingUntil: 0 };
    const newer = beginPairing(null, 1);
    const unlinked = () => Response.json({ state: "unlinked" });
    const conflict = () => Response.json(new Conflict({ id }), { status: 409 });

    for (const scenario of [
      { action: { action: "start" } as const, before: [], reply: challenge, requests: 1 },
      { action: { action: "start" } as const, before: [conflict], reply: unlinked, requests: 2 },
      {
        action: { action: "start" } as const,
        before: [conflict, unlinked],
        reply: challenge,
        requests: 3,
      },
      {
        action: { action: "unlink", linkId } as const,
        before: [],
        reply: () => new Response(null, { status: 204 }),
        requests: 1,
      },
      {
        action: { action: "unlink", linkId } as const,
        before: [conflict],
        reply: () => Response.json(linked),
        requests: 2,
      },
      {
        action: { action: "status" } as const,
        before: [],
        reply: () => Response.json(pending),
        requests: 1,
      },
      {
        action: { action: "status" } as const,
        before: [],
        reply: () => Response.json(linked),
        requests: 1,
      },
    ]) {
      const api = fixture(
        [
          ...scenario.before,
          () => {
            api.replace(newer);

            return scenario.reply();
          },
        ],
        old,
      );

      const result = yield* Effect.gen(function* () {
        const client = yield* DisplayPairingClient;

        return yield* client.request(id, scenario.action);
      }).pipe(Effect.provide(api.layer));

      expect(result).toEqual({ status: null, challenge: null, issue: "changed", generation: null });
      expect(api.requests).toHaveLength(scenario.requests);
      expect(api.proof()).toBe(newer);
    }
  }),
);

it.effect(
  "conforms a real client start response superseded by a newer tab and identifies the altered line",
  () =>
    Effect.gen(function* () {
      const api = fixture([
        challenge(),
        () => {
          api.replace(beginPairing(api.proof(), 0));

          return Response.json({ state: "unlinked" });
        },
      ]);

      const trace: Observation[] = [{ state: { serial: 0, observed: "none" } }];

      yield* Effect.gen(function* () {
        const client = yield* DisplayPairingClient;
        const first = yield* client.request(id, { action: "start" });
        expect(api.requests).toEqual(["/api/display-pairing/start"]);
        trace.push({ action: "Begin", params: [1], state: { observed: "sent" } });
        trace.push({
          action: "CommitStart",
          params: [1],
          state: { code: first.challenge === null ? 0 : 1 },
        });
        trace.push({
          action: "Finish",
          params: [1, "code"],
          state: { shown: [first.challenge === null ? 0 : 1, 0] },
        });
        const old = api.proof();
        const stale = yield* client.request(id, { action: "status" });
        expect(api.requests[1]).toBe("/api/display-pairing/status");
        expect(api.proof()?.generation).not.toBe(old?.generation);
        trace.push({ action: "Observe", params: [1, "status"] });
        trace.push({ action: "ReplaceProof", state: { serial: 2 } });
        trace.push({
          action: "Finish",
          params: [1, "unlinked"],
          state: { observed: stale.issue ?? "unlinked" },
        });
      }).pipe(Effect.provide(api.layer));

      yield* Effect.promise(() => init());

      const folder = resolve(
        import.meta.dirname,
        "../../../../.agents/skills/verify-display-pairing",
      );

      const spec = {
        root: "PairingBrowser",
        modules: { PairingBrowser: readFileSync(resolve(folder, "PairingBrowser.tla"), "utf8") },
        config: readFileSync(resolve(folder, "Browser.cfg"), "utf8"),
      };

      const real = conform({ ...spec, trace });
      expect(real.status, JSON.stringify(real)).toBe("conforms");
      expect(real.matched).toBe(trace.length);
      trace[6] = { ...trace[6], state: { observed: "unlinked" } };
      const corrupted = conform({ ...spec, trace });
      expect(corrupted.status).toBe("mismatch");
      expect(corrupted.line).toBe(7);
    }),
  120_000,
);

it.effect("hides another tab's replaced code even when its expiry timestamp is identical", () => {
  const api = fixture([challenge(), Response.json(pending)]);

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(Settings, { id, demo: false });
    yield* play.click(start);
    yield* play.expect(code).toExist();

    const previous = api.proof();
    api.replace({ ...beginPairing(previous, 0), startingUntil: 0 });
    yield* TestClock.adjust("4 seconds");
    yield* play.expect(code).toBeAbsent();
    yield* play.expect(Locator.text("Waiting for approval")).toExist();
  }).pipe(Effect.provide(api.layer));
});

it.effect("checks code lifetime after writing the proof back to storage", () => {
  const api = fixture(
    [Response.json({ code: "ABCD2345", expiresAt: 3_000, remainingMs: 3_000 })],
    null,
    (write) => (write === 2 ? Effect.sleep("4 seconds") : Effect.void),
  );

  return Effect.gen(function* () {
    const client = yield* DisplayPairingClient;
    const result = yield* client.request(id, { action: "start" }).pipe(Effect.forkChild);
    yield* TestClock.adjust("4 seconds");
    const settled = yield* Fiber.join(result);
    expect(settled.issue).toBe("changed");
    expect(settled.challenge).toBeNull();
  }).pipe(Effect.provide(api.layer));
});
