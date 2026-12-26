import { SqlClient } from "effect/sql";
import { grantsTable } from "../../src/photos/migration.ts";
import type { PhotoChange } from "@fridgedoor/domain/photos";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { HttpApiClient } from "effect/http-api";
import { SecureRandom } from "effect/crypto";
import sharp from "sharp";
import { nodePhotoLibrary } from "../../src/node/photo-library.ts";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Result, Redacted } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import {
  allowed,
  databases,
  observations,
  config,
  demo,
  header,
  requests,
  server,
} from "../admin/admin-fixture.ts";

const post = (path: string, body: Record<string, string>) =>
  HttpClientRequest.post("/api/" + path).pipe(HttpClientRequest.bodyJsonUnsafe(body));

describe("Household photos", () => {
  it.effect(
    "denies library and wall requests before reading the payload on a default install",
    () =>
      Effect.gen(function* () {
        for (const settings of [
          {},
          demo,
          config,
          { ...config, FRIDGEDOOR_PRIVATE_PHOTOS_ENABLED: "true" },
        ]) {
          yield* Effect.gen(function* () {
            const send = yield* requests;

            for (const endpoint of [
              "admin/photos/library",
              "admin/photos/upload",
              "wall-photos/offer",
              "wall-photos/slide",
            ]) {
              const response = yield* send(
                post(endpoint, { token: "keep-private" }),
                endpoint.startsWith("admin") ? allowed : header,
              );

              assert.equal(response.status, 403);
              assert.equal(response.headers["cache-control"], "no-store");
              assert.notInclude(yield* response.text, "keep-private");
            }
          }).pipe(Effect.provide(server(":memory:", settings)));
        }
      }),
  );
});

const enabled = { FRIDGEDOOR_PHOTO_LIBRARY_ENABLED: "true" };

const client = (headers: Record<string, string>) =>
  HttpApiClient.make(FridgedoorApi, {
    transformClient: HttpClient.mapRequest(HttpClientRequest.setHeaders(headers)),
  });

const image = Effect.promise(async () =>
  Redacted.make(
    (
      await sharp({ create: { width: 3200, height: 2400, channels: 3, background: "#fe7766" } })
        .withMetadata({ orientation: 6 })
        .jpeg()
        .toBuffer()
    ).toString("base64"),
  ),
);

const proof = { id: SecureRandom.uuidV4Unsafe(), token: Redacted.make("a".repeat(64)) };

const key = Redacted.make("b".repeat(64));

it.effect(
  "requires the separate private Node opt-in, protected credentials and deliberate requests",
  () =>
    Effect.gen(function* () {
      for (const [mode, env] of [
        [demo, enabled],
        [config, { FRIDGEDOOR_PRIVATE_PHOTOS_ENABLED: "true" }],
        [{}, enabled],
        [config, { ...enabled, CI: "true" }],
        [config, { ...enabled, FRIDGEDOOR_DEMO_DATA: "true" }],
        [config, { ...enabled, NODE_ENV: "test" }],
      ] as const) {
        yield* Effect.gen(function* () {
          const send = yield* requests;

          const access = yield* send(HttpClientRequest.get("/api/admin/access"));
          assert.notProperty(yield* access.json, "householdPhotos");

          for (const path of ["admin/photos/library", "wall-photos/offer"]) {
            assert.equal((yield* send(post(path, {}), allowed)).status, 403);
          }
        }).pipe(
          Effect.provide(server(":memory:", mode).pipe(Layer.provide(nodePhotoLibrary(env)))),
        );
      }

      yield* Effect.gen(function* () {
        const send = yield* requests;

        const access = yield* send(HttpClientRequest.get("/api/admin/access"));
        assert.equal(access.headers["cache-control"], "no-store");
        assert.isUndefined(access.headers["www-authenticate"]);
        assert.deepEqual(yield* access.json, { mode: "protected", householdPhotos: true });

        for (const [headers, status] of [
          [header, 401],
          [{ ...allowed, origin: "https://other.test" }, 403],
          [{ authorization: allowed.authorization }, 403],
        ] as const) {
          const denied = yield* send(
            post("admin/photos/upload", { jpeg: "synthetic-invalid" }),
            headers,
          );

          assert.equal(denied.status, status);
          assert.isUndefined(denied.headers["www-authenticate"]);
          assert.notInclude(yield* denied.text, "synthetic-invalid");
        }

        const huge = yield* send(
          post("admin/photos/upload", { jpeg: "x".repeat(1_400_001) }),
          allowed,
        );

        assert.equal(huge.status, 403);
        const bad = yield* send(post("wall-photos/album", { token: "untrusted-secret" }), header);
        assert.equal(bad.status, 400);
        assert.notInclude(yield* bad.text, "untrusted-secret");
      }).pipe(
        Effect.provide(server(":memory:", config).pipe(Layer.provide(nodePhotoLibrary(enabled)))),
      );
    }),
);

describe.each(databases)("Private household photos on $dialect", ({ database }) => {
  it.effect("serves only re-encoded members to the separately accepted active link", () =>
    Effect.gen(function* () {
      const url = yield* database;
      const observed = observations();
      const jpeg = yield* image;
      yield* Effect.gen(function* () {
        const { photoLibrary: phone, namedDisplays } = yield* client(allowed);
        const { wallPhotos: wall, displayPairing: pairing } = yield* client(header);
        const read = () => phone.library({ payload: {} });

        const change = (revision: number, change: PhotoChange) =>
          phone.change({ payload: { revision, change } });

        const link = yield* namedDisplays.approve({
          payload: {
            name: "Wall",
            code: (yield* pairing.start({ payload: { ...proof, rotate: false } })).code,
          },
        });

        const paired = { ...proof, linkId: link.linkId };
        const baseline = observed.publications;
        assert.isNull(yield* wall.offer({ payload: { ...paired, key: null } }));
        yield* change(0, { action: "create", name: "Weekend" });
        const albumId = (yield* read()).albums[0]?.id;
        assert.isDefined(albumId);
        const payload = { revision: 1, albumId, jpeg };

        const invalid = yield* Effect.flip(
          phone.upload({ payload: { ...payload, jpeg: Redacted.make("/9j/AAAA") } }),
        );

        assert.equal(invalid._tag, "PhotoRejected");

        const results = yield* Effect.all([phone.upload({ payload }), phone.upload({ payload })], {
          mode: "result",
          concurrency: "unbounded",
        });

        assert.lengthOf(results.filter(Result.isSuccess), 1);
        assert.equal((yield* Effect.flip(phone.upload({ payload })))._tag, "Conflict");
        const photoId = (yield* read()).photos[0];
        assert.isDefined(photoId);
        const thumbnail = yield* phone.thumbnail({ payload: { photoId } });

        const dimensions = (data: Redacted.Redacted<string>) =>
          Effect.promise(() => sharp(Buffer.from(Redacted.value(data), "base64")).metadata());

        const small = yield* dimensions(thumbnail.jpeg);
        assert.deepEqual(
          [small.width, small.height, small.exif, small.orientation],
          [144, 192, undefined, undefined],
        );
        const { code } = yield* change(2, { action: "assign", albumId, linkId: link.linkId });
        assert.isNotNull(code);
        const invite = yield* wall.offer({ payload: { ...paired, key: null } });
        assert.isNotNull(invite);
        assert.isNull(invite.name);
        const playback = { ...paired, key, grantId: invite.grantId };
        const slide = { ...playback, photoId, revision: 2 };
        assert.equal((yield* Effect.flip(wall.slide({ payload: slide })))._tag, "AdminForbidden");
        assert.equal(
          (yield* Effect.flip(wall.accept({ payload: { ...playback, code: null } })))._tag,
          "AdminForbidden",
        );
        yield* wall.accept({ payload: { ...playback, code } });
        assert.equal(
          (yield* Effect.flip(wall.accept({ payload: { ...playback, code } })))._tag,
          "AdminForbidden",
        );
        assert.deepEqual((yield* wall.album({ payload: playback })).photos, [photoId]);

        for (const other of [
          { key: proof.token },
          { token: key },
          { linkId: SecureRandom.uuidV4Unsafe() },
          { id: SecureRandom.uuidV4Unsafe() },
        ]) {
          assert.equal(
            (yield* Effect.flip(wall.slide({ payload: { ...slide, ...other } })))._tag,
            "AdminForbidden",
          );
        }

        const full = yield* dimensions((yield* wall.slide({ payload: slide })).jpeg);
        assert.deepEqual(
          [full.width, full.height, full.exif, full.orientation],
          [1200, 1600, undefined, undefined],
        );
        yield* change(3, { action: "remove", albumId, photoId });
        assert.deepEqual((yield* wall.album({ payload: playback })).photos, []);
        assert.equal((yield* Effect.flip(wall.slide({ payload: slide })))._tag, "AdminForbidden");
        yield* change(4, { action: "add", albumId, photoId });
        assert.equal((yield* Effect.flip(wall.slide({ payload: slide })))._tag, "AdminForbidden");
        yield* change(5, { action: "edit", albumId, name: "Rainy day", shuffle: true });
        assert.isTrue((yield* wall.album({ payload: playback })).shuffle);
        yield* change(6, { action: "create", name: "Away" });
        const second = (yield* read()).albums[0]?.id;
        assert.isDefined(second);
        assert.isNull(
          (yield* change(7, { action: "assign", albumId: second, linkId: link.linkId })).code,
        );
        assert.equal(
          (yield* Effect.flip(wall.album({ payload: playback })))._tag,
          "AdminForbidden",
        );
        assert.isNull(yield* wall.offer({ payload: { ...paired, key: null } }));
        const next = yield* wall.offer({ payload: { ...paired, key } });
        assert.isNotNull(next);
        assert.equal(next.name, "Away");
        const replacement = { ...playback, grantId: next.grantId };
        assert.equal(
          (yield* Effect.flip(wall.album({ payload: replacement })))._tag,
          "AdminForbidden",
        );
        yield* wall.accept({ payload: { ...replacement, code: null } });
        yield* wall.stop({ payload: playback });
        assert.deepEqual((yield* wall.album({ payload: replacement })).photos, []);
        yield* change(8, { action: "add", albumId: second, photoId });
        yield* change(9, { action: "deleteAlbum", albumId });
        assert.deepEqual((yield* wall.album({ payload: replacement })).photos, [photoId]);
        yield* change(10, { action: "deletePhoto", photoId });
        assert.deepEqual((yield* wall.album({ payload: replacement })).photos, []);
        yield* change(11, { action: "revoke", grantId: next.grantId });
        assert.equal(
          (yield* Effect.flip(wall.album({ payload: replacement })))._tag,
          "AdminForbidden",
        );
        assert.isNotNull(
          (yield* change(12, { action: "assign", albumId: second, linkId: link.linkId })).code,
        );
        assert.equal(observed.publications, baseline);
        yield* pairing.unlink({ payload: paired });
        assert.deepEqual((yield* read()).grants, []);
        const logs = observed.logs.join("");

        for (const value of [
          Redacted.value(jpeg).slice(0, 48),
          Redacted.value(key),
          Redacted.value(proof.token),
          Redacted.value(code),
          "Rainy day",
        ])
          assert.notInclude(logs, value);
      }).pipe(
        Effect.provide(
          server(url, config, observed).pipe(Layer.provide(nodePhotoLibrary(enabled))),
        ),
      );
    }),
  );
  it.effect(
    "limits every invite and refuses the previous browser after unlink and pairing the same ID",
    () =>
      Effect.gen(function* () {
        const url = yield* database;
        yield* Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const { photoLibrary: phone, namedDisplays } = yield* client(allowed);
          const { wallPhotos: wall, displayPairing: pairing } = yield* client(header);

          const pair = Effect.fnUntraced(function* (token: typeof proof.token) {
            const credentials = { id: proof.id, token };
            const { code } = yield* pairing.start({ payload: { ...credentials, rotate: false } });
            const { linkId } = yield* namedDisplays.approve({ payload: { name: "Wall", code } });

            return { ...credentials, linkId };
          });

          const first = yield* pair(proof.token);
          yield* phone.change({
            payload: { revision: 0, change: { action: "create", name: "Seaside" } },
          });
          const albumId = (yield* phone.library({ payload: {} })).albums[0]?.id;
          assert.isDefined(albumId);

          const assign = Effect.fnUntraced(function* (revision: number, paired: typeof first) {
            const { code } = yield* phone.change({
              payload: { revision, change: { action: "assign", albumId, linkId: paired.linkId } },
            });

            const invite = yield* wall.offer({ payload: { ...paired, key: null } });
            assert.isNotNull(invite);
            assert.isNotNull(code);

            return { ...paired, key, code, grantId: invite.grantId };
          });

          const expired = yield* assign(1, first);
          yield* sql`UPDATE ${sql(grantsTable)} SET expires_at=0`;
          assert.equal(
            (yield* Effect.flip(wall.accept({ payload: expired })))._tag,
            "AdminForbidden",
          );
          const limited = yield* assign(2, first);

          for (let attempt = 0; attempt < 8; attempt++) {
            assert.equal(
              (yield* Effect.flip(
                wall.accept({ payload: { ...limited, code: Redacted.make("wrong") } }),
              ))._tag,
              "AdminForbidden",
            );
          }

          assert.equal(
            (yield* Effect.flip(wall.accept({ payload: limited })))._tag,
            "AdminForbidden",
          );
          const active = yield* assign(3, first);

          const attempts = yield* Effect.all(
            [wall.accept({ payload: active }), wall.accept({ payload: active })],
            { mode: "result", concurrency: "unbounded" },
          );

          assert.lengthOf(attempts.filter(Result.isSuccess), 1);
          yield* pairing.unlink({ payload: first });
          const second = yield* pair(Redacted.make("c".repeat(64)));
          const replacement = yield* assign(4, second);
          const freshKey = Redacted.make("d".repeat(64));
          yield* wall.accept({ payload: { ...replacement, key: freshKey } });
          const fresh = { ...second, grantId: replacement.grantId, key: freshKey };

          for (const stale of [
            { ...fresh, key },
            { ...fresh, token: proof.token },
            { ...first, grantId: active.grantId, key },
          ]) {
            yield* wall.stop({ payload: stale });
            assert.equal(
              (yield* Effect.flip(wall.album({ payload: stale })))._tag,
              "AdminForbidden",
            );
          }

          assert.equal((yield* wall.album({ payload: fresh })).name, "Seaside");
          yield* wall.stop({ payload: fresh });
          assert.deepEqual((yield* phone.library({ payload: {} })).grants, []);
        }).pipe(Effect.provide(server(url, config).pipe(Layer.provide(nodePhotoLibrary(enabled)))));
      }),
  );
});
