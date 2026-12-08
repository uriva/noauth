export type AuthEntryIntent = "choose" | "prove";
export type VerifyTab = "verify" | "prove";

const toParams = (search: string | URLSearchParams): URLSearchParams =>
  typeof search === "string" ? new URLSearchParams(search) : search;

const APP_REQUEST_PARAMS = ["app", "challenge", "redirect", "mode"] as const;

/**
 * A visit to /auth with app/challenge params already knows the intent:
 * an application sent this person here to prove who they are.
 * A bare /auth visit has no such context, so the person picks first:
 * prove their own profile, send proof to someone, or get proof of someone.
 */
export function getAuthEntryIntent(
  search: string | URLSearchParams,
): AuthEntryIntent {
  const params = toParams(search);
  return APP_REQUEST_PARAMS.some((key) => params.has(key)) ? "prove" : "choose";
}

/**
 * /verify has two sides of the same check:
 * - "verify": I want proof of someone else's profile (checker sends a link)
 * - "prove": I want to provide proof of my own profile (owner sends a link)
 * The `intent` param (set by the /auth chooser) preselects the right side.
 */
export function getVerifyTab(search: string | URLSearchParams): VerifyTab {
  const intent = (toParams(search).get("intent") ?? "").trim().toLowerCase();
  if (intent === "send-proof" || intent === "send_proof" || intent === "prove") {
    return "prove";
  }
  return "verify";
}
