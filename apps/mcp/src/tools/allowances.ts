import { area } from "../endpoint-tool.ts";

const allowance = area("allowances");

const confirmation = {
  requestId:
    "A new household-wide UUID. Reuse it with the same arguments if the outcome is unknown.",
  confirmed: "True only after the user explicitly confirms the specific reviewed action.",
};

const posting = {
  idempotent: true,
  conflictAdvice:
    "Read current allowance review and history. For an unknown outcome retry the original UUID and arguments exactly. For a changed review obtain fresh confirmation before using a new UUID.",
};

const rate =
  "Nonnegative integer hundredths of the household bookkeeping unit. Send 250 for 2.50. Zero disables the rate.";

export const allowanceTools = [
  allowance("list", "allowances_list", {
    description:
      "Read current members, balances and allowance rate settings. Use assignee names, day parts and the exact task ID to distinguish same-title chore bonuses.",
  }),
  allowance("review", "allowances_review", {
    description:
      "Review closed weeks and verified personal chore completions awaiting approval for one member. Identify chores by their board-zone completion time and slot.",
  }),
  allowance("history", "allowances_history", {
    description: "Read posted earnings, payments and corrections with original details.",
    fields: { memberId: "Optional member ID, including previous members with the same ID." },
  }),
  allowance("setWeekly", "allowances_set_weekly", {
    description:
      "Set a member's weekly allowance rate starting next Monday in their saved schedule zone.",
    fields: {
      version:
        "Account weekly.version from allowances_list or allowances_review. Review nextEffectiveFrom and nextPayableFrom before saving.",
      amountMinor: rate,
    },
    destructive: true,
  }),
  allowance("setChore", "allowances_set_chore", {
    description:
      "Set the bonus amount for future personal completions of one chore. Approve or decline any pending bonuses for this chore before setting it to zero.",
    fields: { version: "Chore version from allowances_list.", amountMinor: rate },
    destructive: true,
  }),
  allowance("approve", "allowances_approve", {
    description:
      "After explicit confirmation, post only the selected reviewed earnings to the member's balance owed.",
    fields: {
      ...confirmation,
      selections:
        "One to 50 distinct candidate IDs and their exact versions from allowances_review.",
    },
    ...posting,
  }),
  allowance("markPaid", "allowances_mark_paid", {
    description:
      "After separate explicit confirmation, record that the reviewed full balance was paid outside fridgedoor.",
    fields: {
      ...confirmation,
      balanceVersion: "The account balanceVersion from allowances_review or allowances_list.",
      amountMinor: "The reviewed positive balanceMinor in integer hundredths. Show 250 as 2.50.",
    },
    destructive: true,
    ...posting,
  }),
  allowance("decline", "allowances_decline", {
    description:
      "After explicit confirmation, decline the selected earnings with a permanent reason. The receipt links each source and its offset, with no balance change.",
    fields: {
      ...confirmation,
      selections: "One to 50 distinct candidate IDs and exact versions from allowances_review.",
      reason: "Why the household declined the earnings, up to 240 characters.",
    },
    destructive: true,
    ...posting,
  }),
  allowance("clearCredit", "allowances_clear_credit", {
    description:
      "Only after explicit confirmation, clear the full negative balance as a bookkeeping adjustment. No payment is recorded.",
    fields: {
      ...confirmation,
      amountMinor:
        "Positive magnitude of the reviewed credit in integer hundredths. Send 250 to clear a balance of -2.50.",
      balanceVersion: "The exact balanceVersion from allowances_review.",
      reason: "Why the household cleared the credit, up to 240 characters.",
    },
    destructive: true,
    ...posting,
  }),
  allowance("correct", "allowances_correct", {
    description:
      "After explicit confirmation, reverse a current member’s unreversed entry with a permanent reason. Reversing a correction restores the prior amount.",
    fields: {
      ...confirmation,
      entryId:
        "The entry ID from allowances_history with no correction pointing to it. Follow entryId links even when timestamps match.",
      reason: "A plain-language explanation of the correction, up to 240 characters.",
    },
    destructive: true,
    ...posting,
  }),
];
