import { AnnouncementsGroup, type Announcement } from "@fridgedoor/domain/announcements";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Effect, Layer, Order, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpServer } from "effect/http";
import { HttpApi, HttpApiBuilder, HttpApiTest } from "effect/http-api";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import {
  TodayAnnouncementsNoDeps,
  todayAnnouncementsDataLayer,
} from "../../src/announcements/today-announcements.ts";
import { AnnouncementsApi } from "../../src/services/api.ts";
import { HouseholdChanges } from "../../src/services/household-changes.ts";
import "./today-announcements.cases.css";

export const pinnedNote: Announcement = {
  id: "library-books",
  text: "Library books go back Saturday.\nLeave returns in the basket by the door.",
  pinned: true,
  version: "ec3cfa92-972f-4254-b35a-62cc0f02564f",
};

export const regularNote: Announcement = {
  id: "soup",
  text: "Extra tomato soup is in the freezer.",
  pinned: false,
  version: "58062cb6-3c01-4b5b-9c49-d0d5eb6d464b",
};

const fixtureApi = HttpApi.make("AnnouncementsFixture").add(AnnouncementsGroup);

const announcementsHandlers = HttpApiBuilder.group(fixtureApi, "announcements", (handlers) => {
  const notes = new Map([pinnedNote, regularNote].map((note) => [note.id, note]));

  const save = (note: Omit<Announcement, "version">) => {
    const saved = { ...note, version: SecureRandom.uuidV4Unsafe() };

    notes.set(saved.id, saved);

    return saved;
  };

  const getCurrent = Effect.fnUntraced(function* (id: string, version: string) {
    const note = notes.get(id);

    if (note === undefined) return yield* new NotFound({ id });

    if (note.version !== version) return yield* new Conflict({ id });

    return note;
  });

  return handlers
    .handle("list", () =>
      Effect.sync(() =>
        Array.from(notes.values()).sort(
          (a, b) => Number(b.pinned) - Number(a.pinned) || Order.String(a.id, b.id),
        ),
      ),
    )
    .handle("create", ({ payload }) => Effect.sync(() => save({ ...payload, pinned: false })))
    .handle("update", ({ params, payload }) =>
      getCurrent(params.announcementId, payload.version).pipe(
        Effect.map((note) => save({ ...note, text: payload.text })),
      ),
    )
    .handle("setPinned", ({ params, payload }) =>
      getCurrent(params.announcementId, payload.version).pipe(
        Effect.map((note) => save({ ...note, pinned: payload.pinned })),
      ),
    )
    .handle("remove", ({ params, query }) =>
      getCurrent(params.announcementId, query.version).pipe(
        Effect.tap((note) => Effect.sync(() => notes.delete(note.id))),
        Effect.asVoid,
      ),
    );
});

const announcementsApi = Layer.effect(
  AnnouncementsApi,
  HttpApiTest.groups(fixtureApi, ["announcements"]),
).pipe(Layer.provide([announcementsHandlers, HttpServer.layerServices]));

const AnnouncementsExample = Html.component({
  name: "AnnouncementsExample",
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: {},
  view: (h) => h.main.class("announcements-example").children(TodayAnnouncementsNoDeps(h, {})),
});

export const AnnouncementsCases = Case.make(AnnouncementsExample, {
  household: {
    layer: Layer.merge(
      todayAnnouncementsDataLayer.pipe(Layer.provide(announcementsApi)),
      Layer.succeed(HouseholdChanges, Stream.never),
    ),
  },
});
