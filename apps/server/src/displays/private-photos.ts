import { Context } from "effect";

/** Installation-wide operator permission. Each runtime starts with permission denied. */
export const PrivatePhotosAllowed = Context.Reference<boolean>(
  "@fridgedoor/server/PrivatePhotosAllowed",
  { defaultValue: () => false },
);
