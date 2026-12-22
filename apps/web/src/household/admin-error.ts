import { Predicate } from "effect";

/** A refused write is safe to retry after the browser has regained access. */
export function adminWriteError(error: { readonly _tag: string }) {
  if (Predicate.isTagged(error, "AdminRequired"))
    return "Administrator sign-in is required. Refresh access in Household administration, then try again.";

  if (Predicate.isTagged(error, "AdminForbidden"))
    return "The server denied this change. Check administrator access in Household administration.";

  return null;
}
