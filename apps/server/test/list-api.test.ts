import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Conflict, NotFound } from "@fridgedoor/domain/calendar";
import { ConfigProvider, Effect, Layer, Result, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apiLayer } from "../src/api.ts";
import { layerUrl } from "../src/node/database.ts";
import { IcsFeedPolicyLive } from "../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../src/sync-scheduler.ts";
import { isolatedPostgresUrl } from "./isolated-postgres.ts";

const isolatedDatabase = Effect.fn(function* (pg: string | undefined) {
  if (pg !== undefined) return yield* isolatedPostgresUrl(pg);

  const directory = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "fridgedoor-lists-test-"))),
    (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
  );

  return join(directory, "lists.sqlite");
});

const idleScheduler = SyncScheduler.layer({
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const server = (url: string) =>
  HttpRouter.serve(apiLayer(idleScheduler), {
    disableListenLog: true,
    disableLogger: true,
  }).pipe(
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive, layerUrl(url)]),
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

const api = HttpApiClient.make(FridgedoorApi);

const groceries = { id: "groceries-1", name: "Groceries" };

const params = { listId: groceries.id };

const tortillas = { id: "tortillas", text: "2 packs of tortillas" };

const limes = { id: "limes", text: "3 limes" };

const pgUrl = process.env["TEST_DATABASE_URL"];

const databases = [
  ["sqlite", undefined],
  ...(pgUrl === undefined ? [] : [["pg", pgUrl] as const]),
] as const;

describe.each(databases)("%s lists HTTP API", (_, pg) => {
  it.effect("persists multiple lists, checked items and batch receipts across restarts", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      const transfer = { requestId: "purchase-1", items: [tortillas, limes] };

      const saved = yield* Effect.gen(function* () {
        const { lists } = yield* api;
        const list = yield* lists.create({ payload: groceries });
        const supplies = yield* lists.create({ payload: { id: "supplies-1", name: "Supplies" } });

        const reused = yield* lists.addItem({
          params: { listId: supplies.id },
          payload: { id: tortillas.id, text: "Pencils" },
        });

        const result = yield* lists.addItems({ params, payload: transfer });
        const read = yield* lists.get({ params });
        const version = read.items[0]?.version ?? "missing";

        const checked = yield* lists.updateItem({
          params: { ...params, itemId: tortillas.id },
          payload: { text: tortillas.text, checked: true, version },
        });

        return { list, supplies, reused, result, checked };
      }).pipe(Effect.provide(server(url)));

      yield* Effect.gen(function* () {
        const { lists } = yield* api;
        assert.deepEqual(yield* lists.list(), [saved.list, saved.supplies]);
        assert.deepEqual(yield* lists.addItems({ params, payload: transfer }), saved.result);
        assert.deepEqual(saved.result, { added: [tortillas.id, limes.id], skipped: [] });

        const read = yield* lists.get({ params });
        assert.deepEqual(
          read.items.map(({ id }) => id),
          [limes.id, tortillas.id],
        );
        assert.deepEqual(read.items[1], saved.checked);
        assert.deepEqual((yield* lists.get({ params: { listId: saved.supplies.id } })).items, [
          saved.reused,
        ]);
      }).pipe(Effect.provide(server(url)));
    }),
  );

  it.effect("allows independent adds and protects concurrent changes with item versions", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);

      yield* Effect.gen(function* () {
        const { lists } = yield* api;
        const list = yield* lists.create({ payload: groceries });

        const [first, second, retry] = yield* Effect.all(
          [
            lists.addItem({ params, payload: tortillas }),
            lists.addItem({ params, payload: limes }),
            lists.addItem({ params, payload: tortillas }),
          ],
          { concurrency: "unbounded" },
        );

        assert.deepEqual(first, retry);
        const initial = yield* lists.get({ params });
        assert.sameDeepMembers(
          [...initial.items],
          [
            { ...tortillas, checked: false, version: first.version },
            { ...limes, checked: false, version: second.version },
          ],
        );

        const itemParams = { ...params, itemId: first.id };
        const secondParams = { ...params, itemId: second.id };
        const otherEdit = { text: "4 limes", checked: false, version: second.version };
        const check = { text: first.text, checked: true, version: first.version };

        const [checked, edited] = yield* Effect.all(
          [
            lists.updateItem({ params: itemParams, payload: check }),
            lists.updateItem({ params: secondParams, payload: otherEdit }),
          ],
          { concurrency: "unbounded" },
        );

        assert.equal(checked.checked, true);
        assert.equal(edited.text, otherEdit.text);
        assert.notEqual(checked.version, first.version);
        assert.deepEqual(yield* lists.addItem({ params, payload: tortillas }), checked);
        assert.deepEqual(yield* lists.addItem({ params, payload: limes }), edited);
        const afterCheck = yield* lists.get({ params });
        assert.deepEqual(afterCheck.items, [edited, checked]);

        const undo = { text: checked.text, checked: false, version: checked.version };

        const attempts = yield* Effect.all(
          [
            Effect.result(lists.updateItem({ params: itemParams, payload: undo })),
            Effect.result(lists.updateItem({ params: itemParams, payload: undo })),
          ],
          { concurrency: "unbounded" },
        );

        assert.sameMembers(
          attempts.map(({ _tag }) => _tag),
          ["Success", "Failure"],
        );

        for (const attempt of attempts) {
          if (Result.isFailure(attempt))
            assert.deepEqual(attempt.failure, new Conflict({ id: first.id }));
        }

        const detail = yield* lists.get({ params });
        assert.equal(detail.version, list.version);
        assert.deepEqual(
          detail.items.map(({ id, checked }) => ({ id, checked })),
          initial.items.map(({ id, checked }) => ({ id, checked })),
        );
        assert.notEqual(detail.items.find(({ id }) => id === first.id)?.version, checked.version);
        assert.deepEqual(
          yield* Effect.flip(
            lists.removeItem({ params: itemParams, query: { version: checked.version } }),
          ),
          new Conflict({ id: first.id }),
        );
        yield* lists.removeItem({ params: secondParams, query: { version: edited.version } });
        assert.deepEqual(
          yield* Effect.flip(lists.addItem({ params, payload: limes })),
          new Conflict({ id: limes.id }),
        );
        assert.deepEqual(
          yield* Effect.flip(lists.updateItem({ params: secondParams, payload: otherEdit })),
          new NotFound({ id: limes.id }),
        );
      }).pipe(Effect.provide(server(url)));
    }),
  );

  it.effect(
    "replays batches, rolls back conflicts and skips only exact unchecked text on request",
    () =>
      Effect.gen(function* () {
        const url = yield* isolatedDatabase(pg);

        yield* Effect.gen(function* () {
          const { lists } = yield* api;
          yield* lists.create({ payload: groceries });
          yield* lists.addItem({ params, payload: limes });
          const bought = yield* lists.addItem({ params, payload: tortillas });
          yield* lists.updateItem({
            params: { ...params, itemId: bought.id },
            payload: { ...bought, checked: true },
          });

          const entries = [
            { id: "duplicate-active", text: limes.text },
            { id: "different-quantity", text: "4 limes" },
            { id: "same-quantity", text: "4 limes" },
            { id: "previously-checked", text: tortillas.text },
            { id: "uppercase", text: "3 Limes" },
            { id: "extra-space", text: " 3 limes" },
          ];

          const payload = { requestId: "send-1", skipActiveDuplicates: true, items: entries };
          const transfer = lists.addItems({ params, payload });

          const [first, replay] = yield* Effect.all([transfer, transfer], {
            concurrency: "unbounded",
          });

          assert.deepEqual(first, {
            added: ["different-quantity", "previously-checked", "uppercase", "extra-space"],
            skipped: ["duplicate-active", "same-quantity"],
          });
          assert.deepEqual(replay, first);

          const [left, right] = yield* Effect.all(
            [
              lists.addItems({
                params,
                payload: {
                  ...payload,
                  requestId: "left",
                  items: [{ id: "left", text: "1 avocado" }],
                },
              }),
              lists.addItems({
                params,
                payload: {
                  ...payload,
                  requestId: "right",
                  items: [{ id: "right", text: "1 avocado" }],
                },
              }),
            ],
            { concurrency: "unbounded" },
          );

          assert.sameMembers(
            [...left.added, ...right.added, ...left.skipped, ...right.skipped],
            ["left", "right"],
          );
          assert.lengthOf([...left.added, ...right.added], 1);

          const before = yield* lists.get({ params });
          const empty = { id: "would-have-added", text: "Salsa" };
          const wrong = { requestId: "send-2", items: [empty, limes] };
          assert.deepEqual(
            yield* Effect.flip(lists.addItems({ params, payload: wrong })),
            new Conflict({ id: limes.id }),
          );
          assert.deepEqual(
            yield* Effect.flip(
              lists.addItems({ params, payload: { ...payload, skipActiveDuplicates: false } }),
            ),
            new Conflict({ id: payload.requestId }),
          );
          assert.deepEqual(yield* lists.get({ params }), before);

          const paste = {
            requestId: wrong.requestId,
            items: [empty, { id: "paste-copy", text: empty.text }],
          };

          const pasted = yield* lists.addItems({ params, payload: paste });
          assert.deepEqual(pasted, { added: [empty.id, "paste-copy"], skipped: [] });
          assert.deepEqual(
            yield* lists.addItems({ params, payload: { ...paste, skipActiveDuplicates: false } }),
            pasted,
          );

          const detail = yield* lists.get({ params });
          const inserted = detail.items.find(({ id }) => id === empty.id);
          assert.isDefined(inserted);
          yield* lists.removeItem({
            params: { ...params, itemId: inserted.id },
            query: { version: inserted.version },
          });
          assert.deepEqual(yield* lists.addItems({ params, payload: paste }), pasted);
          assert.isFalse((yield* lists.get({ params })).items.some(({ id }) => id === inserted.id));
        }).pipe(Effect.provide(server(url)));
      }),
  );

  it.effect("protects a list from deletion after another client adds or checks an item", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);

      yield* Effect.gen(function* () {
        const { lists } = yield* api;
        const list = yield* lists.create({ payload: groceries });
        const remove = lists.remove({ params, query: { version: list.version } });
        const item = yield* lists.addItem({ params, payload: limes });

        assert.deepEqual(yield* Effect.flip(remove), new Conflict({ id: list.id }));

        const itemParams = { ...params, itemId: item.id };

        const checked = yield* lists.updateItem({
          params: itemParams,
          payload: { text: item.text, checked: true, version: item.version },
        });

        assert.deepEqual(yield* Effect.flip(remove), new Conflict({ id: list.id }));
        assert.deepEqual(yield* lists.get({ params }), { ...list, items: [checked] });

        yield* lists.removeItem({ params: itemParams, query: { version: checked.version } });
        yield* remove;
        assert.deepEqual(yield* lists.list(), []);
      }).pipe(Effect.provide(server(url)));
    }),
  );

  it.effect("validates HTTP inputs and prevents stale list metadata writes or ID reuse", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);

      yield* Effect.gen(function* () {
        const { lists } = yield* api;
        const http = yield* HttpClient.HttpClient;

        const post = (path: string, body: string) =>
          http.execute(
            HttpClientRequest.post(path).pipe(HttpClientRequest.bodyText(body, "application/json")),
          );

        const listPath = `/api/lists/${groceries.id}`;
        const itemsPath = `${listPath}/items`;
        assert.equal((yield* post("/api/lists", JSON.stringify(groceries))).status, 201);

        for (const text of [" ", "a\nb", "a\u0000b", "a\ud800", "a".repeat(501)]) {
          assert.equal((yield* post(itemsPath, JSON.stringify({ id: "bad", text }))).status, 400);
        }

        assert.equal(
          (yield* post("/api/lists", JSON.stringify({ id: "bad/path", name: "List" }))).status,
          400,
        );
        assert.equal(
          (yield* post("/api/lists", JSON.stringify({ id: "bad", name: "\t" }))).status,
          400,
        );

        for (const items of [
          [],
          [limes, { ...limes, text: "Other" }],
          Array.from({ length: 101 }, (_, index) => ({ ...limes, id: `${index}` })),
        ]) {
          assert.equal(
            (yield* post(`${itemsPath}/batch`, JSON.stringify({ requestId: "bad", items }))).status,
            400,
          );
        }

        const list = yield* lists.create({ payload: groceries });
        assert.deepEqual(yield* lists.get({ params }), { ...list, items: [] });

        const renamed = yield* lists.update({
          params,
          payload: { name: "Market", version: list.version },
        });

        assert.deepEqual(yield* lists.create({ payload: groceries }), renamed);
        assert.deepEqual(
          yield* Effect.flip(lists.create({ payload: { ...groceries, name: renamed.name } })),
          new Conflict({ id: list.id }),
        );
        assert.deepEqual(
          yield* Effect.flip(lists.remove({ params, query: { version: list.version } })),
          new Conflict({ id: list.id }),
        );
        yield* lists.remove({ params, query: { version: renamed.version } });
        assert.deepEqual(yield* lists.list(), []);
        assert.deepEqual(yield* Effect.flip(lists.get({ params })), new NotFound({ id: list.id }));
        assert.deepEqual(
          yield* Effect.flip(lists.addItem({ params, payload: limes })),
          new NotFound({ id: list.id }),
        );
        assert.deepEqual(
          yield* Effect.flip(lists.create({ payload: groceries })),
          new Conflict({ id: list.id }),
        );
      }).pipe(Effect.provide(server(url)));
    }),
  );

  it.effect("publishes committed batches on the shared HTTP change stream", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);

      yield* Effect.gen(function* () {
        const { lists, events } = yield* api;
        yield* lists.create({ payload: groceries });
        const changes = yield* events.changes();
        const payload = { requestId: "paste", items: [tortillas, limes] };

        const received = yield* changes.pipe(
          Stream.tap((change) =>
            change === "ready"
              ? lists.addItems({ params, payload })
              : lists.get({ params }).pipe(
                  Effect.map((list) =>
                    assert.deepEqual(
                      list.items.map(({ id }) => id),
                      [tortillas.id, limes.id],
                    ),
                  ),
                ),
          ),
          Stream.take(2),
          Stream.runCollect,
        );

        assert.deepEqual(received, ["ready", "changed"]);
      }).pipe(Effect.provide(server(url)));
    }),
  );
});

describe.each(databases)("%s list templates HTTP API", (_, pg) => {
  it.effect(
    "snapshots current lines in creation order and survives source edits and deletion",
    () =>
      Effect.gen(function* () {
        const url = yield* isolatedDatabase(pg);
        const templateParams = { templateId: "weekly-shopping" };

        const payload = {
          id: templateParams.templateId,
          sourceListId: groceries.id,
          name: "Weekly",
        };

        const template = yield* Effect.gen(function* () {
          const { lists, listTemplates } = yield* api;
          const source = yield* lists.create({ payload: groceries });
          const first = yield* lists.addItem({ params, payload: tortillas });
          const lime = yield* lists.addItem({ params, payload: limes });
          yield* lists.addItem({ params, payload: { ...limes, id: "more-limes" } });
          const removed = yield* lists.addItem({ params, payload: { id: "removed", text: "Oil" } });
          yield* lists.removeItem({
            params: { ...params, itemId: removed.id },
            query: { version: removed.version },
          });

          const checkedText = "1 pack of tortillas";
          yield* lists.updateItem({
            params: { ...params, itemId: first.id },
            payload: { text: checkedText, checked: true, version: first.version },
          });
          assert.equal((yield* lists.get({ params })).items[0]?.id, limes.id);

          const saved = yield* listTemplates.create({ payload });
          const { items, ...summary } = saved;
          assert.deepEqual(items, [checkedText, limes.text, limes.text]);
          assert.deepEqual(yield* listTemplates.list(), [summary]);

          yield* lists.addItem({ params, payload: { id: "rice", text: "Rice" } });
          yield* lists.updateItem({
            params: { ...params, itemId: lime.id },
            payload: { ...lime, text: "4 limes" },
          });
          assert.deepEqual(yield* listTemplates.get({ params: templateParams }), saved);

          for (const item of (yield* lists.get({ params })).items) {
            yield* lists.removeItem({
              params: { ...params, itemId: item.id },
              query: { version: item.version },
            });
          }

          yield* lists.remove({ params, query: { version: source.version } });

          return saved;
        }).pipe(Effect.provide(server(url)));

        yield* Effect.gen(function* () {
          const { lists, listTemplates } = yield* api;
          assert.deepEqual(yield* listTemplates.get({ params: templateParams }), template);
          assert.deepEqual(yield* listTemplates.create({ payload }), template);
          assert.deepEqual(
            yield* Effect.flip(
              listTemplates.create({ payload: { ...payload, name: "Different" } }),
            ),
            new Conflict({ id: payload.id }),
          );
          assert.deepEqual(
            yield* Effect.flip(
              listTemplates.create({ payload: { ...payload, sourceListId: "different-source" } }),
            ),
            new Conflict({ id: payload.id }),
          );

          const first = yield* listTemplates.instantiate({
            params: templateParams,
            payload: { id: "week-one", name: "This week" },
          });

          const second = yield* listTemplates.instantiate({
            params: templateParams,
            payload: { id: "week-two", name: "Next week" },
          });

          const readCopy = (listId: string) => lists.get({ params: { listId } });
          const firstCopy = yield* readCopy(first.id);
          const secondCopy = yield* readCopy(second.id);

          assert.deepEqual(
            firstCopy.items.map(({ text, checked }) => ({ text, checked })),
            template.items.map((text) => ({ text, checked: false })),
          );
          assert.deepEqual(
            secondCopy.items.map(({ text, checked }) => ({ text, checked })),
            template.items.map((text) => ({ text, checked: false })),
          );
          assert.notEqual(firstCopy.items[0]?.id, secondCopy.items[0]?.id);
          assert.deepEqual(yield* lists.list(), [first, second]);
        }).pipe(Effect.provide(server(url)));
      }),
  );

  it.effect("replays a lost response without resetting edits and reserves deleted IDs", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);
      const templateParams = { templateId: "packing" };

      const templatePayload = {
        id: templateParams.templateId,
        name: "Packing",
        sourceListId: groceries.id,
      };

      const payload = { id: "weekend-trip", name: "Weekend trip" };
      const copyParams = { listId: payload.id };

      const saved = yield* Effect.gen(function* () {
        const { lists, listTemplates } = yield* api;
        const http = yield* HttpClient.HttpClient;
        yield* lists.create({ payload: groceries });
        yield* lists.addItem({ params, payload: limes });
        const template = yield* listTemplates.create({ payload: templatePayload });

        const request = HttpClientRequest.post("/api/list-templates/packing/instantiate").pipe(
          HttpClientRequest.bodyText(JSON.stringify(payload), "application/json"),
        );

        const response = yield* http.execute(request);
        yield* response.text.pipe(Effect.asVoid);
        assert.equal(response.status, 201);

        const copy = yield* lists.get({ params: copyParams });
        const [item] = copy.items;
        assert.isDefined(item);

        const checked = yield* lists.updateItem({
          params: { ...copyParams, itemId: item.id },
          payload: { ...item, checked: true },
        });

        const renamed = yield* lists.update({
          params: copyParams,
          payload: { version: copy.version, name: "Cabin weekend" },
        });

        assert.deepEqual(
          yield* Effect.flip(
            listTemplates.remove({ params: templateParams, query: { version: "stale" } }),
          ),
          new Conflict({ id: template.id }),
        );
        yield* listTemplates.remove({
          params: templateParams,
          query: { version: template.version },
        });

        return { renamed, checked };
      }).pipe(Effect.provide(server(url)));

      yield* Effect.gen(function* () {
        const { lists, listTemplates } = yield* api;
        const replay = listTemplates.instantiate({ params: templateParams, payload });
        assert.deepEqual(yield* replay, saved.renamed);
        assert.deepEqual(yield* lists.get({ params: copyParams }), {
          ...saved.renamed,
          items: [saved.checked],
        });

        for (const request of [
          listTemplates.instantiate({
            params: templateParams,
            payload: { ...payload, name: "Different name" },
          }),
          listTemplates.instantiate({ params: { templateId: "other-template" }, payload }),
          lists.create({ payload }),
        ]) {
          assert.deepEqual(yield* Effect.flip(request), new Conflict({ id: payload.id }));
        }

        const future = { ...payload, id: "new-copy" };
        assert.deepEqual(yield* listTemplates.list(), []);
        assert.deepEqual(
          yield* Effect.flip(listTemplates.get({ params: templateParams })),
          new NotFound({ id: templatePayload.id }),
        );
        assert.deepEqual(
          yield* Effect.flip(
            listTemplates.instantiate({ params: templateParams, payload: future }),
          ),
          new NotFound({ id: templatePayload.id }),
        );
        yield* lists.create({ payload: future });
        assert.deepEqual(
          yield* Effect.flip(
            listTemplates.instantiate({ params: templateParams, payload: future }),
          ),
          new Conflict({ id: future.id }),
        );
        assert.deepEqual(
          yield* Effect.flip(listTemplates.create({ payload: templatePayload })),
          new Conflict({ id: templatePayload.id }),
        );

        yield* lists.removeItem({
          params: { ...copyParams, itemId: saved.checked.id },
          query: { version: saved.checked.version },
        });
        yield* lists.remove({ params: copyParams, query: { version: saved.renamed.version } });
        assert.deepEqual(yield* Effect.flip(replay), new Conflict({ id: payload.id }));
      }).pipe(Effect.provide(server(url)));
    }),
  );

  it.effect("captures a concurrent batch whole and copies more than 100 lines exactly once", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);

      yield* Effect.gen(function* () {
        const { lists, listTemplates } = yield* api;
        const payload = { id: "large-template", sourceListId: groceries.id, name: "Large list" };
        const create = listTemplates.create({ payload });

        const entries = Array.from({ length: 100 }, (_, i) => ({
          id: `line-${i}`,
          text: `Line ${i}`,
        }));

        assert.deepEqual(yield* Effect.flip(create), new NotFound({ id: groceries.id }));
        yield* lists.create({ payload: groceries });
        const empty = yield* listTemplates.create({ payload: { ...payload, id: "empty" } });
        assert.deepEqual(empty.items, []);

        const emptyCopy = yield* listTemplates.instantiate({
          params: { templateId: empty.id },
          payload: { id: "empty-copy", name: "Empty copy" },
        });

        assert.deepEqual((yield* lists.get({ params: { listId: emptyCopy.id } })).items, []);

        yield* lists.addItems({ params, payload: { requestId: "first", items: entries } });
        yield* lists.addItem({ params, payload: tortillas });
        const initial = [...entries.map(({ text }) => text), tortillas.text];

        const [template, replay] = yield* Effect.all(
          [
            create,
            create,
            lists.addItems({
              params,
              payload: { requestId: "second", items: [limes, { ...limes, id: "also-limes" }] },
            }),
          ],
          { concurrency: "unbounded" },
        );

        assert.deepEqual(replay, template);
        assert.includeDeepMembers(
          [initial, [...initial, limes.text, limes.text]],
          [template.items],
        );

        const copy = listTemplates.instantiate({
          params: { templateId: template.id },
          payload: { id: "large-copy", name: "Big shopping trip" },
        });

        const [first, second] = yield* Effect.all([copy, copy], { concurrency: "unbounded" });
        assert.deepEqual(first, second);
        const stored = yield* lists.get({ params: { listId: first.id } });
        assert.deepEqual(
          stored.items.map(({ text, checked }) => ({ text, checked })),
          template.items.map((text) => ({ text, checked: false })),
        );
      }).pipe(Effect.provide(server(url)));
    }),
  );

  it.effect("publishes snapshots and copies through the household HTTP change stream", () =>
    Effect.gen(function* () {
      const url = yield* isolatedDatabase(pg);

      yield* Effect.gen(function* () {
        const { lists, listTemplates, events } = yield* api;
        const templateParams = { templateId: "shopping-template" };
        const copyParams = { listId: "shopping-copy" };

        const create = listTemplates.create({
          payload: { id: templateParams.templateId, name: "Shopping", sourceListId: groceries.id },
        });

        const copy = listTemplates.instantiate({
          params: templateParams,
          payload: { id: copyParams.listId, name: "Saturday" },
        });

        yield* lists.create({ payload: groceries });
        yield* lists.addItem({ params, payload: limes });

        const changes = yield* events.changes();

        const received = yield* changes.pipe(
          Stream.take(3),
          Stream.zipWithIndex,
          Stream.tap(([change, index]) =>
            Effect.gen(function* () {
              if (change === "ready") {
                yield* create;
              } else if (index === 1) {
                assert.deepEqual((yield* listTemplates.get({ params: templateParams })).items, [
                  limes.text,
                ]);
                yield* create;
                yield* copy;
              } else {
                assert.deepEqual(
                  (yield* lists.get({ params: copyParams })).items.map(({ text }) => text),
                  [limes.text],
                );
              }
            }),
          ),
          Stream.map(([change]) => change),
          Stream.runCollect,
        );

        assert.deepEqual(received, ["ready", "changed", "changed"]);
      }).pipe(Effect.provide(server(url)));
    }),
  );
});
