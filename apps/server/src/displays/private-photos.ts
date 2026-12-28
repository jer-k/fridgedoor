import { Context } from "effect";

export const PrivatePhotosAllowed = Context.Reference<boolean>(
  "@fridgedoor/server/PrivatePhotosAllowed",
  { defaultValue: () => false },
);
