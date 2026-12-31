import { maxRewardStarCost } from "@fridgedoor/domain/rewards";
import { area } from "../endpoint-tool.ts";

const reward = area("rewards");

const details = {
  name: "Display name of 1 to 120 characters with no leading or trailing whitespace.",
  starCost: `Whole number of stars required to redeem the reward, from 1 to ${maxRewardStarCost}.`,
};

const rewardId = "Reward ID from rewards_list.";

export const rewardTools = [
  reward("list", "rewards_list", {
    description: "List household rewards with current costs, versions and archive status.",
    output: "rewards",
  }),
  reward("getMember", "rewards_get_member", {
    description:
      "Read a current member's earned, spent, available and shortfall stars and goal progress.",
  }),
  reward("history", "rewards_history", {
    description:
      "Read redemption receipts with original names and costs, including deleted members and archived rewards.",
    fields: {
      memberId: "Optional member ID filter. A reused ID matches receipts from every incarnation.",
    },
    output: "redemptions",
  }),
  reward("create", "rewards_create", {
    description: "Add a household reward with a name and star cost.",
    fields: { id: "A new client-generated reward ID.", ...details },
  }),
  reward("update", "rewards_update", {
    description: "Replace an active reward's name and cost using its current version.",
    fields: { rewardId, ...details },
    destructive: true,
  }),
  reward("archive", "rewards_archive", {
    description:
      "Permanently archive a household reward. Existing receipts and goals retain their reward.",
    fields: { rewardId },
    destructive: true,
  }),
  reward("setGoal", "rewards_set_goal", {
    description: "Set or clear one member's reward goal. Setting a goal does not spend stars.",
    fields: {
      goalVersion: "Goal revision from rewards_get_member.",
      reward: "An active reward's id and version from rewards_list, or null to clear the goal.",
    },
    destructive: true,
  }),
  reward("redeem", "rewards_redeem", {
    description:
      "Spend a member's stars only after the user confirms the reviewed member, reward and cost. Exact retries replay the original receipt.",
    fields: {
      requestId:
        "New household-wide UUID for this confirmation. Reuse the UUID and every argument if the outcome is unknown.",
      rewardId,
      rewardVersion: "Version of the active reward reviewed with the user.",
      balanceVersion: "Reviewed balance.version from rewards_get_member.",
      confirmed: "Set to true only after the user explicitly confirms this redemption.",
    },
    destructive: true,
    idempotent: true,
    conflictAdvice:
      "This request ID already belongs to different arguments. Retry the original confirmed arguments exactly, or review and confirm a new redemption with a fresh UUID.",
  }),
];
