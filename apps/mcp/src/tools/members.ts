import { adminWriteGuidance, area } from "../endpoint-tool.ts";

const member = area("members");

export const memberTools = [
  member("list", "members_list", {
    description: "List household members with their IDs, names, colours and revisions.",
    output: "members",
  }),
  member("get", "members_get", {
    description: "Read one household member and their current revision.",
  }),
  member("create", "members_create", {
    description: `Create a household member with a client-generated ID, name and colour. ${adminWriteGuidance}`,
  }),
  member("update", "members_update", {
    description: `Update a household member's name and colour using their current revision. ${adminWriteGuidance}`,
  }),
  member("remove", "members_delete", {
    description: `Delete a household member using their current revision. This ends their reward account and removes their stars. Redemption history remains. Resolve any unreviewed allowance earnings and outstanding balance or credit first. The open week will not accrue. ${adminWriteGuidance}`,
  }),
];
