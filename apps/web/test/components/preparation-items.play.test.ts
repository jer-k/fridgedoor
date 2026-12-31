import { assert, it } from "@effect/vitest";
import { Conflict } from "@fridgedoor/domain/shared";
import {
  PreparationChecklist,
  PreparationCompletion,
  PreparationItem,
} from "@fridgedoor/domain/departure-preparation";
import { Deferred, Effect, Layer, Predicate, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Component } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { conform, init, type Observation } from "everystate";
import { readFileSync } from "node:fs";
import {
  PreparationItemsMessage,
  PreparationItemsNoDeps,
  SetPreparationCompletion,
} from "../../src/components/preparation-items.ts";
import { DeparturePreparationApi } from "../../src/services/api.ts";
import { PreparationItemsCases } from "./preparation-items.cases.ts";

const item = PreparationItem.make({
  title: "Pack swim bag",
  target: {
    taskId: "bag",
    occurrenceKey: "once",
    partOfDay: "afternoon",
    memberId: "robin",
    taskVersion: "task-1",
    memberVersion: "member-1",
  },
  linkId: "original",
  status: "pending",
  slotVersion: null,
});

const checklist = PreparationChecklist.make({
  eventVersion: "event-1",
  travelVersion: "travel-1",
  departure: {
    calendarId: "home",
    uid: "swim/lesson",
    recurrenceKey: "Z:2026-12-20T17:00:00Z",
    title: "Swim lesson",
    startInstant: "2026-12-20T17:00:00Z",
    departureInstant: "2026-12-20T16:45:00Z",
    travelMinutes: 15,
  },
  items: [item],
  progress: { pending: 1, done: 0, skipped: 0 },
});

const props = {
  checklist,
  members: [{ id: "robin", name: "Robin", version: "member-1", colour: "#27634c" }],
  timeZone: "America/Los_Angeles",
  canComplete: true,
  waiting: false,
};

const complete = HtmlLocator.role("checkbox", {
  name: "Pack swim bag, Robin · Afternoon",
  checked: false,
});

const undo = HtmlLocator.role("checkbox", {
  name: "Pack swim bag, Robin · Afternoon",
  checked: true,
});

const retry = HtmlLocator.role("button", { name: "Retry completion change" });

const decodePayload = Schema.decodeUnknownSync(Schema.fromJsonString(PreparationCompletion));

it.layer(TestHost.layer())("PreparationItems", (it) => {
  it.effect(
    "guards the rendered slot and retries the original route and payload after a lost reply",
    () =>
      Effect.gen(function* () {
        const release = yield* Deferred.make<void>();
        const calls: Array<{ path: string; body: string }> = [];

        const conflict = Schema.encodeSync(Schema.toCodecJson(Conflict))(
          new Conflict({ id: "bag" }),
        );

        const http = HttpClient.make((request, url) =>
          Effect.gen(function* () {
            assert.strictEqual(request.method, "PUT");
            assert.isTrue(Predicate.isTagged(request.body, "Uint8Array"));

            if (!Predicate.isTagged(request.body, "Uint8Array"))
              return yield* Effect.die("Expected a JSON request body");

            calls.push({ path: url.pathname, body: new TextDecoder().decode(request.body.body) });

            if (calls.length === 1) {
              yield* Deferred.await(release);

              return HttpClientResponse.fromWeb(request, new Response(null, { status: 503 }));
            }

            return HttpClientResponse.fromWeb(request, Response.json(conflict, { status: 409 }));
          }),
        ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

        const component = PreparationItemsNoDeps.pipe(
          Component.provide(
            SetPreparationCompletion.layer.pipe(
              Layer.provide(DeparturePreparationApi.layer),
              Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
            ),
          ),
        );

        const dialogProps = { ...props, taskBoardHref: "/tasks" };
        const play = yield* HtmlPlay.make(component, dialogProps);
        const close = HtmlLocator.role("button", { name: "Close" });
        yield* play.click(HtmlLocator.role("button", { name: "Prep: 0/1 done" }));

        const selection = {
          params: { calendarId: "home", uid: "swim/lesson", linkId: item.linkId },
          payload: {
            eventVersion: checklist.eventVersion,
            travelVersion: checklist.travelVersion,
            target: item.target,
            observed: { status: item.status, slotVersion: item.slotVersion },
            status: "done",
            timeZone: props.timeZone,
          },
        } as const;

        play.root.setProps({
          ...dialogProps,
          checklist: { ...checklist, travelVersion: "travel-2" },
        });
        play.root.send(PreparationItemsMessage.ClickedCompletion({ selection }));
        yield* play.expect(complete).toExist();
        assert.lengthOf(calls, 0);

        play.root.setProps({ ...dialogProps, checklist: null });
        play.root.send(PreparationItemsMessage.ClickedCompletion({ selection }));
        yield* play.expect(complete).toBeAbsent();
        assert.lengthOf(calls, 0);

        play.root.setProps(dialogProps);
        yield* play.click(complete);
        play.root.send(PreparationItemsMessage.ClickedCompletion({ selection }));
        yield* play.expect(complete).toBeDisabled();
        yield* play.expect(complete).toHaveAttribute("aria-busy", "true");
        yield* play.expect(close).toBeDisabled();
        yield* play.expect(HtmlLocator.role("dialog")).toExist();
        assert.lengthOf(calls, 1);
        const [first] = calls;
        assert.isDefined(first);

        if (first === undefined) return yield* Effect.die("Missing completion request");

        assert.strictEqual(
          first.path,
          "/api/calendars/home/events/swim%2Flesson/preparation/original/completion",
        );
        const { operationId, ...payload } = decodePayload(first.body);
        assert.isNotEmpty(operationId);
        assert.deepStrictEqual(payload, selection.payload);

        play.root.setProps({
          ...dialogProps,
          checklist: {
            ...checklist,
            travelVersion: "travel-2",
            items: [{ ...item, linkId: "replacement" }],
          },
        });
        yield* play.expect(complete).toBeDisabled();
        yield* play.expect(Locator.and(complete, Locator.attr("aria-busy"))).toBeAbsent();
        yield* Deferred.succeed(release, undefined);
        yield* play.expect(retry).toExist();
        yield* play.click(retry);
        yield* play
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Preparation changed. Check the latest status before choosing again.");
        assert.deepStrictEqual(calls, [first, first]);
        yield* play.expect(retry).toBeAbsent();

        const revisions = [checklist.travelVersion, "travel-2"];
        const ids = Array.from(new Set(calls.map(({ body }) => decodePayload(body).operationId)));

        const sent = ({ body }: typeof first) => {
          const request = decodePayload(body);

          return {
            revision: revisions.indexOf(request.travelVersion) + 1,
            id: ids.indexOf(request.operationId) + 1,
          };
        };

        const [initial, repeated] = calls;
        assert.isDefined(initial);
        assert.isDefined(repeated);

        const trace: Observation[] = [
          { state: { revision: 1, phase: "idle" } },
          { action: "Review", state: { draft: 1 } },
          { action: "Send", state: { sent: sent(initial) } },
          { action: "Refresh", params: [2, 2], state: { revision: 2 } },
          { action: "Lose", state: { phase: "uncertain" } },
          { action: "Retry", state: { sent: sent(repeated) } },
        ];

        if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
        yield* Effect.promise(() => init());

        const directory = new URL(
          "../../../../.agents/skills/verify-departure-checklists/",
          import.meta.url,
        );

        const spec = {
          root: "DepartureWeb",
          modules: { DepartureWeb: readFileSync(new URL("DepartureWeb.tla", directory), "utf8") },
          config: readFileSync(new URL("Web.cfg", directory), "utf8"),
        };

        const result = conform({ ...spec, trace });
        assert.strictEqual(result.status, "conforms", JSON.stringify(result));
        assert.strictEqual(result.matched, trace.length);
        const corrupt = { action: "Retry", state: { sent: { ...sent(repeated), id: 2 } } };
        const mismatch = conform({ ...spec, trace: [...trace.slice(0, -1), corrupt] });
        assert.strictEqual(mismatch.status, "mismatch", JSON.stringify(mismatch));
        assert.strictEqual(mismatch.line, 6);
      }),
  );

  it.effect("keeps skipped slots and departures past their leave-by time read-only", () =>
    Effect.gen(function* () {
      const component = PreparationItemsNoDeps.pipe(
        Component.provide(SetPreparationCompletion.toLayer(() => Effect.die("Unexpected write"))),
      );

      const play = yield* HtmlPlay.make(component, {
        ...props,
        canComplete: false,
        checklist: { ...checklist, items: [{ ...item, status: "done" }] },
      });

      yield* play.expect(HtmlLocator.role("listitem")).toHaveText(/Robin · Afternoon · Done/u);
      yield* play.expect(undo).toBeAbsent();

      play.root.setProps({
        ...props,
        checklist: { ...checklist, items: [{ ...item, status: "skipped" }] },
      });
      yield* play.expect(complete).toHaveAttribute("disabled", "");
      yield* play.expect(complete).toHaveAttribute("aria-description", "Skipped");
      yield* play.expect(Locator.text("Skipped", { exact: true })).toExist();
      yield* play.expect(undo).toBeAbsent();
    }),
  );

  it.effect("shows the Calendar rows inline and forwards unlink requests", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(PreparationItemsCases["calendar-inline"]);

      yield* play.expect(HtmlLocator.role("listitem")).toHaveCount(3);
      yield* play
        .expect(
          HtmlLocator.role("checkbox", {
            name: "Pack swim bag, Robin · Afternoon",
            checked: false,
          }),
        )
        .toExist();
      yield* play.click(
        HtmlLocator.role("button", {
          name: "Unlink Charge headphones · Robin · Evening",
        }),
      );
      yield* play
        .expect(Locator.text("Requested unlink for Charge headphones.", { exact: true }))
        .toExist();
    }),
  );

  it.effect("opens the Today dialog and recovers after an unconfirmed completion", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(PreparationItemsCases["lost-reply"]);

      yield* play.click(HtmlLocator.role("button", { name: "Prep: 0/1 done" }));
      yield* play.expect(HtmlLocator.role("dialog", { name: "Departure preparation" })).toExist();
      yield* play.click(complete);
      yield* play
        .expect(HtmlLocator.role("alert"))
        .toHaveText("The chore status change couldn’t be confirmed.");
      yield* play.click(retry);
      yield* play.expect(retry).toBeAbsent();
      yield* play.expect(undo).toHaveAttribute("disabled", false);
    }),
  );
});
