export type AuthEntryIntent = "choose" | "prove";

const toParams = (search: string | URLSearchParams): URLSearchParams =>
  typeof search === "string" ? new URLSearchParams(search) : search;

const APP_REQUEST_PARAMS = ["app", "challenge", "redirect", "mode"] as const;

/**
 * A visit to /auth with app/challenge params already knows the intent:
 * an application sent this person here to prove who they are.
 * A bare /auth visit has no such context, so the person picks first:
 * prove their own profile or verify someone else.
 */
export function getAuthEntryIntent(
  search: string | URLSearchParams,
): AuthEntryIntent {
  const params = toParams(search);
  return APP_REQUEST_PARAMS.some((key) => params.has(key)) ? "prove" : "choose";
}
