import { FridgedoorApi } from "@fridgedoor/domain/api";
import { RewardRedemption } from "@fridgedoor/domain/rewards";
import { Effect, Schema } from "effect";
import { HttpApiClient } from "effect/http-api";
import { rewardsServer } from "./http-server.ts";

const database = process.env["REWARDS_TEST_DATABASE"];

const encodedRequest = process.env["REWARDS_TEST_REDEMPTION"];

if (database === undefined || encodedRequest === undefined)
  throw new Error("The reward replay fixture requires a database and original redemption request");

const payload = Schema.decodeUnknownSync(Schema.fromJsonString(RewardRedemption))(encodedRequest);

const receipt = await Effect.runPromise(
  Effect.gen(function* () {
    const { rewards } = yield* HttpApiClient.make(FridgedoorApi);

    return yield* rewards.redeem({ payload });
  }).pipe(Effect.provide(rewardsServer(database))),
);

process.stdout.write(JSON.stringify(receipt));
