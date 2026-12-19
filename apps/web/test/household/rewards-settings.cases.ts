import { DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Member } from "@fridgedoor/domain/members";
import {
  RewardCreate,
  RewardGoalWrite,
  RewardRedemption,
  RewardUpdate,
  RewardReviewChanged,
  type MemberRewards,
  type Reward,
  type RewardReceipt,
} from "@fridgedoor/domain/rewards";
import { Effect, Layer, Predicate, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Case } from "effect/ui/testing";
import { RewardsSettings } from "../../src/household/rewards-settings.ts";

export const rewardsProps = { locale: "en-US", timeZone: "America/Los_Angeles", wall: false };

const ada = Member.make({ id: "ada", name: "Ada", colour: "blue", version: "member-ada" });

export const stargazing: Reward = {
  id: "stargazing",
  name: "Backyard stargazing and hot chocolate",
  starCost: 3,
  archived: false,
  version: "reward-1",
};

const retired: Reward = {
  id: "skating",
  name: "Ice skating",
  starCost: 4,
  archived: true,
  version: "retired-1",
};

const account: MemberRewards = {
  memberId: ada.id,
  memberName: ada.name,
  memberIncarnation: "ada-current",
  balance: { earned: 5, spent: 0, available: 5, shortfall: 0, version: "balance-1" },
  goal: { reward: stargazing, starsToGo: 0 },
  goalVersion: "goal-1",
};

const formerReceipt: RewardReceipt = {
  requestId: "00000000-0000-4000-8000-000000000001",
  memberId: ada.id,
  memberName: "Ada Morgan",
  memberIncarnation: "ada-prior",
  rewardId: retired.id,
  rewardName: retired.name,
  starCost: 4,
  redeemedAt: "2026-12-15T01:30:00Z",
  balance: { earned: 4, spent: 4, available: 0, shortfall: 0, version: "prior-balance" },
};

const decodeCreate = Schema.decodeUnknownSync(Schema.fromJsonString(RewardCreate));

const decodeEdit = Schema.decodeUnknownSync(Schema.fromJsonString(RewardUpdate));

const decodeGoal = Schema.decodeUnknownSync(Schema.fromJsonString(RewardGoalWrite));

const decodeRedemption = Schema.decodeUnknownSync(Schema.fromJsonString(RewardRedemption));

export function rewardsFixture() {
  const redemptions: string[] = [];

  const goalWrites: (typeof RewardGoalWrite.Type)[] = [];

  const state = {
    member: account,
    catalog: [stargazing, retired],
    history: [formerReceipt],
    loseResponse: false,
    rejectRedemption: false,
    revision: 1,
    beforeCatalogRead: Effect.void,
    catalogReadFailed: false,
  };

  const client = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const respond = (response: Response) => HttpClientResponse.fromWeb(request, response);

      const body = Predicate.isTagged(request.body, "Uint8Array")
        ? new TextDecoder().decode(request.body.body)
        : "";

      const nextVersion = () => `revision-${++state.revision}`;

      switch (url.pathname) {
        case "/api/changes":
          return respond(
            new Response(new ReadableStream(), {
              headers: { "content-type": "text/event-stream" },
            }),
          );
        case "/api/members":
          return respond(Response.json([ada]));
        case "/api/rewards": {
          if (request.method === "GET") {
            yield* state.beforeCatalogRead;

            return respond(
              state.catalogReadFailed
                ? Response.json(new DatabaseUnavailable(), { status: 503 })
                : Response.json(state.catalog),
            );
          }

          const reward = { ...decodeCreate(body), archived: false, version: nextVersion() };
          state.catalog = [...state.catalog, reward];

          return respond(Response.json(reward, { status: 201 }));
        }

        case "/api/rewards/stargazing":
        case "/api/rewards/stargazing/archive": {
          const current = state.catalog.find(({ id }) => id === stargazing.id);

          if (current === undefined) return respond(new Response(null, { status: 404 }));

          const reward = {
            ...current,
            ...(url.pathname.endsWith("/archive") ? { archived: true } : decodeEdit(body)),
            version: nextVersion(),
          };

          state.catalog = state.catalog.map((item) => (item.id === reward.id ? reward : item));

          if (state.member.goal?.reward.id === reward.id)
            state.member = {
              ...state.member,
              goal: {
                reward,
                starsToGo: Math.max(0, reward.starCost - state.member.balance.available),
              },
            };

          return respond(Response.json(reward));
        }

        case "/api/member-rewards/ada/goal": {
          const payload = decodeGoal(body);
          const reward = state.catalog.find(({ id }) => id === payload.reward?.id);

          goalWrites.push(payload);

          if (
            payload.reward !== null &&
            (reward === undefined || reward.archived || reward.version !== payload.reward.version)
          )
            return respond(
              Response.json(
                new RewardReviewChanged({ memberId: ada.id, rewardId: payload.reward.id }),
                { status: 409 },
              ),
            );

          state.member = {
            ...state.member,
            goal:
              reward === undefined
                ? null
                : {
                    reward,
                    starsToGo: Math.max(0, reward.starCost - state.member.balance.available),
                  },
            goalVersion: nextVersion(),
          };

          return respond(Response.json(state.member));
        }

        case "/api/member-rewards/ada":
          return respond(Response.json(state.member));
        case "/api/reward-redemptions": {
          if (request.method === "GET") return respond(Response.json(state.history));
          redemptions.push(body);

          const payload = decodeRedemption(body);
          const existing = state.history.find(({ requestId }) => requestId === payload.requestId);

          if (existing !== undefined) return respond(Response.json(existing));

          if (state.rejectRedemption)
            return respond(
              Response.json(
                new RewardReviewChanged({ memberId: payload.memberId, rewardId: payload.rewardId }),
                { status: 409 },
              ),
            );

          const reward = state.catalog.find(({ id }) => id === payload.rewardId);

          if (reward === undefined) return respond(new Response(null, { status: 404 }));

          const member = state.member;

          const balance = {
            ...member.balance,
            spent: member.balance.spent + reward.starCost,
            available: member.balance.available - reward.starCost,
            version: "balance-after-redemption",
          };

          const receipt: RewardReceipt = {
            requestId: payload.requestId,
            memberId: payload.memberId,
            memberName: member.memberName,
            memberIncarnation: member.memberIncarnation,
            rewardId: reward.id,
            rewardName: reward.name,
            starCost: reward.starCost,
            redeemedAt: "2026-12-17T16:30:00Z",
            balance,
          };

          state.member = { ...member, balance, goal: { reward, starsToGo: 1 } };
          state.history = [receipt, ...state.history];

          return respond(
            state.loseResponse
              ? Response.json(new DatabaseUnavailable(), { status: 503 })
              : Response.json(receipt),
          );
        }

        default:
          return respond(new Response(null, { status: 404 }));
      }
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  return { state, redemptions, goalWrites, layer: Layer.succeed(HttpClient.HttpClient, client) };
}

export const RewardsSettingsCases = Case.make(RewardsSettings, {
  household: {
    props: rewardsProps,
    layer: Layer.unwrap(Effect.sync(() => rewardsFixture().layer)),
  },
});
