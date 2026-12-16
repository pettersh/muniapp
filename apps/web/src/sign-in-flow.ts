import { handoffStartResponse, returnTo as returnToSchema } from "@muni/shared";
import { api, browserWindow } from "./api";
import { pendingMuniInvitation } from "./store/join";
import { pendingInvitation } from "./store/sharing";

/** Set while a sign-in started in this tab is in progress: holds the page to return to. */
export const signInProgressKey = "muni.signInInProgress";

export function signInInProgress(): string | null {
  try {
    return sessionStorage.getItem(signInProgressKey);
  } catch {
    return null;
  }
}

export function endSignIn(): void {
  try {
    sessionStorage.removeItem(signInProgressKey);
  } catch {
    // Nothing to clean up.
  }
}

/**
 * Starts a sign-in (contracts/http-api.md): a handoff, then Better Auth's social sign-in with the
 * handoff's callback, then off to Microsoft.
 */
export async function startSignIn(next: string | null): Promise<void> {
  const returnTo = returnToSchema.parse(next ?? "/");
  const { handoffId } = handoffStartResponse.parse(
    await api("/api/auth/handoff/start", { method: "POST", json: { returnTo } }),
  );
  // A pending invitation lets a person without an account sign in (feature 4 research R5).
  const invitation = pendingInvitation();
  // An invitation to Muni lets the sign-in end on `/join` with a pass naming it (feature 7b).
  const muniInvitation = pendingMuniInvitation();
  const { url } = await api<{ url: string }>("/api/auth/sign-in/social", {
    method: "POST",
    json: {
      provider: "microsoft",
      callbackURL: `/api/auth/handoff/complete?h=${encodeURIComponent(handoffId)}`,
      errorCallbackURL: "/sign-in",
      ...(invitation || muniInvitation
        ? {
            additionalData: {
              ...(invitation ? { invitation } : {}),
              ...(muniInvitation ? { muniInvitation } : {}),
            },
          }
        : {}),
    },
  });
  try {
    sessionStorage.setItem(signInProgressKey, returnTo);
  } catch {
    // Without storage the code entry cannot appear by itself; the sign-in still works.
  }
  browserWindow.assign(url);
}
