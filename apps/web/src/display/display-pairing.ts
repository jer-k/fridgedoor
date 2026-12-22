import {
  PairingChallenge,
  PairingStatus,
  pairingAlphabet,
} from "@fridgedoor/domain/display-pairing";
import { DisplayId } from "@fridgedoor/domain/displays";
import { Clock, Context, Effect, Layer, Predicate, Redacted, Result, Schema, Stream } from "effect";
import { DisplayPairingApi } from "../services/api.ts";
import { beginPairing, PairingProofStore, pairingStartLeaseMs } from "./pairing-proof.ts";

export const PairingAction = Schema.Union([
  Schema.Struct({ action: Schema.Literal("status") }),
  Schema.Struct({ action: Schema.Literal("start") }),
  Schema.Struct({ action: Schema.Literal("unlink"), linkId: DisplayId }),
]);

export const PairingIssue = Schema.Literals([
  "storage",
  "unavailable",
  "limited",
  "conflict",
  "changed",
  "forbidden",
]);

export const PairingResult = Schema.Struct({
  status: Schema.NullOr(PairingStatus),
  challenge: Schema.NullOr(PairingChallenge),
  issue: Schema.NullOr(PairingIssue),
  generation: Schema.NullOr(Schema.String),
});

const unlinked = { state: "unlinked" } as const;

const codePattern = new RegExp(`^[${pairingAlphabet}]{8}$`, "u");

function failure<E>(error: E): typeof PairingIssue.Type {
  if (Predicate.isTagged("PairingLimited")(error)) return "limited";

  if (Predicate.isTagged("AdminForbidden")(error)) return "forbidden";

  if (Predicate.isTagged("Conflict")(error)) return "conflict";

  return "unavailable";
}

const measureRemaining = Effect.gen(function* () {
  const wall = yield* Clock.currentTimeMillis;
  const monotonic = yield* Clock.monotonicTimeNanos;

  return Effect.fnUntraced(function* (remainingMs: number) {
    const elapsedWall = (yield* Clock.currentTimeMillis) - wall;
    const elapsedMonotonic = Number((yield* Clock.monotonicTimeNanos) - monotonic) / 1_000_000;

    return Math.max(0, remainingMs - Math.ceil(Math.max(0, elapsedWall, elapsedMonotonic)));
  });
});

interface StartLease {
  generation: string | null;
}

const make = Effect.gen(function* () {
  const { displayPairing } = yield* DisplayPairingApi;
  const store = yield* PairingProofStore;

  const run = Effect.fnUntraced(function* (
    id: string,
    action: typeof PairingAction.Type,
    lease: StartLease,
  ): Effect.fn.Return<typeof PairingResult.Type, typeof PairingIssue.Type> {
    const now = yield* Clock.currentTimeMillis;
    let busy = false;
    let rotate = false;

    const stored = yield* store.change(id, (current) => {
      rotate = current !== null;
      busy =
        current !== null &&
        current.startingUntil > now &&
        current.startingUntil <= now + 2 * pairingStartLeaseMs;

      if (action.action !== "start" || busy) return current;

      const proof = beginPairing(current, now);
      lease.generation = proof.generation;

      return proof;
    });

    if (busy && action.action !== "status") return yield* Effect.fail("changed" as const);

    if (stored === null)
      return { status: unlinked, challenge: null, issue: null, generation: null };

    let proof = stored;
    let payload = { id, token: proof.token };
    let issue: typeof PairingIssue.Type | null = null;

    if (action.action === "start") {
      const start = (rotate: boolean) =>
        Effect.gen(function* () {
          const remainingAfter = yield* measureRemaining;

          const reply = yield* Effect.result(
            displayPairing
              .start({ payload: { ...payload, rotate } })
              .pipe(Effect.timeout("6 seconds")),
          );

          return { reply, remainingAfter };
        });

      let started = yield* start(rotate);

      if (
        rotate &&
        Result.isFailure(started.reply) &&
        Predicate.isTagged(started.reply.failure, "Conflict")
      ) {
        const previous = yield* displayPairing
          .status({ payload })
          .pipe(Effect.timeout("6 seconds"), Effect.mapError(failure));

        if (previous.state === "unlinked") {
          const generation = proof.generation;
          const fresh = beginPairing(null, yield* Clock.currentTimeMillis);

          const selected = yield* store.change(id, (saved) => {
            if (saved?.generation !== generation) return saved;

            lease.generation = fresh.generation;

            return fresh;
          });

          if (selected !== fresh) {
            lease.generation = null;

            return yield* Effect.fail("changed" as const);
          }

          proof = fresh;
          payload = { id, token: fresh.token };
          started = yield* start(false);
        }
      }

      const { reply, remainingAfter } = started;

      const current = yield* store.change(id, (saved) =>
        saved?.generation === proof.generation
          ? {
              ...saved,
              startingUntil: 0,
              unconfirmedUntil: Result.isSuccess(reply) ? 0 : saved.unconfirmedUntil,
            }
          : saved,
      );

      lease.generation = null;

      if (current?.generation !== proof.generation) return yield* Effect.fail("changed" as const);

      if (Result.isSuccess(reply) && codePattern.test(Redacted.value(reply.success.code))) {
        const remainingMs = yield* remainingAfter(reply.success.remainingMs);

        if (remainingMs <= 0) return yield* Effect.fail("changed" as const);

        const challenge = { ...reply.success, remainingMs };

        return {
          status: {
            state: "pending",
            expiresAt: challenge.expiresAt,
            remainingMs: challenge.remainingMs,
          },
          challenge,
          issue: null,
          generation: proof.generation,
        };
      }

      issue = Result.isFailure(reply) ? failure(reply.failure) : "unavailable";
    }

    if (action.action === "unlink") {
      const reply = yield* Effect.result(
        displayPairing
          .unlink({ payload: { ...payload, linkId: action.linkId } })
          .pipe(Effect.timeout("6 seconds")),
      );

      if (Result.isSuccess(reply)) {
        const current = yield* store.change(id, (saved) =>
          saved?.generation === proof.generation ? null : saved,
        );

        if (current === null)
          return { status: unlinked, challenge: null, issue: null, generation: null };

        return yield* Effect.fail("changed" as const);
      }

      issue = failure(reply.failure);
    }

    const remainingAfter = yield* measureRemaining;

    const status = yield* displayPairing.status({ payload }).pipe(
      Effect.timeout("6 seconds"),
      Effect.mapError((error) => issue ?? failure(error)),
    );

    const current = yield* store.change(id, (saved) => {
      if (saved?.generation !== proof.generation || busy) return saved;

      if (status.state === "pending") return saved;

      if (status.state === "linked")
        return saved.unconfirmedUntil === 0 ? saved : { ...saved, unconfirmedUntil: 0 };

      return saved.unconfirmedUntil > now && saved.unconfirmedUntil <= now + 315_000 ? saved : null;
    });

    if (
      current === null
        ? status.state !== "unlinked"
        : current.generation !== proof.generation || (busy && status.state === "unlinked")
    )
      return yield* Effect.fail("changed" as const);

    const recovered =
      action.action === "unlink" ? status.state === "unlinked" : status.state === "linked";

    return {
      status:
        status.state === "pending"
          ? { ...status, remainingMs: yield* remainingAfter(status.remainingMs) }
          : status,
      challenge: null,
      issue: recovered ? null : issue,
      generation: current?.generation ?? null,
    };
  });

  const request = (id: string, action: typeof PairingAction.Type) =>
    Effect.suspend(() => {
      const lease: StartLease = { generation: null };

      const release = Effect.suspend(() => {
        const { generation } = lease;

        if (generation === null) return Effect.void;

        return store
          .change(id, (saved) =>
            saved?.generation === generation && saved.startingUntil !== 0
              ? { ...saved, startingUntil: 0 }
              : saved,
          )
          .pipe(Effect.ignore);
      });

      return run(id, action, lease).pipe(
        Effect.ensuring(release),
        Effect.catch((issue) =>
          Effect.succeed({ status: null, challenge: null, issue, generation: null }),
        ),
      );
    });

  const presence = (id: string) =>
    Stream.tick("90 seconds").pipe(
      Stream.mapEffect(() => request(id, { action: "status" })),
      Stream.drain,
    );

  return { request, presence };
});

export class DisplayPairingClient extends Context.Service<
  DisplayPairingClient,
  Effect.Success<typeof make>
>()("display/DisplayPairingClient") {
  static readonly layerNoDeps = Layer.effect(this, make);

  static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([DisplayPairingApi.layer, PairingProofStore.layer]),
  );
}
